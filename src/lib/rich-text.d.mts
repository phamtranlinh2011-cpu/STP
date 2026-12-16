export type RichTextNode =
  | { type: "text"; text: string }
  | { type: "bold" | "italic"; children: RichTextNode[] };

export function stripInlineFormatTags(value: unknown): string;
export function parseInlineRichText(value: unknown): RichTextNode[];
