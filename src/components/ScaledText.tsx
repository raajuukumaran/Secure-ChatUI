import React from "react";
import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
} from "react-native";

import { useAppFontScale } from "../context/ThemeContext";

function scaleTextStyle(
  style: StyleProp<TextStyle>,
  scale: number,
): StyleProp<TextStyle> {
  const resolved = StyleSheet.flatten(style);
  const scaled: TextStyle = {
    fontSize: Math.round(
      (typeof resolved?.fontSize === "number" ? resolved.fontSize : 14) * scale,
    ),
    ...(typeof resolved?.lineHeight === "number"
      ? { lineHeight: Math.round(resolved.lineHeight * scale) }
      : {}),
  };
  return [style, scaled];
}

export function ScaledText(props: TextProps) {
  const scale = useAppFontScale();
  return <NativeText {...props} style={scaleTextStyle(props.style, scale)} />;
}

export function ScaledTextInput(props: TextInputProps) {
  const scale = useAppFontScale();
  return (
    <NativeTextInput {...props} style={scaleTextStyle(props.style, scale)} />
  );
}
