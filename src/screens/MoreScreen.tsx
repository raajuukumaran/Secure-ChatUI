import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../components/ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Socket } from "socket.io-client";

import { useTheme } from "../context/ThemeContext";
import ConfirmationDialog from "../components/ConfirmationDialog";
import {
  getAppCatalog,
  getGameLeaderboard,
  type AppCatalogGroup,
  type GameLeaderboardEntry,
} from "../services/service";

export type AppKey =
  | "snake"
  | "tictactoe"
  | "2048"
  | "memory"
  | "chess"
  | "carrom"
  | "car-race"
  | "rummy"
  | "assistant"
  | "translate"
  | "summarize"
  | "voice-notes"
  | "chat-themes"
  | "wallpapers"
  | "font-size"
  | "cloud-backup"
  | "ai-pro";

type Props = {
  onBack: () => void;
  onOpenApp: (key: AppKey) => void;
  socket?: Socket;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => void;
  featureAccess?: Record<string, boolean>;
};

const APP_KEYS = new Set<string>([
  "snake",
  "tictactoe",
  "2048",
  "memory",
  "chess",
  "carrom",
  "car-race",
  "rummy",
  "assistant",
  "translate",
  "summarize",
  "voice-notes",
  "chat-themes",
  "wallpapers",
  "font-size",
  "cloud-backup",
  "ai-pro",
]);

function isAppKey(key: string): key is AppKey {
  return APP_KEYS.has(key);
}

function isIoniconName(icon: string): icon is keyof typeof Ionicons.glyphMap {
  return Object.prototype.hasOwnProperty.call(Ionicons.glyphMap, icon);
}

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    surfaceAlt: "#F1F5F2",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    premium: "#F59E0B",
    premiumBg: "#FEF3C7",
    danger: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    surfaceAlt: "#1C2720",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    premium: "#FBBF24",
    premiumBg: "#3B2E11",
    danger: "#FF8989",
  },
};

type ThemeColors = typeof themes.light;

export default function MoreScreen({
  onBack,
  onOpenApp,
  socket,
  isAdmin,
  onOpenAdmin,
  onSignOut,
  onDeleteAccount,
  featureAccess,
}: Props) {
  const [dialog, setDialog] = React.useState<"signOut" | "deleteAccount" | null>(
    null,
  );
  const [groups, setGroups] = useState<AppCatalogGroup[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [catalogRetry, setCatalogRetry] = useState(0);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [leaderboardGame, setLeaderboardGame] = useState("snake");
  const [leaderboardEntries, setLeaderboardEntries] = useState<GameLeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const loadLeaderboard = async (gameKey: string) => {
    if (!socket) return;
    setLeaderboardGame(gameKey);
    setLeaderboardLoading(true);
    const result = await getGameLeaderboard(socket, gameKey);
    setLeaderboardLoading(false);
    if (result.ok) setLeaderboardEntries(result.entries);
  };

  useEffect(() => {
    let active = true;
    void getAppCatalog()
      .then((catalog) => {
        if (active) {
          const games = catalog.find((group) => group.key === "games");
          const hasRummy = games?.tiles.some((tile) => tile.key === "rummy");
          const updatedCatalog = games
            ? catalog.map((group) =>
                group.key === "games" && !hasRummy
                  ? {
                      ...group,
                      tiles: [
                        ...group.tiles,
                        {
                          key: "rummy",
                          icon: "card-outline",
                          title: "Rummy",
                          subtitle: "Classic 13-card Rummy · friends & AI",
                          pro: false,
                          color: "#147A4B",
                        },
                      ],
                    }
                  : group,
              )
            : [
                ...catalog,
                {
                  key: "games",
                  title: "Games",
                  icon: "game-controller",
                  color: "#2563EB",
                  tiles: [
                    {
                      key: "rummy",
                      icon: "card-outline",
                      title: "Rummy",
                      subtitle: "Classic 13-card Rummy · friends & AI",
                      pro: false,
                      color: "#147A4B",
                    },
                  ],
                },
              ];
          setGroups(updatedCatalog);
          setCatalogError("");
        }
      })
      .catch((error: unknown) => {
        console.error("[catalog] Could not load More screen groups:", error);
        if (active) {
          setCatalogError(
            error instanceof Error ? error.message : "Could not load app groups.",
          );
        }
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
    };
  }, [catalogRetry]);

  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "left", "right", "bottom"]}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>More</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <TouchableOpacity
          style={styles.leaderboardButton}
          onPress={() => {
            setLeaderboardOpen(true);
            void loadLeaderboard(leaderboardGame);
          }}
        >
          <View style={styles.groupIconWrap}>
            <Ionicons name="trophy-outline" size={20} color={theme.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.groupTitle}>Game Leaderboards</Text>
            <Text style={styles.tileSubtitle}>View scores from all users</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={theme.secondaryText} />
        </TouchableOpacity>

        {catalogLoading ? (
          <View style={styles.catalogState}>
            <Text style={styles.catalogStateText}>Loading app groups…</Text>
          </View>
        ) : catalogError ? (
          <View style={styles.catalogState}>
            <Text style={styles.catalogError}>{catalogError}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => {
                setCatalogError("");
                setCatalogLoading(true);
                setCatalogRetry((retry) => retry + 1);
              }}
              accessibilityRole="button"
            >
              <Ionicons name="refresh-outline" size={16} color={theme.accent} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : groups.map((group) => (
          <View key={group.key} style={styles.groupCard}>
            <View style={styles.groupHeader}>
              <View
                style={[
                  styles.groupIconWrap,
                  { backgroundColor: group.color + "22" },
                ]}
              >
                <Ionicons
                  name={isIoniconName(group.icon) ? group.icon : "help-circle-outline"}
                  size={18}
                  color={group.color}
                />
              </View>
              <Text style={styles.groupTitle}>{group.title}</Text>
              <Text style={styles.groupCount}>{group.tiles.length}</Text>
            </View>

            <View style={styles.grid}>
              {group.tiles.map((tile) => {
                const enabled = featureAccess?.[tile.key] ?? !tile.pro;
                const unavailable = !isAppKey(tile.key) || !enabled;
                return (
                  <TouchableOpacity
                    key={tile.key}
                    onPress={() => {
                      if (isAppKey(tile.key) && enabled) onOpenApp(tile.key);
                    }}
                    disabled={unavailable}
                    activeOpacity={0.75}
                    style={[
                      styles.tile,
                      unavailable && styles.unavailableTile,
                    ]}
                  >
                    <View
                      style={[
                        styles.tileIconWrap,
                        {
                          backgroundColor: (tile.color ?? theme.accent) + "22",
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          isIoniconName(tile.icon)
                            ? tile.icon
                            : "help-circle-outline"
                        }
                        size={22}
                        color={tile.color ?? theme.accent}
                      />
                    </View>

                    <Text style={styles.tileTitle} numberOfLines={1}>
                      {tile.title}
                    </Text>
                    <Text style={styles.tileSubtitle} numberOfLines={1}>
                      {tile.subtitle}
                    </Text>

                    {tile.pro && enabled && (
                      <View style={styles.proBadge}>
                        <Text style={styles.proBadgeText}>PRO</Text>
                      </View>
                    )}
                    {!enabled && (
                      <View style={styles.proBadge}>
                        <Text style={styles.proBadgeText}>LOCKED</Text>
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}

              {group.tiles.length % 2 === 1 && (
                <View style={[styles.tile, styles.tilePlaceholder]} />
              )}
            </View>
          </View>
        ))}

        <View style={styles.accountCard}>
          <Text style={styles.accountTitle}>Account</Text>
          {isAdmin && (
            <TouchableOpacity
              style={styles.accountAction}
              activeOpacity={0.75}
              onPress={onOpenAdmin}
            >
              <View style={[styles.accountIcon, { backgroundColor: theme.accent + "20" }]}>
                <Ionicons name="people-outline" size={20} color={theme.accent} />
              </View>
              <View style={styles.accountActionText}>
                <Text style={styles.accountActionTitle}>Account management</Text>
                <Text style={styles.accountActionSubtitle}>
                  Review online users and manage access
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.secondaryText} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.accountAction}
            activeOpacity={0.75}
            onPress={() => setDialog("signOut")}
          >
            <View style={[styles.accountIcon, { backgroundColor: theme.accent + "20" }]}>
              <Ionicons name="log-out-outline" size={20} color={theme.accent} />
            </View>
            <View style={styles.accountActionText}>
              <Text style={styles.accountActionTitle}>Sign out</Text>
              <Text style={styles.accountActionSubtitle}>End this session on this device</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.secondaryText} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.accountAction}
            activeOpacity={0.75}
            onPress={() => setDialog("deleteAccount")}
          >
            <View style={[styles.accountIcon, { backgroundColor: theme.danger + "20" }]}>
              <Ionicons name="trash-outline" size={20} color={theme.danger} />
            </View>
            <View style={styles.accountActionText}>
              <Text style={[styles.accountActionTitle, { color: theme.danger }]}>Delete account</Text>
              <Text style={styles.accountActionSubtitle}>Permanently remove your account</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.danger} />
          </TouchableOpacity>
        </View>

        <Text style={styles.footer}>
          More apps are added every week. Tap any Pro tile to upgrade.
        </Text>
      </ScrollView>
      <Modal
        visible={leaderboardOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setLeaderboardOpen(false)}
      >
        <View style={styles.leaderboardOverlay}>
          <View style={[styles.leaderboardCard, { backgroundColor: theme.background }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.leaderboardTitle}>Game Leaderboards</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.gameTabs}>
              {[
                ["snake", "Snake"],
                ["tictactoe", "Tic-Tac-Toe"],
                ["2048", "2048"],
                ["memory", "Memory"],
                ["chess", "Chess"],
                ["carrom", "Carrom"],
                ["car-race", "Car Racing"],
                ["rummy", "Rummy"],
              ].map(([key, label]) => (
                <TouchableOpacity
                  key={key}
                  style={[
                    styles.gameTab,
                    leaderboardGame === key && {
                      backgroundColor: theme.accent,
                      borderColor: theme.accent,
                    },
                  ]}
                  onPress={() => void loadLeaderboard(key)}
                >
                  <Text
                    style={[
                      styles.gameTabText,
                      { color: leaderboardGame === key ? "#FFFFFF" : theme.text },
                    ]}
                  >
                    {label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {leaderboardLoading ? (
              <View style={styles.leaderboardLoading}>
                <ActivityIndicator color={theme.accent} />
              </View>
            ) : (
              <ScrollView style={styles.leaderboardList}>
                {leaderboardEntries.map((entry, index) => (
                  <View key={entry.userId} style={styles.leaderboardRow}>
                    <Text style={[styles.rankText, { color: index < 3 ? theme.premium : theme.secondaryText }]}>
                      #{index + 1}
                    </Text>
                    <View style={styles.leaderboardAvatar}>
                      <Text style={styles.leaderboardAvatarText}>{entry.name.charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.leaderboardName}>{entry.name}</Text>
                      <Text style={styles.leaderboardMeta}>{entry.wins} wins</Text>
                    </View>
                    <Text style={styles.leaderboardScore}>{entry.score}</Text>
                  </View>
                ))}
                {leaderboardEntries.length === 0 && (
                  <Text style={styles.leaderboardEmpty}>No scores recorded yet.</Text>
                )}
              </ScrollView>
            )}
            <TouchableOpacity
              style={[styles.retryButton, { marginTop: 12 }]}
              onPress={() => setLeaderboardOpen(false)}
            >
              <Text style={styles.retryText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <ConfirmationDialog
        visible={dialog !== null}
        title={dialog === "deleteAccount" ? "Delete account?" : "Sign out?"}
        message={
          dialog === "deleteAccount"
            ? "This permanently removes your account and cannot be undone."
            : "You can sign in again with your phone number."
        }
        confirmLabel={dialog === "deleteAccount" ? "Delete account" : "Sign out"}
        destructive={dialog === "deleteAccount"}
        backgroundColor={theme.background}
        surfaceColor={theme.surface}
        textColor={theme.text}
        secondaryTextColor={theme.secondaryText}
        borderColor={theme.border}
        accentColor={theme.accent}
        dangerColor={theme.danger}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          const action = dialog === "deleteAccount" ? onDeleteAccount : onSignOut;
          setDialog(null);
          action();
        }}
      />
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    backButton: { padding: 8, marginLeft: -8 },
    headerTitle: { fontSize: 17, fontWeight: "700", color: theme.text },
    content: { padding: 16, paddingBottom: 40 },
    leaderboardButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      padding: 14,
      marginBottom: 14,
    },
    leaderboardOverlay: {
      flex: 1,
      justifyContent: "flex-end",
      backgroundColor: "rgba(0,0,0,0.45)",
    },
    leaderboardCard: {
      maxHeight: "78%",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: theme.border,
      paddingHorizontal: 16,
      paddingTop: 10,
      paddingBottom: 24,
    },
    sheetHandle: {
      alignSelf: "center",
      width: 44,
      height: 4,
      borderRadius: 2,
      backgroundColor: theme.border,
      marginBottom: 10,
    },
    leaderboardTitle: {
      fontSize: 20,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
      marginBottom: 12,
    },
    gameTabs: { gap: 8, paddingBottom: 10 },
    gameTab: {
      borderRadius: 999,
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    gameTabText: { fontSize: 12, fontWeight: "700" },
    leaderboardLoading: { height: 180, alignItems: "center", justifyContent: "center" },
    leaderboardList: { maxHeight: 360 },
    leaderboardRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
      paddingVertical: 10,
    },
    rankText: { width: 38, fontSize: 13, fontWeight: "800" },
    leaderboardAvatar: {
      width: 38,
      height: 38,
      borderRadius: 19,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.accent,
    },
    leaderboardAvatarText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
    leaderboardName: { fontSize: 14, fontWeight: "800", color: theme.text },
    leaderboardMeta: { fontSize: 11, color: theme.secondaryText, marginTop: 2 },
    leaderboardScore: { minWidth: 54, textAlign: "right", fontSize: 16, fontWeight: "800", color: theme.accent },
    leaderboardEmpty: { textAlign: "center", color: theme.secondaryText, paddingVertical: 30 },
    catalogState: {
      alignItems: "center",
      justifyContent: "center",
      gap: 10,
      minHeight: 120,
      padding: 18,
    },
    catalogStateText: {
      color: theme.secondaryText,
      fontSize: 13,
      textAlign: "center",
    },
    catalogError: {
      color: theme.danger,
      fontSize: 13,
      textAlign: "center",
    },
    retryButton: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      paddingHorizontal: 12,
    },
    retryText: { color: theme.accent, fontSize: 13, fontWeight: "700" },

    groupCard: {
      backgroundColor: theme.surface,
      borderRadius: 18,
      padding: 14,
      marginBottom: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    groupHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      marginBottom: 12,
    },
    groupIconWrap: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
    },
    groupTitle: {
      flex: 1,
      fontSize: 14,
      fontWeight: "800",
      color: theme.text,
    },
    groupCount: {
      fontSize: 11,
      fontWeight: "700",
      color: theme.secondaryText,
    },
    grid: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
    },
    tile: {
      width: "48%",
      backgroundColor: theme.background,
      borderRadius: 14,
      padding: 12,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      position: "relative",
    },
    unavailableTile: { opacity: 0.55 },
    tilePlaceholder: {
      backgroundColor: "transparent",
      borderColor: "transparent",
    },
    tileIconWrap: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
    },
    tileTitle: {
      fontSize: 13,
      fontWeight: "700",
      color: theme.text,
    },
    tileSubtitle: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 2,
    },
    proBadge: {
      position: "absolute",
      top: 8,
      right: 8,
      backgroundColor: theme.premiumBg,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
    },
    proBadgeText: {
      color: theme.premium,
      fontSize: 9,
      fontWeight: "800",
      letterSpacing: 0.5,
    },
    accountCard: {
      backgroundColor: theme.surface,
      borderRadius: 18,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginBottom: 16,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    accountTitle: {
      fontSize: 14,
      fontWeight: "800",
      color: theme.text,
      marginBottom: 8,
    },
    accountAction: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      paddingVertical: 10,
    },
    accountIcon: {
      width: 38,
      height: 38,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
    },
    accountActionText: {
      flex: 1,
    },
    accountActionTitle: {
      fontSize: 13,
      fontWeight: "800",
      color: theme.text,
    },
    accountActionSubtitle: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 2,
    },
    footer: {
      marginTop: 6,
      fontSize: 11,
      color: theme.secondaryText,
      textAlign: "center",
      paddingHorizontal: 8,
    },
  });
}