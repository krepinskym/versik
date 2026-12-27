import { Verse, UserProfile, VersikState, OutboxEvent, OutboxEventType } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const INTENT_STORAGE_KEY = "versik_initial_sync_v1";
export const CURRENT_VERSION = 3;

export type PersistenceSaveResultStatus = "success" | "conflict" | "error" | "no_web_locks" | "stale";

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
  invalidatePendingWrites(): void;
  getGeneration(): number;
  getStorageKey(): string;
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
  lastIncludedEventId: string | null;
}

export type InitialSyncStatus = "pending" | "in_progress" | "completed";

export interface InitialSyncIntent {
  secret: string;
  userId: string | null;
  fencingToken: string | null;
  createdAt: string;
  expectedBatchCount: number | null;
  batches: InitialSyncBatch[];
  status: InitialSyncStatus;
  snapshot: InitialSyncSnapshot | null;
}

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[4][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX_64_REGEX = /^[0-9a-f]{64}$/;

// Strict ISO 8601 regex: YYYY-MM-DDThh:mm:ss(.sss)?(Z|[+-]\d{2}:?\d{2})
const STRICT_ISO_REGEX = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/;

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
  const match = val.match(STRICT_ISO_REGEX);
  if (!match) return false;

  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  const hour = parseInt(match[4], 10);
  const minute = parseInt(match[5], 10);
  const second = parseInt(match[6], 10);
  const tz = match[8];

  // 1. Explicit Gregorian calendar validation
  if (month < 1 || month > 12) return false;

  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  const daysInMonth = [
    31,
    isLeapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (day < 1 || day > daysInMonth[month - 1]) return false;

  // 2. Validate time ranges
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;

  // 3. Strict timezone offset validation
  if (tz !== "Z") {
    const tzClean = tz.includes(":") ? tz : tz.slice(0, 3) + ":" + tz.slice(3);
    const tzMatch = tzClean.match(/^([+-])(\d{2}):(\d{2})$/);
    if (!tzMatch) return false;
    const tzHours = parseInt(tzMatch[2], 10);
    const tzMinutes = parseInt(tzMatch[3], 10);

    const totalMinutesOffset = tzHours * 60 + tzMinutes;
    if (totalMinutesOffset > 14 * 60) return false;
    if (tzMinutes > 59) return false;
  }

  return true;
}

function isNonNegativeNumber(val: unknown): boolean {
  return typeof val === "number" && !isNaN(val) && isFinite(val) && val >= 0;
}

function isPositiveInteger(val: unknown): boolean {
  return typeof val === "number" && !isNaN(val) && isFinite(val) && Number.isInteger(val) && val > 0;
}

function isMasteryLevel(val: unknown): boolean {
  return typeof val === "number" && !isNaN(val) && isFinite(val) && Number.isInteger(val) && val >= 1 && val <= 5;
}

/**
 * Strict Verse sanitization/validation
 */
function sanitizeVerseItem(item: unknown): Verse {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error("Invalid verse item: not an object");
  }
  const v = item as any;

  if (typeof v.id !== "string" || !v.id.trim()) {
    throw new Error("Verse missing or invalid id");
  }
  if (typeof v.reference !== "string" || !v.reference.trim()) {
    throw new Error("Verse missing or invalid reference");
  }
  if (typeof v.text !== "string" || !v.text.trim()) {
    throw new Error("Verse missing or invalid text");
  }
  if (typeof v.translation !== "string" || !v.translation.trim()) {
    throw new Error("Verse missing or invalid translation");
  }
  if (typeof v.category !== "string" || !v.category.trim()) {
    throw new Error("Verse missing or invalid category");
  }
  if (!isMasteryLevel(v.masteryLevel)) {
    throw new Error("Verse has invalid masteryLevel");
  }
  if (!isNonNegativeNumber(v.correctCount) || !Number.isInteger(v.correctCount)) {
    throw new Error("Verse has invalid correctCount");
  }
  if (!isNonNegativeNumber(v.mistakesCount) || !Number.isInteger(v.mistakesCount)) {
    throw new Error("Verse has invalid mistakesCount");
  }
  if (v.lastPracticedAt !== null && !isValidIsoDateStr(v.lastPracticedAt)) {
    throw new Error("Verse has invalid lastPracticedAt");
  }
  if (v.createdAt !== undefined && !isValidIsoDateStr(v.createdAt)) {
    throw new Error("Verse has invalid createdAt");
  }

  const allowedKeys = new Set(["id", "reference", "text", "translation", "category", "masteryLevel", "correctCount", "mistakesCount", "lastPracticedAt", "createdAt"]);
  for (const key of Object.keys(v)) {
    if (!allowedKeys.has(key)) {
      throw new Error(`Unexpected key in verse: ${key}`);
    }
  }

  return {
    id: v.id,
    reference: v.reference,
    text: v.text,
    translation: v.translation,
    category: v.category,
    masteryLevel: v.masteryLevel,
    correctCount: v.correctCount,
    mistakesCount: v.mistakesCount,
    lastPracticedAt: v.lastPracticedAt,
    ...(v.createdAt !== undefined ? { createdAt: v.createdAt } : {}),
  };
}

/**
 * Strict verses validation
 */
export function sanitizeVerses(raw: unknown): Verse[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid verses format: expected array");
  }

  const sanitized: Verse[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    const verse = sanitizeVerseItem(item);
    if (seenIds.has(verse.id)) {
      throw new Error(`Duplicate verse ID found: ${verse.id}`);
    }
    seenIds.add(verse.id);
    sanitized.push(verse);
  }

  return sanitized;
}

/**
 * Strict Profile validation and sanitization
 */
export function sanitizeProfile(raw: unknown): UserProfile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid profile: not an object");
  }

  const p = raw as Partial<UserProfile>;

  if (!isNonNegativeNumber(p.hearts) || !Number.isInteger(p.hearts) || p.hearts > 5) {
    throw new Error("Profile has invalid hearts");
  }
  if (!isNonNegativeNumber(p.maxHearts) || !Number.isInteger(p.maxHearts) || p.maxHearts !== 5) {
    throw new Error("Profile has invalid maxHearts");
  }
  if (!isNonNegativeNumber(p.xp) || !Number.isInteger(p.xp)) {
    throw new Error("Profile has invalid xp");
  }
  if (!isNonNegativeNumber(p.streak) || !Number.isInteger(p.streak)) {
    throw new Error("Profile has invalid streak");
  }
  if (!isNonNegativeNumber(p.maxStreak) || !Number.isInteger(p.maxStreak) || p.maxStreak < p.streak) {
    throw new Error("Profile has invalid maxStreak");
  }

  if (p.lastActiveDate !== null && !isValidDateStr(p.lastActiveDate)) {
    throw new Error("Profile has invalid lastActiveDate");
  }
  if (p.lastHeartRefillAt !== null && !isValidIsoDateStr(p.lastHeartRefillAt)) {
    throw new Error("Profile has invalid lastHeartRefillAt");
  }
  if (!isValidIsoDateStr(p.updatedAt)) {
    throw new Error("Profile has invalid updatedAt");
  }

  if (!p.dailyActivity || typeof p.dailyActivity !== "object" || Array.isArray(p.dailyActivity)) {
    throw new Error("Profile dailyActivity is missing or invalid");
  }

  const dailyActivity: Record<string, any> = {};
  for (const [dateKey, val] of Object.entries(p.dailyActivity)) {
    if (!isValidDateStr(dateKey)) {
      throw new Error(`Invalid dailyActivity date key: ${dateKey}`);
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) {
      throw new Error(`Invalid dailyActivity item for date: ${dateKey}`);
    }
    const item = val as any;
    if (item.date !== dateKey || !isValidDateStr(item.date)) {
      throw new Error(`Invalid dailyActivity item date property for key: ${dateKey}`);
    }
    if (!isNonNegativeNumber(item.practicesCount) || !Number.isInteger(item.practicesCount)) {
      throw new Error("Invalid dailyActivity practicesCount");
    }
    if (!isNonNegativeNumber(item.correctCount) || !Number.isInteger(item.correctCount)) {
      throw new Error("Invalid dailyActivity correctCount");
    }
    if (!isNonNegativeNumber(item.mistakesCount) || !Number.isInteger(item.mistakesCount)) {
      throw new Error("Invalid dailyActivity mistakesCount");
    }
    if (!isNonNegativeNumber(item.xpEarned) || !Number.isInteger(item.xpEarned)) {
      throw new Error("Invalid dailyActivity xpEarned");
    }

    const allowedDailyKeys = new Set(["date", "practicesCount", "correctCount", "mistakesCount", "xpEarned"]);
    for (const dk of Object.keys(item)) {
      if (!allowedDailyKeys.has(dk)) {
        throw new Error(`Unexpected key in dailyActivity item: ${dk}`);
      }
    }

    dailyActivity[dateKey] = {
      date: item.date,
      practicesCount: item.practicesCount,
      correctCount: item.correctCount,
      mistakesCount: item.mistakesCount,
      xpEarned: item.xpEarned,
    };
  }

  if (!p.gameModeStats || typeof p.gameModeStats !== "object" || Array.isArray(p.gameModeStats)) {
    throw new Error("Profile gameModeStats is missing or invalid");
  }
  const gm = p.gameModeStats as any;
  if (!isNonNegativeNumber(gm.order) || !Number.isInteger(gm.order) ||
      !isNonNegativeNumber(gm.blanks) || !Number.isInteger(gm.blanks) ||
      !isNonNegativeNumber(gm.quiz) || !Number.isInteger(gm.quiz) ||
      !isNonNegativeNumber(gm.vanishing) || !Number.isInteger(gm.vanishing)) {
    throw new Error("Profile gameModeStats contains invalid values");
  }

  const allowedGmKeys = new Set(["order", "blanks", "quiz", "vanishing"]);
  for (const gk of Object.keys(gm)) {
    if (!allowedGmKeys.has(gk)) {
      throw new Error(`Unexpected key in gameModeStats: ${gk}`);
    }
  }

  const gameModeStats = {
    order: gm.order,
    blanks: gm.blanks,
    quiz: gm.quiz,
    vanishing: gm.vanishing,
  };

  const allowedProfileKeys = new Set(["hearts", "maxHearts", "xp", "streak", "maxStreak", "lastActiveDate", "lastHeartRefillAt", "updatedAt", "dailyActivity", "gameModeStats"]);
  for (const pk of Object.keys(p)) {
    if (!allowedProfileKeys.has(pk)) {
      throw new Error(`Unexpected key in profile: ${pk}`);
    }
  }

  return {
    hearts: p.hearts,
    maxHearts: p.maxHearts,
    xp: p.xp,
    streak: p.streak,
    maxStreak: p.maxStreak,
    lastActiveDate: p.lastActiveDate,
    lastHeartRefillAt: p.lastHeartRefillAt,
    updatedAt: p.updatedAt,
    dailyActivity,
    gameModeStats,
  };
}

/**
 * Strict Outbox validation per event_type payload
 */
function sanitizeOutboxPayload(eventType: OutboxEventType, payload: unknown): Record<string, any> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(`Payload for ${eventType} must be an object`);
  }
  const p = payload as any;

  switch (eventType) {
    case "STREAK_TOUCHED": {
      if (!isNonNegativeNumber(p.streak) || !Number.isInteger(p.streak)) throw new Error("STREAK_TOUCHED invalid streak");
      if (!isNonNegativeNumber(p.maxStreak) || !Number.isInteger(p.maxStreak)) throw new Error("STREAK_TOUCHED invalid maxStreak");
      if (p.maxStreak < p.streak) throw new Error("STREAK_TOUCHED maxStreak cannot be less than streak");
      if (!isValidDateStr(p.lastActiveDate)) throw new Error("STREAK_TOUCHED invalid lastActiveDate");
      if (Object.keys(p).length !== 3) throw new Error("STREAK_TOUCHED unexpected payload keys");
      return { streak: p.streak, maxStreak: p.maxStreak, lastActiveDate: p.lastActiveDate };
    }
    case "VERSE_CREATED": {
      const verse = sanitizeVerseItem(p.verse);
      if (Object.keys(p).length !== 1) throw new Error("VERSE_CREATED unexpected payload keys");
      return { verse };
    }
    case "VERSE_UPDATED": {
      if (typeof p.id !== "string" || !p.id.trim()) throw new Error("VERSE_UPDATED invalid id");
      if (!p.updates || typeof p.updates !== "object" || Array.isArray(p.updates)) throw new Error("VERSE_UPDATED invalid updates");
      
      const updateKeys = Object.keys(p.updates);
      if (updateKeys.length === 0) throw new Error("VERSE_UPDATED updates cannot be empty");
      if ("id" in p.updates) throw new Error("VERSE_UPDATED cannot change verse id");

      const allowedUpdateKeys = new Set(["reference", "text", "translation", "category", "masteryLevel", "correctCount", "mistakesCount", "lastPracticedAt", "createdAt"]);
      const updates: Partial<Verse> = {};
      for (const [uk, uv] of Object.entries(p.updates)) {
        if (!allowedUpdateKeys.has(uk)) throw new Error(`VERSE_UPDATED unexpected update key: ${uk}`);
        if ((uk === "reference" || uk === "text" || uk === "translation" || uk === "category") && (typeof uv !== "string" || !uv.trim())) throw new Error(`VERSE_UPDATED invalid update ${uk}`);
        if (uk === "masteryLevel" && !isMasteryLevel(uv)) throw new Error("VERSE_UPDATED invalid update masteryLevel");
        if ((uk === "correctCount" || uk === "mistakesCount") && (!isNonNegativeNumber(uv) || !Number.isInteger(uv))) throw new Error(`VERSE_UPDATED invalid update ${uk}`);
        if (uk === "lastPracticedAt" && uv !== null && !isValidIsoDateStr(uv)) throw new Error("VERSE_UPDATED invalid update lastPracticedAt");
        if (uk === "createdAt" && uv !== undefined && !isValidIsoDateStr(uv)) throw new Error("VERSE_UPDATED invalid update createdAt");
        (updates as any)[uk] = uv;
      }

      if (Object.keys(p).length !== 2) throw new Error("VERSE_UPDATED unexpected payload keys");
      return { id: p.id, updates };
    }
    case "VERSE_DELETED": {
      if (typeof p.id !== "string" || !p.id.trim()) throw new Error("VERSE_DELETED invalid id");
      if (Object.keys(p).length !== 1) throw new Error("VERSE_DELETED unexpected payload keys");
      return { id: p.id };
    }
    case "HEART_USED": {
      if (!isNonNegativeNumber(p.hearts) || !Number.isInteger(p.hearts)) throw new Error("HEART_USED invalid hearts");
      if (Object.keys(p).length !== 1) throw new Error("HEART_USED unexpected payload keys");
      return { hearts: p.hearts };
    }
    case "HEARTS_REFILLED": {
      if (!isNonNegativeNumber(p.hearts) || !Number.isInteger(p.hearts)) throw new Error("HEARTS_REFILLED invalid hearts");
      if (Object.keys(p).length !== 1) throw new Error("HEARTS_REFILLED unexpected payload keys");
      return { hearts: p.hearts };
    }
    case "XP_ADDED": {
      if (!isPositiveInteger(p.amount)) throw new Error("XP_ADDED invalid amount");
      if (!isNonNegativeNumber(p.totalXp) || !Number.isInteger(p.totalXp)) throw new Error("XP_ADDED invalid totalXp");
      if (Object.keys(p).length !== 2) throw new Error("XP_ADDED unexpected payload keys");
      return { amount: p.amount, totalXp: p.totalXp };
    }
    case "PRACTICE_RECORDED": {
      if (typeof p.verseId !== "string" || !p.verseId.trim()) throw new Error("PRACTICE_RECORDED invalid verseId");
      if (typeof p.isCorrect !== "boolean") throw new Error("PRACTICE_RECORDED invalid isCorrect");
      if (!isNonNegativeNumber(p.xpEarned) || !Number.isInteger(p.xpEarned)) throw new Error("PRACTICE_RECORDED invalid xpEarned");
      const validGameModes = ["order", "blanks", "quiz", "vanishing"];
      if (typeof p.gameMode !== "string" || !validGameModes.includes(p.gameMode)) throw new Error("PRACTICE_RECORDED invalid gameMode");
      if (!isMasteryLevel(p.masteryLevel)) throw new Error("PRACTICE_RECORDED invalid masteryLevel");
      if (Object.keys(p).length !== 5) throw new Error("PRACTICE_RECORDED unexpected payload keys");
      return {
        verseId: p.verseId,
        isCorrect: p.isCorrect,
        xpEarned: p.xpEarned,
        gameMode: p.gameMode,
        masteryLevel: p.masteryLevel,
      };
    }
    case "VANISHING_RECORDED": {
      if (typeof p.verseId !== "string" || !p.verseId.trim()) throw new Error("VANISHING_RECORDED invalid verseId");
      if (!isNonNegativeNumber(p.score)) throw new Error("VANISHING_RECORDED invalid score");
      if (!isNonNegativeNumber(p.xpEarned) || !Number.isInteger(p.xpEarned)) throw new Error("VANISHING_RECORDED invalid xpEarned");
      if (!isMasteryLevel(p.masteryLevel)) throw new Error("VANISHING_RECORDED invalid masteryLevel");
      if (Object.keys(p).length !== 4) throw new Error("VANISHING_RECORDED unexpected payload keys");
      return {
        verseId: p.verseId,
        score: p.score,
        xpEarned: p.xpEarned,
        masteryLevel: p.masteryLevel,
      };
    }
    case "STATE_RESET": {
      if (Object.keys(p).length !== 0) throw new Error("STATE_RESET payload must be empty");
      return {};
    }
    default:
      throw new Error(`Unknown event type: ${eventType}`);
  }
}

/**
 * Strict outbox validation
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
  const seenEventIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid outbox item: not an object");
    }
    const e = item as any;

    if (typeof e.event_id !== "string" || !UUID_REGEX.test(e.event_id)) {
      throw new Error("Outbox event missing or invalid event_id UUID");
    }
    const eventId = e.event_id;
    if (seenEventIds.has(eventId)) {
      throw new Error(`Duplicate outbox event_id found: ${eventId}`);
    }
    seenEventIds.add(eventId);

    if (typeof e.event_type !== "string" || !validTypes.includes(e.event_type as OutboxEventType)) {
      throw new Error(`Unknown or invalid event_type: ${e.event_type}`);
    }
    if (!isValidIsoDateStr(e.created_at)) {
      throw new Error("Outbox event has invalid created_at ISO datetime");
    }
    if (!validStatuses.includes(e.status)) {
      throw new Error(`Unknown outbox status: ${e.status}`);
    }

    let status = e.status;
    if (status === "processing") {
      status = "pending";
    }

    const payload = sanitizeOutboxPayload(e.event_type as OutboxEventType, e.payload);

    const allowedOutboxKeys = new Set(["event_id", "event_type", "created_at", "payload", "status"]);
    for (const ok of Object.keys(e)) {
      if (!allowedOutboxKeys.has(ok)) {
        throw new Error(`Unexpected key in outbox event: ${ok}`);
      }
    }

    sanitized.push({
      event_id: eventId,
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
  storageKey: string = STORAGE_KEY,
  initialBaseline: string | null = null,
  initialState: PersistenceSessionState = "uninitialized"
): PersistenceSession {
  if (typeof storageKey !== "string" || !storageKey.trim()) {
    throw new TypeError("PersistenceSession requires a non-empty storageKey string");
  }
  let sessionState: PersistenceSessionState = initialState;
  let lastConfirmedJson: string | null = initialBaseline;
  let blocked = false;
  let generation = 0;
  const boundStorageKey = storageKey;

  const init = () => {
    if (sessionState !== "uninitialized") return;
    try {
      const raw = localStorage.getItem(boundStorageKey);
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
    invalidatePendingWrites() {
      generation++;
    },
    getGeneration() {
      init();
      return generation;
    },
    getStorageKey() {
      return boundStorageKey;
    },
  };
}

/**
 * Loads local state and session with strict version 3 and strict sanitization.
 * If any validation fails, preserves raw content and returns error status with blocked session.
 */
export function loadLocalStateWithSession(storageKey: string = STORAGE_KEY): LocalStateLoadResult {
  let raw: string | null = null;
  const fallbackState: VersikState = {
    profile: { ...DEFAULT_PROFILE },
    verses: [...DEFAULT_VERSES],
    outbox: [],
    version: CURRENT_VERSION,
  };

  try {
    raw = localStorage.getItem(storageKey);
    if (raw === null) {
      const session = createPersistenceSession(storageKey, null, "ready");
      return { state: fallbackState, session, status: "ready" };
    }

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      const session = createPersistenceSession(storageKey, raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
    }

    if (!parsed || typeof parsed !== "object") {
      const session = createPersistenceSession(storageKey, raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
    }

    if (parsed.version === 2) {
      const v2AllowedRootKeys = new Set(["version", "profile", "verses"]);
      for (const rootKey of Object.keys(parsed)) {
        if (!v2AllowedRootKeys.has(rootKey)) {
          const session = createPersistenceSession(storageKey, raw, "error");
          session.block();
          return { state: fallbackState, session, status: "error" };
        }
      }

      let profile: UserProfile;
      let verses: Verse[];
      let outbox: OutboxEvent[];
      try {
        profile = sanitizeProfile(parsed.profile);
        verses = sanitizeVerses(parsed.verses);
        outbox = sanitizeOutbox([]);
      } catch {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      const migratedState: VersikState = {
        version: CURRENT_VERSION,
        profile,
        verses,
        outbox,
      };

      let migratedJson: string;
      try {
        migratedJson = JSON.stringify(migratedState);
      } catch {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      let currentRawBeforeWrite: string | null = null;
      try {
        currentRawBeforeWrite = localStorage.getItem(storageKey);
      } catch {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      if (currentRawBeforeWrite !== raw) {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      try {
        localStorage.setItem(storageKey, migratedJson);
      } catch {
        let verifyAfterSet: string | null = null;
        try {
          verifyAfterSet = localStorage.getItem(storageKey);
        } catch {
          const session = createPersistenceSession(storageKey, raw, "error");
          session.block();
          return { state: fallbackState, session, status: "error" };
        }

        if (verifyAfterSet === raw || verifyAfterSet === migratedJson) {
          if (verifyAfterSet === migratedJson) {
            const session = createPersistenceSession(storageKey, migratedJson, "ready");
            return { state: migratedState, session, status: "ready" };
          }
        }
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      let verifyJson: string | null = null;
      try {
        verifyJson = localStorage.getItem(storageKey);
      } catch {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      if (verifyJson !== migratedJson) {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }

      const session = createPersistenceSession(storageKey, migratedJson, "ready");
      return { state: migratedState, session, status: "ready" };
    }

    if (parsed.version !== CURRENT_VERSION) {
      const session = createPersistenceSession(storageKey, raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
    }

    const allowedRootKeys = new Set(["version", "profile", "verses", "outbox"]);
    for (const rootKey of Object.keys(parsed)) {
      if (!allowedRootKeys.has(rootKey)) {
        const session = createPersistenceSession(storageKey, raw, "error");
        session.block();
        return { state: fallbackState, session, status: "error" };
      }
    }

    const profile = sanitizeProfile(parsed.profile);
    const verses = sanitizeVerses(parsed.verses);
    const outbox = sanitizeOutbox(parsed.outbox);

    const state: VersikState = {
      profile,
      verses,
      outbox,
      version: CURRENT_VERSION,
    };

    const session = createPersistenceSession(storageKey, raw, "ready");
    return { state, session, status: "ready" };
  } catch {
    const session = createPersistenceSession(storageKey, raw, "error");
    session.block();
    return { state: fallbackState, session, status: "error" };
  }
}

// FIFO Queue for safe persistence writes
let queueTail: Promise<any> = Promise.resolve();

/**
 * Waits for completion of all writes already enqueued in queueTail.
 */
export async function flushPersistenceQueue(): Promise<void> {
  const currentTail = queueTail;
  try {
    await currentTail;
  } catch {
    // Ignore errors from previous queue promises so flushing completes safely
  }
}

/**
 * Safely replaces local state with FIFO queue, Web Locks, and baseline OCC verification.
 */
export function replaceLocalStateSafe(
  newState: VersikState,
  session: PersistenceSession,
  expectedBaseline: string | null
): Promise<PersistenceSaveResult> {
  const capturedGeneration = session.getGeneration();

  const task = async (): Promise<PersistenceSaveResult> => {
    const fail = (status: PersistenceSaveResultStatus): PersistenceSaveResult => {
      session.block();
      return { status };
    };

    if (session.getGeneration() !== capturedGeneration) {
      return { status: "stale" };
    }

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
      newJson = JSON.stringify({ ...newState, version: CURRENT_VERSION });
    } catch {
      return fail("error");
    }

    try {
      return await navigator.locks.request(
        "versik_state_write",
        { mode: "exclusive" },
        async () => {
          if (session.getGeneration() !== capturedGeneration) {
            return { status: "stale" };
          }

          if (session.isBlocked()) {
            return fail("error");
          }

          let currentJson: string | null = null;
          try {
            currentJson = localStorage.getItem(session.getStorageKey());
          } catch {
            return fail("error");
          }

          const sessionLastJson = session.getLastConfirmedJson();

          if (expectedBaseline === null) {
            if (currentJson !== null || sessionLastJson !== null) {
              return { status: "conflict" };
            }
          } else {
            if (currentJson !== expectedBaseline || sessionLastJson !== expectedBaseline) {
              return { status: "conflict" };
            }
          }

          try {
            localStorage.setItem(session.getStorageKey(), newJson);
          } catch (err) {
            let verifyJson: string | null = null;
            try {
              verifyJson = localStorage.getItem(session.getStorageKey());
            } catch {
              return fail("error");
            }

            if (verifyJson === newJson) {
              session.setLastConfirmedJson(newJson);
              return { status: "success" };
            }

            if (verifyJson === expectedBaseline || (expectedBaseline === null && verifyJson === null)) {
              return fail("error");
            }

            return { status: "conflict" };
          }

          let verifyJson: string | null = null;
          try {
            verifyJson = localStorage.getItem(session.getStorageKey());
          } catch {
            return fail("error");
          }

          if (verifyJson !== newJson) {
            if (verifyJson === expectedBaseline || (expectedBaseline === null && verifyJson === null)) {
              return fail("error");
            }
            return { status: "conflict" };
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
 * Safely saves state with FIFO queue, Web Locks, and OCC.
 */
export function saveLocalStateSafe(
  state: VersikState,
  session: PersistenceSession
): Promise<PersistenceSaveResult> {
  const capturedGeneration = session.getGeneration();

  const task = async (): Promise<PersistenceSaveResult> => {
    const fail = (status: PersistenceSaveResultStatus): PersistenceSaveResult => {
      session.block();
      return { status };
    };

    if (session.getGeneration() !== capturedGeneration) {
      return { status: "stale" };
    }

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
          if (session.getGeneration() !== capturedGeneration) {
            return { status: "stale" };
          }

          if (session.isBlocked()) {
            return fail("error");
          }

          let currentJson: string | null = null;
          try {
            currentJson = localStorage.getItem(session.getStorageKey());
          } catch {
            return fail("error");
          }

          const sessionLastJson = session.getLastConfirmedJson();

          if (currentJson !== sessionLastJson) {
            return fail("conflict");
          }

          try {
            localStorage.setItem(session.getStorageKey(), newJson);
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
 * Strict validation for InitialSyncBatch array:
 * - raw must be an array (empty [] is allowed)
 * - each batch must contain at least 1 and at most 100 verseIds
 * - batchId must be valid UUID and unique
 * - verseIds must be non-empty strings, unique within batch and globally across all batches
 */
function sanitizeInitialBatches(raw: unknown): InitialSyncBatch[] {
  if (!Array.isArray(raw)) {
    throw new Error("Invalid batches format: expected array");
  }
  const sanitized: InitialSyncBatch[] = [];
  const seenBatchIds = new Set<string>();
  const globalSeenVerseIds = new Set<string>();

  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid batch item: not an object");
    }
    const b = item as any;
    if (typeof b.batchId !== "string" || !UUID_REGEX.test(b.batchId)) {
      throw new Error("Batch missing or invalid batchId UUID");
    }
    const batchId = b.batchId;
    if (seenBatchIds.has(batchId)) {
      throw new Error(`Duplicate batchId: ${batchId}`);
    }
    seenBatchIds.add(batchId);

    if (!Array.isArray(b.verseIds)) {
      throw new Error("Batch verseIds must be an array");
    }
    if (b.verseIds.length < 1 || b.verseIds.length > 100) {
      throw new Error("Batch verseIds must contain between 1 and 100 items");
    }

    const verseIds: string[] = [];
    const seenVerseIdsInBatch = new Set<string>();
    for (const vid of b.verseIds) {
      if (typeof vid !== "string" || !vid.trim()) {
        throw new Error("Invalid non-empty verseId in batch");
      }
      const trimmedVid = vid.trim();
      if (seenVerseIdsInBatch.has(trimmedVid)) {
        throw new Error(`Duplicate verseId within same batch: ${trimmedVid}`);
      }
      if (globalSeenVerseIds.has(trimmedVid)) {
        throw new Error(`Duplicate verseId across multiple batches: ${trimmedVid}`);
      }
      seenVerseIdsInBatch.add(trimmedVid);
      globalSeenVerseIds.add(trimmedVid);
      verseIds.push(trimmedVid);
    }

    sanitized.push({
      batchId,
      verseIds,
    });
  }

  return sanitized;
}

/**
 * Strict validation for InitialSyncSnapshot ensuring exact 1-to-1 mapping with batches
 */
function sanitizeInitialSnapshot(raw: unknown): InitialSyncSnapshot {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid snapshot format: not an object");
  }
  const s = raw as any;
  const profile = sanitizeProfile(s.profile);
  const verses = sanitizeVerses(s.verses);
  
  if (!Array.isArray(s.batches)) {
    throw new Error("Invalid snapshot batches format: expected array");
  }
  const batches = sanitizeInitialBatches(s.batches);

  if (!isValidIsoDateStr(s.preparedAt)) {
    throw new Error("Invalid snapshot preparedAt ISO datetime");
  }

  const verseMap = new Map<string, Verse>();
  for (const v of verses) {
    verseMap.set(v.id, v);
  }

  const assignedVerseIds = new Set<string>();
  for (const batch of batches) {
    for (const vid of batch.verseIds) {
      if (!verseMap.has(vid)) {
        throw new Error(`Batch references non-existent verse ID: ${vid}`);
      }
      if (assignedVerseIds.has(vid)) {
        throw new Error(`Verse ID ${vid} is assigned to more than one batch`);
      }
      assignedVerseIds.add(vid);
    }
  }

  if (assignedVerseIds.size !== verses.length) {
    throw new Error("Some verses in snapshot were omitted from batches");
  }

  if (s.lastIncludedEventId !== null &&
      (typeof s.lastIncludedEventId !== "string" || !UUID_REGEX.test(s.lastIncludedEventId))) {
    throw new Error("Invalid lastIncludedEventId");
  }

  const lastIncludedEventId: string | null = s.lastIncludedEventId;

  return {
    profile,
    verses,
    batches,
    preparedAt: s.preparedAt,
    lastIncludedEventId,
  };
}

/**
 * Helper to check if two batch arrays are identical in batchId, verseIds, and order
 */
function areBatchesEqual(b1: InitialSyncBatch[], b2: InitialSyncBatch[]): boolean {
  if (b1.length !== b2.length) return false;
  for (let i = 0; i < b1.length; i++) {
    if (b1[i].batchId !== b2[i].batchId) return false;
    if (b1[i].verseIds.length !== b2[i].verseIds.length) return false;
    for (let j = 0; j < b1[i].verseIds.length; j++) {
      if (b1[i].verseIds[j] !== b2[i].verseIds[j]) return false;
    }
  }
  return true;
}

/**
 * Strict Initial Sync Intent loading.
 * Distinguishes missing intent from corrupted intent. Returns null on corruption and never overwrites.
 * Verifies consistency of expectedBatchCount and snapshot batches matching intent batches.
 */
export function loadInitialSyncIntent(): InitialSyncIntent | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(INTENT_STORAGE_KEY);
    if (raw === null) return null;

    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    if (typeof parsed.secret !== "string" || !HEX_64_REGEX.test(parsed.secret)) {
      return null;
    }

    if (parsed.userId !== null && (typeof parsed.userId !== "string" || !UUID_REGEX.test(parsed.userId))) {
      return null;
    }

    let fencingToken: string | null = null;
    if (parsed.fencingToken !== null && parsed.fencingToken !== undefined) {
      if (typeof parsed.fencingToken !== "string" || !UUID_REGEX.test(parsed.fencingToken)) {
        return null;
      }
      fencingToken = parsed.fencingToken;
    }

    if (!isValidIsoDateStr(parsed.createdAt)) {
      return null;
    }

    const validStatuses: InitialSyncStatus[] = ["pending", "in_progress", "completed"];
    if (typeof parsed.status !== "string" || !validStatuses.includes(parsed.status)) {
      return null;
    }

    if (parsed.expectedBatchCount !== null) {
      if (!isNonNegativeNumber(parsed.expectedBatchCount) || !Number.isInteger(parsed.expectedBatchCount) || parsed.expectedBatchCount > 1000) {
        return null;
      }
    }

    let batches: InitialSyncBatch[] = [];
    try {
      batches = sanitizeInitialBatches(parsed.batches);
    } catch {
      return null;
    }

    if (parsed.expectedBatchCount !== null && parsed.expectedBatchCount !== batches.length) {
      return null;
    }

    let snapshot: InitialSyncSnapshot | null = null;
    if (parsed.snapshot !== null && parsed.snapshot !== undefined) {
      try {
        snapshot = sanitizeInitialSnapshot(parsed.snapshot);
        if (!areBatchesEqual(snapshot.batches, batches)) {
          return null;
        }
      } catch {
        return null;
      }
    }

    const allowedIntentKeys = new Set(["secret", "userId", "fencingToken", "createdAt", "expectedBatchCount", "batches", "status", "snapshot"]);
    for (const ik of Object.keys(parsed)) {
      if (!allowedIntentKeys.has(ik)) {
        return null;
      }
    }

    return {
      secret: parsed.secret,
      userId: parsed.userId,
      fencingToken,
      createdAt: parsed.createdAt,
      expectedBatchCount: parsed.expectedBatchCount,
      batches,
      status: parsed.status,
      snapshot,
    };
  } catch {
    return null;
  }
}

/**
 * Strict creation of Initial Sync Intent with Web Lock protection and crypto.getRandomValues().
 */
export async function createInitialSyncIntent(): Promise<InitialSyncIntent | null> {
  const performCreation = async (): Promise<InitialSyncIntent | null> => {
    try {
      const raw = localStorage.getItem(INTENT_STORAGE_KEY);
      if (raw !== null) {
        const existing = loadInitialSyncIntent();
        if (existing !== null) {
          return existing;
        }
        return null;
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
        fencingToken: null,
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

  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return null;
  }

  try {
    return await navigator.locks.request(
      "versik_intent_lock",
      { mode: "exclusive" },
      async () => {
        return await performCreation();
      }
    );
  } catch {
    return null;
  }
}

/**
 * Save Initial Sync Snapshot into existing InitialSyncIntent with Web Lock protection.
 */
export async function saveInitialSyncSnapshot(state: VersikState): Promise<InitialSyncIntent | null> {
  const performSave = async (): Promise<InitialSyncIntent | null> => {
    try {
      const intent = loadInitialSyncIntent();
      if (!intent) {
        return null;
      }

      if (intent.snapshot !== null) {
        return intent;
      }

      if (!Array.isArray(state.outbox)) {
        return null;
      }

      let lastIncludedEventId: string | null = null;
      if (state.outbox.length > 0) {
        const lastEvent = state.outbox[state.outbox.length - 1];
        if (!lastEvent || typeof lastEvent.event_id !== "string" || !UUID_REGEX.test(lastEvent.event_id)) {
          return null;
        }
        lastIncludedEventId = lastEvent.event_id;
      }

      const profileCopy = sanitizeProfile(state.profile);
      const versesCopy = sanitizeVerses(state.verses);

      const batches: InitialSyncBatch[] = [];
      for (let i = 0; i < versesCopy.length; i += 100) {
        const chunk = versesCopy.slice(i, i + 100);
        const verseIds = chunk.map((v) => v.id);

        if (typeof window === "undefined" || !window.crypto || typeof window.crypto.randomUUID !== "function") {
          return null;
        }

        batches.push({
          batchId: window.crypto.randomUUID(),
          verseIds,
        });
      }

      const snapshot: InitialSyncSnapshot = {
        profile: profileCopy,
        verses: versesCopy,
        batches,
        preparedAt: new Date().toISOString(),
        lastIncludedEventId,
      };

      const updatedIntent: InitialSyncIntent = {
        ...intent,
        batches,
        expectedBatchCount: batches.length,
        snapshot,
      };

      localStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(updatedIntent));

      const verified = loadInitialSyncIntent();
      if (!verified || !verified.snapshot || verified.expectedBatchCount !== batches.length || verified.batches.length !== batches.length) {
        return null;
      }

      return verified;
    } catch {
      return null;
    }
  };

  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return null;
  }

  try {
    return await navigator.locks.request(
      "versik_intent_lock",
      { mode: "exclusive" },
      async () => {
        return await performSave();
      }
    );
  } catch {
    return null;
  }
}

/**
 * Save Initial Sync Lock (userId and fencing token) into existing InitialSyncIntent with Web Lock protection.
 */
export async function saveInitialSyncLock(
  userId: string,
  fencingToken: string
): Promise<InitialSyncIntent | null> {
  const performLockSave = async (): Promise<InitialSyncIntent | null> => {
    try {
      if (typeof userId !== "string" || !UUID_REGEX.test(userId) ||
          typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
        return null;
      }

      const intent = loadInitialSyncIntent();
      if (!intent) {
        return null;
      }

      if (!intent.snapshot) {
        return null;
      }

      if (intent.expectedBatchCount === null || intent.expectedBatchCount !== intent.batches.length) {
        return null;
      }

      if (!areBatchesEqual(intent.snapshot.batches, intent.batches)) {
        return null;
      }

      if (intent.status === "completed") {
        return null;
      }

      if (intent.userId !== null && intent.userId !== userId) {
        return null;
      }

      const origSecret = intent.secret;
      const origUserId = intent.userId;
      const origCreatedAt = intent.createdAt;
      const origExpectedBatchCount = intent.expectedBatchCount;
      const origBatches = intent.batches;
      const origSnapshotJson = JSON.stringify(intent.snapshot);

      const targetUserId = origUserId === null ? userId : origUserId;

      const updatedIntent: InitialSyncIntent = {
        ...intent,
        userId: targetUserId,
        fencingToken,
        status: "in_progress",
      };

      localStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(updatedIntent));

      const verified = loadInitialSyncIntent();
      if (!verified ||
          verified.createdAt !== origCreatedAt ||
          verified.secret !== origSecret ||
          verified.userId !== targetUserId ||
          verified.fencingToken !== fencingToken ||
          verified.status !== "in_progress" ||
          verified.expectedBatchCount !== origExpectedBatchCount ||
          !areBatchesEqual(verified.batches, origBatches) ||
          !verified.snapshot ||
          JSON.stringify(verified.snapshot) !== origSnapshotJson) {
        return null;
      }

      return verified;
    } catch {
      return null;
    }
  };

  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return null;
  }

  try {
    return await navigator.locks.request(
      "versik_intent_lock",
      { mode: "exclusive" },
      async () => {
        return await performLockSave();
      }
    );
  } catch {
    return null;
  }
}

/**
 * Mark Initial Sync as completed into existing InitialSyncIntent with Web Lock protection.
 */
export async function markInitialSyncCompleted(
  userId: string,
  fencingToken: string
): Promise<InitialSyncIntent | null> {
  const performComplete = async (): Promise<InitialSyncIntent | null> => {
    try {
      if (typeof userId !== "string" || !UUID_REGEX.test(userId) ||
          typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
        return null;
      }

      const intent = loadInitialSyncIntent();
      if (!intent) {
        return null;
      }

      if (intent.userId !== userId) {
        return null;
      }

      if (intent.fencingToken !== fencingToken) {
        return null;
      }

      if (intent.status !== "in_progress") {
        return null;
      }

      if (!intent.snapshot) {
        return null;
      }

      if (intent.expectedBatchCount === null || intent.expectedBatchCount !== intent.batches.length) {
        return null;
      }

      if (!areBatchesEqual(intent.snapshot.batches, intent.batches)) {
        return null;
      }

      const origSecret = intent.secret;
      const origUserId = intent.userId;
      const origCreatedAt = intent.createdAt;
      const origExpectedBatchCount = intent.expectedBatchCount;
      const origBatches = intent.batches;
      const origSnapshotJson = JSON.stringify(intent.snapshot);

      const updatedIntent: InitialSyncIntent = {
        ...intent,
        status: "completed",
      };

      localStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(updatedIntent));

      const verified = loadInitialSyncIntent();
      if (!verified ||
          verified.createdAt !== origCreatedAt ||
          verified.secret !== origSecret ||
          verified.userId !== origUserId ||
          verified.fencingToken !== fencingToken ||
          verified.status !== "completed" ||
          verified.expectedBatchCount !== origExpectedBatchCount ||
          !areBatchesEqual(verified.batches, origBatches) ||
          !verified.snapshot ||
          JSON.stringify(verified.snapshot) !== origSnapshotJson) {
        return null;
      }

      return verified;
    } catch {
      return null;
    }
  };

  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return null;
  }

  try {
    return await navigator.locks.request(
      "versik_intent_lock",
      { mode: "exclusive" },
      async () => {
        return await performComplete();
      }
    );
  } catch {
    return null;
  }
}

/**
 * Run operation under initial sync restore lock.
 */
export async function runWithInitialSyncRestoreLock<T>(
  operation: () => Promise<T>
): Promise<{ status: "safe"; result: T } | { status: "blocked" } | { status: "error" }> {
  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    return { status: "error" };
  }

  try {
    return await navigator.locks.request(
      "versik_intent_lock",
      { mode: "exclusive" },
      async () => {
        try {
          const raw = localStorage.getItem(INTENT_STORAGE_KEY);
          if (raw === null) {
            const result = await operation();
            return { status: "safe", result };
          }

          const intent = loadInitialSyncIntent();
          if (intent === null) {
            return { status: "error" };
          }

          if (intent.status === "completed") {
            const result = await operation();
            return { status: "safe", result };
          }

          return { status: "blocked" };
        } catch {
          return { status: "error" };
        }
      }
    );
  } catch {
    return { status: "error" };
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

/**
 * Creates a validated JSON backup string of the complete VersikState.
 * Validates the state structure, version, and content using strict sanitizers,
 * but exports the original values unmodified upon successful validation.
 */
export function exportVersikStateJson(state: VersikState): string {
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    throw new Error("Invalid state: expected object");
  }

  const allowedRootKeys = new Set(["version", "profile", "verses", "outbox"]);
  for (const rootKey of Object.keys(state)) {
    if (!allowedRootKeys.has(rootKey)) {
      throw new Error(`Unexpected root key in state: ${rootKey}`);
    }
  }

  if (state.version !== CURRENT_VERSION) {
    throw new Error(`Invalid state version: ${state.version}. Expected ${CURRENT_VERSION}`);
  }

  // Validate using strict sanitizers (throws on invalid data)
  sanitizeProfile(state.profile);
  sanitizeVerses(state.verses);
  sanitizeOutbox(state.outbox);

  const exportPayload: VersikState = {
    version: CURRENT_VERSION,
    profile: state.profile,
    verses: state.verses,
    outbox: state.outbox,
  };

  return JSON.stringify(exportPayload, null, 2);
}

/**
 * Validates an imported JSON state string without transforming or stripping any valid fields/unknown keys,
 * preserving original objects and values while strictly validating all structural rules, types, and formats.
 */
export function validateImportedJsonState(rawText: string): VersikState {
  if (typeof rawText !== "string") {
    throw new Error("Invalid import: rawText must be a string");
  }

  let parsed: any;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON syntax");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid root structure: must be a non-null object");
  }

  const allowedRootKeys = new Set(["version", "profile", "verses", "outbox"]);
  const rootKeys = Object.keys(parsed);

  for (const key of rootKeys) {
    if (!allowedRootKeys.has(key)) {
      throw new Error(`Unexpected root key: ${key}`);
    }
  }

  for (const requiredKey of allowedRootKeys) {
    if (!(requiredKey in parsed)) {
      throw new Error(`Missing required root key: ${requiredKey}`);
    }
  }

  if (parsed.version !== CURRENT_VERSION) {
    throw new Error(`Unsupported version: ${parsed.version}. Expected ${CURRENT_VERSION}`);
  }

  // Non-destructive profile validation
  const p = parsed.profile;
  if (!p || typeof p !== "object" || Array.isArray(p)) {
    throw new Error("Invalid profile: not an object");
  }
  if (!isNonNegativeNumber(p.hearts) || !Number.isInteger(p.hearts) || p.hearts > 5) {
    throw new Error("Profile has invalid hearts");
  }
  if (!isNonNegativeNumber(p.maxHearts) || !Number.isInteger(p.maxHearts) || p.maxHearts !== 5) {
    throw new Error("Profile has invalid maxHearts");
  }
  if (!isNonNegativeNumber(p.xp) || !Number.isInteger(p.xp)) {
    throw new Error("Profile has invalid xp");
  }
  if (!isNonNegativeNumber(p.streak) || !Number.isInteger(p.streak)) {
    throw new Error("Profile has invalid streak");
  }
  if (!isNonNegativeNumber(p.maxStreak) || !Number.isInteger(p.maxStreak) || p.maxStreak < p.streak) {
    throw new Error("Profile has invalid maxStreak");
  }
  if (p.lastActiveDate !== null && !isValidDateStr(p.lastActiveDate)) {
    throw new Error("Profile has invalid lastActiveDate");
  }
  if (p.lastHeartRefillAt !== null && !isValidIsoDateStr(p.lastHeartRefillAt)) {
    throw new Error("Profile has invalid lastHeartRefillAt");
  }
  if (!isValidIsoDateStr(p.updatedAt)) {
    throw new Error("Profile has invalid updatedAt");
  }
  if (!p.dailyActivity || typeof p.dailyActivity !== "object" || Array.isArray(p.dailyActivity)) {
    throw new Error("Profile dailyActivity is missing or invalid");
  }
  for (const [dateKey, val] of Object.entries(p.dailyActivity)) {
    if (!isValidDateStr(dateKey)) {
      throw new Error(`Invalid dailyActivity date key: ${dateKey}`);
    }
    if (!val || typeof val !== "object" || Array.isArray(val)) {
      throw new Error(`Invalid dailyActivity item for date: ${dateKey}`);
    }
    const item = val as any;
    if (item.date !== dateKey || !isValidDateStr(item.date)) {
      throw new Error(`Invalid dailyActivity item date property for key: ${dateKey}`);
    }
    if (!isNonNegativeNumber(item.practicesCount) || !Number.isInteger(item.practicesCount)) {
      throw new Error("Invalid dailyActivity practicesCount");
    }
    if (!isNonNegativeNumber(item.correctCount) || !Number.isInteger(item.correctCount)) {
      throw new Error("Invalid dailyActivity correctCount");
    }
    if (!isNonNegativeNumber(item.mistakesCount) || !Number.isInteger(item.mistakesCount)) {
      throw new Error("Invalid dailyActivity mistakesCount");
    }
    if (!isNonNegativeNumber(item.xpEarned) || !Number.isInteger(item.xpEarned)) {
      throw new Error("Invalid dailyActivity xpEarned");
    }
    const allowedDailyKeys = new Set(["date", "practicesCount", "correctCount", "mistakesCount", "xpEarned"]);
    for (const dk of Object.keys(item)) {
      if (!allowedDailyKeys.has(dk)) {
        throw new Error(`Unexpected key in dailyActivity item: ${dk}`);
      }
    }
  }
  if (!p.gameModeStats || typeof p.gameModeStats !== "object" || Array.isArray(p.gameModeStats)) {
    throw new Error("Profile gameModeStats is missing or invalid");
  }
  const gm = p.gameModeStats as any;
  if (!isNonNegativeNumber(gm.order) || !Number.isInteger(gm.order) ||
      !isNonNegativeNumber(gm.blanks) || !Number.isInteger(gm.blanks) ||
      !isNonNegativeNumber(gm.quiz) || !Number.isInteger(gm.quiz) ||
      !isNonNegativeNumber(gm.vanishing) || !Number.isInteger(gm.vanishing)) {
    throw new Error("Profile gameModeStats contains invalid values");
  }
  const allowedGmKeys = new Set(["order", "blanks", "quiz", "vanishing"]);
  for (const gk of Object.keys(gm)) {
    if (!allowedGmKeys.has(gk)) {
      throw new Error(`Unexpected key in gameModeStats: ${gk}`);
    }
  }
  const allowedProfileKeys = new Set(["hearts", "maxHearts", "xp", "streak", "maxStreak", "lastActiveDate", "lastHeartRefillAt", "updatedAt", "dailyActivity", "gameModeStats"]);
  for (const pk of Object.keys(p)) {
    if (!allowedProfileKeys.has(pk)) {
      throw new Error(`Unexpected key in profile: ${pk}`);
    }
  }

  // Non-destructive verses validation
  if (!Array.isArray(parsed.verses)) {
    throw new Error("Invalid verses format: expected array");
  }
  const seenVerseIds = new Set<string>();
  for (const item of parsed.verses) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid verse item: not an object");
    }
    const v = item as any;
    if (typeof v.id !== "string" || !v.id.trim()) {
      throw new Error("Verse missing or invalid id");
    }
    if (typeof v.reference !== "string" || !v.reference.trim()) {
      throw new Error("Verse missing or invalid reference");
    }
    if (typeof v.text !== "string" || !v.text.trim()) {
      throw new Error("Verse missing or invalid text");
    }
    if (typeof v.translation !== "string" || !v.translation.trim()) {
      throw new Error("Verse missing or invalid translation");
    }
    if (typeof v.category !== "string" || !v.category.trim()) {
      throw new Error("Verse missing or invalid category");
    }
    if (!isMasteryLevel(v.masteryLevel)) {
      throw new Error("Verse has invalid masteryLevel");
    }
    if (!isNonNegativeNumber(v.correctCount) || !Number.isInteger(v.correctCount)) {
      throw new Error("Verse has invalid correctCount");
    }
    if (!isNonNegativeNumber(v.mistakesCount) || !Number.isInteger(v.mistakesCount)) {
      throw new Error("Verse has invalid mistakesCount");
    }
    if (v.lastPracticedAt !== null && !isValidIsoDateStr(v.lastPracticedAt)) {
      throw new Error("Verse has invalid lastPracticedAt");
    }
    if (v.createdAt !== undefined && !isValidIsoDateStr(v.createdAt)) {
      throw new Error("Verse has invalid createdAt");
    }
    const allowedVerseKeys = new Set(["id", "reference", "text", "translation", "category", "masteryLevel", "correctCount", "mistakesCount", "lastPracticedAt", "createdAt"]);
    for (const key of Object.keys(v)) {
      if (!allowedVerseKeys.has(key)) {
        throw new Error(`Unexpected key in verse: ${key}`);
      }
    }
    if (seenVerseIds.has(v.id)) {
      throw new Error(`Duplicate verse ID found: ${v.id}`);
    }
    seenVerseIds.add(v.id);
  }

  // Non-destructive outbox validation
  if (!Array.isArray(parsed.outbox)) {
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
  const seenEventIds = new Set<string>();

  for (const item of parsed.outbox) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Invalid outbox item: not an object");
    }
    const e = item as any;

    if (typeof e.event_id !== "string" || !UUID_REGEX.test(e.event_id)) {
      throw new Error("Outbox event missing or invalid event_id UUID");
    }
    if (seenEventIds.has(e.event_id)) {
      throw new Error(`Duplicate outbox event_id found: ${e.event_id}`);
    }
    seenEventIds.add(e.event_id);

    if (typeof e.event_type !== "string" || !validTypes.includes(e.event_type as OutboxEventType)) {
      throw new Error(`Unknown or invalid event_type: ${e.event_type}`);
    }
    if (!isValidIsoDateStr(e.created_at)) {
      throw new Error("Outbox event has invalid created_at ISO datetime");
    }
    if (!validStatuses.includes(e.status)) {
      throw new Error(`Unknown outbox status: ${e.status}`);
    }

    // Non-destructive payload validation
    const payload = e.payload;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error(`Payload for ${e.event_type} must be an object`);
    }

    switch (e.event_type as OutboxEventType) {
      case "STREAK_TOUCHED": {
        if (!isNonNegativeNumber(payload.streak) || !Number.isInteger(payload.streak)) throw new Error("STREAK_TOUCHED invalid streak");
        if (!isNonNegativeNumber(payload.maxStreak) || !Number.isInteger(payload.maxStreak)) throw new Error("STREAK_TOUCHED invalid maxStreak");
        if (payload.maxStreak < payload.streak) throw new Error("STREAK_TOUCHED maxStreak cannot be less than streak");
        if (!isValidDateStr(payload.lastActiveDate)) throw new Error("STREAK_TOUCHED invalid lastActiveDate");
        if (Object.keys(payload).length !== 3) throw new Error("STREAK_TOUCHED unexpected payload keys");
        break;
      }
      case "VERSE_CREATED": {
        const verseItem = payload.verse;
        if (!verseItem || typeof verseItem !== "object" || Array.isArray(verseItem)) {
          throw new Error("VERSE_CREATED invalid verse");
        }
        // Validate verse object without transforming
        if (typeof verseItem.id !== "string" || !verseItem.id.trim()) throw new Error("Verse missing or invalid id");
        if (typeof verseItem.reference !== "string" || !verseItem.reference.trim()) throw new Error("Verse missing or invalid reference");
        if (typeof verseItem.text !== "string" || !verseItem.text.trim()) throw new Error("Verse missing or invalid text");
        if (typeof verseItem.translation !== "string" || !verseItem.translation.trim()) throw new Error("Verse missing or invalid translation");
        if (typeof verseItem.category !== "string" || !verseItem.category.trim()) throw new Error("Verse missing or invalid category");
        if (!isMasteryLevel(verseItem.masteryLevel)) throw new Error("Verse has invalid masteryLevel");
        if (!isNonNegativeNumber(verseItem.correctCount) || !Number.isInteger(verseItem.correctCount)) throw new Error("Verse has invalid correctCount");
        if (!isNonNegativeNumber(verseItem.mistakesCount) || !Number.isInteger(verseItem.mistakesCount)) throw new Error("Verse has invalid mistakesCount");
        if (verseItem.lastPracticedAt !== null && !isValidIsoDateStr(verseItem.lastPracticedAt)) throw new Error("Verse has invalid lastPracticedAt");
        if (verseItem.createdAt !== undefined && !isValidIsoDateStr(verseItem.createdAt)) throw new Error("Verse has invalid createdAt");
        const allowedVerseKeys = new Set(["id", "reference", "text", "translation", "category", "masteryLevel", "correctCount", "mistakesCount", "lastPracticedAt", "createdAt"]);
        for (const key of Object.keys(verseItem)) {
          if (!allowedVerseKeys.has(key)) throw new Error(`Unexpected key in verse: ${key}`);
        }
        if (Object.keys(payload).length !== 1) throw new Error("VERSE_CREATED unexpected payload keys");
        break;
      }
      case "VERSE_UPDATED": {
        if (typeof payload.id !== "string" || !payload.id.trim()) throw new Error("VERSE_UPDATED invalid id");
        if (!payload.updates || typeof payload.updates !== "object" || Array.isArray(payload.updates)) throw new Error("VERSE_UPDATED invalid updates");
        const updateKeys = Object.keys(payload.updates);
        if (updateKeys.length === 0) throw new Error("VERSE_UPDATED updates cannot be empty");
        if ("id" in payload.updates) throw new Error("VERSE_UPDATED cannot change verse id");
        const allowedUpdateKeys = new Set(["reference", "text", "translation", "category", "masteryLevel", "correctCount", "mistakesCount", "lastPracticedAt", "createdAt"]);
        for (const [uk, uv] of Object.entries(payload.updates)) {
          if (!allowedUpdateKeys.has(uk)) throw new Error(`VERSE_UPDATED unexpected update key: ${uk}`);
          if ((uk === "reference" || uk === "text" || uk === "translation" || uk === "category") && (typeof uv !== "string" || !uv.trim())) throw new Error(`VERSE_UPDATED invalid update ${uk}`);
          if (uk === "masteryLevel" && !isMasteryLevel(uv)) throw new Error("VERSE_UPDATED invalid update masteryLevel");
          if ((uk === "correctCount" || uk === "mistakesCount") && (!isNonNegativeNumber(uv) || !Number.isInteger(uv))) throw new Error(`VERSE_UPDATED invalid update ${uk}`);
          if (uk === "lastPracticedAt" && uv !== null && !isValidIsoDateStr(uv)) throw new Error("VERSE_UPDATED invalid update lastPracticedAt");
          if (uk === "createdAt" && uv !== undefined && !isValidIsoDateStr(uv)) throw new Error("VERSE_UPDATED invalid update createdAt");
        }
        if (Object.keys(payload).length !== 2) throw new Error("VERSE_UPDATED unexpected payload keys");
        break;
      }
      case "VERSE_DELETED": {
        if (typeof payload.id !== "string" || !payload.id.trim()) throw new Error("VERSE_DELETED invalid id");
        if (Object.keys(payload).length !== 1) throw new Error("VERSE_DELETED unexpected payload keys");
        break;
      }
      case "HEART_USED": {
        if (!isNonNegativeNumber(payload.hearts) || !Number.isInteger(payload.hearts)) throw new Error("HEART_USED invalid hearts");
        if (Object.keys(payload).length !== 1) throw new Error("HEART_USED unexpected payload keys");
        break;
      }
      case "HEARTS_REFILLED": {
        if (!isNonNegativeNumber(payload.hearts) || !Number.isInteger(payload.hearts)) throw new Error("HEARTS_REFILLED invalid hearts");
        if (Object.keys(payload).length !== 1) throw new Error("HEARTS_REFILLED unexpected payload keys");
        break;
      }
      case "XP_ADDED": {
        if (!isPositiveInteger(payload.amount)) throw new Error("XP_ADDED invalid amount");
        if (!isNonNegativeNumber(payload.totalXp) || !Number.isInteger(payload.totalXp)) throw new Error("XP_ADDED invalid totalXp");
        if (Object.keys(payload).length !== 2) throw new Error("XP_ADDED unexpected payload keys");
        break;
      }
      case "PRACTICE_RECORDED": {
        if (typeof payload.verseId !== "string" || !payload.verseId.trim()) throw new Error("PRACTICE_RECORDED invalid verseId");
        if (typeof payload.isCorrect !== "boolean") throw new Error("PRACTICE_RECORDED invalid isCorrect");
        if (!isNonNegativeNumber(payload.xpEarned) || !Number.isInteger(payload.xpEarned)) throw new Error("PRACTICE_RECORDED invalid xpEarned");
        const validGameModes = ["order", "blanks", "quiz", "vanishing"];
        if (typeof payload.gameMode !== "string" || !validGameModes.includes(payload.gameMode)) throw new Error("PRACTICE_RECORDED invalid gameMode");
        if (!isMasteryLevel(payload.masteryLevel)) throw new Error("PRACTICE_RECORDED invalid masteryLevel");
        if (Object.keys(payload).length !== 5) throw new Error("PRACTICE_RECORDED unexpected payload keys");
        break;
      }
      case "VANISHING_RECORDED": {
        if (typeof payload.verseId !== "string" || !payload.verseId.trim()) throw new Error("VANISHING_RECORDED invalid verseId");
        if (!isNonNegativeNumber(payload.score)) throw new Error("VANISHING_RECORDED invalid score");
        if (!isNonNegativeNumber(payload.xpEarned) || !Number.isInteger(payload.xpEarned)) throw new Error("VANISHING_RECORDED invalid xpEarned");
        if (!isMasteryLevel(payload.masteryLevel)) throw new Error("VANISHING_RECORDED invalid masteryLevel");
        if (Object.keys(payload).length !== 4) throw new Error("VANISHING_RECORDED unexpected payload keys");
        break;
      }
      case "STATE_RESET": {
        if (Object.keys(payload).length !== 0) throw new Error("STATE_RESET payload must be empty");
        break;
      }
    }

    const allowedOutboxKeys = new Set(["event_id", "event_type", "created_at", "payload", "status"]);
    for (const ok of Object.keys(e)) {
      if (!allowedOutboxKeys.has(ok)) {
        throw new Error(`Unexpected key in outbox event: ${ok}`);
      }
    }
  }

  return parsed as VersikState;
}
