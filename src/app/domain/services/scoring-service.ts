import { round2 } from '../core/math';
import {
  addTotals,
  CATEGORY_INFO,
  CategoryScore,
  CategoryTotals,
  CategoryWeights,
  LogScore,
  SCORING_CATEGORIES,
  ScoringCategory,
  ZERO_TOTALS,
} from '../models/scoring';
import { WorkoutLog } from '../models/workout-log';
import { MetricExtractor } from './metric-extractor';

/**
 * Turns logs into fantasy points: each category earns its weight per par
 * (`weight × amount / par`), so with 25 points on running a 5 km run earns
 * 25 and a 10 km run 50. Points are linear in the amounts, so a week of
 * logs scores the same summed per log or all at once.
 */
export class ScoringService {
  scoreTotals(totals: CategoryTotals, weights: CategoryWeights): LogScore {
    const categories: CategoryScore[] = [];
    let total = 0;
    for (const category of SCORING_CATEGORIES) {
      const amount = totals[category];
      if (amount <= 0) continue;
      const points = round2(parPoints(weights, category, amount));
      categories.push({ category, amount, points });
      total += points;
    }
    return { categories, total: round2(total) };
  }

  scoreLog(log: WorkoutLog, weights: CategoryWeights): LogScore {
    return this.scoreTotals(MetricExtractor.extract(log), weights);
  }

  totalsOf(logs: Iterable<WorkoutLog>): CategoryTotals {
    let totals = ZERO_TOTALS;
    for (const log of logs) totals = addTotals(totals, MetricExtractor.extract(log));
    return totals;
  }

  /** One side's week: the points for everything it logged. */
  scoreWeek(logs: Iterable<WorkoutLog>, weights: CategoryWeights): LogScore {
    return this.scoreTotals(this.totalsOf(logs), weights);
  }

  /** Both sides of a matchup's week; `away` is null for a bye. */
  scoreMatchup(
    home: Iterable<WorkoutLog>,
    away: Iterable<WorkoutLog> | null,
    weights: CategoryWeights,
  ): { home: LogScore; away: LogScore | null } {
    return {
      home: this.scoreWeek(home, weights),
      away: away && this.scoreWeek(away, weights),
    };
  }
}

/** The points `amount` of `category` is worth: its weight per par. */
function parPoints(weights: CategoryWeights, category: ScoringCategory, amount: number): number {
  return (weights[category] * amount) / CATEGORY_INFO[category].par;
}
