import type {
  StorageContext,
  StorageNamespace,
  StorageOwner,
  WritableStorageOwner,
} from "@/types/identity";

const SUPABASE_USER_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ANONYMOUS_NAMESPACE: StorageNamespace = {
  kind: "anonymous",
  stateKey: "versik:v2:anonymous:state",
  initialSyncKey: "versik:v2:anonymous:initial-sync",
  writable: true,
};

const LEGACY_NAMESPACE: StorageNamespace = {
  kind: "legacy_unknown",
  stateKey: "versik_app_state_v1",
  initialSyncKey: "versik_initial_sync_v1",
  writable: false,
};

export function isValidSupabaseUserId(value: unknown): value is string {
  return typeof value === "string" && SUPABASE_USER_ID_REGEX.test(value);
}

export function createAuthenticatedOwner(userId: string): Extract<StorageOwner, { kind: "authenticated" }> {
  if (!isValidSupabaseUserId(userId)) {
    throw new TypeError("A valid Supabase user ID is required");
  }

  return { kind: "authenticated", userId };
}

export function createStorageNamespace(owner: StorageOwner): StorageNamespace {
  if (owner.kind === "anonymous") {
    return ANONYMOUS_NAMESPACE;
  }

  if (owner.kind === "legacy_unknown") {
    return LEGACY_NAMESPACE;
  }

  if (!isValidSupabaseUserId(owner.userId)) {
    throw new TypeError("A valid Supabase user ID is required");
  }

  return {
    kind: "authenticated",
    userId: owner.userId,
    stateKey: `versik:v2:user:${owner.userId}:state`,
    initialSyncKey: `versik:v2:user:${owner.userId}:initial-sync`,
    writable: true,
  };
}

export function createStorageContext(owner: StorageOwner): StorageContext {
  return {
    owner,
    namespace: createStorageNamespace(owner),
  };
}

function requireWritableNamespace(owner: WritableStorageOwner): Exclude<StorageNamespace, { kind: "legacy_unknown" }> {
  const namespace = createStorageNamespace(owner);
  if (!namespace.writable) {
    throw new TypeError("legacy_unknown has no writable namespace");
  }
  return namespace;
}

export function createStateStorageKey(owner: WritableStorageOwner): string {
  return requireWritableNamespace(owner).stateKey;
}

export function createInitialSyncStorageKey(owner: WritableStorageOwner): string {
  return requireWritableNamespace(owner).initialSyncKey;
}

export function isWritableStorageNamespace(namespace: StorageNamespace): namespace is Exclude<StorageNamespace, { kind: "legacy_unknown" }> {
  return namespace.writable;
}
