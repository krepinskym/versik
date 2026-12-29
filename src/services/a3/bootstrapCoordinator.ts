import {
  IDENTITY_MARKER_KEY,
  IDENTITY_OWNERSHIP_LOCK,
  type IdentityLockProvider,
  type IdentitySessionProvider,
  type IdentityStorageProvider,
} from "@/services/identityCoordinator";
import { createStorageNamespace, isValidSupabaseUserId } from "@/services/localNamespaces";
import {
  A3_SENTINEL_KEY,
  exactStorageValue,
  markerMatchesSentinel,
  readA3Marker,
  readA3Namespace,
  readA3Sentinel,
  sentinelFromMarker,
  serializeMarker,
  serializeSentinel,
} from "@/services/a3/bootstrapStorage";
import type {
  A3CompletionSnapshot,
  A3OperationResult,
  A3SessionSnapshot,
  A3TransitionMarker,
  BootstrapSentinel,
  ProvisioningAuthorization,
  WritableStorageNamespace,
} from "@/services/a3/bootstrapTypes";
import type { WritableStorageOwner } from "@/types/identity";

export const A3_MARKER_KEY = IDENTITY_MARKER_KEY;
export const A3_LOCK_KEY = IDENTITY_OWNERSHIP_LOCK;

export interface A3SessionSnapshotProvider extends IdentitySessionProvider {
  getCurrentSessionSnapshot(): A3SessionSnapshot;
}

export interface A3Clock {
  now(): string;
}

export interface A3IdGenerator {
  create(): string;
}

export type A3CoordinatorDependencies = Readonly<{
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
  readonly sessionProvider: A3SessionSnapshotProvider;
  readonly clock: A3Clock;
  readonly idGenerator: A3IdGenerator;
}>;

function result(
  status: A3OperationResult["status"],
  state: A3OperationResult["state"],
  snapshot: A3CompletionSnapshot | null = null
): A3OperationResult {
  return Object.freeze({ status, state, snapshot });
}

function cloneOwner(owner: WritableStorageOwner): WritableStorageOwner {
  return owner.kind === "anonymous"
    ? Object.freeze({ kind: "anonymous" })
    : Object.freeze({ kind: "authenticated", userId: owner.userId });
}

function cloneSession(value: A3SessionSnapshot): A3SessionSnapshot | null {
  if (!value || typeof value !== "object") return null;
  if (value.status === "anonymous") {
    if (value.owner?.kind !== "anonymous" || typeof value.sessionGeneration !== "string" || !value.sessionGeneration) {
      return null;
    }
    return Object.freeze({
      status: "anonymous",
      owner: Object.freeze({ kind: "anonymous" }),
      sessionGeneration: value.sessionGeneration,
    });
  }
  if (value.status === "authenticated") {
    if (value.owner?.kind !== "authenticated" || !isValidSupabaseUserId(value.owner.userId) ||
      typeof value.sessionGeneration !== "string" || !value.sessionGeneration) {
      return null;
    }
    return Object.freeze({
      status: "authenticated",
      owner: Object.freeze({ kind: "authenticated", userId: value.owner.userId }),
      sessionGeneration: value.sessionGeneration,
    });
  }
  if (value.status === "unknown") return Object.freeze({ status: "unknown", owner: null, sessionGeneration: null });
  if (value.status === "error") return Object.freeze({ status: "error", owner: null, sessionGeneration: null });
  return null;
}

function currentSession(provider: A3SessionSnapshotProvider): A3SessionSnapshot | null {
  try {
    return cloneSession(provider.getCurrentSessionSnapshot());
  } catch {
    return null;
  }
}

function sameOwner(a: WritableStorageOwner | null, b: WritableStorageOwner): boolean {
  if (a === null || a.kind !== b.kind) return false;
  if (a.kind === "anonymous") return true;
  return b.kind === "authenticated" && a.userId === b.userId;
}

function sameSessionOwner(session: A3SessionSnapshot, owner: WritableStorageOwner): boolean {
  return session.status !== "unknown" && session.status !== "error" &&
    session.owner !== null && sameOwner(session.owner, owner);
}

function writableNamespace(owner: WritableStorageOwner): WritableStorageNamespace {
  const namespace = createStorageNamespace(owner);
  if (!namespace.writable) {
    throw new TypeError("A3 requires a writable namespace");
  }
  return namespace as WritableStorageNamespace;
}

function makePendingMarker(
  owner: WritableStorageOwner,
  namespace: WritableStorageNamespace,
  transitionId: string,
  now: string,
  phase: A3TransitionMarker["phase"]
): A3TransitionMarker {
  return Object.freeze({
    schemaVersion: 2,
    kind: "a3_identity_marker",
    revision: 1,
    generation: 1,
    transitionId,
    phase,
    owner: cloneOwner(owner),
    namespace,
    stateKey: namespace.stateKey,
    initialSyncKey: namespace.initialSyncKey,
    previousOwner: null,
    previousNamespace: null,
    startedAt: now,
    updatedAt: now,
  });
}

function stableMarker(marker: A3TransitionMarker, now: string): A3TransitionMarker {
  return Object.freeze({
    ...marker,
    phase: "stable",
    updatedAt: now,
  });
}

function mapMarkerStatus(status: ReturnType<typeof readA3Marker>["status"]): A3OperationResult["status"] {
  if (status === "a2_marker") return "a2_marker";
  if (status === "unknown") return "unknown_marker";
  if (status === "invalid") return "invalid_marker";
  if (status === "read_error") return "storage_error";
  return "blocked";
}

function mapSentinelStatus(status: ReturnType<typeof readA3Sentinel>["status"]): A3OperationResult["status"] {
  if (status === "read_error") return "storage_error";
  return "blocked";
}

export class A3BootstrapCoordinator {
  private locked = true;

  constructor(private readonly dependencies: A3CoordinatorDependencies) {}

  isLocked(): boolean {
    return this.locked;
  }

  inspect(): Promise<A3OperationResult> {
    return this.withLock(() => {
      const markerRead = readA3Marker(this.dependencies.storage);
      if (markerRead.status !== "missing" && markerRead.status !== "valid") {
        this.locked = true;
        return result(mapMarkerStatus(markerRead.status), "locked");
      }
      const sentinelRead = readA3Sentinel(this.dependencies.storage);
      if (sentinelRead.status !== "missing" && sentinelRead.status !== "valid") {
        this.locked = true;
        return result(mapSentinelStatus(sentinelRead.status), "locked");
      }
      if (markerRead.status === "missing" && sentinelRead.status === "valid") {
        this.locked = true;
        return result("blocked", "locked");
      }
      if (markerRead.status === "valid" && sentinelRead.status === "valid" &&
        !markerMatchesSentinel(markerRead.marker, sentinelRead.sentinel)) {
        this.locked = true;
        return result("sentinel_mismatch", "locked");
      }
      if (markerRead.status === "valid" && markerRead.marker.phase !== "stable") {
        this.locked = true;
        return result("blocked", "locked");
      }
      if (markerRead.status === "valid" && sentinelRead.status === "valid") {
        const session = currentSession(this.dependencies.sessionProvider);
        if (session === null) {
          this.locked = true;
          return result("session_error", "locked");
        }
        if (session.status === "unknown") return result("session_unknown", "locked");
        if (session.status === "error") return result("session_error", "locked");
        if (!sameSessionOwner(session, markerRead.marker.owner)) {
          this.locked = true;
          return result("stale", "locked");
        }
        this.locked = false;
        return result("bootstrap_complete", "complete", this.completion(markerRead.marker, sentinelRead.sentinel, session));
      }
      this.locked = true;
      return result("blocked", "locked");
    });
  }

  recoverStableIdentity(): Promise<A3OperationResult> {
    return this.withLock(() => {
      const markerRead = readA3Marker(this.dependencies.storage);
      if (markerRead.status !== "valid") {
        this.locked = true;
        return result(mapMarkerStatus(markerRead.status), "locked");
      }
      if (markerRead.marker.phase !== "stable") {
        this.locked = true;
        return result("blocked", "locked");
      }

      const session = currentSession(this.dependencies.sessionProvider);
      if (session === null) return result("session_error", "locked");
      if (session.status === "unknown") return result("session_unknown", "locked");
      if (session.status === "error") return result("session_error", "locked");
      if (!sameSessionOwner(session, markerRead.marker.owner)) return result("stale", "locked");

      let sentinelRead = readA3Sentinel(this.dependencies.storage);
      if (sentinelRead.status === "read_error") return result("storage_error", "locked");
      if (sentinelRead.status === "invalid") return result("blocked", "locked");
      if (sentinelRead.status === "missing") {
        const reconstructed = sentinelFromMarker(markerRead.marker);
        try {
          this.dependencies.storage.write(A3_SENTINEL_KEY, serializeSentinel(reconstructed));
        } catch {
          return result("storage_error", "locked");
        }
        if (!exactStorageValue(this.dependencies.storage, A3_SENTINEL_KEY, reconstructed, serializeSentinel)) {
          return result("storage_error", "locked");
        }
        sentinelRead = readA3Sentinel(this.dependencies.storage);
      }
      if (sentinelRead.status !== "valid") return result(mapSentinelStatus(sentinelRead.status), "locked");
      if (!markerMatchesSentinel(markerRead.marker, sentinelRead.sentinel)) {
        return result("sentinel_mismatch", "locked");
      }
      const finalMarker = readA3Marker(this.dependencies.storage);
      const finalSession = currentSession(this.dependencies.sessionProvider);
      if (finalMarker.status !== "valid" || finalSession === null ||
        finalSession.status === "unknown" || finalSession.status === "error" ||
        !sameSessionOwner(finalSession, markerRead.marker.owner) ||
        finalMarker.marker.transitionId !== markerRead.marker.transitionId ||
        finalMarker.marker.revision !== markerRead.marker.revision ||
        finalMarker.marker.generation !== markerRead.marker.generation) {
        return result("stale", "locked");
      }
      this.locked = false;
      return result("recovered", "complete", this.completion(finalMarker.marker, sentinelRead.sentinel, finalSession));
    });
  }

  provisionEmptyAnonymousIdentity(authorization: ProvisioningAuthorization): Promise<A3OperationResult> {
    return this.provision(authorization, { kind: "anonymous" });
  }

  provisionEmptyAuthenticatedIdentity(
    userId: string,
    authorization: ProvisioningAuthorization
  ): Promise<A3OperationResult> {
    if (!isValidSupabaseUserId(userId)) return Promise.resolve(result("session_error", "locked"));
    return this.provision(authorization, { kind: "authenticated", userId });
  }

  private provision(
    authorization: ProvisioningAuthorization,
    owner: WritableStorageOwner
  ): Promise<A3OperationResult> {
    if (!authorization || authorization.approved !== true) {
      return Promise.resolve(result("blocked", "locked"));
    }

    return this.withLock(() => {
      const markerRead = readA3Marker(this.dependencies.storage);
      const sentinelRead = readA3Sentinel(this.dependencies.storage);
      if (markerRead.status !== "missing") {
        this.locked = true;
        return result(markerRead.status === "read_error" ? "storage_error" : mapMarkerStatus(markerRead.status), "locked");
      }
      if (sentinelRead.status !== "missing") {
        this.locked = true;
        return result(sentinelRead.status === "read_error" ? "storage_error" : mapSentinelStatus(sentinelRead.status), "locked");
      }

      const namespace = writableNamespace(owner);
      const namespaceRead = readA3Namespace(this.dependencies.storage, namespace);
      if (namespaceRead.state === "read_error" || namespaceRead.initialSync === "read_error") {
        return result("storage_error", "locked");
      }
      if (namespaceRead.state !== "missing" || namespaceRead.initialSync !== "missing") {
        return result("blocked", "locked");
      }

      const session = currentSession(this.dependencies.sessionProvider);
      if (session === null) return result("session_error", "locked");
      if (session.status === "unknown") return result("session_unknown", "locked");
      if (session.status === "error") return result("session_error", "locked");
      if (!sameSessionOwner(session, owner)) return result("stale", "locked");

      let transitionId: string;
      let now: string;
      try {
        transitionId = this.dependencies.idGenerator.create();
        now = this.dependencies.clock.now();
      } catch {
        return result("storage_error", "locked");
      }
      if (!transitionId || !now) return result("storage_error", "locked");

      const pending = makePendingMarker(
        owner,
        namespace,
        transitionId,
        now,
        owner.kind === "authenticated" ? "authenticating" : "preparing"
      );
      const sentinel: BootstrapSentinel = sentinelFromMarker(pending);

      try {
        this.dependencies.storage.write(A3_SENTINEL_KEY, serializeSentinel(sentinel));
      } catch {
        return result("storage_error", "locked");
      }
      if (!exactStorageValue(this.dependencies.storage, A3_SENTINEL_KEY, sentinel, serializeSentinel)) {
        return result("storage_error", "locked");
      }

      const postSentinelSession = currentSession(this.dependencies.sessionProvider);
      if (postSentinelSession === null) return result("session_error", "locked");
      if (postSentinelSession.status === "unknown") return result("session_unknown", "locked");
      if (postSentinelSession.status === "error") return result("session_error", "locked");
      if (!sameSessionOwner(postSentinelSession, owner)) return result("stale", "locked");

      try {
        this.dependencies.storage.write(A3_MARKER_KEY, serializeMarker(pending));
      } catch {
        return result("storage_error", "locked");
      }
      if (!exactStorageValue(this.dependencies.storage, A3_MARKER_KEY, pending, serializeMarker)) {
        return result("storage_error", "locked");
      }

      const stable = stableMarker(pending, now);
      try {
        this.dependencies.storage.write(A3_MARKER_KEY, serializeMarker(stable));
      } catch {
        return result("storage_error", "locked");
      }
      if (!exactStorageValue(this.dependencies.storage, A3_MARKER_KEY, stable, serializeMarker)) {
        return result("storage_error", "locked");
      }

      const finalMarker = readA3Marker(this.dependencies.storage);
      const finalSentinel = readA3Sentinel(this.dependencies.storage);
      const finalSession = currentSession(this.dependencies.sessionProvider);
      if (finalMarker.status !== "valid" || finalSentinel.status !== "valid" || finalSession === null ||
        finalSession.status === "unknown" || finalSession.status === "error" ||
        !sameSessionOwner(finalSession, owner) ||
        !markerMatchesSentinel(finalMarker.marker, finalSentinel.sentinel)) {
        return result("stale", "locked");
      }
      this.locked = false;
      return result("bootstrap_complete", "complete", this.completion(finalMarker.marker, finalSentinel.sentinel, finalSession));
    });
  }

  private completion(
    marker: A3TransitionMarker,
    sentinel: BootstrapSentinel,
    session: A3SessionSnapshot
  ): A3CompletionSnapshot {
    return Object.freeze({ marker, sentinel, session });
  }

  private withLock(operation: () => A3OperationResult): Promise<A3OperationResult> {
    if (!this.dependencies.locks || typeof this.dependencies.locks.request !== "function") {
      this.locked = true;
      return Promise.resolve(result("blocked", "locked"));
    }
    try {
      return this.dependencies.locks.request(A3_LOCK_KEY, { mode: "exclusive" }, () => {
        this.locked = true;
        return operation();
      }).catch(() => {
        this.locked = true;
        return result("blocked", "locked");
      });
    } catch {
      this.locked = true;
      return Promise.resolve(result("blocked", "locked"));
    }
  }
}
