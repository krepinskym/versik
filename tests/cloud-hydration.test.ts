import { describe, expect, it } from "vitest";
import { mapCloudProfile, mapCloudVerses } from "@/services/cloudHydration";

const profileRow = {
  hearts: 3,
  max_hearts: 5,
  xp: 120,
  streak: 4,
  max_streak: 9,
  last_active_date: "2025-01-10",
  last_heart_refill_at: "2025-01-10T10:00:00.000Z",
  daily_activity: {
    "2025-01-10": {
      date: "2025-01-10",
      practicesCount: 3,
      correctCount: 2,
      mistakesCount: 1,
      xpEarned: 20,
    },
  },
  game_mode_stats: { order: 2, blanks: 3, quiz: 4, vanishing: 5 },
  updated_at: "2025-01-10T10:00:00.000Z",
};

describe("cloud hydration mapping", () => {
  it("maps a complete cloud profile into the local profile model", () => {
    expect(mapCloudProfile(profileRow)).toEqual({
      hearts: 3,
      maxHearts: 5,
      xp: 120,
      streak: 4,
      maxStreak: 9,
      lastActiveDate: "2025-01-10",
      lastHeartRefillAt: "2025-01-10T10:00:00.000Z",
      updatedAt: "2025-01-10T10:00:00.000Z",
      dailyActivity: profileRow.daily_activity,
      gameModeStats: profileRow.game_mode_stats,
    });
  });

  it("rejects invalid profile data instead of falling back to local data", () => {
    expect(mapCloudProfile({ ...profileRow, xp: -1 })).toBeNull();
    expect(mapCloudProfile({ ...profileRow, game_mode_stats: null })).toBeNull();
  });

  it("maps user verses and preserves the local_id identity", () => {
    expect(mapCloudVerses([{
      id: "server-id",
      local_id: "local-id",
      reference: "Jan 3:16",
      text: "Text",
      translation: "ČEP",
      category: "Naděje",
      mastery_level: 4,
      correct_count: 8,
      mistakes_count: 2,
      last_practiced_at: "2025-01-10T10:00:00.000Z",
      created_at: "2025-01-01T00:00:00.000Z",
    }])).toEqual([{
      id: "local-id",
      reference: "Jan 3:16",
      text: "Text",
      translation: "ČEP",
      category: "Naděje",
      masteryLevel: 4,
      correctCount: 8,
      mistakesCount: 2,
      lastPracticedAt: "2025-01-10T10:00:00.000Z",
      createdAt: "2025-01-01T00:00:00.000Z",
    }]);
  });

  it("distinguishes a genuinely empty cloud account from invalid data", () => {
    expect(mapCloudVerses([])).toEqual([]);
    expect(mapCloudVerses(null)).toBeNull();
  });

  it("rejects duplicate local IDs and invalid verse rows", () => {
    const row = { id: "same", reference: "Ref", text: "Text" };
    expect(mapCloudVerses([row, row])).toBeNull();
    expect(mapCloudVerses([{ id: "one", reference: "", text: "Text" }])).toBeNull();
  });
});
