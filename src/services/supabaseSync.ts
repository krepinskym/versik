import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Verse, UserProfile } from "@/types/versik";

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
