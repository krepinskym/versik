export type AnonymousStorageOwner = Readonly<{
  readonly kind: "anonymous";
}>;

export type AuthenticatedStorageOwner = Readonly<{
  readonly kind: "authenticated";
  readonly userId: string;
}>;

export type LegacyUnknownStorageOwner = Readonly<{
  readonly kind: "legacy_unknown";
}>;

export type StorageOwner =
  | AnonymousStorageOwner
  | AuthenticatedStorageOwner
  | LegacyUnknownStorageOwner;

export type WritableStorageOwner =
  | AnonymousStorageOwner
  | AuthenticatedStorageOwner;

export type LockedIdentity = Readonly<{
  readonly kind: "locked";
  readonly reason: "uncertain" | "transition" | "session_error" | "no_web_locks" | "stale";
}>;

export type AnonymousStorageNamespace = Readonly<{
  readonly kind: "anonymous";
  readonly stateKey: "versik:v2:anonymous:state";
  readonly initialSyncKey: "versik:v2:anonymous:initial-sync";
  readonly writable: true;
}>;

export type AuthenticatedStorageNamespace = Readonly<{
  readonly kind: "authenticated";
  readonly userId: string;
  readonly stateKey: `versik:v2:user:${string}:state`;
  readonly initialSyncKey: `versik:v2:user:${string}:initial-sync`;
  readonly writable: true;
}>;

export type LegacyStorageNamespace = Readonly<{
  readonly kind: "legacy_unknown";
  readonly stateKey: "versik_app_state_v1";
  readonly initialSyncKey: "versik_initial_sync_v1";
  readonly writable: false;
}>;

export type StorageNamespace =
  | AnonymousStorageNamespace
  | AuthenticatedStorageNamespace
  | LegacyStorageNamespace;

export type StorageContext = Readonly<{
  readonly owner: StorageOwner;
  readonly namespace: StorageNamespace;
}>;

export type ConsistentStorageContext =
  | Readonly<{
      readonly owner: AnonymousStorageOwner;
      readonly namespace: AnonymousStorageNamespace;
    }>
  | Readonly<{
      readonly owner: AuthenticatedStorageOwner;
      readonly namespace: AuthenticatedStorageNamespace;
    }>
  | Readonly<{
      readonly owner: LegacyUnknownStorageOwner;
      readonly namespace: LegacyStorageNamespace;
    }>;

export type SessionFence = Readonly<{
  readonly sessionGeneration: string;
  readonly owner: WritableStorageOwner;
}>;

export type IdentityFence = Readonly<{
  readonly identityRevision: number;
  readonly generation: number;
  readonly owner: WritableStorageOwner;
}>;

export type IdentityFenceSnapshot = Readonly<{
  readonly markerRevision: number;
  readonly generation: number;
}>;

export interface IdentityFencingAuthority {
  /** Synchronous, local, side-effect-free read of the shared in-memory fence. */
  getSnapshot(): IdentityFenceSnapshot;
  /** May advance only while the caller holds versik:ownership:v2. */
  advanceForTransition(markerRevision: number): IdentityFenceSnapshot | null;
}

export type TransitionPhase =
  | "preparing"
  | "draining"
  | "authenticating"
  | "committing"
  | "stable"
  | "locked";

export type TransitionMarker = Readonly<{
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly transitionId: string;
  readonly phase: TransitionPhase;
  readonly startedAt: string;
  readonly updatedAt: string;
}>;

export type AuthEventName =
  | "SIGNED_IN"
  | "SIGNED_OUT"
  | "TOKEN_REFRESHED"
  | "USER_UPDATED"
  | "INITIAL_SESSION"
  | "PASSWORD_RECOVERY"
  | "MFA_CHALLENGE_VERIFIED";

export type AuthEventRecord = Readonly<{
  readonly event: AuthEventName;
  readonly userId: string | null;
  readonly sequence: number;
}>;

export type ScopedPersistenceResult = Readonly<{
  readonly status: "success" | "stale" | "blocked" | "conflict" | "error";
}>;

function cloneOwner(owner: StorageOwner): StorageOwner {
  if (owner.kind === "authenticated") {
    return Object.freeze({ kind: "authenticated", userId: owner.userId });
  }
  if (owner.kind === "anonymous") {
    return Object.freeze({ kind: "anonymous" });
  }
  return Object.freeze({ kind: "legacy_unknown" });
}

function cloneNamespace(namespace: StorageNamespace): StorageNamespace {
  if (namespace.kind === "authenticated") {
    return Object.freeze({
      kind: "authenticated",
      userId: namespace.userId,
      stateKey: namespace.stateKey,
      initialSyncKey: namespace.initialSyncKey,
      writable: true,
    });
  }
  if (namespace.kind === "anonymous") {
    return Object.freeze({
      kind: "anonymous",
      stateKey: namespace.stateKey,
      initialSyncKey: namespace.initialSyncKey,
      writable: true,
    });
  }
  return Object.freeze({
    kind: "legacy_unknown",
    stateKey: namespace.stateKey,
    initialSyncKey: namespace.initialSyncKey,
    writable: false,
  });
}

export function freezeStorageContext(context: StorageContext): StorageContext {
  return Object.freeze({
    owner: cloneOwner(context.owner),
    namespace: cloneNamespace(context.namespace),
  });
}

export function freezeConsistentStorageContext(context: ConsistentStorageContext): ConsistentStorageContext {
  return freezeStorageContext(context) as ConsistentStorageContext;
}

export function freezeWritableOwner(owner: WritableStorageOwner): WritableStorageOwner {
  return cloneOwner(owner) as WritableStorageOwner;
}

export function freezeSessionFence(fence: SessionFence): SessionFence {
  return Object.freeze({
    sessionGeneration: fence.sessionGeneration,
    owner: freezeWritableOwner(fence.owner),
  });
}

export function freezeIdentityFence(fence: IdentityFence): IdentityFence {
  return Object.freeze({
    identityRevision: fence.identityRevision,
    generation: fence.generation,
    owner: freezeWritableOwner(fence.owner),
  });
}
