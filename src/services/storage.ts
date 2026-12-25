import { Verse, UserProfile, VersikState, OutboxEvent, OutboxEventType } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const INTENT_STORAGE_KEY = "versik_initial_sync_v1";
export const CURRENT_VERSION = 3;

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

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateStr(val: unknown): boolean {
  if (typeof val !== "string" || !DATE_REGEX.test(val)) return false;
  const parts = val.split("-");
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

function isValidIsoDateStr(val: unknown): boolean {
  if (typeof val !== "string") return false;
  const d = new Date(val);
  return !isNaN(d.getTime());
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

  const lastActiveDate = isValidDateStr(p.lastActiveDate) ? (p.lastActiveDate as string) : null;
  const lastHeartRefillAt = isValidIsoDateStr(p.lastHeartRefillAt) ? (p.lastHeartRefillAt as string) : null;
  const updatedAt = isValidIsoDateStr(p.updatedAt) ? (p.updatedAt as string) : new Date().toISOString();

  // Sanitize dailyActivity
  const dailyActivity: Record<string, any> = {};
  if (p.dailyActivity && typeof p.dailyActivity === "object" && !Array.isArray(p.dailyActivity)) {
    for (const [dateKey, val] of Object.entries(p.dailyActivity)) {
      if (!isValidDateStr(dateKey)) continue;
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const item = val as any;
        dailyActivity[dateKey] = {
          date: isValidDateStr(item.date) ? item.date : dateKey,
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
 * Validates and repairs verses list from raw storage.
 * If any item is invalid or duplicate IDs exist, we fail sanitization by throwing or returning null/empty triggering error block.
 */
export function sanitizeVerses(raw: unknown): Verse[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid verses format: expected array");
  }

  const sanitized: Verse[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid verse item format");
    }
    const v = item as any;

    if (!v.reference || !v.text || typeof v.reference !== "string" || typeof v.text !== "string") {
      throw new Error("Verse missing reference or text");
    }

    if (typeof v.id !== "string" || !v.id.trim()) {
      throw new Error("Verse missing ID");
    }

    const id = v.id.trim();
    if (seenIds.has(id)) {
      throw new Error(`Duplicate verse ID found: ${id}`);
    }
    seenIds.add(id);

    const mastery = typeof v.masteryLevel === "number" && !isNaN(v.masteryLevel)
      ? Math.max(1, Math.min(5, Math.floor(v.masteryLevel)))
      : 1;

    const correctCount = typeof v.correctCount === "number" && !isNaN(v.correctCount) ? Math.max(0, Math.floor(v.correctCount)) : 0;
    const mistakesCount = typeof v.mistakesCount === "number" && !isNaN(v.mistakesCount) ? Math.max(0, Math.floor(v.mistakesCount)) : 0;
    const lastPracticedAt = isValidIsoDateStr(v.lastPracticedAt) ? (v.lastPracticedAt as string) : null;
    const createdAt = isValidIsoDateStr(v.createdAt) ? (v.createdAt as string) : undefined;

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
 * Throws on unknown event type or invalid structure so loadLocalStateWithSession safely catches it as error.
 */
export function sanitizeOutbox(raw: unknown): OutboxEvent[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid outbox format: expected array");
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
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid outbox item format");
    }
    const e = item as any;

    if (typeof e.event_id !== "string" || !e.event_id.trim()) {
      throw new Error("Outbox event missing event_id");
    }
    if (typeof e.event_type !== "string" || !validTypes.includes(e.event_type as OutboxEventType)) {
      throw new Error(`Unknown or invalid event_type: ${e.event_type}`);
    }
    if (!isValidIsoDateStr(e.created_at)) {
      throw new Error("Outbox event has invalid created_at");
    }
    if (!validStatuses.includes(e.status)) {
      throw new Error(`Unknown outbox status: ${e.status}`);
    }

    let status = e.status;
    if (status === "processing") {
      status = "pending";
    }

    const payload = e.payload && typeof e.payload === "object" && !Array.isArray(e.payload) ? e.payload : null;
    if (!payload) {
      throw new Error("Outbox event payload is invalid or missing object");
    }

    sanitized.push({
      event_id: e.event_id.trim(),
      event_type: e.event_type as OutboxEventType,
      created_at: e.created_at,
      payload,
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
 * If sanitization fails, preserves raw content and returns error status with blocked session.
 */
export function loadLocalStateWithSession(): LocalStateLoadResult {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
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
      const fallbackState: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
    }

    if (!parsed || typeof parsed !== "object" || parsed.version !== CURRENT_VERSION) {
      const fallbackState: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
    }

    // Try sanitizing structured parts
    const profile = sanitizeProfile(parsed.profile);
    const verses = sanitizeVerses(parsed.verses);
    const outbox = sanitizeOutbox(parsed.outbox);

    const state: VersikState = {
      profile,
      verses,
      outbox,
      version: CURRENT_VERSION,
    };

    const session = createPersistenceSession(raw, "ready");
    return { state, session, status: "ready" };
  } catch {
    const fallbackState: VersikState = {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      outbox: [],
      version: CURRENT_VERSION,
    };
    const session = createPersistenceSession(raw, "error");
    session.block();
    return { state: fallbackState, session, status: "error" };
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
 * Initial Sync Intent support with `versik_initial_sync_v1` key, Web Lock protection,
 * and crypto.getRandomValues().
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
  const performCreation = async (): Promise<InitialSyncIntent | null> => {
    try {
      const existing = loadInitialSyncIntent();
      if (existing && existing.secret) {
        return existing;
      }

      if (typeof window === "undefined" || !window.crypto || typeof window.crypto.getRandomValues !== "function") {
        return null;
      }

      const array = new Uint8Array(32);
      window.crypto.getRandomValues(array);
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
  };

  if (typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function") {
    try {
      return await navigator.locks.request(
        "versik_intent_lock",
        { mode: "exclusive" },
        async () => {
          return await performCreation();
        }
      );
    } catch {
      return await performCreation();
    }
  } else {
    return await performCreation();
  }
}

/**
 * Calculate streak update based on today's date and return new streak + max streak update
 */
export function calculateUpdatedStreak(
  currentStreak: number,
  currentMaxStreak: number,
  lastActiveDate: string | null,
  referenceTimestamp?: string
): { newStreak: number; newMaxStreak: number; todayStr: string } {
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
