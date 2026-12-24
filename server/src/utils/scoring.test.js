
import { describe, it, expect } from 'vitest';

import {
  isLegalDelivery,
  calculateTotalRuns,
  calculateWickets,
  calculateLegalBalls,
  calculateOvers,
  calculateRunRate,
  calculateScore,
} from './scoring.js';

describe('Cricket Scoring Engine', () => {
  const sampleBalls = [
    { runs: 1, extra: null, wicket: false },
    { runs: 4, extra: null, wicket: false },
    { runs: 1, extra: null, wicket: false },
    { runs: 2, extra: null, wicket: false },
    { runs: 1, extra: null, wicket: false },
    { runs: 1, extra: 'wide', wicket: false },
    { runs: 0, extra: null, wicket: false },
  ];

  it('should identify legal deliveries correctly', () => {
    expect(isLegalDelivery({ extra: null })).toBe(true);
    expect(isLegalDelivery({ extra: 'wide' })).toBe(false);
    expect(isLegalDelivery({ extra: 'no-ball' })).toBe(false);
    expect(isLegalDelivery({ extra: 'NO_BALL' })).toBe(false);
  });

  it('should calculate total runs', () => {
    expect(calculateTotalRuns(sampleBalls)).toBe(10);
  });

  it('should calculate wickets', () => {
    expect(calculateWickets(sampleBalls)).toBe(0);
  });

  it('should count legal deliveries', () => {
    expect(calculateLegalBalls(sampleBalls)).toBe(6);
  });

  it('should calculate overs', () => {
    expect(calculateOvers(sampleBalls)).toBe('1.0');
  });

  it('should calculate run rate', () => {
    expect(calculateRunRate(sampleBalls)).toBe(10);
  });

  it('should calculate the complete score', () => {
    expect(calculateScore(sampleBalls)).toEqual({
      runs: 10,
      wickets: 0,
      overs: '1.0',
      legalBalls: 6,
      runRate: 10,
    });
  });

  it('should exclude wides and no-balls from legal balls but include their runs', () => {
    const balls = [
      { runs: 1, extra: 'wide', wicket: false },
      { runs: 2, extra: 'no-ball', wicket: false },
      { runs: 4, extra: null, wicket: true },
    ];

    expect(calculateScore(balls)).toEqual({
      runs: 7,
      wickets: 1,
      overs: '0.1',
      legalBalls: 1,
      runRate: 42,
    });
  });

  it('should return zero run rate when no legal deliveries have been bowled', () => {
    expect(calculateRunRate([{ runs: 1, extra: 'wide' }])).toBe(0);
  });
});
