import { beforeEach, describe, expect, it, vi } from "vitest";

const mockState = vi.hoisted(() => ({
  profile: {
    hearts: 5,
    max_hearts: 5,
    xp: 10,
    streak: 1,
    max_streak: 1,
    last_active_date: null,
    last_heart_refill_at: null,
    daily_activity: {},
    game_mode_stats: { order: 0, blanks: 0, quiz: 0, vanishing: 0 },
    updated_at: "2025-01-01T00:00:00.000Z",
  } as unknown,
  profileError: null as unknown,
  verses: [] as unknown,
  versesError: null as unknown,
}));

vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  supabase: {
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: mockState.profile, error: mockState.profileError }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: async () => ({ data: mockState.verses, error: mockState.versesError }),
        }),
      };
    },
  },
}));

import { loadCloudAccount } from "@/services/cloudHydration";

describe("cloud account loader", () => {
  beforeEach(() => {
    mockState.profileError = null;
    mockState.versesError = null;
    mockState.verses = [];
  });

  it("loads a profile and an empty verse collection as a successful empty account", async () => {
    await expect(loadCloudAccount("11111111-1111-4111-8111-111111111111")).resolves.toMatchObject({
      status: "success",
      verses: [],
    });
  });

  it("returns an error when the profile request fails", async () => {
    mockState.profileError = { message: "offline" };
    await expect(loadCloudAccount("11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      status: "error",
      message: "Cloudový profil se nepodařilo načíst.",
    });
  });

  it("returns an error when the verse request fails instead of treating it as empty", async () => {
    mockState.versesError = { message: "offline" };
    await expect(loadCloudAccount("11111111-1111-4111-8111-111111111111")).resolves.toEqual({
      status: "error",
      message: "Cloudové verše se nepodařilo načíst.",
    });
  });
});
