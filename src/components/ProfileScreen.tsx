import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "./ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as LocalAuthentication from "expo-local-authentication";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Socket } from "socket.io-client";
import { useTheme } from "../context/ThemeContext";
import { updateAvatarOnServer } from "../services/service";
import {
  createImageDataUri,
  MAX_MEDIA_DATA_URI_LENGTH,
  readUriAsBase64,
} from "../services/media";
import ConfirmationDialog from "./ConfirmationDialog";

type Props = {
  socket: Socket;
  currentUser: {
    id: string;
    name: string;
    phone?: string | null;
    avatar?: string | null;
  };
  onBack: () => void;
  onLeave: () => void;
  onDeleteAccount: () => void;
  onOpenMore?: () => void;
};

const themes = {
  light: {
    background: "#FFFFFF",
    surface: "#F8FAF8",
    text: "#153C2B",
    secondaryText: "#748079",
    accent: "#168553",
    border: "#E5EBE7",
    error: "#C43D3D",
  },
  dark: {
    background: "#101713",
    surface: "#151F19",
    text: "#E8F2EB",
    secondaryText: "#A4B3A8",
    accent: "#63D995",
    border: "#29372E",
    error: "#FF8989",
  },
};

const CHAT_THEMES = [
  { id: "default", name: "Emerald", color: "#168553" },
  { id: "ocean", name: "Ocean", color: "#2563EB" },
  { id: "sunset", name: "Sunset", color: "#EA580C" },
  { id: "midnight", name: "Midnight", color: "#475569" },
];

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

export default function ProfileScreen({
  socket,
  currentUser,
  onBack,
  onLeave,
  onDeleteAccount,
  onOpenMore,
}: Props) {
  const systemColorScheme = useColorScheme();
  const {
    appTheme,
    setAppTheme,
    chatTheme,
    setChatTheme,
    profilePic,
    setProfilePic,
  } = useTheme();

  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(currentUser.phone ?? "");
  const [avatarError, setAvatarError] = useState("");
  const [accountDialog, setAccountDialog] = useState<
    "signOut" | "deleteAccount" | null
  >(null);

  const activeTheme =
    appTheme === "system"
      ? systemColorScheme === "dark"
        ? "dark"
        : "light"
      : appTheme;
  const theme = themes[activeTheme];
  const styles = useMemo(() => createStyles(theme), [theme]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [profilePic, currentUser.avatar]);

  useEffect(() => {
    if (!editingPhone) setPhoneDraft(currentUser.phone ?? "");
  }, [currentUser.phone, editingPhone]);

  const avatarUri = useMemo<string | null>(() => {
    if (isValidAvatarUri(profilePic)) return profilePic;
    if (isValidAvatarUri(currentUser.avatar)) return currentUser.avatar;
    return null;
  }, [profilePic, currentUser.avatar]);

  const hasValidAvatar = avatarUri !== null && !avatarFailed;

  useEffect(() => {
    (async () => {
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      setBiometricAvailable(hasHardware && isEnrolled);
      const savedBiometric = await AsyncStorage.getItem("biometric_enabled");
      if (savedBiometric === "true") setBiometricEnabled(true);
    })();
  }, []);

  const toggleBiometric = async (value: boolean) => {
    if (value) {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Enable App Lock",
      });
      if (result.success) {
        setBiometricEnabled(true);
        await AsyncStorage.setItem("biometric_enabled", "true");
      }
    } else {
      setBiometricEnabled(false);
      await AsyncStorage.setItem("biometric_enabled", "false");
    }
  };

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.1,
      base64: true,
    });

    if (!result.canceled && result.assets.length > 0) {
      try {
        const asset = result.assets[0];
        const base64 = asset.base64 ?? (await readUriAsBase64(asset.uri));
        const base64Image = createImageDataUri(base64);
        if (base64Image.length > MAX_MEDIA_DATA_URI_LENGTH) {
          setAvatarError("Image is too large. Pick a smaller one.");
          return;
        }

        setAvatarError("");
        await setProfilePic(base64Image);
        setAvatarFailed(false);
        if (socket.connected) {
          const result = await updateAvatarOnServer(
            socket,
            currentUser.id,
            base64Image,
          );
          if (!result.ok) setAvatarError(result.error);
        }
      } catch (error) {
        console.warn("Failed to convert image to base64", error);
        setAvatarError(
          error instanceof Error ? error.message : "Could not read the image.",
        );
      }
    }
  };

  // <-- NEW: remove the current photo, locally and on the server
  const removePhoto = () => {
    Alert.alert(
      "Remove profile photo?",
      "Your photo will be removed for everyone. You can add a new one any time.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              // 1. Clear local state (theme context persists it to AsyncStorage)
              await setProfilePic(null);
              setAvatarFailed(false);

              // 2. Tell the server so other users stop seeing it too.
              //    Empty string is the signal "no avatar".
              if (socket.connected) {
                const result = await updateAvatarOnServer(
                  socket,
                  currentUser.id,
                  "",
                );
                if (!result.ok) throw new Error(result.error);
              }
            } catch (err) {
              console.warn("Failed to remove photo:", err);
              Alert.alert("Error", "Could not remove the photo.");
            }
          },
        },
      ],
    );
  };

  const savePhone = async () => {
    const cleaned = phoneDraft.replace(/[^\d+]/g, "");
    if (cleaned.replace(/\D/g, "").length < 7) {
      Alert.alert("Invalid number", "Please enter a valid phone number.");
      return;
    }
    try {
      await AsyncStorage.setItem("user_phone", cleaned);
      socket.emit("update-phone", {
        userId: currentUser.id,
        phone: cleaned,
      });
      setPhoneDraft(cleaned);
      setEditingPhone(false);
    } catch (err) {
      console.warn("Failed to save phone:", err);
      Alert.alert("Error", "Could not save your phone number.");
    }
  };

  return (
    <SafeAreaView
      style={styles.safe}
      edges={["top", "left", "right", "bottom"]}
    >
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={theme.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Profile & Settings</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.profileSection}>
          <TouchableOpacity onPress={pickImage} style={styles.avatarContainer}>
            {hasValidAvatar ? (
              <Image
                source={{ uri: avatarUri as string }}
                style={styles.avatarImage}
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Text style={styles.avatarText}>
                  {currentUser.name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )}
            <View style={styles.cameraIconBadge}>
              <Ionicons name="camera" size={16} color="#FFFFFF" />
            </View>

            {/* <-- NEW: remove button, shown only when a photo exists */}
            {hasValidAvatar && (
              <TouchableOpacity
                onPress={removePhoto}
                style={styles.removeBadge}
                accessibilityRole="button"
                accessibilityLabel="Remove profile photo"
                hitSlop={6}
              >
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </TouchableOpacity>
            )}
          </TouchableOpacity>

          <Text style={styles.userName}>{currentUser.name}</Text>
          <Text style={styles.userId}>ID: {currentUser.id}</Text>
          {!!avatarError && (
            <Text style={styles.avatarError}>{avatarError}</Text>
          )}

          {/* <-- NEW: backup remove-photo link, hidden when no photo */}
          {hasValidAvatar && (
            <TouchableOpacity
              onPress={removePhoto}
              activeOpacity={0.7}
              style={styles.removePhotoLink}
            >
              <Ionicons
                name="trash-outline"
                size={12}
                color={theme.error}
              />
              <Text style={styles.removePhotoText}>Remove photo</Text>
            </TouchableOpacity>
          )}

          {editingPhone ? (
            <View style={styles.phoneEditRow}>
              <TextInput
                style={styles.phoneEditInput}
                value={phoneDraft}
                onChangeText={setPhoneDraft}
                keyboardType="phone-pad"
                maxLength={20}
                autoFocus
                placeholder="+1 555 123 4567"
                placeholderTextColor={theme.secondaryText}
              />
              <TouchableOpacity onPress={savePhone} style={styles.phoneIconBtn}>
                <Ionicons
                  name="checkmark-circle"
                  size={28}
                  color={theme.accent}
                />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setPhoneDraft(currentUser.phone ?? "");
                  setEditingPhone(false);
                }}
                style={styles.phoneIconBtn}
              >
                <Ionicons name="close-circle" size={28} color={theme.error} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => setEditingPhone(true)}
              activeOpacity={0.7}
              style={styles.phoneRow}
            >
              <Ionicons
                name="call-outline"
                size={14}
                color={theme.secondaryText}
              />
              <Text style={styles.phoneText}>
                {currentUser.phone || "Add phone number"}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* MORE entry — opens the grouped app hub */}
        <TouchableOpacity
          onPress={onOpenMore}
          activeOpacity={0.7}
          style={styles.moreRow}
          accessibilityRole="button"
          accessibilityLabel="Open More apps"
        >
          <View style={styles.moreRowLeft}>
            <View style={styles.moreIconWrap}>
              <Ionicons name="apps-outline" size={20} color={theme.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.moreTitle}>More</Text>
              <Text style={styles.moreSubtitle}>
                Games, AI tools, premium features
              </Text>
            </View>
          </View>
          <Ionicons
            name="chevron-forward"
            size={20}
            color={theme.secondaryText}
          />
        </TouchableOpacity>

        <Text style={styles.sectionLabel}>APPEARANCE MODE</Text>
        <View style={styles.gridRow}>
          {(["light", "dark", "system"] as const).map((mode) => {
            const isSelected = appTheme === mode;
            const icon =
              mode === "light"
                ? "sunny-outline"
                : mode === "dark"
                  ? "moon-outline"
                  : "phone-portrait-outline";
            const label =
              mode === "light"
                ? "Light"
                : mode === "dark"
                  ? "Dark"
                  : "System";

            return (
              <TouchableOpacity
                key={mode}
                style={[styles.gridBox, isSelected && styles.gridBoxSelected]}
                onPress={() => setAppTheme(mode)}
                activeOpacity={0.7}
              >
                {isSelected && (
                  <View style={styles.checkBadge}>
                    <Ionicons name="checkmark" size={12} color="#FFF" />
                  </View>
                )}
                <Ionicons
                  name={icon}
                  size={24}
                  color={isSelected ? theme.accent : theme.secondaryText}
                />
                <Text
                  style={[
                    styles.gridText,
                    isSelected && styles.gridTextSelected,
                  ]}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={styles.sectionLabel}>CUSTOM CHAT THEMES</Text>
        <View style={styles.gridRow}>
          {CHAT_THEMES.map((t) => {
            const isSelected = chatTheme === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                style={[styles.gridBox, isSelected && styles.gridBoxSelected]}
                onPress={() => setChatTheme(t.id as any)}
                activeOpacity={0.7}
              >
                {isSelected && (
                  <View style={styles.checkBadge}>
                    <Ionicons name="checkmark" size={12} color="#FFF" />
                  </View>
                )}
                <View
                  style={[styles.colorCircle, { backgroundColor: t.color }]}
                />
                <Text
                  style={[
                    styles.gridText,
                    isSelected && styles.gridTextSelected,
                  ]}
                >
                  {t.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {biometricAvailable && (
          <>
            <Text style={styles.sectionLabel}>SECURITY</Text>
            <View style={styles.settingsBlock}>
              <View style={styles.settingRow}>
                <View style={styles.settingLeft}>
                  <Ionicons
                    name="finger-print-outline"
                    size={22}
                    color={theme.accent}
                  />
                  <Text style={styles.settingText}>
                    App Lock (Fingerprint/Face)
                  </Text>
                </View>
                <Switch
                  value={biometricEnabled}
                  onValueChange={toggleBiometric}
                  trackColor={{ false: theme.border, true: theme.accent }}
                />
              </View>
            </View>
          </>
        )}

        <Text style={styles.sectionLabel}>PREMIUM FEATURES</Text>
        <View style={styles.settingsBlock}>
          <View style={styles.settingRow}>
            <View style={styles.settingLeft}>
              <Ionicons
                name="shield-checkmark-outline"
                size={22}
                color={theme.accent}
              />
              <Text style={styles.settingText}>End-to-End Encryption</Text>
            </View>
            <Text style={styles.comingSoon}>Coming Soon</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.settingRow}>
            <View style={styles.settingLeft}>
              <Ionicons
                name="cloud-upload-outline"
                size={22}
                color={theme.accent}
              />
              <Text style={styles.settingText}>Cloud Backup</Text>
            </View>
            <Text style={styles.comingSoon}>Coming Soon</Text>
          </View>
        </View>

        <View style={styles.leaveContainer}>
          <TouchableOpacity
            style={styles.leaveButton}
            onPress={() => setAccountDialog("signOut")}
            activeOpacity={0.7}
          >
            <Ionicons name="log-out-outline" size={20} color={theme.error} />
            <Text style={styles.leaveText}>Sign out</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.deleteAccountButton}
            onPress={() => setAccountDialog("deleteAccount")}
            activeOpacity={0.7}
          >
            <Ionicons name="trash-outline" size={20} color={theme.error} />
            <Text style={styles.leaveText}>Delete account</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      <ConfirmationDialog
        visible={accountDialog !== null}
        title={
          accountDialog === "deleteAccount" ? "Delete account?" : "Sign out?"
        }
        message={
          accountDialog === "deleteAccount"
            ? "This permanently removes your account and cannot be undone."
            : "You can sign in again with your phone number."
        }
        confirmLabel={
          accountDialog === "deleteAccount" ? "Delete account" : "Sign out"
        }
        destructive={accountDialog === "deleteAccount"}
        backgroundColor={theme.background}
        surfaceColor={theme.surface}
        textColor={theme.text}
        secondaryTextColor={theme.secondaryText}
        borderColor={theme.border}
        accentColor={theme.accent}
        dangerColor={theme.error}
        onCancel={() => setAccountDialog(null)}
        onConfirm={() => {
          const action =
            accountDialog === "deleteAccount" ? onDeleteAccount : onLeave;
          setAccountDialog(null);
          action();
        }}
      />
    </SafeAreaView>
  );
}

function createStyles(theme: typeof themes.light) {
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
    content: { padding: 20 },
    profileSection: { alignItems: "center", marginBottom: 24, marginTop: 10 },
    avatarContainer: { position: "relative", marginBottom: 12 },
    avatarImage: { width: 100, height: 100, borderRadius: 50 },
    avatarPlaceholder: {
      width: 100,
      height: 100,
      borderRadius: 50,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: { color: "#FFFFFF", fontSize: 40, fontWeight: "bold" },
    cameraIconBadge: {
      position: "absolute",
      bottom: 0,
      right: 0,
      backgroundColor: theme.accent,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 3,
      borderColor: theme.background,
    },
    // <-- NEW: red "remove" X badge, top-right of the avatar
    removeBadge: {
      position: "absolute",
      top: 0,
      right: 0,
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: theme.error,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 3,
      borderColor: theme.background,
    },
    userName: { fontSize: 22, fontWeight: "700", color: theme.text },
    userId: { fontSize: 12, color: theme.secondaryText, marginTop: 4 },
    avatarError: {
      color: theme.error,
      fontSize: 12,
      marginTop: 6,
      textAlign: "center",
    },

    // <-- NEW: backup "Remove photo" text link
    removePhotoLink: {
      marginTop: 6,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    removePhotoText: {
      color: theme.error,
      fontSize: 12,
      fontWeight: "600",
    },

    phoneRow: {
      marginTop: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 10,
      backgroundColor: theme.surface,
    },
    phoneText: { color: theme.secondaryText, fontSize: 13 },
    phoneEditRow: {
      marginTop: 8,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    phoneEditInput: {
      minWidth: 180,
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderRadius: 10,
      backgroundColor: theme.surface,
      color: theme.text,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
      fontSize: 14,
    },
    phoneIconBtn: { padding: 4 },

    moreRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: theme.surface,
      borderRadius: 16,
      paddingHorizontal: 14,
      paddingVertical: 14,
      marginBottom: 24,
    },
    moreRowLeft: { flexDirection: "row", alignItems: "center", gap: 12, flex: 1 },
    moreIconWrap: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.background,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.border,
    },
    moreTitle: { fontSize: 15, fontWeight: "700", color: theme.text },
    moreSubtitle: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 2,
    },

    sectionLabel: {
      fontSize: 12,
      fontWeight: "700",
      color: theme.secondaryText,
      marginBottom: 12,
      marginLeft: 4,
      letterSpacing: 1,
    },
    gridRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      marginBottom: 24,
      gap: 10,
    },
    gridBox: {
      flex: 1,
      backgroundColor: theme.surface,
      borderRadius: 12,
      paddingVertical: 16,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 2,
      borderColor: "transparent",
      position: "relative",
    },
    gridBoxSelected: {
      borderColor: theme.accent,
      backgroundColor: theme.background,
    },
    checkBadge: {
      position: "absolute",
      top: 6,
      right: 6,
      backgroundColor: theme.accent,
      width: 20,
      height: 20,
      borderRadius: 10,
      alignItems: "center",
      justifyContent: "center",
    },
    gridText: {
      marginTop: 8,
      fontSize: 13,
      fontWeight: "600",
      color: theme.secondaryText,
    },
    gridTextSelected: { color: theme.accent },
    colorCircle: { width: 28, height: 28, borderRadius: 14, marginBottom: 4 },
    settingsBlock: {
      backgroundColor: theme.surface,
      borderRadius: 16,
      marginBottom: 24,
      overflow: "hidden",
    },
    settingRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: 16,
    },
    settingLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
    settingText: { fontSize: 15, color: theme.text },
    divider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.border,
      marginLeft: 50,
    },
    comingSoon: { fontSize: 11, color: theme.accent, fontWeight: "600" },
    leaveContainer: { marginTop: 8, marginBottom: 40 },
    leaveButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      paddingVertical: 16,
      borderRadius: 16,
      gap: 8,
    },
    deleteAccountButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: theme.surface,
      paddingVertical: 16,
      borderRadius: 16,
      gap: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.error,
    },
    leaveText: { color: theme.error, fontSize: 16, fontWeight: "700" },
  });
}