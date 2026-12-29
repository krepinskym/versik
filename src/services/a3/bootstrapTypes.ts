import type {
  StorageNamespace,
  WritableStorageOwner,
} from "@/types/identity";

export type WritableStorageNamespace = Exclude<StorageNamespace, { kind: "legacy_unknown" }>;

export type A3TransitionPhase =
  | "preparing"
  | "draining"
  | "authenticating"
  | "committing"
  | "stable"
  | "locked";

export type A3TransitionMarker = Readonly<{
  readonly schemaVersion: 2;
  readonly kind: "a3_identity_marker";
  readonly revision: number;
  readonly generation: number;
  readonly transitionId: string;
  readonly phase: A3TransitionPhase;
  readonly owner: WritableStorageOwner;
  readonly namespace: WritableStorageNamespace;
  readonly stateKey: string;
  readonly initialSyncKey: string;
  readonly previousOwner: WritableStorageOwner | null;
  readonly previousNamespace: WritableStorageNamespace | null;
  readonly startedAt: string;
  readonly updatedAt: string;
}>;

export type BootstrapSentinel = Readonly<{
  readonly schemaVersion: 1;
  readonly kind: "bootstrap_sentinel";
  readonly revision: number;
  readonly generation: number;
  readonly transitionId: string;
  readonly owner: WritableStorageOwner;
  readonly namespace: WritableStorageNamespace;
  readonly stateKey: string;
  readonly initialSyncKey: string;
}>;

export type A3SessionSnapshot = Readonly<{
  readonly status: "anonymous" | "authenticated" | "unknown" | "error";
  readonly owner: WritableStorageOwner | null;
  readonly sessionGeneration: string | null;
}>;

export type ProvisioningAuthorization = Readonly<{ readonly approved: true }>;

export type A3CoordinatorState =
  | "locked"
  | "provisionable"
  | "recoverable"
  | "complete";

export type A3OperationStatus =
  | "bootstrap_complete"
  | "prepared"
  | "recovered"
  | "already_complete"
  | "blocked"
  | "stale"
  | "storage_error"
  | "session_unknown"
  | "session_error"
  | "a2_marker"
  | "unknown_marker"
  | "invalid_marker"
  | "sentinel_mismatch";

export type A3OperationResult = Readonly<{
  readonly status: A3OperationStatus;
  readonly state: A3CoordinatorState;
  readonly snapshot: A3CompletionSnapshot | null;
}>;

export type A3CompletionSnapshot = Readonly<{
  readonly marker: A3TransitionMarker;
  readonly sentinel: BootstrapSentinel;
  readonly session: A3SessionSnapshot;
}>;

export type A3MarkerRead =
  | Readonly<{ readonly status: "missing" }>
  | Readonly<{ readonly status: "a2_marker"; readonly raw: string }>
  | Readonly<{ readonly status: "unknown"; readonly raw: string }>
  | Readonly<{ readonly status: "invalid"; readonly raw: string }>
  | Readonly<{ readonly status: "read_error" }>
  | Readonly<{ readonly status: "valid"; readonly marker: A3TransitionMarker }>;

export type A3SentinelRead =
  | Readonly<{ readonly status: "missing" }>
  | Readonly<{ readonly status: "invalid"; readonly raw: string }>
  | Readonly<{ readonly status: "read_error" }>
  | Readonly<{ readonly status: "valid"; readonly sentinel: BootstrapSentinel }>;

export type A3NamespaceRead = Readonly<{
  readonly state: "missing" | "exists" | "read_error";
  readonly initialSync: "missing" | "exists" | "read_error";
}>;
