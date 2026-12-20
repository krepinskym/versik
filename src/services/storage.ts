import { Verse, UserProfile, VersikState, DailyActivityItem, GameModeStats } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";

const STORAGE_KEY = "versik_app_state_v1";
const CURRENT_VERSION = 2;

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
