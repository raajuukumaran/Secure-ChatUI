import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { AppState, Platform } from "react-native";

const MESSAGE_CHANNEL_ID = "messages_default_v2";
const CALL_CHANNEL_ID = "calls_default_v2";

if (Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const isForegroundMessage =
        AppState.currentState === "active" &&
        notification.request.content.data?.type === "message";
      return {
        shouldShowAlert: !isForegroundMessage,
        shouldPlaySound: !isForegroundMessage,
        shouldSetBadge: !isForegroundMessage,
        shouldShowBanner: !isForegroundMessage,
        shouldShowList: !isForegroundMessage,
      };
    },
  });
}

export async function initializeNotifications(): Promise<void> {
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
      data: { type: "message", senderId },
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

export async function registerPushToken(): Promise<string | null> {
  if (!Device.isDevice) {
    console.warn("Push token registration requires a physical device.");
    return null;
  }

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