import { z } from 'zod';
import { GameProfile, SEVERITIES } from './game-profile';

// 제보에 없어서 비워 둔 항목. 나중에 되묻기에 쓴다.
export const MISSING_INFO = [
  'steps',
  'expected',
  'actual',
  'environment',
] as const;

function draftShape(labels: z.ZodType<string>) {
  return {
    isBug: z.boolean(),
    title: z.string(),
    summary: z.string(),
    stepsToReproduce: z.array(z.string()),
    expected: z.string().nullable(),
    actual: z.string().nullable(),
    environment: z.string().nullable(),
    labels: z.array(labels),
    severity: z.enum(SEVERITIES),
    missingInfo: z.array(z.enum(MISSING_INFO)),
  };
}

// Claude 출력 형식. 라벨은 프로필의 키 중에서만 고를 수 있다.
export function makeIssueDraftSchema(profile: GameProfile) {
  const keys = Object.keys(profile.labels) as [string, ...string[]];
  return z.object(draftShape(z.enum(keys)));
}

// DB에 저장된 초안을 읽을 때 검사용. 프로필이 바뀌었을 수 있어 라벨은 문자열로 받는다.
export const StoredIssueDraftSchema = z.object(draftShape(z.string()));

export type IssueDraftContent = z.infer<typeof StoredIssueDraftSchema>;
