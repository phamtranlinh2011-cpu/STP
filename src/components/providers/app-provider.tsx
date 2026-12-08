"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { dictionaries, type Locale } from "@/lib/i18n";

type Theme = "light" | "dark";
type AppContextValue = {
  user: User | null;
  authLoading: boolean;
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
  const [theme, setThemeState] = useState<Theme>("light");
  const [locale, setLocaleState] = useState<Locale>("vi");

  useEffect(() => {
    if (!auth) { setAuthLoading(false); return; }
    return onAuthStateChanged(auth, async current => {
      setUser(current);
      setAuthLoading(false);
      if (current && db) {
        try {
          await current.reload();
          if (current.emailVerified) {
            const token = await current.getIdToken(true);
            await fetch("/api/account/sync", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
          }
          const snap = await getDoc(doc(db, "users", current.uid));
          const prefs = snap.data()?.preferences;
          if (prefs?.theme === "dark" || prefs?.theme === "light") setThemeState(prefs.theme);
          if (prefs?.locale === "en" || prefs?.locale === "vi") setLocaleState(prefs.locale);
        } catch { /* Keep safe defaults if profile is unavailable. */ }
      }
    });
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.lang = locale; }, [theme, locale]);

  const persist = useCallback(async (next: Partial<{ theme: Theme; locale: Locale }>) => {
    if (!user || !db) return;
    await setDoc(doc(db, "users", user.uid), { preferences: next }, { merge: true });
  }, [user]);
  const setTheme = useCallback(async (value: Theme) => { setThemeState(value); await persist({ theme: value }); }, [persist]);
  const setLocale = useCallback(async (value: Locale) => { setLocaleState(value); await persist({ locale: value }); }, [persist]);
  const value = useMemo<AppContextValue>(() => ({ user, authLoading, theme, locale, t: key => dictionaries[locale][key] ?? dictionaries.vi[key], setTheme, setLocale }), [user, authLoading, theme, locale, setTheme, setLocale]);
  return <AppContext.Provider value={value}>{children}{!isFirebaseConfigured && <div className="firebase-ribbon">{dictionaries[locale].firebaseMissing}</div>}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
