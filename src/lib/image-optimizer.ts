const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const INLINE_DATA_URL_PATTERN = /^data:image\/(?:webp|jpeg|png|gif);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeInlineImageDataUrl(value: unknown, maxLength = 2048): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength && INLINE_DATA_URL_PATTERN.test(trimmed);
}

/** Resize and re-encode selected images in the browser. Re-encoding also strips EXIF metadata. */
export async function optimizeImageFile(file: File, maxEdge: number, quality = 0.84): Promise<File> {
  if (!ALLOWED_IMAGE_TYPES.has(file.type) || typeof createImageBitmap !== "function") return file;
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob || !blob.type.startsWith("image/")) return file;
    const extension = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    const name = `${file.name.replace(/\.[^.]+$/, "")}.${extension}`;
    return new File([blob], name, { type: blob.type, lastModified: Date.now() });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

/**
 * Encode an avatar or cover image into a compact inline data URL (`<= 2040` chars)
 * for direct Firestore profile persistence when Cloud Storage is unavailable.
 */
export async function encodeInlineProfileImage(
  file: File,
  kind: "avatar" | "cover",
  maxLength = 2040,
): Promise<string> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    throw new Error("Trình duyệt không hỗ trợ xử lý ảnh trực tiếp.");
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const targetRatio = kind === "avatar" ? 1 : 2.8;
    const sourceRatio = bitmap.width / Math.max(1, bitmap.height);
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;

    if (sourceRatio > targetRatio) {
      sw = Math.max(1, Math.round(bitmap.height * targetRatio));
      sx = Math.max(0, Math.round((bitmap.width - sw) / 2));
    } else {
      sh = Math.max(1, Math.round(bitmap.width / targetRatio));
      sy = Math.max(0, Math.round((bitmap.height - sh) / 2));
    }

    const dimensionTiers: ReadonlyArray<readonly [number, number]> = kind === "avatar"
      ? [[96, 96], [80, 80], [64, 64], [52, 52], [44, 44], [36, 36], [28, 28]]
      : [[196, 70], [168, 60], [140, 50], [118, 42], [98, 35], [84, 30], [70, 25]];
    const webpQualities = [0.76, 0.62, 0.48, 0.34];
    const jpegQualities = [0.68, 0.52, 0.36, 0.22];

    const canvas = document.createElement("canvas");
    for (const [width, height] of dimensionTiers) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) continue;

      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);

      for (const quality of webpQualities) {
        const dataUrl = canvas.toDataURL("image/webp", quality);
        if (dataUrl.startsWith("data:image/webp;base64,") && dataUrl.length <= maxLength) {
          return dataUrl;
        }
      }

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, width, height);

      for (const quality of jpegQualities) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.startsWith("data:image/jpeg;base64,") && dataUrl.length <= maxLength) {
          return dataUrl;
        }
      }
    }

    throw new Error("Ảnh quá phức tạp để nén vào hồ sơ. Vui lòng chọn ảnh đơn giản hơn.");
  } finally {
    bitmap?.close();
  }
}

/**
 * Encode an opportunity poster image into a compact, readable WebP/JPEG data URL
 * (`<= 320_000` chars) stored in the dedicated `opportunityMedia/{id}` document
 * when server-side Cloud Storage upload is unavailable.
 */
export async function encodeOpportunityImageDataUrl(
  file: File,
  maxLength = 320_000,
): Promise<string> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
    throw new Error("Trình duyệt không hỗ trợ xử lý ảnh trực tiếp.");
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const maxEdges = [1080, 900, 760, 640, 520, 420];
    const webpQualities = [0.82, 0.72, 0.62, 0.5, 0.38];
    const jpegQualities = [0.76, 0.64, 0.5, 0.38];
    const canvas = document.createElement("canvas");

    for (const maxEdge of maxEdges) {
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) continue;

      context.clearRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);

      for (const quality of webpQualities) {
        const dataUrl = canvas.toDataURL("image/webp", quality);
        if (dataUrl.startsWith("data:image/webp;base64,") && dataUrl.length <= maxLength) {
          return dataUrl;
        }
      }

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.drawImage(bitmap, 0, 0, width, height);

      for (const quality of jpegQualities) {
        const dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.startsWith("data:image/jpeg;base64,") && dataUrl.length <= maxLength) {
          return dataUrl;
        }
      }
    }

    throw new Error("Ảnh quá lớn hoặc quá chi tiết để lưu trực tiếp. Vui lòng chọn ảnh nhẹ hơn hoặc dán liên kết https://.");
  } finally {
    bitmap?.close();
  }
}


