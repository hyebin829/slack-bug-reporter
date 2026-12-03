import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadGameProfile } from './game-profile';

const valid = {
  name: '테스트 게임',
  description: '테스트용 게임',
  labels: { crash: '게임이 꺼짐', ui: '버튼, 메뉴 문제' },
  severity: {
    critical: '꺼짐',
    high: '핵심 기능 불가',
    medium: '불편함',
    low: '사소함',
  },
};

function write(content: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'profile-'));
  const path = join(dir, 'profile.json');
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe('loadGameProfile', () => {
  it('loads a valid profile', () => {
    expect(loadGameProfile(write(valid))).toEqual(valid);
  });

  it('loads the public example profile', () => {
    const profile = loadGameProfile('profiles/example.json');
    expect(Object.keys(profile.labels).length).toBeGreaterThan(0);
  });

  it.each([
    ['no labels', { ...valid, labels: {} }],
    ['label key with spaces', { ...valid, labels: { 'bad key': 'x' } }],
    ['missing severity level', { ...valid, severity: { critical: 'x' } }],
    ['empty description', { ...valid, description: '' }],
  ])('rejects a profile with %s', (_, content) => {
    expect(() => loadGameProfile(write(content))).toThrow();
  });
});
