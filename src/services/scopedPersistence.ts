import type {
  ConsistentStorageContext,
  IdentityFence,
  IdentityFenceSnapshot,
  IdentityFencingAuthority,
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

export interface ScopedPersistenceDependencies {
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
  readonly sessionProvider: IdentitySessionProvider;
  readonly fencingAuthority: IdentityFencingAuthority;
  /** Must be synchronous, local, side-effect-free, and non-reentrant. */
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

  if (!Number.isInteger(identityFence.identityRevision) || identityFence.identityRevision < 1 ||
      !Number.isInteger(identityFence.generation) || identityFence.generation < 0) {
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
    typeof dependencies.fencingAuthority?.getSnapshot !== "function"
  ) {
    throw new TypeError("Scoped persistence requires context and fencing providers");
  }

  const frozenContext = freezeConsistentStorageContext(context);
  const frozenSessionFence = freezeSessionFence(sessionFence);
  const frozenIdentityFence = freezeIdentityFence(identityFence);
  let capturedFence: IdentityFenceSnapshot;
  try {
    capturedFence = dependencies.fencingAuthority.getSnapshot();
  } catch {
    throw new TypeError("Scoped persistence fencing is unavailable");
  }

  if (
    !Number.isInteger(capturedFence.generation) ||
    capturedFence.generation < 0 ||
    !Number.isInteger(capturedFence.markerRevision) ||
    capturedFence.markerRevision < 1 ||
    capturedFence.markerRevision !== expectedMarkerRevision ||
    capturedFence.generation !== frozenIdentityFence.generation ||
    frozenIdentityFence.identityRevision !== expectedMarkerRevision
  ) {
    throw new TypeError("Scoped persistence fencing is inconsistent");
  }

  const storageKey = frozenContext.namespace.stateKey;
  const captured: ScopedPersistenceSnapshot = Object.freeze({
    context: frozenContext,
    storageKey,
    sessionFence: frozenSessionFence,
    identityFence: frozenIdentityFence,
    generation: capturedFence.generation,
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

  const currentFence = (): IdentityFenceSnapshot | null => {
    try {
      const value = dependencies.fencingAuthority.getSnapshot();
      if (
        !Number.isInteger(value.generation) ||
        value.generation < 0 ||
        !Number.isInteger(value.markerRevision) ||
        value.markerRevision < 1
      ) {
        return null;
      }
      return value;
    } catch {
      return null;
    }
  };

  const operation = (serializedState: string, operationBaseline: string | null): Promise<ScopedPersistenceResult> => {
    if (invalidated || !isCurrentContext()) {
      return Promise.resolve(serializeResult("stale"));
    }
    const initialFence = currentFence();
    if (
      initialFence === null ||
      initialFence.generation !== captured.generation ||
      initialFence.markerRevision !== captured.expectedMarkerRevision
    ) {
      return Promise.resolve(serializeResult("stale"));
    }
    if (typeof serializedState !== "string") {
      return Promise.resolve(serializeResult("error"));
    }

    return enqueueScoped(async () => {
      const queuedFence = currentFence();
      if (
        invalidated ||
        !isCurrentContext() ||
        queuedFence === null ||
        queuedFence.generation !== captured.generation ||
        queuedFence.markerRevision !== captured.expectedMarkerRevision
      ) {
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
            const lockedFence = currentFence();
            if (
              invalidated ||
              !isCurrentContext() ||
              lockedFence === null ||
              lockedFence.generation !== captured.generation ||
              lockedFence.markerRevision !== captured.expectedMarkerRevision
            ) {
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

            const sessionFenceSnapshot = currentFence();
            if (
              currentSession.owner === null ||
              !sameOwner(currentSession.owner, captured.sessionFence.owner) ||
              currentSession.sessionGeneration !== captured.sessionFence.sessionGeneration ||
              !sameOwner(currentSession.owner, captured.identityFence.owner) ||
              invalidated ||
              !isCurrentContext() ||
              sessionFenceSnapshot === null ||
              sessionFenceSnapshot.generation !== captured.generation ||
              sessionFenceSnapshot.markerRevision !== captured.expectedMarkerRevision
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

            const finalFence = currentFence();
            if (
              invalidated ||
              !isCurrentContext() ||
              finalFence === null ||
              finalFence.generation !== captured.generation ||
              finalFence.markerRevision !== captured.expectedMarkerRevision ||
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

        const publishedFence = currentFence();
        if (
          result.status === "success" &&
          (invalidated ||
            !isCurrentContext() ||
            publishedFence === null ||
            publishedFence.generation !== captured.generation ||
            publishedFence.markerRevision !== captured.expectedMarkerRevision)
        ) {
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
      const fence = currentFence();
      return invalidated ||
        !isCurrentContext() ||
        fence === null ||
        fence.generation !== captured.generation ||
        fence.markerRevision !== captured.expectedMarkerRevision;
    },
  };
}
