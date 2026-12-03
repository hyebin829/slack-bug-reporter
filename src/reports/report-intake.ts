// 슬랙 메시지 이벤트 중 이 모듈이 쓰는 필드만 뽑은 형태.
// Bolt 타입에 직접 의존하지 않아 테스트에서 쉽게 만들 수 있다.
export interface IncomingSlackFile {
  id: string;
  name?: string | null;
  mimetype?: string;
  size?: number;
  url_private?: string;
}

export interface IncomingSlackMessage {
  channel: string;
  ts: string;
  user?: string;
  text?: string;
  subtype?: string;
  bot_id?: string;
  thread_ts?: string;
  files?: IncomingSlackFile[];
}

export interface Attachment {
  id: string;
  name: string;
  mimetype: string;
  size: number;
  urlPrivate: string;
}

export interface NewReport {
  slackChannelId: string;
  slackMessageTs: string;
  slackUserId: string;
  text: string;
  attachments: Attachment[];
}

// 제보로 받는 subtype. 그 밖의 subtype(수정, 삭제, 입장 알림 등)은 제보가 아니다.
// file_share: 사진 등을 첨부한 메시지. 예전에는 subtype이 있으면 모두 무시해 사진 제보를 놓쳤다.
const ACCEPTED_SUBTYPES = new Set(['file_share']);

// 새 제보로 볼 메시지인지 판단한다. 제보가 아니면 null.
export function toNewReport(message: IncomingSlackMessage): NewReport | null {
  if (
    message.subtype !== undefined &&
    !ACCEPTED_SUBTYPES.has(message.subtype)
  ) {
    return null;
  }
  if (message.bot_id) return null;
  // 스레드 안의 답글은 새 제보가 아니다. (스레드 원글은 thread_ts === ts)
  if (message.thread_ts && message.thread_ts !== message.ts) return null;
  if (!message.user) return null;

  const text = message.text?.trim() ?? '';
  const attachments = (message.files ?? []).flatMap((file) =>
    file.url_private
      ? [
          {
            id: file.id,
            name: file.name ?? '',
            mimetype: file.mimetype ?? '',
            size: file.size ?? 0,
            urlPrivate: file.url_private,
          },
        ]
      : [],
  );
  if (!text && attachments.length === 0) return null;

  return {
    slackChannelId: message.channel,
    slackMessageTs: message.ts,
    slackUserId: message.user,
    text,
    attachments,
  };
}
