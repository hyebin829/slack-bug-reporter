import { join } from 'node:path';
import { loadGameProfile } from '../drafts/game-profile';
import {
  CASE_TYPE_COUNTS,
  assertVerified,
  loadEvalCases,
  parseEvalCases,
} from './eval-case';

const LABELS = ['physics', 'ui'];
const valid = {
  id: 'normal-01',
  type: 'normal',
  report: '물체가 벽을 뚫어요',
  expected: {
    isBug: true,
    severity: 'high',
    labels: ['physics'],
    missingInfo: ['steps'],
  },
  humanVerified: true,
};

describe('parseEvalCases', () => {
  it('accepts a valid case', () => {
    expect(parseEvalCases([valid], LABELS)).toHaveLength(1);
  });

  it('rejects severity on a not-bug answer', () => {
    const notBug = { ...valid, expected: { isBug: false, severity: 'low' } };
    expect(() => parseEvalCases([notBug], LABELS)).toThrow();
  });

  it('rejects a label the profile does not have', () => {
    const bad = {
      ...valid,
      expected: { ...valid.expected, labels: ['audio'] },
    };
    expect(() => parseEvalCases([bad], LABELS)).toThrow(/audio/);
  });

  it('rejects duplicate ids', () => {
    expect(() => parseEvalCases([valid, valid], LABELS)).toThrow(/normal-01/);
  });
});

describe('assertVerified', () => {
  it('lists cases a person has not checked', () => {
    const cases = parseEvalCases(
      [
        { ...valid, humanVerified: false },
        { ...valid, id: 'normal-02' },
      ],
      LABELS,
    );
    expect(() => assertVerified(cases)).toThrow(/normal-01/);
  });
});

describe('evals/issue-draft/cases.json', () => {
  const root = join(__dirname, '../..');
  const profile = loadGameProfile(join(root, 'profiles/example.json'));

  it('follows the schema and the planned number of cases per type', () => {
    const cases = loadEvalCases(
      join(root, 'evals/issue-draft/cases.json'),
      Object.keys(profile.labels),
    );
    const counts: Record<string, number> = {};
    for (const c of cases) counts[c.type] = (counts[c.type] ?? 0) + 1;
    expect(counts).toEqual(CASE_TYPE_COUNTS);
  });
});
