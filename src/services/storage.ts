/**
 * Loads local state and session with strict version 3 and strict sanitization.
 * If any validation fails, preserves raw content and returns error status with blocked session.
 * Never writes to localStorage. Version 2 returns an error status and blocks session.
 */
export function loadLocalStateWithSession(storageKey: string = STORAGE_KEY): LocalStateLoadResult {
  let raw: string | null = null;
  const fallbackState: VersikState = {
    profile: { ...DEFAULT_PROFILE },
    verses: [...DEFAULT_VERSES],
    outbox: [],
    version: CURRENT_VERSION,
  };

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
      const session = createPersistenceSession(storageKey, raw, "error");
      session.block();
      return { state: fallbackState, session, status: "error" };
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

  try {
    return await navigator.locks.request(
      "versik_state_write",
      { mode: "exclusive" },
      async () => {
        let raw: string | null = null;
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
    const session = createPersistenceSession(storageKey, null, "error");
    session.block();
    return { state: fallbackState, session, status: "error" };
  }
}
