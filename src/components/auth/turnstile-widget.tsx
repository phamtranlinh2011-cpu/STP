"use client";

import { useEffect, useRef, useState } from "react";

type TurnstileRenderOptions = {
  sitekey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  language?: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: (errorCode?: string) => void;
  "timeout-callback"?: () => void;
};

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript(): Promise<TurnstileApi> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Turnstile requires a browser environment."));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-stp-turnstile="true"]',
    );

    const checkReady = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
        return true;
      }
      return false;
    };

    if (existing) {
      if (checkReady()) return;
      if (existing.dataset.stpTurnstileFailed === "true") {
        existing.remove();
      } else {
        existing.addEventListener("load", () => {
          if (!checkReady()) {
            existing.dataset.stpTurnstileFailed = "true";
            turnstileScriptPromise = null;
            reject(new Error("Turnstile API unavailable after script load."));
          }
        }, { once: true });
        existing.addEventListener("error", () => {
          existing.dataset.stpTurnstileFailed = "true";
          turnstileScriptPromise = null;
          reject(new Error("Failed to load Cloudflare Turnstile."));
        }, { once: true });
        return;
      }
    }

    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.dataset.stpTurnstile = "true";
    script.onload = () => {
      if (!checkReady()) {
        script.dataset.stpTurnstileFailed = "true";
        turnstileScriptPromise = null;
        reject(new Error("Turnstile API unavailable after script load."));
      }
    };
    script.onerror = () => {
      script.dataset.stpTurnstileFailed = "true";
      script.remove();
      turnstileScriptPromise = null;
      reject(new Error("Failed to load Cloudflare Turnstile."));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export function TurnstileWidget({
  siteKey,
  action = "register",
  theme = "auto",
  language = "vi",
  resetSignal = 0,
  onTokenChange,
  onError,
}: {
  siteKey: string;
  action?: string;
  theme?: "light" | "dark" | "auto";
  language?: "vi" | "en";
  resetSignal?: number;
  onTokenChange: (token: string) => void;
  onError?: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const onErrorRef = useRef(onError);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
    onErrorRef.current = onError;
  }, [onTokenChange, onError]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    void loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) return;
        setLoadFailed(false);
        if (widgetIdRef.current) {
          try {
            api.remove(widgetIdRef.current);
          } catch {
            // Ignore cleanup errors for stale widget IDs.
          }
          widgetIdRef.current = null;
        }
        widgetIdRef.current = api.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme,
          language,
          callback: (token) => {
            onTokenChangeRef.current(token);
          },
          "expired-callback": () => {
            onTokenChangeRef.current("");
          },
          "timeout-callback": () => {
            onTokenChangeRef.current("");
          },
          "error-callback": () => {
            onTokenChangeRef.current("");
            onErrorRef.current?.(
              language === "en"
                ? "Cloudflare Turnstile verification failed. Please retry."
                : "Xác minh bảo mật Cloudflare Turnstile không thành công. Vui lòng thử lại.",
            );
          },
        });
      })
      .catch(() => {
        if (cancelled) return;
        setLoadFailed(true);
        onTokenChangeRef.current("");
        onErrorRef.current?.(
          language === "en"
            ? "Unable to load Cloudflare Turnstile. Please check your connection or disable script blockers."
            : "Không thể tải xác minh bảo mật Cloudflare Turnstile. Vui lòng kiểm tra kết nối hoặc tắt trình chặn script.",
        );
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore unmount cleanup failure.
        }
      }
      widgetIdRef.current = null;
    };
  }, [siteKey, action, theme, language]);

  useEffect(() => {
    if (resetSignal > 0 && widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset failure if widget was already removed.
      }
    }
  }, [resetSignal]);

  return (
    <div className="turnstile-field">
      <div ref={containerRef} className="turnstile-box" />
      {loadFailed && (
        <small className="turnstile-error">
          {language === "en"
            ? "Unable to load Cloudflare Turnstile widget."
            : "Không thể tải tiện ích xác minh Cloudflare Turnstile."}
        </small>
      )}
    </div>
  );
}
