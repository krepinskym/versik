import { Verse } from "@/types/versik";

/**
 * Intelligent verse selection algorithm for Veršík lessons (5 or 10 verses).
 * 
 * Priorities:
 * 1. Verses never practiced (lastPracticedAt === null or correctCount + mistakesCount === 0)
 * 2. Lowest mastery level (masteryLevel 1, 2...)
 * 3. High error ratio relative to correct answers (mistakesCount / (correctCount + mistakesCount + 1))
 * 4. Longest time since last practiced (or never practiced)
 * 5. Verses needing reinforcement
 * 
 * Ensures balanced selection without picking only one verse repeatedly.
 */
export function selectIntelligentVerses(allVerses: Verse[], targetCount: number): Verse[] {
  if (!allVerses || allVerses.length === 0) {
    return [];
  }

  // If library has fewer verses than target count, return all available verses in a randomized/scored order
  if (allVerses.length <= targetCount) {
    return [...allVerses].sort(() => Math.random() - 0.5);
  }

  const now = Date.now();

  // Score each verse for practice priority
  const scoredVerses = allVerses.map((verse) => {
    let priorityScore = 0;

    // Priority 1: Never practiced
    const totalPractices = verse.correctCount + verse.mistakesCount;
    if (verse.lastPracticedAt === null || totalPractices === 0) {
      priorityScore += 1000;
    }

    // Priority 2: Lowest mastery level (level 1 gets +300, level 2 gets +200, etc.)
    const masteryPenalty = (6 - verse.masteryLevel) * 70;
    priorityScore += masteryPenalty;

    // Priority 3: High error ratio
    if (totalPractices > 0) {
      const errorRatio = verse.mistakesCount / totalPractices;
      priorityScore += errorRatio * 250;
    }

    // Priority 4: Time since last practiced (older or never practiced gets higher priority)
    if (verse.lastPracticedAt) {
      const lastTime = new Date(verse.lastPracticedAt).getTime();
      const hoursSincePracticed = (now - lastTime) / (1000 * 60 * 60);
      // Cap at 200 points for time
      priorityScore += Math.min(200, hoursSincePracticed * 2);
    } else {
      priorityScore += 200;
    }

    // Add a small random jitter (0 to 30) to ensure variety across sessions while preserving determinism/priority
    const randomJitter = Math.random() * 30;
    priorityScore += randomJitter;

    return {
      verse,
      score: priorityScore,
    };
  });

  // Sort descending by score
  scoredVerses.sort((a, b) => b.score - a.score);

  // Take top N verses
  const selected = scoredVerses.slice(0, targetCount).map((item) => item.verse);

  // Shuffle the final selected group slightly so they don't always appear in the exact same order
  return selected.sort(() => Math.random() - 0.5);
}
