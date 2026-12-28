export type StorageOwner =
  | {
      kind: "anonymous";
    }
  | {
      kind: "authenticated";
      userId: string;
    }
  | {
      kind: "legacy_unknown";
    };

export type WritableStorageOwner =
  | Extract<StorageOwner, { kind: "anonymous" }>
  | Extract<StorageOwner, { kind: "authenticated" }>;

export type StorageNamespace =
  | {
      kind: "anonymous";
      stateKey: "versik:v2:anonymous:state";
      initialSyncKey: "versik:v2:anonymous:initial-sync";
      writable: true;
    }
  | {
      kind: "authenticated";
      userId: string;
      stateKey: `versik:v2:user:${string}:state`;
      initialSyncKey: `versik:v2:user:${string}:initial-sync`;
      writable: true;
    }
  | {
      kind: "legacy_unknown";
      stateKey: "versik_app_state_v1";
      initialSyncKey: "versik_initial_sync_v1";
      writable: false;
    };

export type StorageContext = {
  owner: StorageOwner;
  namespace: StorageNamespace;
};
