import React, { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo } from "react";
import { User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";
import { Verse, UserProfile, VersikState, DailyActivityItem, GameModeStats, OutboxEvent, OutboxEventType } from "@/types/versik";
import { DEFAULT_PROFILE, DEFAULT_VERSES } from "@/data/defaultVerses";
import {
  loadLocalStateWithSession,
  saveLocalStateSafe,
  flushPersistenceQueue,
  validateImportedJsonState,
  replaceLocalStateSafe,
  exportVersikStateJson,
  calculateUpdatedStreak,
  generateEventId,
  PersistenceSession,
  PersistenceSaveResult,
  saveInitialSyncSnapshot,
  createInitialSyncIntent,
  InitialSyncIntent,
  loadInitialSyncIntent,
  saveInitialSyncLock,
  markInitialSyncCompleted,
  runWithInitialSyncRestoreLock,
} from "@/services/storage";
import { acquireInitialSyncLock, resumeInitialSyncLock, transferInitialSyncSnapshot, completeInitialSync } from "@/services/supabaseSync";
import { createAccountNamespace, resolveAccountIdentity, type AccountNamespace, type AccountOwner, isSameAccountOwner } from "@/services/accountIdentity";
import { adoptPendingRegistration } from "@/services/registration";
import { loadCloudAccount } from "@/services/cloudHydration";
import { classifyIdentityEvent } from "@/services/identityLifecycle";
import type { AuthEventName } from "@/types/identity";

export interface NewVerseInput {
  reference: string;
  text: string;
  translation?: string;
  category?: string;
}

export interface VersikContextValue {
  verses: Verse[];
  profile: UserProfile;
  isInitialized: boolean;
  syncStatus: "local" | "syncing" | "synced" | "error";
  isPersistenceBlocked: boolean;
  // Auth state
  user: User | null;
  accountNamespace: AccountNamespace | null;
  authLoading: boolean;
  isSupabaseConfigured: boolean;
  signOut: () => Promise<void>;
  refreshCloudData: () => Promise<void>;
  // Verse management
  addVerse: (input: NewVerseInput) => Verse | null;
  updateVerse: (id: string, updates: Partial<Verse>) => void;
  deleteVerse: (id: string) => void;
  getVerseById: (id: string) => Verse | undefined;
  // Learning & practice results
  recordPracticeResult: (
    verseId: string,
    isCorrect: boolean,
    customXp?: number,
    gameMode?: keyof GameModeStats
  ) => { heartsDecreased: boolean; xpEarned: number; newMasteryLevel: number };
  recordVanishingAssessment: (
    verseId: string,
    score: number,
    xpEarned: number
  ) => { xpEarned: number; newMasteryLevel: number };
  // Hearts & XP & Streak
  useHeart: () => boolean;
  refillHearts: (amount?: number) => void;
  addXp: (amount: number) => void;
  touchStreak: () => void;
  // Reset & CSV
  resetToDefaults: () => void;
  exportToCsv: () => string;
  importFromCsv: (csvText: string) => { added: number; errors: string[] };
  // Snapshot
  prepareLocalStateSnapshot: () => Promise<
    | { status: "success"; state: VersikState }
    | { status: "error" | "conflict" | "no_web_locks" | "state_changed" | "blocked" | "stale" }
  >;
  prepareInitialSyncSnapshot: () => Promise<
    | { status: "success"; intent: InitialSyncIntent }
    | { status: "error" | "conflict" | "no_web_locks" | "state_changed" | "blocked" | "stale" | "snapshot_unavailable" }
  >;
  restoreFromJson: (jsonText: string) => Promise<
    | { status: "success" }
    | { status: "invalid" }
    | { status: "conflict" }
    | { status: "error" | "no_web_locks" | "stale" | "blocked" }
  >;
  exportJsonBackup: () => string;
}

const VersikContext = createContext<VersikContextValue | undefined>(undefined);

function areBatchesEqual(b1: { batchId: string; verseIds: string[] }[], b2: { batchId: string; verseIds: string[] }[]): boolean {
  if (b1.length !== b2.length) return false;
  for (let i = 0; i < b1.length; i++) {
    if (b1[i].batchId !== b2[i].batchId) return false;
    if (b1[i].verseIds.length !== b2[i].verseIds.length) return false;
    for (let j = 0; j < b1[i].verseIds.length; j++) {
      if (b1[i].verseIds[j] !== b2[i].verseIds[j]) return false;
    }
  }
  return true;
}

const blockedPersistenceSession: PersistenceSession = Object.freeze({
  getState: () => "error" as const,
  getLastConfirmedJson: () => null,
  setLastConfirmedJson: () => undefined,
  isBlocked: () => true,
  block: () => undefined,
  invalidatePendingWrites: () => undefined,
  getGeneration: () => 0,
  getStorageKey: () => "versik:blocked",
});

type AppliedIdentityResolution =
  | Readonly<{ status: "ready"; user: User | null }>
  | Readonly<{ status: "blocked" }>
  | Readonly<{ status: "stale" }>;

export const VersikProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const emptyState: VersikState = {
    profile: { ...DEFAULT_PROFILE },
    verses: [...DEFAULT_VERSES],
    outbox: [],
    version: 3,
  };
  const [state, setState] = useState<VersikState>(emptyState);
  const stateRef = useRef<VersikState>(emptyState);
  const sessionRef = useRef<PersistenceSession>(blockedPersistenceSession);
  const namespaceRef = useRef<AccountNamespace | null>(null);
  const ownerRef = useRef<AccountOwner | null>(null);
  const initialSanitizedJsonRef = useRef<string | null>(null);

  const [isInitialized, setIsInitialized] = useState(false);
  const [syncStatus, setSyncStatus] = useState<"local" | "syncing" | "synced" | "error">("error");
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);

  const saveSequenceRef = useRef(0);
  const saveDisabledRef = useRef(true);
  const isHydratingRef = useRef(false);
  const profileLoadingMapRef = useRef<Map<string, Promise<void>>>(new Map());
  const ensureAndLoadProfileRef = useRef<(authUser: User) => Promise<void>>(() => Promise.resolve());
  const authUserIdRef = useRef<string | null>(null);
  const authEventSequenceRef = useRef(0);
  const identityEpochRef = useRef(0);

  const blockIdentity = useCallback(() => {
    identityEpochRef.current += 1;
    sessionRef.current.invalidatePendingWrites();
    sessionRef.current.block();
    ownerRef.current = null;
    namespaceRef.current = null;
    authUserIdRef.current = null;
    saveDisabledRef.current = true;
    const blockedState: VersikState = {
      profile: { ...DEFAULT_PROFILE },
      verses: [...DEFAULT_VERSES],
      outbox: [],
      version: 3,
    };
    stateRef.current = blockedState;
    setState(blockedState);
    initialSanitizedJsonRef.current = null;
    setUser(null);
    setAuthLoading(false);
    setSyncStatus("error");
  }, []);

  const applyIdentityResolution = useCallback(async (
    resolution: Awaited<ReturnType<typeof resolveAccountIdentity>>,
    eventSession: User | null,
    eventSequence: number,
    transitionEpoch: number
  ): Promise<AppliedIdentityResolution> => {
    if (eventSequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) {
      return { status: "stale" };
    }
    if (resolution.status === "blocked") {
      blockIdentity();
      return { status: "blocked" };
    }

    if (resolution.owner.kind === "local_anonymous") {
      if (eventSession !== null) {
        blockIdentity();
        return { status: "blocked" };
      }
    } else if (eventSession === null || eventSession.id !== resolution.owner.userId) {
      blockIdentity();
      return { status: "blocked" };
    }

    if (
      ownerRef.current !== null &&
      isSameAccountOwner(ownerRef.current, resolution.owner) &&
      namespaceRef.current !== null &&
      namespaceRef.current.stateKey === resolution.namespace.stateKey &&
      namespaceRef.current.initialSyncKey === resolution.namespace.initialSyncKey &&
      !sessionRef.current.isBlocked()
    ) {
      setAuthLoading(false);
      setUser(eventSession);
      return { status: "ready", user: eventSession };
    }

    const loaded = loadLocalStateWithSession(resolution.namespace);
    if (eventSequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) {
      return { status: "stale" };
    }

    stateRef.current = loaded.state;
    setState(loaded.state);
    sessionRef.current = loaded.session;
    ownerRef.current = resolution.owner;
    namespaceRef.current = resolution.namespace;
    initialSanitizedJsonRef.current = JSON.stringify(loaded.state);
    saveDisabledRef.current = loaded.status === "error";
    setSyncStatus(loaded.status === "error" ? "error" : "local");
    setAuthLoading(false);
    setIsInitialized(true);
    return { status: "ready", user: eventSession };
  }, [blockIdentity]);

  type OwnerBoundOperationContext = Readonly<{
    operationId: string;
    owner: AccountOwner;
    namespace: AccountNamespace;
    persistenceSession: PersistenceSession;
    sessionGeneration: number;
    identityEpoch: number;
  }>;

  const captureOperationContext = useCallback((): OwnerBoundOperationContext | null => {
    const owner = ownerRef.current;
    const namespace = namespaceRef.current;
    const persistenceSession = sessionRef.current;
    if (
      owner === null ||
      namespace === null ||
      saveDisabledRef.current ||
      persistenceSession.isBlocked() ||
      persistenceSession.getState() === "error"
    ) {
      return null;
    }

    return Object.freeze({
      operationId: generateEventId(),
      owner,
      namespace,
      persistenceSession,
      sessionGeneration: persistenceSession.getGeneration(),
      identityEpoch: identityEpochRef.current,
    });
  }, []);

  const isOperationContextActive = useCallback((context: OwnerBoundOperationContext): boolean => {
    return (
      ownerRef.current !== null &&
      isSameAccountOwner(ownerRef.current, context.owner) &&
      namespaceRef.current === context.namespace &&
      sessionRef.current === context.persistenceSession &&
      sessionRef.current.getGeneration() === context.sessionGeneration &&
      identityEpochRef.current === context.identityEpoch &&
      !saveDisabledRef.current &&
      !context.persistenceSession.isBlocked() &&
      context.persistenceSession.getState() !== "error"
    );
  }, []);

  const updateState = useCallback((updater: (prev: VersikState) => VersikState): VersikState => {
    const nextState = updater(stateRef.current);
    stateRef.current = nextState;
    setState(nextState);
    return nextState;
  }, []);

  useEffect(() => {
    let isMounted = true;
    let eventChain: Promise<void> = Promise.resolve();

    const processAuthEvent = async (event: AuthEventName, eventSession: User | null, sequence: number, transitionEpoch: number) => {
      if (!isMounted || sequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) return;

      switch (event) {
        case "INITIAL_SESSION":
        case "SIGNED_IN":
        case "SIGNED_OUT":
        case "TOKEN_REFRESHED":
        case "USER_UPDATED":
        case "PASSWORD_RECOVERY":
        case "MFA_CHALLENGE_VERIFIED":
          break;
        default:
          blockIdentity();
          return;
      }

      try {
        const resolution = await resolveAccountIdentity();
        if (!isMounted || sequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) return;

        let resolvedSession = eventSession;
        if (resolution.status === "ready" && resolution.owner.kind !== "local_anonymous" && resolvedSession === null) {
          const currentSession = await supabase.auth.getSession();
          if (
            currentSession.error ||
            currentSession.data.session === null ||
            currentSession.data.session.user.id !== resolution.owner.userId
          ) {
            blockIdentity();
            return;
          }
          resolvedSession = currentSession.data.session.user;
        }

        if (!isMounted || sequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) return;
        const applied = await applyIdentityResolution(resolution, resolvedSession, sequence, transitionEpoch);
        if (!isMounted || sequence !== authEventSequenceRef.current || transitionEpoch !== identityEpochRef.current) return;
        if (applied.status !== "ready" || resolution.status !== "ready") return;

        setUser(applied.user);
        authUserIdRef.current = resolution.owner.kind === "local_anonymous" ? null : resolution.owner.userId;

        if (resolvedSession !== null && resolution.owner.kind === "authenticated") {
          const anonymousNamespace = createAccountNamespace({ kind: "local_anonymous" });
          await adoptPendingRegistration(
            resolvedSession.email,
            resolution.owner.userId,
            anonymousNamespace.initialSyncKey,
            resolution.namespace.initialSyncKey
          );
          setAuthLoading(true);
          await ensureAndLoadProfileRef.current(resolvedSession);
          if (isMounted && sequence === authEventSequenceRef.current && transitionEpoch === identityEpochRef.current) {
            setAuthLoading(false);
          }
        }
      } catch {
        if (isMounted && sequence === authEventSequenceRef.current && transitionEpoch === identityEpochRef.current) blockIdentity();
      }
    };

    const queueAuthEvent = (event: AuthEventName, session: { user: User } | null) => {
      const sequence = ++authEventSequenceRef.current;
      const eventUserId = session?.user.id ?? null;
      const disposition = classifyIdentityEvent(event, ownerRef.current, eventUserId);

      if (disposition !== "preserve") {
        blockIdentity();
      }

      const transitionEpoch = identityEpochRef.current;
      if (disposition === "transition") {
        setAuthLoading(true);
      }

      eventChain = eventChain.then(() => {
        if (disposition === "blocked") return;
        return processAuthEvent(event, session?.user ?? null, sequence, transitionEpoch);
      });
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      queueAuthEvent(event as AuthEventName, session);
    });

    return () => {
      isMounted = false;
      authEventSequenceRef.current += 1;
      authListener.subscription.unsubscribe();
    };
  }, [applyIdentityResolution, blockIdentity]);

  function ensureAndLoadProfile(authUser: User): Promise<void> {
    const context = captureOperationContext();
    if (
      context === null ||
      context.owner.kind === "local_anonymous" ||
      authUser.id !== context.owner.userId
    ) {
      return Promise.resolve();
    }

    const map = profileLoadingMapRef.current;
    const operationKey = `${authUser.id}:${context.sessionGeneration}`;
    if (map.has(operationKey)) {
      return map.get(operationKey)!;
    }

    let resolvePromise!: () => void;
    const promise = new Promise<void>((resolve) => {
      resolvePromise = resolve;
    });

    map.set(operationKey, promise);

    const applyInitialSyncSnapshot = async (intent: InitialSyncIntent): Promise<boolean> => {
      if (!intent.snapshot || !isOperationContextActive(context)) return false;
      const nextState: VersikState = {
        profile: intent.snapshot.profile,
        verses: intent.snapshot.verses,
        outbox: stateRef.current.outbox,
        version: 3,
      };
      isHydratingRef.current = true;
      const saveResult = await saveLocalStateSafe(nextState, context.persistenceSession);
      if (!isOperationContextActive(context)) {
        isHydratingRef.current = false;
        return false;
      }
      if (saveResult.status !== "success") {
        isHydratingRef.current = false;
        return false;
      }
      stateRef.current = nextState;
      setState(nextState);
      initialSanitizedJsonRef.current = JSON.stringify(nextState);
      isHydratingRef.current = false;
      return true;
    };

    (async () => {
      try {
        setSyncStatus("syncing");
        isHydratingRef.current = true;

        const cloudResult = await loadCloudAccount(authUser.id);
        if (!isOperationContextActive(context)) {
          isHydratingRef.current = false;
          resolvePromise();
          return;
        }

        if (cloudResult.status === "error") {
          console.error("Cloud hydration failed:", cloudResult.message);
          isHydratingRef.current = false;
          setSyncStatus("error");
          resolvePromise();
          return;
        }

        const hydratedState: VersikState = {
          profile: cloudResult.profile,
          verses: cloudResult.verses,
          outbox: stateRef.current.outbox,
          version: 3,
        };
        const savedHydratedState = await saveLocalStateSafe(hydratedState, context.persistenceSession);
        if (!isOperationContextActive(context)) {
          isHydratingRef.current = false;
          resolvePromise();
          return;
        }
        if (savedHydratedState.status !== "success") {
          isHydratingRef.current = false;
          setSyncStatus("error");
          resolvePromise();
          return;
        }

        stateRef.current = hydratedState;
        setState(hydratedState);
        initialSanitizedJsonRef.current = JSON.stringify(hydratedState);
        isHydratingRef.current = false;

        const intent = loadInitialSyncIntent(context.namespace.initialSyncKey);
        
        if (!intent) {
          setSyncStatus("synced");
        } else {
            // Validate intent and snapshot structure
            let isValidIntent = true;
            try {
              if (!intent.snapshot || intent.expectedBatchCount !== intent.batches.length || !areBatchesEqual(intent.snapshot.batches, intent.batches)) {
                isValidIntent = false;
              }
            } catch {
              isValidIntent = false;
            }

            if (!isValidIntent) {
              setSyncStatus("error");
            } else if (intent.userId !== null && intent.userId !== authUser.id) {
              setSyncStatus("syncing");
            } else if (intent.userId === null && (intent.status === "completed" || intent.status === "in_progress")) {
              setSyncStatus("syncing");
            } else if (intent.status === "completed") {
              setSyncStatus("synced");
            } else if (intent.status === "in_progress") {
              setSyncStatus("syncing");
              if (
                intent.fencingToken !== null &&
                intent.secret !== null &&
                intent.snapshot !== null &&
                intent.expectedBatchCount !== null
              ) {
                if (isOperationContextActive(context)) {
                  const alreadyCompleted = await completeInitialSync(intent.fencingToken);

                  if (!isOperationContextActive(context)) {
                    resolvePromise();
                    return;
                  }

                  if (alreadyCompleted) {
                    let completedIntent = await markInitialSyncCompleted(context.namespace.initialSyncKey, authUser.id, intent.fencingToken);

                    if (!isOperationContextActive(context)) {
                      resolvePromise();
                      return;
                    }

                    if (completedIntent === null) {
                      const fallbackCompleted = loadInitialSyncIntent(context.namespace.initialSyncKey);
                      if (!isOperationContextActive(context)) {
                        resolvePromise();
                        return;
                      }
                      if (
                        fallbackCompleted !== null &&
                        fallbackCompleted.userId === authUser.id &&
                        fallbackCompleted.fencingToken === intent.fencingToken &&
                        fallbackCompleted.status === "completed" &&
                        fallbackCompleted.snapshot !== null &&
                        fallbackCompleted.expectedBatchCount === fallbackCompleted.batches.length &&
                        areBatchesEqual(fallbackCompleted.snapshot.batches, fallbackCompleted.batches)
                      ) {
                        completedIntent = fallbackCompleted;
                      }
                    }

                    const isCompletedValid =
                      completedIntent !== null &&
                      completedIntent.userId === authUser.id &&
                      completedIntent.fencingToken === intent.fencingToken &&
                      completedIntent.status === "completed" &&
                      completedIntent.snapshot !== null &&
                      completedIntent.expectedBatchCount === completedIntent.batches.length &&
                      areBatchesEqual(completedIntent.snapshot.batches, completedIntent.batches);

                    if (isCompletedValid) {
                      const snapshotApplied = await applyInitialSyncSnapshot(completedIntent!);
                      setSyncStatus(snapshotApplied ? "synced" : "error");
                    } else {
                      setSyncStatus("error");
                    }
                  } else {
                    const returnedToken = await resumeInitialSyncLock(
                      intent.fencingToken,
                      intent.secret,
                      intent.expectedBatchCount
                    );

                    if (!isOperationContextActive(context)) {
                      resolvePromise();
                      return;
                    }

                    if (returnedToken === null) {
                      setSyncStatus("error");
                    } else {
                      const savedIntent = await saveInitialSyncLock(context.namespace.initialSyncKey, authUser.id, returnedToken);

                      if (!isOperationContextActive(context)) {
                        resolvePromise();
                        return;
                      }

                      let verifiedIntent: InitialSyncIntent | null = null;
                      if (
                        savedIntent !== null &&
                        savedIntent.userId === authUser.id &&
                        savedIntent.fencingToken === returnedToken &&
                        savedIntent.status === "in_progress" &&
                        savedIntent.snapshot !== null &&
                        savedIntent.expectedBatchCount === savedIntent.batches.length &&
                        areBatchesEqual(savedIntent.snapshot.batches, savedIntent.batches)
                      ) {
                        verifiedIntent = savedIntent;
                      } else {
                        const fallbackIntent = loadInitialSyncIntent(context.namespace.initialSyncKey);
                        if (!isOperationContextActive(context)) {
                          resolvePromise();
                          return;
                        }
                        if (
                          fallbackIntent !== null &&
                          fallbackIntent.userId === authUser.id &&
                          fallbackIntent.fencingToken === returnedToken &&
                          fallbackIntent.status === "in_progress" &&
                          fallbackIntent.snapshot !== null &&
                          fallbackIntent.expectedBatchCount === fallbackIntent.batches.length &&
                          areBatchesEqual(fallbackIntent.snapshot.batches, fallbackIntent.batches)
                        ) {
                          verifiedIntent = fallbackIntent;
                        }
                      }

                      if (verifiedIntent === null || verifiedIntent.snapshot === null) {
                        setSyncStatus("error");
                      } else {
                        const transferSuccess = await transferInitialSyncSnapshot(
                          returnedToken,
                          verifiedIntent.snapshot
                        );

                        if (!isOperationContextActive(context)) {
                          resolvePromise();
                          return;
                        }

                        if (!transferSuccess) {
                          setSyncStatus("error");
                        } else {
                          const completionSuccess = await completeInitialSync(returnedToken);

                          if (!isOperationContextActive(context)) {
                            resolvePromise();
                            return;
                          }

                          if (!completionSuccess) {
                            setSyncStatus("error");
                          } else {
                            let completedIntent = await markInitialSyncCompleted(context.namespace.initialSyncKey, authUser.id, returnedToken);

                            if (!isOperationContextActive(context)) {
                              resolvePromise();
                              return;
                            }

                            if (completedIntent === null) {
                              const fallbackCompleted = loadInitialSyncIntent(context.namespace.initialSyncKey);
                              if (!isOperationContextActive(context)) {
                                resolvePromise();
                                return;
                              }
                              if (
                                fallbackCompleted !== null &&
                                fallbackCompleted.userId === authUser.id &&
                                fallbackCompleted.fencingToken === returnedToken &&
                                fallbackCompleted.status === "completed" &&
                                fallbackCompleted.snapshot !== null &&
                                fallbackCompleted.expectedBatchCount === fallbackCompleted.batches.length &&
                                areBatchesEqual(fallbackCompleted.snapshot.batches, fallbackCompleted.batches)
                              ) {
                                completedIntent = fallbackCompleted;
                              }
                            }

                            const isCompletedValid =
                              completedIntent !== null &&
                              completedIntent.userId === authUser.id &&
                              completedIntent.fencingToken === returnedToken &&
                              completedIntent.status === "completed" &&
                              completedIntent.snapshot !== null &&
                              completedIntent.expectedBatchCount === completedIntent.batches.length &&
                              areBatchesEqual(completedIntent.snapshot.batches, completedIntent.batches);

                            if (isCompletedValid) {
                              const snapshotApplied = await applyInitialSyncSnapshot(completedIntent!);
                              setSyncStatus(snapshotApplied ? "synced" : "error");
                            } else {
                              setSyncStatus("error");
                            }
                          }
                        }
                      }
                    }
                  }
                }
              } else {
                setSyncStatus("error");
              }
            } else if (intent.status === "pending") {
              setSyncStatus("syncing");
              if (isOperationContextActive(context)) {
                const fencingToken = await acquireInitialSyncLock(intent.secret, intent.expectedBatchCount);
                
                if (!isOperationContextActive(context)) {
                  resolvePromise();
                  return;
                }

                if (fencingToken !== null) {
                  const savedIntent = await saveInitialSyncLock(context.namespace.initialSyncKey, authUser.id, fencingToken);
                  
                  if (!isOperationContextActive(context)) {
                    resolvePromise();
                    return;
                  }

                  const verifiedIntent = savedIntent !== null &&
                    savedIntent.userId === authUser.id &&
                    savedIntent.fencingToken === fencingToken &&
                    savedIntent.status === "in_progress" &&
                    savedIntent.snapshot !== null &&
                    savedIntent.expectedBatchCount === savedIntent.batches.length &&
                    areBatchesEqual(savedIntent.snapshot.batches, savedIntent.batches)
                    ? savedIntent
                    : loadInitialSyncIntent(context.namespace.initialSyncKey);

                  if (
                    verifiedIntent === null ||
                    verifiedIntent.userId !== authUser.id ||
                    verifiedIntent.fencingToken !== fencingToken ||
                    verifiedIntent.status !== "in_progress" ||
                    verifiedIntent.snapshot === null ||
                    verifiedIntent.expectedBatchCount !== verifiedIntent.batches.length ||
                    !areBatchesEqual(verifiedIntent.snapshot.batches, verifiedIntent.batches)
                  ) {
                    setSyncStatus("error");
                  } else {
                    const transferSuccess = await transferInitialSyncSnapshot(fencingToken, verifiedIntent.snapshot);
                    if (!isOperationContextActive(context)) {
                      resolvePromise();
                      return;
                    }

                    if (!transferSuccess) {
                      setSyncStatus("error");
                    } else {
                      const completionSuccess = await completeInitialSync(fencingToken);
                      if (!isOperationContextActive(context)) {
                        resolvePromise();
                        return;
                      }

                      if (!completionSuccess) {
                        setSyncStatus("error");
                      } else {
                        const completedIntent = await markInitialSyncCompleted(
                          context.namespace.initialSyncKey,
                          authUser.id,
                          fencingToken
                        );
                        if (!isOperationContextActive(context)) {
                          resolvePromise();
                          return;
                        }

                        if (
                          completedIntent !== null &&
                          completedIntent.userId === authUser.id &&
                          completedIntent.fencingToken === fencingToken &&
                          completedIntent.status === "completed"
                        ) {
                          const snapshotApplied = await applyInitialSyncSnapshot(completedIntent);
                          setSyncStatus(snapshotApplied ? "synced" : "error");
                        } else {
                          setSyncStatus("error");
                        }
                      }
                    }
                  }
                } else {
                  // acquireInitialSyncLock returned null, do not change intent, lock may still be active up to 60s
                }
              }
            } else {
              setSyncStatus("syncing");
            }
          }
        resolvePromise();
      } catch (err) {
        isHydratingRef.current = false;
        if (isOperationContextActive(context)) {
          console.error("Profile sync exception:", err);
          setSyncStatus("error");
        }
        resolvePromise();
      } finally {
        if (map.get(operationKey) === promise) {
          map.delete(operationKey);
        }
      }
    })();

    return promise;
  }

  ensureAndLoadProfileRef.current = ensureAndLoadProfile;

  const refreshProfile = async () => {
    if (!user) return;
    await ensureAndLoadProfile(user);
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  useEffect(() => {
    if (!isInitialized) {
      setIsInitialized(true);
      return;
    }

    if (isHydratingRef.current) {
      return;
    }

    if (saveDisabledRef.current) {
      return;
    }

    const currentJson = JSON.stringify(state);

    if (initialSanitizedJsonRef.current !== null) {
      const initialSnapshot = initialSanitizedJsonRef.current;
      initialSanitizedJsonRef.current = null;
      if (currentJson === initialSnapshot) {
        return;
      }
    }

    const lastConfirmed = sessionRef.current.getLastConfirmedJson();

    if (currentJson === lastConfirmed) {
      return;
    }

    const context = captureOperationContext();
    if (context === null) {
      return;
    }

    const sequenceId = ++saveSequenceRef.current;

    saveLocalStateSafe(state, context.persistenceSession).then((result) => {
      if (sequenceId !== saveSequenceRef.current || !isOperationContextActive(context)) {
        return;
      }

      if (result.status === "stale") {
        return;
      }

      if (result.status !== "success") {
        saveDisabledRef.current = true;
      }

      if (result.status === "success") {
        if (syncStatus === "error") {
          setSyncStatus("local");
        }
      } else {
        setSyncStatus("error");
      }
    });
  }, [captureOperationContext, isInitialized, isOperationContextActive, state]);

  const prepareLocalStateSnapshot = useCallback(async (): Promise<
    | { status: "success"; state: VersikState }
    | { status: "error" | "conflict" | "no_web_locks" | "state_changed" | "blocked" | "stale" }
  > => {
    const context = captureOperationContext();
    if (context === null || isHydratingRef.current) {
      return { status: "blocked" };
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      if (isHydratingRef.current) {
        return { status: "blocked" };
      }
      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }

      await flushPersistenceQueue(context.persistenceSession.getStorageKey());

      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }

      const currentState = stateRef.current;
      let capturedJson: string;
      let clonedState: VersikState;

      try {
        capturedJson = JSON.stringify(currentState);
        clonedState = JSON.parse(capturedJson);
      } catch {
        return { status: "error" };
      }

      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }

      let res: PersistenceSaveResult;
      try {
        res = await saveLocalStateSafe(clonedState, context.persistenceSession);
      } catch {
        return { status: "error" };
      }

      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }

      if (res.status === "stale") {
        return { status: "stale" };
      }

      if (res.status !== "success") {
        return { status: res.status };
      }

      if (stateRef.current === currentState) {
        try {
          const verifyJson = JSON.stringify(stateRef.current);
          if (verifyJson === capturedJson) {
            return { status: "success", state: clonedState };
          }
        } catch {
          return { status: "error" };
        }
      }
    }

    return { status: "state_changed" };
  }, [captureOperationContext, isOperationContextActive]);

  const prepareInitialSyncSnapshot = useCallback(async (): Promise<
    | { status: "success"; intent: InitialSyncIntent }
    | { status: "error" | "conflict" | "no_web_locks" | "state_changed" | "blocked" | "stale" | "snapshot_unavailable" }
  > => {
    const context = captureOperationContext();
    if (context === null || isHydratingRef.current) {
      return { status: "blocked" };
    }
    try {
      const localResult = await prepareLocalStateSnapshot();
      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }
      if (localResult.status !== "success") {
        return localResult;
      }

      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }

      let intent = loadInitialSyncIntent(context.namespace.initialSyncKey);
      if (intent === null) {
        intent = await createInitialSyncIntent(context.namespace.initialSyncKey);
      }
      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }
      if (intent === null) {
        return { status: "snapshot_unavailable" };
      }

      intent = await saveInitialSyncSnapshot(context.namespace.initialSyncKey, localResult.state);
      if (!isOperationContextActive(context) || isHydratingRef.current) {
        return { status: "blocked" };
      }
      if (intent === null) {
        return { status: "snapshot_unavailable" };
      }

      return { status: "success", intent };
    } catch {
      return { status: "snapshot_unavailable" };
    }
  }, [captureOperationContext, isOperationContextActive, prepareLocalStateSnapshot]);

  // Helper to append outbox event with single generated event_id
  const createOutboxEvent = (type: OutboxEventType, payload: Record<string, unknown>, createdAtIso?: string): OutboxEvent => ({
    event_id: generateEventId(),
    event_type: type,
    created_at: createdAtIso || new Date().toISOString(),
    payload,
    status: "pending",
  });

  const touchStreak = useCallback(() => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    updateState((prev) => {
      const { newStreak, newMaxStreak, todayStr } = calculateUpdatedStreak(
        prev.profile.streak,
        prev.profile.maxStreak,
        prev.profile.lastActiveDate
      );
      if (prev.profile.lastActiveDate === todayStr && prev.profile.streak === newStreak && prev.profile.maxStreak === newMaxStreak) {
        return prev;
      }
      const event = createOutboxEvent("STREAK_TOUCHED", {
        streak: newStreak,
        maxStreak: newMaxStreak,
        lastActiveDate: todayStr,
      });

      return {
        ...prev,
        profile: {
          ...prev.profile,
          streak: newStreak,
          maxStreak: newMaxStreak,
          lastActiveDate: todayStr,
          updatedAt: new Date().toISOString(),
        },
        outbox: [...prev.outbox, event],
      };
    });
  }, [updateState]);

  const addVerse = useCallback((input: NewVerseInput): Verse | null => {
    if (isHydratingRef.current) return null;
    if (saveDisabledRef.current) {
      return null;
    }
    const newVerse: Verse = {
      id: `verse-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      reference: input.reference.trim(),
      text: input.text.trim(),
      translation: input.translation?.trim() || "ČEP",
      category: input.category?.trim() || "Obecné",
      masteryLevel: 1,
      correctCount: 0,
      mistakesCount: 0,
      lastPracticedAt: null,
      createdAt: new Date().toISOString(),
    };

    const event = createOutboxEvent("VERSE_CREATED", { verse: newVerse });

    updateState((prev) => ({
      ...prev,
      verses: [newVerse, ...prev.verses],
      outbox: [...prev.outbox, event],
    }));

    return newVerse;
  }, [updateState]);

  const updateVerse = useCallback((id: string, updates: Partial<Verse>) => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    const event = createOutboxEvent("VERSE_UPDATED", { id, updates });
    updateState((prev) => ({
      ...prev,
      verses: prev.verses.map((v) => (v.id === id ? { ...v, ...updates } : v)),
      outbox: [...prev.outbox, event],
    }));
  }, [updateState]);

  const deleteVerse = useCallback((id: string) => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    const event = createOutboxEvent("VERSE_DELETED", { id });
    updateState((prev) => ({
      ...prev,
      verses: prev.verses.filter((v) => v.id !== id),
      outbox: [...prev.outbox, event],
    }));
  }, [updateState]);

  const getVerseById = useCallback(
    (id: string) => state.verses.find((v) => v.id === id),
    [state.verses]
  );

  const useHeart = useCallback((): boolean => {
    if (isHydratingRef.current) return false;
    if (saveDisabledRef.current) return false;
    let decreased = false;
    updateState((prev) => {
      if (prev.profile.hearts <= 0) {
        return prev;
      }
      decreased = true;
      const nextHearts = Math.max(0, prev.profile.hearts - 1);
      const event = createOutboxEvent("HEART_USED", { hearts: nextHearts });
      return {
        ...prev,
        profile: {
          ...prev.profile,
          hearts: nextHearts,
          updatedAt: new Date().toISOString(),
        },
        outbox: [...prev.outbox, event],
      };
    });
    return decreased;
  }, [updateState]);

  const refillHearts = useCallback((amount?: number) => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    updateState((prev) => {
      const targetHearts = amount !== undefined 
        ? Math.min(prev.profile.maxHearts, prev.profile.hearts + amount)
        : prev.profile.maxHearts;

      const event = createOutboxEvent("HEARTS_REFILLED", { hearts: targetHearts });

      return {
        ...prev,
        profile: {
          ...prev.profile,
          hearts: targetHearts,
          lastHeartRefillAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        outbox: [...prev.outbox, event],
      };
    });
  }, [updateState]);

  const addXp = useCallback((amount: number) => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    if (amount <= 0) return;
    updateState((prev) => {
      const newXp = prev.profile.xp + amount;
      const event = createOutboxEvent("XP_ADDED", { amount, totalXp: newXp });
      return {
        ...prev,
        profile: {
          ...prev.profile,
          xp: newXp,
          updatedAt: new Date().toISOString(),
        },
        outbox: [...prev.outbox, event],
      };
    });
  }, [updateState]);

  const updateProfileActivityAndStats = (
    profile: UserProfile,
    isCorrect: boolean,
    calculatedXp: number,
    gameMode?: keyof GameModeStats,
    timestampIso?: string
  ): UserProfile => {
    const { newStreak, newMaxStreak, todayStr } = calculateUpdatedStreak(
      profile.streak,
      profile.maxStreak,
      profile.lastActiveDate,
      timestampIso
    );

    const existingDay = profile.dailyActivity[todayStr] || {
      date: todayStr,
      practicesCount: 0,
      correctCount: 0,
      mistakesCount: 0,
      xpEarned: 0,
    };

    const updatedDay: DailyActivityItem = {
      ...existingDay,
      practicesCount: existingDay.practicesCount + 1,
      correctCount: existingDay.correctCount + (isCorrect ? 1 : 0),
      mistakesCount: existingDay.mistakesCount + (isCorrect ? 0 : 1),
      xpEarned: existingDay.xpEarned + calculatedXp,
    };

    const newDailyActivity = {
      ...profile.dailyActivity,
      [todayStr]: updatedDay,
    };

    const newGameModeStats: GameModeStats = { ...profile.gameModeStats };
    if (gameMode && newGameModeStats[gameMode] !== undefined) {
      newGameModeStats[gameMode] += 1;
    }

    return {
      ...profile,
      streak: newStreak,
      maxStreak: newMaxStreak,
      lastActiveDate: todayStr,
      dailyActivity: newDailyActivity,
      gameModeStats: newGameModeStats,
      updatedAt: timestampIso || new Date().toISOString(),
    };
  };

  const recordPracticeResult = useCallback(
    (
      verseId: string,
      isCorrect: boolean,
      customXp?: number,
      gameMode?: keyof GameModeStats
    ) => {
      if (isHydratingRef.current) {
        return { heartsDecreased: false, xpEarned: 0, newMasteryLevel: 1 };
      }
      if (saveDisabledRef.current || !stateRef.current) {
        return { heartsDecreased: false, xpEarned: 0, newMasteryLevel: 1 };
      }

      const currentState = stateRef.current;
      const verseExists = currentState.verses.some((v) => v.id === verseId);
      if (!verseExists) {
        return { heartsDecreased: false, xpEarned: 0, newMasteryLevel: 1 };
      }

      const nowIso = new Date().toISOString();
      const calculatedXp = isCorrect ? (customXp !== undefined ? customXp : 10) : 0;
      const activeGameMode = gameMode || "order";

      let evaluatedHeartsDecreased = false;
      let evaluatedMastery = 1;

      let newHearts = currentState.profile.hearts;
      if (!isCorrect) {
        if (newHearts > 0) {
          newHearts -= 1;
          evaluatedHeartsDecreased = true;
        }
      }

      const newXp = currentState.profile.xp + calculatedXp;

      const updatedVerses = currentState.verses.map((verse) => {
        if (verse.id !== verseId) return verse;

        const newCorrect = verse.correctCount + (isCorrect ? 1 : 0);
        const newMistakes = verse.mistakesCount + (isCorrect ? 0 : 1);

        let mastery = verse.masteryLevel;
        if (isCorrect) {
          if (newCorrect >= 10) mastery = 5;
          else if (newCorrect >= 7) mastery = Math.max(mastery, 4);
          else if (newCorrect >= 4) mastery = Math.max(mastery, 3);
          else if (newCorrect >= 2) mastery = Math.max(mastery, 2);
          else mastery = Math.max(mastery, 1);
        } else {
          if (newMistakes > newCorrect * 2 && mastery > 1) {
            mastery = Math.max(1, mastery - 1);
          }
        }
        evaluatedMastery = mastery;

        return {
          ...verse,
          masteryLevel: mastery,
          correctCount: newCorrect,
          mistakesCount: newMistakes,
          lastPracticedAt: nowIso,
        };
      });

      const updatedProfileRaw = {
        ...currentState.profile,
        hearts: newHearts,
        xp: newXp,
      };

      const updatedProfile = updateProfileActivityAndStats(
        updatedProfileRaw,
        isCorrect,
        calculatedXp,
        gameMode,
        nowIso
      );

      const event = createOutboxEvent("PRACTICE_RECORDED", {
        verseId,
        isCorrect,
        xpEarned: calculatedXp,
        gameMode: activeGameMode,
        masteryLevel: evaluatedMastery,
      }, nowIso);

      const nextState: VersikState = {
        ...currentState,
        profile: updatedProfile,
        verses: updatedVerses,
        outbox: [...currentState.outbox, event],
      };

      updateState(() => nextState);

      return {
        heartsDecreased: evaluatedHeartsDecreased,
        xpEarned: calculatedXp,
        newMasteryLevel: evaluatedMastery,
      };
    },
    [updateState]
  );

  const recordVanishingAssessment = useCallback(
    (verseId: string, score: number, xpEarned: number) => {
      if (isHydratingRef.current) {
        return { xpEarned: 0, newMasteryLevel: 1 };
      }
      if (saveDisabledRef.current || !stateRef.current) {
        return { xpEarned: 0, newMasteryLevel: 1 };
      }

      const currentState = stateRef.current;
      const verseExists = currentState.verses.some((v) => v.id === verseId);
      if (!verseExists) {
        return { xpEarned: 0, newMasteryLevel: 1 };
      }

      const nowIso = new Date().toISOString();
      const isCorrect = score > 1;

      let evaluatedMastery = 1;

      const newXp = currentState.profile.xp + xpEarned;

      const updatedVerses = currentState.verses.map((verse) => {
        if (verse.id !== verseId) return verse;

        const newCorrect = verse.correctCount + (isCorrect ? 1 : 0);
        const newMistakes = verse.mistakesCount + (isCorrect ? 0 : 1);

        let mastery = verse.masteryLevel;
        if (isCorrect) {
          if (newCorrect >= 10) mastery = 5;
          else if (newCorrect >= 7) mastery = Math.max(mastery, 4);
          else if (newCorrect >= 4) mastery = Math.max(mastery, 3);
          else if (newCorrect >= 2) mastery = Math.max(mastery, 2);
          else mastery = Math.max(mastery, 1);
        } else {
          if (newMistakes > newCorrect * 2 && mastery > 1) {
            mastery = Math.max(1, mastery - 1);
          }
        }
        evaluatedMastery = mastery;

        return {
          ...verse,
          masteryLevel: mastery,
          correctCount: newCorrect,
          mistakesCount: newMistakes,
          lastPracticedAt: nowIso,
        };
      });

      const updatedProfileRaw = {
        ...currentState.profile,
        xp: newXp,
      };

      const updatedProfile = updateProfileActivityAndStats(
        updatedProfileRaw,
        isCorrect,
        xpEarned,
        "vanishing",
        nowIso
      );

      const event = createOutboxEvent("VANISHING_RECORDED", {
        verseId,
        score,
        xpEarned,
        masteryLevel: evaluatedMastery,
      }, nowIso);

      const nextState: VersikState = {
        ...currentState,
        profile: updatedProfile,
        verses: updatedVerses,
        outbox: [...currentState.outbox, event],
      };

      updateState(() => nextState);

      return {
        xpEarned,
        newMasteryLevel: evaluatedMastery,
      };
    },
    [updateState]
  );

  const resetToDefaults = useCallback(() => {
    if (isHydratingRef.current) return;
    if (saveDisabledRef.current) return;
    const fresh: VersikState = {
      profile: { ...DEFAULT_PROFILE, updatedAt: new Date().toISOString() },
      verses: [...DEFAULT_VERSES],
      outbox: [
        ...stateRef.current.outbox,
        createOutboxEvent("STATE_RESET", {}),
      ],
      version: 3,
    };
    updateState(() => fresh);
  }, [updateState]);

  const exportToCsv = useCallback((): string => {
    const BOM = "\uFEFF";
    const header = "Reference;Text;Překlad;Kategorie;Úroveň;Správně;Chybně\n";
    const rows = state.verses
      .map((v) => {
        const safeRef = `"${v.reference.replace(/"/g, '""')}"`;
        const safeText = `"${v.text.replace(/"/g, '""')}"`;
        const safeTrans = `"${v.translation.replace(/"/g, '""')}"`;
        const safeCat = `"${v.category.replace(/"/g, '""')}"`;
        return `${safeRef};${safeText};${safeTrans};${safeCat};${v.masteryLevel};${v.correctCount};${v.mistakesCount}`;
      })
      .join("\n");

    return BOM + header + rows;
  }, [state.verses]);

  const importFromCsv = useCallback((csvText: string): { added: number; errors: string[] } => {
    if (isHydratingRef.current) {
      return { added: 0, errors: ["Synchronizace probíhá. Import je dočasně zablokován."] };
    }
    if (saveDisabledRef.current) {
      return { added: 0, errors: ["Ukládání dat selhalo. Import je zablokován."] };
    }
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      return { added: 0, errors: ["Soubor je prázdný."] };
    }

    const errors: string[] = [];
    const newVerses: Verse[] = [];
    const newOutboxEvents: OutboxEvent[] = [];

    const startIndex = lines[0].toLowerCase().includes("reference") || lines[0].toLowerCase().includes("text") ? 1 : 0;

    for (let i = startIndex; i < lines.length; i++) {
      const line = lines[i];
      const parts: string[] = [];
      let current = "";
      let inQuotes = false;

      for (let c = 0; c < line.length; c++) {
        const char = line[c];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ";" && !inQuotes) {
          parts.push(current.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));
          current = "";
        } else {
          current += char;
        }
      }
      parts.push(current.trim().replace(/^"|"$/g, "").replace(/""/g, '"'));

      if (parts.length < 2) {
        errors.push(`Řádek ${i + 1}: Chybí povinná pole (odkaz a text).`);
        continue;
      }

      const reference = parts[0]?.trim();
      const text = parts[1]?.trim();
      const translation = parts[2]?.trim() || "ČEP";
      const category = parts[3]?.trim() || "Obecné";

      if (!reference || !text) {
        errors.push(`Řádek ${i + 1}: Prázdný odkaz nebo text verše.`);
        continue;
      }

      const verseItem: Verse = {
        id: `verse-csv-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 6)}`,
        reference,
        text,
        translation,
        category,
        masteryLevel: 1,
        correctCount: 0,
        mistakesCount: 0,
        lastPracticedAt: null,
        createdAt: new Date().toISOString(),
      };

      newVerses.push(verseItem);
      newOutboxEvents.push(createOutboxEvent("VERSE_CREATED", { verse: verseItem }));
    }

    if (newVerses.length > 0) {
      updateState((prev) => ({
        ...prev,
        verses: [...newVerses, ...prev.verses],
        outbox: [...prev.outbox, ...newOutboxEvents],
      }));
    }

    return { added: newVerses.length, errors };
  }, [updateState]);

  const restoreFromJson = useCallback(async (jsonText: string): Promise<
    | { status: "success" }
    | { status: "invalid" }
    | { status: "conflict" }
    | { status: "error" | "no_web_locks" | "stale" | "blocked" }
  > => {
    let importedState: VersikState;
    try {
      importedState = validateImportedJsonState(jsonText);
    } catch {
      return { status: "invalid" };
    }

    if (isHydratingRef.current) {
      return { status: "blocked" };
    }

    isHydratingRef.current = true;
    saveSequenceRef.current += 1;

    const initialContext = captureOperationContext();
    if (initialContext === null) {
      isHydratingRef.current = false;
      return { status: "blocked" };
    }
    initialContext.persistenceSession.invalidatePendingWrites();
    const context = captureOperationContext();
    if (context === null) {
      isHydratingRef.current = false;
      return { status: "blocked" };
    }

    try {
      const lockResult = await runWithInitialSyncRestoreLock(context.namespace.initialSyncKey, async () => {
        if (!isOperationContextActive(context)) {
          return { status: "blocked" as const };
        }

        await flushPersistenceQueue(context.persistenceSession.getStorageKey());

        if (
          !isOperationContextActive(context) ||
          !isHydratingRef.current
        ) {
          return { status: "blocked" as const };
        }

        const expectedBaseline = context.persistenceSession.getLastConfirmedJson();

        const result = await replaceLocalStateSafe(
          importedState,
          context.persistenceSession,
          expectedBaseline
        );

        if (!isOperationContextActive(context)) {
          return { status: "blocked" as const };
        }

        if (result.status === "success") {
          updateState(() => importedState);
          setSyncStatus("local");
          return { status: "success" as const };
        }

        if (result.status === "conflict") {
          return { status: "conflict" as const };
        }

        if (result.status === "stale") {
          return { status: "stale" as const };
        }

        if (result.status === "no_web_locks") {
          return { status: "no_web_locks" as const };
        }

        return { status: "error" as const };
      });

      if (!isOperationContextActive(context)) {
        return { status: "blocked" };
      }

      if (lockResult.status === "blocked") {
        return { status: "blocked" };
      }

      if (lockResult.status === "error") {
        return { status: "error" };
      }

      return lockResult.result;
    } catch {
      return { status: "error" };
    } finally {
      isHydratingRef.current = false;
    }
  }, [captureOperationContext, isOperationContextActive, updateState]);

  const exportJsonBackup = useCallback((): string => {
    return exportVersikStateJson(stateRef.current);
  }, []);

  const isPersistenceBlocked = syncStatus === "error" || saveDisabledRef.current;

  const value = useMemo<VersikContextValue>(
    () => ({
      verses: state.verses,
      profile: state.profile,
      isInitialized,
      syncStatus,
      isPersistenceBlocked,
      user,
      accountNamespace: namespaceRef.current,
      authLoading,
      isSupabaseConfigured,
      signOut,
      refreshCloudData: refreshProfile,
      addVerse,
      updateVerse,
      deleteVerse,
      getVerseById,
      recordPracticeResult,
      recordVanishingAssessment,
      useHeart,
      refillHearts,
      addXp,
      touchStreak,
      resetToDefaults,
      exportToCsv,
      importFromCsv,
      prepareLocalStateSnapshot,
      prepareInitialSyncSnapshot,
      restoreFromJson,
      exportJsonBackup,
    }),
    [
      state.verses,
      state.profile,
      isInitialized,
      syncStatus,
      isPersistenceBlocked,
      user,
      authLoading,
      signOut,
      refreshProfile,
      addVerse,
      updateVerse,
      deleteVerse,
      getVerseById,
      recordPracticeResult,
      recordVanishingAssessment,
      useHeart,
      refillHearts,
      addXp,
      touchStreak,
      resetToDefaults,
      exportToCsv,
      importFromCsv,
      prepareLocalStateSnapshot,
      prepareInitialSyncSnapshot,
      restoreFromJson,
      exportJsonBackup,
    ]
  );

  return <VersikContext.Provider value={value}>{children}</VersikContext.Provider>;
};

export function useVersik(): VersikContextValue {
  const context = useContext(VersikContext);
  if (!context) {
    throw new Error("useVersik musí být použit uvnitř <VersikProvider>");
  }
  return context;
}
