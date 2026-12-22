import { Verse, UserProfile, VersikState, DailyActivityItem, GameModeStats } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const INITIAL_SYNC_STORAGE_KEY = "versik_initial_sync_v1";
const CURRENT_VERSION = 2;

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
 * Validates and repairs user profile data from raw storage, supporting migration from v1 to v2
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
 * Load full state from localStorage with migration and corruption protection
 */
export function loadLocalState(): VersikState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        profile: { ...DEFAULT_PROFILE },
        verses: [...DEFAULT_VERSES],
        version: CURRENT_VERSION,
      };
    }

    const parsed = JSON.parse(raw);
    return {
      profile: sanitizeProfile(parsed?.profile),
      verses: sanitizeVerses(parsed?.verses),
      version: CURRENT_VERSION,
    };
  } catch (error) {
    console.warn("[VersikStorage] Chyba při čtení z localStorage, použity výchozí hodnoty", error);
    return {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      version: CURRENT_VERSION,
    };
  }
}

/**
 * Save full state to localStorage safely
 */
export function saveLocalState(state: VersikState): boolean {
  try {
    const payload = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, payload);
    return true;
  } catch (error) {
    console.error("[VersikStorage] Selhalo uložení do localStorage", error);
    return false;
  }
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

  // Check days in month / leap year
  const daysInMonths = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  if (isLeap) {
    daysInMonths[2] = 29;
  }
  if (day > daysInMonths[month]) return false;

  const parsed = Date.parse(str);
  return !isNaN(parsed);
}

/**
 * Sanitizes and validates raw InitialSyncIntent object
 */
function sanitizeInitialSyncIntent(raw: unknown): InitialSyncIntent | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const p = raw as Partial<InitialSyncIntent>;

  // 1. secret must be exactly 64 chars matching /^[0-9a-f]{64}$/
  if (typeof p.secret !== "string" || !/^[0-9a-f]{64}$/.test(p.secret)) {
    return null;
  }

  // 5. createdAt must be a valid ISO date time string
  if (typeof p.createdAt !== "string" || !isValidISODateTime(p.createdAt)) {
    return null;
  }

  if (p.status !== "pending" && p.status !== "in_progress" && p.status !== "completed") {
    return null;
  }

  // Validating userId
  let userId: string | null = null;
  if (p.userId !== null && p.userId !== undefined) {
    if (typeof p.userId !== "string" || !isValidUUID(p.userId)) {
      return null;
    }
    userId = p.userId;
  }

  // 2. expectedBatchCount must be a safe integer in range 0-1000 (no auto-rounding)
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

  // 4. batches must be an actual array. Missing or invalid means rejection.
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

    // 3. each batchId must be a valid UUID
    if (typeof batchObj.batchId !== "string" || !isValidUUID(batchObj.batchId)) {
      return null;
    }
    const batchId = batchObj.batchId;
    if (seenBatchIds.has(batchId)) {
      return null; // duplicate batchId
    }
    seenBatchIds.add(batchId);

    if (!Array.isArray(batchObj.verseIds)) {
      return null;
    }

    // 6. each batch can contain a maximum of 100 different verseIds
    if (batchObj.verseIds.length > 100) {
      return null;
    }

    const verseIds: string[] = [];
    for (const vId of batchObj.verseIds) {
      if (typeof vId !== "string" || !vId.trim()) {
        return null;
      }
      const cleanVId = vId.trim();
      if (seenVerseIds.has(cleanVId)) {
        return null; // 7. duplicate local verseId across batches
      }
      seenVerseIds.add(cleanVId);
      verseIds.push(cleanVId);
    }

    batches.push({
      batchId,
      verseIds,
    });
  }

  // Validate snapshot if present
  let snapshot: InitialSyncSnapshot | null = null;
  if (p.snapshot !== null && p.snapshot !== undefined) {
    if (!p.snapshot || typeof p.snapshot !== "object") {
      return null;
    }
    const snap = p.snapshot as Partial<InitialSyncSnapshot>;
    if (typeof snap.preparedAt !== "string" || !isValidISODateTime(snap.preparedAt)) {
      return null;
    }

    if (!snap.profile || typeof snap.profile !== "object") {
      return null;
    }
    // Verify profile structure strictly without fallback
    const rawProf = snap.profile as Partial<UserProfile>;
    if (
      typeof rawProf.hearts !== "number" ||
      typeof rawProf.maxHearts !== "number" ||
      typeof rawProf.xp !== "number" ||
      typeof rawProf.streak !== "number" ||
      typeof rawProf.maxStreak !== "number" ||
      typeof rawProf.updatedAt !== "string" ||
      !isValidISODateTime(rawProf.updatedAt) ||
      !rawProf.dailyActivity ||
      typeof rawProf.dailyActivity !== "object" ||
      !rawProf.gameModeStats ||
      typeof rawProf.gameModeStats !== "object"
    ) {
      return null;
    }

    if (!Array.isArray(snap.verses)) {
      return null;
    }
    const snapVerses: Verse[] = [];
    const intentVerseIds = new Set<string>();
    for (const b of batches) {
      for (const vId of b.verseIds) {
        intentVerseIds.add(vId);
      }
    }

    const snapshotVerseIds = new Set<string>();
    for (const vItem of snap.verses) {
      if (!vItem || typeof vItem !== "object") return null;
      const v = vItem as Partial<Verse>;
      if (typeof v.id !== "string" || !v.id.trim()) return null;
      if (typeof v.reference !== "string" || !v.reference.trim()) return null;
      if (typeof v.text !== "string" || !v.text.trim()) return null;
      if (typeof v.translation !== "string" || !v.translation.trim()) return null;
      if (typeof v.category !== "string" || !v.category.trim()) return null;
      if (typeof v.masteryLevel !== "number" || v.masteryLevel < 1 || v.masteryLevel > 5) return null;
      if (typeof v.correctCount !== "number" || v.correctCount < 0) return null;
      if (typeof v.mistakesCount !== "number" || v.mistakesCount < 0) return null;
      if (v.lastPracticedAt !== null && (typeof v.lastPracticedAt !== "string" || !isValidISODateTime(v.lastPracticedAt))) return null;
      if (v.createdAt !== undefined && (typeof v.createdAt !== "string" || !isValidISODateTime(v.createdAt))) return null;

      const cleanId = v.id.trim();
      if (snapshotVerseIds.has(cleanId)) return null; // duplicate verse in snapshot
      snapshotVerseIds.add(cleanId);

      const cleanedVerse: Verse = {
        id: cleanId,
        reference: v.reference.trim(),
        text: v.text.trim(),
        translation: v.translation.trim(),
        category: v.category.trim(),
        masteryLevel: v.masteryLevel,
        correctCount: v.correctCount,
        mistakesCount: v.mistakesCount,
        lastPracticedAt: v.lastPracticedAt,
      };
      if (v.createdAt !== undefined) {
        cleanedVerse.createdAt = v.createdAt;
      }
      snapVerses.push(cleanedVerse);
    }

    // Verify snapshot batches match intent batches exactly and cover all verses precisely once without duplicates or unknown IDs
    if (!Array.isArray(snap.batches) || snap.batches.length !== batches.length) {
      return null;
    }

    const snapBatchIds = new Set<string>();
    const coveredVerseIds = new Set<string>();

    for (let i = 0; i < snap.batches.length; i++) {
      const sb = snap.batches[i];
      const ib = batches[i];
      if (!sb || typeof sb !== "object") return null;
      if (sb.batchId !== ib.batchId) return null;
      if (!Array.isArray(sb.verseIds) || sb.verseIds.length !== ib.verseIds.length) return null;

      if (snapBatchIds.has(sb.batchId)) return null;
      snapBatchIds.add(sb.batchId);

      for (let j = 0; j < sb.verseIds.length; j++) {
        const svId = sb.verseIds[j];
        const ivId = ib.verseIds[j];
        if (svId !== ivId) return null;

        const cleanSvId = svId.trim();
        if (!snapshotVerseIds.has(cleanSvId)) return null; // unknown verse id in batch
        if (coveredVerseIds.has(cleanSvId)) return null; // duplicate coverage
        coveredVerseIds.add(cleanSvId);
      }
    }

    // Every verse in snapshot must be covered by batches, and every batch verse must exist in snapshot verses
    if (coveredVerseIds.size !== snapshotVerseIds.size || snapshotVerseIds.size !== snapVerses.length) {
      return null;
    }

    snapshot = {
      profile: JSON.parse(JSON.stringify(snap.profile)),
      verses: snapVerses,
      batches: JSON.parse(JSON.stringify(batches)),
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

/**
 * 1. loadInitialSyncIntent()
 * Loads and validates the initial sync intent from separate storage.
 * Returns null on corrupted or invalid data, never creates a new intent automatically.
 */
export function loadInitialSyncIntent(): InitialSyncIntent | null {
  try {
    const raw = localStorage.getItem(INITIAL_SYNC_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    return sanitizeInitialSyncIntent(parsed);
  } catch (error) {
    // Never output secret to console
    return null;
  }
}

/**
 * 2. saveInitialSyncIntent(intent)
 * Safely saves the sync intent. Returns true on success, false on failure without pretending success.
 * Rule 6: saveInitialSyncIntent() must not overwrite an existing snapshot with another snapshot or remove it.
 */
export function saveInitialSyncIntent(intent: InitialSyncIntent): boolean {
  const current = loadInitialSyncIntent();
  if (current && current.snapshot !== null) {
    if (!intent.snapshot) {
      // Cannot remove existing snapshot
      return false;
    }
    if (JSON.stringify(intent.snapshot) !== JSON.stringify(current.snapshot)) {
      // Cannot replace existing snapshot with a different snapshot
      return false;
    }
  }

  const sanitized = sanitizeInitialSyncIntent(intent);
  if (!sanitized) {
    return false;
  }
  try {
    const payload = JSON.stringify(sanitized);
    localStorage.setItem(INITIAL_SYNC_STORAGE_KEY, payload);
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * 3. clearInitialSyncIntent()
 * Removes only the separate migration intent. Must not remove main local app data.
 */
export function clearInitialSyncIntent(): void {
  try {
    localStorage.removeItem(INITIAL_SYNC_STORAGE_KEY);
  } catch (error) {
    // Ignore error
  }
}

/**
 * 4. bindInitialSyncIntentToUser(userId)
 * Binds an unassigned intent to a specific user UUID.
 * Must not allow changing an already assigned userId to a different UUID.
 */
export function bindInitialSyncIntentToUser(userId: string): boolean {
  if (!userId || typeof userId !== "string" || !isValidUUID(userId)) {
    return false;
  }

  const current = loadInitialSyncIntent();
  if (!current) {
    return false;
  }

  if (current.userId !== null && current.userId !== userId) {
    return false; // Already bound to a different user
  }

  current.userId = userId;
  return saveInitialSyncIntent(current);
}

/**
 * 5. updateInitialSyncIntent(updates)
 * Safely updates migration status and batches list.
 * Must not allow changing secret, createdAt, already assigned userId, or modifying/replacing/removing an existing snapshot.
 * Rule 7: updateInitialSyncIntent must not allow creating a snapshot via updates.snapshot.
 * Must reject invalid updates and not modify the stored record on invalid updates.
 */
export function updateInitialSyncIntent(updates: Partial<InitialSyncIntent>): boolean {
  const current = loadInitialSyncIntent();
  if (!current) {
    return false;
  }

  // Prevent changing immutable fields (secret, createdAt, or changing already assigned userId)
  if (updates.secret !== undefined && updates.secret !== current.secret) {
    return false;
  }
  if (updates.createdAt !== undefined && updates.createdAt !== current.createdAt) {
    return false;
  }
  if (updates.userId !== undefined && updates.userId !== current.userId) {
    if (current.userId !== null) {
      return false; // Already assigned userId cannot be changed
    }
    if (updates.userId !== null && (typeof updates.userId !== "string" || !isValidUUID(updates.userId))) {
      return false;
    }
  }

  // Rule 7: updateInitialSyncIntent must not allow creating a snapshot if none existed, nor changing an existing snapshot.
  if (current.snapshot === null) {
    if (updates.snapshot !== undefined && updates.snapshot !== null) {
      return false; // Cannot create snapshot via updateInitialSyncIntent
    }
  } else {
    // Once a snapshot exists, no update can change, replace, or remove its content.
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
    userId: updates.userId !== undefined ? updates.userId : current.userId,
    snapshot: updates.snapshot !== undefined ? updates.snapshot : current.snapshot,
  };

  // Validate the resulting candidate record thoroughly before committing
  const sanitizedCandidate = sanitizeInitialSyncIntent(candidate);
  if (!sanitizedCandidate) {
    return false;
  }

  return saveInitialSyncIntent(sanitizedCandidate);
}

/**
 * Creates and saves an immutable snapshot of local data for migration.
 * Rule 1: Must not use sanitizeProfile() or sanitizeVerses() to create the snapshot.
 * Reads raw local state and verifies complete and valid profile and verses array without defaults.
 */
export function createInitialSyncSnapshot(): InitialSyncSnapshot | null {
  const current = loadInitialSyncIntent();
  if (!current) {
    return null;
  }
  if (current.snapshot !== null) {
    return null; // Snapshot already exists and cannot be overwritten
  }

  let rawState: any = null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      rawState = JSON.parse(raw);
    }
  } catch (e) {
    return null;
  }

  if (!rawState || typeof rawState !== "object") {
    return null;
  }

  // Verify raw profile strictly without defaults or fallbacks
  const rawProf = rawState.profile;
  if (!rawProf || typeof rawProf !== "object") {
    return null;
  }
  if (
    typeof rawProf.hearts !== "number" ||
    typeof rawProf.maxHearts !== "number" ||
    typeof rawProf.xp !== "number" ||
    typeof rawProf.streak !== "number" ||
    typeof rawProf.maxStreak !== "number" ||
    typeof rawProf.updatedAt !== "string" ||
    !isValidISODateTime(rawProf.updatedAt) ||
    !rawProf.dailyActivity ||
    typeof rawProf.dailyActivity !== "object" ||
    !rawProf.gameModeStats ||
    typeof rawProf.gameModeStats !== "object"
  ) {
    return null;
  }

  // Verify raw verses strictly without default fallback (even empty array [] is valid)
  const rawVerses = rawState.verses;
  if (!Array.isArray(rawVerses)) {
    return null;
  }

  const snapshotVerses: Verse[] = [];
  const snapshotVerseIds = new Set<string>();

  for (const vItem of rawVerses) {
    if (!vItem || typeof vItem !== "object") return null;
    const v = vItem as Partial<Verse>;
    if (typeof v.id !== "string" || !v.id.trim()) return null;
    if (typeof v.reference !== "string" || !v.reference.trim()) return null;
    if (typeof v.text !== "string" || !v.text.trim()) return null;
    if (typeof v.translation !== "string" || !v.translation.trim()) return null;
    if (typeof v.category !== "string" || !v.category.trim()) return null;
    if (typeof v.masteryLevel !== "number" || v.masteryLevel < 1 || v.masteryLevel > 5) return null;
    if (typeof v.correctCount !== "number" || v.correctCount < 0) return null;
    if (typeof v.mistakesCount !== "number" || v.mistakesCount < 0) return null;
    if (v.lastPracticedAt !== null && (typeof v.lastPracticedAt !== "string" || !isValidISODateTime(v.lastPracticedAt))) return null;
    if (v.createdAt !== undefined && (typeof v.createdAt !== "string" || !isValidISODateTime(v.createdAt))) return null;

    const cleanId = v.id.trim();
    if (snapshotVerseIds.has(cleanId)) return null;
    snapshotVerseIds.add(cleanId);

    const cleanedVerse: Verse = {
      id: cleanId,
      reference: v.reference.trim(),
      text: v.text.trim(),
      translation: v.translation.trim(),
      category: v.category.trim(),
      masteryLevel: v.masteryLevel,
      correctCount: v.correctCount,
      mistakesCount: v.mistakesCount,
      lastPracticedAt: v.lastPracticedAt,
    };
    if (v.createdAt !== undefined) {
      cleanedVerse.createdAt = v.createdAt;
    }
    snapshotVerses.push(cleanedVerse);
  }

  // Ensure batches cover all snapshot verses precisely without duplicates or unknown IDs
  const coveredVerseIds = new Set<string>();
  for (const b of current.batches) {
    for (const vId of b.verseIds) {
      const cleanVId = vId.trim();
      if (!snapshotVerseIds.has(cleanVId)) return null;
      if (coveredVerseIds.has(cleanVId)) return null;
      coveredVerseIds.add(cleanVId);
    }
  }
  if (coveredVerseIds.size !== snapshotVerseIds.size || snapshotVerseIds.size !== snapshotVerses.length) {
    return null;
  }

  const snapshot: InitialSyncSnapshot = {
    profile: JSON.parse(JSON.stringify(rawProf)),
    verses: snapshotVerses,
    batches: JSON.parse(JSON.stringify(current.batches)),
    preparedAt: new Date().toISOString(),
  };

  const updatedIntent: InitialSyncIntent = {
    ...current,
    snapshot,
  };

  const sanitized = sanitizeInitialSyncIntent(updatedIntent);
  if (!sanitized) {
    return null;
  }

  try {
    localStorage.setItem(INITIAL_SYNC_STORAGE_KEY, JSON.stringify(sanitized));
    return snapshot;
  } catch (e) {
    return null;
  }
}

/**
 * Loads and validates the immutable snapshot from the current migration intent.
 */
export function loadInitialSyncSnapshot(): InitialSyncSnapshot | null {
  const current = loadInitialSyncIntent();
  if (!current || !current.snapshot) {
    return null;
  }
  const sanitized = sanitizeInitialSyncIntent(current);
  return sanitized ? sanitized.snapshot : null;
}

