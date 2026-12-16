const TAG_PATTERN = /<\/?(b|i)>/gi;

/**
 * Strips only inline `<b>`, `</b>`, `<i>`, `</i>` formatting markers so search
 * indexing and substring matching inspect plain text cleanly.
 */
export function stripInlineFormatTags(value) {
  return String(value ?? "").replace(TAG_PATTERN, " ");
}

/**
 * Parses a plain text string containing optional `<b>...</b>` and `<i>...</i>`
 * markers into an immutable tree of `{ type: "text" | "bold" | "italic" }` nodes.
 * Any other HTML-like syntax or unmatched markers are preserved strictly as literal text.
 */
export function parseInlineRichText(value) {
  const input = String(value ?? "");
  if (!input) return [];

  const root = { type: "root", children: [] };
  const stack = [root];

  const appendText = (target, text) => {
    if (!text) return;
    const prev = target.children[target.children.length - 1];
    if (prev && prev.type === "text") {
      prev.text += text;
    } else {
      target.children.push({ type: "text", text });
    }
  };

  let cursor = 0;
  TAG_PATTERN.lastIndex = 0;

  while (true) {
    const match = TAG_PATTERN.exec(input);
    if (!match) break;

    const index = match.index;
    if (index > cursor) {
      appendText(stack[stack.length - 1], input.slice(cursor, index));
    }

    const rawTag = match[0];
    const tagName = match[1].toLowerCase();
    const isClosing = rawTag.startsWith("</");
    const expectedType = tagName === "b" ? "bold" : "italic";

    if (!isClosing) {
      stack.push({ type: expectedType, rawOpen: rawTag, children: [] });
    } else {
      let matchIdx = -1;
      for (let i = stack.length - 1; i >= 1; i -= 1) {
        if (stack[i].type === expectedType) {
          matchIdx = i;
          break;
        }
      }

      if (matchIdx === -1) {
        // Unmatched closing tag stays literal text.
        appendText(stack[stack.length - 1], rawTag);
      } else {
        // Unwind any unclosed inner frames as literal text so nesting stays well-formed.
        while (stack.length - 1 > matchIdx) {
          const orphan = stack.pop();
          const parent = stack[stack.length - 1];
          appendText(parent, orphan.rawOpen);
          for (const child of orphan.children) {
            if (child.type === "text") appendText(parent, child.text);
            else parent.children.push(child);
          }
        }
        const closed = stack.pop();
        const parent = stack[stack.length - 1];
        parent.children.push({ type: closed.type, children: closed.children });
      }
    }

    cursor = index + rawTag.length;
  }

  if (cursor < input.length) {
    appendText(stack[stack.length - 1], input.slice(cursor));
  }

  while (stack.length > 1) {
    const orphan = stack.pop();
    const parent = stack[stack.length - 1];
    appendText(parent, orphan.rawOpen);
    for (const child of orphan.children) {
      if (child.type === "text") appendText(parent, child.text);
      else parent.children.push(child);
    }
  }

  return root.children;
}
