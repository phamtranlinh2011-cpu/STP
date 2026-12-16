export type ContentSortOption = "newest" | "oldest" | "recent";

export function toTimestampMs(value: unknown): number;

export function sortContentItems<T>(
  items: readonly T[],
  sortBy: ContentSortOption,
  options: {
    getCreatedAt: (item: T) => unknown;
    getInteractionAt?: (item: T, createdMs: number) => number;
    getSecondaryScore?: (item: T) => number;
  },
): T[];
