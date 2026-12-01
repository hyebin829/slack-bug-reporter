// 슬랙 메시지 이벤트 중 이 모듈이 쓰는 필드만 뽑은 형태.
// Bolt 타입에 직접 의존하지 않아 테스트에서 쉽게 만들 수 있다.
export interface IncomingSlackMessage {
  channel: string;
  ts: string;
  user?: string;
  text?: string;
  subtype?: string;
  bot_id?: string;
  thread_ts?: string;
}

export interface NewReport {
  slackChannelId: string;
  slackMessageTs: string;
  slackUserId: string;
  text: string;
}

// 새 제보로 볼 메시지인지 판단한다. 제보가 아니면 null.
export function toNewReport(message: IncomingSlackMessage): NewReport | null {
  // 수정·삭제·입장 알림·봇 메시지 등은 subtype이 붙는다.
  if (message.subtype !== undefined) return null;
  if (message.bot_id) return null;
  // 스레드 안의 답글은 새 제보가 아니다. (스레드 원글은 thread_ts === ts)
  if (message.thread_ts && message.thread_ts !== message.ts) return null;
  if (!message.user) return null;

  const text = message.text?.trim();
  if (!text) return null;

  return {
    slackChannelId: message.channel,
    slackMessageTs: message.ts,
    slackUserId: message.user,
    text,
  };
}
