import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import type { AuthSessionId, AuthUserId } from "@/types/sessionAuthority";

const SUPABASE_USER_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type AccountOwner =
  | Readonly<{ readonly kind: "local_anonymous" }>
  | Readonly<{ readonly kind: "supabase_anonymous"; readonly userId: AuthUserId; readonly authSessionId: AuthSessionId }>
  | Readonly<{ readonly kind: "authenticated"; readonly userId: AuthUserId; readonly authSessionId: AuthSessionId }>;

export type AccountNamespace = Readonly<{
  readonly owner: AccountOwner;
  readonly stateKey: string;
  readonly initialSyncKey: string;
}>;

export type AccountIdentityResolution =
  | Readonly<{ readonly status: "ready"; readonly owner: AccountOwner; readonly namespace: AccountNamespace }>
  | Readonly<{ readonly status: "blocked"; readonly reason: "auth_unavailable" | "claims_unavailable" | "claims_invalid" | "session_mismatch" | "missing_session_id" }>;

function validUserId(value: unknown): value is string {
  return typeof value === "string" && SUPABASE_USER_ID_REGEX.test(value);
}

function brandedUserId(value: string): AuthUserId {
  return value as AuthUserId;
}

function brandedSessionId(value: string): AuthSessionId {
  return value as AuthSessionId;
}

export function createAccountNamespace(owner: AccountOwner): AccountNamespace {
  if (owner.kind === "local_anonymous") {
    return Object.freeze({
      owner,
      stateKey: "versik:v2:anonymous:state",
      initialSyncKey: "versik:v2:anonymous:initial-sync",
    });
  }

  const prefix = owner.kind === "authenticated" ? "user" : "supabase-anonymous";
  return Object.freeze({
    owner,
    stateKey: `versik:v2:${prefix}:${owner.userId}:state`,
    initialSyncKey: `versik:v2:${prefix}:${owner.userId}:initial-sync`,
  });
}

export async function resolveAccountIdentity(): Promise<AccountIdentityResolution> {
  if (!isSupabaseConfigured) {
    const owner: AccountOwner = { kind: "local_anonymous" };
    return { status: "ready", owner, namespace: createAccountNamespace(owner) };
  }

  const initialSessionResult = await supabase.auth.getSession();
  if (initialSessionResult.error) {
    const owner: AccountOwner = { kind: "local_anonymous" };
    return { status: "ready", owner, namespace: createAccountNamespace(owner) };
  }

  if (initialSessionResult.data.session === null) {
    const owner: AccountOwner = { kind: "local_anonymous" };
    return { status: "ready", owner, namespace: createAccountNamespace(owner) };
  }

  const claimsResult = await supabase.auth.getClaims();
  if (claimsResult.error || !claimsResult.data?.claims) {
    return { status: "blocked", reason: "claims_unavailable" };
  }

  const claims = claimsResult.data.claims as Record<string, unknown>;
  const refreshedSessionResult = await supabase.auth.getSession();
  if (refreshedSessionResult.error || refreshedSessionResult.data.session === null) {
    return { status: "blocked", reason: "session_mismatch" };
  }

  const session = refreshedSessionResult.data.session;
  const claimsSub = claims.sub;
  const sessionUserId = session.user.id;
  const sessionId = claims.session_id;
  const isAnonymous = claims.is_anonymous;

  if (!validUserId(claimsSub) || !validUserId(sessionUserId)) {
    return { status: "blocked", reason: "claims_invalid" };
  }
  if (claimsSub !== sessionUserId) {
    return { status: "blocked", reason: "session_mismatch" };
  }
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return { status: "blocked", reason: "missing_session_id" };
  }
  if (typeof isAnonymous !== "boolean") {
    return { status: "blocked", reason: "claims_invalid" };
  }

  const owner: AccountOwner = isAnonymous
    ? { kind: "supabase_anonymous", userId: brandedUserId(claimsSub), authSessionId: brandedSessionId(sessionId) }
    : { kind: "authenticated", userId: brandedUserId(claimsSub), authSessionId: brandedSessionId(sessionId) };

  return { status: "ready", owner, namespace: createAccountNamespace(owner) };
}

export function isSameAccountOwner(a: AccountOwner, b: AccountOwner): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "local_anonymous" && b.kind === "local_anonymous") return true;
  if (a.kind === "local_anonymous" || b.kind === "local_anonymous") return false;
  return a.userId === b.userId;
}
