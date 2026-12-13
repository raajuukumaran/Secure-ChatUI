import React, { useMemo } from "react";
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../components/ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../context/ThemeContext";
import ConfirmationDialog from "../components/ConfirmationDialog";

export type AppKey =
  | "snake"
  | "tictactoe"
  | "2048"
  | "memory"
  | "chess"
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
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onSignOut: () => void;
  onDeleteAccount: () => void;
};

type AppTile = {
  key: AppKey;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  pro?: boolean;
  color?: string;
};

type AppGroup = {
  key: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  tiles: AppTile[];
};

const GROUPS: AppGroup[] = [
  {
    key: "games",
    title: "Games",
    icon: "game-controller",
    color: "#2563EB",
    tiles: [
      {
        key: "snake",
        icon: "game-controller-outline",
        title: "Snake",
        subtitle: "Classic arcade · playable",
        color: "#16A34A",
      },
      {
        key: "tictactoe",
        icon: "grid-outline",
        title: "Tic-Tac-Toe",
        subtitle: "Play vs AI or two players — online coming soon.",
        color: "#F97316",
      },
      {
        key: "2048",
        icon: "layers-outline",
        title: "2048",
        subtitle: "Merge & swipe · playable",
        color: "#EAB308",
      },
      {
        key: "memory",
        icon: "albums-outline",
        title: "Memory",
        subtitle: "Flip & match · playable",
        color: "#EC4899",
      },
      {
        key: "chess",
        icon: "extension-puzzle-outline",
        title: "Chess",
        subtitle: "AI, 2 players & online",
        color: "#0F766E",
      },
    ],
  },
  {
    key: "ai",
    title: "AI Tools",
    icon: "sparkles",
    color: "#8B5CF6",
    tiles: [
      {
        key: "assistant",
        icon: "chatbubble-ellipses-outline",
        title: "Secure AI Mini",
        subtitle: "Your private SecureChat assistant.",
        color: "#6366F1",
      },
      {
        key: "translate",
        icon: "language-outline",
        title: "Translate",
        subtitle: "Live translation",
        pro: false,
        color: "#06B6D4",
      },
      {
        key: "summarize",
        icon: "document-text-outline",
        title: "Summarize",
        subtitle: "Long → short",
        pro: true,
        color: "#0EA5E9",
      },
      {
        key: "voice-notes",
        icon: "mic-outline",
        title: "Voice Notes",
        subtitle: "Dictate notes and send them as messages.",
        pro: false,
        color: "#F43F5E",
      },
    ],
  },
  {
    key: "customize",
    title: "Customize",
    icon: "color-palette",
    color: "#F59E0B",
    tiles: [
      {
        key: "chat-themes",
        icon: "color-palette-outline",
        title: "Chat Themes",
        subtitle: "Ocean, Sunset…",
        color: "#EA580C",
      },
      {
        key: "wallpapers",
        icon: "image-outline",
        title: "Wallpapers",
        subtitle: "Choose a conversation background",
        color: "#22C55E",
      },
      {
        key: "font-size",
        icon: "text-outline",
        title: "Font Size",
        subtitle: "Make messages easier to read",
        color: "#A855F7",
      },
    ],
  },
  {
    key: "premium",
    title: "Premium",
    icon: "star",
    color: "#F59E0B",
    tiles: [
      {
        key: "cloud-backup",
        icon: "cloud-upload-outline",
        title: "Cloud Backup",
        subtitle: "Restore on any device",
        pro: true,
        color: "#0EA5E9",
      },
      {
        key: "ai-pro",
        icon: "sparkles-outline",
        title: "AI Pro",
        subtitle: "Unlimited assistant",
        pro: true,
        color: "#8B5CF6",
      },
    ],
  },
];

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
  isAdmin,
  onOpenAdmin,
  onSignOut,
  onDeleteAccount,
}: Props) {
  const [dialog, setDialog] = React.useState<"signOut" | "deleteAccount" | null>(
    null,
  );
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system" ? systemColorScheme === "dark" : appTheme === "dark";
  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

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
        {GROUPS.map((group) => (
          <View key={group.key} style={styles.groupCard}>
            <View style={styles.groupHeader}>
              <View
                style={[
                  styles.groupIconWrap,
                  { backgroundColor: group.color + "22" },
                ]}
              >
                <Ionicons name={group.icon} size={18} color={group.color} />
              </View>
              <Text style={styles.groupTitle}>{group.title}</Text>
              <Text style={styles.groupCount}>{group.tiles.length}</Text>
            </View>

            <View style={styles.grid}>
              {group.tiles.map((tile) => (
                <TouchableOpacity
                  key={tile.key}
                  onPress={() => onOpenApp(tile.key)}
                  activeOpacity={0.75}
                  style={styles.tile}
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
                      name={tile.icon}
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

                  {tile.pro && (
                    <View style={styles.proBadge}>
                      <Text style={styles.proBadgeText}>PRO</Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))}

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