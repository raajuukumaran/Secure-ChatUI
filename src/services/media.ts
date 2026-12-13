import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";

export const MAX_MEDIA_DATA_URI_LENGTH = 5_500_000;

export function createImageDataUri(base64: string): string {
  if (!base64) throw new Error("Could not read the selected image.");
  return `data:image/jpeg;base64,${base64}`;
}

function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read the selected file."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("Could not read the selected file."));
        return;
      }

      const separator = reader.result.indexOf(",");
      if (separator < 0) {
        reject(new Error("Could not encode the selected file."));
        return;
      }
      resolve(reader.result.slice(separator + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export async function readUriAsBase64(uri: string): Promise<string> {
  if (Platform.OS === "web") {
    const response = await fetch(uri);
    if (!response.ok) {
      throw new Error("Could not read the selected file.");
    }
    return readBlobAsBase64(await response.blob());
  }

  return FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}
