import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";
import { ScaledText as Text } from "../components/ScaledText";
import ConfirmationDialog from "../components/ConfirmationDialog";
import { useTheme } from "../context/ThemeContext";
import {
  listAdminUsers,
  logoutAdminUser,
  getAppCatalog,
  setAdminUserPro,
  setAdminUserFeatureAccess,
  setAdminUserDisabled,
  subscribeToAdminUsers,
  type AppCatalogGroup,
  type AdminManagedUser,
} from "../services/service";

type Props = {
  socket: Socket | null;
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

export default function AdminManagementScreen({ socket, onBack }: Props) {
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
  const [savingProUserId, setSavingProUserId] = useState<string | null>(null);
  const [savingFeatures, setSavingFeatures] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [featureDraft, setFeatureDraft] = useState<Record<string, boolean>>({});
  const [featureGroups, setFeatureGroups] = useState<AppCatalogGroup[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);

  const readUsers = useCallback(async () => {
    if (!socket) throw new Error("Chat connection is not ready.");
    const result = await listAdminUsers(socket);
    if (!result.ok) throw new Error(result.error);
    return result.users;
  }, [socket]);

  useEffect(() => {
    if (!socket) return;

    return subscribeToAdminUsers(
      socket,
      (nextUsers) => {
        setUsers(nextUsers);
        setError("");
        setLoading(false);
      },
      (message) => {
        setError(message);
        setLoading(false);
      },
    );
  }, [socket]);

  useEffect(() => {
    let active = true;
    void getAppCatalog()
      .then((groups) => {
        if (active) {
          setFeatureGroups(groups);
          setCatalogError("");
        }
      })
      .catch((catalogLoadError: unknown) => {
        console.error("[admin] Could not load feature catalog:", catalogLoadError);
        if (active) {
          setCatalogError(
            catalogLoadError instanceof Error
              ? catalogLoadError.message
              : "Could not load feature access controls.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      setUsers(await readUsers());
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Could not refresh user accounts.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [readUsers]);

  const confirmAction = useCallback(async () => {
    if (!pendingAction) return;
    const { user, action } = pendingAction;
    setPendingAction(null);
    setSavingUserId(user.id);
    setError("");
    try {
      if (!socket) throw new Error("Chat connection is not ready.");
      const result =
        action === "logout"
          ? await logoutAdminUser(socket, user.id)
          : await setAdminUserDisabled(
              socket,
              user.id,
              action === "disable",
            );
      if (!result.ok) throw new Error(result.error);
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
  }, [pendingAction, refresh, socket]);
  const toggleUserPro = useCallback(
    async (user: AdminManagedUser) => {
      if (!socket) return;
      setSavingProUserId(user.id);
      setError("");
      try {
        const result = await setAdminUserPro(socket, user.id, !user.isPro);
        if (!result.ok) throw new Error(result.error);
        setUsers(await readUsers());
      } catch (updateError) {
        setError(
          updateError instanceof Error
            ? updateError.message
            : "Could not update this user's Pro access.",
        );
      } finally {
        setSavingProUserId(null);
      }
    },
    [readUsers, socket],
  );
  const selectedUser = users.find((user) => user.id === selectedUserId);
  const openFeatureAccess = useCallback(
    (user: AdminManagedUser) => {
      const defaults = Object.fromEntries(
        featureGroups.flatMap((group) =>
          group.tiles.map((tile) => [
            tile.key,
            user.featureAccess?.[tile.key] ?? !tile.pro,
          ]),
        ),
      );
      setFeatureDraft(defaults);
      setSelectedUserId(user.id);
      setError("");
    },
    [featureGroups],
  );
  const saveFeatureAccess = useCallback(async () => {
    if (!selectedUser || !socket) return;
    const updates = featureGroups.flatMap((group) =>
      group.tiles.flatMap((tile) => {
        const enabled = featureDraft[tile.key] ?? !tile.pro;
        const previous = selectedUser.featureAccess?.[tile.key] ?? !tile.pro;
        return enabled === previous ? [] : [{ key: tile.key, title: tile.title, enabled }];
      }),
    );
    if (updates.length === 0) {
      setSelectedUserId(null);
      return;
    }

    setSavingFeatures(true);
    setError("");
    try {
      for (const update of updates) {
        const result = await setAdminUserFeatureAccess(
          socket,
          selectedUser.id,
          update.key,
          update.enabled,
        );
        if (!result.ok) {
          throw new Error(`${update.title}: ${result.error}`);
        }
      }
      setUsers(await readUsers());
      setSelectedUserId(null);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save feature access.",
      );
    } finally {
      setSavingFeatures(false);
    }
  }, [featureDraft, featureGroups, readUsers, selectedUser, socket]);
  const visibleError =
    socket?.connected
      ? error
      : "Chat connection is not ready.";
  const hasFeatureChanges = selectedUser
    ? featureGroups.some((group) =>
        group.tiles.some(
          (tile) =>
            (featureDraft[tile.key] ?? !tile.pro) !==
            (selectedUser.featureAccess?.[tile.key] ?? !tile.pro),
        ),
      )
    : false;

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
          onPress={() =>
            selectedUser ? setSelectedUserId(null) : onBack()
          }
          accessibilityRole="button"
          accessibilityLabel={selectedUser ? "Back to user list" : "Back"}
          style={styles.headerButton}
        >
          <Ionicons name="arrow-back" size={23} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitleWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {selectedUser?.name ?? "Account management"}
          </Text>
          <Text style={styles.headerSubtitle}>
            {selectedUser ? "Feature access" : "Manage access and sessions"}
          </Text>
        </View>
        {selectedUser ? (
          <View style={styles.headerButton} />
        ) : (
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Refresh users"
            style={styles.headerButton}
          >
            <Ionicons name="refresh" size={21} color={colors.text} />
          </Pressable>
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          selectedUser ? undefined : (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={colors.accent}
            />
          )
        }
      >
        {!!visibleError && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{visibleError}</Text>
            <Pressable
              disabled={!socket}
              onPress={() => void refresh()}
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {selectedUser ? (
          <>
            <View style={styles.selectedUserCard}>
              <View style={styles.avatar}>
                {selectedUser.avatar ? (
                  <Image
                    source={{ uri: selectedUser.avatar }}
                    style={styles.avatarImage}
                  />
                ) : (
                  <Text style={styles.avatarText}>
                    {selectedUser.name.trim().charAt(0).toUpperCase() || "?"}
                  </Text>
                )}
              </View>
              <View style={styles.userInfo}>
                <Text style={styles.userName}>{selectedUser.name}</Text>
                <Text style={styles.userPhone}>
                  {selectedUser.phone ?? "Mobile number unavailable"}
                </Text>
                <Text style={styles.userStatus}>
                  {selectedUser.online ? "Online" : "Offline"} ·{" "}
                  {selectedUser.disabled ? "Disabled" : "Active"}
                </Text>
              </View>
            </View>

            <Text style={styles.intro}>
              Choose On or Off for each feature, then save your changes.
            </Text>

            {!!catalogError && (
              <View style={styles.errorCard}>
                <Text style={styles.errorText}>{catalogError}</Text>
              </View>
            )}

            {featureGroups.map((group) => (
              <View key={group.key} style={styles.featureCard}>
                <Text style={styles.featureGroupTitle}>{group.title}</Text>
                {group.tiles.map((tile) => {
                  const enabled = featureDraft[tile.key] ?? !tile.pro;
                  return (
                    <View key={tile.key} style={styles.featureRow}>
                      <View style={styles.featureInfo}>
                        <Text style={styles.featureName}>{tile.title}</Text>
                        <Text style={styles.featureSubtitle}>
                          {tile.subtitle}
                        </Text>
                      </View>
                      <View style={styles.radioGroup}>
                        {[
                          { label: "On", value: true },
                          { label: "Off", value: false },
                        ].map((option) => {
                          const checked = enabled === option.value;
                          return (
                            <Pressable
                              key={option.label}
                              accessibilityRole="radio"
                              accessibilityState={{ checked }}
                              accessibilityLabel={`${tile.title} ${option.label}`}
                              onPress={() =>
                                setFeatureDraft((current) => ({
                                  ...current,
                                  [tile.key]: option.value,
                                }))
                              }
                              style={styles.radioOption}
                            >
                              <Ionicons
                                name={
                                  checked
                                    ? "radio-button-on"
                                    : "radio-button-off"
                                }
                                size={19}
                                color={
                                  checked
                                    ? colors.accent
                                    : colors.secondaryText
                                }
                              />
                              <Text
                                style={[
                                  styles.radioLabel,
                                  checked && styles.radioLabelSelected,
                                ]}
                              >
                                {option.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  );
                })}
              </View>
            ))}
          </>
        ) : (
          <>
            <Text style={styles.intro}>
              Online status reflects connected devices. Select a user to manage
              feature access. The Pro flag enables Pro-marked features; manual
              feature overrides still apply.
            </Text>

            {!!catalogError && (
              <View style={styles.errorCard}>
                <Text style={styles.errorText}>{catalogError}</Text>
              </View>
            )}

            {!socket || !socket.connected ? null : loading ? (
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
                    <Pressable
                      onPress={() => openFeatureAccess(user)}
                      accessibilityRole="button"
                      accessibilityLabel={`Manage feature access for ${user.name}`}
                      style={styles.userHeader}
                    >
                      <View style={styles.avatar}>
                        {user.avatar ? (
                          <Image
                            source={{ uri: user.avatar }}
                            style={styles.avatarImage}
                          />
                        ) : (
                          <Text style={styles.avatarText}>
                            {user.name.trim().charAt(0).toUpperCase() || "?"}
                          </Text>
                        )}
                      </View>
                      <View style={styles.userInfo}>
                        <Text style={styles.userName}>{user.name}</Text>
                        <Text style={styles.userPhone}>
                          {user.phone ?? "Mobile number unavailable"}
                        </Text>
                        <Text style={styles.userStatus}>
                          {user.online ? "Online" : "Offline"} ·{" "}
                          {user.disabled ? "Disabled" : "Active"} ·{" "}
                          {user.isPro ? "Pro" : "Standard"}
                        </Text>
                      </View>
                      {user.isAdmin && (
                        <View style={styles.adminBadge}>
                          <Text style={styles.adminBadgeText}>ADMIN</Text>
                        </View>
                      )}
                      <Ionicons
                        name="chevron-forward"
                        size={20}
                        color={colors.secondaryText}
                      />
                    </Pressable>

                    {user.isAdmin ? (
                      <Text style={styles.protectedText}>
                        Account sign-in controls are protected.
                      </Text>
                    ) : (
                      <>
                        <View style={styles.proAccessRow}>
                          <View style={styles.proInfo}>
                            <Text style={styles.proTitle}>Pro access</Text>
                            <Text style={styles.proSubtitle}>
                              {user.isPro
                                ? "Pro-marked features enabled; overrides apply"
                                : "Standard access; individual grants may apply"}
                            </Text>
                          </View>
                          <Pressable
                            disabled={
                              !socket?.connected || savingProUserId === user.id
                            }
                            onPress={() => void toggleUserPro(user)}
                            accessibilityRole="button"
                            accessibilityLabel={
                              user.isPro
                                ? `Remove Pro access from ${user.name}`
                                : `Grant Pro access to ${user.name}`
                            }
                            style={[
                              styles.proButton,
                              user.isPro && styles.revokeProButton,
                              savingProUserId === user.id &&
                                styles.disabledButton,
                            ]}
                          >
                            {savingProUserId === user.id ? (
                              <ActivityIndicator
                                color={user.isPro ? colors.danger : colors.accent}
                                size="small"
                              />
                            ) : (
                              <>
                                <Ionicons
                                  name={user.isPro ? "star" : "star-outline"}
                                  size={16}
                                  color={user.isPro ? colors.danger : colors.accent}
                                />
                                <Text
                                  style={[
                                    styles.proButtonText,
                                    user.isPro && styles.revokeProButtonText,
                                  ]}
                                >
                                  {user.isPro ? "Revoke" : "Grant Pro"}
                                </Text>
                              </>
                            )}
                          </Pressable>
                        </View>
                        <View style={styles.actions}>
                          <Pressable
                            disabled={busy}
                            onPress={() =>
                              setPendingAction({ user, action: "logout" })
                            }
                            accessibilityRole="button"
                            style={[
                              styles.actionButton,
                              styles.secondaryButton,
                              busy && styles.disabledButton,
                            ]}
                          >
                            {busy ? (
                              <ActivityIndicator
                                color={colors.text}
                                size="small"
                              />
                            ) : (
                              <>
                                <Ionicons
                                  name="log-out-outline"
                                  size={17}
                                  color={colors.text}
                                />
                                <Text style={styles.secondaryButtonText}>
                                  Sign out
                                </Text>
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
                              user.disabled
                                ? styles.enableButton
                                : styles.disableButton,
                              busy && styles.disabledButton,
                            ]}
                          >
                            <Ionicons
                              name={
                                user.disabled
                                  ? "checkmark-circle-outline"
                                  : "ban-outline"
                              }
                              size={17}
                              color={
                                user.disabled ? colors.accent : colors.danger
                              }
                            />
                            <Text
                              style={[
                                styles.actionButtonText,
                                {
                                  color: user.disabled
                                    ? colors.accent
                                    : colors.danger,
                                },
                              ]}
                            >
                              {user.disabled ? "Re-enable" : "Disable"}
                            </Text>
                          </Pressable>
                        </View>
                      </>
                    )}
                  </View>
                );
              })
            )}
          </>
        )}
      </ScrollView>

      {selectedUser && (
        <View style={styles.saveFooter}>
          <Pressable
            disabled={
              !socket?.connected ||
              savingFeatures ||
              !hasFeatureChanges ||
              featureGroups.length === 0
            }
            onPress={() => void saveFeatureAccess()}
            accessibilityRole="button"
            style={[
              styles.saveButton,
              (!hasFeatureChanges || savingFeatures || !socket?.connected) &&
                styles.disabledButton,
            ]}
          >
            {savingFeatures && (
              <ActivityIndicator color={colors.background} size="small" />
            )}
            <Text style={styles.saveButtonText}>
              {savingFeatures ? "Saving..." : "Save changes"}
            </Text>
          </Pressable>
        </View>
      )}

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
    userHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
    selectedUserCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 16,
      padding: 14,
      marginBottom: 14,
    },
    avatar: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: colors.accent + "22",
    },
    avatarImage: { width: 42, height: 42, borderRadius: 21 },
    avatarText: { color: colors.accent, fontSize: 17, fontWeight: "800" },
    userInfo: { flex: 1 },
    userName: { color: colors.text, fontSize: 15, fontWeight: "700" },
    userPhone: { color: colors.text, fontSize: 12, marginTop: 2 },
    userStatus: { color: colors.secondaryText, fontSize: 12, marginTop: 3 },
    featureCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: 14,
      paddingHorizontal: 13,
      paddingTop: 12,
      marginBottom: 12,
    },
    featureGroupTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: "800",
      marginBottom: 5,
    },
    featureRow: {
      minHeight: 58,
      flexDirection: "row",
      alignItems: "center",
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
      gap: 8,
    },
    featureInfo: { flex: 1 },
    featureName: { color: colors.text, fontSize: 13, fontWeight: "600" },
    featureSubtitle: {
      color: colors.secondaryText,
      fontSize: 11,
      marginTop: 3,
      lineHeight: 15,
    },
    radioGroup: { flexDirection: "row", gap: 3 },
    radioOption: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 4,
      paddingHorizontal: 5,
    },
    radioLabel: { color: colors.secondaryText, fontSize: 12 },
    radioLabelSelected: { color: colors.text, fontWeight: "700" },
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
    proAccessRow: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      marginTop: 12,
    },
    proInfo: { flex: 1 },
    proTitle: { color: colors.text, fontSize: 13, fontWeight: "700" },
    proSubtitle: { color: colors.secondaryText, fontSize: 11, marginTop: 3 },
    proButton: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.accent + "55",
      backgroundColor: colors.accent + "10",
      borderRadius: 10,
      paddingHorizontal: 12,
    },
    revokeProButton: {
      borderColor: colors.danger + "55",
      backgroundColor: colors.danger + "10",
    },
    proButtonText: { color: colors.accent, fontSize: 12, fontWeight: "700" },
    revokeProButtonText: { color: colors.danger },
    actions: { flexDirection: "row", gap: 9, marginTop: 14 },
    saveFooter: {
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 12,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      backgroundColor: colors.background,
    },
    saveButton: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      backgroundColor: colors.accent,
      borderRadius: 12,
    },
    saveButtonText: { color: colors.background, fontSize: 15, fontWeight: "800" },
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
