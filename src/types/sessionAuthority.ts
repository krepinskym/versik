declare const authSessionIdBrand: unique symbol;
declare const sessionGenerationBrand: unique symbol;
declare const authorityRevisionBrand: unique symbol;
declare const authorityEventSequenceBrand: unique symbol;
declare const authorityTransitionIdBrand: unique symbol;
declare const authUserIdBrand: unique symbol;
declare const identityFenceGenerationBrand: unique symbol;
declare const a3MarkerGenerationBrand: unique symbol;
declare const identityRevisionBrand: unique symbol;
declare const markerRevisionBrand: unique symbol;
declare const a3TransitionIdBrand: unique symbol;

export type AuthSessionId = string & {
  readonly [authSessionIdBrand]: "AuthSessionId";
};

export type SessionGeneration = string & {
  readonly [sessionGenerationBrand]: "SessionGeneration";
};

export type AuthorityRevision = number & {
  readonly [authorityRevisionBrand]: "AuthorityRevision";
};

export type AuthorityEventSequence = number & {
  readonly [authorityEventSequenceBrand]: "AuthorityEventSequence";
};

export type AuthorityTransitionId = string & {
  readonly [authorityTransitionIdBrand]: "AuthorityTransitionId";
};

export type AuthUserId = string & {
  readonly [authUserIdBrand]: "AuthUserId";
};

export type IdentityFenceGeneration = number & {
  readonly [identityFenceGenerationBrand]: "IdentityFenceGeneration";
};

export type A3MarkerGeneration = number & {
  readonly [a3MarkerGenerationBrand]: "A3MarkerGeneration";
};

export type IdentityRevision = number & {
  readonly [identityRevisionBrand]: "IdentityRevision";
};

export type MarkerRevision = number & {
  readonly [markerRevisionBrand]: "MarkerRevision";
};

export type A3TransitionId = string & {
  readonly [a3TransitionIdBrand]: "A3TransitionId";
};

export type LocalAnonymousOwner = Readonly<{
  readonly kind: "local_anonymous";
}>;

export type SupabaseAnonymousOwner = Readonly<{
  readonly kind: "supabase_anonymous";
  readonly userId: AuthUserId;
}>;

export type AuthenticatedOwner = Readonly<{
  readonly kind: "authenticated";
  readonly userId: AuthUserId;
}>;

export type SessionOwner =
  | LocalAnonymousOwner
  | SupabaseAnonymousOwner
  | AuthenticatedOwner;

export type LegacyUnknownIdentity = Readonly<{
  readonly kind: "legacy_unknown";
  readonly writable: false;
}>;

export type AuthorityStatus =
  | "resolving"
  | "local_anonymous"
  | "supabase_anonymous"
  | "authenticated"
  | "signed_out"
  | "recovery"
  | "blocked"
  | "error";

export type SessionVerification =
  | "verified"
  | "unverified"
  | "unavailable"
  | "invalid"
  | "missing_session_id"
  | "not_required";

export type AuthorityError =
  | Readonly<{ readonly kind: "auth_error"; readonly code?: string }>
  | Readonly<{ readonly kind: "claims_unavailable" }>
  | Readonly<{ readonly kind: "invalid_claims" }>
  | Readonly<{ readonly kind: "missing_session_id" }>
  | Readonly<{ readonly kind: "session_mismatch" }>
  | Readonly<{ readonly kind: "stale_event" }>
  | Readonly<{ readonly kind: "stale_snapshot" }>
  | Readonly<{ readonly kind: "authority_corrupt" }>
  | Readonly<{ readonly kind: "authority_rollback" }>
  | Readonly<{ readonly kind: "authority_conflict" }>
  | Readonly<{ readonly kind: "transitioning" }>
  | Readonly<{ readonly kind: "lock_unavailable" }>
  | Readonly<{ readonly kind: "storage_error" }>
  | Readonly<{ readonly kind: "blocked" }>
  | Readonly<{ readonly kind: "recovery_required" }>;

type SnapshotMetadata = Readonly<{
  readonly eventSequence: AuthorityEventSequence;
  readonly transitionId: AuthorityTransitionId | null;
  readonly error: AuthorityError | null;
}>;

type ResolvingSnapshot = Readonly<{
  readonly status: "resolving";
  readonly owner: null;
  readonly sessionGeneration: null;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "unavailable" | "unverified";
}> & SnapshotMetadata;

type LocalAnonymousSnapshot = Readonly<{
  readonly status: "local_anonymous";
  readonly owner: LocalAnonymousOwner;
  readonly sessionGeneration: SessionGeneration;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "not_required";
}> & SnapshotMetadata;

type SupabaseAnonymousSnapshot = Readonly<{
  readonly status: "supabase_anonymous";
  readonly owner: SupabaseAnonymousOwner;
  readonly sessionGeneration: SessionGeneration;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: AuthSessionId;
  readonly authUserId: AuthUserId;
  readonly verification: "verified";
}> & SnapshotMetadata;

type AuthenticatedSnapshot = Readonly<{
  readonly status: "authenticated";
  readonly owner: AuthenticatedOwner;
  readonly sessionGeneration: SessionGeneration;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: AuthSessionId;
  readonly authUserId: AuthUserId;
  readonly verification: "verified";
}> & SnapshotMetadata;

type SignedOutSnapshot = Readonly<{
  readonly status: "signed_out";
  readonly owner: null;
  readonly sessionGeneration: null;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "not_required" | "unavailable";
}> & SnapshotMetadata;

type RecoverySnapshot = Readonly<{
  readonly status: "recovery";
  readonly owner: null;
  readonly sessionGeneration: null;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "unavailable" | "unverified" | "invalid" | "missing_session_id";
}> & SnapshotMetadata;

type BlockedSnapshot = Readonly<{
  readonly status: "blocked";
  readonly owner: null;
  readonly sessionGeneration: null;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "unavailable" | "unverified" | "invalid" | "missing_session_id";
}> & SnapshotMetadata;

type ErrorSnapshot = Readonly<{
  readonly status: "error";
  readonly owner: null;
  readonly sessionGeneration: null;
  readonly authorityRevision: AuthorityRevision;
  readonly authSessionId: null;
  readonly authUserId: null;
  readonly verification: "unavailable" | "unverified" | "invalid" | "missing_session_id";
}> & SnapshotMetadata;

export type SessionSnapshot =
  | ResolvingSnapshot
  | LocalAnonymousSnapshot
  | SupabaseAnonymousSnapshot
  | AuthenticatedSnapshot
  | SignedOutSnapshot
  | RecoverySnapshot
  | BlockedSnapshot
  | ErrorSnapshot;

export type SessionFence =
  | Readonly<{
      readonly owner: LocalAnonymousOwner;
      readonly sessionGeneration: SessionGeneration;
      readonly authorityRevision: AuthorityRevision;
      readonly authSessionId: null;
    }>
  | Readonly<{
      readonly owner: SupabaseAnonymousOwner;
      readonly sessionGeneration: SessionGeneration;
      readonly authorityRevision: AuthorityRevision;
      readonly authSessionId: AuthSessionId;
    }>
  | Readonly<{
      readonly owner: AuthenticatedOwner;
      readonly sessionGeneration: SessionGeneration;
      readonly authorityRevision: AuthorityRevision;
      readonly authSessionId: AuthSessionId;
    }>;

export type AuthorityTransitionReason =
  | "initialization"
  | "login"
  | "logout"
  | "owner_change"
  | "session_change"
  | "refresh_invalidated"
  | "recovery"
  | "error";

export type AuthorityTransitionTarget =
  | LocalAnonymousSnapshot
  | SupabaseAnonymousSnapshot
  | AuthenticatedSnapshot
  | SignedOutSnapshot
  | RecoverySnapshot
  | BlockedSnapshot
  | ErrorSnapshot;

export type AuthorityTransition = Readonly<{
  readonly transitionId: AuthorityTransitionId;
  readonly eventSequence: AuthorityEventSequence;
  readonly reason: AuthorityTransitionReason;
  readonly expectedPrevious: SessionSnapshot | SessionFence | null;
  readonly target: AuthorityTransitionTarget;
}>;

export interface SessionAuthority {
  readonly getSnapshot: () => SessionSnapshot;
  readonly getSessionFence: () => SessionFence | null;
}
