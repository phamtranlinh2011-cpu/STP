export type ImageValidationResult = {
  valid: boolean;
  extension: "jpg" | "png" | "webp" | null;
  reason: string | null;
};
export function extensionForImage(mimeType: string): "jpg" | "png" | "webp" | null;
export function validateImageBuffer(buffer: Buffer, mimeType: string): ImageValidationResult;
