import {
  IDENTITY_MARKER_KEY,
  IDENTITY_OWNERSHIP_LOCK,
  type IdentityLockProvider,
  type IdentityStorageProvider,
} from "@/services/identityCoordinator";
import { createStorageNamespace, isValidSupabaseUserId } from "@/services/localNamespaces";
import type {
  A3MarkerRead,
  A3NamespaceRead,
  A3SentinelRead,
  A3TransitionMarker,
  BootstrapSentinel,
  WritableStorageNamespace,
} from "@/services/a3/bootstrapTypes";
import type { StorageOwner, WritableStorageOwner } from "@/types/identity";

export const A3_SENTINEL_KEY = "versik:v2:bootstrap-sentinel";
export const A3_OWNERSHIP_LOCK = IDENTITY_OWNERSHIP_LOCK;

const TRANSITION_PHASES = [
  "preparing",
  "draining",
  "authenticating",
  "committing",
  "stable",
  "locked",
] as const;

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const pattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
  return pattern.test(value) && Number.isFinite(Date.parse(value));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isWritableOwner(value: unknown): value is WritableStorageOwner {
  if (!isPlainRecord(value)) return false;
  if (value.kind === "anonymous") return Object.keys(value).length === 1;
  return value.kind === "authenticated" &&
    Object.keys(value).length === 2 &&
    isValidSupabaseUserId(value.userId);
}

function isWritableNamespace(value: unknown): value is WritableStorageNamespace {
  if (!isPlainRecord(value) || value.writable !== true) return false;
  if (value.kind === "anonymous") {
    return Object.keys(value).length === 4 &&
      value.stateKey === "versik:v2:anonymous:state" &&
      value.initialSyncKey === "versik:v2:anonymous:initial-sync";
  }
  return value.kind === "authenticated" &&
    Object.keys(value).length === 5 &&
    isValidSupabaseUserId(value.userId) &&
    value.stateKey === `versik:v2:user:${value.userId}:state` &&
    value.initialSyncKey === `versik:v2:user:${value.userId}:initial-sync`;
}

function isOwnerNamespacePairValid(owner: WritableStorageOwner, namespace: WritableStorageNamespace): boolean {
  try {
    const expected = createStorageNamespace(owner);
    return JSON.stringify(expected) === JSON.stringify(namespace);
  } catch {
    return false;
  }
}

function cloneOwner(owner: WritableStorageOwner): WritableStorageOwner {
  return owner.kind === "anonymous"
    ? Object.freeze({ kind: "anonymous" })
    : Object.freeze({ kind: "authenticated", userId: owner.userId });
}

function cloneNamespace(namespace: WritableStorageNamespace): WritableStorageNamespace {
  if (namespace.kind === "anonymous") {
    return Object.freeze({
      kind: "anonymous",
      stateKey: namespace.stateKey,
      initialSyncKey: namespace.initialSyncKey,
      writable: true,
    });
  }
  return Object.freeze({
    kind: "authenticated",
    userId: namespace.userId,
    stateKey: namespace.stateKey,
    initialSyncKey: namespace.initialSyncKey,
    writable: true,
  });
}

function cloneMarker(value: Record<string, unknown>): A3TransitionMarker {
  const owner = value.owner as WritableStorageOwner;
  const namespace = value.namespace as WritableStorageNamespace;
  const previousOwner = value.previousOwner as WritableStorageOwner | null;
  const previousNamespace = value.previousNamespace as WritableStorageNamespace | null;
  return Object.freeze({
    schemaVersion: 2,
    kind: "a3_identity_marker",
    revision: value.revision as number,
    generation: value.generation as number,
    transitionId: value.transitionId as string,
    phase: value.phase as A3TransitionMarker["phase"],
    owner: cloneOwner(owner),
    namespace: cloneNamespace(namespace),
    stateKey: value.stateKey as string,
    initialSyncKey: value.initialSyncKey as string,
    previousOwner: previousOwner === null ? null : cloneOwner(previousOwner),
    previousNamespace: previousNamespace === null ? null : cloneNamespace(previousNamespace),
    startedAt: value.startedAt as string,
    updatedAt: value.updatedAt as string,
  });
}

function cloneSentinel(value: Record<string, unknown>): BootstrapSentinel {
  const owner = value.owner as WritableStorageOwner;
  const namespace = value.namespace as WritableStorageNamespace;
  return Object.freeze({
    schemaVersion: 1,
    kind: "bootstrap_sentinel",
    revision: value.revision as number,
    generation: value.generation as number,
    transitionId: value.transitionId as string,
    owner: cloneOwner(owner),
    namespace: cloneNamespace(namespace),
    stateKey: value.stateKey as string,
    initialSyncKey: value.initialSyncKey as string,
  });
}

function parseA3Marker(raw: string): A3TransitionMarker | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!isPlainRecord(value) ||
      !hasOnlyKeys(value, [
        "schemaVersion", "kind", "revision", "generation", "transitionId", "phase",
        "owner", "namespace", "stateKey", "initialSyncKey", "previousOwner",
        "previousNamespace", "startedAt", "updatedAt",
      ]) ||
      value.schemaVersion !== 2 ||
      value.kind !== "a3_identity_marker" ||
      typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 1 ||
      typeof value.generation !== "number" || !Number.isInteger(value.generation) || value.generation < 0 ||
      typeof value.transitionId !== "string" || value.transitionId.length === 0 ||
      typeof value.phase !== "string" || !TRANSITION_PHASES.includes(value.phase as typeof TRANSITION_PHASES[number]) ||
      !isWritableOwner(value.owner) || !isWritableNamespace(value.namespace) ||
      !isOwnerNamespacePairValid(value.owner, value.namespace) ||
      value.stateKey !== value.namespace.stateKey ||
      value.initialSyncKey !== value.namespace.initialSyncKey ||
      ((value.previousOwner === null) !== (value.previousNamespace === null)) ||
      (value.previousOwner !== null && !isWritableOwner(value.previousOwner)) ||
      (value.previousNamespace !== null && !isWritableNamespace(value.previousNamespace)) ||
      (value.previousOwner !== null && value.previousNamespace !== null &&
        !isOwnerNamespacePairValid(value.previousOwner as WritableStorageOwner, value.previousNamespace as WritableStorageNamespace)) ||
      !isIsoTimestamp(value.startedAt) || !isIsoTimestamp(value.updatedAt) ||
      Date.parse(value.updatedAt) < Date.parse(value.startedAt)) {
      return null;
    }
    return cloneMarker(value);
  } catch {
    return null;
  }
}

function parseSentinel(raw: string): BootstrapSentinel | null {
  try {
    const value = JSON.parse(raw) as unknown;
    if (!isPlainRecord(value) ||
      !hasOnlyKeys(value, [
        "schemaVersion", "kind", "revision", "generation", "transitionId", "owner",
        "namespace", "stateKey", "initialSyncKey",
      ]) ||
      value.schemaVersion !== 1 ||
      value.kind !== "bootstrap_sentinel" ||
      typeof value.revision !== "number" || !Number.isInteger(value.revision) || value.revision < 1 ||
      typeof value.generation !== "number" || !Number.isInteger(value.generation) || value.generation < 0 ||
      typeof value.transitionId !== "string" || value.transitionId.length === 0 ||
      !isWritableOwner(value.owner) || !isWritableNamespace(value.namespace) ||
      !isOwnerNamespacePairValid(value.owner, value.namespace) ||
      value.stateKey !== value.namespace.stateKey ||
      value.initialSyncKey !== value.namespace.initialSyncKey) {
      return null;
    }
    return cloneSentinel(value);
  } catch {
    return null;
  }
}

export function readA3Marker(storage: IdentityStorageProvider): A3MarkerRead {
  let raw: string | null;
  try {
    raw = storage.read(IDENTITY_MARKER_KEY);
  } catch {
    return { status: "read_error" };
  }
  if (raw === null) return { status: "missing" };
  if (raw.length === 0) return { status: "invalid", raw };

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (isPlainRecord(parsed) && parsed.schemaVersion === 1) {
      return { status: "a2_marker", raw };
    }
    if (isPlainRecord(parsed) && parsed.schemaVersion === 2 && parsed.kind === "a3_identity_marker") {
      const marker = parseA3Marker(raw);
      return marker === null ? { status: "invalid", raw } : { status: "valid", marker };
    }
    return { status: "unknown", raw };
  } catch {
    return { status: "invalid", raw };
  }
}

export function readA3Sentinel(storage: IdentityStorageProvider): A3SentinelRead {
  let raw: string | null;
  try {
    raw = storage.read(A3_SENTINEL_KEY);
  } catch {
    return { status: "read_error" };
  }
  if (raw === null) return { status: "missing" };
  const sentinel = raw.length === 0 ? null : parseSentinel(raw);
  return sentinel === null ? { status: "invalid", raw } : { status: "valid", sentinel };
}

export function readA3Namespace(
  storage: IdentityStorageProvider,
  namespace: WritableStorageNamespace
): A3NamespaceRead {
  let state: string | null;
  let initialSync: string | null;
  try {
    state = storage.read(namespace.stateKey);
    initialSync = storage.read(namespace.initialSyncKey);
  } catch {
    return { state: "read_error", initialSync: "read_error" };
  }
  return {
    state: state === null ? "missing" : "exists",
    initialSync: initialSync === null ? "missing" : "exists",
  };
}

export function sentinelFromMarker(marker: A3TransitionMarker): BootstrapSentinel {
  return Object.freeze({
    schemaVersion: 1,
    kind: "bootstrap_sentinel",
    revision: marker.revision,
    generation: marker.generation,
    transitionId: marker.transitionId,
    owner: cloneOwner(marker.owner),
    namespace: cloneNamespace(marker.namespace),
    stateKey: marker.stateKey,
    initialSyncKey: marker.initialSyncKey,
  });
}

function sameOwner(a: WritableStorageOwner, b: WritableStorageOwner): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "anonymous" || (b.kind === "authenticated" && a.userId === b.userId);
}

function sameNamespace(a: WritableStorageNamespace, b: WritableStorageNamespace): boolean {
  if (a.kind !== b.kind || a.stateKey !== b.stateKey || a.initialSyncKey !== b.initialSyncKey || a.writable !== b.writable) {
    return false;
  }
  return a.kind === "anonymous" || (b.kind === "authenticated" && a.userId === b.userId);
}

export function markerMatchesSentinel(marker: A3TransitionMarker, sentinel: BootstrapSentinel): boolean {
  return marker.revision === sentinel.revision &&
    marker.generation === sentinel.generation &&
    marker.transitionId === sentinel.transitionId &&
    sameOwner(marker.owner, sentinel.owner) &&
    sameNamespace(marker.namespace, sentinel.namespace) &&
    marker.stateKey === sentinel.stateKey &&
    marker.initialSyncKey === sentinel.initialSyncKey;
}

export function exactStorageValue<T>(
  storage: IdentityStorageProvider,
  key: string,
  expected: T,
  serialize: (value: T) => string
): boolean {
  try {
    return storage.read(key) === serialize(expected);
  } catch {
    return false;
  }
}

export function serializeMarker(marker: A3TransitionMarker): string {
  return JSON.stringify(marker);
}

export function serializeSentinel(sentinel: BootstrapSentinel): string {
  return JSON.stringify(sentinel);
}

export type A3LockProvider = IdentityLockProvider;

export { IDENTITY_MARKER_KEY, IDENTITY_OWNERSHIP_LOCK };
