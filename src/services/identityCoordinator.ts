import type {
  AuthEventName,
  AuthEventRecord,
  IdentityFence,
  IdentityFencingAuthority,
  LockedIdentity,
  StorageContext,
  TransitionMarker,
  TransitionPhase,
  WritableStorageOwner,
} from "@/types/identity";
import { createStorageContext, isValidSupabaseUserId } from "@/services/localNamespaces";
import {
  freezeIdentityFence,
  freezeStorageContext,
  freezeWritableOwner,
} from "@/types/identity";

export const IDENTITY_OWNERSHIP_LOCK = "versik:ownership:v2";
export const IDENTITY_MARKER_KEY = "versik:v2:identity-transition";

export type CurrentSession = Readonly<{
  readonly owner: WritableStorageOwner | null;
  readonly sessionGeneration: string;
}>;

export interface IdentitySessionProvider {
  /** Must return a local immutable snapshot synchronously; no network, storage, async, or identity work is allowed. */
  getCurrentSessionSnapshot(): CurrentSession;
}

export interface IdentityStorageProvider {
  read(key: string): string | null;
  write(key: string, value: string): void;
}

export interface IdentityLockProvider {
  request<T>(
    name: string,
    options: { readonly mode: "exclusive" },
    callback: () => Promise<T> | T
  ): Promise<T>;
}

export interface IdentitySignalProvider {
  /** Must only publish the already-created event and must not reenter identity coordination. */
  publish(event: AuthEventRecord): void;
}

export interface IdentityClock {
  now(): string;
}

export interface IdentityIdGenerator {
  create(): string;
}

export class InMemoryIdentityFencingAuthority implements IdentityFencingAuthority {
  private markerRevision = 0;
  private generation = 0;

  getSnapshot() {
    return Object.freeze({
      markerRevision: this.markerRevision,
      generation: this.generation,
    });
  }

  advanceForTransition(markerRevision: number) {
    if (!Number.isInteger(markerRevision) || markerRevision < 1 || markerRevision < this.markerRevision) {
      return null;
    }
    if (markerRevision > this.markerRevision) {
      this.markerRevision = markerRevision;
      this.generation += 1;
    }
    return this.getSnapshot();
  }
}

export type IdentityCoordinatorDependencies = Readonly<{
  readonly sessionProvider: IdentitySessionProvider;
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
  readonly fencingAuthority: IdentityFencingAuthority;
  readonly clock: IdentityClock;
  readonly idGenerator: IdentityIdGenerator;
  readonly signal?: IdentitySignalProvider;
}>;

export type IdentityCoordinatorState = Readonly<{
  readonly identityRevision: number;
  readonly owner: WritableStorageOwner | null;
  readonly locked: boolean;
  readonly marker: TransitionMarker | null;
}>;

export type IdentityTransitionResult =
  | Readonly<{ status: "prepared"; marker: TransitionMarker }>
  | Readonly<{ status: "committed"; context: StorageContext; identityRevision: number }>
  | Readonly<{ status: "already_committed" }>
  | Readonly<{ status: "stale" | "blocked" | "error" }>;

type MarkerRead =
  | Readonly<{ status: "missing" }>
  | Readonly<{ status: "invalid" }>
  | Readonly<{ status: "valid"; marker: TransitionMarker }>;

function sameOwner(a: WritableStorageOwner | null, b: WritableStorageOwner | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "authenticated" && b.kind === "authenticated") {
    return a.userId === b.userId;
  }
  return true;
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/;
  return isoPattern.test(value) && Number.isFinite(Date.parse(value));
}

function parseMarker(raw: string | null): TransitionMarker | null {
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TransitionMarker>;
    if (
      parsed.schemaVersion !== 1 ||
      typeof parsed.revision !== "number" ||
      !Number.isInteger(parsed.revision) ||
      parsed.revision < 1 ||
      typeof parsed.transitionId !== "string" ||
      !parsed.transitionId ||
      typeof parsed.phase !== "string" ||
      !["preparing", "draining", "authenticating", "committing", "stable", "locked"].includes(parsed.phase) ||
      !isValidIsoTimestamp(parsed.startedAt) ||
      !isValidIsoTimestamp(parsed.updatedAt) ||
      Date.parse(parsed.updatedAt) < Date.parse(parsed.startedAt)
    ) {
      return null;
    }
    return Object.freeze({
      schemaVersion: 1,
      revision: parsed.revision,
      transitionId: parsed.transitionId,
      phase: parsed.phase as TransitionPhase,
      startedAt: parsed.startedAt,
      updatedAt: parsed.updatedAt,
    });
  } catch {
    return null;
  }
}

function readMarker(storage: IdentityStorageProvider): MarkerRead {
  const raw = storage.read(IDENTITY_MARKER_KEY);
  if (raw === null) return { status: "missing" };
  const marker = parseMarker(raw);
  return marker === null
    ? { status: "invalid" }
    : { status: "valid", marker };
}

function isPendingPhase(phase: TransitionPhase): boolean {
  return phase === "preparing" || phase === "draining" || phase === "authenticating" || phase === "committing";
}

function makeMarker(
  revision: number,
  transitionId: string,
  phase: TransitionPhase,
  startedAt: string,
  updatedAt: string
): TransitionMarker {
  return Object.freeze({
    schemaVersion: 1,
    revision,
    transitionId,
    phase,
    startedAt,
    updatedAt,
  });
}

function isValidCurrentOwner(owner: unknown): owner is WritableStorageOwner {
  if (!owner || typeof owner !== "object") return false;
  const candidate = owner as Partial<WritableStorageOwner>;
  return candidate.kind === "anonymous" ||
    (candidate.kind === "authenticated" && isValidSupabaseUserId(candidate.userId));
}

function cloneCurrentSession(value: unknown): CurrentSession | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<CurrentSession>;
  if (!isValidCurrentOwner(candidate.owner) || typeof candidate.sessionGeneration !== "string" || !candidate.sessionGeneration) {
    return null;
  }
  return Object.freeze({
    owner: freezeWritableOwner(candidate.owner),
    sessionGeneration: candidate.sessionGeneration,
  });
}

export class IdentityCoordinator {
  private identityRevision = 0;
  private owner: WritableStorageOwner | null = null;
  private locked = true;
  private marker: TransitionMarker | null = null;
  private committedTransitionId: string | null = null;
  private eventSequence = 0;
  private latestAuthEvent: AuthEventRecord | null = null;

  constructor(private readonly dependencies: IdentityCoordinatorDependencies) {}

  getState(): IdentityCoordinatorState {
    return Object.freeze({
      identityRevision: this.identityRevision,
      owner: this.owner,
      locked: this.locked,
      marker: this.marker,
    });
  }

  getCurrentContext(): StorageContext | LockedIdentity {
    if (this.locked || this.owner === null) {
      const lockedIdentity: LockedIdentity = {
        kind: "locked",
        reason: this.marker ? "transition" : "uncertain",
      };
      return Object.freeze(lockedIdentity);
    }
    return freezeStorageContext(createStorageContext(this.owner));
  }

  recordAuthEvent(event: AuthEventName, userId: string | null): AuthEventRecord {
    const record = Object.freeze({
      event,
      userId,
      sequence: ++this.eventSequence,
    });
    this.latestAuthEvent = record;

    const eventOwner: WritableStorageOwner = userId === null
      ? { kind: "anonymous" }
      : { kind: "authenticated", userId };
    if (event !== "TOKEN_REFRESHED" || !sameOwner(this.owner, eventOwner)) {
      this.locked = true;
    }

    this.dependencies.signal?.publish(record);
    return record;
  }

  async prepareTransition(): Promise<IdentityTransitionResult> {
    if (typeof this.dependencies.locks?.request !== "function") {
      this.locked = true;
      return { status: "blocked" };
    }

    try {
      return await this.dependencies.locks.request(
        IDENTITY_OWNERSHIP_LOCK,
        { mode: "exclusive" },
        () => {
          let markerRead: MarkerRead;
          try {
            markerRead = readMarker(this.dependencies.storage);
          } catch {
            this.locked = true;
            return { status: "error" };
          }

          if (markerRead.status === "invalid") {
            this.locked = true;
            return { status: "blocked" };
          }
          if (markerRead.status === "valid" && markerRead.marker.phase !== "stable") {
            this.locked = true;
            return { status: "blocked" };
          }

          const currentRevision = markerRead.status === "valid" ? markerRead.marker.revision : 0;
          const revision = Math.max(this.identityRevision, currentRevision) + 1;
          const now = this.dependencies.clock.now();
          const marker = makeMarker(revision, this.dependencies.idGenerator.create(), "preparing", now, now);
          const fence = this.dependencies.fencingAuthority.advanceForTransition(revision);
          if (fence === null || fence.markerRevision !== revision) {
            this.locked = true;
            return { status: "blocked" };
          }

          this.dependencies.storage.write(IDENTITY_MARKER_KEY, JSON.stringify(marker));
          this.identityRevision = revision;
          this.marker = marker;
          this.locked = true;
          return { status: "prepared", marker };
        }
      );
    } catch {
      this.locked = true;
      return { status: "error" };
    }
  }

  async commitTransition(expectedMarker: TransitionMarker): Promise<IdentityTransitionResult> {
    try {
      return await this.dependencies.locks.request(
        IDENTITY_OWNERSHIP_LOCK,
        { mode: "exclusive" },
        () => {
          let markerRead: MarkerRead;
          try {
            markerRead = readMarker(this.dependencies.storage);
          } catch {
            this.locked = true;
            return { status: "error" };
          }

          if (markerRead.status === "missing" || markerRead.status === "invalid") {
            this.locked = true;
            return { status: markerRead.status === "invalid" ? "blocked" : "stale" };
          }

          const marker = markerRead.marker;
          let expectedIsValid = false;
          try {
            const parsedExpected = parseMarker(JSON.stringify(expectedMarker));
            expectedIsValid = parsedExpected !== null && isPendingPhase(parsedExpected.phase);
          } catch {
            expectedIsValid = false;
          }
          if (!expectedIsValid) {
            this.locked = true;
            return { status: "stale" };
          }

          if (
            marker.revision !== expectedMarker.revision ||
            marker.transitionId !== expectedMarker.transitionId
          ) {
            this.locked = true;
            return { status: "stale" };
          }

          if (marker.phase === "stable") {
            return this.committedTransitionId === marker.transitionId
              ? { status: "already_committed" }
              : { status: "stale" };
          }

          if (!isPendingPhase(marker.phase) || expectedMarker.phase !== marker.phase) {
            this.locked = true;
            return { status: "stale" };
          }

          const authority = this.dependencies.fencingAuthority.getSnapshot();
          if (authority.markerRevision > marker.revision) {
            this.locked = true;
            return { status: "stale" };
          }
          if (authority.markerRevision < marker.revision) {
            const advanced = this.dependencies.fencingAuthority.advanceForTransition(marker.revision);
            if (advanced === null || advanced.markerRevision !== marker.revision) {
              this.locked = true;
              return { status: "blocked" };
            }
          }

          const session = cloneCurrentSession(this.dependencies.sessionProvider.getCurrentSessionSnapshot());
          if (session === null) {
            this.locked = true;
            return { status: "blocked" };
          }

          const now = this.dependencies.clock.now();
          const committedMarker = makeMarker(
            marker.revision,
            marker.transitionId,
            "stable",
            marker.startedAt,
            now
          );
          this.dependencies.storage.write(IDENTITY_MARKER_KEY, JSON.stringify(committedMarker));

          this.owner = session.owner;
          this.identityRevision = marker.revision;
          this.marker = committedMarker;
          this.committedTransitionId = marker.transitionId;
          this.locked = false;

          return {
            status: "committed",
            context: freezeStorageContext(createStorageContext(session.owner)),
            identityRevision: this.identityRevision,
          };
        }
      );
    } catch {
      this.locked = true;
      return { status: "error" };
    }
  }

  async recoverTransition(): Promise<IdentityTransitionResult> {
    let markerRead: MarkerRead;
    try {
      markerRead = readMarker(this.dependencies.storage);
    } catch {
      this.locked = true;
      return { status: "error" };
    }

    if (markerRead.status === "missing") {
      this.locked = true;
      return { status: "blocked" };
    }
    if (markerRead.status === "invalid") {
      this.locked = true;
      return { status: "blocked" };
    }
    if (markerRead.marker.phase === "stable") {
      this.locked = true;
      return { status: "already_committed" };
    }
    if (!isPendingPhase(markerRead.marker.phase)) {
      this.locked = true;
      return { status: "stale" };
    }
    return this.commitTransition(markerRead.marker);
  }

  isSameIdentity(userId: string | null): boolean {
    return sameOwner(this.owner, userId === null ? { kind: "anonymous" } : { kind: "authenticated", userId });
  }

  isAuthEventCurrent(record: AuthEventRecord): boolean {
    return this.latestAuthEvent?.sequence === record.sequence;
  }

  getLatestAuthEvent(): AuthEventRecord | null {
    return this.latestAuthEvent;
  }

  getIdentityFence(): IdentityFence | null {
    if (this.owner === null || this.locked) return null;
    const authority = this.dependencies.fencingAuthority.getSnapshot();
    if (authority.markerRevision !== this.identityRevision) return null;
    return freezeIdentityFence({
      identityRevision: this.identityRevision,
      generation: authority.generation,
      owner: this.owner,
    });
  }
}
