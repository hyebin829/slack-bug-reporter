import { IssueDraftContent } from './issue-draft.schema';
import {
  draftFailedMessage,
  escapeSlack,
  formatDraftMessage,
  notBugMessage,
} from './slack-format';

const draft: IssueDraftContent = {
  isBug: true,
  title: '설정 버튼이 안 눌림',
  summary: '설정 버튼을 눌러도 반응이 없다.',
  stepsToReproduce: ['메인 화면 진입', '설정 버튼 누르기'],
  expected: '설정 창이 열림',
  actual: '반응 없음',
  environment: null,
  labels: ['ui'],
  severity: 'medium',
  missingInfo: ['environment'],
};

describe('escapeSlack', () => {
  it('neutralizes mentions and links', () => {
    expect(escapeSlack('<!channel> <@U123> <https://x.io|클릭> a&b')).toBe(
      '&lt;!channel&gt; &lt;@U123&gt; &lt;https://x.io|클릭&gt; a&amp;b',
    );
  });
});

describe('formatDraftMessage', () => {
  it('shows every field', () => {
    const text = formatDraftMessage(3n, draft);
    expect(text).toContain('이슈 초안 (제보 #3)');
    expect(text).toContain('설정 버튼이 안 눌림');
    expect(text).toContain('1. 메인 화면 진입\n2. 설정 버튼 누르기');
    expect(text).toContain('설정 창이 열림');
    expect(text).toContain('`ui`');
    expect(text).toContain('medium');
    expect(text).toContain('부족한 정보: 환경');
  });

  it('marks empty fields instead of hiding them', () => {
    const text = formatDraftMessage(3n, {
      ...draft,
      stepsToReproduce: [],
      expected: null,
      missingInfo: ['steps', 'expected', 'environment'],
    });
    expect(text).toContain('*재현 절차*\n_제보에 없음_');
    expect(text).toContain('*기대 결과* _제보에 없음_');
  });

  it('escapes model output so an injected mention cannot notify anyone', () => {
    const text = formatDraftMessage(3n, { ...draft, title: '<!here> 긴급' });
    expect(text).not.toContain('<!here>');
    expect(text).toContain('&lt;!here&gt;');
  });
});

describe('notice messages', () => {
  it('explains when the message is not a bug or drafting failed', () => {
    expect(notBugMessage(3n)).toContain('버그 제보로 보이지 않아');
    expect(draftFailedMessage(3n)).toContain('이슈 초안을 만들지 못했어요');
  });
});
