import type { AccountOwner } from "@/services/accountIdentity";
import type { AuthEventName } from "@/types/identity";

export type IdentityEventDisposition = "preserve" | "transition" | "blocked";

export type IdentityLifecycleSnapshot = Readonly<{
  owner: AccountOwner | null;
  generation: number;
}>;

export function sameApplicationIdentity(
  currentOwner: AccountOwner | null,
  nextOwner: AccountOwner | null
): boolean {
  if (currentOwner === null || nextOwner === null) return currentOwner === nextOwner;
  if (currentOwner.kind !== nextOwner.kind) return false;
  if (currentOwner.kind === "local_anonymous" || nextOwner.kind === "local_anonymous") return false;
  return currentOwner.userId === nextOwner.userId;
}

export function classifyIdentityEvent(
  event: AuthEventName,
  currentOwner: AccountOwner | null,
  eventUserId: string | null
): IdentityEventDisposition {
  if (event === "PASSWORD_RECOVERY") {
    if (currentOwner?.kind === "authenticated" && currentOwner.userId === eventUserId) {
      return "preserve";
    }
    return "transition";
  }

  if (
    event === "TOKEN_REFRESHED" ||
    event === "USER_UPDATED" ||
    event === "MFA_CHALLENGE_VERIFIED"
  ) {
    if (currentOwner?.kind === "authenticated" && currentOwner.userId === eventUserId) {
      return "preserve";
    }
    if (currentOwner?.kind === "local_anonymous" && eventUserId === null) {
      return "preserve";
    }
    return "blocked";
  }

  if (event === "SIGNED_IN") {
    if (currentOwner?.kind === "authenticated" && currentOwner.userId === eventUserId) {
      return "preserve";
    }
    return "transition";
  }

  if (event === "SIGNED_OUT") {
    return currentOwner === null || currentOwner.kind === "local_anonymous"
      ? "preserve"
      : "transition";
  }

  if (event === "INITIAL_SESSION") {
    return currentOwner === null ? "transition" : "blocked";
  }

  return "blocked";
}

export function createIdentityGeneration(initial = 0) {
  let generation = initial;

  return {
    current(): number {
      return generation;
    },
    advance(): number {
      generation += 1;
      return generation;
    },
    isCurrent(expected: number): boolean {
      return generation === expected;
    },
  };
}

export function snapshotIdentityLifecycle(
  owner: AccountOwner | null,
  generation: number
): IdentityLifecycleSnapshot {
  return Object.freeze({ owner, generation });
}
