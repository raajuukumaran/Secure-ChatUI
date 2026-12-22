import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import Constants from "expo-constants";
import { AppState, Platform } from "react-native";

const MESSAGE_CHANNEL_ID = "messages_default_v2";
const CALL_CHANNEL_ID = "calls_default_v3";
const MESSAGE_CATEGORY_ID = "message_actions_v1";
const CALL_CATEGORY_ID = "incoming_call_v1";
const CHESS_INVITE_CHANNEL_ID = "chess_invites_v1";
const CHESS_INVITE_CATEGORY_ID = "chess_invite";
const TICTACTOE_INVITE_CHANNEL_ID = "tictactoe_invites_v1";
const TICTACTOE_INVITE_CATEGORY_ID = "tictactoe_invite";
const CARROM_INVITE_CHANNEL_ID = "carrom_invites_v1";
const CARROM_INVITE_CATEGORY_ID = "carrom_invite";
const RUMMY_INVITE_CHANNEL_ID = "rummy_invites_v1";
const RUMMY_INVITE_CATEGORY_ID = "rummy_invite";

export const CHESS_INVITE_ACCEPT_ACTION = "chess_invite_accept";
export const CHESS_INVITE_DECLINE_ACTION = "chess_invite_decline";
export const TICTACTOE_INVITE_ACCEPT_ACTION = "tictactoe_invite_accept";
export const TICTACTOE_INVITE_DECLINE_ACTION = "tictactoe_invite_decline";
export const CARROM_INVITE_ACCEPT_ACTION = "carrom_invite_accept";
export const CARROM_INVITE_DECLINE_ACTION = "carrom_invite_decline";
export const RUMMY_INVITE_ACCEPT_ACTION = "rummy_invite_accept";
export const RUMMY_INVITE_DECLINE_ACTION = "rummy_invite_decline";
export const MESSAGE_MARK_READ_ACTION = "message_mark_read";
export const MESSAGE_REPLY_ACTION = "message_reply";
export const CALL_ACCEPT_ACTION = "call_accept";
export const CALL_DECLINE_ACTION = "call_decline";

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

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const notificationType = notification.request.content.data?.type;
      const isForegroundRemoteMessage =
        AppState.currentState === "active" &&
        ((notificationType === "message" &&
          notification.request.content.data?.source !== "realtime") ||
          (notificationType === "game_invite" &&
            notification.request.content.data?.source !== "realtime") ||
          notificationType === "call");
      return {
        shouldShowAlert: !isForegroundRemoteMessage,
        shouldPlaySound: !isForegroundRemoteMessage,
        shouldSetBadge: !isForegroundRemoteMessage,
        shouldShowBanner: !isForegroundRemoteMessage,
        shouldShowList: !isForegroundRemoteMessage,
      };
    },
  });
}

export async function initializeNotifications(): Promise<void> {
  await Notifications.setNotificationCategoryAsync(MESSAGE_CATEGORY_ID, [
    {
      identifier: MESSAGE_MARK_READ_ACTION,
      buttonTitle: "Mark read",
      options: { opensAppToForeground: true },
    },
    {
      identifier: MESSAGE_REPLY_ACTION,
      buttonTitle: "Reply",
      textInput: { submitButtonTitle: "Send", placeholder: "Reply…" },
      options: { opensAppToForeground: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync(CALL_CATEGORY_ID, [
    {
      identifier: CALL_ACCEPT_ACTION,
      buttonTitle: "Answer",
      options: { opensAppToForeground: true },
    },
    {
      identifier: CALL_DECLINE_ACTION,
      buttonTitle: "Decline",
      options: { isDestructive: true, opensAppToForeground: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync(CHESS_INVITE_CATEGORY_ID, [
    {
      identifier: CHESS_INVITE_ACCEPT_ACTION,
      buttonTitle: "Accept",
      options: { opensAppToForeground: true },
    },
    {
      identifier: CHESS_INVITE_DECLINE_ACTION,
      buttonTitle: "Decline",
      options: { isDestructive: true, opensAppToForeground: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync(TICTACTOE_INVITE_CATEGORY_ID, [
    {
      identifier: TICTACTOE_INVITE_ACCEPT_ACTION,
      buttonTitle: "Accept",
      options: { opensAppToForeground: true },
    },
    {
      identifier: TICTACTOE_INVITE_DECLINE_ACTION,
      buttonTitle: "Decline",
      options: { isDestructive: true, opensAppToForeground: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync(CARROM_INVITE_CATEGORY_ID, [
    {
      identifier: CARROM_INVITE_ACCEPT_ACTION,
      buttonTitle: "Accept",
      options: { opensAppToForeground: true },
    },
    {
      identifier: CARROM_INVITE_DECLINE_ACTION,
      buttonTitle: "Decline",
      options: { isDestructive: true, opensAppToForeground: true },
    },
  ]);
  await Notifications.setNotificationCategoryAsync(RUMMY_INVITE_CATEGORY_ID, [
    {
      identifier: RUMMY_INVITE_ACCEPT_ACTION,
      buttonTitle: "Accept",
      options: { opensAppToForeground: true },
    },
    {
      identifier: RUMMY_INVITE_DECLINE_ACTION,
      buttonTitle: "Decline",
      options: { isDestructive: true, opensAppToForeground: true },
    },
  ]);

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(MESSAGE_CHANNEL_ID, {
      name: "Messages",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync(CALL_CHANNEL_ID, {
      name: "Incoming calls",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
      sound: "default",
    });
    await Notifications.setNotificationChannelAsync(CHESS_INVITE_CHANNEL_ID, {
      name: "Chess invites",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync(TICTACTOE_INVITE_CHANNEL_ID, {
      name: "Tic-Tac-Toe invites",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync(CARROM_INVITE_CHANNEL_ID, {
      name: "Carrom invites",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
    await Notifications.setNotificationChannelAsync(RUMMY_INVITE_CHANNEL_ID, {
      name: "Rummy invites",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

export async function showMessageNotification(
  senderName: string,
  message: string,
  senderId: string,
  messageId?: string,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: senderName,
      body: message,
      sound: Platform.OS === "ios" ? "default" : undefined,
      categoryIdentifier: MESSAGE_CATEGORY_ID,
      data: {
        type: "message",
        senderId,
        ...(messageId ? { messageId } : {}),
        source: "realtime",
      },
    },
    trigger: { channelId: MESSAGE_CHANNEL_ID },
  });
}

export async function showIncomingCallNotification(
  callerName: string,
  callId: string,
  mode: "audio" | "video"
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: mode === "video" ? "Incoming video call" : "Incoming audio call",
      body: `${callerName} is calling you`,
      sound: Platform.OS === "ios" ? "default" : undefined,
      sticky: true,
      categoryIdentifier: CALL_CATEGORY_ID,
      data: { type: "call", callId, mode },
    },
    trigger: { channelId: CALL_CHANNEL_ID },
  });
}

export async function showChessInviteNotification(
  fromName: string,
  from: string,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Chess invite",
      body: `${fromName} invited you to play`,
      sound: Platform.OS === "ios" ? "default" : undefined,
      categoryIdentifier: CHESS_INVITE_CATEGORY_ID,
      data: {
        type: "game_invite",
        game: "chess",
        from,
        fromName,
        source: "realtime",
      },
    },
    trigger: { channelId: CHESS_INVITE_CHANNEL_ID },
  });
}

export async function showTicTacToeInviteNotification(
  fromName: string,
  from: string,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Tic-Tac-Toe invite",
      body: `${fromName} invited you to play`,
      sound: Platform.OS === "ios" ? "default" : undefined,
      categoryIdentifier: TICTACTOE_INVITE_CATEGORY_ID,
      data: {
        type: "game_invite",
        game: "tictactoe",
        from,
        fromName,
        source: "realtime",
      },
    },
    trigger: { channelId: TICTACTOE_INVITE_CHANNEL_ID },
  });
}

export async function showCarromInviteNotification(
  fromName: string,
  from: string,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Carrom invite",
      body: `${fromName} invited you to play`,
      sound: Platform.OS === "ios" ? "default" : undefined,
      categoryIdentifier: CARROM_INVITE_CATEGORY_ID,
      data: {
        type: "game_invite",
        game: "carrom",
        from,
        fromName,
        source: "realtime",
      },
    },
    trigger: { channelId: CARROM_INVITE_CHANNEL_ID },
  });
}

export async function showRummyInviteNotification(
  fromName: string,
  from: string,
  lobbyId: string,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: "Rummy invite",
      body: `${fromName} invited you to a Rummy table`,
      sound: Platform.OS === "ios" ? "default" : undefined,
      categoryIdentifier: RUMMY_INVITE_CATEGORY_ID,
      data: {
        type: "game_invite",
        game: "rummy",
        lobbyId,
        from,
        fromName,
        source: "realtime",
      },
    },
    trigger: { channelId: RUMMY_INVITE_CHANNEL_ID },
  });
}

export async function registerPushToken(): Promise<string | null> {
  await initializeNotifications();
  const permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) {
    const requested = await Notifications.requestPermissionsAsync();
    if (!requested.granted) {
      console.warn("Notification permission was not granted.");
      return null;
    }
  }

  const projectId =
    Constants.easConfig?.projectId ??
    Constants.expoConfig?.extra?.eas?.projectId;

  if (!projectId) {
    console.warn(
      "Expo project ID is missing. Configure EAS before registering push tokens."
    );
    return null;
  }

  const token = await Notifications.getExpoPushTokenAsync({ projectId });
  return token.data;
}

function getRummyInviteResponse(
  response: Notifications.NotificationResponse | null,
): RummyInviteNotificationResponse | null {
  if (!response) return null;
  const data = response.notification.request.content.data;
  if (
    data?.type !== "game_invite" ||
    data.game !== "rummy" ||
    typeof data.lobbyId !== "string" ||
    !data.lobbyId.trim() ||
    typeof data.from !== "string" ||
    !data.from.trim()
  ) {
    return null;
  }
  const action =
    response.actionIdentifier === RUMMY_INVITE_ACCEPT_ACTION
      ? "accept"
      : response.actionIdentifier === RUMMY_INVITE_DECLINE_ACTION
        ? "decline"
        : "open";
  return {
    lobbyId: data.lobbyId,
    from: data.from,
    fromName: typeof data.fromName === "string" ? data.fromName : "A friend",
    action,
  };
}

export async function getLastRummyInviteNotificationResponse(): Promise<RummyInviteNotificationResponse | null> {
  return getRummyInviteResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearRummyInviteNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

export function addRummyInviteNotificationResponseListener(
  listener: (response: RummyInviteNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const inviteResponse = getRummyInviteResponse(response);
    if (inviteResponse) listener(inviteResponse);
  });
}

function getChessInviteResponse(
  response: Notifications.NotificationResponse | null,
): ChessInviteNotificationResponse | null {
  if (!response) return null;
  const data = response?.notification.request.content.data;
  if (
    data?.type !== "game_invite" ||
    data.game !== "chess" ||
    typeof data.from !== "string" ||
    data.from.trim().length === 0
  ) {
    return null;
  }

  const action =
    response.actionIdentifier === CHESS_INVITE_ACCEPT_ACTION
      ? "accept"
      : response.actionIdentifier === CHESS_INVITE_DECLINE_ACTION
        ? "decline"
        : "open";

  return {
    from: data.from,
    fromName: typeof data.fromName === "string" ? data.fromName : "A friend",
    action,
  };
}

export async function getLastChessInviteNotificationResponse(): Promise<ChessInviteNotificationResponse | null> {
  return getChessInviteResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearChessInviteNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

function getTicTacToeInviteResponse(
  response: Notifications.NotificationResponse | null,
): TicTacToeInviteNotificationResponse | null {
  if (!response) return null;
  const data = response.notification.request.content.data;
  if (
    data?.type !== "game_invite" ||
    data.game !== "tictactoe" ||
    typeof data.from !== "string" ||
    data.from.trim().length === 0
  ) {
    return null;
  }

  const action =
    response.actionIdentifier === TICTACTOE_INVITE_ACCEPT_ACTION
      ? "accept"
      : response.actionIdentifier === TICTACTOE_INVITE_DECLINE_ACTION
        ? "decline"
        : "open";

  return {
    from: data.from,
    fromName: typeof data.fromName === "string" ? data.fromName : "A friend",
    action,
  };
}

export async function getLastTicTacToeInviteNotificationResponse(): Promise<TicTacToeInviteNotificationResponse | null> {
  return getTicTacToeInviteResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearTicTacToeInviteNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

export function addTicTacToeInviteNotificationResponseListener(
  listener: (response: TicTacToeInviteNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const inviteResponse = getTicTacToeInviteResponse(response);
    if (inviteResponse) listener(inviteResponse);
  });
}

function getCarromInviteResponse(
  response: Notifications.NotificationResponse | null,
): CarromInviteNotificationResponse | null {
  if (!response) return null;
  const data = response.notification.request.content.data;
  if (
    data?.type !== "game_invite" ||
    data.game !== "carrom" ||
    typeof data.from !== "string" ||
    data.from.trim().length === 0
  ) {
    return null;
  }
  const action =
    response.actionIdentifier === CARROM_INVITE_ACCEPT_ACTION
      ? "accept"
      : response.actionIdentifier === CARROM_INVITE_DECLINE_ACTION
        ? "decline"
        : "open";
  return {
    from: data.from,
    fromName: typeof data.fromName === "string" ? data.fromName : "A friend",
    action,
  };
}

export async function getLastCarromInviteNotificationResponse(): Promise<CarromInviteNotificationResponse | null> {
  return getCarromInviteResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearCarromInviteNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

export function addCarromInviteNotificationResponseListener(
  listener: (response: CarromInviteNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const inviteResponse = getCarromInviteResponse(response);
    if (inviteResponse) listener(inviteResponse);
  });
}

export function addChessInviteNotificationResponseListener(
  listener: (response: ChessInviteNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const inviteResponse = getChessInviteResponse(response);
    if (inviteResponse) listener(inviteResponse);
  });
}

function getMessageResponse(
  response: Notifications.NotificationResponse | null,
): MessageNotificationResponse | null {
  if (!response) return null;
  const data = response.notification.request.content.data;
  if (data?.type !== "message" || typeof data.senderId !== "string") {
    return null;
  }
  const action =
    response.actionIdentifier === MESSAGE_MARK_READ_ACTION
      ? "mark_read"
      : response.actionIdentifier === MESSAGE_REPLY_ACTION
        ? "reply"
        : "open";
  return {
    notificationId: response.notification.request.identifier,
    senderId: data.senderId,
    ...(typeof data.messageId === "string" ? { messageId: data.messageId } : {}),
    action,
    ...(action === "reply" && response.userText
      ? { replyText: response.userText }
      : {}),
  };
}

export async function getLastMessageNotificationResponse(): Promise<MessageNotificationResponse | null> {
  return getMessageResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearMessageNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

export function addMessageNotificationResponseListener(
  listener: (response: MessageNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const messageResponse = getMessageResponse(response);
    if (messageResponse) listener(messageResponse);
  });
}

function getCallResponse(
  response: Notifications.NotificationResponse | null,
): CallNotificationResponse | null {
  if (!response) return null;
  const data = response.notification.request.content.data;
  if (data?.type !== "call" || typeof data.callId !== "string") return null;
  const action =
    response.actionIdentifier === CALL_ACCEPT_ACTION
      ? "accept"
      : response.actionIdentifier === CALL_DECLINE_ACTION
        ? "decline"
        : "open";
  return {
    notificationId: response.notification.request.identifier,
    callId: data.callId,
    action,
  };
}

export async function getLastCallNotificationResponse(): Promise<CallNotificationResponse | null> {
  return getCallResponse(await Notifications.getLastNotificationResponseAsync());
}

export async function clearCallNotificationResponse(): Promise<void> {
  await Notifications.clearLastNotificationResponseAsync();
}

export function addCallNotificationResponseListener(
  listener: (response: CallNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const callResponse = getCallResponse(response);
    if (callResponse) listener(callResponse);
  });
}

export async function dismissNotification(notificationId: string): Promise<void> {
  await Notifications.dismissNotificationAsync(notificationId);
}