import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ClaudeDrafterOptions,
  ClaudeIssueDrafter,
} from './claude-issue-drafter';
import { DraftsRepository } from './drafts.repository';
import { GAME_PROFILE, GameProfile, loadGameProfile } from './game-profile';
import { IssueDrafter } from './issue-drafter';
import { PrismaDraftsRepository } from './prisma-drafts.repository';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

// .env에 `KEY=`처럼 빈 값으로 있어도 기본값을 쓴다. (`??`는 빈 문자열을 그대로 둔다)
function setting(config: ConfigService, key: string, fallback: string): string {
  return config.get<string>(key) || fallback;
}

@Module({
  providers: [
    { provide: DraftsRepository, useClass: PrismaDraftsRepository },
    {
      provide: GAME_PROFILE,
      inject: [ConfigService],
      // 프로필이 잘못되면 워커가 시작할 때 바로 실패한다.
      useFactory: (config: ConfigService) =>
        loadGameProfile(
          setting(config, 'GAME_PROFILE', 'profiles/example.json'),
        ),
    },
    {
      provide: IssueDrafter,
      inject: [ConfigService, GAME_PROFILE],
      useFactory: (config: ConfigService, profile: GameProfile) => {
        // 평가에서 medium과 점수가 같고 더 싸고 빨라 low를 기본으로 한다. (ADR 0005)
        const effort = setting(config, 'ANTHROPIC_EFFORT', 'low');
        if (!(EFFORTS as readonly string[]).includes(effort)) {
          throw new Error(
            `ANTHROPIC_EFFORT must be one of ${EFFORTS.join(', ')}`,
          );
        }
        const options: ClaudeDrafterOptions = {
          apiKey: config.get<string>('ANTHROPIC_API_KEY') || undefined,
          model: setting(config, 'ANTHROPIC_MODEL', 'claude-opus-5-5'),
          effort: effort as ClaudeDrafterOptions['effort'],
        };
        return new ClaudeIssueDrafter(options, profile);
      },
    },
  ],
  exports: [DraftsRepository, IssueDrafter],
})
export class DraftsModule {}
