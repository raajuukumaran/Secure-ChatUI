import React from "react";
import {
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { ScaledText as Text } from "../components/ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import { useTheme } from "../context/ThemeContext";

type Props = {
  title: string;
  subtitle?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onBack: () => void;
  onUpgrade?: () => void;
};

const themes = {
  light: {
    background: "#FFFFFF",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    premium: "#F59E0B",
    premiumBg: "#FEF3C7",
  },
  dark: {
    background: "#101713",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    premium: "#FBBF24",
    premiumBg: "#3B2E11",
  },
};

export default function ComingSoon({
  title,
  subtitle,
  icon = "sparkles-outline",
  onBack,
  onUpgrade,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme } = useTheme();
  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";
  const theme = isDark ? themes.dark : themes.light;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: theme.background }]}
      edges={["top", "left", "right", "bottom"]}
    >
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: theme.text }]}>
          {title}
        </Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.body}>
        <View style={[styles.iconWrap, { backgroundColor: theme.premiumBg }]}>
          <Ionicons name={icon} size={40} color={theme.premium} />
        </View>
        <Text style={[styles.title, { color: theme.text }]}>
          {title} is coming soon
        </Text>
        <Text style={[styles.subtitle, { color: theme.secondaryText }]}>
          {subtitle ??
            "We're building this feature right now. You'll be the first to know when it's ready."}
        </Text>

        {onUpgrade && (
          <TouchableOpacity
            onPress={onUpgrade}
            activeOpacity={0.85}
            style={[styles.upgradeBtn, { backgroundColor: theme.accent }]}
          >
            <Ionicons name="star" size={16} color="#FFFFFF" />
            <Text style={styles.upgradeText}>Get Pro for early access</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.7}
          style={styles.backLink}
        >
          <Text style={[styles.backLinkText, { color: theme.accent }]}>
            Back
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { padding: 8, marginLeft: -8 },
  headerTitle: { fontSize: 17, fontWeight: "700" },
  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  iconWrap: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
    marginBottom: 28,
  },
  upgradeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 14,
  },
  upgradeText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  backLink: { marginTop: 18, paddingVertical: 8 },
  backLinkText: { fontSize: 13, fontWeight: "600" },
});