import { InitialSyncIntent, adoptInitialSyncIntent, loadInitialSyncIntent } from "@/services/storage";

const PENDING_REGISTRATION_KEY = "versik:v2:anonymous:pending-registration";

type PendingRegistration = {
  email: string;
  intentHash: string;
};

const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class RegistrationAttemptGate {
  private active = false;

  tryStart(): boolean {
    if (this.active) return false;
    this.active = true;
    return true;
  }

  finish(): void {
    this.active = false;
  }
}

export async function hashInitialSyncSecret(secret: string): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;

  try {
    const bytes = new TextEncoder().encode(secret);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}


export async function savePendingRegistrationWithHash(email: string, intent: InitialSyncIntent): Promise<boolean> {
  const intentHash = await hashInitialSyncSecret(intent.secret);
  if (!intentHash) return false;

  try {
    const value: PendingRegistration = {
      email: normalizeEmail(email),
      intentHash,
    };
    if (!value.email || !SHA256_HEX_REGEX.test(value.intentHash)) return false;
    localStorage.setItem(PENDING_REGISTRATION_KEY, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function loadPendingRegistration(): PendingRegistration | null {
  try {
    const raw = localStorage.getItem(PENDING_REGISTRATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingRegistration>;
    if (
      !parsed ||
      typeof parsed.email !== "string" ||
      !parsed.email ||
      typeof parsed.intentHash !== "string" ||
      !SHA256_HEX_REGEX.test(parsed.intentHash)
    ) {
      return null;
    }
    return { email: parsed.email, intentHash: parsed.intentHash };
  } catch {
    return null;
  }
}

export async function adoptPendingRegistration(
  email: string | undefined,
  userId: string,
  sourceIntentKey: string,
  targetIntentKey: string
): Promise<boolean> {
  if (!email || !UUID_REGEX.test(userId)) return false;

  const pending = loadPendingRegistration();
  if (!pending || pending.email !== normalizeEmail(email)) return false;

  const sourceIntent = loadInitialSyncIntent(sourceIntentKey);
  if (!sourceIntent) return false;

  const sourceHash = await hashInitialSyncSecret(sourceIntent.secret);
  if (!sourceHash || sourceHash !== pending.intentHash) return false;

  const adopted = await adoptInitialSyncIntent(targetIntentKey, sourceIntent, userId);
  if (!adopted) return false;

  try {
    localStorage.removeItem(PENDING_REGISTRATION_KEY);
  } catch {
    return false;
  }

  return true;
}

export function clearPendingRegistration(): void {
  try {
    localStorage.removeItem(PENDING_REGISTRATION_KEY);
  } catch {
    // Keep the marker if storage is temporarily unavailable.
  }
}
