import React from "react";
import { View, StyleSheet } from "react-native";
import { ScaledText as Text } from "../ScaledText";

export default function TranslationScreenWeb({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Translation</Text>
      <Text style={styles.message}>
        On-device translation (ML Kit) is only available on iOS and Android.
        Please use the mobile app for this feature.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: "center", alignItems: "center", padding: 20 },
  title: { fontSize: 20, fontWeight: "bold", marginBottom: 10 },
  message: { textAlign: "center", color: "#666" },
});