import type {
  AuthEventName,
  AuthEventRecord,
  IdentityFence,
  LockedIdentity,
  StorageContext,
  TransitionMarker,
  TransitionPhase,
  WritableStorageOwner,
} from "@/types/identity";
import { createStorageContext, isValidSupabaseUserId } from "@/services/localNamespaces";
import { freezeIdentityFence, freezeStorageContext } from "@/types/identity";

export const IDENTITY_OWNERSHIP_LOCK = "versik:ownership:v2";
export const IDENTITY_MARKER_KEY = "versik:v2:identity-transition";

export type CurrentSession = Readonly<{
  readonly owner: WritableStorageOwner | null;
  readonly sessionGeneration: string;
}>;

export interface IdentitySessionProvider {
  /** Must return a local in-memory snapshot synchronously; no network or async work is allowed. */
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
  publish(event: AuthEventRecord): void;
}

export interface IdentityClock {
  now(): string;
}

export interface IdentityIdGenerator {
  create(): string;
}

export type IdentityCoordinatorDependencies = Readonly<{
  readonly sessionProvider: IdentitySessionProvider;
  readonly storage: IdentityStorageProvider;
  readonly locks: IdentityLockProvider;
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
  | Readonly<{ status: "stale" | "blocked" | "error" }>;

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

function isValidCurrentOwner(owner: WritableStorageOwner | null): owner is WritableStorageOwner {
  return owner !== null && (
    owner.kind === "anonymous" ||
    isValidSupabaseUserId(owner.userId)
  );
}

export class IdentityCoordinator {
  private identityRevision = 0;
  private owner: WritableStorageOwner | null = null;
  private locked = true;
  private marker: TransitionMarker | null = null;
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
          const currentMarker = parseMarker(this.dependencies.storage.read(IDENTITY_MARKER_KEY));
          const revision = Math.max(this.identityRevision, currentMarker?.revision ?? 0) + 1;
          const now = this.dependencies.clock.now();
          const marker = makeMarker(revision, this.dependencies.idGenerator.create(), "preparing", now, now);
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
          const marker = parseMarker(this.dependencies.storage.read(IDENTITY_MARKER_KEY));
          if (
            marker === null ||
            marker.revision !== expectedMarker.revision ||
            marker.transitionId !== expectedMarker.transitionId ||
            marker.phase === "locked"
          ) {
            this.locked = true;
            return { status: "stale" };
          }

          const session = this.dependencies.sessionProvider.getCurrentSessionSnapshot();
          if (!isValidCurrentOwner(session.owner)) {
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
    let marker: TransitionMarker | null;
    try {
      marker = parseMarker(this.dependencies.storage.read(IDENTITY_MARKER_KEY));
    } catch {
      this.locked = true;
      return { status: "error" };
    }

    if (marker === null) {
      this.locked = true;
      return { status: "blocked" };
    }
    return this.commitTransition(marker);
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
    return freezeIdentityFence({ identityRevision: this.identityRevision, owner: this.owner });
  }
}
