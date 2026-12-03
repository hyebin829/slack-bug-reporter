import { GameProfile } from './game-profile';
import { makeIssueDraftSchema } from './issue-draft.schema';

const profile: GameProfile = {
  name: 'g',
  description: 'd',
  labels: { crash: 'c', ui: 'u' },
  severity: { critical: 'a', high: 'b', medium: 'c', low: 'd' },
};

const draft = {
  isBug: true,
  title: '설정 버튼이 안 눌림',
  summary: '설정 버튼을 눌러도 반응이 없다.',
  stepsToReproduce: [],
  expected: null,
  actual: '반응 없음',
  environment: null,
  labels: ['ui'],
  severity: 'medium',
  missingInfo: ['steps', 'expected', 'environment'],
};

describe('makeIssueDraftSchema', () => {
  const schema = makeIssueDraftSchema(profile);

  it('accepts a draft using profile labels', () => {
    expect(schema.parse(draft)).toEqual(draft);
  });

  it('rejects labels that are not in the profile', () => {
    expect(() => schema.parse({ ...draft, labels: ['physics'] })).toThrow();
  });

  it('rejects unknown severity and missing-info values', () => {
    expect(() => schema.parse({ ...draft, severity: 'urgent' })).toThrow();
    expect(() => schema.parse({ ...draft, missingInfo: ['logs'] })).toThrow();
  });
});
