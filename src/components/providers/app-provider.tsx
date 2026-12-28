"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { onIdTokenChanged, type User } from "firebase/auth";
import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { MotionConfig } from "motion/react";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { logFirestoreError, OperationType } from "@/lib/firebase/errors";
import { ensureClientMemberOnboarding, isCompletePrivateUserRecord, resolveAdminRole } from "@/lib/firebase/onboarding";
import { type UserRank } from "@/lib/firebase/onboarding-helpers.mjs";
import { resolveEffectiveUserRank, toMillisOrNull } from "@/lib/redeem-code.mjs";
import { isFirebaseAdminAvailable } from "@/lib/server-capabilities";
import { isSafeInlineImageDataUrl } from "@/lib/image-optimizer";
import { dictionaries, type Locale } from "@/lib/i18n";

type Theme = "light" | "dark" | "system";
type FontScale = "small" | "normal" | "large";

export type UserPreferences = {
  theme: Theme;
  locale: Locale;
  emailNotifications: boolean;
  drlReminders: boolean;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFollows: boolean;
  notifyAnnouncements: boolean;
  reducedMotion: boolean;
  compactMode: boolean;
  fontScale: FontScale;
};

const GUEST_PREFERENCES_KEY = "stp-guest-preferences";
const ACCOUNT_ONLY_PREFERENCE_KEYS = new Set<keyof UserPreferences>([
  "emailNotifications",
  "drlReminders",
  "notifyLikes",
  "notifyComments",
  "notifyFollows",
  "notifyAnnouncements",
]);

function userPreferencesStorageKey(uid: string): string {
  return `stp-user-preferences:${uid}`;
}

function readGuestPreferences(): Partial<UserPreferences> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(GUEST_PREFERENCES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const value = parsed as Record<string, unknown>;
    return {
      theme: value.theme === "dark" || value.theme === "system" ? value.theme : "light",
      locale: value.locale === "en" ? "en" : "vi",
    };
  } catch { return {}; }
}

function readUserLocalPreferences(uid: string): { prefs: Partial<UserPreferences>; dirtyDisplay: boolean } {
  if (typeof window === "undefined") return { prefs: {}, dirtyDisplay: false };
  try {
    const raw = window.localStorage.getItem(userPreferencesStorageKey(uid));
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return { prefs: {}, dirtyDisplay: false };
    const value = parsed as Record<string, unknown>;
    const source = value.prefs && typeof value.prefs === "object"
      ? (value.prefs as Record<string, unknown>)
      : value;
    return {
      prefs: {
        ...(source.theme === "light" || source.theme === "dark" || source.theme === "system" ? { theme: source.theme } : {}),
        ...(source.locale === "vi" || source.locale === "en" ? { locale: source.locale } : {}),
        ...(typeof source.reducedMotion === "boolean" ? { reducedMotion: source.reducedMotion } : {}),
        ...(typeof source.compactMode === "boolean" ? { compactMode: source.compactMode } : {}),
        ...(source.fontScale === "small" || source.fontScale === "normal" || source.fontScale === "large" ? { fontScale: source.fontScale } : {}),
      },
      dirtyDisplay: value.dirtyDisplay === true,
    };
  } catch { return { prefs: {}, dirtyDisplay: false }; }
}

function writeUserLocalPreferences(uid: string, prefs: UserPreferences, dirtyDisplay: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      userPreferencesStorageKey(uid),
      JSON.stringify({
        prefs: {
          theme: prefs.theme,
          locale: prefs.locale,
          reducedMotion: prefs.reducedMotion,
          compactMode: prefs.compactMode,
          fontScale: prefs.fontScale,
        },
        dirtyDisplay,
      }),
    );
    window.localStorage.setItem(
      GUEST_PREFERENCES_KEY,
      JSON.stringify({ theme: prefs.theme, locale: prefs.locale }),
    );
  } catch {
    // Ignore storage quota/privacy mode errors.
  }
}

function mergeDisplayPreferences(base: UserPreferences, source: Partial<UserPreferences>): UserPreferences {
  return normalizePreferences({
    ...base,
    ...(source.theme ? { theme: source.theme } : {}),
    ...(source.locale ? { locale: source.locale } : {}),
    ...(typeof source.reducedMotion === "boolean" ? { reducedMotion: source.reducedMotion } : {}),
    ...(typeof source.compactMode === "boolean" ? { compactMode: source.compactMode } : {}),
    ...(source.fontScale ? { fontScale: source.fontScale } : {}),
  });
}

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: "light", locale: "vi", emailNotifications: false, drlReminders: false,
  notifyLikes: true, notifyComments: true, notifyFollows: true, notifyAnnouncements: true,
  reducedMotion: false, compactMode: false, fontScale: "normal",
};

export type AccountStatus = "active" | "suspended" | "pending_email" | null;

function normalizeAccountStatus(raw: unknown): AccountStatus {
  if (raw === "active" || raw === "suspended" || raw === "pending_email") return raw;
  return null;
}

type AppContextValue = {
  user: User | null;
  authLoading: boolean;
  accountReady: boolean;
  accountStatus: AccountStatus;
  userRole: string | null;
  userRank: UserRank;
  premiumExpiresAtMs: number | null;
  memberId: string | null;
  avatarUrl: string | null;
  mustChangePassword: boolean;
  theme: Theme;
  locale: Locale;
  preferences: UserPreferences;
  t: (key: keyof typeof dictionaries.vi) => string;
  setTheme: (theme: Theme) => Promise<void>;
  setLocale: (locale: Locale) => Promise<void>;
  setAvatarUrl: (url: string | null, storagePath?: string | null) => void;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
};

const AppContext = createContext<AppContextValue | null>(null);

function normalizePreferences(raw: unknown): UserPreferences {
  const prefs = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    theme: prefs.theme === "dark" || prefs.theme === "system" ? prefs.theme : "light",
    locale: prefs.locale === "en" ? "en" : "vi",
    emailNotifications: typeof prefs.emailNotifications === "boolean" ? prefs.emailNotifications : false,
    drlReminders: typeof prefs.drlReminders === "boolean" ? prefs.drlReminders : false,
    notifyLikes: typeof prefs.notifyLikes === "boolean" ? prefs.notifyLikes : true,
    notifyComments: typeof prefs.notifyComments === "boolean" ? prefs.notifyComments : true,
    notifyFollows: typeof prefs.notifyFollows === "boolean" ? prefs.notifyFollows : true,
    notifyAnnouncements: typeof prefs.notifyAnnouncements === "boolean" ? prefs.notifyAnnouncements : true,
    reducedMotion: typeof prefs.reducedMotion === "boolean" ? prefs.reducedMotion : false,
    compactMode: typeof prefs.compactMode === "boolean" ? prefs.compactMode : false,
    fontScale: prefs.fontScale === "small" || prefs.fontScale === "large" ? prefs.fontScale : "normal",
  };
}

function applyDocumentPreferences(prefs: UserPreferences) {
  const root = document.documentElement;
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  const resolvedTheme = prefs.theme === "system" ? (media?.matches ? "dark" : "light") : prefs.theme;
  root.dataset.theme = resolvedTheme;
  root.dataset.themeMode = prefs.theme;
  root.lang = prefs.locale;
  root.dataset.reducedMotion = prefs.reducedMotion ? "true" : "false";
  root.dataset.compact = prefs.compactMode ? "true" : "false";
  root.dataset.fontScale = prefs.fontScale;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(auth));
  const [accountReady, setAccountReady] = useState(() => !auth);
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [userRank, setUserRank] = useState<UserRank>("free");
  const [premiumExpiresAtMs, setPremiumExpiresAtMs] = useState<number | null>(null);
  const [memberId, setMemberId] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrlState] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const preferencesRef = useRef<UserPreferences>(preferences);
  const persistedPreferencesRef = useRef<UserPreferences>(preferences);
  const preferenceWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const preferenceWriteVersion = useRef(0);
  const lastUserId = useRef<string | null>(null);
  const lastSyncedUid = useRef<string | null>(null);
  const lastEnsuredUid = useRef<string | null>(null);
  const lastDowngradedProfileKey = useRef<string | null>(null);
  const lastAvatarSourceRef = useRef<string>("");
  const avatarResolveGenRef = useRef(0);
  const authEventGeneration = useRef(0);

  const setAvatarUrl = useCallback((nextUrl: string | null, storagePath?: string | null) => {
    avatarResolveGenRef.current += 1;
    if (typeof storagePath === "string" && storagePath.trim()) {
      lastAvatarSourceRef.current = storagePath.trim();
    } else if (nextUrl && (isSafeInlineImageDataUrl(nextUrl) || (nextUrl.startsWith("https://") && !nextUrl.includes("storage.googleapis.com")))) {
      lastAvatarSourceRef.current = nextUrl;
    } else if (!nextUrl) {
      lastAvatarSourceRef.current = "";
    }
    setAvatarUrlState(nextUrl);
  }, []);

  const syncAvatarFromUserDoc = useCallback((targetUser: User, rawAvatar: unknown) => {
    const raw = typeof rawAvatar === "string" ? rawAvatar.trim() : "";
    if (!raw) {
      avatarResolveGenRef.current += 1;
      lastAvatarSourceRef.current = "";
      setAvatarUrlState(null);
      return;
    }
    if (isSafeInlineImageDataUrl(raw) || (raw.startsWith("https://") && !raw.includes("storage.googleapis.com"))) {
      avatarResolveGenRef.current += 1;
      lastAvatarSourceRef.current = raw;
      setAvatarUrlState(raw);
      return;
    }
    if (!raw.startsWith(`avatars/${targetUser.uid}/`)) {
      avatarResolveGenRef.current += 1;
      lastAvatarSourceRef.current = "";
      setAvatarUrlState(null);
      return;
    }
    if (lastAvatarSourceRef.current === raw) return;
    lastAvatarSourceRef.current = raw;
    const gen = ++avatarResolveGenRef.current;
    void (async () => {
      try {
        const canSign = await isFirebaseAdminAvailable();
        if (!canSign || gen !== avatarResolveGenRef.current) {
          if (gen === avatarResolveGenRef.current && lastAvatarSourceRef.current === raw) {
            lastAvatarSourceRef.current = "";
          }
          return;
        }
        const token = await targetUser.getIdToken();
        if (gen !== avatarResolveGenRef.current) return;
        const response = await fetch("/api/media/sign", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ includeSelfAvatar: true }),
          cache: "no-store",
        });
        if (gen !== avatarResolveGenRef.current) return;
        if (!response.ok) {
          if (lastAvatarSourceRef.current === raw) lastAvatarSourceRef.current = "";
          return;
        }
        const data = (await response.json().catch(() => null)) as { selfAvatarUrl?: unknown } | null;
        const signed = typeof data?.selfAvatarUrl === "string" && data.selfAvatarUrl.trim() ? data.selfAvatarUrl.trim() : null;
        setAvatarUrlState(signed);
        if (!signed && lastAvatarSourceRef.current === raw) {
          lastAvatarSourceRef.current = "";
        }
      } catch {
        if (gen === avatarResolveGenRef.current && lastAvatarSourceRef.current === raw) {
          lastAvatarSourceRef.current = "";
        }
      }
    })();
  }, []);

  const syncExpiredPublicRank = useCallback(async (uid: string, targetMemberId: string | null, rawRank: unknown, expiresAtMs: number | null) => {
    if (!db || !targetMemberId || !/^[0-9]{6}$/.test(targetMemberId) || targetMemberId === "000000") return;
    if (String(rawRank || "").trim().toLowerCase() !== "premium") return;
    if (expiresAtMs === null || expiresAtMs > Date.now()) return;
    const syncKey = `${uid}:${targetMemberId}:${expiresAtMs}`;
    if (lastDowngradedProfileKey.current === syncKey) return;
    lastDowngradedProfileKey.current = syncKey;
    try {
      const publicRef = doc(db, "publicProfiles", targetMemberId);
      const publicSnap = await getDoc(publicRef);
      if (publicSnap.exists() && publicSnap.data()?.uid === uid && publicSnap.data()?.rank === "premium") {
        await updateDoc(publicRef, {
          rank: "free",
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      lastDowngradedProfileKey.current = null;
    }
  }, []);

  const applyPreferencesState = useCallback((next: UserPreferences) => {
    preferencesRef.current = next;
    setPreferences(next);
  }, []);

  useEffect(() => {
    const guest = readGuestPreferences();
    if (!guest.theme && !guest.locale) return;
    if (lastUserId.current) return;
    const merged = normalizePreferences({ ...DEFAULT_PREFERENCES, ...guest });
    persistedPreferencesRef.current = merged;
    applyPreferencesState(merged);
  }, [applyPreferencesState]);

  useEffect(() => {
    if (!auth) return;
    const unsubscribe = onIdTokenChanged(auth, async current => {
      const generation = ++authEventGeneration.current;
      setUser(current);
      setAuthLoading(false);
      if (!current) {
        lastUserId.current = null;
        lastSyncedUid.current = null;
        lastEnsuredUid.current = null;
        setAccountStatus(null);
        setUserRole(null);
        setUserRank("free");
        setPremiumExpiresAtMs(null);
        setMemberId(null);
        avatarResolveGenRef.current += 1;
        lastAvatarSourceRef.current = "";
        setAvatarUrlState(null);
        setMustChangePassword(false);
        setAccountReady(true);
        const guestPreferences = normalizePreferences({ ...DEFAULT_PREFERENCES, ...readGuestPreferences() });
        persistedPreferencesRef.current = guestPreferences;
        preferenceWriteVersion.current += 1;
        preferenceWriteQueue.current = Promise.resolve();
        applyPreferencesState(guestPreferences);
        return;
      }
      if (lastUserId.current !== current.uid) {
        lastUserId.current = current.uid;
        lastSyncedUid.current = null;
        lastEnsuredUid.current = null;
        setAccountStatus(null);
        setUserRole(null);
        setUserRank("free");
        setPremiumExpiresAtMs(null);
        setMemberId(null);
        avatarResolveGenRef.current += 1;
        lastAvatarSourceRef.current = "";
        setAvatarUrlState(null);
        setMustChangePassword(false);
        setAccountReady(!current.emailVerified || !db);
        const cachedUserPrefs = readUserLocalPreferences(current.uid).prefs;
        const initialUserPrefs = normalizePreferences({
          ...DEFAULT_PREFERENCES,
          ...readGuestPreferences(),
          ...cachedUserPrefs,
        });
        persistedPreferencesRef.current = initialUserPrefs;
        preferenceWriteVersion.current += 1;
        preferenceWriteQueue.current = Promise.resolve();
        applyPreferencesState(initialUserPrefs);
      } else if (db && current.emailVerified && lastSyncedUid.current !== current.uid && lastEnsuredUid.current !== current.uid) {
        setAccountReady(false);
      }
      try {
        let tokenResult = await current.getIdTokenResult();
        if (generation !== authEventGeneration.current) return;
        if (current.emailVerified && tokenResult.claims.email_verified !== true) {
          tokenResult = await current.getIdTokenResult(true);
          if (generation !== authEventGeneration.current) return;
        }
        const canUsePrivilegedRole = tokenResult.claims.mustChangePassword !== true;
        const tokenRole = canUsePrivilegedRole && current.emailVerified && typeof tokenResult.claims.role === "string" ? tokenResult.claims.role : null;
        let resolvedRole = resolveAdminRole({
          tokenRole,
          email: current.email,
          emailVerified: current.emailVerified,
          mustChangePassword: tokenResult.claims.mustChangePassword === true,
        });
        setUserRole(resolvedRole);
        setMustChangePassword(tokenResult.claims.mustChangePassword === true);

        if (db && current.emailVerified) {
          let serverUnavailable = !(await isFirebaseAdminAvailable());
          if (generation !== authEventGeneration.current) return;
          if (!serverUnavailable && lastSyncedUid.current !== current.uid) {
            const syncUid = current.uid;
            lastSyncedUid.current = syncUid;
            try {
              const token = await current.getIdToken();
              const response = await fetch("/api/account/sync", { method: "POST", headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(7000) });
              if (response.status === 503) serverUnavailable = true;
              else if (!response.ok && lastSyncedUid.current === syncUid) lastSyncedUid.current = null;
            } catch {
              serverUnavailable = true;
              if (lastSyncedUid.current === syncUid) lastSyncedUid.current = null;
            }
          }
          if (generation !== authEventGeneration.current || auth?.currentUser?.uid !== current.uid) return;
          const userPath = `users/${current.uid}`;
          let snap;
          try { snap = await getDoc(doc(db, userPath)); }
          catch (error) {
            if (generation !== authEventGeneration.current || auth?.currentUser?.uid !== current.uid) return;
            logFirestoreError(error, OperationType.GET, userPath);
            return;
          }
          if (generation !== authEventGeneration.current || auth?.currentUser?.uid !== current.uid) return;
          let existingData = snap.exists() ? snap.data() : null;
          let existingMemberId = typeof existingData?.memberId === "string" && /^[0-9]{6}$/.test(existingData.memberId) && existingData.memberId !== "000000" ? existingData.memberId : null;

          const existingFullName = typeof existingData?.fullName === "string" ? existingData.fullName : "";
          const validExistingFullName =
            existingFullName.length >= 1
            && existingFullName.length <= 60
            && existingFullName.trim() === existingFullName;
          let needsClientRepair =
            existingData?.status !== "suspended"
            && (!snap.exists() || !existingMemberId || existingData?.status === "pending_email" || !validExistingFullName);
          if (!needsClientRepair && existingData?.status !== "suspended" && serverUnavailable && lastEnsuredUid.current !== current.uid) {
            const [privateSnap, publicSnap] = await Promise.all([
              getDoc(doc(db, "privateUsers", current.uid)).catch(() => null),
              existingMemberId ? getDoc(doc(db, "publicProfiles", existingMemberId)).catch(() => null) : Promise.resolve(null),
            ]);
            if (generation !== authEventGeneration.current) return;
            if (
              !privateSnap?.exists()
              || !isCompletePrivateUserRecord(privateSnap.data())
              || !publicSnap?.exists()
              || publicSnap.data()?.emailVerified !== true
            ) {
              needsClientRepair = true;
            } else {
              lastEnsuredUid.current = current.uid;
            }
          }

          if (needsClientRepair && serverUnavailable) {
            try {
              const onboarded = await ensureClientMemberOnboarding(db, current);
              if (generation !== authEventGeneration.current) return;
              lastEnsuredUid.current = current.uid;
              existingMemberId = onboarded.memberId;
              existingData = {
                ...(existingData || {}),
                memberId: onboarded.memberId,
                role: onboarded.role,
                rank: onboarded.rank,
                status: onboarded.status,
                preferences: existingData?.preferences ?? onboarded.preferences,
              };
            } catch {
              // Keep safe defaults if client onboarding is deferred or blocked.
            }
          }
          const localEntry = readUserLocalPreferences(current.uid);
          const fallbackLocalPrefs = normalizePreferences({
            ...DEFAULT_PREFERENCES,
            ...readGuestPreferences(),
            ...localEntry.prefs,
          });
          setMemberId(existingMemberId);
          syncAvatarFromUserDoc(current, existingData?.avatarUrl);
          const resolvedStatus = normalizeAccountStatus(existingData?.status);
          setAccountStatus(resolvedStatus);
          const resolvedExpiryMs = toMillisOrNull(existingData?.premiumExpiresAt);
          setPremiumExpiresAtMs(resolvedExpiryMs);
          setUserRank(resolveEffectiveUserRank(existingData?.rank, existingData?.premiumExpiresAt));
          if (resolvedStatus !== "suspended") {
            void syncExpiredPublicRank(current.uid, existingMemberId, existingData?.rank, resolvedExpiryMs);
          }
          if (resolvedStatus === "suspended") {
            resolvedRole = null;
            setUserRole(null);
          }
          if (existingData) {
            const remotePrefs = existingData.preferences ? normalizePreferences(existingData.preferences) : fallbackLocalPrefs;
            const resolvedPrefs = localEntry.dirtyDisplay
              ? mergeDisplayPreferences(remotePrefs, localEntry.prefs)
              : existingData.preferences
                ? remotePrefs
                : fallbackLocalPrefs;
            persistedPreferencesRef.current = resolvedPrefs;
            applyPreferencesState(resolvedPrefs);
            writeUserLocalPreferences(current.uid, resolvedPrefs, localEntry.dirtyDisplay);
            if (localEntry.dirtyDisplay && resolvedStatus !== "suspended") {
              void updateDoc(doc(db, userPath), {
                preferences: resolvedPrefs,
                updatedAt: serverTimestamp(),
              })
                .then(() => {
                  if (generation === authEventGeneration.current) {
                    writeUserLocalPreferences(current.uid, resolvedPrefs, false);
                  }
                })
                .catch(() => undefined);
            }
            if (resolvedStatus !== "suspended" && !resolvedRole && canUsePrivilegedRole && (existingData.role === "admin" || existingData.role === "super_admin")) {
              resolvedRole = existingData.role;
              setUserRole(resolvedRole);
            }
          } else {
            persistedPreferencesRef.current = fallbackLocalPrefs;
            applyPreferencesState(fallbackLocalPrefs);
          }
          if (resolvedStatus !== "suspended" && !resolvedRole && canUsePrivilegedRole) {
            try {
              const adminSnap = await getDoc(doc(db, "admins", current.uid));
              if (generation === authEventGeneration.current && adminSnap.exists()) {
                const adminRole = adminSnap.data()?.role;
                if (adminRole === "admin" || adminRole === "super_admin") setUserRole(adminRole);
              }
            } catch { /* Non-admin users may not have an admins document. */ }
          }
        }
      } catch {
        // Keep safe defaults if profile is unavailable.
      } finally {
        if (generation === authEventGeneration.current) {
          setAccountReady(true);
        }
      }
    });
    return () => { authEventGeneration.current += 1; unsubscribe(); };
  }, [applyPreferencesState, syncAvatarFromUserDoc, syncExpiredPublicRank]);

  useEffect(() => {
    if (!db || !user || !user.emailVerified || !accountReady) return;
    return onSnapshot(
      doc(db, "users", user.uid),
      snap => {
        if (!snap.exists()) return;
        const data = snap.data();
        const nextStatus = normalizeAccountStatus(data?.status);
        setAccountStatus(nextStatus);
        if (nextStatus === "suspended") {
          setUserRole(null);
        }
        syncAvatarFromUserDoc(user, data?.avatarUrl);
        const nextExpiryMs = toMillisOrNull(data?.premiumExpiresAt);
        setPremiumExpiresAtMs(nextExpiryMs);
        setUserRank(resolveEffectiveUserRank(data?.rank, data?.premiumExpiresAt));
        const snapMemberId = typeof data?.memberId === "string" && /^[0-9]{6}$/.test(data.memberId) && data.memberId !== "000000"
          ? data.memberId
          : memberId;
        if (snapMemberId) {
          setMemberId(snapMemberId);
        }
        if (nextStatus !== "suspended") {
          void syncExpiredPublicRank(user.uid, snapMemberId, data?.rank, nextExpiryMs);
        }
      },
      () => undefined,
    );
  }, [user, accountReady, memberId, syncAvatarFromUserDoc, syncExpiredPublicRank]);

  useEffect(() => {
    if (userRank !== "premium" || premiumExpiresAtMs === null) return;
    const remainingMs = premiumExpiresAtMs - Date.now();
    if (remainingMs <= 0) {
      Promise.resolve().then(() => setUserRank("free"));
      if (user && accountStatus !== "suspended") {
        void syncExpiredPublicRank(user.uid, memberId, "premium", premiumExpiresAtMs);
      }
      return;
    }
    const timer = window.setTimeout(() => {
      if (Date.now() >= premiumExpiresAtMs) {
        setUserRank("free");
        if (user && accountStatus !== "suspended") {
          void syncExpiredPublicRank(user.uid, memberId, "premium", premiumExpiresAtMs);
        }
      }
    }, Math.min(remainingMs + 250, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [userRank, premiumExpiresAtMs, user, memberId, accountStatus, syncExpiredPublicRank]);

  useEffect(() => {
    applyDocumentPreferences(preferences);
    if (preferences.theme !== "system") return;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const update = () => applyDocumentPreferences(preferences);
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, [preferences]);

  const persist = useCallback(async (nextPrefs: UserPreferences) => {
    if (!user || !user.emailVerified || !db) throw new Error("Vui lòng đăng nhập và xác minh email trước khi lưu cài đặt.");
    const userPath = `users/${user.uid}`;
    try {
      const tokenResult = await user.getIdTokenResult();
      if (tokenResult.claims.email_verified !== true) {
        await user.getIdTokenResult(true);
      }
    } catch {
      // Proceed with updateDoc attempt.
    }
    try {
      await updateDoc(doc(db, userPath), { preferences: nextPrefs, updatedAt: serverTimestamp() });
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code || "") : "";
      const isRetryableMissingOrDenied =
        code === "not-found"
        || code === "firestore/not-found"
        || code === "permission-denied"
        || code === "firestore/permission-denied"
        || (error instanceof Error && /permission|insufficient|not[- ]found/i.test(error.message));
      if (isRetryableMissingOrDenied) {
        try {
          await ensureClientMemberOnboarding(db, user);
          await user.getIdTokenResult(true).catch(() => undefined);
          await updateDoc(doc(db, userPath), { preferences: nextPrefs, updatedAt: serverTimestamp() });
          return;
        } catch (retryError) {
          if (retryError instanceof Error && /permission|insufficient/i.test(retryError.message)) {
            logFirestoreError(retryError, OperationType.UPDATE, userPath);
          }
          throw retryError;
        }
      }
      throw error;
    }
  }, [user]);

  const updatePreferences = useCallback(async (patch: Partial<UserPreferences>) => {
    const targetUid = user?.uid;
    if (!targetUid) {
      const unsupported = Object.keys(patch).filter(key => key !== "theme" && key !== "locale");
      if (unsupported.length) throw new Error("Vui lòng đăng nhập để lưu tùy chọn tài khoản.");
      const nextGuest = normalizePreferences({ ...preferencesRef.current, ...patch });
      preferencesRef.current = nextGuest;
      persistedPreferencesRef.current = nextGuest;
      applyPreferencesState(nextGuest);
      try { window.localStorage.setItem(GUEST_PREFERENCES_KEY, JSON.stringify({ theme: nextGuest.theme, locale: nextGuest.locale })); }
      catch { throw new Error("Trình duyệt không cho phép lưu tùy chọn ngôn ngữ/giao diện."); }
      return;
    }

    const patchKeys = Object.keys(patch) as Array<keyof UserPreferences>;
    const touchesAccountKeys = patchKeys.some(key => ACCOUNT_ONLY_PREFERENCE_KEYS.has(key));
    const nextPrefs = normalizePreferences({ ...preferencesRef.current, ...patch });
    const version = ++preferenceWriteVersion.current;
    applyPreferencesState(nextPrefs);
    writeUserLocalPreferences(targetUid, nextPrefs, true);

    if (!db || !user.emailVerified) {
      if (touchesAccountKeys) {
        const reverted = mergeDisplayPreferences(persistedPreferencesRef.current, nextPrefs);
        persistedPreferencesRef.current = reverted;
        applyPreferencesState(reverted);
        throw new Error("Vui lòng đăng nhập và xác minh email trước khi lưu cài đặt.");
      }
      persistedPreferencesRef.current = nextPrefs;
      return;
    }

    const queuedWrite = preferenceWriteQueue.current.then(async () => {
      if (lastUserId.current !== targetUid) throw new Error("Tài khoản đã thay đổi trong lúc lưu cài đặt.");
      const latestPreferences = preferencesRef.current;
      await persist(latestPreferences);
      persistedPreferencesRef.current = latestPreferences;
      writeUserLocalPreferences(targetUid, latestPreferences, false);
    });
    preferenceWriteQueue.current = queuedWrite.catch(() => undefined);
    try {
      await queuedWrite;
    } catch (error) {
      if (version === preferenceWriteVersion.current && lastUserId.current === targetUid) {
        if (touchesAccountKeys) {
          const revertedAccountOnly = mergeDisplayPreferences(persistedPreferencesRef.current, nextPrefs);
          persistedPreferencesRef.current = revertedAccountOnly;
          applyPreferencesState(revertedAccountOnly);
          throw error;
        }
        persistedPreferencesRef.current = mergeDisplayPreferences(persistedPreferencesRef.current, nextPrefs);
        return;
      }
      if (touchesAccountKeys) {
        throw error;
      }
    }
  }, [user, applyPreferencesState, persist]);

  const setTheme = useCallback(async (value: Theme) => updatePreferences({ theme: value }), [updatePreferences]);
  const setLocale = useCallback(async (value: Locale) => updatePreferences({ locale: value }), [updatePreferences]);

  const value = useMemo<AppContextValue>(() => ({
    user, authLoading, accountReady, accountStatus, userRole, userRank, premiumExpiresAtMs, memberId, avatarUrl, mustChangePassword,
    theme: preferences.theme, locale: preferences.locale, preferences,
    t: key => dictionaries[preferences.locale][key] ?? dictionaries.vi[key],
    setTheme, setLocale, setAvatarUrl, updatePreferences,
  }), [user, authLoading, accountReady, accountStatus, userRole, userRank, premiumExpiresAtMs, memberId, avatarUrl, mustChangePassword, preferences, setTheme, setLocale, setAvatarUrl, updatePreferences]);

  return <AppContext.Provider value={value}>
    <MotionConfig reducedMotion={preferences.reducedMotion ? "always" : "user"}>
      {children}
    </MotionConfig>
    {!isFirebaseConfigured && <div className="firebase-ribbon">{dictionaries[preferences.locale].firebaseMissing}</div>}
  </AppContext.Provider>;
}

export function useApp() {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
