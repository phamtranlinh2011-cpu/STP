export function toTimestampMs(value) {
  if (!value) return 0;
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : 0;
  }
  if (typeof value === "object") {
    if ("toMillis" in value && typeof value.toMillis === "function") {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if ("seconds" in value && typeof value.seconds === "number") {
      const nanos = "nanoseconds" in value && typeof value.nanoseconds === "number" ? value.nanoseconds : 0;
      return value.seconds * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return 0;
}

export function sortContentItems(items, sortBy, options) {
  const { getCreatedAt, getInteractionAt, getSecondaryScore } = options;
  return [...items].sort((a, b) => {
    const createdA = toTimestampMs(getCreatedAt(a));
    const createdB = toTimestampMs(getCreatedAt(b));

    if (sortBy === "oldest") {
      return createdA - createdB;
    }

    if (sortBy === "recent") {
      const interactionA = getInteractionAt ? getInteractionAt(a, createdA) : createdA;
      const interactionB = getInteractionAt ? getInteractionAt(b, createdB) : createdB;
      if (interactionB !== interactionA) {
        return interactionB - interactionA;
      }
      if (getSecondaryScore) {
        const scoreDiff = getSecondaryScore(b) - getSecondaryScore(a);
        if (scoreDiff !== 0) return scoreDiff;
      }
      return createdB - createdA;
    }

    return createdB - createdA;
  });
}
