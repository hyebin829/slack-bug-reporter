import { IncomingSlackMessage, toNewReport } from './report-intake';

const base: IncomingSlackMessage = {
  channel: 'C123',
  ts: '1700000000.000100',
  user: 'U123',
  text: '로그인 버튼을 눌러도 반응이 없어요',
};

describe('toNewReport', () => {
  it('converts a plain channel message into a report', () => {
    expect(toNewReport(base)).toEqual({
      slackChannelId: 'C123',
      slackMessageTs: '1700000000.000100',
      slackUserId: 'U123',
      text: '로그인 버튼을 눌러도 반응이 없어요',
    });
  });

  it('trims surrounding whitespace', () => {
    expect(toNewReport({ ...base, text: '  버그  \n' })?.text).toBe('버그');
  });

  it.each<[string, Partial<IncomingSlackMessage>]>([
    ['edited or system messages (subtype)', { subtype: 'message_changed' }],
    ['bot messages', { bot_id: 'B123' }],
    ['thread replies', { thread_ts: '1699999999.000100' }],
    ['messages without a user', { user: undefined }],
    ['empty text', { text: '   ' }],
    ['missing text', { text: undefined }],
  ])('ignores %s', (_, override) => {
    expect(toNewReport({ ...base, ...override })).toBeNull();
  });

  it('accepts the parent message of a thread (thread_ts === ts)', () => {
    expect(toNewReport({ ...base, thread_ts: base.ts })).not.toBeNull();
  });
});
