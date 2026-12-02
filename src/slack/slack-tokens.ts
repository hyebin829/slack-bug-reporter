// 토큰이 설정되어 있는지 확인한다. .env.example처럼 접두사만 있으면 없는 것으로 본다.
export function hasToken(
  value: string | undefined,
  prefix: string,
): value is string {
  return value !== undefined && value.startsWith(prefix) && value !== prefix;
}
