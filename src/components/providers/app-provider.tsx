"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { doc, getDoc, runTransaction, serverTimestamp, updateDoc } from "firebase/firestore";
import { MotionConfig } from "motion/react";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { handleFirestoreError, OperationType } from "@/lib/firebase/errors";
import { dictionaries, type Locale } from "@/lib/i18n";

type Theme = "light" | "dark";

export type UserPreferences = {
  theme: Theme;
  locale: Locale;
  emailNotifications: boolean;
  drlReminders: boolean;
  reducedMotion: boolean;
  compactMode: boolean;
};

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "light",
  locale: "vi",
  emailNotifications: true,
  drlReminders: true,
  reducedMotion: false,
  compactMode: false,
};

type AppContextValue = {
  user: User | null;
  authLoading: boolean;
  userRole: string | null;
  memberId: string | null;
  mustChangePassword: boolean;
  theme: Theme;
  locale: Locale;
  preferences: UserPreferences;
  t: (key: keyof typeof dictionaries.vi) => string;
  setTheme: (theme: Theme) => Promise<void>;
  setLocale: (locale: Locale) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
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

function normalizePreferences(raw: unknown): UserPreferences {
  const prefs = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    theme: prefs.theme === "dark" ? "dark" : "light",
    locale: prefs.locale === "en" ? "en" : "vi",
    emailNotifications: typeof prefs.emailNotifications === "boolean" ? prefs.emailNotifications : true,
    drlReminders: typeof prefs.drlReminders === "boolean" ? prefs.drlReminders : true,
    reducedMotion: typeof prefs.reducedMotion === "boolean" ? prefs.reducedMotion : false,
    compactMode: typeof prefs.compactMode === "boolean" ? prefs.compactMode : false,
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(auth));
  const [userRole, setUserRole] = useState<string | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const preferencesRef = useRef<UserPreferences>(DEFAULT_PREFERENCES);
  const lastUserId = useRef<string | null>(null);
  const lastSyncedUid = useRef<string | null>(null);
  const authEventGeneration = useRef(0);

  const applyPreferencesState = useCallback((next: UserPreferences) => {
    preferencesRef.current = next;
    setPreferences(next);
  }, []);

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
        setMemberId(null);
        setMustChangePassword(false);
        applyPreferencesState(DEFAULT_PREFERENCES);
        return;
      }
      if (lastUserId.current !== current.uid) {
        lastUserId.current = current.uid;
        lastSyncedUid.current = null;
        setMemberId(null);
        applyPreferencesState(DEFAULT_PREFERENCES);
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
          const firestore = db;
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
            snap = await getDoc(doc(firestore, "users", current.uid));
          } catch (error) {
            handleFirestoreError(error, OperationType.GET, userPath);
          }
          if (generation !== authEventGeneration.current) return;

          const existingData = snap.exists() ? snap.data() : null;
          const existingMemberId = typeof existingData?.memberId === "string" && /^[0-9]{6}$/.test(existingData.memberId)
            ? existingData.memberId
            : null;

          if (!snap.exists() || !existingMemberId) {
            let assignedId: string | null = null;
            try {
              assignedId = await runTransaction(firestore, async transaction => {
                const userRef = doc(firestore, "users", current.uid);
                const counterRef = doc(firestore, "counters", "memberId");
                const pendingRef = doc(firestore, "pendingRegistrations", current.uid);
                const [freshUserSnap, counterSnap, pendingSnap] = await Promise.all([
                  transaction.get(userRef),
                  transaction.get(counterRef),
                  transaction.get(pendingRef),
                ]);

                const freshMemberId = freshUserSnap.exists() ? freshUserSnap.data()?.memberId : null;
                if (typeof freshMemberId === "string" && /^[0-9]{6}$/.test(freshMemberId)) {
                  if (pendingSnap.exists()) {
                    transaction.delete(pendingRef);
                  }
                  return freshMemberId;
                }

                const pendingData = pendingSnap.exists() ? pendingSnap.data() : null;
                const nextNum = counterSnap.exists() ? Number(counterSnap.data()?.current || 0) + 1 : 1;
                if (!Number.isInteger(nextNum) || nextNum < 1 || nextNum > 999999) {
                  throw new Error("Đã đạt giới hạn mã thành viên.");
                }
                const paddedId = String(nextNum).padStart(6, "0");
                const fullName =
                  freshUserSnap.exists() && typeof freshUserSnap.data()?.fullName === "string"
                    ? freshUserSnap.data()!.fullName.slice(0, 60)
                    : typeof pendingData?.fullName === "string"
                      ? pendingData.fullName.slice(0, 60)
                      : deriveFullName(current);
                const username =
                  freshUserSnap.exists() && typeof freshUserSnap.data()?.username === "string"
                    ? freshUserSnap.data()!.username
                    : typeof pendingData?.username === "string"
                      ? pendingData.username
                      : deriveUsername(current);
                const studentIdMasked =
                  typeof pendingData?.studentIdMasked === "string"
                    ? pendingData.studentIdMasked.slice(0, 20)
                    : null;
                const bio =
                  freshUserSnap.exists() && typeof freshUserSnap.data()?.bio === "string"
                    ? freshUserSnap.data()!.bio.slice(0, 500)
                    : "";
                const userPrefs = freshUserSnap.exists()
                  ? normalizePreferences(freshUserSnap.data()?.preferences)
                  : DEFAULT_PREFERENCES;

                transaction.set(counterRef, {
                  current: nextNum,
                  lastMemberId: paddedId,
                  updatedAt: serverTimestamp(),
                });

                transaction.set(doc(firestore, "publicProfiles", paddedId), {
                  memberId: paddedId,
                  uid: current.uid,
                  fullName,
                  username,
                  bio,
                  role: resolvedRole === "admin" || resolvedRole === "super_admin" ? resolvedRole : "member",
                  emailVerified: true,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });

                if (!freshUserSnap.exists()) {
                  transaction.set(userRef, {
                    memberId: paddedId,
                    fullName,
                    username,
                    ...(studentIdMasked ? { studentIdMasked } : {}),
                    role: "member",
                    status: "active",
                    bio,
                    createdAt: serverTimestamp(),
                    emailVerifiedAt: serverTimestamp(),
                    preferences: userPrefs,
                  });
                } else {
                  transaction.update(userRef, {
                    memberId: paddedId,
                    updatedAt: serverTimestamp(),
                  });
                }

                if (pendingSnap.exists()) {
                  transaction.delete(pendingRef);
                }

                return paddedId;
              });
            } catch (error) {
              handleFirestoreError(error, OperationType.WRITE, userPath);
            }
            if (generation !== authEventGeneration.current) return;
            setMemberId(assignedId);
            if (existingData) {
              applyPreferencesState(normalizePreferences(existingData.preferences));
            }
          } else {
            setMemberId(existingMemberId);
            applyPreferencesState(normalizePreferences(existingData?.preferences));
          }

          if (!resolvedRole) {
            try {
              const adminSnap = await getDoc(doc(firestore, "admins", current.uid));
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
  }, [applyPreferencesState]);

  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme;
    document.documentElement.lang = preferences.locale;
    document.documentElement.dataset.reducedMotion = preferences.reducedMotion ? "true" : "false";
    document.documentElement.dataset.compact = preferences.compactMode ? "true" : "false";
  }, [preferences.theme, preferences.locale, preferences.reducedMotion, preferences.compactMode]);

  const persist = useCallback(async (nextPrefs: UserPreferences) => {
    if (!user || !user.emailVerified || !db) return;
    const userPath = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, "users", user.uid), {
        preferences: nextPrefs,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (error instanceof Error && /permission|insufficient/i.test(error.message)) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    }
  }, [user]);

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    const nextPrefs: UserPreferences = { ...preferencesRef.current, ...patch };
    applyPreferencesState(nextPrefs);
    await persist(nextPrefs);
  }, [applyPreferencesState, persist]);

  const setTheme = useCallback(async (value: Theme) => {
    await updatePreferences({ theme: value });
  }, [updatePreferences]);

  const setLocale = useCallback(async (value: Locale) => {
    await updatePreferences({ locale: value });
  }, [updatePreferences]);

  const value = useMemo<AppContextValue>(() => ({
    user,
    authLoading,
    userRole,
    memberId,
    mustChangePassword,
    theme: preferences.theme,
    locale: preferences.locale,
    preferences,
    t: key => dictionaries[preferences.locale][key] ?? dictionaries.vi[key],
    setTheme,
    setLocale,
    updatePreferences,
  }), [user, authLoading, userRole, memberId, mustChangePassword, preferences, setTheme, setLocale, updatePreferences]);

  return (
    <AppContext.Provider value={value}>
      <MotionConfig reducedMotion={preferences.reducedMotion ? "always" : "user"}>
        {children}
      </MotionConfig>
      {!isFirebaseConfigured && <div className="firebase-ribbon">{dictionaries[preferences.locale].firebaseMissing}</div>}
    </AppContext.Provider>
  );
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
