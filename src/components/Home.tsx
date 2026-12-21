import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";
import { ScaledText as Text } from "./ScaledText";

import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";

import type { User } from "../types/chat";
import UserList from "./UserList";
import { useTheme } from "../context/ThemeContext";
import CallHistoryTab from "./CallHistoryTab";
import StatusTab from "./StatusTab";

type CallMode = "audio" | "video";

type Props = {
  currentUser: User | null;
  socket: Socket | null;
  users: User[];
  onlineCount: number;
  connected: boolean;
  joining: boolean;
  error: string;
  onJoin: (name: string) => void;
  onSelectUser: (user: User) => void;
  onLeave: () => void;
  onOpenProfile: () => void;
  onOpenSummary: () => void;
  unreadCounts?: Record<string, number>;
  lastMessages?: Record<string, string>;
  isRestoring?: boolean;

  // <-- NEW: forwarded to UserList so the profile sheet can start calls
  onCallUser?: (user: User, mode: CallMode) => void;
  onRequestLastSeen?: (userId: string) => void;
  lastSeenMap?: Record<string, string>;
};

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    inputBackground: "#F3F6F4",
    text: "#153C2B",
    bodyText: "#20392C",
    secondaryText: "#748079",
    mutedText: "#87928A",
    accent: "#168553",
    border: "#E5EBE7",
    skeleton: "#E6ECE8",
    online: "#20A464",
    offline: "#DC5555",
    badgeBackground: "#E6F6EC",
    leaveBackground: "#F3F6F4",
    error: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    inputBackground: "#1C2720",
    text: "#E8F2EB",
    bodyText: "#DCE9DF",
    secondaryText: "#A4B3A8",
    mutedText: "#87968B",
    accent: "#63D995",
    border: "#29372E",
    skeleton: "#26332B",
    online: "#4DDA88",
    offline: "#FF7777",
    badgeBackground: "#203B2A",
    leaveBackground: "#2B2222",
    error: "#FF8989",
  },
};

type ThemeColors = (typeof themes)["light"];
type Tab = "online" | "all";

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

export default function Home({
  currentUser,
  socket,
  users,
  onlineCount,
  connected,
  joining,
  error,
  onJoin,
  onSelectUser,
  onLeave,
  onOpenProfile,
  onOpenSummary,
  unreadCounts = {},
  lastMessages = {},
  isRestoring = false,
  onCallUser,               // <-- NEW
  onRequestLastSeen,
  lastSeenMap = {},         // <-- NEW
}: Props) {
  const [tab, setTab] = useState<Tab>("all");
  const [mainTab, setMainTab] = useState<"chats" | "calls" | "status">("chats");
  const [avatarFailed, setAvatarFailed] = useState(false);

  const systemColorScheme = useColorScheme();
  const { appTheme, profilePic } = useTheme();

  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";

  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const ownAvatarUri = useMemo<string | null>(() => {
    if (isValidAvatarUri(profilePic)) return profilePic;
    if (isValidAvatarUri(currentUser?.avatar)) return currentUser!.avatar!;
    return null;
  }, [profilePic, currentUser?.avatar]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [ownAvatarUri]);

  const hasValidAvatar = ownAvatarUri !== null && !avatarFailed;

  const statusBar = (
    <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />
  );

  if (!currentUser) {
    return (
      <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
        {statusBar}
        <View style={styles.fallbackWrap}>
          <ActivityIndicator size="large" color={theme.accent} />
          <Text style={styles.fallbackText}>Finishing setup…</Text>
        </View>
      </SafeAreaView>
    );
  }

  const visibleUsers =
    tab === "online"
      ? users.filter((user) => user.online)
      : users;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {statusBar}
      <View style={styles.screen}>
        <View style={styles.topBar}>
          <View style={styles.headerInfo}>
            <View style={styles.brandRow}>
              <Image
                source={require("../../assets/images/appllogo.png")}
                style={styles.smallLogo}
                resizeMode="contain"
                accessibilityLabel="SecureChat logo"
              />
              <Text style={styles.brand}>SecureChat</Text>
            </View>

            <Text style={styles.subtitle} numberOfLines={1}>
              Joined as {currentUser.name}
            </Text>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.summaryButton}
              onPress={onOpenSummary}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open activity summary"
            >
              <Ionicons name="sparkles-outline" size={17} color={theme.accent} />
              <Text style={styles.summaryButtonText}>Summary</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.menuButton}
              onPress={onOpenProfile}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Open profile and settings"
            >
              {hasValidAvatar ? (
                <Image
                  source={{ uri: ownAvatarUri as string }}
                  style={styles.profilePicSmall}
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <View style={styles.menuIconWrapper}>
                  <Ionicons
                    name="ellipsis-vertical"
                    size={22}
                    color={theme.text}
                  />
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.mainContent}>
          {mainTab === "chats" ? (
            <>
              <View style={styles.tabBar}>
                <TouchableOpacity
                  style={[styles.tab, tab === "online" && styles.tabActive]}
                  onPress={() => setTab("online")}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.tabLabel,
                      tab === "online" && styles.tabLabelActive,
                    ]}
                  >
                    Online ({isRestoring ? "…" : onlineCount})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tab, tab === "all" && styles.tabActive]}
                  onPress={() => setTab("all")}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.tabLabel,
                      tab === "all" && styles.tabLabelActive,
                    ]}
                  >
                    All Users ({isRestoring ? "…" : users.length})
                  </Text>
                </TouchableOpacity>
              </View>

              {!!error && (
                <View style={styles.connectionNotice}>
                  <Ionicons
                    name={connected ? "alert-circle-outline" : "cloud-offline-outline"}
                    size={17}
                    color={theme.error}
                  />
                  <Text style={styles.connectionNoticeText}>{error}</Text>
                </View>
              )}

              <View style={styles.userListContainer}>
                {isRestoring ? (
                  <View
                    style={styles.skeletonContainer}
                    accessible
                    accessibilityLabel="Loading saved chats"
                  >
                    <View style={styles.skeletonSearch} />
                    <View style={styles.skeletonSectionHeader}>
                      <View style={styles.skeletonSectionTitle} />
                      <View style={styles.skeletonCount} />
                    </View>
                    {[0, 1, 2, 3, 4].map((row) => (
                      <View key={row}>
                        <View style={styles.skeletonRow}>
                          <View style={styles.skeletonAvatar} />
                          <View style={styles.skeletonUserInfo}>
                            <View style={styles.skeletonName} />
                            <View style={styles.skeletonPreview} />
                          </View>
                          <View style={styles.skeletonTrailing} />
                        </View>
                        {row < 4 && <View style={styles.skeletonDivider} />}
                      </View>
                    ))}
                  </View>
                ) : (
                  <UserList
                    users={visibleUsers}
                    currentUserId={currentUser.id}
                    onSelectUser={onSelectUser}
                    onCallUser={onCallUser}
                    lastSeenMap={lastSeenMap}
                    onRequestLastSeen={onRequestLastSeen}
                    unreadCounts={unreadCounts}
                    lastMessages={lastMessages}
                  />
                )}
              </View>

              <View style={styles.footerContainer}>
                <View style={styles.footerDivider} />
                <Text style={styles.footer}>
                  {!connected
                    ? "Showing users cached on this device. Online status is unavailable offline."
                    : tab === "online"
                      ? "Only currently connected users appear here."
                      : "All registered users are listed, whether online or offline."}
                </Text>
              </View>
            </>
          ) : mainTab === "calls" ? (
            <CallHistoryTab
              socket={socket}
              connected={connected}
              users={users}
              onCallUser={onCallUser}
            />
          ) : (
            <StatusTab
              socket={socket}
              connected={connected}
              currentUser={currentUser}
              users={users}
            />
          )}
        </View>

        <View style={styles.bottomTabBar}>
          {(
            [
              ["chats", "Chats", "chatbubbles-outline"],
              ["calls", "Calls", "call-outline"],
              ["status", "Status", "radio-button-on-outline"],
            ] as const
          ).map(([key, label, icon]) => {
            const selected = mainTab === key;
            return (
              <TouchableOpacity
                key={key}
                style={styles.bottomTab}
                onPress={() => setMainTab(key)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
              >
                <Ionicons
                  name={icon}
                  size={21}
                  color={selected ? theme.accent : theme.secondaryText}
                />
                <Text
                  style={[
                    styles.bottomTabLabel,
                    selected && styles.bottomTabLabelActive,
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    screen: { flex: 1, minHeight: 0, backgroundColor: theme.background },
    mainContent: { flex: 1, minHeight: 0, backgroundColor: theme.background },
    topBar: {
      minHeight: 76,
      paddingHorizontal: 18,
      paddingVertical: 12,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: theme.background,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    headerInfo: { flex: 1, minWidth: 0, marginRight: 12 },
    brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    smallLogo: { width: 30, height: 30 },
    brand: { fontSize: 21, fontWeight: "800", color: theme.text },
    subtitle: { fontSize: 12, color: theme.secondaryText, marginTop: 4 },
    headerActions: { flexDirection: "row", alignItems: "center", gap: 8 },
    summaryButton: {
      height: 40,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      borderRadius: 20,
      backgroundColor: theme.surface,
    },
    summaryButtonText: { color: theme.accent, fontSize: 12, fontWeight: "700" },
    menuButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 20,
      backgroundColor: theme.surface,
      overflow: "hidden",
    },
    menuIconWrapper: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
    },
    profilePicSmall: {
      width: 40,
      height: 40,
      borderRadius: 20,
    },
    tabBar: {
      flexDirection: "row",
      paddingHorizontal: 16,
      paddingVertical: 8,
      gap: 8,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
      backgroundColor: theme.background,
    },
    connectionNotice: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: theme.surface,
    },
    connectionNoticeText: {
      flex: 1,
      color: theme.error,
      fontSize: 12,
    },
    tab: {
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: theme.surface,
    },
    tabActive: { backgroundColor: theme.accent },
    tabLabel: { fontSize: 12, fontWeight: "700", color: theme.secondaryText },
    tabLabelActive: { color: "#FFFFFF" },
    userListContainer: {
      flex: 1,
      minHeight: 0,
      backgroundColor: theme.background,
    },
    skeletonContainer: { flex: 1, minHeight: 0 },
    skeletonSearch: {
      height: 44,
      marginHorizontal: 16,
      marginTop: 8,
      borderRadius: 13,
      backgroundColor: theme.skeleton,
    },
    skeletonSectionHeader: {
      minHeight: 40,
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 6,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    skeletonSectionTitle: {
      width: 44,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.skeleton,
    },
    skeletonCount: {
      width: 18,
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.skeleton,
    },
    skeletonRow: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingVertical: 9,
    },
    skeletonAvatar: {
      width: 48,
      height: 48,
      borderRadius: 24,
      backgroundColor: theme.skeleton,
    },
    skeletonUserInfo: {
      flex: 1,
      marginLeft: 12,
      gap: 8,
    },
    skeletonName: {
      width: "58%",
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.skeleton,
    },
    skeletonPreview: {
      width: "82%",
      height: 8,
      borderRadius: 4,
      backgroundColor: theme.skeleton,
    },
    skeletonTrailing: {
      width: 18,
      height: 8,
      marginLeft: 6,
      borderRadius: 4,
      backgroundColor: theme.skeleton,
    },
    skeletonDivider: {
      height: StyleSheet.hairlineWidth,
      marginLeft: 64,
      backgroundColor: theme.border,
    },
    footerContainer: { flexShrink: 0, backgroundColor: theme.background },
    footerDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.border,
    },
    footer: {
      textAlign: "center",
      fontSize: 11,
      color: theme.mutedText,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    bottomTabBar: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-around",
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
      backgroundColor: theme.background,
    },
    bottomTab: {
      minWidth: 76,
      minHeight: 54,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
    },
    bottomTabLabel: {
      color: theme.secondaryText,
      fontSize: 10,
      fontWeight: "600",
    },
    bottomTabLabelActive: { color: theme.accent, fontWeight: "800" },
    fallbackWrap: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
    },
    fallbackText: {
      fontSize: 13,
      color: theme.secondaryText,
      fontWeight: "600",
    },
  });
}