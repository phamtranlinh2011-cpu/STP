"use client";

import type { ReactNode } from "react";
import { parseInlineRichText, type RichTextNode } from "@/lib/rich-text.mjs";

function renderNodes(nodes: RichTextNode[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    if (node.type === "text") {
      return node.text;
    }
    if (node.type === "bold") {
      return <strong key={key}>{renderNodes(node.children, key)}</strong>;
    }
    return <em key={key}>{renderNodes(node.children, key)}</em>;
  });
}

export function SafeRichText({ text, className }: { text: string; className?: string }) {
  const nodes = parseInlineRichText(text);
  return <div className={className}>{renderNodes(nodes, "rt")}</div>;
}
