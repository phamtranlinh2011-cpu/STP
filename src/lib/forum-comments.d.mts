export interface ThreadableComment {
  id: string;
  parentCommentId?: string;
  createdAt?: unknown;
}

export interface CommentThread<T extends ThreadableComment> {
  comment: T;
  replies: T[];
}

export function parseDateValue(value: unknown): Date | null;

export function formatDateLabel(value: unknown, locale?: string): string;

export function formatDateTimeLabel(value: unknown, locale?: string): string;

export function buildCommentThreads<T extends ThreadableComment>(
  comments: readonly T[],
): CommentThread<T>[];
