import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Verse, UserProfile } from "@/types/versik";

const HEX_64_REGEX = /^[0-9a-f]{64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[4][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

    return data.map((row: any) => ({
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
