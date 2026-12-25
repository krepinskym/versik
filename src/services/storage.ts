/**
 * Calculate streak update based on today's date and return new streak + max streak update
 */
export function calculateUpdatedStreak(currentStreak: number, currentMaxStreak: number, lastActiveDate: string | null, referenceTimestamp?: string): { newStreak: number; newMaxStreak: number; todayStr: string } {
  const today = referenceTimestamp ? new Date(referenceTimestamp) : new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  const todayStr = `${year}-${month}-${day}`;

  let newStreak = currentStreak;
  if (!lastActiveDate) {
    newStreak = 1;
  } else if (lastActiveDate === todayStr) {
    newStreak = currentStreak > 0 ? currentStreak : 1;
  } else {
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yYear = yesterday.getFullYear();
    const yMonth = String(yesterday.getMonth() + 1).padStart(2, "0");
    const yDay = String(yesterday.getDate()).padStart(2, "0");
    const yesterdayStr = `${yYear}-${yMonth}-${yDay}`;

    if (lastActiveDate === yesterdayStr) {
      newStreak = currentStreak + 1;
    } else {
      newStreak = 1;
    }
  }

  const newMaxStreak = Math.max(currentMaxStreak, newStreak);
  return { newStreak, newMaxStreak, todayStr };
}

export function generateEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0;
    const v = c === "x" ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
