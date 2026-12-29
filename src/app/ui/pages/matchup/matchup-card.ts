import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';

import { MatchupBoard, MatchupSide } from '../../../application/season-service';
import { round2 } from '../../../domain/core/math';
import { involves, isBye, winnerId } from '../../../domain/models/season';
import { AppState } from '../../../state/app-state';
import { WavyProgress } from '../../expressive/wavy-progress';
import { Fmt } from '../../format';
import { AnimatedNumber } from '../../layout/animated-number';

/** One side of the card: who, their score, what it's made of, and how full their bar is. */
export interface MatchupCardSide {
  readonly peachId: string;
  readonly name: string;
  /** The live score, or the final one. */
  readonly value: number;
  /** "3 workouts", "No workouts yet". */
  readonly caption: string;
  /** 0 to 1: this side's score against the bigger one. */
  readonly fill: number;
}

/** Everything the matchup card shows, worked out from a board. */
export interface MatchupCardView {
  /** The Crate's name where the screen doesn't already say it, else empty. */
  readonly meta: string;
  /** "Starts in 2 d", "Ends in 6 d", "Closes in 5 h", "Final". */
  readonly when: string;
  readonly sides: readonly MatchupCardSide[];
  /** The one line that matters most right now. */
  readonly headline: string;
  /** The headline is bad news for the viewer. */
  readonly behind: boolean;
  /** "You vs Cho", "Your bye week": names the card for screen readers. */
  readonly title: string;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Works out the matchup card from a board, from `me`'s side if they play in
 * it (else the home side's): each side's score from the workouts logged in
 * the week, live until it closes and final after, and who's ahead.
 */
export function matchupCardView(args: {
  board: MatchupBoard;
  me: string | null;
  names: ReadonlyMap<string, string>;
  showCrate?: boolean;
  now: Date;
}): MatchupCardView {
  const { board, me, names, now } = args;
  const playing = me !== null && involves(board.matchup, me);
  const mineIsAway = playing && board.away?.peachId === me;
  const mine = mineIsAway ? board.away! : board.home;
  const theirs = mineIsAway ? board.home : board.away;
  const nameOf = (id: string) => (id === me ? 'You' : (names.get(id) ?? 'Your opponent'));
  const them = theirs ? nameOf(theirs.peachId) : null;
  const result = board.matchup.result;
  const final = result !== null;
  const started = final || now.getTime() >= board.window.opensAt.getTime();

  // The screen around the card already says which week it is.
  const meta = args.showCrate ? board.crate.name : '';

  let when: string;
  if (final) when = 'Final';
  else if (!started)
    when = capitalize(
      Fmt.closesIn(board.window.opensAt.getTime() - now.getTime()).replace('closes', 'starts'),
    );
  else if (board.window.covers(now))
    when = capitalize(
      Fmt.closesIn(board.window.endsAt.getTime() - now.getTime()).replace('closes', 'ends'),
    );
  else when = capitalize(Fmt.closesIn(board.window.remainingMsAt(now)));

  // Final scores are the stored result; workouts edited since don't change it.
  const valueOf = (s: MatchupSide) =>
    !final
      ? s.score.total
      : s.peachId === board.matchup.homePeachId
        ? result.homePoints
        : result.awayPoints;
  const top = Math.max(valueOf(mine), theirs ? valueOf(theirs) : 0);
  const side = (s: MatchupSide): MatchupCardSide => ({
    peachId: s.peachId,
    name: nameOf(s.peachId),
    value: valueOf(s),
    caption: s.logs.length > 0 ? Fmt.count(s.logs.length, 'workout') : 'No workouts yet',
    fill: top > 0 ? Math.max(0, valueOf(s)) / top : 0,
  });
  const sides = [side(mine), ...(theirs ? [side(theirs)] : [])];

  const title = isBye(board.matchup)
    ? playing
      ? 'Your bye week'
      : `${nameOf(mine.peachId)}’s bye week`
    : `${nameOf(mine.peachId)} vs ${them}`;
  const base = { meta, when, sides, title };

  if (isBye(board.matchup)) {
    return { ...base, headline: 'Bye week: points count, no win or loss', behind: false };
  }

  if (final) {
    const winner = winnerId(board.matchup);
    const headline =
      winner === null
        ? 'Tie'
        : winner === mine.peachId
          ? `${nameOf(mine.peachId)} won`
          : `${them} won`;
    return { ...base, headline, behind: playing && winner !== null && winner !== me };
  }

  if (!started) {
    return { ...base, headline: 'Workouts count once the week starts', behind: false };
  }

  const gap = round2(sides[0].value - (sides[1]?.value ?? 0));
  if (!playing) {
    const leader = gap === 0 ? null : gap > 0 ? sides[0].name : sides[1].name;
    return { ...base, headline: leader ? `${leader} leads` : 'All square', behind: false };
  }
  const headline =
    gap > 0
      ? `${Fmt.points(gap)} ahead of ${them}`
      : gap < 0
        ? `${Fmt.points(-gap)} behind ${them}`
        : sides[0].value === 0
          ? 'No points yet: the first workout takes the lead'
          : `Level with ${them}`;
  return { ...base, headline, behind: gap < 0 };
}

/**
 * A matchup, the same card wherever it shows (a Crate, the matchup
 * itself): the week and how long is left, each side's score on a bar
 * against the other's, and the one line that matters.
 * The highlighted surface is kept for what's live. With `link` the whole
 * card opens the matchup.
 */
@Component({
  selector: 'pch-matchup-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, RouterLink, WavyProgress, AnimatedNumber],
  template: `
    @if (view(); as v) {
      @if (link()) {
        <a
          class="card link"
          [routerLink]="['/matchups', board().matchup.id]"
          [attr.aria-label]="'View matchup: ' + v.title + ', ' + v.headline"
        >
          <ng-container [ngTemplateOutlet]="body" />
        </a>
      } @else {
        <div class="card" role="status" aria-live="polite">
          <ng-container [ngTemplateOutlet]="body" />
        </div>
      }
      <ng-template #body>
        <span class="top">
          @if (v.meta) {
            <span class="meta pch-label-large">{{ v.meta }}</span>
          }
          <span class="pill pch-label-medium">{{ v.when }}</span>
          @if (link()) {
            <span class="material-symbols-rounded chevron" aria-hidden="true">chevron_right</span>
          }
        </span>
        <span class="sides">
          @for (s of v.sides; track s.peachId; let first = $first) {
            <span class="side">
              <span class="name pch-title-small">{{ s.name }}</span>
              <span class="bar">
                <pch-wavy-progress
                  [value]="s.fill"
                  [flowing]="first && s.fill > 0 && s.fill < 1"
                  [color]="
                    first
                      ? 'primary'
                      : 'color-mix(in srgb, var(--mat-sys-on-primary-container) 55%, transparent)'
                  "
                  trackColor="color-mix(in srgb, var(--mat-sys-surface-container-lowest) 70%, transparent)"
                />
                <span class="caption pch-body-small">{{ s.caption }}</span>
              </span>
              <pch-animated-number
                class="value pch-headline-small"
                [value]="s.value"
                [format]="formatPoints"
              />
            </span>
          }
        </span>
        <span class="foot">
          <span class="headline pch-title-small" [class.behind]="v.behind">{{ v.headline }}</span>
        </span>
      </ng-template>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .card {
      display: flex;
      flex-direction: column;
      gap: 16px;
      padding: 16px 20px 20px;
      border-radius: var(--pch-radius-extra-large);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
      text-decoration: none;
    }
    .link {
      position: relative;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .link::after {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      background: currentColor;
      opacity: 0;
      pointer-events: none;
      transition: opacity 150ms linear;
    }
    .link:hover::after {
      opacity: var(--mat-sys-hover-state-layer-opacity);
    }
    .link:active::after {
      opacity: var(--mat-sys-pressed-state-layer-opacity);
    }
    .link:focus-visible {
      outline: var(--pch-focus-ring, 2px solid var(--mat-sys-primary));
      outline-offset: 2px;
    }
    .top {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .meta {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .pill {
      flex: none;
      margin-inline-end: auto;
      padding: 4px 10px;
      border-radius: 999px;
      background: color-mix(in srgb, var(--mat-sys-surface-container-lowest) 60%, transparent);
    }
    .chevron {
      margin-inline-end: -8px;
    }
    .sides {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .side {
      display: grid;
      grid-template-columns: 64px 1fr auto;
      align-items: center;
      gap: 12px;
    }
    .name {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .bar {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .caption {
      opacity: 0.85;
    }
    .value {
      min-width: 64px;
      text-align: end;
      font-variant-numeric: tabular-nums;
    }
    .foot {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .headline.behind {
      color: var(--mat-sys-error);
    }
  `,
})
export class MatchupCard {
  private readonly state = inject(AppState);

  readonly board = input.required<MatchupBoard>();
  /** Name the Crate in the top line, where the screen doesn't already. */
  readonly showCrate = input(false, { transform: booleanAttribute });
  /** Make the whole card a link to the matchup. */
  readonly link = input(false, { transform: booleanAttribute });

  private readonly names = this.state.query(
    () => {
      const b = this.board();
      return [b.home.peachId, ...(b.away ? [b.away.peachId] : [])];
    },
    async (ids, app) =>
      new Map((await app.peaches.getByIds(ids)).map((p) => [p.id, p.displayName])),
  ).value;

  protected readonly formatPoints = (v: number) => Fmt.points(v);

  protected readonly view = computed(() => {
    const names = this.names();
    if (!names) return null;
    return matchupCardView({
      board: this.board(),
      me: this.state.peachId(),
      names,
      showCrate: this.showCrate(),
      now: this.state.nowTick(),
    });
  });
}
