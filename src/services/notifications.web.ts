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

export async function registerPushToken(): Promise<string | null> {
  return null;
}

export async function getMessageNotificationSenderId(): Promise<string | null> {
  return null;
}

export function addMessageNotificationResponseListener(
  _listener: (senderId: string) => void,
): { remove: () => void } {
  return { remove() {} };
}
