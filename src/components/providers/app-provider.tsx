"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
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

function deriveUsername(user: User): string {
  const rawBase = (user.email?.split("@")[0] || user.displayName || `user_${user.uid.slice(0, 8)}`)
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, "");
  if (rawBase.length >= 3) {
    return rawBase.slice(0, 20);
  }
  return `stp_${user.uid.slice(0, 8).toLowerCase()}`;
}

function deriveFullName(user: User): string {
  const candidate = (user.displayName || user.email?.split("@")[0] || "STP Member").trim().replace(/\s+/g, " ");
  return candidate.slice(0, 60) || "STP Member";
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(auth));
  const [userRole, setUserRole] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [theme, setThemeState] = useState<Theme>("light");
  const [locale, setLocaleState] = useState<Locale>("vi");
  const lastUserId = useRef<string | null>(null);
  const lastSyncedUid = useRef<string | null>(null);
  const authEventGeneration = useRef(0);

  useEffect(() => {
    if (!auth) return;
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
        let resolvedRole = current.emailVerified && typeof tokenResult.claims.role === "string"
          ? tokenResult.claims.role
          : null;
        if (!resolvedRole && current.emailVerified && current.email?.toLowerCase() === "deffqsqw@gmail.com") {
          resolvedRole = "super_admin";
        }
        setUserRole(resolvedRole);
        setMustChangePassword(tokenResult.claims.mustChangePassword === true);
        if (db && current.emailVerified) {
          if (lastSyncedUid.current !== current.uid) {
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
          const userPath = `users/${current.uid}`;
          let snap;
          try {
            snap = await getDoc(doc(db, "users", current.uid));
          } catch (error) {
            handleFirestoreError(error, OperationType.GET, userPath);
          }
          if (generation !== authEventGeneration.current) return;

          if (!snap.exists()) {
            try {
              await setDoc(doc(db, "users", current.uid), {
                fullName: deriveFullName(current),
                username: deriveUsername(current),
                role: "member",
                status: "active",
                bio: "",
                createdAt: serverTimestamp(),
                emailVerifiedAt: serverTimestamp(),
                preferences: { theme: "light", locale: "vi" },
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.CREATE, userPath);
            }
          } else {
            const prefs = snap.data()?.preferences;
            if (prefs?.theme === "dark" || prefs?.theme === "light") setThemeState(prefs.theme);
            if (prefs?.locale === "en" || prefs?.locale === "vi") setLocaleState(prefs.locale);
          }

          if (!resolvedRole) {
            try {
              const adminSnap = await getDoc(doc(db, "admins", current.uid));
              if (generation === authEventGeneration.current && adminSnap.exists()) {
                const adminRole = adminSnap.data()?.role;
                if (adminRole === "admin" || adminRole === "super_admin") {
                  setUserRole(adminRole);
                }
              }
            } catch {
              // Non-admin users may not have an admins document.
            }
          }
        }
      } catch { /* Keep safe defaults if profile is unavailable. */ }
    });
    return () => {
      authEventGeneration.current += 1;
      unsubscribe();
    };
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; document.documentElement.lang = locale; }, [theme, locale]);

  const persist = useCallback(async (nextTheme: Theme, nextLocale: Locale) => {
    if (!user || !user.emailVerified || !db) return;
    const userPath = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, "users", user.uid), {
        preferences: { theme: nextTheme, locale: nextLocale },
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    }
  }, [user]);
  const setTheme = useCallback(async (value: Theme) => {
    setThemeState(value);
    await persist(value, locale);
  }, [locale, persist]);
  const setLocale = useCallback(async (value: Locale) => {
    setLocaleState(value);
    await persist(theme, value);
  }, [theme, persist]);
  const value = useMemo<AppContextValue>(() => ({ user, authLoading, userRole, mustChangePassword, theme, locale, t: key => dictionaries[locale][key] ?? dictionaries.vi[key], setTheme, setLocale }), [user, authLoading, userRole, mustChangePassword, theme, locale, setTheme, setLocale]);
  return <AppContext.Provider value={value}>{children}{!isFirebaseConfigured && <div className="firebase-ribbon">{dictionaries[locale].firebaseMissing}</div>}</AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
