import { describe, expect, it } from 'vitest';
import { calculatePredictionPoints } from './matchSimulator.js';

describe('prediction bucket scoring', () => {
  it.each([
    [5, '0-5', 10],
    [5, '6-10', 3],
    [5, '11+', 0],
    [6, '0-5', 3],
    [10, '6-10', 10],
    [11, '11+', 10],
    [11, '6-10', 3],
  ])(
    'scores %s over-runs prediction %s as %s points',
    (runs, bucket, points) => {
      expect(calculatePredictionPoints(runs, bucket)).toBe(points);
    }
  );
});
