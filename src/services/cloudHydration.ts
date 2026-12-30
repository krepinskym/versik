import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import type { Verse, UserProfile } from "@/types/versik";

export type CloudProfileRow = {
  id?: unknown;
  hearts?: unknown;
  max_hearts?: unknown;
  xp?: unknown;
  streak?: unknown;
  max_streak?: unknown;
  last_active_date?: unknown;
  last_heart_refill_at?: unknown;
  daily_activity?: unknown;
  game_mode_stats?: unknown;
  updated_at?: unknown;
};

export type CloudVerseRow = {
  id?: unknown;
  local_id?: unknown;
  reference?: unknown;
  text?: unknown;
  translation?: unknown;
  category?: unknown;
  mastery_level?: unknown;
  correct_count?: unknown;
  review_count?: unknown;
  mistakes_count?: unknown;
  last_practiced_at?: unknown;
  created_at?: unknown;
};

export type CloudHydrationResult =
  | { status: "success"; profile: UserProfile; verses: Verse[] }
  | { status: "error"; message: string };

function integer(value: unknown, minimum = 0): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum;
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : typeof value === "string" ? value : null;
}

function validDailyActivity(value: unknown): value is UserProfile["dailyActivity"] {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validGameModeStats(value: unknown): value is UserProfile["gameModeStats"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const stats = value as Record<string, unknown>;
  return ["order", "blanks", "quiz", "vanishing"].every((key) => integer(stats[key]));
}

export function mapCloudProfile(row: CloudProfileRow): UserProfile | null {
  if (!integer(row.hearts) || !integer(row.max_hearts, 1) || row.hearts > row.max_hearts) return null;
  if (!integer(row.xp) || !integer(row.streak) || !integer(row.max_streak) || row.max_streak < row.streak) return null;
  if (!validDailyActivity(row.daily_activity) || !validGameModeStats(row.game_mode_stats)) return null;
  if (typeof row.updated_at !== "string" || !row.updated_at) return null;

  const lastActiveDate = nullableString(row.last_active_date);
  const lastHeartRefillAt = nullableString(row.last_heart_refill_at);
  if (row.last_active_date !== null && row.last_active_date !== undefined && lastActiveDate === null) return null;
  if (row.last_heart_refill_at !== null && row.last_heart_refill_at !== undefined && lastHeartRefillAt === null) return null;

  return {
    hearts: row.hearts,
    maxHearts: row.max_hearts,
    xp: row.xp,
    streak: row.streak,
    maxStreak: row.max_streak,
    lastActiveDate,
    lastHeartRefillAt,
    updatedAt: row.updated_at,
    dailyActivity: row.daily_activity,
    gameModeStats: row.game_mode_stats,
  };
}

export function mapCloudVerses(rows: unknown): Verse[] | null {
  if (!Array.isArray(rows)) return null;

  const ids = new Set<string>();
  const verses: Verse[] = [];

  for (const rawRow of rows) {
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) return null;
    const row = rawRow as CloudVerseRow;
    const serverId = typeof row.id === "string" ? row.id.trim() : "";
    const localId = typeof row.local_id === "string" && row.local_id.trim() ? row.local_id.trim() : serverId;
    if (!localId || ids.has(localId)) return null;
    if (typeof row.reference !== "string" || !row.reference.trim()) return null;
    if (typeof row.text !== "string" || !row.text.trim()) return null;

    const masteryLevel = row.mastery_level === undefined || row.mastery_level === null ? 1 : row.mastery_level;
    const mistakesCount = row.mistakes_count === undefined || row.mistakes_count === null ? 0 : row.mistakes_count;
    const correctCount = row.correct_count === undefined || row.correct_count === null
      ? Math.max(0, (integer(row.review_count) ? row.review_count : 0) - (integer(mistakesCount) ? mistakesCount : 0))
      : row.correct_count;
    if (!integer(masteryLevel, 1) || masteryLevel > 5 || !integer(correctCount) || !integer(mistakesCount)) return null;

    const translation = row.translation === undefined || row.translation === null ? "ČEP" : row.translation;
    const category = row.category === undefined || row.category === null ? "Obecné" : row.category;
    if (typeof translation !== "string" || typeof category !== "string") return null;

    const lastPracticedAt = nullableString(row.last_practiced_at);
    const createdAt = nullableString(row.created_at);
    if (row.last_practiced_at !== null && row.last_practiced_at !== undefined && lastPracticedAt === null) return null;
    if (row.created_at !== null && row.created_at !== undefined && createdAt === null) return null;

    ids.add(localId);
    verses.push({
      id: localId,
      reference: row.reference,
      text: row.text,
      translation,
      category,
      masteryLevel,
      correctCount,
      mistakesCount,
      lastPracticedAt,
      ...(createdAt ? { createdAt } : {}),
    });
  }

  return verses;
}

export async function loadCloudAccount(userId: string): Promise<CloudHydrationResult> {
  if (!isSupabaseConfigured || !userId) {
    return { status: "error", message: "Cloudové úložiště není nakonfigurováno." };
  }

  try {
    const { data: profileRow, error: profileError } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (profileError) return { status: "error", message: "Cloudový profil se nepodařilo načíst." };
    if (!profileRow) return { status: "error", message: "Cloudový profil přihlášeného účtu neexistuje." };

    const profile = mapCloudProfile(profileRow as CloudProfileRow);
    if (!profile) return { status: "error", message: "Cloudový profil obsahuje neplatná data." };

    const { data: verseRows, error: versesError } = await supabase
      .from("user_verses")
      .select("id,local_id,reference,text,translation,category,mastery_level,correct_count,review_count,mistakes_count,last_practiced_at,created_at")
      .eq("user_id", userId);
    if (versesError) return { status: "error", message: "Cloudové verše se nepodařilo načíst." };

    const verses = mapCloudVerses(verseRows ?? []);
    if (!verses) return { status: "error", message: "Cloudové verše obsahují neplatná data." };

    return { status: "success", profile, verses };
  } catch {
    return { status: "error", message: "Cloudová data se nepodařilo načíst. Zkontrolujte připojení k internetu." };
  }
}
