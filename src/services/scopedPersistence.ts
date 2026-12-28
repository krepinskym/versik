import type {
  ConsistentStorageContext,
  IdentityFence,
  ScopedPersistenceResult,
  SessionFence,
  StorageContext,
  StorageNamespace,
  StorageOwner,
  TransitionMarker,
  WritableStorageOwner,
} from "@/types/identity";
import {
  IDENTITY_MARKER_KEY,
  IDENTITY_OWNERSHIP_LOCK,
  type CurrentSession,
  type IdentityLockProvider,
  type IdentitySessionProvider,
  type IdentityStorageProvider,
} from "@/services/identityCoordinator";
import { createStorageNamespace, isValidSupabaseUserId } from "@/services/localNamespaces";
import {
  freezeConsistentStorageContext,
  freezeIdentityFence,
  freezeSessionFence,
} from "@/types/identity";

export interface ScopedPersistenceGenerationProvider {
  getGeneration(): number;
}

export interface ScopedPersistenceDependencies {
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
  readonly sessionProvider: IdentitySessionProvider;
  readonly generationProvider: ScopedPersistenceGenerationProvider;
  readonly isContextCurrent: () => boolean;
}

export interface ScopedPersistenceSnapshot {
  readonly context: ConsistentStorageContext;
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

function sameOwner(a: WritableStorageOwner | null, b: WritableStorageOwner): boolean {
  if (a === null || a.kind !== b.kind) return false;
  if (a.kind === "authenticated" && b.kind === "authenticated") {
    return a.userId === b.userId;
  }
  return true;
}

function sameNamespace(a: StorageNamespace, b: StorageNamespace): boolean {
  return a.kind === b.kind &&
    a.stateKey === b.stateKey &&
    a.initialSyncKey === b.initialSyncKey &&
    a.writable === b.writable &&
    (a.kind !== "authenticated" || (b.kind === "authenticated" && a.userId === b.userId));
}

function isConsistentWritableContext(
  context: StorageContext,
  sessionFence: SessionFence,
  identityFence: IdentityFence
): boolean {
  if (context.owner.kind === "legacy_unknown" || context.namespace.kind === "legacy_unknown") {
    return false;
  }

  if (!context.namespace.writable || !sameOwner(context.owner, sessionFence.owner) || !sameOwner(context.owner, identityFence.owner)) {
    return false;
  }

  if (
    context.owner.kind === "authenticated" &&
    !isValidSupabaseUserId(context.owner.userId)
  ) {
    return false;
  }

  if (
    sessionFence.owner.kind === "authenticated" &&
    !isValidSupabaseUserId(sessionFence.owner.userId)
  ) {
    return false;
  }

  if (
    identityFence.owner.kind === "authenticated" &&
    !isValidSupabaseUserId(identityFence.owner.userId)
  ) {
    return false;
  }

  try {
    return sameNamespace(context.namespace, createStorageNamespace(context.owner));
  } catch {
    return false;
  }
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
  return isoPattern.test(value) && Number.isFinite(Date.parse(value));
}

function parseStableMarker(raw: string | null): TransitionMarker | null {
  if (raw === null) return null;
  try {
    const marker = JSON.parse(raw) as Partial<TransitionMarker>;
    if (
      marker.schemaVersion !== 1 ||
      typeof marker.revision !== "number" ||
      !Number.isInteger(marker.revision) ||
      marker.revision < 1 ||
      typeof marker.transitionId !== "string" ||
      !marker.transitionId ||
      !isValidIsoTimestamp(marker.startedAt) ||
      !isValidIsoTimestamp(marker.updatedAt) ||
      marker.phase !== "stable"
    ) {
      return null;
    }

    const startedAt = Date.parse(marker.startedAt);
    const updatedAt = Date.parse(marker.updatedAt);
    if (!Number.isFinite(startedAt) || !Number.isFinite(updatedAt) || updatedAt < startedAt) {
      return null;
    }

    return Object.freeze({
      schemaVersion: 1,
      revision: marker.revision,
      transitionId: marker.transitionId,
      phase: "stable",
      startedAt: marker.startedAt,
      updatedAt: marker.updatedAt,
    });
  } catch {
    return null;
  }
}

function serializeResult(status: ScopedPersistenceResult["status"]): ScopedPersistenceResult {
  return Object.freeze({ status });
}

export function createScopedPersistenceSession(
  context: ConsistentStorageContext,
  sessionFence: SessionFence,
  identityFence: IdentityFence,
  expectedMarkerRevision: number,
  baseline: string | null,
  dependencies: ScopedPersistenceDependencies
): ScopedPersistenceSession {
  if (!isConsistentWritableContext(context, sessionFence, identityFence)) {
    throw new TypeError("Inconsistent writable storage context or identity fences");
  }

  if (
    typeof dependencies.isContextCurrent !== "function" ||
    typeof dependencies.generationProvider?.getGeneration !== "function"
  ) {
    throw new TypeError("Scoped persistence requires context and generation providers");
  }

  const frozenContext = freezeConsistentStorageContext(context);
  const frozenSessionFence = freezeSessionFence(sessionFence);
  const frozenIdentityFence = freezeIdentityFence(identityFence);
  let capturedGeneration: number;
  try {
    capturedGeneration = dependencies.generationProvider.getGeneration();
  } catch {
    throw new TypeError("Scoped persistence generation is unavailable");
  }

  if (!Number.isInteger(capturedGeneration) || capturedGeneration < 0) {
    throw new TypeError("Scoped persistence generation is invalid");
  }

  const storageKey = frozenContext.namespace.stateKey;
  const captured: ScopedPersistenceSnapshot = Object.freeze({
    context: frozenContext,
    storageKey,
    sessionFence: frozenSessionFence,
    identityFence: frozenIdentityFence,
    generation: capturedGeneration,
    expectedMarkerRevision,
    baseline,
  });
  let invalidated = false;

  const isCurrentContext = (): boolean => {
    try {
      return dependencies.isContextCurrent() === true;
    } catch {
      return false;
    }
  };

  const currentGeneration = (): number | null => {
    try {
      const value = dependencies.generationProvider.getGeneration();
      return Number.isInteger(value) && value >= 0 ? value : null;
    } catch {
      return null;
    }
  };

  const operation = (serializedState: string, operationBaseline: string | null): Promise<ScopedPersistenceResult> => {
    if (invalidated || !isCurrentContext()) {
      return Promise.resolve(serializeResult("stale"));
    }
    if (currentGeneration() !== captured.generation) {
      return Promise.resolve(serializeResult("stale"));
    }
    if (typeof serializedState !== "string") {
      return Promise.resolve(serializeResult("error"));
    }

    return enqueueScoped(async () => {
      if (invalidated || !isCurrentContext() || currentGeneration() !== captured.generation) {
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
            if (invalidated || !isCurrentContext() || currentGeneration() !== captured.generation) {
              return serializeResult("stale");
            }

            let marker: TransitionMarker | null;
            try {
              marker = parseStableMarker(dependencies.storage.read(IDENTITY_MARKER_KEY));
            } catch {
              return serializeResult("error");
            }
            if (marker === null || marker.revision !== captured.expectedMarkerRevision) {
              return serializeResult("blocked");
            }

            let currentSession: CurrentSession;
            try {
              currentSession = dependencies.sessionProvider.getCurrentSessionSnapshot();
            } catch {
              return serializeResult("blocked");
            }

            if (
              currentSession.owner === null ||
              !sameOwner(currentSession.owner, captured.sessionFence.owner) ||
              currentSession.sessionGeneration !== captured.sessionFence.sessionGeneration ||
              !sameOwner(currentSession.owner, captured.identityFence.owner) ||
              invalidated ||
              !isCurrentContext() ||
              currentGeneration() !== captured.generation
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
              !isCurrentContext() ||
              currentGeneration() !== captured.generation ||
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

        if (result.status === "success" && (invalidated || !isCurrentContext() || currentGeneration() !== captured.generation)) {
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
      return invalidated || !isCurrentContext() || currentGeneration() !== captured.generation;
    },
  };
}
