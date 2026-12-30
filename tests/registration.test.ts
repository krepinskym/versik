import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PROFILE } from "@/data/defaultVerses";
import { adoptInitialSyncIntent } from "@/services/storage";
import {
  adoptPendingRegistration,
  hashInitialSyncSecret,
  RegistrationAttemptGate,
  savePendingRegistrationWithHash,
} from "@/services/registration";
import type { InitialSyncIntent } from "@/services/storage";

class FakeLocalStorage {
  private values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }

  removeItem(key: string) {
    this.values.delete(key);
  }
}

const storage = new FakeLocalStorage();
const userId = "11111111-1111-4111-8111-111111111111";
const sourceKey = "versik:v2:anonymous:initial-sync";
const targetKey = `versik:v2:user:${userId}:initial-sync`;

const makeIntent = (): InitialSyncIntent => ({
  secret: "a".repeat(64),
  userId: null,
  fencingToken: null,
  createdAt: "2025-01-01T00:00:00.000Z",
  expectedBatchCount: 0,
  batches: [],
  status: "pending",
  snapshot: {
    profile: { ...DEFAULT_PROFILE },
    verses: [],
    batches: [],
    preparedAt: "2025-01-01T00:00:00.000Z",
    lastIncludedEventId: null,
  },
});

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      locks: {
        request: async (_name: string, _options: unknown, callback: () => unknown) => callback(),
      },
    },
  });
  storage.removeItem(sourceKey);
  storage.removeItem(targetKey);
  storage.removeItem("versik:v2:anonymous:pending-registration");
});

describe("registration helpers", () => {
  it("creates the exact SHA-256 metadata expected by the database trigger", async () => {
    await expect(hashInitialSyncSecret("")).resolves.toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });

  it("prevents a second registration submission while the first is running", () => {
    const gate = new RegistrationAttemptGate();
    expect(gate.tryStart()).toBe(true);
    expect(gate.tryStart()).toBe(false);
    gate.finish();
    expect(gate.tryStart()).toBe(true);
  });

  it("keeps the anonymous intent and adopts a copy for the authenticated namespace", async () => {
    const intent = makeIntent();
    storage.setItem(sourceKey, JSON.stringify(intent));

    expect(await savePendingRegistrationWithHash("User@example.com", intent)).toBe(true);
    expect(await adoptPendingRegistration("user@example.com", userId, sourceKey, targetKey)).toBe(true);

    const source = JSON.parse(storage.getItem(sourceKey) as string) as InitialSyncIntent;
    const target = JSON.parse(storage.getItem(targetKey) as string) as InitialSyncIntent;
    expect(source.userId).toBeNull();
    expect(target.userId).toBe(userId);
    expect(target.secret).toBe(intent.secret);
    expect(target.status).toBe("pending");
  });

  it("is safe to repeat adoption without replacing an existing identical intent", async () => {
    const intent = makeIntent();
    storage.setItem(sourceKey, JSON.stringify(intent));
    await savePendingRegistrationWithHash("user@example.com", intent);

    expect(await adoptPendingRegistration("user@example.com", userId, sourceKey, targetKey)).toBe(true);
    expect(await adoptPendingRegistration("user@example.com", userId, sourceKey, targetKey)).toBe(false);
    expect(await adoptInitialSyncIntent(targetKey, intent, userId)).not.toBeNull();
  });

  it("does not adopt data for a different email", async () => {
    const intent = makeIntent();
    storage.setItem(sourceKey, JSON.stringify(intent));
    await savePendingRegistrationWithHash("first@example.com", intent);

    expect(await adoptPendingRegistration("second@example.com", userId, sourceKey, targetKey)).toBe(false);
    expect(storage.getItem(targetKey)).toBeNull();
  });
});
