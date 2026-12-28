export type StorageOwner =
  | {
      readonly kind: "anonymous";
    }
  | {
      readonly kind: "authenticated";
      readonly userId: string;
    }
  | {
      readonly kind: "legacy_unknown";
    };

export type WritableStorageOwner =
  | Extract<StorageOwner, { kind: "anonymous" }>
  | Extract<StorageOwner, { kind: "authenticated" }>;

export type LockedIdentity = {
  readonly kind: "locked";
  readonly reason: "uncertain" | "transition" | "session_error" | "no_web_locks" | "stale";
};

export type StorageNamespace =
  | {
      readonly kind: "anonymous";
      readonly stateKey: "versik:v2:anonymous:state";
      readonly initialSyncKey: "versik:v2:anonymous:initial-sync";
      readonly writable: true;
    }
  | {
      readonly kind: "authenticated";
      readonly userId: string;
      readonly stateKey: `versik:v2:user:${string}:state`;
      readonly initialSyncKey: `versik:v2:user:${string}:initial-sync`;
      readonly writable: true;
    }
  | {
      readonly kind: "legacy_unknown";
      readonly stateKey: "versik_app_state_v1";
      readonly initialSyncKey: "versik_initial_sync_v1";
      readonly writable: false;
    };

export type StorageContext = Readonly<{
  readonly owner: StorageOwner;
  readonly namespace: StorageNamespace;
}>;

export type SessionFence = Readonly<{
  readonly sessionGeneration: string;
  readonly owner: WritableStorageOwner;
}>;

export type IdentityFence = Readonly<{
  readonly identityRevision: number;
  readonly owner: WritableStorageOwner;
}>;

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
  | "PASSWORD_RECOVERY";

export type AuthEventRecord = Readonly<{
  readonly event: AuthEventName;
  readonly userId: string | null;
  readonly sequence: number;
}>;

export type ScopedPersistenceResult = Readonly<{
  readonly status: "success" | "stale" | "blocked" | "conflict" | "error";
}>;

export function freezeStorageContext(context: StorageContext): StorageContext {
  return Object.freeze({
    owner: Object.freeze(context.owner),
    namespace: Object.freeze(context.namespace),
  });
}

export function freezeSessionFence(fence: SessionFence): SessionFence {
  return Object.freeze({
    sessionGeneration: fence.sessionGeneration,
    owner: Object.freeze(fence.owner),
  });
}

export function freezeIdentityFence(fence: IdentityFence): IdentityFence {
  return Object.freeze({
    identityRevision: fence.identityRevision,
    owner: Object.freeze(fence.owner),
  });
}
