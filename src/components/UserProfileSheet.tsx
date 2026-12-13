import React, { useEffect, useMemo, useState } from "react";
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "./ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import type { User } from "../types/chat";
import { useTheme } from "../context/ThemeContext";

type CallMode = "audio" | "video";

type Props = {
  visible: boolean;
  user: User | null;
  isOnline: boolean;
  lastSeenAt: string | null;
  unread: number;
  onClose: () => void;
  onMessage: (user: User) => void;
  onCall: (user: User, mode: CallMode) => void;
};

const themes = {
  light: {
    overlay: "rgba(0,0,0,0.45)",
    background: "#FFFFFF",
    surface: "#F8FAF8",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    online: "#20A464",
    offline: "#D89B30",
    avatarBg: "#DDF5E5",
    avatarText: "#284B38",
    callBg: "#E6F6EC",
    videoBg: "#E0EAFF",
    videoIcon: "#2563EB",
    closeBg: "#F1F5F2",
    error: "#C43D3D",
  },
  dark: {
    overlay: "rgba(0,0,0,0.6)",
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    online: "#4DDA88",
    offline: "#F0BB57",
    avatarBg: "#284936",
    avatarText: "#C9F5D7",
    callBg: "#1B3A2A",
    videoBg: "#1E2A45",
    videoIcon: "#A5B4FC",
    closeBg: "#1C2720",
    error: "#FF8989",
  },
};
type ThemeColors = (typeof themes)["light"];

function isValidAvatarUri(uri: string | null | undefined): uri is string {
  if (!uri) return false;
  if (uri === "null" || uri === "undefined") return false;
  if (uri.trim().length === 0) return false;
  if (uri.startsWith("data:image")) return true;
  if (uri.startsWith("file://")) return true;
  if (uri.startsWith("http://")) return true;
  if (uri.startsWith("https://")) return true;
  if (uri.startsWith("content://")) return true;
  if (uri.startsWith("ph://")) return true;
  return false;
}

export function formatRelativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.floor((now - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} d ago`;
}

export default function UserProfileSheet({
  visible,
  user,
  isOnline,
  lastSeenAt,
  unread,
  onClose,
  onMessage,
  onCall,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [avatarFailed, setAvatarFailed] = useState(false);
  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.id, user?.avatar]);

  if (!user) return null;

  const validAvatar = isValidAvatarUri(user.avatar) && !avatarFailed;
  const initial = (user.name?.trim().charAt(0) || "?").toUpperCase();

  const statusText = isOnline
    ? "Online"
    : lastSeenAt
      ? `Last seen ${formatRelativeTime(lastSeenAt)}`
      : "Offline";
  const statusColor = isOnline ? theme.online : theme.offline;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <SafeAreaView edges={["bottom"]}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              accessibilityLabel="Close profile"
            >
              <Ionicons name="close" size={18} color={theme.secondaryText} />
            </TouchableOpacity>

            {/* Avatar */}
            <View style={styles.avatarWrap}>
              {validAvatar ? (
                <Image
                  source={{ uri: user.avatar as string }}
                  style={styles.avatarImage}
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Text style={styles.avatarInitial}>{initial}</Text>
                </View>
              )}
              <View
                style={[styles.statusDot, { backgroundColor: statusColor }]}
              />
            </View>

            {/* Name */}
            <Text style={styles.name} numberOfLines={1}>
              {user.name}
            </Text>

            {/* Status */}
            <Text style={[styles.status, { color: statusColor }]}>
              {statusText}
            </Text>

            {/* Unread badge */}
            {unread > 0 && (
              <View style={styles.unreadRow}>
                <View style={styles.unreadBadge}>
                  <Text style={styles.unreadBadgeText}>
                    {unread > 99 ? "99+" : unread}
                  </Text>
                </View>
                <Text style={styles.unreadText}>unread messages</Text>
              </View>
            )}

            {/* Actions */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: theme.callBg }]}
                onPress={() => onCall(user, "audio")}
                activeOpacity={0.75}
                accessibilityLabel="Audio call"
              >
                <Ionicons name="call" size={22} color={theme.accent} />
                <Text style={styles.actionLabel}>Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: theme.videoBg }]}
                onPress={() => onCall(user, "video")}
                activeOpacity={0.75}
                accessibilityLabel="Video call"
              >
                <Ionicons name="videocam" size={24} color={theme.videoIcon} />
                <Text style={styles.actionLabel}>Video</Text>
              </TouchableOpacity>
            </View>

            {/* Message (primary) */}
            <TouchableOpacity
              style={[styles.messageBtn, { backgroundColor: theme.accent }]}
              onPress={() => onMessage(user)}
              activeOpacity={0.85}
              accessibilityLabel="Open chat"
            >
              <Ionicons name="chatbubble" size={18} color="#FFFFFF" />
              <Text style={styles.messageBtnText}>Message</Text>
            </TouchableOpacity>
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: theme.overlay,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 24,
    },
    card: {
      width: "100%",
      maxWidth: 380,
      backgroundColor: theme.background,
      borderRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 8,
      paddingBottom: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    closeBtn: {
      alignSelf: "flex-end",
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: theme.closeBg,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 4,
    },
    avatarWrap: {
      alignSelf: "center",
      marginBottom: 12,
      position: "relative",
    },
    avatarImage: { width: 110, height: 110, borderRadius: 55 },
    avatarPlaceholder: {
      width: 110,
      height: 110,
      borderRadius: 55,
      backgroundColor: theme.avatarBg,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: {
      fontSize: 44,
      fontWeight: "800",
      color: theme.avatarText,
    },
    statusDot: {
      position: "absolute",
      right: 4,
      bottom: 6,
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 3,
      borderColor: theme.background,
    },
    name: {
      fontSize: 22,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
    },
    status: {
      fontSize: 13,
      fontWeight: "600",
      textAlign: "center",
      marginTop: 4,
    },
    unreadRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 10,
    },
    unreadBadge: {
      minWidth: 22,
      height: 22,
      paddingHorizontal: 6,
      borderRadius: 11,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    unreadBadgeText: {
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "800",
    },
    unreadText: {
      fontSize: 12,
      color: theme.secondaryText,
      fontWeight: "600",
    },
    actionsRow: {
      flexDirection: "row",
      gap: 12,
      marginTop: 20,
    },
    actionBtn: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingVertical: 14,
      borderRadius: 16,
    },
    actionLabel: {
      fontSize: 12,
      fontWeight: "700",
      color: theme.text,
    },
    messageBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      marginTop: 12,
      marginBottom: 6,
      paddingVertical: 14,
      borderRadius: 16,
    },
    messageBtnText: {
      color: "#FFFFFF",
      fontSize: 15,
      fontWeight: "700",
    },
  });
}