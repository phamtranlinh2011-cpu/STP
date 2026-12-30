export declare const AI_LIMITS: {
  maxBodyBytes: number;
  maxMessageChars: number;
  maxMessageWords: number;
  maxHistoryTurns: number;
  maxHistoryTurnChars: number;
  maxHistoryTotalChars: number;
};

export declare const CRISIS_SAFETY_MESSAGE: string;

export declare function isCrisisMessage(raw: unknown): boolean;

export declare function normalizeAiText(raw: unknown): string;

export declare function isPromptInjectionAttempt(raw: unknown): boolean;

export declare function isOffTopicRequest(raw: unknown): boolean;

export declare function sanitizeAiHistory(
  raw: unknown,
): Array<{ role: "user" | "model"; text: string }>;

export declare function sanitizeAiReply(raw: unknown): {
  reply: string;
  redacted: boolean;
};
