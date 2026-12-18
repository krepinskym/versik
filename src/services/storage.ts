import { Verse, UserProfile, VersikState } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const CURRENT_VERSION = 1;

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
  const lastActiveDate = typeof p.lastActiveDate === "string" ? p.lastActiveDate : null;
  const lastHeartRefillAt = typeof p.lastHeartRefillAt === "string" ? p.lastHeartRefillAt : null;
  const updatedAt = typeof p.updatedAt === "string" ? p.updatedAt : new Date().toISOString();

  return {
    hearts,
    maxHearts,
    xp,
    streak,
    lastActiveDate,
    lastHeartRefillAt,
    updatedAt,
  };
}

/**
 * Validates and repairs verses list from raw storage
 */
export function sanitizeVerses(raw: unknown): Verse[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...DEFAULT_VERSES];
  }

  const sanitized: Verse[] = [];

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const v = item as Partial<Verse>;

    if (!v.reference || !v.text) continue;

    const mastery = typeof v.masteryLevel === "number" && !isNaN(v.masteryLevel)
      ? Math.max(1, Math.min(5, Math.floor(v.masteryLevel)))
      : 1;

    sanitized.push({
      id: typeof v.id === "string" && v.id.trim() ? v.id : `verse-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      reference: String(v.reference).trim(),
      text: String(v.text).trim(),
      translation: typeof v.translation === "string" && v.translation.trim() ? v.translation.trim() : "ČEP",
      category: typeof v.category === "string" && v.category.trim() ? v.category.trim() : "Obecné",
      masteryLevel: mastery,
      correctCount: typeof v.correctCount === "number" && !isNaN(v.correctCount) ? Math.max(0, Math.floor(v.correctCount)) : 0,
      mistakesCount: typeof v.mistakesCount === "number" && !isNaN(v.mistakesCount) ? Math.max(0, Math.floor(v.mistakesCount)) : 0,
      lastPracticedAt: typeof v.lastPracticedAt === "string" ? v.lastPracticedAt : null,
      createdAt: typeof v.createdAt === "string" ? v.createdAt : new Date().toISOString(),
    });
  }

  return sanitized.length > 0 ? sanitized : [...DEFAULT_VERSES];
}

/**
 * Load full state from localStorage with corruption protection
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
 * Calculate streak update based on today's date
 */
export function calculateUpdatedStreak(currentStreak: number, lastActiveDate: string | null): { newStreak: number; todayStr: string } {
  const today = new Date();
  const todayStr = today.toISOString().split("T")[0]; // YYYY-MM-DD

  if (!lastActiveDate) {
    return { newStreak: 1, todayStr };
  }

  if (lastActiveDate === todayStr) {
    return { newStreak: currentStreak > 0 ? currentStreak : 1, todayStr };
  }

  // Check if yesterday
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toISOString().split("T")[0];

  if (lastActiveDate === yesterdayStr) {
    return { newStreak: currentStreak + 1, todayStr };
  }

  // Broken streak
  return { newStreak: 1, todayStr };
}
