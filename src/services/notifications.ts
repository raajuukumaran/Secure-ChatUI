import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import Constants from "expo-constants";
import { AppState, Platform } from "react-native";

const MESSAGE_CHANNEL_ID = "messages_default_v2";
const CALL_CHANNEL_ID = "calls_default_v2";
const CHESS_INVITE_CHANNEL_ID = "chess_invites_v1";
const CHESS_INVITE_CATEGORY_ID = "chess_invite";
const TICTACTOE_INVITE_CHANNEL_ID = "tictactoe_invites_v1";
const TICTACTOE_INVITE_CATEGORY_ID = "tictactoe_invite";

export const CHESS_INVITE_ACCEPT_ACTION = "chess_invite_accept";
export const CHESS_INVITE_DECLINE_ACTION = "chess_invite_decline";
export const TICTACTOE_INVITE_ACCEPT_ACTION = "tictactoe_invite_accept";
export const TICTACTOE_INVITE_DECLINE_ACTION = "tictactoe_invite_decline";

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

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const isForegroundRemoteMessage =
        AppState.currentState === "active" &&
        ((notification.request.content.data?.type === "message" &&
          notification.request.content.data?.source !== "realtime") ||
          (notification.request.content.data?.type === "game_invite" &&
            notification.request.content.data?.source !== "realtime"));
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
  }
}

export async function showMessageNotification(
  senderName: string,
  message: string,
  senderId: string
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: senderName,
      body: message,
      sound: Platform.OS === "ios" ? "default" : undefined,
      data: { type: "message", senderId, source: "realtime" },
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

export function addChessInviteNotificationResponseListener(
  listener: (response: ChessInviteNotificationResponse) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const inviteResponse = getChessInviteResponse(response);
    if (inviteResponse) listener(inviteResponse);
  });
}

export async function getMessageNotificationSenderId(): Promise<string | null> {
  const response = await Notifications.getLastNotificationResponseAsync();
  const data = response?.notification.request.content.data;
  return data?.type === "message" && typeof data.senderId === "string"
    ? data.senderId
    : null;
}

export function addMessageNotificationResponseListener(
  listener: (senderId: string) => void,
): { remove: () => void } {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    if (data?.type === "message" && typeof data.senderId === "string") {
      listener(data.senderId);
    }
  });
}