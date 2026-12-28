import type {
  IdentityFence,
  ScopedPersistenceResult,
  SessionFence,
  StorageContext,
  TransitionMarker,
} from "@/types/identity";
import { IDENTITY_MARKER_KEY, IDENTITY_OWNERSHIP_LOCK, type CurrentSession, type IdentityLockProvider, type IdentitySessionProvider, type IdentityStorageProvider } from "@/services/identityCoordinator";

export interface ScopedPersistenceDependencies {
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
  readonly sessionProvider: IdentitySessionProvider;
  readonly isContextCurrent: () => boolean;
}

export interface ScopedPersistenceSnapshot {
  readonly context: StorageContext;
  readonly storageKey: string;
  readonly sessionFence: SessionFence;
  readonly identityFence: IdentityFence;
  readonly generation: number;
  readonly expectedMarkerRevision: number;
  readonly baseline: string | null;
}

export interface ScopedPersistenceSession {
  readonly snapshot: ScopedPersistenceSnapshot;
  save(serializedState: string): Promise<ScopedPersistenceResult>;
  replace(serializedState: string, expectedBaseline?: string | null): Promise<ScopedPersistenceResult>;
  invalidate(): void;
  isStale(): boolean;
}

let persistenceQueueTail: Promise<void> = Promise.resolve();

function enqueueScoped<T>(task: () => Promise<T>): Promise<T> {
  const run = persistenceQueueTail.then(task, task);
  persistenceQueueTail = run.then(() => undefined, () => undefined);
  return run;
}

function sameOwner(a: CurrentSession["owner"], b: SessionFence["owner"]): boolean {
  if (a === null || a.kind !== b.kind) return false;
  if (a.kind === "authenticated" && b.kind === "authenticated") {
    return a.userId === b.userId;
  }
  return true;
}

function parseStableMarker(raw: string | null): TransitionMarker | null {
  if (raw === null) return null;
  try {
    const marker = JSON.parse(raw) as Partial<TransitionMarker>;
    if (
      marker.schemaVersion !== 1 ||
      typeof marker.revision !== "number" ||
      !Number.isInteger(marker.revision) ||
      marker.revision < 0 ||
      typeof marker.transitionId !== "string" ||
      typeof marker.startedAt !== "string" ||
      typeof marker.updatedAt !== "string" ||
      marker.phase !== "stable"
    ) {
      return null;
    }
    return marker as TransitionMarker;
  } catch {
    return null;
  }
}

function serializeResult(status: ScopedPersistenceResult["status"]): ScopedPersistenceResult {
  return Object.freeze({ status });
}

export function createScopedPersistenceSession(
  context: StorageContext,
  sessionFence: SessionFence,
  identityFence: IdentityFence,
  generation: number,
  expectedMarkerRevision: number,
  baseline: string | null,
  dependencies: ScopedPersistenceDependencies
): ScopedPersistenceSession {
  if (!context.namespace.writable) {
    throw new TypeError("A scoped persistence session requires a writable namespace");
  }

  const storageKey = context.namespace.stateKey;
  const captured: ScopedPersistenceSnapshot = Object.freeze({
    context,
    storageKey,
    sessionFence,
    identityFence,
    generation,
    expectedMarkerRevision,
    baseline,
  });
  let invalidated = false;

  const operation = (serializedState: string, operationBaseline: string | null): Promise<ScopedPersistenceResult> => {
    if (invalidated || !dependencies.isContextCurrent?.()) {
      return Promise.resolve(serializeResult("stale"));
    }
    if (typeof serializedState !== "string") {
      return Promise.resolve(serializeResult("error"));
    }

    return enqueueScoped(async () => {
      if (invalidated || !dependencies.isContextCurrent?.()) {
        return serializeResult("stale");
      }

      if (typeof dependencies.locks?.request !== "function") {
        return serializeResult("blocked");
      }

      try {
        const result = await dependencies.locks.request(
          IDENTITY_OWNERSHIP_LOCK,
          { mode: "exclusive" },
          async () => {
            if (invalidated || !dependencies.isContextCurrent?.()) {
              return serializeResult("stale");
            }

            const marker = parseStableMarker(dependencies.storage.read(IDENTITY_MARKER_KEY));
            if (marker === null || marker.revision !== captured.expectedMarkerRevision) {
              return serializeResult("blocked");
            }

            let currentSession: CurrentSession;
            try {
              currentSession = await dependencies.sessionProvider.getCurrentSession();
            } catch {
              return serializeResult("blocked");
            }

            if (
              currentSession.owner === null ||
              !sameOwner(currentSession.owner, captured.sessionFence.owner) ||
              currentSession.sessionGeneration !== captured.sessionFence.sessionGeneration ||
              !sameOwner(currentSession.owner, captured.identityFence.owner) ||
              invalidated ||
              !dependencies.isContextCurrent?.()
            ) {
              return serializeResult("stale");
            }

            if (marker.revision !== captured.identityFence.identityRevision) {
              return serializeResult("blocked");
            }

            let currentJson: string | null;
            try {
              currentJson = dependencies.storage.read(captured.storageKey);
            } catch {
              return serializeResult("error");
            }

            if (currentJson !== operationBaseline) {
              return serializeResult("conflict");
            }

            if (
              invalidated ||
              !dependencies.isContextCurrent?.() ||
              marker.revision !== captured.expectedMarkerRevision ||
              currentSession.sessionGeneration !== captured.sessionFence.sessionGeneration
            ) {
              return serializeResult("stale");
            }

            try {
              dependencies.storage.write(captured.storageKey, serializedState);
              const readBack = dependencies.storage.read(captured.storageKey);
              if (readBack !== serializedState) {
                return serializeResult("error");
              }
              return serializeResult("success");
            } catch {
              return serializeResult("error");
            }
          }
        );

        if (result.status === "success" && (invalidated || !dependencies.isContextCurrent?.())) {
          return serializeResult("stale");
        }
        return result;
      } catch {
        return serializeResult("error");
      }
    });
  };

  return {
    snapshot: captured,
    save(serializedState) {
      return operation(serializedState, captured.baseline);
    },
    replace(serializedState, expectedBaseline = captured.baseline) {
      return operation(serializedState, expectedBaseline);
    },
    invalidate() {
      invalidated = true;
    },
    isStale() {
      return invalidated || dependencies.isContextCurrent?.() === false;
    },
  };
}
