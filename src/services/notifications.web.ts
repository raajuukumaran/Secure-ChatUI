export type ChessInviteNotificationResponse = {
  from: string;
  fromName: string;
  action: "accept" | "decline" | "open";
};
export type TicTacToeInviteNotificationResponse = {
  from: string;
  fromName: string;
  action: "accept" | "decline" | "open";
};
export type CarromInviteNotificationResponse = {
  from: string;
  fromName: string;
  action: "accept" | "decline" | "open";
};
export type RummyInviteNotificationResponse = {
  lobbyId: string;
  from: string;
  fromName: string;
  action: "accept" | "decline" | "open";
};
export type MessageNotificationResponse = {
  notificationId: string;
  senderId: string;
  messageId?: string;
  action: "open" | "mark_read" | "reply";
  replyText?: string;
};
export type CallNotificationResponse = {
  notificationId: string;
  callId: string;
  action: "open" | "accept" | "decline";
};

export async function initializeNotifications(): Promise<void> {}

export async function showMessageNotification(
  _senderName: string,
  _message: string,
  _senderId: string,
  _messageId?: string,
): Promise<void> {}

export async function showIncomingCallNotification(
  _callerName: string,
  _callId: string,
  _mode: "audio" | "video",
): Promise<void> {}

export async function showChessInviteNotification(
  _fromName: string,
  _from: string,
): Promise<void> {}

export async function showTicTacToeInviteNotification(
  _fromName: string,
  _from: string,
): Promise<void> {}

export async function showCarromInviteNotification(
  _fromName: string,
  _from: string,
): Promise<void> {}

export async function showRummyInviteNotification(
  _fromName: string,
  _from: string,
  _lobbyId: string,
): Promise<void> {}

export async function registerPushToken(): Promise<string | null> {
  return null;
}

export async function getLastChessInviteNotificationResponse(): Promise<ChessInviteNotificationResponse | null> {
  return null;
}

export async function clearChessInviteNotificationResponse(): Promise<void> {}

export async function getLastTicTacToeInviteNotificationResponse(): Promise<TicTacToeInviteNotificationResponse | null> {
  return null;
}

export async function clearTicTacToeInviteNotificationResponse(): Promise<void> {}

export async function getLastCarromInviteNotificationResponse(): Promise<CarromInviteNotificationResponse | null> {
  return null;
}

export async function clearCarromInviteNotificationResponse(): Promise<void> {}

export async function getLastRummyInviteNotificationResponse(): Promise<RummyInviteNotificationResponse | null> {
  return null;
}

export async function clearRummyInviteNotificationResponse(): Promise<void> {}

export function addTicTacToeInviteNotificationResponseListener(
  _listener: (response: TicTacToeInviteNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export function addChessInviteNotificationResponseListener(
  _listener: (response: ChessInviteNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export function addCarromInviteNotificationResponseListener(
  _listener: (response: CarromInviteNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export function addRummyInviteNotificationResponseListener(
  _listener: (response: RummyInviteNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export async function getLastMessageNotificationResponse(): Promise<MessageNotificationResponse | null> {
  return null;
}

export async function clearMessageNotificationResponse(): Promise<void> {}

export function addMessageNotificationResponseListener(
  _listener: (response: MessageNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export async function getLastCallNotificationResponse(): Promise<CallNotificationResponse | null> {
  return null;
}

export async function clearCallNotificationResponse(): Promise<void> {}

export function addCallNotificationResponseListener(
  _listener: (response: CallNotificationResponse) => void,
): { remove: () => void } {
  return { remove() {} };
}

export async function dismissNotification(_notificationId: string): Promise<void> {}
