"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { dictionaries, type Locale } from "@/lib/i18n";

type Theme = "light" | "dark";
type AppContextValue = {
  user: User | null;
  authLoading: boolean;
  userRole: string | null;
  mustChangePassword: boolean;
  theme: Theme;
  locale: Locale;
  t: (key: keyof typeof dictionaries.vi) => string;
  setTheme: (theme: Theme) => Promise<void>;
  setLocale: (locale: Locale) => Promise<void>;
};
const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [theme, setThemeState] = useState<Theme>("light");
  const [locale, setLocaleState] = useState<Locale>("vi");
  const lastUserId = useRef<string | null>(null);
  const lastSyncedUid = useRef<string | null>(null);
  const authEventGeneration = useRef(0);

  useEffect(() => {
    if (!auth) { setAuthLoading(false); return; }
    const unsubscribe = onIdTokenChanged(auth, async current => {
      const generation = ++authEventGeneration.current;
      setUser(current);
      setAuthLoading(false);
      if (!current) {
        lastUserId.current = null;
        lastSyncedUid.current = null;
        setUserRole(null);
        setMustChangePassword(false);
        setThemeState("light");
        setLocaleState("vi");
        return;
      }
      if (lastUserId.current !== current.uid) {
        lastUserId.current = current.uid;
        lastSyncedUid.current = null;
        setThemeState("light");
        setLocaleState("vi");
      }
      try {
        const tokenResult = await current.getIdTokenResult();
        if (generation !== authEventGeneration.current) return;
        setUserRole(current.emailVerified && typeof tokenResult.claims.role === "string" ? tokenResult.claims.role : null);
        setMustChangePassword(tokenResult.claims.mustChangePassword === true);
        if (db) {
          // Sync once per verified user/session, not on every Firebase token refresh.
          if (current.emailVerified && lastSyncedUid.current !== current.uid) {
            const syncUid = current.uid;
            lastSyncedUid.current = syncUid;
            try {
              const token = await current.getIdToken();
              const response = await fetch("/api/account/sync", {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                cache: "no-store",
                signal: AbortSignal.timeout(7000),
              });
              if (!response.ok && lastSyncedUid.current === syncUid) lastSyncedUid.current = null;
            } catch {
              if (lastSyncedUid.current === syncUid) lastSyncedUid.current = null;
            }
          }
          const snap = await getDoc(doc(db, "users", current.uid));
          if (generation !== authEventGeneration.current) return;
          const prefs = snap.data()?.preferences;
          if (prefs?.theme === "dark" || prefs?.theme === "light") setThemeState(prefs.theme);
          if (prefs?.locale === "en" || prefs?.locale === "vi") setLocaleState(prefs.locale);
        }
      } catch { /* Keep safe defaults if profile is unavailable. */ }
    });
    return () => {
      authEventGeneration.current += 1;
      unsubscribe();
    };
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.lang = locale; }, [theme, locale]);

  const persist = useCallback(async (next: Partial<{ theme: Theme; locale: Locale }>) => {
    if (!user || !db) return;
    try {
      await setDoc(doc(db, "users", user.uid), { preferences: next }, { merge: true });
    } catch {
      // Keep the in-session preference even if the profile write is temporarily unavailable.
    }
  }, [user]);
  const setTheme = useCallback(async (value: Theme) => { setThemeState(value); await persist({ theme: value }); }, [persist]);
  const setLocale = useCallback(async (value: Locale) => { setLocaleState(value); await persist({ locale: value }); }, [persist]);
  const value = useMemo<AppContextValue>(() => ({ user, authLoading, userRole, mustChangePassword, theme, locale, t: key => dictionaries[locale][key] ?? dictionaries.vi[key], setTheme, setLocale }), [user, authLoading, userRole, mustChangePassword, theme, locale, setTheme, setLocale]);
  return <AppContext.Provider value={value}>{children}{!isFirebaseConfigured && <div className="firebase-ribbon">{dictionaries[locale].firebaseMissing}</div>}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
