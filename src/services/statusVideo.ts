import { Platform } from "react-native";

export const MAX_STATUS_VIDEO_DURATION_MS = 15_000;

export type PreparedStatusVideo = {
  uri: string;
  mimeType: string;
  trimmed: boolean;
  cleanup?: () => Promise<void> | void;
};

type StreamableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
  webkitCaptureStream?: () => MediaStream;
};

export async function prepareStatusVideo(
  uri: string,
  sourceMimeType?: string | null,
): Promise<PreparedStatusVideo> {
  if (Platform.OS === "web") {
    return prepareWebStatusVideo(uri, sourceMimeType);
  }

  const { deleteFile, isValidFile, trim } = await import(
    "react-native-video-trim"
  );
  const info = await isValidFile(uri);
  if (!info.isValid || info.fileType !== "video" || info.duration <= 0) {
    throw new Error("Could not read the selected video.");
  }
  if (info.duration <= MAX_STATUS_VIDEO_DURATION_MS) {
    return {
      uri,
      mimeType: sourceMimeType || inferVideoMimeType(uri),
      trimmed: false,
    };
  }

  const result = await trim(uri, {
    startTime: 0,
    endTime: MAX_STATUS_VIDEO_DURATION_MS,
    enablePreciseTrimming: true,
    outputExt: "mp4",
  });
  if (!result.success || !result.outputPath) {
    throw new Error("Could not trim the video to 15 seconds.");
  }

  return {
    uri: toFileUri(result.outputPath),
    mimeType: "video/mp4",
    trimmed: true,
    cleanup: () => deleteFile(result.outputPath).then(() => undefined),
  };
}

async function prepareWebStatusVideo(
  uri: string,
  sourceMimeType?: string | null,
): Promise<PreparedStatusVideo> {
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot trim videos automatically.");
  }

  const video = document.createElement("video") as StreamableVideo;
  video.preload = "auto";
  video.playsInline = true;
  video.src = uri;
  try {
    await waitForVideoMetadata(video);
  } catch {
    throw new Error("Could not read the selected video.");
  }

  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    throw new Error("Could not determine the selected video's duration.");
  }
  if (video.duration * 1000 <= MAX_STATUS_VIDEO_DURATION_MS) {
    return {
      uri,
      mimeType: sourceMimeType || "video/mp4",
      trimmed: false,
    };
  }

  const stream =
    video.captureStream?.() ??
    video.mozCaptureStream?.() ??
    video.webkitCaptureStream?.();
  if (!stream) {
    throw new Error("This browser cannot trim videos automatically.");
  }

  const mimeType = [
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ].find((candidate) => MediaRecorder.isTypeSupported(candidate));
  if (!mimeType) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error("This browser does not support video trimming.");
  }

  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: BlobPart[] = [];
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    video.pause();
    if (recorder.state !== "inactive") recorder.stop();
  };

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = () => reject(new Error("Video trimming failed."));
      recorder.onstop = () =>
        resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));

      recorder.start(200);
      void video
        .play()
        .then(() => {
          stopTimer = setTimeout(
            stop,
            MAX_STATUS_VIDEO_DURATION_MS - 200,
          );
        })
        .catch(() => reject(new Error("Could not play the video for trimming.")));
    });

    if (blob.size === 0) throw new Error("Video trimming produced an empty clip.");
    const trimmedUri = URL.createObjectURL(blob);
    return {
      uri: trimmedUri,
      mimeType: blob.type || mimeType,
      trimmed: true,
      cleanup: () => URL.revokeObjectURL(trimmedUri),
    };
  } finally {
    if (stopTimer) clearTimeout(stopTimer);
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
}

function waitForVideoMetadata(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => finish(new Error("Video metadata timed out.")),
      15_000,
    );
    const finish = (error?: Error) => {
      clearTimeout(timeout);
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
      if (error) reject(error);
      else resolve();
    };
    const onLoaded = () => finish();
    const onError = () => finish(new Error("Video metadata could not be loaded."));
    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

function toFileUri(path: string): string {
  return path.startsWith("file://") ? path : `file://${path}`;
}

function inferVideoMimeType(uri: string): string {
  const extension = uri.split(/[?#]/, 1)[0].split(".").pop()?.toLowerCase();
  if (extension === "mov") return "video/quicktime";
  if (extension === "webm") return "video/webm";
  return "video/mp4";
}
