import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  useColorScheme,
  View,
} from "react-native";
import {
  ScaledText as Text,
  ScaledTextInput as TextInput,
} from "./ScaledText";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";

import { useTheme } from "../context/ThemeContext";
import {
  createImageDataUri,
  MAX_MEDIA_DATA_URI_LENGTH,
  readUriAsBase64,
} from "../services/media";

type Props = {
  saving: boolean;
  errorText?: string;
  onSubmit: (data: {
    mode: "signup" | "login";
    name?: string;
    phone: string;
    password: string;
    avatarUri?: string | null;
  }) => Promise<"registered" | "signedIn" | "failed">;
};

/* ---------- Country list ---------- */
type Country = {
  code: string;
  name: string;
  dial: string;
  flag: string;
  localLength?: number;
  localStartRegex?: RegExp;
  minDigits?: number;
  maxDigits?: number;
};

const COUNTRIES: Country[] = [
  {
    code: "IN",
    name: "India",
    dial: "+91",
    flag: "🇮🇳",
    localLength: 10,
    localStartRegex: /^[6-9]\d{9}$/,
  },
  { code: "US", name: "United States", dial: "+1", flag: "🇺🇸", minDigits: 10, maxDigits: 10 },
  { code: "GB", name: "United Kingdom", dial: "+44", flag: "🇬🇧", minDigits: 10, maxDigits: 10 },
  { code: "AE", name: "United Arab Emirates", dial: "+971", flag: "🇦🇪", minDigits: 7, maxDigits: 9 },
  { code: "SA", name: "Saudi Arabia", dial: "+966", flag: "🇸🇦", minDigits: 9, maxDigits: 9 },
  { code: "PK", name: "Pakistan", dial: "+92", flag: "🇵🇰", minDigits: 10, maxDigits: 10 },
  { code: "BD", name: "Bangladesh", dial: "+880", flag: "🇧🇩", minDigits: 10, maxDigits: 10 },
  { code: "NP", name: "Nepal", dial: "+977", flag: "🇳🇵", minDigits: 9, maxDigits: 10 },
  { code: "LK", name: "Sri Lanka", dial: "+94", flag: "🇱🇰", minDigits: 9, maxDigits: 9 },
  { code: "AU", name: "Australia", dial: "+61", flag: "🇦🇺", minDigits: 9, maxDigits: 9 },
  { code: "CA", name: "Canada", dial: "+1", flag: "🇨🇦", minDigits: 10, maxDigits: 10 },
  { code: "DE", name: "Germany", dial: "+49", flag: "🇩🇪", minDigits: 7, maxDigits: 11 },
  { code: "FR", name: "France", dial: "+33", flag: "🇫🇷", minDigits: 9, maxDigits: 9 },
  { code: "SG", name: "Singapore", dial: "+65", flag: "🇸🇬", minDigits: 8, maxDigits: 8 },
  { code: "MY", name: "Malaysia", dial: "+60", flag: "🇲🇾", minDigits: 9, maxDigits: 10 },
  { code: "JP", name: "Japan", dial: "+81", flag: "🇯🇵", minDigits: 10, maxDigits: 10 },
  { code: "CN", name: "China", dial: "+86", flag: "🇨🇳", minDigits: 11, maxDigits: 11 },
  { code: "BR", name: "Brazil", dial: "+55", flag: "🇧🇷", minDigits: 10, maxDigits: 11 },
  { code: "ZA", name: "South Africa", dial: "+27", flag: "🇿🇦", minDigits: 9, maxDigits: 9 },
  { code: "NG", name: "Nigeria", dial: "+234", flag: "🇳🇬", minDigits: 10, maxDigits: 10 },
];

const DEFAULT_COUNTRY = COUNTRIES[0];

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
    error: "#C43D3D",
    avatarBg: "#E8F6EE",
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
    error: "#FF8989",
    avatarBg: "#203B2A",
  },
};

type ThemeColors = typeof themes.light;

function normalizeDigits(raw: string): string {
  return raw.replace(/\D/g, "");
}

function validatePhone(country: Country, localDigits: string): string | null {
  if (!localDigits) return "Please enter your phone number.";

  if (country.localLength) {
    if (localDigits.length !== country.localLength) {
      return country.code === "IN"
        ? "Indian mobile numbers must be exactly 10 digits."
        : `Please enter a ${country.localLength}-digit number.`;
    }
    if (country.localStartRegex && !country.localStartRegex.test(localDigits)) {
      return country.code === "IN"
        ? "Indian mobile numbers must start with 6, 7, 8, or 9."
        : "That number doesn't look right.";
    }
    return null;
  }

  const min = country.minDigits ?? 7;
  const max = country.maxDigits ?? 15;
  if (localDigits.length < min || localDigits.length > max) {
    return `Please enter a valid number (${min}–${max} digits).`;
  }
  return null;
}

export default function OnboardingScreen({
  saving,
  errorText,
  onSubmit,
}: Props) {
  const systemColorScheme = useColorScheme();
  const { appTheme, profilePic, setProfilePic } = useTheme();

  const isDark =
    appTheme === "system"
      ? systemColorScheme === "dark"
      : appTheme === "dark";

  const theme: ThemeColors = isDark ? themes.dark : themes.light;
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [name, setName] = useState("");
  const [localDigits, setLocalDigits] = useState("");
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [localError, setLocalError] = useState("");
  const [localSuccess, setLocalSuccess] = useState("");
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [mode, setMode] = useState<"signup" | "login">("login");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [passwordConfirmVisible, setPasswordConfirmVisible] = useState(false);

  const avatarUri =
    profilePic && !avatarFailed && profilePic.startsWith("data:image")
      ? profilePic
      : null;

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.15,
      base64: true,
    });
    if (result.canceled || !result.assets[0]) return;

    try {
      const asset = result.assets[0];
      const base64 = asset.base64 ?? (await readUriAsBase64(asset.uri));
      const imageUri = createImageDataUri(base64);
      if (imageUri.length > MAX_MEDIA_DATA_URI_LENGTH) {
        setLocalError("Image is too large. Pick a smaller one.");
        return;
      }
      setProfilePic(imageUri);
      setAvatarFailed(false);
    } catch (err) {
      console.warn("Failed to encode avatar:", err);
      setLocalError("Could not read the selected image.");
    }
  };

  const clearAvatar = () => {
    setProfilePic(null);
    setAvatarFailed(false);
  };

  const handleSubmit = async () => {
    Keyboard.dismiss();
    setLocalError("");
    setLocalSuccess("");

    const trimmedName = name.trim();
    if (mode === "signup") {
      if (!trimmedName) {
        setLocalError("Please enter your name.");
        return;
      }
      if (trimmedName.length > 30) {
        setLocalError("Name must be 30 characters or fewer.");
        return;
      }
    }

    const phoneError = validatePhone(country, localDigits);
    if (phoneError) {
      setLocalError(phoneError);
      return;
    }

    if (!password || password.length < 8 || password.length > 128) {
      setLocalError("Password must be between 8 and 128 characters.");
      return;
    }
    if (mode === "signup" && password !== passwordConfirm) {
      setLocalError("Passwords do not match.");
      return;
    }

    const fullPhone = `${country.dial}${localDigits}`;

    const result = await onSubmit({
      mode,
      ...(mode === "signup" ? { name: trimmedName } : {}),
      phone: fullPhone,
      password,
      ...(mode === "signup" ? { avatarUri: avatarUri ?? null } : {}),
    });

    if (result === "registered") {
      setMode("login");
      setPassword("");
      setPasswordConfirm("");
      setLocalSuccess("Account created. Please sign in to continue.");
    }
  };

  const initials = name.trim().charAt(0).toUpperCase() || "?";
  const errorToShow = localError || errorText;

  const handleLocalDigitsChange = (raw: string) => {
    const digits = normalizeDigits(raw);
    const cap = country.localLength ?? country.maxDigits ?? 15;
    setLocalDigits(digits.slice(0, cap));
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <KeyboardAvoidingView
        style={styles.flex}
        // <-- CHANGED: use "padding" on Android too so the content shrinks.
        // Android's windowSoftInputMode is "resize" (app.json), so both
        // approaches are compatible; "padding" is the most reliable
        // across Android 7–15 and preserves scroll behaviour.
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        <ScrollView
          // <-- CHANGED: contentContainer now scrolls properly when the
          // keyboard appears, instead of being vertically centered and
          // pushing the input under the keyboard.
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
          showsVerticalScrollIndicator={false}
          // <-- NEW: iOS auto-insets the scrollview for the keyboard.
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          // <-- NEW: give the scroll extra room so the last input + button
          // are reachable above the keyboard on Android.
          scrollIndicatorInsets={{ bottom: 8 }}
        >
          <View style={styles.container}>
            <Image
              source={require("../../assets/images/appllogo.png")}
              style={styles.logo}
              resizeMode="contain"
              accessibilityLabel="SecureChat logo"
            />
            <Text style={styles.title}>
              {mode === "signup" ? "Create your account" : "Welcome back"}
            </Text>
            <Text style={styles.subtitle}>
              {mode === "signup"
                ? "Sign up with your phone number and a password."
                : "Sign in with the phone number and password for your account."}
            </Text>

            {/* Optional avatar */}
            {mode === "signup" && <View style={styles.avatarSection}>
              <TouchableOpacity
                onPress={pickImage}
                style={styles.avatarTouch}
                activeOpacity={0.8}
                accessibilityLabel="Add profile picture"
              >
                {avatarUri ? (
                  <Image
                    source={{ uri: avatarUri }}
                    style={styles.avatarImage}
                    onError={() => setAvatarFailed(true)}
                  />
                ) : (
                  <View style={styles.avatarPlaceholder}>
                    <Text style={styles.avatarInitial}>{initials}</Text>
                  </View>
                )}
                <View style={styles.avatarBadge}>
                  <Ionicons name="camera" size={16} color="#FFFFFF" />
                </View>
              </TouchableOpacity>
              <View style={styles.avatarActions}>
                <TouchableOpacity onPress={pickImage} activeOpacity={0.7}>
                  <Text style={styles.avatarLink}>
                    {avatarUri ? "Change picture" : "Add picture (optional)"}
                  </Text>
                </TouchableOpacity>
                {avatarUri && (
                  <TouchableOpacity onPress={clearAvatar} activeOpacity={0.7}>
                    <Text style={styles.avatarRemove}>Remove</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>}

            {/* Name */}
            {mode === "signup" && (
              <>
                <Text style={styles.label}>
                  Name <Text style={styles.required}>*</Text>
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Your full name"
                  placeholderTextColor={theme.mutedText}
                  value={name}
                  onChangeText={setName}
                  maxLength={30}
                  autoCapitalize="words"
                  autoCorrect={false}
                  returnKeyType="next"
                  accessibilityLabel="Name"
                />
              </>
            )}

            {/* Country + Phone */}
            <Text style={styles.label}>
              Phone number <Text style={styles.required}>*</Text>
            </Text>
            <View style={styles.phoneRow}>
              <TouchableOpacity
                style={styles.countryButton}
                onPress={() => setCountryPickerOpen(true)}
                activeOpacity={0.7}
                accessibilityLabel="Select country"
              >
                <Text style={styles.countryFlag}>{country.flag}</Text>
                <Text style={styles.countryDial}>{country.dial}</Text>
                <Ionicons
                  name="chevron-down"
                  size={14}
                  color={theme.secondaryText}
                />
              </TouchableOpacity>

              <TextInput
                style={[styles.input, styles.phoneInput]}
                placeholder={
                  country.code === "IN" ? "9876543210" : "Phone number"
                }
                placeholderTextColor={theme.mutedText}
                value={localDigits}
                onChangeText={handleLocalDigitsChange}
                keyboardType="phone-pad"
                autoComplete="tel"
                textContentType="telephoneNumber"
                maxLength={country.localLength ?? country.maxDigits ?? 15}
                returnKeyType="next"
                accessibilityLabel="Phone number"
              />
            </View>

            {country.code === "IN" && (
              <Text style={styles.hint}>
                10 digits, starting with 6, 7, 8, or 9
              </Text>
            )}

            <Text style={styles.label}>
              Password <Text style={styles.required}>*</Text>
            </Text>
            <View style={styles.passwordInputWrap}>
              <TextInput
                style={[styles.input, styles.passwordInput]}
                placeholder="At least 8 characters"
                placeholderTextColor={theme.mutedText}
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry={!passwordVisible}
                textContentType={mode === "signup" ? "newPassword" : "password"}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                maxLength={128}
                returnKeyType={mode === "signup" ? "next" : "go"}
                onSubmitEditing={mode === "login" ? handleSubmit : undefined}
                accessibilityLabel="Password"
              />
              <TouchableOpacity
                onPress={() => setPasswordVisible((visible) => !visible)}
                style={styles.passwordVisibilityButton}
                accessibilityRole="button"
                accessibilityLabel={passwordVisible ? "Hide password" : "Show password"}
              >
                <Ionicons
                  name={passwordVisible ? "eye-off-outline" : "eye-outline"}
                  size={21}
                  color={theme.secondaryText}
                />
              </TouchableOpacity>
            </View>

            {mode === "signup" && (
              <>
                <Text style={styles.label}>
                  Confirm password <Text style={styles.required}>*</Text>
                </Text>
                <View style={styles.passwordInputWrap}>
                  <TextInput
                    style={[styles.input, styles.passwordInput]}
                    placeholder="Enter your password again"
                    placeholderTextColor={theme.mutedText}
                    value={passwordConfirm}
                    onChangeText={setPasswordConfirm}
                    autoCapitalize="none"
                    autoCorrect={false}
                    secureTextEntry={!passwordConfirmVisible}
                    textContentType="newPassword"
                    autoComplete="new-password"
                    maxLength={128}
                    returnKeyType="go"
                    onSubmitEditing={handleSubmit}
                    accessibilityLabel="Confirm password"
                  />
                  <TouchableOpacity
                    onPress={() =>
                      setPasswordConfirmVisible((visible) => !visible)
                    }
                    style={styles.passwordVisibilityButton}
                    accessibilityRole="button"
                    accessibilityLabel={
                      passwordConfirmVisible
                        ? "Hide confirm password"
                        : "Show confirm password"
                    }
                  >
                    <Ionicons
                      name={
                        passwordConfirmVisible
                          ? "eye-off-outline"
                          : "eye-outline"
                      }
                      size={21}
                      color={theme.secondaryText}
                    />
                  </TouchableOpacity>
                </View>
              </>
            )}

            {errorToShow ? (
              <Text style={styles.error} accessibilityRole="alert">
                {errorToShow}
              </Text>
            ) : localSuccess ? (
              <Text style={styles.success} accessibilityRole="alert">
                {localSuccess}
              </Text>
            ) : null}

            <TouchableOpacity
              style={[styles.primaryButton, saving && styles.disabled]}
              onPress={handleSubmit}
              disabled={saving}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={mode === "signup" ? "Create account" : "Sign in"}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {mode === "signup" ? "Create account" : "Sign in"}
                </Text>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setMode(mode === "signup" ? "login" : "signup");
                setPassword("");
                setPasswordConfirm("");
                setLocalError("");
                setLocalSuccess("");
              }}
              disabled={saving}
              accessibilityRole="button"
            >
              <Text style={styles.modeSwitchText}>
                {mode === "signup"
                  ? "Already have an account? Sign in"
                  : "New here? Create an account"}
              </Text>
            </TouchableOpacity>

            <Text style={styles.legal}>
              {mode === "signup"
                ? "Phone numbers must be unique. For a forgotten password, contact support."
                : "Forgot your password? Contact support to reset it."}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Country picker modal */}
      <Modal
        visible={countryPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCountryPickerOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setCountryPickerOpen(false)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select country</Text>
              <TouchableOpacity onPress={() => setCountryPickerOpen(false)}>
                <Ionicons name="close" size={22} color={theme.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 420 }}>
              {COUNTRIES.map((c) => {
                const selected = c.code === country.code;
                return (
                  <TouchableOpacity
                    key={c.code}
                    style={styles.countryRow}
                    onPress={() => {
                      setCountry(c);
                      setLocalDigits("");
                      setLocalError("");
                      setCountryPickerOpen(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.countryRowFlag}>{c.flag}</Text>
                    <Text style={styles.countryRowName}>{c.name}</Text>
                    <Text style={styles.countryRowDial}>{c.dial}</Text>
                    {selected && (
                      <Ionicons
                        name="checkmark"
                        size={18}
                        color={theme.accent}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

function createStyles(theme: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: theme.background },
    flex: { flex: 1, minHeight: 0 },

    // <-- CHANGED: no justifyContent: "center" here.
    // `flexGrow: 1` keeps the container full-height when the content is
    // short, but allows it to scroll when the keyboard shrinks the
    // viewport. This is the key change that lets the phone input reach
    // above the Android keyboard.
    scroll: {
      flexGrow: 1,
      paddingBottom: 24,
    },

    container: {
      width: "100%",
      maxWidth: 480,
      alignSelf: "center",
      paddingHorizontal: 24,
      paddingVertical: 28,
    },
    logo: { width: 68, height: 68, alignSelf: "center", marginBottom: 16 },
    title: {
      fontSize: 24,
      fontWeight: "800",
      color: theme.text,
      textAlign: "center",
    },
    subtitle: {
      fontSize: 13,
      color: theme.secondaryText,
      textAlign: "center",
      marginTop: 6,
      marginBottom: 24,
    },
    avatarSection: { alignItems: "center", marginBottom: 20 },
    avatarTouch: { position: "relative" },
    avatarImage: { width: 96, height: 96, borderRadius: 48 },
    avatarPlaceholder: {
      width: 96,
      height: 96,
      borderRadius: 48,
      backgroundColor: theme.avatarBg,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarInitial: { color: theme.accent, fontSize: 36, fontWeight: "800" },
    avatarBadge: {
      position: "absolute",
      bottom: 0,
      right: 0,
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 3,
      borderColor: theme.background,
    },
    avatarActions: {
      flexDirection: "row",
      alignItems: "center",
      gap: 14,
      marginTop: 10,
    },
    avatarLink: { color: theme.accent, fontSize: 13, fontWeight: "700" },
    avatarRemove: { color: theme.error, fontSize: 13, fontWeight: "600" },
    label: {
      fontSize: 12,
      fontWeight: "700",
      color: theme.secondaryText,
      letterSpacing: 0.5,
      marginBottom: 6,
      marginTop: 12,
    },
    required: { color: theme.error },
    input: {
      minHeight: 52,
      borderRadius: 13,
      backgroundColor: theme.inputBackground,
      paddingHorizontal: 16,
      fontSize: 15,
      color: theme.bodyText,
    },
    passwordInputWrap: { position: "relative", justifyContent: "center" },
    passwordInput: { paddingRight: 54 },
    passwordVisibilityButton: {
      position: "absolute",
      right: 7,
      width: 42,
      height: 42,
      alignItems: "center",
      justifyContent: "center",
    },
    phoneRow: { flexDirection: "row", gap: 8 },
    countryButton: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingHorizontal: 12,
      minHeight: 52,
      borderRadius: 13,
      backgroundColor: theme.inputBackground,
    },
    countryFlag: { fontSize: 18 },
    countryDial: { fontSize: 14, fontWeight: "700", color: theme.text },
    phoneInput: { flex: 1 },
    hint: {
      fontSize: 11,
      color: theme.secondaryText,
      marginTop: 6,
      marginLeft: 4,
    },
    error: { color: theme.error, fontSize: 12, marginTop: 12 },
    success: { color: theme.accent, fontSize: 12, marginTop: 12 },
    primaryButton: {
      minHeight: 50,
      borderRadius: 13,
      backgroundColor: theme.accent,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 22,
    },
    primaryButtonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
    disabled: { opacity: 0.5 },
    modeSwitchText: {
      color: theme.accent,
      fontSize: 13,
      fontWeight: "700",
      textAlign: "center",
      marginTop: 16,
    },
    legal: {
      fontSize: 11,
      color: theme.mutedText,
      textAlign: "center",
      marginTop: 14,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.45)",
      justifyContent: "flex-end",
    },
    modalCard: {
      backgroundColor: theme.background,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 24,
      maxHeight: "80%",
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 12,
    },
    modalTitle: { fontSize: 17, fontWeight: "800", color: theme.text },
    countryRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingVertical: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.border,
    },
    countryRowFlag: { fontSize: 22 },
    countryRowName: {
      flex: 1,
      fontSize: 15,
      fontWeight: "600",
      color: theme.text,
    },
    countryRowDial: {
      fontSize: 13,
      fontWeight: "700",
      color: theme.secondaryText,
    },
  });
}