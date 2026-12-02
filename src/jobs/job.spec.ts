import { retryDelayMs } from './job';

describe('retryDelayMs', () => {
  it('doubles the delay on each attempt', () => {
    expect([1, 2, 3, 4].map(retryDelayMs)).toEqual([
      10_000, 20_000, 40_000, 80_000,
    ]);
  });

  it('caps the delay at 10 minutes', () => {
    expect(retryDelayMs(20)).toBe(600_000);
  });
});
