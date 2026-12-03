import {
  DRAFTS_PER_USER_PER_HOUR,
  MAX_REPORT_LENGTH,
  draftSkipReason,
  isAllowedChannel,
  parseChannelAllowlist,
} from './intake-policy';
import { NewReport } from './report-intake';

const report: NewReport = {
  slackChannelId: 'C1',
  slackMessageTs: '1.0',
  slackUserId: 'U1',
  text: '물체가 벽에 끼어서 안 보여요',
  attachments: [],
};

describe('parseChannelAllowlist', () => {
  it('returns null (all channels) when unset or blank', () => {
    expect(parseChannelAllowlist(undefined)).toBeNull();
    expect(parseChannelAllowlist(' ')).toBeNull();
  });

  it('parses comma separated ids', () => {
    expect(parseChannelAllowlist('C1, C2,,')).toEqual(new Set(['C1', 'C2']));
  });
});

describe('isAllowedChannel', () => {
  it('allows every channel when the allowlist is null', () => {
    expect(isAllowedChannel('C9', null)).toBe(true);
  });

  it('allows only listed channels', () => {
    const allow = new Set(['C1']);
    expect(isAllowedChannel('C1', allow)).toBe(true);
    expect(isAllowedChannel('C2', allow)).toBe(false);
  });
});

describe('draftSkipReason', () => {
  it('drafts a normal report', () => {
    expect(draftSkipReason(report, 0)).toBeNull();
  });

  it('skips a report without text (files only)', () => {
    expect(draftSkipReason({ ...report, text: '' }, 0)).toBe('NO_TEXT');
  });

  it('skips a report longer than the limit instead of truncating it', () => {
    const text = 'a'.repeat(MAX_REPORT_LENGTH + 1);
    expect(draftSkipReason({ ...report, text }, 0)).toBe('TOO_LONG');
    expect(
      draftSkipReason({ ...report, text: 'a'.repeat(MAX_REPORT_LENGTH) }, 0),
    ).toBeNull();
  });

  it('skips when the user already reached the hourly limit', () => {
    expect(draftSkipReason(report, DRAFTS_PER_USER_PER_HOUR - 1)).toBeNull();
    expect(draftSkipReason(report, DRAFTS_PER_USER_PER_HOUR)).toBe(
      'RATE_LIMITED',
    );
  });
});
