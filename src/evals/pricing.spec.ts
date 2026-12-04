import { costUsd, estimateCostUsd } from './pricing';

describe('pricing', () => {
  it('computes cost from tokens for a known model', () => {
    // 입력 1,000,000 × $4 + 출력 100,000 × $20 / 1M = $6
    expect(costUsd('claude-opus-5-5', 1_000_000, 100_000)).toBeCloseTo(6);
  });

  it('matches dated model ids by prefix', () => {
    expect(costUsd('claude-opus-5-5-20261101', 1_000_000, 0)).toBeCloseTo(4);
  });

  it('returns null for an unknown model', () => {
    expect(costUsd('some-other-model', 1000, 1000)).toBeNull();
  });

  it('estimates with assumed tokens per call', () => {
    // (2,000 × $4 + 400 × $20) / 1M = $0.016 × 90회
    expect(estimateCostUsd('claude-opus-5-5', 90)).toBeCloseTo(1.44);
  });
});
