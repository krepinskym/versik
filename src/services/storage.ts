import { Verse, UserProfile, VersikState, OutboxEvent, OutboxEventType } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const INTENT_STORAGE_KEY = "versik_initial_sync_intent_v1";
const CURRENT_VERSION = 3;

export type PersistenceSaveResultStatus = "success" | "conflict" | "error" | "no_web_locks";

export interface PersistenceSaveResult {
  status: PersistenceSaveResultStatus;
}

export type PersistenceSessionState = "uninitialized" | "ready" | "error";

export interface PersistenceSession {
  getState(): PersistenceSessionState;
  getLastConfirmedJson(): string | null;
  setLastConfirmedJson(json: string | null): void;
  isBlocked(): boolean;
  block(): void;
}

export interface LocalStateLoadResult {
  state: VersikState;
  session: PersistenceSession;
  status: "ready" | "error";
}

export interface InitialSyncBatch {
  batchId: string;
  verseIds: string[];
}

export interface InitialSyncSnapshot {
  profile: UserProfile;
  verses: Verse[];
  batches: InitialSyncBatch[];
  preparedAt: string;
}

export type InitialSyncStatus = "pending" | "in_progress" | "completed";

export interface InitialSyncIntent {
  secret: string;
  userId: string | null;
  createdAt: string;
  expectedBatchCount: number | null;
  batches: InitialSyncBatch[];
  status: InitialSyncStatus;
  snapshot: InitialSyncSnapshot | null;
}

/**
 * Validates and repairs user profile data from raw storage
 */
export function sanitizeProfile(raw: unknown): UserProfile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ...DEFAULT_PROFILE };
  }

  const p = raw as Partial<UserProfile>;
  const hearts = typeof p.hearts === "number" && !isNaN(p.hearts) 
    ? Math.max(0, Math.min(5, Math.floor(p.hearts))) 
    : 5;
  const maxHearts = 5;
  const xp = typeof p.xp === "number" && !isNaN(p.xp) ? Math.max(0, Math.floor(p.xp)) : 0;
  const streak = typeof p.streak === "number" && !isNaN(p.streak) ? Math.max(0, Math.floor(p.streak)) : 0;
  const maxStreakRaw = typeof p.maxStreak === "number" && !isNaN(p.maxStreak) ? Math.max(0, Math.floor(p.maxStreak)) : streak;
  const maxStreak = Math.max(streak, maxStreakRaw);

  const lastActiveDate = typeof p.lastActiveDate === "string" ? p.lastActiveDate : null;
  const lastHeartRefillAt = typeof p.lastHeartRefillAt === "string" ? p.lastHeartRefillAt : null;
  const updatedAt = typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString();

  // Sanitize dailyActivity
  const dailyActivity: Record<string, any> = {};
  if (p.dailyActivity && typeof p.dailyActivity === "object" && !Array.isArray(p.dailyActivity)) {
    for (const [dateKey, val] of Object.entries(p.dailyActivity)) {
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const item = val as any;
        dailyActivity[dateKey] = {
          date: typeof item.date === "string" ? item.date : dateKey,
          practicesCount: typeof item.practicesCount === "number" && !isNaN(item.practicesCount) ? Math.max(0, Math.floor(item.practicesCount)) : 0,
          correctCount: typeof item.correctCount === "number" && !isNaN(item.correctCount) ? Math.max(0, Math.floor(item.correctCount)) : 0,
          mistakesCount: typeof item.mistakesCount === "number" && !isNaN(item.mistakesCount) ? Math.max(0, Math.floor(item.mistakesCount)) : 0,
          xpEarned: typeof item.xpEarned === "number" && !isNaN(item.xpEarned) ? Math.max(0, Math.floor(item.xpEarned)) : 0,
        };
      }
    }
  }

  // Sanitize gameModeStats
  const gm = p.gameModeStats as any;
  const gameModeStats = {
    order: gm && typeof gm.order === "number" && !isNaN(gm.order) ? Math.max(0, Math.floor(gm.order)) : 0,
    blanks: gm && typeof gm.blanks === "number" && !isNaN(gm.blanks) ? Math.max(0, Math.floor(gm.blanks)) : 0,
    quiz: gm && typeof gm.quiz === "number" && !isNaN(gm.quiz) ? Math.max(0, Math.floor(gm.quiz)) : 0,
    vanishing: gm && typeof gm.vanishing === "number" && !isNaN(gm.vanishing) ? Math.max(0, Math.floor(gm.vanishing)) : 0,
  };

  return {
    hearts,
    maxHearts,
    xp,
    streak,
    maxStreak,
    lastActiveDate,
    lastHeartRefillAt,
    updatedAt,
    dailyActivity,
    gameModeStats,
  };
}

/**
 * Validates and repairs verses list from raw storage, rejecting duplicate IDs.
 */
export function sanitizeVerses(raw: unknown): Verse[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_VERSES];
  }

  const sanitized: Verse[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const v = item as any;

    if (!v.reference || !v.text || typeof v.reference !== "string" || typeof v.text !== "string") continue;
    const id = typeof v.id === "string" && v.id.trim() ? v.id.trim() : `verse-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    
    if (seenIds.has(id)) {
      // Duplicate ID found; skip to preserve integrity
      continue;
    }
    seenIds.add(id);

    const mastery = typeof v.masteryLevel === "number" && !isNaN(v.masteryLevel)
      ? Math.max(1, Math.min(5, Math.floor(v.masteryLevel)))
      : 1;

    const correctCount = typeof v.correctCount === "number" && !isNaN(v.correctCount) ? Math.max(0, Math.floor(v.correctCount)) : 0;
    const mistakesCount = typeof v.mistakesCount === "number" && !isNaN(v.mistakesCount) ? Math.max(0, Math.floor(v.mistakesCount)) : 0;
    const lastPracticedAt = typeof v.lastPracticedAt === "string" ? v.lastPracticedAt : null;
    const createdAt = typeof v.createdAt === "string" ? v.createdAt : undefined;

    sanitized.push({
      id,
      reference: v.reference.trim(),
      text: v.text.trim(),
      translation: typeof v.translation === "string" && v.translation.trim() ? v.translation.trim() : "ČEP",
      category: typeof v.category === "string" && v.category.trim() ? v.category.trim() : "Obecné",
      masteryLevel: mastery,
      correctCount,
      mistakesCount,
      lastPracticedAt,
      createdAt,
    });
  }

  return sanitized;
}

/**
 * Validates and repairs outbox events from raw storage.
 */
export function sanitizeOutbox(raw: unknown): OutboxEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const validTypes: OutboxEventType[] = [
    "VERSE_CREATED",
    "VERSE_UPDATED",
    "VERSE_DELETED",
    "PRACTICE_RECORDED",
    "VANISHING_RECORDED",
    "XP_ADDED",
    "STREAK_TOUCHED",
    "HEARTS_REFILLED",
    "HEART_USED",
    "STATE_RESET",
  ];

  const validStatuses = ["pending", "processing", "synced", "failed"];
  const sanitized: OutboxEvent[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const e = item as any;

    if (typeof e.event_id !== "string" || !e.event_id.trim()) continue;
    if (typeof e.event_type !== "string" || !validTypes.includes(e.event_type as OutboxEventType)) continue;
    if (typeof e.created_at !== "string") continue;

    let status = validStatuses.includes(e.status) ? e.status : "pending";
    if (status === "processing") {
      status = "pending";
    }

    sanitized.push({
      event_id: e.event_id.trim(),
      event_type: e.event_type as OutboxEventType,
      created_at: e.created_at,
      payload: e.payload && typeof e.payload === "object" && !Array.isArray(e.payload) ? e.payload : {},
      status,
    });
  }

  return sanitized;
}

/**
 * Creates a persistence session instance.
 */
export function createPersistenceSession(
  initialBaseline: string | null = null,
  initialState: PersistenceSessionState = "uninitialized"
): PersistenceSession {
  let sessionState: PersistenceSessionState = initialState;
  let lastConfirmedJson: string | null = initialBaseline;
  let blocked = false;

  const init = () => {
    if (sessionState !== "uninitialized") return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw !== null) {
        lastConfirmedJson = raw;
      } else {
        lastConfirmedJson = null;
      }
      sessionState = "ready";
    } catch {
      sessionState = "error";
      lastConfirmedJson = null;
    }
  };

  return {
    getState() {
      init();
      return sessionState;
    },
    getLastConfirmedJson() {
      init();
      return lastConfirmedJson;
    },
    setLastConfirmedJson(json: string | null) {
      sessionState = "ready";
      lastConfirmedJson = json;
    },
    isBlocked() {
      init();
      return blocked || sessionState === "error";
    },
    block() {
      blocked = true;
    },
  };
}

/**
 * Loads local state and session with strict version 3 and corruption safeguards.
 */
export function loadLocalStateWithSession(): LocalStateLoadResult {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      const state: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(null, "ready");
      return { state, session, status: "ready" };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const state: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(null, "error");
      return { state, session, status: "error" };
    }

    if (!parsed || typeof parsed !== "object" || parsed.version !== CURRENT_VERSION) {
      // Incompatible version or corrupted format
      const state: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(raw, "error");
      return { state, session, status: "error" };
    }

    const state: VersikState = {
      profile: sanitizeProfile(parsed.profile),
      verses: sanitizeVerses(parsed.verses),
      outbox: sanitizeOutbox(parsed.outbox),
      version: CURRENT_VERSION,
    };

    const session = createPersistenceSession(raw, "ready");
    return { state, session, status: "ready" };
  } catch {
    const state: VersikState = {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      outbox: [],
      version: CURRENT_VERSION,
    };
    const session = createPersistenceSession(null, "error");
    return { state, session, status: "error" };
  }
}

// FIFO Queue for safe persistence writes
let queueTail: Promise<any> = Promise.resolve();

/**
 * Safely saves state with FIFO queue, Web Locks, and OCC.
 */
export function saveLocalStateSafe(
  state: VersikState,
  session: PersistenceSession
): Promise<PersistenceSaveResult> {
  const task = async (): Promise<PersistenceSaveResult> => {
    const fail = (status: PersistenceSaveResultStatus): PersistenceSaveResult => {
      session.block();
      return { status };
    };

    if (session.isBlocked()) {
      return fail("error");
    }

    if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
      return fail("no_web_locks");
    }

    if (session.getState() === "error") {
      return fail("error");
    }

    let newJson: string;
    try {
      newJson = JSON.stringify({ ...state, version: CURRENT_VERSION });
    } catch {
      return fail("error");
    }

    try {
      return await navigator.locks.request(
        "versik_state_write",
        { mode: "exclusive" },
        async () => {
          if (session.isBlocked()) {
            return fail("error");
          }

          let currentJson: string | null = null;
          try {
            currentJson = localStorage.getItem(STORAGE_KEY);
          } catch {
            return fail("error");
          }

          const sessionLastJson = session.getLastConfirmedJson();

          if (currentJson !== sessionLastJson) {
            return fail("conflict");
          }

          try {
            localStorage.setItem(STORAGE_KEY, newJson);
          } catch {
            return fail("error");
          }

          session.setLastConfirmedJson(newJson);
          return { status: "success" };
        }
      );
    } catch {
      return fail("error");
    }
  };

  const promise = queueTail.then(
    () => task(),
    () => task()
  );

  queueTail = promise.catch(() => {});

  return promise;
}

/**
 * Initial Sync Intent support for ProfileScreen registration
 */
export function loadInitialSyncIntent(): InitialSyncIntent | null {
  try {
    const raw = localStorage.getItem(INTENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.secret !== "string") {
      return null;
    }
    return parsed as InitialSyncIntent;
  } catch {
    return null;
  }
}

export async function createInitialSyncIntent(): Promise<InitialSyncIntent | null> {
  try {
    const array = new Uint8Array(32);
    if (typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(array);
    } else {
      for (let i = 0; i < array.length; i++) {
        array[i] = Math.floor(Math.random() * 256);
      }
    }
    const secret = Array.from(array).map((b) => b.toString(16).padStart(2, "0")).join("");

    const intent: InitialSyncIntent = {
      secret,
      userId: null,
      createdAt: new Date().toISOString(),
      expectedBatchCount: null,
      batches: [],
      status: "pending",
      snapshot: null,
    };

    localStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(intent));
    return intent;
  } catch {
    return null;
  }
}

/**
 * Calculate streak update based on today's date and return new streak + max streak update
 */
export function calculateUpdatedStreak(currentStreak: number, currentMaxStreak: number, lastActiveDate: string | null, referenceTimestamp?: string): { newStreak: number; newMaxStreak: number; todayStr: string } {
  const today = referenceTimestamp ? new Date(referenceTimestamp) : new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const todayStr = `${year}-${month}-${day}`;

  let newStreak = currentStreak;
  if (!lastActiveDate) {
    newStreak = 1;
  } else if (lastActiveDate === todayStr) {
    newStreak = currentStreak > 0 ? currentStreak : 1;
  } else {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yYear = yesterday.getFullYear();
    const yMonth = String(yesterday.getMonth() + 1).padStart(2, "0");
    const yDay = String(yesterday.getDate()).padStart(2, "0");
    const yesterdayStr = `${yYear}-${yMonth}-${yDay}`;

    if (lastActiveDate === yesterdayStr) {
      newStreak = currentStreak + 1;
    } else {
      newStreak = 1;
    }
  }

  const newMaxStreak = Math.max(currentMaxStreak, newStreak);
  return { newStreak, newMaxStreak, todayStr };
}

/**
 * Helper to generate a unique UUID v4 for outbox event_id
 */
export function generateEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
