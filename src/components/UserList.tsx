import React, { useMemo, useState } from "react";
import {
  FlatList,
  Image,
  Platform,
  StyleSheet,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "./ScaledText";
import { Ionicons } from "@expo/vector-icons";
import type { User } from "../types/chat";
import { useTheme } from "../context/ThemeContext";
import UserProfileSheet, { formatRelativeTime } from "./UserProfileSheet";

type CallMode = "audio" | "video";

type Props = {
  users: User[];
  currentUserId: string;
  onSelectUser: (user: User) => void;
  onCallUser?: (user: User, mode: CallMode) => void;
  onRequestLastSeen?: (userId: string) => void;
  unreadCounts?: Record<string, number>;
  lastMessages?: Record<string, string>;
  lastSeenMap?: Record<string, string>;
};

const themes = {
  light: {
    background: "#FFFFFF",
    searchBackground: "#F2F6F3",
    text: "#25382D",
    secondaryText: "#7C8981",
    mutedText: "#8A968E",
    accent: "#168553",
    avatarBackground: "#DDF5E5",
    avatarText: "#284B38",
    online: "#20A464",
    separator: "#E5EBE7",
    input: "#20392C",
    placeholder: "#87928A",
    badgeBackground: "#168553",
    badgeText: "#FFFFFF",
    pressed: "#EAF4ED",
  },
  dark: {
    background: "#101713",
    searchBackground: "#1C2720",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    mutedText: "#87968B",
    accent: "#63D995",
    avatarBackground: "#284936",
    avatarText: "#C9F5D7",
    online: "#4DDA88",
    separator: "#29372E",
    input: "#E8F2EB",
    placeholder: "#84958A",
    badgeBackground: "#63D995",
    badgeText: "#101713",
    pressed: "#25372B",
  },
};

type ThemeColors = (typeof themes)["light"];

function normalizeAvatarUri(uri: string | null | undefined): string | null {
  const normalized = uri?.trim();
  if (!normalized || normalized === "null" || normalized === "undefined") {
    return null;
  }
  const lowerCaseUri = normalized.toLowerCase();
  if (
    lowerCaseUri.startsWith("data:image") ||
    lowerCaseUri.startsWith("file://") ||
    lowerCaseUri.startsWith("http://") ||
    lowerCaseUri.startsWith("https://") ||
    lowerCaseUri.startsWith("content://") ||
    lowerCaseUri.startsWith("ph://")
  ) {
    return normalized;
  }
  return null;
}

function UserAvatar({
  user,
  theme,
  avatarColor,
  isOnline,
  onPress,
  onLongPress,
  accessibilityLabel,
}: {
  user: User;
  theme: ThemeColors;
  avatarColor: string;
  isOnline: boolean;
  onPress: () => void;
  onLongPress: () => void;
  accessibilityLabel: string;
}) {
  const [failedAvatar, setFailedAvatar] = useState<{
    userId: string;
    uri: string;
  } | null>(null);
  const avatarUri = normalizeAvatarUri(user.avatar);
  const showImage =
    avatarUri !== null &&
    (failedAvatar?.userId !== user.id || failedAvatar.uri !== avatarUri);

  return (
    <TouchableOpacity
      onPress={onPress}
      onLongPress={onLongPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={{ position: "relative", width: 48, height: 48 }}
    >
      {showImage && avatarUri ? (
        <Image
          source={{ uri: avatarUri }}
          style={{ width: 48, height: 48, borderRadius: 24 }}
          onError={() => setFailedAvatar({ userId: user.id, uri: avatarUri })}
        />
      ) : (
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: avatarColor,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Text
            style={{ color: theme.avatarText, fontSize: 18, fontWeight: "700" }}
          >
            {(user.name?.trim().charAt(0) || "?").toUpperCase()}
          </Text>
        </View>
      )}
      {isOnline && (
        <View
          style={{
            position: "absolute",
            width: 12,
            height: 12,
            right: 0,
            bottom: 0,
            borderRadius: 6,
            backgroundColor: theme.online,
            borderWidth: 2,
            borderColor: theme.background,
          }}
        />
      )}
    </TouchableOpacity>
  );
}

export default function UserList({
  users,
  currentUserId,
  onSelectUser,
  onCallUser,
  onRequestLastSeen,
  unreadCounts = {},
  lastMessages = {},
  lastSeenMap = {},
}: Props) {
  const [search, setSearch] = useState("");
  const [profileUser, setProfileUser] = useState<User | null>(null);

  const systemColorScheme = useColorScheme();
  const { appTheme, chatTheme } = useTheme();

  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";

  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();

    return users.filter((user) => {
      if (user.id === currentUserId) return false;
      return (user.name ?? "").toLowerCase().includes(query);
    });
  }, [users, currentUserId, search]);

  const getDynamicAvatarColor = () => {
    const palettes = {
      default: { light: "#DDF5E5", dark: "#234B33" },
      ocean: { light: "#DBEAFE", dark: "#1E3A8A" },
      sunset: { light: "#FFEDD5", dark: "#7C2D12" },
      midnight: { light: "#E2E8F0", dark: "#334155" },
    };
    return isDark ? palettes[chatTheme].dark : palettes[chatTheme].light;
  };

  const openProfile = (user: User) => {
    setProfileUser(user);
    onRequestLastSeen?.(user.id);
  };
  const closeProfile = () => setProfileUser(null);

  const handleMessage = (user: User) => {
    closeProfile();
    onSelectUser(user);
  };

  const handleCall = (user: User, mode: CallMode) => {
    closeProfile();
    if (onCallUser) {
      onCallUser(user, mode);
    } else {
      onSelectUser(user);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.searchBox}>
        <Ionicons
          name="search-outline"
          size={20}
          color={theme.secondaryText}
        />
        <TextInput
          style={styles.searchInput}
          placeholder="Search users"
          placeholderTextColor={theme.placeholder}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          accessibilityLabel="Search users"
        />
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>USERS</Text>
        <Text style={styles.userCount}>{filteredUsers.length}</Text>
      </View>

      <FlatList
        style={styles.flatList}
        data={filteredUsers}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={
          Platform.OS === "ios" ? "interactive" : "on-drag"
        }
        showsVerticalScrollIndicator={false}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons
              name={search.trim() ? "search-outline" : "chatbubbles-outline"}
              size={42}
              color={theme.accent}
            />
            <Text style={styles.emptyTitle}>
              {search.trim() ? "No users found" : "No users available yet"}
            </Text>
            <Text style={styles.emptySubtitle}>
              {search.trim()
                ? "Try another name."
                : "Registered users will appear here when available."}
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const unread = Math.max(0, unreadCounts[item.id] ?? 0);
          const preview = lastMessages[item.id] || "Tap to chat";
          const isOnline = item.online === true;
          const lastSeenAt = lastSeenMap[item.id] ?? item.lastSeenAt ?? null;

          return (
            <View style={styles.userRow}>
              {/* Tapping the avatar → profile popup only */}
              <UserAvatar
                user={item}
                theme={theme}
                avatarColor={getDynamicAvatarColor()}
                isOnline={isOnline}
                onPress={() => openProfile(item)}
                onLongPress={() => openProfile(item)}
                accessibilityLabel={`${item.name}. Tap to view profile.`}
              />

              {/* Tapping anywhere else in the row → open the chat */}
              <TouchableOpacity
                style={styles.userMain}
                onPress={() => onSelectUser(item)}
                onLongPress={() => openProfile(item)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={
                  unread > 0
                    ? `Chat with ${item.name}, ${unread} unread messages`
                    : `Chat with ${item.name}`
                }
              >
                <View style={styles.userInfo}>
                  <Text
                    style={[
                      styles.userName,
                      unread > 0 && styles.unreadUserName,
                    ]}
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      styles.userSubtitle,
                      unread > 0 && styles.unreadPreview,
                    ]}
                    numberOfLines={1}
                  >
                    {preview}
                  </Text>
                  {!isOnline && lastSeenAt && (
                    <Text style={styles.lastSeenText} numberOfLines={1}>
                      Last seen {formatRelativeTime(lastSeenAt)}
                    </Text>
                  )}
                </View>

                <View style={styles.trailing}>
                  {unread > 0 ? (
                    <View
                      style={styles.unreadBadge}
                      accessibilityLabel={`${unread} unread messages`}
                    >
                      <Text style={styles.unreadBadgeText}>
                        {unread > 99 ? "99+" : unread}
                      </Text>
                    </View>
                  ) : (
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.mutedText}
                    />
                  )}
                </View>
              </TouchableOpacity>
            </View>
          );
        }}
      />

      <UserProfileSheet
        visible={profileUser !== null}
        user={profileUser}
        isOnline={profileUser?.online === true}
        lastSeenAt={
          profileUser
            ? lastSeenMap[profileUser.id] ?? profileUser.lastSeenAt ?? null
            : null
        }
        unread={profileUser ? unreadCounts[profileUser.id] ?? 0 : 0}
        onClose={closeProfile}
        onMessage={handleMessage}
        onCall={handleCall}
      />
    </View>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, minHeight: 0, backgroundColor: theme.background },
    searchBox: {
      minHeight: 44,
      marginHorizontal: 16,
      marginTop: 8,
      borderRadius: 13,
      backgroundColor: theme.searchBackground,
      paddingHorizontal: 12,
      flexDirection: "row",
      alignItems: "center",
      gap: 9,
    },
    searchInput: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      paddingVertical: 6,
      color: theme.input,
      fontSize: 14,
    },
    sectionHeader: {
      minHeight: 40,
      paddingHorizontal: 18,
      paddingTop: 10,
      paddingBottom: 6,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    sectionTitle: {
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 1.2,
      color: theme.mutedText,
    },
    userCount: { color: theme.accent, fontSize: 11, fontWeight: "700" },
    flatList: { flex: 1, minHeight: 0 },
    listContent: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 8 },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.separator,
      marginLeft: 64,
    },
    userRow: {
      minHeight: 70,
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 9,
      borderRadius: 10,
    },
    userMain: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      minWidth: 0,
    },
    userInfo: { flex: 1, minWidth: 0, marginLeft: 12 },
    userName: { fontSize: 15, fontWeight: "600", color: theme.text },
    unreadUserName: { fontWeight: "800" },
    userSubtitle: {
      marginTop: 4,
      fontSize: 12,
      color: theme.secondaryText,
    },
    lastSeenText: { marginTop: 2, fontSize: 10, color: theme.mutedText },
    unreadPreview: { color: theme.text, fontWeight: "600" },
    trailing: {
      minWidth: 24,
      alignItems: "flex-end",
      justifyContent: "center",
      marginLeft: 6,
    },
    unreadBadge: {
      minWidth: 22,
      height: 22,
      paddingHorizontal: 6,
      borderRadius: 11,
      backgroundColor: theme.badgeBackground,
      alignItems: "center",
      justifyContent: "center",
    },
    unreadBadgeText: {
      color: theme.badgeText,
      fontSize: 11,
      fontWeight: "800",
    },
    emptyContainer: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 18,
      paddingVertical: 20,
    },
    emptyTitle: {
      marginTop: 12,
      color: theme.text,
      fontSize: 15,
      fontWeight: "700",
      textAlign: "center",
    },
    emptySubtitle: {
      marginTop: 7,
      maxWidth: 280,
      textAlign: "center",
      fontSize: 12,
      lineHeight: 18,
      color: theme.secondaryText,
    },
  });
}