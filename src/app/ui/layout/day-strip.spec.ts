import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { LocalDate, parseLocalDate } from '../../domain/core/local-date';
import { DayStrip } from './day-strip';

const day = (iso: string) => parseLocalDate(iso);

@Component({
  imports: [DayStrip],
  template: `<pch-day-strip
    [from]="from"
    [to]="to"
    [selected]="selected()"
    [marked]="marked"
    (selectedChange)="picks.push($event); selected.set($event)"
  />`,
})
class Host {
  readonly from = day('2026-09-28');
  readonly to = day('2026-10-12');
  readonly selected = signal(this.to);
  readonly marked = new Set([day('2026-10-09')]);
  readonly picks: LocalDate[] = [];
}

describe('DayStrip', () => {
  async function render() {
    const f = TestBed.createComponent(Host);
    f.detectChanges();
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const days = () => Array.from(el.querySelectorAll<HTMLButtonElement>('[role=radio]'));
    const named = (start: string) =>
      days().find((d) => d.getAttribute('aria-label')!.startsWith(start))!;
    const checked = () =>
      days()
        .filter((d) => d.getAttribute('aria-checked') === 'true')
        .map((d) => d.getAttribute('aria-label'));
    return { f, host: f.componentInstance, el, days, named, checked };
  }

  const press = (target: HTMLElement, key: string) => {
    const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    target.dispatchEvent(e);
    TestBed.tick();
    return e;
  };

  it('is a radio group of every day from the first to the last, oldest first', async () => {
    const { el, days, checked } = await render();
    const group = el.querySelector('[role=radiogroup]')!;
    expect(group.getAttribute('aria-label')).toBe('Day');
    expect(days()).toHaveLength(15);
    expect(days()[0].getAttribute('aria-label')).toBe('Monday, September 28');
    expect(days().at(-1)!.getAttribute('aria-label')).toBe('Monday, October 12, today');
    expect(checked()).toEqual(['Monday, October 12, today']);
    // One tab stop: the day picked.
    expect(days().map((d) => d.tabIndex)).toEqual([...Array(14).fill(-1), 0]);
    // A month's name where it starts, and where the strip does.
    expect(Array.from(el.querySelectorAll('.month')).map((m) => m.textContent)).toEqual([
      'Sep',
      'Oct',
    ]);
    expect(el.querySelector('.month + .day')!.getAttribute('aria-label')).toBe(
      'Monday, September 28',
    );
  });

  it('marks days with something on them', async () => {
    const { named } = await render();
    expect(named('Friday, October 9').getAttribute('aria-label')).toBe(
      'Friday, October 9, workout logged',
    );
    expect(named('Friday, October 9').querySelector('.mark.on')).not.toBeNull();
    expect(named('Thursday, October 8').querySelector('.mark.on')).toBeNull();
  });

  it('picks a day on a tap, and says so once', async () => {
    const { f, host, named, checked } = await render();
    named('Friday, October 9').click();
    f.detectChanges();
    expect(host.picks).toEqual(['2026-10-09']);
    expect(checked()).toEqual(['Friday, October 9, workout logged']);
    // The day already picked is nothing new.
    named('Friday, October 9').click();
    expect(host.picks).toEqual(['2026-10-09']);
  });

  it('moves with the arrow keys, Home and End, and stops at either end', async () => {
    const { f, host, days, named } = await render();
    const step = (key: string) => {
      const e = press(
        days().find((d) => d.tabIndex === 0)!,
        key,
      );
      f.detectChanges();
      return e;
    };
    // Nothing after today.
    expect(step('ArrowRight').defaultPrevented).toBe(true);
    expect(host.picks).toEqual([]);
    step('ArrowLeft');
    expect(host.selected()).toBe('2026-10-11');
    expect(document.activeElement).toBe(named('Sunday, October 11'));
    step('Home');
    expect(host.selected()).toBe('2026-09-28');
    step('ArrowLeft');
    expect(host.selected()).toBe('2026-09-28');
    step('End');
    expect(host.selected()).toBe('2026-10-12');
    // Other keys are left alone.
    expect(step('a').defaultPrevented).toBe(false);
  });
});
