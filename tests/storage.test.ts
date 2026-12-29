import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";
import {
  createPersistenceSession,
  loadLocalStateWithSession,
  saveLocalStateSafe,
} from "@/services/storage";
import { createAccountNamespace } from "@/services/accountIdentity";
import type { VersikState } from "@/types/versik";

class FakeLocalStorage {
  private values = new Map<string, string>();
  failReads = false;
  failWrites = false;

  getItem(key: string) {
    if (this.failReads) throw new Error("read failed");
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error("write failed");
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }

  clear() {
    this.values.clear();
  }
}

class ControlledLocks {
  private pending: Array<{
    name: string;
    callback: (lock: { name: string } | null) => Promise<unknown> | unknown;
    resolve: (value: unknown) => void;
    reject: (reason?: unknown) => void;
  }> = [];
  private waiters: Array<{
    expectedSize: number;
    resolve: () => void;
  }> = [];

  request(name: string, _options: unknown, callback: (lock: { name: string } | null) => Promise<unknown> | unknown) {
    return new Promise((resolve, reject) => {
      this.pending.push({ name, callback, resolve, reject });
      this.notifyWaiters();
    });
  }

  get size() {
    return this.pending.length;
  }

  waitForSize(expectedSize: number) {
    if (this.pending.length >= expectedSize) return Promise.resolve();

    return new Promise<void>((resolve) => {
      this.waiters.push({ expectedSize, resolve });
    });
  }

  private notifyWaiters() {
    const ready = this.waiters.filter((waiter) => this.pending.length >= waiter.expectedSize);
    this.waiters = this.waiters.filter((waiter) => this.pending.length < waiter.expectedSize);
    for (const waiter of ready) waiter.resolve();
  }

  async releaseNext() {
    const request = this.pending.shift();
    if (!request) throw new Error("No pending lock request");

    try {
      request.resolve(await request.callback({ name: request.name }));
    } catch (error) {
      request.reject(error);
    }
  }
}

const storage = new FakeLocalStorage();

Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: storage,
});

Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    locks: {
      request: async (_name: string, _options: unknown, callback: () => unknown) => callback(),
    },
  },
});

const localNamespace = createAccountNamespace({ kind: "local_anonymous" });
const makeState = (xp = 0): VersikState => ({
  profile: { ...DEFAULT_PROFILE, xp, updatedAt: "2025-01-01T00:00:00.000Z" },
  verses: [...DEFAULT_VERSES],
  outbox: [],
  version: 3,
});

describe("local persistence", () => {
  beforeEach(() => {
    storage.clear();
    storage.failReads = false;
    storage.failWrites = false;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        locks: {
          request: async (_name: string, _options: unknown, callback: () => unknown) => callback(),
        },
      },
    });
  });

  it("loads a valid snapshot and preserves it after a new session is opened", async () => {
    const first = loadLocalStateWithSession(localNamespace);
    const state = makeState(25);
    expect((await saveLocalStateSafe(state, first.session)).status).toBe("success");

    const second = loadLocalStateWithSession(localNamespace);
    expect(second.status).toBe("ready");
    expect(second.state.profile.xp).toBe(25);
  });

  it("blocks corrupted data without overwriting it", () => {
    storage.setItem(localNamespace.stateKey, "not-json");
    const loaded = loadLocalStateWithSession(localNamespace);

    expect(loaded.status).toBe("error");
    expect(loaded.session.isBlocked()).toBe(true);
    expect(storage.getItem(localNamespace.stateKey)).toBe("not-json");
  });

  it("fails safely when localStorage cannot be read", () => {
    storage.failReads = true;
    const loaded = loadLocalStateWithSession(localNamespace);

    expect(loaded.status).toBe("error");
    expect(loaded.session.isBlocked()).toBe(true);
  });

  it("serializes concurrent writes and rejects a stale second baseline", async () => {
    const locks = new ControlledLocks();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { locks },
    });

    const firstSession = createPersistenceSession(localNamespace.stateKey, null, "ready");
    const secondSession = createPersistenceSession(localNamespace.stateKey, null, "ready");
    const first = saveLocalStateSafe(makeState(10), firstSession);
    const second = saveLocalStateSafe(makeState(20), secondSession);

    await locks.waitForSize(1);
    expect(locks.size).toBe(1);

    await locks.releaseNext();
    await locks.waitForSize(1);
    expect(locks.size).toBe(1);

    await locks.releaseNext();
    expect((await first).status).toBe("success");
    expect((await second).status).toBe("conflict");
    expect(loadLocalStateWithSession(localNamespace).state.profile.xp).toBe(10);
  });

  it("invalidates a pending save when its persistence generation changes", async () => {
    const session = createPersistenceSession(localNamespace.stateKey, null, "ready");
    const pending = saveLocalStateSafe(makeState(40), session);
    session.invalidatePendingWrites();

    expect((await pending).status).toBe("stale");
    expect(storage.getItem(localNamespace.stateKey)).toBeNull();
  });

  it("does not overwrite newer data when a write fails", async () => {
    const loaded = loadLocalStateWithSession(localNamespace);
    storage.failWrites = true;

    expect((await saveLocalStateSafe(makeState(50), loaded.session)).status).toBe("error");
    expect(storage.getItem(localNamespace.stateKey)).toBeNull();
  });
});
