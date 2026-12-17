const MAX_DIMENSION = 1024;
const JPEG_QUALITY = 0.78;

export async function compressImageFile(file: Blob): Promise<{
  base64: string;
  mimeType: string;
  previewDataUrl: string;
}> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not initialize image canvas.");
    }
    ctx.drawImage(bitmap, 0, 0, width, height);

    const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
    const base64 = dataUrl.split(",")[1] ?? "";
    return {
      base64,
      mimeType: "image/jpeg",
      previewDataUrl: dataUrl,
    };
  } finally {
    bitmap.close();
  }
}

export function captureVideoFrame(
  video: HTMLVideoElement,
  options?: {
    maxDim?: number;
    quality?: number;
    cropBox?: { x: number; y: number; w: number; h: number };
  }
): {
  base64: string;
  mimeType: string;
  previewDataUrl: string;
} {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error("Video stream is not ready yet.");
  }

  const maxDim = options?.maxDim ?? MAX_DIMENSION;
  const quality = options?.quality ?? JPEG_QUALITY;
  const box = options?.cropBox ?? { x: 15, y: 20, w: 70, h: 60 };

  const sx = Math.round(vw * (box.x / 100));
  const sy = Math.round(vh * (box.y / 100));
  const sw = Math.max(1, Math.round(vw * (box.w / 100)));
  const sh = Math.max(1, Math.round(vh * (box.h / 100)));

  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize frame canvas.");
  }
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);

  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  const base64 = dataUrl.split(",")[1] ?? "";
  return {
    base64,
    mimeType: "image/jpeg",
    previewDataUrl: dataUrl,
  };
}

/**
 * Computes a 64x36 grayscale fingerprint from the custom crop region of a video.
 */
export function sampleVideoFingerprint(
  video: HTMLVideoElement,
  scratchCanvas: HTMLCanvasElement,
  cropBox?: { x: number; y: number; w: number; h: number }
): Uint8Array | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const w = 64;
  const h = 36;
  if (scratchCanvas.width !== w) scratchCanvas.width = w;
  if (scratchCanvas.height !== h) scratchCanvas.height = h;
  const ctx = scratchCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const box = cropBox ?? { x: 15, y: 20, w: 70, h: 60 };
  const sx = Math.round(vw * (box.x / 100));
  const sy = Math.round(vh * (box.y / 100));
  const sw = Math.max(1, Math.round(vw * (box.w / 100)));
  const sh = Math.max(1, Math.round(vh * (box.h / 100)));

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const luma = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    luma[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return luma;
}

export function computeFrameDifference(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || a.length === 0) return 1;
  let changed = 0;
  for (let i = 0; i < a.length; i++) {
    if (Math.abs(a[i] - b[i]) > 15) {
      changed++;
    }
  }
  return changed / a.length;
}
