import { describe, expect, it } from "vitest";
import { DEFAULT_VERSES } from "@/data/defaultVerses";

describe("new-user default library", () => {
  it("contains exactly the six requested ČEP verses with new progress", () => {
    expect(DEFAULT_VERSES).toHaveLength(6);
    expect(DEFAULT_VERSES.map((verse) => verse.reference)).toEqual([
      "Jan 3:16",
      "Žalm 23:1",
      "Filipským 4:13",
      "Přísloví 3:5–6",
      "Římanům 8:28",
      "Matouš 6:33",
    ]);
    expect(new Set(DEFAULT_VERSES.map((verse) => verse.id)).size).toBe(6);
    for (const verse of DEFAULT_VERSES) {
      expect(verse.translation).toBe("ČEP");
      expect(verse.masteryLevel).toBe(1);
      expect(verse.correctCount).toBe(0);
      expect(verse.mistakesCount).toBe(0);
      expect(verse.lastPracticedAt).toBeNull();
    }
  });
});
