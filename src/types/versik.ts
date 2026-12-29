export interface Verse {
  id: string;
  reference: string;
  text: string;
  translation: string;
  category: string;
  masteryLevel: number; // 1 to 5 (1 = Začátečník, 5 = Mistr)
  correctCount: number;
  mistakesCount: number;
  lastPracticedAt: string | null; // ISO timestamp
  createdAt?: string; // ISO timestamp
 }

export interface DailyActivityItem {
  date: string; // YYYY-MM-DD
  practicesCount: number;
  correctCount: number;
  mistakesCount: number;
  xpEarned: number;
}

export interface GameModeStats {
  order: number;
  blanks: number;
  quiz: number;
  vanishing: number;
}

export interface UserProfile {
  hearts: number; // výchozí 5
  maxHearts: number; // 5
  xp: number; // výchozí 0
  streak: number; // aktuální série dní
  maxStreak: number; // nejdelší dosažená denní série
  lastActiveDate: string | null; // datum YYYY-MM-DD
  lastHeartRefillAt: string | null; // čas pro regeneraci srdíček
  updatedAt: string;
  dailyActivity: Record<string, DailyActivityItem>; // key: YYYY-MM-DD
  gameModeStats: GameModeStats;
}

export type OutboxEventType =
  | "VERSE_CREATED"
  | "VERSE_UPDATED"
  | "VERSE_DELETED"
  | "PRACTICE_RECORDED"
  | "VANISHING_RECORDED"
  | "XP_ADDED"
  | "STREAK_TOUCHED"
  | "HEARTS_REFILLED"
  | "HEART_USED"
  | "STATE_RESET";

export interface OutboxEvent {
  event_id: string; // stabilní unikátní event_id (UUID v4)
  event_type: OutboxEventType;
  created_at: string; // ISO timestamp
  payload: Record<string, unknown>;
  status: "pending" | "processing" | "synced" | "failed";
}

export interface VersikState {
  profile: UserProfile;
  verses: Verse[];
  outbox: OutboxEvent[];
  version: number;
}
