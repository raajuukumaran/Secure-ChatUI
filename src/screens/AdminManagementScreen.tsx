import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { ScaledText as Text } from "../components/ScaledText";
import ConfirmationDialog from "../components/ConfirmationDialog";
import { useTheme } from "../context/ThemeContext";
import {
  listAdminUsers,
  logoutAdminUser,
  setAdminUserDisabled,
  type AdminManagedUser,
} from "../services/auth";

type Props = {
  token: string;
  onBack: () => void;
};

type Action = "logout" | "disable" | "enable";
type PendingAction = { user: AdminManagedUser; action: Action };

type Colors = {
  background: string;
  surface: string;
  text: string;
  secondaryText: string;
  border: string;
  accent: string;
  danger: string;
};

export default function AdminManagementScreen({ token, onBack }: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const colors: Colors = useMemo(
    () =>
      isDark
        ? {
            background: "#101713",
            surface: "#151F19",
            text: "#E8F2EB",
            secondaryText: "#A4B3A8",
            border: "#29372E",
            accent: "#63D995",
            danger: "#FF8989",
          }
        : {
            background: "#F5F8F6",
            surface: "#FFFFFF",
            text: "#17211A",
            secondaryText: "#748079",
            border: "#E5EBE7",
            accent: "#168553",
            danger: "#C43D3D",
          },
    [isDark],
  );
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [users, setUsers] = useState<AdminManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const loadUsers = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      setUsers(await listAdminUsers(token));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load user accounts.",
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      setUsers(await listAdminUsers(token));
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Could not refresh user accounts.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  const confirmAction = useCallback(async () => {
    if (!pendingAction) return;
    const { user, action } = pendingAction;
    setPendingAction(null);
    setSavingUserId(user.id);
    setError("");
    try {
      if (action === "logout") {
        await logoutAdminUser(token, user.id);
      } else {
        await setAdminUserDisabled(token, user.id, action === "disable");
      }
      await refresh();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Could not update this account.",
      );
    } finally {
      setSavingUserId(null);
    }
  }, [pendingAction, refresh, token]);

  const pendingTitle =
    pendingAction?.action === "logout"
      ? "Sign out user?"
      : pendingAction?.action === "disable"
        ? "Disable account?"
        : "Re-enable account?";
  const pendingMessage =
    pendingAction?.action === "logout"
      ? `Sign ${pendingAction.user.name} out on all devices?`
      : pendingAction?.action === "disable"
        ? `Disable ${pendingAction.user.name}'s account? They will be signed out and cannot sign in until re-enabled. Their stored data will be preserved.`
        : `Allow ${pendingAction?.user.name} to sign in again?`;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right", "bottom"]}>
      <View style={styles.header}>
        <Pressable
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.headerButton}
        >
          <Ionicons name="arrow-back" size={23} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle}>Account management</Text>
          <Text style={styles.headerSubtitle}>Manage access and sessions</Text>
        </View>
        <Pressable
          onPress={() => void refresh()}
          accessibilityRole="button"
          accessibilityLabel="Refresh users"
          style={styles.headerButton}
        >
          <Ionicons name="refresh" size={21} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.accent}
          />
        }
      >
        <Text style={styles.intro}>
          Online status reflects connected devices. Disabling an account signs
          out all its devices and preserves its data.
        </Text>

        {!!error && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              onPress={() => void refresh()}
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {loading ? (
          <ActivityIndicator
            color={colors.accent}
            size="large"
            style={styles.loader}
          />
        ) : users.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons
              name="people-outline"
              size={28}
              color={colors.secondaryText}
            />
            <Text style={styles.emptyText}>No user accounts found.</Text>
          </View>
        ) : (
          users.map((user) => {
            const busy = savingUserId === user.id;
            return (
              <View key={user.id} style={styles.userCard}>
                <View style={styles.userHeader}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {user.name.trim().charAt(0).toUpperCase() || "?"}
                    </Text>
                  </View>
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{user.name}</Text>
                    <Text style={styles.userStatus}>
                      {user.online ? "Online" : "Offline"} ·{" "}
                      {user.disabled ? "Disabled" : "Active"}
                    </Text>
                  </View>
                  {user.isAdmin && (
                    <View style={styles.adminBadge}>
                      <Text style={styles.adminBadgeText}>ADMIN</Text>
                    </View>
                  )}
                </View>

                {user.isAdmin ? (
                  <Text style={styles.protectedText}>
                    Administrator account is protected.
                  </Text>
                ) : (
                  <View style={styles.actions}>
                    <Pressable
                      disabled={busy}
                      onPress={() => setPendingAction({ user, action: "logout" })}
                      accessibilityRole="button"
                      style={[styles.actionButton, styles.secondaryButton, busy && styles.disabledButton]}
                    >
                      {busy ? (
                        <ActivityIndicator color={colors.text} size="small" />
                      ) : (
                        <>
                          <Ionicons
                            name="log-out-outline"
                            size={17}
                            color={colors.text}
                          />
                          <Text style={styles.secondaryButtonText}>Sign out</Text>
                        </>
                      )}
                    </Pressable>
                    <Pressable
                      disabled={busy}
                      onPress={() =>
                        setPendingAction({
                          user,
                          action: user.disabled ? "enable" : "disable",
                        })
                      }
                      accessibilityRole="button"
                      style={[
                        styles.actionButton,
                        user.disabled ? styles.enableButton : styles.disableButton,
                        busy && styles.disabledButton,
                      ]}
                    >
                      <Ionicons
                        name={user.disabled ? "checkmark-circle-outline" : "ban-outline"}
                        size={17}
                        color={user.disabled ? colors.accent : colors.danger}
                      />
                      <Text
                        style={[
                          styles.actionButtonText,
                          { color: user.disabled ? colors.accent : colors.danger },
                        ]}
                      >
                        {user.disabled ? "Re-enable" : "Disable"}
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })
        )}
      </ScrollView>

      <ConfirmationDialog
        visible={pendingAction !== null}
        title={pendingTitle ?? ""}
        message={pendingMessage ?? ""}
        confirmLabel={
          pendingAction?.action === "logout"
            ? "Sign out"
            : pendingAction?.action === "disable"
              ? "Disable"
              : "Re-enable"
        }
        destructive={pendingAction?.action !== "enable"}
        backgroundColor={colors.background}
        surfaceColor={colors.surface}
        textColor={colors.text}
        secondaryTextColor={colors.secondaryText}
        borderColor={colors.border}
        accentColor={colors.accent}
        dangerColor={colors.danger}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void confirmAction()}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: Colors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerButton: {
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitleWrap: { flex: 1, alignItems: "center" },
    headerTitle: { color: colors.text, fontSize: 17, fontWeight: "800" },
    headerSubtitle: { color: colors.secondaryText, fontSize: 12, marginTop: 2 },
    content: { padding: 16, paddingBottom: 36 },
    intro: {
      color: colors.secondaryText,
      fontSize: 13,
      lineHeight: 19,
      marginBottom: 14,
    },
    errorCard: {
      backgroundColor: colors.surface,
      borderColor: colors.danger,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 12,
      padding: 12,
      marginBottom: 12,
      gap: 8,
    },
    errorText: { color: colors.danger, fontSize: 13 },
    retryText: { color: colors.accent, fontSize: 13, fontWeight: "700" },
    loader: { marginTop: 36 },
    emptyCard: {
      alignItems: "center",
      gap: 8,
      backgroundColor: colors.surface,
      padding: 22,
      borderRadius: 16,
    },
    emptyText: { color: colors.secondaryText, fontSize: 14 },
    userCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 16,
      padding: 14,
      marginBottom: 12,
    },
    userHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.accent + "22",
    },
    avatarText: { color: colors.accent, fontSize: 17, fontWeight: "800" },
    userInfo: { flex: 1 },
    userName: { color: colors.text, fontSize: 15, fontWeight: "700" },
    userStatus: { color: colors.secondaryText, fontSize: 12, marginTop: 3 },
    adminBadge: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 7,
      backgroundColor: colors.accent + "22",
    },
    adminBadgeText: {
      color: colors.accent,
      fontSize: 10,
      fontWeight: "800",
      letterSpacing: 0.4,
    },
    protectedText: {
      color: colors.secondaryText,
      fontSize: 12,
      marginTop: 12,
    },
    actions: { flexDirection: "row", gap: 9, marginTop: 14 },
    actionButton: {
      minHeight: 42,
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 7,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 11,
      paddingHorizontal: 8,
    },
    secondaryButton: { backgroundColor: colors.background, borderColor: colors.border },
    disableButton: { backgroundColor: colors.danger + "10", borderColor: colors.danger + "55" },
    enableButton: { backgroundColor: colors.accent + "10", borderColor: colors.accent + "55" },
    disabledButton: { opacity: 0.55 },
    secondaryButtonText: { color: colors.text, fontSize: 13, fontWeight: "700" },
    actionButtonText: { fontSize: 13, fontWeight: "700" },
  });
}
