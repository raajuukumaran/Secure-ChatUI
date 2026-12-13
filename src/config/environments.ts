
import { Platform } from "react-native";

const PRODUCTION_SOCKET_URL = "https://secure-chat-backend-2-vidj.onrender.com";

const localSocketUrl = Platform.select({
  android: "http://10.0.2.2:5000",
  default: "http://localhost:5000",
});

const defaultSocketUrl = __DEV__
  ? localSocketUrl || "http://localhost:5000"
  : PRODUCTION_SOCKET_URL;

export const ENV = {
  SOCKET_URL: process.env.EXPO_PUBLIC_SOCKET_URL || defaultSocketUrl,

  APP_NAME: "SecureChat",
  MAX_NAME_LENGTH: 30,
  MAX_MESSAGE_LENGTH: 4000,
};
