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

export async function initializeNotifications(): Promise<void> {}

export async function showMessageNotification(
  _senderName: string,
  _message: string,
  _senderId: string,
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

export async function getMessageNotificationSenderId(): Promise<string | null> {
  return null;
}

export function addMessageNotificationResponseListener(
  _listener: (senderId: string) => void,
): { remove: () => void } {
  return { remove() {} };
}
