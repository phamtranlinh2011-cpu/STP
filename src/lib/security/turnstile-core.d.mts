export interface TurnstileValidationOptions {
  allowedHostnames?: string[];
  expectedAction?: string;
  env?: Record<string, string | undefined>;
}

export interface TurnstileValidationOutcome {
  ok: boolean;
  reason: "ok" | "verification_failed" | "hostname_mismatch" | "action_mismatch";
  hostname: string;
  action: string;
  errorCodes: string[];
}

export declare function normalizeTurnstileHostname(value: unknown): string;
export declare function getAllowedTurnstileHostnames(env?: Record<string, string | undefined>): string[];
export declare function validateTurnstileVerifyResult(
  result: Record<string, unknown> | null | undefined,
  options?: TurnstileValidationOptions,
): TurnstileValidationOutcome;
export declare function isTurnstileRequiredOnRegisterCore(env?: Record<string, string | undefined>): boolean;
