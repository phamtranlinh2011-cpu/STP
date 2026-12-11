import { sendEmailVerification, type Auth, type User } from "firebase/auth";
import type { Locale } from "@/lib/i18n";

export async function sendLocalizedVerificationEmail(
  auth: Auth,
  user: User,
  locale: Locale,
): Promise<void> {
  auth.languageCode = locale === "en" ? "en" : "vi";

  if (typeof window !== "undefined" && window.location?.origin) {
    try {
      await sendEmailVerification(user, {
        url: `${window.location.origin}/login?verified=1`,
        handleCodeInApp: false,
      });
      return;
    } catch (caught) {
      const code =
        typeof caught === "object" && caught && "code" in caught
          ? String((caught as { code?: unknown }).code || "")
          : "";
      if (
        code !== "auth/unauthorized-continue-uri"
        && code !== "auth/invalid-continue-uri"
        && code !== "auth/missing-continue-uri"
      ) {
        throw caught;
      }
    }
  }

  await sendEmailVerification(user);
}
