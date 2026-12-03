import { IncomingSlackMessage, toNewReport } from './report-intake';

const base: IncomingSlackMessage = {
  channel: 'C123',
  ts: '1700000000.000100',
  user: 'U123',
  text: '로그인 버튼을 눌러도 반응이 없어요',
};

const image = {
  id: 'F1',
  name: 'shot.png',
  mimetype: 'image/png',
  size: 1234,
  url_private: 'https://files.slack.com/F1/shot.png',
};

describe('toNewReport', () => {
  it('converts a plain channel message into a report', () => {
    expect(toNewReport(base)).toEqual({
      slackChannelId: 'C123',
      slackMessageTs: '1700000000.000100',
      slackUserId: 'U123',
      text: '로그인 버튼을 눌러도 반응이 없어요',
      attachments: [],
    });
  });

  it('trims surrounding whitespace', () => {
    expect(toNewReport({ ...base, text: '  버그  \n' })?.text).toBe('버그');
  });

  it('accepts messages with files (file_share) and keeps file metadata', () => {
    const report = toNewReport({
      ...base,
      subtype: 'file_share',
      files: [image],
    });
    expect(report?.attachments).toEqual([
      {
        id: 'F1',
        name: 'shot.png',
        mimetype: 'image/png',
        size: 1234,
        urlPrivate: 'https://files.slack.com/F1/shot.png',
      },
    ]);
  });

  it('accepts a file-only message with empty text', () => {
    const report = toNewReport({
      ...base,
      subtype: 'file_share',
      text: '',
      files: [image],
    });
    expect(report).toMatchObject({ text: '', attachments: [{ id: 'F1' }] });
  });

  it('skips files without a private url', () => {
    const report = toNewReport({
      ...base,
      subtype: 'file_share',
      files: [{ ...image, url_private: undefined }],
    });
    expect(report?.attachments).toEqual([]);
  });

  it.each<[string, Partial<IncomingSlackMessage>]>([
    ['edited or system messages (subtype)', { subtype: 'message_changed' }],
    ['bot messages', { bot_id: 'B123' }],
    ['thread replies', { thread_ts: '1699999999.000100' }],
    ['messages without a user', { user: undefined }],
    ['empty text without files', { text: '   ' }],
    ['missing text without files', { text: undefined }],
  ])('ignores %s', (_, override) => {
    expect(toNewReport({ ...base, ...override })).toBeNull();
  });

  it('accepts the parent message of a thread (thread_ts === ts)', () => {
    expect(toNewReport({ ...base, thread_ts: base.ts })).not.toBeNull();
  });
});
