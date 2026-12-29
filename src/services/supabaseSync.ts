import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Verse, UserProfile } from "@/types/versik";
import type { InitialSyncSnapshot } from "@/services/storage";

const HEX_64_REGEX = /^[0-9a-f]{64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[4][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RemoteVerseRow = {
  id: string;
  reference: string;
  text: string;
  translation?: string | null;
  category?: string | null;
  mastery_level?: number | null;
  review_count?: number | null;
  mistakes_count?: number | null;
  last_practiced_at?: string | null;
  created_at?: string | null;
};

/**
 * Transfer entire InitialSyncSnapshot to Supabase
 */
export async function transferInitialSyncSnapshot(
  fencingToken: string,
  snapshot: InitialSyncSnapshot
): Promise<boolean> {
  if (typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
    return false;
  }

  if (!snapshot || typeof snapshot !== "object") {
    return false;
  }

  if (!snapshot.profile || !Array.isArray(snapshot.verses) || !Array.isArray(snapshot.batches)) {
    return false;
  }

  if (snapshot.verses.length === 0 && snapshot.batches.length !== 0) {
    return false;
  }

  if (snapshot.verses.length !== 0 && snapshot.batches.length === 0) {
    return false;
  }

  const verseMap = new Map<string, Verse>();
  for (const v of snapshot.verses) {
    if (!v || typeof v !== "object" || typeof v.id !== "string" || !v.id.trim()) {
      return false;
    }
    const trimmedId = v.id.trim();
    if (verseMap.has(trimmedId)) {
      return false;
    }
    verseMap.set(trimmedId, v);
  }

  const seenBatchIds = new Set<string>();
  const globalSeenVerseIds = new Set<string>();

  for (const batch of snapshot.batches) {
    if (!batch || typeof batch !== "object") {
      return false;
    }
    if (typeof batch.batchId !== "string" || !UUID_REGEX.test(batch.batchId)) {
      return false;
    }
    const batchId = batch.batchId.toLowerCase();
    if (seenBatchIds.has(batchId)) {
      return false;
    }
    seenBatchIds.add(batchId);

    if (!Array.isArray(batch.verseIds)) {
      return false;
    }
    if (batch.verseIds.length < 1 || batch.verseIds.length > 100) {
      return false;
    }

    for (const vid of batch.verseIds) {
      if (typeof vid !== "string" || !vid.trim()) {
        return false;
      }
      const trimmedVid = vid.trim();
      if (!verseMap.has(trimmedVid)) {
        return false;
      }
      if (globalSeenVerseIds.has(trimmedVid)) {
        return false;
      }
      globalSeenVerseIds.add(trimmedVid);
    }
  }

  if (globalSeenVerseIds.size !== snapshot.verses.length) {
    return false;
  }

  const profileOk = await secureSyncProfile(fencingToken, snapshot.profile);
  if (!profileOk) {
    return false;
  }

  for (const batch of snapshot.batches) {
    const batchVerses: Verse[] = [];
    for (const vid of batch.verseIds) {
      const verse = verseMap.get(vid.trim());
      if (!verse) {
        return false;
      }
      batchVerses.push(verse);
    }

    const insertedCount = await secureBatchInsertUserVerses(fencingToken, batch.batchId, batchVerses);
    if (insertedCount === null || typeof insertedCount !== "number" || !Number.isInteger(insertedCount) || insertedCount < 0) {
      return false;
    }
  }

  return true;
}

/**
 * Complete initial sync via Supabase RPC
 */
export async function completeInitialSync(fencingToken: string): Promise<boolean> {
  if (!isSupabaseConfigured) {
    return false;
  }

  if (typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
    return false;
  }

  try {
    const { data, error } = await supabase.rpc("complete_initial_sync", {
      p_token: fencingToken,
    });

    if (error) {
      console.warn("[SupabaseSync] complete_initial_sync RPC error:", error.message);
      return false;
    }

    if (data === true) {
      return true;
    }

    return false;
  } catch (err) {
    console.warn("[SupabaseSync] complete_initial_sync exception:", err);
    return false;
  }
}

/**
 * Insert verse batch via Supabase RPC
 */
export async function secureBatchInsertUserVerses(
  fencingToken: string,
  batchId: string,
  verses: Verse[]
): Promise<number | null> {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
    return null;
  }

  if (typeof batchId !== "string" || !UUID_REGEX.test(batchId)) {
    return null;
  }

  if (!Array.isArray(verses) || verses.length < 1 || verses.length > 100) {
    return null;
  }

  try {
    const payloadVerses = verses.map((v) => ({
      local_id: v.id,
      reference: v.reference,
      text: v.text,
      translation: v.translation,
      category: v.category,
      mastery_level: v.masteryLevel,
      correct_count: v.correctCount,
      mistakes_count: v.mistakesCount,
      last_practiced_at: v.lastPracticedAt,
      ...(v.createdAt ? { created_at: v.createdAt } : {}),
    }));

    const { data, error } = await supabase.rpc("secure_batch_insert_user_verses", {
      p_token: fencingToken,
      p_batch_id: batchId,
      p_verses: payloadVerses,
    });

    if (error) {
      console.warn("[SupabaseSync] secure_batch_insert_user_verses RPC error:", error.message);
      return null;
    }

    if (typeof data === "number" && Number.isInteger(data) && data >= 0) {
      return data;
    }

    return null;
  } catch (err) {
    console.warn("[SupabaseSync] secure_batch_insert_user_verses exception:", err);
    return null;
  }
}

/**
 * Sync initial profile via Supabase RPC
 */
export async function secureSyncProfile(
  fencingToken: string,
  profile: UserProfile
): Promise<boolean> {
  if (!isSupabaseConfigured) {
    return false;
  }

  if (typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
    return false;
  }

  try {
    const { data, error } = await supabase.rpc("secure_sync_profile", {
      p_token: fencingToken,
      p_hearts: profile.hearts,
      p_max_hearts: profile.maxHearts,
      p_xp: profile.xp,
      p_streak: profile.streak,
      p_max_streak: profile.maxStreak,
      p_last_active_date: profile.lastActiveDate,
      p_last_heart_refill_at: profile.lastHeartRefillAt,
      p_daily_activity: profile.dailyActivity,
      p_game_mode_stats: profile.gameModeStats,
    });

    if (error) {
      console.warn("[SupabaseSync] secure_sync_profile RPC error:", error.message);
      return false;
    }

    if (data === true) {
      return true;
    }

    return false;
  } catch (err) {
    console.warn("[SupabaseSync] secure_sync_profile exception:", err);
    return false;
  }
}

/**
 * Send heartbeat to initial sync lock via Supabase RPC
 */
export async function heartbeatInitialSyncLock(fencingToken: string): Promise<boolean> {
  if (!isSupabaseConfigured) {
    return false;
  }

  if (typeof fencingToken !== "string" || !UUID_REGEX.test(fencingToken)) {
    return false;
  }

  try {
    const { data, error } = await supabase.rpc("heartbeat_initial_sync_lock", {
      p_token: fencingToken,
    });

    if (error) {
      console.warn("[SupabaseSync] heartbeat_initial_sync_lock RPC error:", error.message);
      return false;
    }

    if (data === true) {
      return true;
    }

    return false;
  } catch (err) {
    console.warn("[SupabaseSync] heartbeat_initial_sync_lock exception:", err);
    return false;
  }
}

/**
 * Safely resume or acquire initial sync fencing lock
 */
export async function resumeInitialSyncLock(
  currentFencingToken: string,
  secret: string,
  expectedBatchCount: number
): Promise<string | null> {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (typeof currentFencingToken !== "string" || !UUID_REGEX.test(currentFencingToken)) {
    return null;
  }

  if (typeof secret !== "string" || !HEX_64_REGEX.test(secret)) {
    return null;
  }

  if (typeof expectedBatchCount !== "number" || !Number.isInteger(expectedBatchCount) || expectedBatchCount < 0 || expectedBatchCount > 1000) {
    return null;
  }

  try {
    const isAlive = await heartbeatInitialSyncLock(currentFencingToken);
    if (isAlive) {
      return currentFencingToken;
    }

    const newToken = await acquireInitialSyncLock(secret, expectedBatchCount);
    if (newToken !== null && typeof newToken === "string" && UUID_REGEX.test(newToken)) {
      return newToken;
    }

    return null;
  } catch (err) {
    console.warn("[SupabaseSync] resumeInitialSyncLock exception:", err);
    return null;
  }
}

/**
 * Acquire initial sync lock via Supabase RPC
 */
export async function acquireInitialSyncLock(
  secret: string,
  expectedBatchCount: number
): Promise<string | null> {
  if (!isSupabaseConfigured) {
    return null;
  }

  if (typeof secret !== "string" || !HEX_64_REGEX.test(secret)) {
    return null;
  }

  if (typeof expectedBatchCount !== "number" || !Number.isInteger(expectedBatchCount) || expectedBatchCount < 0 || expectedBatchCount > 1000) {
    return null;
  }

  try {
    const { data, error } = await supabase.rpc("acquire_initial_sync_lock", {
      p_secret: secret,
      p_expected_batch_count: expectedBatchCount,
    });

    if (error) {
      console.warn("[SupabaseSync] acquire_initial_sync_lock RPC error:", error.message);
      return null;
    }

    if (typeof data !== "string" || !UUID_REGEX.test(data)) {
      return null;
    }

    return data;
  } catch (err) {
    console.warn("[SupabaseSync] acquire_initial_sync_lock exception:", err);
    return null;
  }
}

/**
 * Service providing hooks for future Supabase synchronization.
 * Safe to call even when unauthenticated or offline.
 */
export async function fetchRemoteVerses(): Promise<Verse[] | null> {
  if (!isSupabaseConfigured) {
    return null;
  }

  try {
    const { data, error } = await supabase
      .from("verses")
      .select("*")
      .order("created_at", { ascending: true });

    if (error) {
      console.warn("[SupabaseSync] Nepodařilo se načíst verše ze Supabase:", error.message);
      return null;
    }

    if (!data || data.length === 0) {
      return null;
    }

    return data.map((row: RemoteVerseRow) => ({
      id: row.id,
      reference: row.reference,
      text: row.text,
      translation: row.translation || "ČEP",
      category: row.category || "Obecné",
      masteryLevel: row.mastery_level || 1,
      correctCount: (row.review_count || 0) - (row.mistakes_count || 0) > 0 ? (row.review_count || 0) - (row.mistakes_count || 0) : 0,
      mistakesCount: row.mistakes_count || 0,
      lastPracticedAt: row.last_practiced_at || null,
      createdAt: row.created_at || new Date().toISOString(),
    }));
  } catch (err) {
    console.warn("[SupabaseSync] Výjimka při komunikaci se Supabase:", err);
    return null;
  }
}

/**
 * Sync user profile to Supabase if authenticated
 */
export async function syncProfileToRemote(userId: string, profile: UserProfile): Promise<boolean> {
  if (!isSupabaseConfigured || !userId) {
    return false;
  }

  try {
    const { error } = await supabase.from("profiles").upsert({
      id: userId,
      hearts: profile.hearts,
      max_hearts: profile.maxHearts,
      xp: profile.xp,
      streak: profile.streak,
      last_active_date: profile.lastActiveDate,
      updated_at: new Date().toISOString(),
    });

    if (error) {
      console.warn("[SupabaseSync] Chyba synchronizace profilu:", error.message);
      return false;
    }

    return true;
  } catch (err) {
    console.warn("[SupabaseSync] Výjimka při synchronizaci profilu:", err);
    return false;
  }
}
