import React, { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo } from "react";
import { User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Verse, UserProfile, VersikState, DailyActivityItem, GameModeStats } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";
import {
  loadLocalStateWithSession,
  saveLocalStateSafe,
  calculateUpdatedStreak,
  PersistenceSession,
} from "@/services/storage";

export interface NewVerseInput {
  reference: string;
  text: string;
  translation?: string;
  category?: string;
}

export interface VersikContextValue {
  verses: Verse[];
  profile: UserProfile;
  isInitialized: boolean;
  syncStatus: "local" | "syncing" | "synced" | "error";
  isPersistenceBlocked: boolean;
  // Auth state
  user: User | null;
  authLoading: boolean;
  isSupabaseConfigured: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  // Verse management
  addVerse: (input: NewVerseInput) => Verse;
  updateVerse: (id: string, updates: Partial<Verse>) => void;
  deleteVerse: (id: string) => void;
  getVerseById: (id: string) => Verse | undefined;
  // Learning & practice results
  recordPracticeResult: (
    verseId: string,
    isCorrect: boolean,
    customXp?: number,
    gameMode?: keyof GameModeStats
  ) => { heartsDecreased: boolean; xpEarned: number; newMasteryLevel: number };
  recordVanishingAssessment: (
    verseId: string,
    score: number,
    xpEarned: number
  ) => { xpEarned: number; newMasteryLevel: number };
  // Hearts & XP & Streak
  useHeart: () => boolean;
  refillHearts: (amount?: number) => void;
  addXp: (amount: number) => void;
  touchStreak: () => void;
  // Reset & CSV
  resetToDefaults: () => void;
  exportToCsv: () => string;
  importFromCsv: (csvText: string) => { added: number; errors: string[] };
}

const VersikContext = createContext<VersikContextValue | undefined>(undefined);

export const VersikProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Initialize state and session once using lazy initializer to handle StrictMode safely
  const [initialData] = useState(() => loadLocalStateWithSession());
  const [state, setState] = useState<VersikState>(initialData.state);
  const sessionRef = useRef<PersistenceSession>(initialData.session);
  const initialSanitizedJsonRef = useRef<string>(JSON.stringify(initialData.state));

  const [isInitialized, setIsInitialized] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"local" | "syncing" | "synced" | "error">(
    initialData.status === "error" ? "error" : "local"
  );
  
  // Auth states
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  // Track latest save operation sequence ID to discard stale responses
  const saveSequenceRef = useRef(0);
  // Flag to permanently disable automatic saving if conflict or unrecoverable error occurs
  const saveDisabledRef = useRef(initialData.status === "error");

  // Initialize Supabase auth session & listener
  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) {
          console.error("Error getting session:", error.message);
        }
        if (isMounted) {
          setUser(session?.user ?? null);
          if (session?.user) {
            await ensureAndLoadProfile(session.user);
          }
        }
      } catch (err) {
        console.error("Auth init exception:", err);
      } finally {
        if (isMounted) {
          setAuthLoading(false);
        }
      }
    }

    initAuth();

    const { data: authListener } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (isMounted) {
        const currentUser = session?.user ?? null;
        setUser(currentUser);
        setAuthLoading(false);

        if (event === "SIGNED_IN" && currentUser) {
          await ensureAndLoadProfile(currentUser);
        } else if (event === "SIGNED_OUT") {
          // Keep local state intact as per requirement ("Odhlášení nesmí smazat lokální data.")
          // Preserve current syncStatus if synced/error or reset to local
        }
      }
    });

    return () => {
      isMounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  // Ensure profile exists in Supabase table "profiles" or fetch it
  async function ensureAndLoadProfile(authUser: User) {
    try {
      const { data: existingProfile, error: fetchError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", authUser.id)
        .maybeSingle();

      if (fetchError) {
        console.error("Error fetching profile from Supabase:", fetchError.message);
        setSyncStatus("error");
        return;
      }

      if (!existingProfile) {
        console.error("Error: Cloud profile missing for authenticated user. Automatic creation from local state is forbidden.");
        setSyncStatus("error");
      } else {
        // Profile exists - sync status
        setSyncStatus("synced");
      }
    } catch (err) {
      console.error("Profile sync exception:", err);
      setSyncStatus("error");
    }
  }

  const refreshProfile = async () => {
    if (!user) return;
    await ensureAndLoadProfile(user);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  // Safe persistence effect with OCC, FIFO queue and StrictMode safeguards
  useEffect(() => {
    if (!isInitialized) {
      setIsInitialized(true);
      return;
    }

    if (saveDisabledRef.current) {
      return;
    }

    const currentJson = JSON.stringify(state);

    // If this is the very first check after initialization, compare against the initial sanitized snapshot
    // to prevent unneeded first write when loadLocalStateWithSession returned sanitized state differing from raw JSON.
    if (initialSanitizedJsonRef.current !== null) {
      const initialSnapshot = initialSanitizedJsonRef.current;
      initialSanitizedJsonRef.current = null; // consume once
      if (currentJson === initialSnapshot) {
        return;
      }
    }

    const lastConfirmed = sessionRef.current.getLastConfirmedJson();

    // If state hasn't changed from the last confirmed baseline, skip saving
    if (currentJson === lastConfirmed) {
      return;
    }

    const sequenceId = ++saveSequenceRef.current;

    saveLocalStateSafe(state, sessionRef.current).then((result) => {
      if (result.status !== "success") {
        saveDisabledRef.current = true;
      }

      if (sequenceId !== saveSequenceRef.current) {
        return;
      }

      if (result.status === "success") {
        if (syncStatus === "error") {
          setSyncStatus("local");
        }
      } else {
        setSyncStatus("error");
      }
    });
  }, [state, isInitialized]);

  // Touch streak when app loads or activity happens
  const touchStreak = useCallback(() => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    setState((prev) => {
      const { newStreak, newMaxStreak, todayStr } = calculateUpdatedStreak(
        prev.profile.streak,
        prev.profile.maxStreak,
        prev.profile.lastActiveDate
      );
      if (prev.profile.lastActiveDate === todayStr && prev.profile.streak === newStreak && prev.profile.maxStreak === newMaxStreak) {
        return prev;
      }
      return {
        ...prev,
        profile: {
          ...prev.profile,
          streak: newStreak,
          maxStreak: newMaxStreak,
          lastActiveDate: todayStr,
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }, []);

  // Add a new verse
  const addVerse = useCallback((input: NewVerseInput): Verse | null => {
    if (saveDisabledRef.current || syncStatus === "error") {
      return null;
    }
    const newVerse: Verse = {
      id: `verse-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      reference: input.reference.trim(),
      text: input.text.trim(),
      translation: input.translation?.trim() || "ČEP",
      category: input.category?.trim() || "Obecné",
      masteryLevel: 1,
      correctCount: 0,
      mistakesCount: 0,
      lastPracticedAt: null,
      createdAt: new Date().toISOString(),
    };

    setState((prev) => ({
      ...prev,
      verses: [newVerse, ...prev.verses],
    }));

    return newVerse;
  }, []);

  // Update existing verse
  const updateVerse = useCallback((id: string, updates: Partial<Verse>) => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    setState((prev) => ({
      ...prev,
      verses: prev.verses.map((v) => (v.id === id ? { ...v, ...updates } : v)),
    }));
  }, []);

  // Delete verse
  const deleteVerse = useCallback((id: string) => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    setState((prev) => ({
      ...prev,
      verses: prev.verses.filter((v) => v.id !== id),
    }));
  }, []);

  // Get single verse
  const getVerseById = useCallback(
    (id: string) => state.verses.find((v) => v.id === id),
    [state.verses]
  );

  // Use 1 heart
  const useHeart = useCallback((): boolean => {
    if (saveDisabledRef.current || syncStatus === "error") return false;
    let decreased = false;
    setState((prev) => {
      if (prev.profile.hearts <= 0) {
        return prev;
      }
      decreased = true;
      const nextHearts = Math.max(0, prev.profile.hearts - 1);
      return {
        ...prev,
        profile: {
          ...prev.profile,
          hearts: nextHearts,
          updatedAt: new Date().toISOString(),
        },
      };
    });
    return decreased;
  }, []);

  // Refill hearts (default to full = 5)
  const refillHearts = useCallback((amount?: number) => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    setState((prev) => {
      const targetHearts = amount !== undefined 
        ? Math.min(prev.profile.maxHearts, prev.profile.hearts + amount)
        : prev.profile.maxHearts;

      return {
        ...prev,
        profile: {
          ...prev.profile,
          hearts: targetHearts,
          lastHeartRefillAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }, []);

  // Add XP points
  const addXp = useCallback((amount: number) => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    if (amount <= 0) return;
    setState((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        xp: prev.profile.xp + amount,
        updatedAt: new Date().toISOString(),
      },
    }));
  }, []);

  // Helper to update daily activity and game mode stats in state builder
  const updateProfileActivityAndStats = (
    profile: UserProfile,
    isCorrect: boolean,
    calculatedXp: number,
    gameMode?: keyof GameModeStats
  ): UserProfile => {
    const { newStreak, newMaxStreak, todayStr } = calculateUpdatedStreak(
      profile.streak,
      profile.maxStreak,
      profile.lastActiveDate
    );

    const existingDay = profile.dailyActivity[todayStr] || {
      date: todayStr,
      practicesCount: 0,
      correctCount: 0,
      mistakesCount: 0,
      xpEarned: 0,
    };

    const updatedDay: DailyActivityItem = {
      ...existingDay,
      practicesCount: existingDay.practicesCount + 1,
      correctCount: existingDay.correctCount + (isCorrect ? 1 : 0),
      mistakesCount: existingDay.mistakesCount + (isCorrect ? 0 : 1),
      xpEarned: existingDay.xpEarned + calculatedXp,
    };

    const newDailyActivity = {
      ...profile.dailyActivity,
      [todayStr]: updatedDay,
    };

    const newGameModeStats: GameModeStats = { ...profile.gameModeStats };
    if (gameMode && newGameModeStats[gameMode] !== undefined) {
      newGameModeStats[gameMode] += 1;
    }

    return {
      ...profile,
      streak: newStreak,
      maxStreak: newMaxStreak,
      lastActiveDate: todayStr,
      dailyActivity: newDailyActivity,
      gameModeStats: newGameModeStats,
      updatedAt: new Date().toISOString(),
    };
  };

  // Record practice outcome for a specific verse (standard modes)
  const recordPracticeResult = useCallback(
    (
      verseId: string,
      isCorrect: boolean,
      customXp?: number,
      gameMode?: keyof GameModeStats
    ) => {
      if (saveDisabledRef.current || syncStatus === "error") {
        return { heartsDecreased: false, xpEarned: 0, newMasteryLevel: 1 };
      }
      const nowIso = new Date().toISOString();
      let heartsDecreased = false;
      let calculatedXp = 0;
      let targetMastery = 1;

      setState((prev) => {
        let newHearts = prev.profile.hearts;
        if (!isCorrect) {
          if (newHearts > 0) {
            newHearts -= 1;
            heartsDecreased = true;
          }
        } else {
          calculatedXp = customXp !== undefined ? customXp : 10;
        }

        const newXp = prev.profile.xp + calculatedXp;

        const updatedVerses = prev.verses.map((verse) => {
          if (verse.id !== verseId) return verse;

          const newCorrect = verse.correctCount + (isCorrect ? 1 : 0);
          const newMistakes = verse.mistakesCount + (isCorrect ? 0 : 1);

          let mastery = verse.masteryLevel;
          if (isCorrect) {
            if (newCorrect >= 10) mastery = 5;
            else if (newCorrect >= 7) mastery = Math.max(mastery, 4);
            else if (newCorrect >= 4) mastery = Math.max(mastery, 3);
            else if (newCorrect >= 2) mastery = Math.max(mastery, 2);
            else mastery = Math.max(mastery, 1);
          } else {
            if (newMistakes > newCorrect * 2 && mastery > 1) {
              mastery = Math.max(1, mastery - 1);
            }
          }
          targetMastery = mastery;

          return {
            ...verse,
            masteryLevel: mastery,
            correctCount: newCorrect,
            mistakesCount: newMistakes,
            lastPracticedAt: nowIso,
          };
        });

        const updatedProfileRaw = {
          ...prev.profile,
          hearts: newHearts,
          xp: newXp,
        };

        const updatedProfile = updateProfileActivityAndStats(
          updatedProfileRaw,
          isCorrect,
          calculatedXp,
          gameMode
        );

        return {
          ...prev,
          profile: updatedProfile,
          verses: updatedVerses,
        };
      });

      return { heartsDecreased, xpEarned: calculatedXp, newMasteryLevel: targetMastery };
    },
    []
  );

  // Safe method for Vanishing text or self-assessment without hearts deduction
  const recordVanishingAssessment = useCallback(
    (verseId: string, score: number, xpEarned: number) => {
      if (saveDisabledRef.current || syncStatus === "error") {
        return { xpEarned: 0, newMasteryLevel: 1 };
      }
      const nowIso = new Date().toISOString();
      const isCorrect = score > 1;
      let targetMastery = 1;

      setState((prev) => {
        const newXp = prev.profile.xp + xpEarned;

        const updatedVerses = prev.verses.map((verse) => {
          if (verse.id !== verseId) return verse;

          const newCorrect = verse.correctCount + (isCorrect ? 1 : 0);
          const newMistakes = verse.mistakesCount + (isCorrect ? 0 : 1);

          let mastery = verse.masteryLevel;
          if (isCorrect) {
            if (newCorrect >= 10) mastery = 5;
            else if (newCorrect >= 7) mastery = Math.max(mastery, 4);
            else if (newCorrect >= 4) mastery = Math.max(mastery, 3);
            else if (newCorrect >= 2) mastery = Math.max(mastery, 2);
            else mastery = Math.max(mastery, 1);
          } else {
            if (newMistakes > newCorrect * 2 && mastery > 1) {
              mastery = Math.max(1, mastery - 1);
            }
          }
          targetMastery = mastery;

          return {
            ...verse,
            masteryLevel: mastery,
            correctCount: newCorrect,
            mistakesCount: newMistakes,
            lastPracticedAt: nowIso,
          };
        });

        const updatedProfileRaw = {
          ...prev.profile,
          xp: newXp,
        };

        const updatedProfile = updateProfileActivityAndStats(
          updatedProfileRaw,
          isCorrect,
          xpEarned,
          "vanishing"
        );

        return {
          ...prev,
          profile: updatedProfile,
          verses: updatedVerses,
        };
      });

      return { xpEarned, newMasteryLevel: targetMastery };
    },
    []
  );

  // Reset to initial factory defaults
  const resetToDefaults = useCallback(() => {
    if (saveDisabledRef.current || syncStatus === "error") return;
    const fresh: VersikState = {
      profile: { ...DEFAULT_PROFILE, updatedAt: new Date().toISOString() },
      verses: [...DEFAULT_VERSES],
      version: 2,
    };
    setState(fresh);
  }, []);

  // Export to CSV with UTF-8 BOM for Czech diacritics
  const exportToCsv = useCallback((): string => {
    const BOM = "\uFEFF";
    const header = "Reference;Text;Překlad;Kategorie;Úroveň;Správně;Chybně\n";
    const rows = state.verses
      .map((v) => {
        const safeRef = `"${v.reference.replace(/"/g, '""')}"`;
        const safeText = `"${v.text.replace(/"/g, '""')}"`;
        const safeTrans = `"${v.translation.replace(/"/g, '""')}"`;
        const safeCat = `"${v.category.replace(/"/g, '""')}"`;
        return `${safeRef};${safeText};${safeTrans};${safeCat};${v.masteryLevel};${v.correctCount};${v.mistakesCount}`;
      })
      .join("\n");

    return BOM + header + rows;
  }, [state.verses]);

  // Import from CSV
  const importFromCsv = useCallback((csvText: string): { added: number; errors: string[] } => {
    if (saveDisabledRef.current || syncStatus === "error") {
      return { added: 0, errors: ["Ukládání dat selhalo. Import je zablokován."] };
    }
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      return { added: 0, errors: ["Soubor je prázdný."] };
    }

    const errors: string[] = [];
    const newVerses: Verse[] = [];

    const startIndex = lines[0].toLowerCase().includes("reference") || lines[0].toLowerCase().includes("text") ? 1 : 0;

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i];
      const parts: string[] = [];
      let current = "";
      let inQuotes = false;

      for (let c = 0; c < line.length; c++) {
        const char = line[c];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ";" && !inQuotes) {
          parts.push(current.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
          current = "";
        } else {
          current += char;
        }
      }
      parts.push(current.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));

      if (parts.length < 2) {
        errors.push(`Řádek ${i + 1}: Chybí povinná pole (odkaz a text).`);
        continue;
      }

      const reference = parts[0]?.trim();
      const text = parts[1]?.trim();
      const translation = parts[2]?.trim() || "ČEP";
      const category = parts[3]?.trim() || "Obecné";

      if (!reference || !text) {
        errors.push(`Řádek ${i + 1}: Prázdný odkaz nebo text verše.`);
        continue;
      }

      newVerses.push({
        id: `verse-csv-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
        reference,
        text,
        translation,
        category,
        masteryLevel: 1,
        correctCount: 0,
        mistakesCount: 0,
        lastPracticedAt: null,
        createdAt: new Date().toISOString(),
      });
    }

    if (newVerses.length > 0) {
      setState((prev) => ({
        ...prev,
        verses: [...newVerses, ...prev.verses],
      }));
    }

    return { added: newVerses.length, errors };
  }, []);

  const isPersistenceBlocked = syncStatus === "error" || saveDisabledRef.current;

  const value = useMemo<VersikContextValue>(
    () => ({
      verses: state.verses,
      profile: state.profile,
      isInitialized,
      syncStatus,
      isPersistenceBlocked,
      user,
      authLoading,
      isSupabaseConfigured,
      signOut,
      refreshProfile,
      addVerse,
      updateVerse,
      deleteVerse,
      getVerseById,
      recordPracticeResult,
      recordVanishingAssessment,
      useHeart,
      refillHearts,
      addXp,
      touchStreak,
      resetToDefaults,
      exportToCsv,
      importFromCsv,
    }),
    [
      state.verses,
      state.profile,
      isInitialized,
      syncStatus,
      isPersistenceBlocked,
      user,
      authLoading,
      signOut,
      refreshProfile,
      addVerse,
      updateVerse,
      deleteVerse,
      getVerseById,
      recordPracticeResult,
      recordVanishingAssessment,
      useHeart,
      refillHearts,
      addXp,
      touchStreak,
      resetToDefaults,
      exportToCsv,
      importFromCsv,
    ]
  );

  return <VersikContext.Provider value={value}>{children}</VersikContext.Provider>;
};

export function useVersik(): VersikContextValue {
  const context = useContext(VersikContext);
  if (!context) {
    throw new Error("useVersik musí být použit uvnitř <VersikProvider>");
  }
  return context;
}
