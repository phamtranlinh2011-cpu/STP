const MIME_TO_EXTENSION = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

export function extensionForImage(mimeType) {
  return MIME_TO_EXTENSION.get(String(mimeType || "").toLowerCase()) || null;
}

export function validateImageBuffer(buffer, mimeType) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return { valid: false, extension: null, reason: "invalid_or_empty_file" };
  const extension = extensionForImage(mimeType);
  if (!extension) return { valid: false, extension: null, reason: "unsupported_mime_type" };

  let signatureMatches = false;
  if (extension === "png") {
    signatureMatches = buffer.length >= 45
      && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      && buffer.toString("ascii", 12, 16) === "IHDR"
      && buffer.subarray(buffer.length - 8, buffer.length - 4).equals(Buffer.from("IEND"));
  } else if (extension === "jpg") {
    signatureMatches = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
      && buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9;
  } else if (extension === "webp") {
    signatureMatches = buffer.length >= 20
      && buffer.toString("ascii", 0, 4) === "RIFF"
      && buffer.readUInt32LE(4) === buffer.length - 8
      && buffer.toString("ascii", 8, 12) === "WEBP";
  }

  if (!signatureMatches) return { valid: false, extension, reason: "file_signature_mismatch" };
  return { valid: true, extension, reason: null };
}
