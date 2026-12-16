import sharp from "sharp";
import { validateImageBuffer } from "../../scripts/lib/media-validation.mjs";

const PURPOSE_BOUNDS = {
  avatar: { maxBytes: 3 * 1024 * 1024, maxWidth: 1024, maxHeight: 1024 },
  cover: { maxBytes: 4 * 1024 * 1024, maxWidth: 1920, maxHeight: 1080 },
  forum: { maxBytes: 4 * 1024 * 1024, maxWidth: 1920, maxHeight: 1920 },
  opportunity: { maxBytes: 4 * 1024 * 1024, maxWidth: 1920, maxHeight: 1920 },
};

const FORMAT_META = {
  jpeg: { extension: "jpg", contentType: "image/jpeg" },
  png: { extension: "png", contentType: "image/png" },
  webp: { extension: "webp", contentType: "image/webp" },
};

/**
 * Validates raw signature, decodes pixels using sharp (failing on malformed/polyglot streams),
 * strips all metadata (EXIF/ICC/XMP/trailing chunks), enforces bounded dimensions,
 * and re-encodes into a canonical raster buffer.
 */
export async function reencodeValidatedImage(buffer, declaredMimeType, purpose = "forum") {
  const bounds = PURPOSE_BOUNDS[purpose];
  if (!bounds) {
    throw new Error("UNSUPPORTED_PURPOSE");
  }
  const initialCheck = validateImageBuffer(buffer, declaredMimeType);
  if (!initialCheck.valid || !initialCheck.extension) {
    throw new Error(initialCheck.reason || "INVALID_IMAGE_HEADER");
  }

  const expectedSharpFormat =
    initialCheck.extension === "jpg"
      ? "jpeg"
      : initialCheck.extension === "png"
        ? "png"
        : "webp";

  const metadata = await sharp(buffer, {
    limitInputPixels: 36_000_000,
    failOn: "truncated",
    animated: false,
  }).metadata();

  if (
    metadata.format !== expectedSharpFormat
    || !metadata.width
    || !metadata.height
    || metadata.width < 1
    || metadata.height < 1
  ) {
    throw new Error("IMAGE_FORMAT_OR_DIMENSION_INVALID");
  }

  let pipeline = sharp(buffer, {
    limitInputPixels: 36_000_000,
    failOn: "truncated",
    animated: false,
  })
    .rotate()
    .resize({
      width: bounds.maxWidth,
      height: bounds.maxHeight,
      fit: "inside",
      withoutEnlargement: true,
    });

  if (expectedSharpFormat === "png") {
    pipeline = pipeline.png({ compressionLevel: 9 });
  } else if (expectedSharpFormat === "webp") {
    pipeline = pipeline.webp({ quality: 84 });
  } else {
    pipeline = pipeline.jpeg({ quality: 84, mozjpeg: true });
  }

  const reencodedBuffer = await pipeline.toBuffer();
  if (!Buffer.isBuffer(reencodedBuffer) || reencodedBuffer.length === 0 || reencodedBuffer.length > bounds.maxBytes) {
    throw new Error("REENCODED_IMAGE_OUT_OF_BOUNDS");
  }

  const canonical = FORMAT_META[expectedSharpFormat];
  return {
    buffer: reencodedBuffer,
    extension: canonical.extension,
    contentType: canonical.contentType,
  };
}
