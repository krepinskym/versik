import { Verse, UserProfile, VersikState, DailyActivityItem, GameModeStats, OutboxEvent, OutboxEventType } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const BACKUP_STORAGE_KEY = "versik_app_state_backup_v1";
const INITIAL_SYNC_STORAGE_KEY = "versik_initial_sync_v1";
const CURRENT_VERSION = 3;

export type InitialSyncStatus = "pending" | "in_progress" | "completed";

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
  if (!raw || typeof raw !== "object") {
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
  const dailyActivity: Record<string, DailyActivityItem> = {};
  if (p.dailyActivity && typeof p.dailyActivity === "object") {
    for (const [dateKey, val] of Object.entries(p.dailyActivity)) {
      if (val && typeof val === "object") {
        const item = val as Partial<DailyActivityItem>;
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
  const gm = p.gameModeStats as Partial<GameModeStats> | undefined;
  const gameModeStats: GameModeStats = {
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
 * Validates and repairs verses list from raw storage
 */
export function sanitizeVerses(raw: unknown): Verse[] {
  if (Array.isArray(raw)) {
    if (raw.length === 0) {
      return [];
    }

    const sanitized: Verse[] = [];

    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const v = item as Partial<Verse>;

      if (!v.reference || !v.text) continue;

      const mastery = typeof v.masteryLevel === "number" && !isNaN(v.masteryLevel)
        ? Math.max(1, Math.min(5, Math.floor(v.masteryLevel)))
        : 1;

      const verseItem: Verse = {
        id: typeof v.id === "string" && v.id.trim() ? v.id : `verse-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        reference: String(v.reference).trim(),
        text: String(v.text).trim(),
        translation: typeof v.translation === "string" && v.translation.trim() ? v.translation.trim() : "ČEP",
        category: typeof v.category === "string" && v.category.trim() ? v.category.trim() : "Obecné",
        masteryLevel: mastery,
        correctCount: typeof v.correctCount === "number" && !isNaN(v.correctCount) ? Math.max(0, Math.floor(v.correctCount)) : 0,
        mistakesCount: typeof v.mistakesCount === "number" && !isNaN(v.mistakesCount) ? Math.max(0, Math.floor(v.mistakesCount)) : 0,
        lastPracticedAt: typeof v.lastPracticedAt === "string" && isValidISODateTime(v.lastPracticedAt) ? v.lastPracticedAt : null,
      };

      if (typeof v.createdAt === "string" && isValidISODateTime(v.createdAt)) {
        verseItem.createdAt = v.createdAt;
      }

      sanitized.push(verseItem);
    }

    return sanitized;
  }

  return [...DEFAULT_VERSES];
}

/**
 * Validates and repairs outbox events list from raw storage
 */
export function sanitizeOutbox(raw: unknown): OutboxEvent[] {
  if (!Array.isArray(raw)) {
    return [];
  }

  const sanitized: OutboxEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const e = item as Partial<OutboxEvent>;

    if (typeof e.event_id !== "string" || !e.event_id.trim()) continue;
    if (typeof e.event_type !== "string" || !e.event_type.trim()) continue;
    if (typeof e.created_at !== "string" || !isValidISODateTime(e.created_at)) continue;

    const status = e.status === "processing" || e.status === "synced" || e.status === "failed" ? e.status : "pending";

    sanitized.push({
      event_id: e.event_id.trim(),
      event_type: e.event_type as OutboxEventType,
      created_at: e.created_at,
      payload: e.payload && typeof e.payload === "object" ? e.payload : {},
      status,
    });
  }

  return sanitized;
}

/**
 * Load full state from localStorage with migration, corruption protection and backup recovery check
 */
export function loadLocalState(): VersikState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      // Check backup storage if main key is empty
      const rawBackup = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (rawBackup) {
        try {
          const parsedBackup = JSON.parse(rawBackup);
          return {
            profile: sanitizeProfile(parsedBackup?.profile),
            verses: sanitizeVerses(parsedBackup?.verses),
            outbox: sanitizeOutbox(parsedBackup?.outbox),
            version: CURRENT_VERSION,
          };
        } catch {}
      }

      return {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
    }

    const parsed = JSON.parse(raw);
    return {
      profile: sanitizeProfile(parsed?.profile),
      verses: sanitizeVerses(parsed?.verses),
      outbox: sanitizeOutbox(parsed?.outbox),
      version: CURRENT_VERSION,
    };
  } catch (error) {
    console.warn("[VersikStorage] Chyba při čtení z localStorage, zkouším zálohu", error);
    try {
      const rawBackup = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (rawBackup) {
        const parsedBackup = JSON.parse(rawBackup);
        return {
          profile: sanitizeProfile(parsedBackup?.profile),
          verses: sanitizeVerses(parsedBackup?.verses),
          outbox: sanitizeOutbox(parsedBackup?.outbox),
          version: CURRENT_VERSION,
        };
      }
    } catch {}

    return {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      outbox: [],
      version: CURRENT_VERSION,
    };
  }
}


// ==========================================
// Safe Persistence Session, OCC & FIFO Queue
// ==========================================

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

/**
 * Creates a standalone persistence session instance with explicit initialization state tracking.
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
 * Loads both React state and persistence session with backup recovery support.
 */
export function loadLocalStateWithSession(): LocalStateLoadResult {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);

    if (raw === null) {
      // Check backup
      const rawBackup = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (rawBackup !== null) {
        try {
          const parsedBackup = JSON.parse(rawBackup);
          const state: VersikState = {
            profile: sanitizeProfile(parsedBackup?.profile),
            verses: sanitizeVerses(parsedBackup?.verses),
            outbox: sanitizeOutbox(parsedBackup?.outbox),
            version: CURRENT_VERSION,
          };
          const session = createPersistenceSession(rawBackup, "ready");
          return { state, session, status: "ready" };
        } catch {}
      }

      const state: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(null, "ready");
      return {
        state,
        session,
        status: "ready",
      };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Try backup on parse error of main key
      const rawBackup = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (rawBackup !== null) {
        try {
          const parsedBackup = JSON.parse(rawBackup);
          const state: VersikState = {
            profile: sanitizeProfile(parsedBackup?.profile),
            verses: sanitizeVerses(parsedBackup?.verses),
            outbox: sanitizeOutbox(parsedBackup?.outbox),
            version: CURRENT_VERSION,
          };
          const session = createPersistenceSession(rawBackup, "ready");
          return { state, session, status: "ready" };
        } catch {}
      }

      const state: VersikState = {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        outbox: [],
        version: CURRENT_VERSION,
      };
      const session = createPersistenceSession(null, "error");
      return {
        state,
        session,
        status: "error",
      };
    }

    const state: VersikState = {
      profile: sanitizeProfile(parsed?.profile),
      verses: sanitizeVerses(parsed?.verses),
      outbox: sanitizeOutbox(parsed?.outbox),
      version: CURRENT_VERSION,
    };

    const session = createPersistenceSession(raw, "ready");
    return {
      state,
      session,
      status: "ready",
    };
  } catch {
    // Try backup on outer error
    try {
      const rawBackup = localStorage.getItem(BACKUP_STORAGE_KEY);
      if (rawBackup !== null) {
        const parsedBackup = JSON.parse(rawBackup);
        const state: VersikState = {
          profile: sanitizeProfile(parsedBackup?.profile),
          verses: sanitizeVerses(parsedBackup?.verses),
          outbox: sanitizeOutbox(parsedBackup?.outbox),
          version: CURRENT_VERSION,
        };
        const session = createPersistenceSession(rawBackup, "ready");
        return { state, session, status: "ready" };
      }
    } catch {}

    const state: VersikState = {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      outbox: [],
      version: CURRENT_VERSION,
    };
    const session = createPersistenceSession(null, "error");
    return {
      state,
      session,
      status: "error",
    };
  }
}

// FIFO Queue implementation for save operations
let queueTail: Promise<any> = Promise.resolve();

/**
 * Asynchronous function to save state with Optimistic Concurrency Control (OCC),
 * FIFO queue, and exclusive Web Lock `versik_state_write`. Also maintains a backup copy.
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

    const currentSessionState = session.getState();
    if (currentSessionState === "error") {
      return fail("error");
    }

    let newJson: string;
    try {
      newJson = JSON.stringify(state);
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
            // Write main storage and backup storage atomically within the exclusive lock
            localStorage.setItem(STORAGE_KEY, newJson);
            localStorage.setItem(BACKUP_STORAGE_KEY, newJson);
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
 * Calculate streak update based on today's date and return new streak + max streak update
 */
export function calculateUpdatedStreak(currentStreak: number, currentMaxStreak: number, lastActiveDate: string | null): { newStreak: number; newMaxStreak: number; todayStr: string } {
  const today = new Date();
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
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

/**
 * Helper to validate UUID format
 */
function isValidUUID(uuid: string): boolean {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return uuidRegex.test(uuid);
}

/**
 * Helper to validate strict ISO 8601 date time string with strict calendar checks
 */
function isValidISODateTime(str: string): boolean {
  if (typeof str !== "string") return false;
  const isoRegex = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  const match = str.match(isoRegex);
  if (!match) return false;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const hour = parseInt(match[4], 10);
  const minute = parseInt(match[5], 10);
  const second = parseInt(match[6], 10);

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;

  const daysInMonths = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  if (isLeap) {
    daysInMonths[2] = 29;
  }
  if (day > daysInMonths[month]) return false;

  const parsed = Date.parse(str);
  return !isNaN(parsed);
}

function isValidStrictDate(str: string): boolean {
  if (typeof str !== "string") return false;
  const dateRegex = /^(\d{4})-(\d{2})-(\d{2})$/;
  const match = str.match(dateRegex);
  if (!match) return false;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);

  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const daysInMonths = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  if (isLeap) {
    daysInMonths[2] = 29;
  }
  if (day > daysInMonths[month]) return false;

  return true;
}

function sanitizeInitialSyncIntent(raw: unknown): InitialSyncIntent | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const p = raw as Partial<InitialSyncIntent>;

  if (typeof p.secret !== "string" || !/^[0-9a-f]{64}$/.test(p.secret)) {
    return null;
  }

  if (typeof p.createdAt !== "string" || !isValidISODateTime(p.createdAt)) {
    return null;
  }

  if (p.status !== "pending" && p.status !== "in_progress" && p.status !== "completed") {
    return null;
  }

  let userId: string | null = null;
  if (p.userId !== null && p.userId !== undefined) {
    if (typeof p.userId !== "string" || !isValidUUID(p.userId)) {
      return null;
    }
    userId = p.userId;
  }

  let expectedBatchCount: number | null = null;
  if (p.expectedBatchCount !== null && p.expectedBatchCount !== undefined) {
    if (
      typeof p.expectedBatchCount !== "number" ||
      !Number.isInteger(p.expectedBatchCount) ||
      p.expectedBatchCount < 0 ||
      p.expectedBatchCount > 1000
    ) {
      return null;
    }
    expectedBatchCount = p.expectedBatchCount;
  }

  if (!Array.isArray(p.batches)) {
    return null;
  }
  if (p.batches.length > 1000) {
    return null;
  }

  const batches: InitialSyncBatch[] = [];
  const seenBatchIds = new Set<string>();
  const seenVerseIds = new Set<string>();

  for (const b of p.batches) {
    if (!b || typeof b !== "object") return null;
    const batchObj = b as Partial<InitialSyncBatch>;

    if (typeof batchObj.batchId !== "string" || !isValidUUID(batchObj.batchId)) {
      return null;
    }
    const batchId = batchObj.batchId;
    if (seenBatchIds.has(batchId)) {
      return null;
    }
    seenBatchIds.add(batchId);

    if (!Array.isArray(batchObj.verseIds)) {
      return null;
    }

    if (batchObj.verseIds.length > 100) {
      return null;
    }

    const verseIds: string[] = [];
    for (const vId of batchObj.verseIds) {
      if (typeof vId !== "string" || vId.length === 0) {
        return null;
      }
      if (vId.trim() === "" || vId !== vId.trim()) {
        return null;
      }
      const cleanVId = vId;
      if (seenVerseIds.has(cleanVId)) {
        return null;
      }
      seenVerseIds.add(cleanVId);
      verseIds.push(cleanVId);
    }

    batches.push({
      batchId,
      verseIds,
    });
  }

  let snapshot: InitialSyncSnapshot | null = null;
  if (p.snapshot !== null && p.snapshot !== undefined) {
    if (!p.snapshot || typeof p.snapshot !== "object") {
      return null;
    }
    const snap = p.snapshot as Partial<InitialSyncSnapshot>;
    if (typeof snap.preparedAt !== "string" || !isValidISODateTime(snap.preparedAt)) {
      return null;
    }

    if (!snap.profile || typeof snap.profile !== "object" || Array.isArray(snap.profile)) {
      return null;
    }
    const rawProf = snap.profile as Partial<UserProfile>;

    if (
      typeof rawProf.hearts !== "number" ||
      !Number.isInteger(rawProf.hearts) ||
      rawProf.hearts < 0 ||
      typeof rawProf.maxHearts !== "number" ||
      !Number.isInteger(rawProf.maxHearts) ||
      rawProf.maxHearts < 0 ||
      typeof rawProf.xp !== "number" ||
      !Number.isInteger(rawProf.xp) ||
      rawProf.xp < 0 ||
      typeof rawProf.streak !== "number" ||
      !Number.isInteger(rawProf.streak) ||
      rawProf.streak < 0 ||
      typeof rawProf.maxStreak !== "number" ||
      !Number.isInteger(rawProf.maxStreak) ||
      rawProf.maxStreak < 0 ||
      rawProf.lastActiveDate === undefined ||
      (rawProf.lastActiveDate !== null && (typeof rawProf.lastActiveDate !== "string" || !isValidStrictDate(rawProf.lastActiveDate))) ||
      rawProf.lastHeartRefillAt === undefined ||
      (rawProf.lastHeartRefillAt !== null && (typeof rawProf.lastHeartRefillAt !== "string" || !isValidISODateTime(rawProf.lastHeartRefillAt))) ||
      typeof rawProf.updatedAt !== "string" ||
      !isValidISODateTime(rawProf.updatedAt) ||
      !rawProf.dailyActivity ||
      typeof rawProf.dailyActivity !== "object" ||
      Array.isArray(rawProf.dailyActivity) ||
      !rawProf.gameModeStats ||
      typeof rawProf.gameModeStats !== "object" ||
      Array.isArray(rawProf.gameModeStats)
    ) {
      return null;
    }

    for (const [dateKey, val] of Object.entries(rawProf.dailyActivity)) {
      if (!isValidStrictDate(dateKey)) {
        return null;
      }
      if (!val || typeof val !== "object" || Array.isArray(val)) return null;
      const item = val as Partial<DailyActivityItem>;
      if (
        typeof item.date !== "string" ||
        item.date !== dateKey ||
        item.date !== dateKey.trim() ||
        !isValidStrictDate(item.date) ||
        typeof item.practicesCount !== "number" ||
        !Number.isInteger(item.practicesCount) ||
        item.practicesCount < 0 ||
        typeof item.correctCount !== "number" ||
        !Number.isInteger(item.correctCount) ||
        item.correctCount < 0 ||
        typeof item.mistakesCount !== "number" ||
        !Number.isInteger(item.mistakesCount) ||
        item.mistakesCount < 0 ||
        typeof item.xpEarned !== "number" ||
        !Number.isInteger(item.xpEarned) ||
        item.xpEarned < 0
      ) {
        return null;
      }
    }

    const gm = rawProf.gameModeStats as Partial<GameModeStats>;
    if (
      typeof gm.order !== "number" ||
      !Number.isInteger(gm.order) ||
      gm.order < 0 ||
      typeof gm.blanks !== "number" ||
      !Number.isInteger(gm.blanks) ||
      gm.blanks < 0 ||
      typeof gm.quiz !== "number" ||
      !Number.isInteger(gm.quiz) ||
      gm.quiz < 0 ||
      typeof gm.vanishing !== "number" ||
      !Number.isInteger(gm.vanishing) ||
      gm.vanishing < 0
    ) {
      return null;
    }

    if (!Array.isArray(snap.verses)) {
      return null;
    }

    const snapshotVerseIds = new Set<string>();
    for (const vItem of snap.verses) {
      if (!vItem || typeof vItem !== "object" || Array.isArray(vItem)) return null;
      const v = vItem as Partial<Verse>;

      if (typeof v.id !== "string" || !v.id.trim() || v.id !== v.id.trim()) return null;
      if (typeof v.reference !== "string" || v.reference.length === 0) return null;
      if (typeof v.text !== "string" || v.text.length === 0) return null;
      if (typeof v.translation !== "string" || v.translation.length === 0) return null;
      if (typeof v.category !== "string" || v.category.length === 0) return null;

      if (
        typeof v.masteryLevel !== "number" ||
        !Number.isInteger(v.masteryLevel) ||
        v.masteryLevel < 1 ||
        v.masteryLevel > 5
      ) {
        return null;
      }
      if (
        typeof v.correctCount !== "number" ||
        !Number.isInteger(v.correctCount) ||
        v.correctCount < 0
      ) {
        return null;
      }
      if (
        typeof v.mistakesCount !== "number" ||
        !Number.isInteger(v.mistakesCount) ||
        v.mistakesCount < 0
      ) {
        return null;
      }

      if (v.lastPracticedAt === undefined) {
        return null;
      }
      if (
        v.lastPracticedAt !== null &&
        (typeof v.lastPracticedAt !== "string" || !isValidISODateTime(v.lastPracticedAt))
      ) {
        return null;
      }

      if (v.createdAt === null) {
        return null;
      }
      if (
        v.createdAt !== undefined &&
        (typeof v.createdAt !== "string" || !isValidISODateTime(v.createdAt))
      ) {
        return null;
      }

      if (snapshotVerseIds.has(v.id)) return null;
      snapshotVerseIds.add(v.id);
    }

    if (!Array.isArray(snap.batches) || snap.batches.length !== batches.length) {
      return null;
    }

    const snapBatchIds = new Set<string>();
    const coveredVerseIds = new Set<string>();

    for (let i = 0; i < snap.batches.length; i++) {
      const sb = snap.batches[i];
      const ib = batches[i];
      if (!sb || typeof sb !== "object" || Array.isArray(sb)) return null;
      if (sb.batchId !== ib.batchId) return null;
      if (!Array.isArray(sb.verseIds) || sb.verseIds.length !== ib.verseIds.length) return null;

      if (snapBatchIds.has(sb.batchId)) return null;
      snapBatchIds.add(sb.batchId);

      for (let j = 0; j < sb.verseIds.length; j++) {
        const svId = sb.verseIds[j];
        const ivId = ib.verseIds[j];
        if (svId !== ivId) return null;

        if (!snapshotVerseIds.has(svId)) return null;
        if (coveredVerseIds.has(svId)) return null;
        coveredVerseIds.add(svId);
      }
    }

    if (coveredVerseIds.size !== snapshotVerseIds.size || snapshotVerseIds.size !== snap.verses.length) {
      return null;
    }

    snapshot = {
      profile: snap.profile as UserProfile,
      verses: snap.verses as Verse[],
      batches: snap.batches as InitialSyncBatch[],
      preparedAt: snap.preparedAt,
    };
  }

  return {
    secret: p.secret,
    userId,
    createdAt: p.createdAt,
    expectedBatchCount,
    batches,
    status: p.status,
    snapshot,
  };
}

export async function createInitialSyncIntent(): Promise<InitialSyncIntent | null> {
  try {
    if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
      return null;
    }

    return await navigator.locks.request("versik_initial_sync_creation", { mode: "exclusive" }, async () => {
      const existing = loadInitialSyncIntent();
      if (existing !== null) {
        return null;
      }

      if (typeof crypto === "undefined" || typeof crypto.getRandomValues !== "function") {
        return null;
      }

      const randomBytes = new Uint8Array(32);
      crypto.getRandomValues(randomBytes);

      let secret = "";
      for (let i = 0; i < randomBytes.length; i++) {
        const hex = randomBytes[i].toString(16).padStart(2, "0");
        secret += hex;
      }

      if (secret.length !== 64 || !/^[0-9a-f]{64}$/.test(secret)) {
        return null;
      }

      const newIntent: InitialSyncIntent = {
        secret,
        userId: null,
        createdAt: new Date().toISOString(),
        expectedBatchCount: null,
        batches: [],
        status: "pending",
        snapshot: null,
      };

      const saved = saveInitialSyncIntent(newIntent);
      if (!saved) {
        return null;
      }

      return newIntent;
    });
  } catch {
    return null;
  }
}

export function loadInitialSyncIntent(): InitialSyncIntent | null {
  try {
    const raw = localStorage.getItem(INITIAL_SYNC_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    return sanitizeInitialSyncIntent(parsed);
  } catch (error) {
    return null;
  }
}

export function saveInitialSyncIntent(intent: InitialSyncIntent): boolean {
  try {
    const rawStored = localStorage.getItem(INITIAL_SYNC_STORAGE_KEY);
    const current = loadInitialSyncIntent();

    if (rawStored !== null && current === null) {
      return false;
    }

    if (current === null) {
      if (intent.snapshot !== null && intent.snapshot !== undefined) {
        return false;
      }
    } else if (current.snapshot === null) {
      if (intent.snapshot !== null && intent.snapshot !== undefined) {
        return false;
      }
    } else {
      if (
        intent.snapshot === null ||
        intent.snapshot === undefined ||
        JSON.stringify(intent.snapshot) !== JSON.stringify(current.snapshot)
      ) {
        return false;
      }
    }

    const sanitized = sanitizeInitialSyncIntent(intent);
    if (!sanitized) {
      return false;
    }

    localStorage.setItem(
      INITIAL_SYNC_STORAGE_KEY,
      JSON.stringify(sanitized)
    );
    return true;
  } catch {
    return false;
  }
}

export function clearInitialSyncIntent(): void {
  try {
    const raw = localStorage.getItem(INITIAL_SYNC_STORAGE_KEY);
    if (raw === null) {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const current = sanitizeInitialSyncIntent(parsed);
    if (!current || current.status !== "completed") {
      return;
    }
    localStorage.removeItem(INITIAL_SYNC_STORAGE_KEY);
  } catch {}
}

export function bindInitialSyncIntentToUser(userId: string): boolean {
  if (!userId || typeof userId !== "string" || !isValidUUID(userId)) {
    return false;
  }

  const current = loadInitialSyncIntent();
  if (!current) {
    return false;
  }

  if (current.userId !== null && current.userId !== userId) {
    return false;
  }

  current.userId = userId;
  return saveInitialSyncIntent(current);
}

export function updateInitialSyncIntent(updates: Partial<InitialSyncIntent>): boolean {
  const current = loadInitialSyncIntent();
  if (!current) {
    return false;
  }

  if (updates.secret !== undefined && updates.secret !== current.secret) {
    return false;
  }
  if (updates.createdAt !== undefined && updates.createdAt !== current.createdAt) {
    return false;
  }
  if (updates.userId !== undefined && updates.userId !== current.userId) {
    if (current.userId !== null) {
      return false;
    }
    if (updates.userId !== null && (typeof updates.userId !== "string" || !isValidUUID(updates.userId))) {
      return false;
    }
  }

  if (current.snapshot === null) {
    if (updates.snapshot !== undefined && updates.snapshot !== null) {
      return false;
    }
  } else {
    if (updates.snapshot !== undefined) {
      if (updates.snapshot === null || JSON.stringify(updates.snapshot) !== JSON.stringify(current.snapshot)) {
        return false;
      }
    }
    if (updates.batches !== undefined && JSON.stringify(updates.batches) !== JSON.stringify(current.batches)) {
      return false;
    }
  }

  const candidate: InitialSyncIntent = {
    ...current,
    status: updates.status !== undefined ? updates.status : current.status,
    batches: updates.batches !== undefined ? updates.batches : current.batches,
    expectedBatchCount: updates.expectedBatchCount !== undefined ? updates.expectedBatchCount : current.expectedBatchCount,
    userId: updates.userId !== jsonClone(current.userId) ? updates.userId : current.userId, // keep clean
    snapshot: updates.snapshot !== undefined ? updates.snapshot : current.snapshot,
  };

  const sanitizedCandidate = sanitizeInitialSyncIntent(candidate);
  if (!sanitizedCandidate) {
    return false;
  }

  return saveInitialSyncIntent(sanitizedCandidate);
}

function jsonClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

export function createInitialSyncSnapshot(): InitialSyncSnapshot | null {
  const current = loadInitialSyncIntent();
  if (!current) {
    return null;
  }
  if (current.snapshot !== null) {
    return null;
  }

  let rawState: any = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    rawState = JSON.parse(raw);
  } catch (e) {
    return null;
  }

  if (!rawState || typeof rawState !== "object") {
    return null;
  }

  if (!rawState.profile || typeof rawState.profile !== "object") {
    return null;
  }

  if (!Array.isArray(rawState.verses)) {
    return null;
  }

  const profileCopy = JSON.parse(JSON.stringify(rawState.profile));
  const versesCopy = JSON.parse(JSON.stringify(rawState.verses));

  const snapshot: InitialSyncSnapshot = {
    profile: profileCopy,
    verses: versesCopy,
    batches: JSON.parse(JSON.stringify(current.batches)),
    preparedAt: new Date().toISOString(),
  };

  const updatedIntent: InitialSyncIntent = {
    ...current,
    snapshot,
  };

  if (!sanitizeInitialSyncIntent(updatedIntent)) {
    return null;
  }

  try {
    localStorage.setItem(INITIAL_SYNC_STORAGE_KEY, JSON.stringify(updatedIntent));
    return snapshot;
  } catch (e) {
    return null;
  }
}

export function loadInitialSyncSnapshot(): InitialSyncSnapshot | null {
  const current = loadInitialSyncIntent();
  if (!current || !current.snapshot) {
    return null;
  }
  const sanitized = sanitizeInitialSyncIntent(current);
  return sanitized ? sanitized.snapshot : null;
}
