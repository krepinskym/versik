/**
 * Calculates updated streak based on last active date and current date (local timezone).
 */
export function calculateUpdatedStreak(
  streak: number,
  maxStreak: number,
  lastActiveDate: string | null,
  timestampIso?: string
): { newStreak: number; newMaxStreak: number; todayStr: string } {
  const targetDate = timestampIso ? new Date(timestampIso) : new Date();
  const year = targetDate.getFullYear();
  const month = String(targetDate.getMonth() + 1).padStart(2, "0");
  const day = String(targetDate.getDate()).padStart(2, "0");
  const todayStr = `${year}-${month}-${day}`;

  if (!lastActiveDate || !DATE_REGEX.test(lastActiveDate)) {
    const newStreak = 1;
    const newMaxStreak = Math.max(maxStreak, newStreak);
    return { newStreak, newMaxStreak, todayStr };
  }

  if (lastActiveDate === todayStr) {
    const newMaxStreak = Math.max(maxStreak, streak);
    return { newStreak: streak, newMaxStreak, todayStr };
  }

  // Parse lastActiveDate in local time
  const [lYear, lMonth, lDay] = lastActiveDate.split("-").map(Number);
  const lastDateObj = new Date(lYear, lMonth - 1, lDay);
  const currentDateObj = new Date(year, targetDate.getMonth(), targetDate.getDate());

  const diffTime = currentDateObj.getTime() - lastDateObj.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  let newStreak = streak;
  if (diffDays === 1) {
    newStreak = streak + 1;
  } else {
    newStreak = 1;
  }

  const newMaxStreak = Math.max(maxStreak, newStreak);
  return { newStreak, newMaxStreak, todayStr };
}

/**
 * Asynchronously initializes local state, performing version 2 -> 3 migration securely under Web Lock "versik_state_write".
 */
export async function initializeLocalStateSafeAsync(storageKey: string = STORAGE_KEY): Promise<LocalStateLoadResult> {
  const fallbackState: VersikState = {
    profile: { ...DEFAULT_PROFILE },
    verses: [...DEFAULT_VERSES],
    outbox: [],
    version: CURRENT_VERSION,
  };

  if (typeof navigator === "undefined" || !navigator.locks || typeof navigator.locks.request !== "function") {
    const session = createPersistenceSession(storageKey, null, "error");
    session.block();
    return { state: fallbackState, session, status: "error" };
  }

  let raw: string | null = null;
  try {
    return await navigator.locks.request(
      "versik_state_write",
      { mode: "exclusive" },
      async () => {
        try {
          raw = localStorage.getItem(storageKey);
          if (raw === null) {
            const session = createPersistenceSession(storageKey, null, "ready");
            return { state: fallbackState, session, status: "ready" };
          }

          let parsed: any;
          try {
            parsed = JSON.parse(raw);
          } catch {
            const session = createPersistenceSession(storageKey, raw, "error");
            session.block();
            return { state: fallbackState, session, status: "error" };
          }

          if (!parsed || typeof parsed !== "object") {
            const session = createPersistenceSession(storageKey, raw, "error");
            session.block();
            return { state: fallbackState, session, status: "error" };
          }

          if (parsed.version === 2) {
            const v2AllowedRootKeys = new Set(["version", "profile", "verses"]);
            for (const rootKey of Object.keys(parsed)) {
              if (!v2AllowedRootKeys.has(rootKey)) {
                const session = createPersistenceSession(storageKey, raw, "error");
                session.block();
                return { state: fallbackState, session, status: "error" };
              }
            }

            let profile: UserProfile;
            let verses: Verse[];
            let outbox: OutboxEvent[];
            try {
              profile = sanitizeProfile(parsed.profile);
              verses = sanitizeVerses(parsed.verses);
              outbox = sanitizeOutbox([]);
            } catch {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            const migratedState: VersikState = {
              version: CURRENT_VERSION,
              profile,
              verses,
              outbox,
            };

            let migratedJson: string;
            try {
              migratedJson = JSON.stringify(migratedState);
            } catch {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            let currentRawBeforeWrite: string | null = null;
            try {
              currentRawBeforeWrite = localStorage.getItem(storageKey);
            } catch {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            if (currentRawBeforeWrite !== raw) {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            try {
              localStorage.setItem(storageKey, migratedJson);
            } catch {
              let verifyAfterSet: string | null = null;
              try {
                verifyAfterSet = localStorage.getItem(storageKey);
              } catch {
                const session = createPersistenceSession(storageKey, raw, "error");
                session.block();
                return { state: fallbackState, session, status: "error" };
              }

              if (verifyAfterSet === migratedJson) {
                const session = createPersistenceSession(storageKey, migratedJson, "ready");
                return { state: migratedState, session, status: "ready" };
              }
              if (verifyAfterSet === raw) {
                const session = createPersistenceSession(storageKey, raw, "error");
                session.block();
                return { state: fallbackState, session, status: "error" };
              }
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            let verifyJson: string | null = null;
            try {
              verifyJson = localStorage.getItem(storageKey);
            } catch {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            if (verifyJson !== migratedJson) {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }

            const session = createPersistenceSession(storageKey, migratedJson, "ready");
            return { state: migratedState, session, status: "ready" };
          }

          if (parsed.version !== CURRENT_VERSION) {
            const session = createPersistenceSession(storageKey, raw, "error");
            session.block();
            return { state: fallbackState, session, status: "error" };
          }

          const allowedRootKeys = new Set(["version", "profile", "verses", "outbox"]);
          for (const rootKey of Object.keys(parsed)) {
            if (!allowedRootKeys.has(rootKey)) {
              const session = createPersistenceSession(storageKey, raw, "error");
              session.block();
              return { state: fallbackState, session, status: "error" };
            }
          }

          const profile = sanitizeProfile(parsed.profile);
          const verses = sanitizeVerses(parsed.verses);
          const outbox = sanitizeOutbox(parsed.outbox);

          const state: VersikState = {
            profile,
            verses,
            outbox,
            version: CURRENT_VERSION,
          };

          const session = createPersistenceSession(storageKey, raw, "ready");
          return { state, session, status: "ready" };
        } catch {
          const session = createPersistenceSession(storageKey, raw, "error");
          session.block();
          return { state: fallbackState, session, status: "error" };
        }
      }
    );
  } catch {
    const session = createPersistenceSession(storageKey, raw, "error");
    session.block();
    return { state: fallbackState, session, status: "error" };
  }
}
