import { readFileSync } from 'node:fs';
import { z } from 'zod';

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Severity = (typeof SEVERITIES)[number];

// 게임별 정보. 봇 코드는 어떤 게임에도 쓸 수 있게 두고, 게임 정보는 이 파일에서 읽는다.
// 실제 게임 프로필은 공개 레포에 두지 않는다 (.gitignore, check-secrets.sh). ADR 0003
export const GameProfileSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  // 라벨 키는 GitHub 라벨로도 쓰므로 소문자, 숫자, 하이픈만
  labels: z
    .record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.string().min(1))
    .refine((labels) => Object.keys(labels).length > 0, {
      message: 'labels must not be empty',
    }),
  severity: z.object({
    critical: z.string().min(1),
    high: z.string().min(1),
    medium: z.string().min(1),
    low: z.string().min(1),
  }),
});

export type GameProfile = z.infer<typeof GameProfileSchema>;

// Nest 주입 토큰: GameProfile
export const GAME_PROFILE = Symbol('GAME_PROFILE');

export function loadGameProfile(path: string): GameProfile {
  return GameProfileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
