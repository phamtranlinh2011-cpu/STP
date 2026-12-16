export declare function reencodeValidatedImage(
  buffer: Buffer,
  declaredMimeType: string,
  purpose?: "avatar" | "cover" | "forum" | "opportunity",
): Promise<{
  buffer: Buffer;
  extension: "jpg" | "png" | "webp";
  contentType: "image/jpeg" | "image/png" | "image/webp";
}>;
