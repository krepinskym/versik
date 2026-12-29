import { describe, expect, it } from "vitest";
import { classifyIdentityEvent, createIdentityGeneration } from "@/services/identityLifecycle";
import { createAccountNamespace, resolveAccountIdentity, type AccountOwner } from "@/services/accountIdentity";
import type { AuthEventName } from "@/types/identity";

type FakeAuthListener = (event: AuthEventName, session: { user: { id: string } } | null) => void;

class FakeAuthClient {
  private listener: FakeAuthListener | null = null;

  onAuthStateChange(listener: FakeAuthListener) {
    this.listener = listener;
    return { unsubscribe: () => { this.listener = null; } };
  }

  emit(event: AuthEventName, userId: string | null) {
    this.listener?.(event, userId ? { user: { id: userId } } : null);
  }
}

const authenticated = (userId: string): AccountOwner => ({
  kind: "authenticated",
  userId,
  authSessionId: "session-id",
} as AccountOwner);

describe("identity lifecycle", () => {
  it("preserves the same authenticated identity across refresh, update, MFA and recovery", () => {
    const owner = authenticated("11111111-1111-4111-8111-111111111111");
    const events: AuthEventName[] = ["TOKEN_REFRESHED", "USER_UPDATED", "MFA_CHALLENGE_VERIFIED", "PASSWORD_RECOVERY"];

    for (const event of events) {
      expect(classifyIdentityEvent(event, owner, owner.userId)).toBe("preserve");
    }
  });

  it("uses a user namespace rather than a session id", () => {
    const first = {
      kind: "authenticated",
      userId: "11111111-1111-4111-8111-111111111111",
      authSessionId: "first-session",
    } as AccountOwner;
    const second = {
      kind: "authenticated",
      userId: first.userId,
      authSessionId: "second-session",
    } as AccountOwner;

    expect(classifyIdentityEvent("TOKEN_REFRESHED", first, first.userId)).toBe("preserve");
    expect(createAccountNamespace(first).stateKey).toBe(createAccountNamespace(second).stateKey);
  });

  it("transitions on sign-in to another account and sign-out from an account", () => {
    const owner = authenticated("11111111-1111-4111-8111-111111111111");
    expect(classifyIdentityEvent("SIGNED_IN", owner, "22222222-2222-4222-8222-222222222222")).toBe("transition");
    expect(classifyIdentityEvent("SIGNED_OUT", owner, null)).toBe("transition");
  });

  it("keeps local anonymous and authenticated namespaces isolated", () => {
    const local = createAccountNamespace({ kind: "local_anonymous" });
    const account = createAccountNamespace(authenticated("11111111-1111-4111-8111-111111111111"));
    expect(local.stateKey).not.toBe(account.stateKey);
    expect(local.initialSyncKey).not.toBe(account.initialSyncKey);
  });

  it("falls back to local anonymous mode when Supabase is not configured", async () => {
    const resolution = await resolveAccountIdentity();
    expect(resolution.status).toBe("ready");
    if (resolution.status === "ready") {
      expect(resolution.owner.kind).toBe("local_anonymous");
    }
  });

  it("blocks ambiguous refreshes but starts a recoverable transition for recovery", () => {
    expect(classifyIdentityEvent("TOKEN_REFRESHED", null, "11111111-1111-4111-8111-111111111111")).toBe("blocked");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", null, "11111111-1111-4111-8111-111111111111")).toBe("transition");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", null, null)).toBe("transition");
  });

  it("transitions recovery away from an old owner unless the event proves the same owner", () => {
    const first = authenticated("11111111-1111-4111-8111-111111111111");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", first, first.userId)).toBe("preserve");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", first, "22222222-2222-4222-8222-222222222222")).toBe("transition");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", first, null)).toBe("transition");
  });

  it("allows a later sign-in or refresh to supersede recovery work", () => {
    const first = authenticated("11111111-1111-4111-8111-111111111111");
    const second = authenticated("22222222-2222-4222-8222-222222222222");

    expect(classifyIdentityEvent("PASSWORD_RECOVERY", first, null)).toBe("transition");
    expect(classifyIdentityEvent("SIGNED_IN", first, second.userId)).toBe("transition");
    expect(classifyIdentityEvent("TOKEN_REFRESHED", first, second.userId)).toBe("blocked");
  });

  it("keeps recovery writes unavailable until a resolved namespace is applied", () => {
    const local = { kind: "local_anonymous" } as AccountOwner;
    const account = authenticated("11111111-1111-4111-8111-111111111111");

    expect(classifyIdentityEvent("PASSWORD_RECOVERY", null, null)).toBe("transition");
    expect(classifyIdentityEvent("PASSWORD_RECOVERY", local, account.userId)).toBe("transition");
    expect(createAccountNamespace(local).stateKey).not.toBe(createAccountNamespace(account).stateKey);
  });

  it("handles rapid fake Auth events deterministically", () => {
    const auth = new FakeAuthClient();
    const owner = authenticated("11111111-1111-4111-8111-111111111111");
    const dispositions: string[] = [];
    auth.onAuthStateChange((event, session) => {
      dispositions.push(classifyIdentityEvent(event, owner, session?.user.id ?? null));
    });

    auth.emit("TOKEN_REFRESHED", owner.userId);
    auth.emit("USER_UPDATED", owner.userId);
    auth.emit("SIGNED_OUT", null);

    expect(dispositions).toEqual(["preserve", "preserve", "transition"]);
  });

  it("invalidates stale asynchronous work with one generation fence", () => {
    const fence = createIdentityGeneration();
    const oldGeneration = fence.current();
    fence.advance();

    expect(fence.isCurrent(oldGeneration)).toBe(false);
    expect(fence.isCurrent(fence.current())).toBe(true);
  });
});
