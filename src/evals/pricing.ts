// 100만 토큰당 달러. 단가가 바뀌면 여기만 고친다.
const PRICES: Record<string, { input: number; output: number }> = {
  'claude-opus-5-5': { input: 4, output: 20 },
};

// 예상 비용 계산용 가정. 실제 제보 #37이 입력 1,678 · 출력 278토큰이었다.
const ESTIMATE_TOKENS = { input: 2000, output: 400 };

function priceFor(model: string) {
  const key = Object.keys(PRICES).find((name) => model.startsWith(name));
  return key ? PRICES[key] : null;
}

export function costUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const price = priceFor(model);
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

export function estimateCostUsd(model: string, calls: number): number | null {
  return costUsd(
    model,
    ESTIMATE_TOKENS.input * calls,
    ESTIMATE_TOKENS.output * calls,
  );
}
