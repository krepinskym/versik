import React, { useState, useRef } from "react";
import { useVersik } from "@/context/VersikContext";
import { supabase } from "@/integrations/supabase/client";
import { loadInitialSyncIntent, validateImportedJsonState } from "@/services/storage";
import { clearPendingRegistration, hashInitialSyncSecret, RegistrationAttemptGate, savePendingRegistrationWithHash } from "@/services/registration";
import { VersikState } from "@/types/versik";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { User, LogOut, Mail, Lock, Eye, EyeOff, Sparkles, Heart, Zap, Flame, ShieldAlert, CheckCircle2, Download, Upload, FileText, X, AlertCircle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type CloudDiagnosticStep = "idle" | "preparing" | "profile" | "verses" | "evaluating" | "done" | "error";

type CloudProfileDiagnostic = {
  exists: boolean;
  hearts: number | null;
  maxHearts: number | null;
  xp: number | null;
  streak: number | null;
  maxStreak: number | null;
  lastActiveDate: string | null;
  lastHeartRefillAt: string | null;
  dailyActivity: unknown;
  gameModeStats: unknown;
  updatedAt: string | null;
  initialSyncCompletedAt: string | null;
  hasFencingToken: boolean;
  lockTimestamp: string | null;
  lockCurrentlyValid: boolean;
};

type CloudVerseDiagnostic = {
  id: string;
  localId: string | null;
  reference: string | null;
  text: string | null;
  translation: string | null;
  category: string | null;
  masteryLevel: number | null;
  correctCount: number | null;
  mistakesCount: number | null;
  reviewCount: number | null;
  lastPracticedAt: string | null;
  createdAt: string | null;
};

type CloudComparison = {
  same: Array<{ localId: string; reference: string }>;
  conflicts: Array<{ localId: string; reference: string; differences: string[] }>;
  localOnly: Array<{ localId: string; reference: string }>;
  cloudOnly: Array<{ localId: string; reference: string }>;
};

const cloudProfileSelect = "hearts,max_hearts,xp,streak,max_streak,last_active_date,last_heart_refill_at,daily_activity,game_mode_stats,updated_at,initial_sync_completed_at,initial_sync_fencing_token,initial_sync_lock_started_at";
const cloudVersesSelect = "id,local_id,reference,text,translation,category,mastery_level,correct_count,mistakes_count,last_practiced_at,created_at,review_count";

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return fallback;
}

export function ProfileScreen() {
  const { user, accountNamespace, authLoading, signOut, profile, verses, exportJsonBackup, restoreFromJson, syncStatus, prepareInitialSyncSnapshot, refreshCloudData } = useVersik();

  const localVersesDiagnostic = (() => {
    const seenIds = new Set<string>();
    let invalidIdCount = 0;
    let duplicateIdCount = 0;

    for (const verse of verses) {
      if (typeof verse.id !== "string" || verse.id.trim() === "") {
        invalidIdCount += 1;
      } else if (seenIds.has(verse.id)) {
        duplicateIdCount += 1;
      } else {
        seenIds.add(verse.id);
      }
    }

    return {
      invalidIdCount,
      duplicateIdCount,
      problematicIdCount: invalidIdCount + duplicateIdCount,
    };
  })();

  const initialSyncDiagnostic = (() => {
    try {
      if (!accountNamespace) {
        return {
          exists: false,
          status: "blocked",
          hasSnapshot: false,
          batchCount: null,
          expectedBatchCount: null,
          batchesMatchExpected: false,
        };
      }
      const intent = loadInitialSyncIntent(accountNamespace.initialSyncKey);
      const batchCount = intent?.batches.length ?? null;
      const expectedBatchCount = intent?.expectedBatchCount ?? null;

      return {
        exists: intent !== null,
        status: intent?.status ?? "none",
        hasSnapshot: intent?.snapshot !== null && intent?.snapshot !== undefined,
        batchCount,
        expectedBatchCount,
        batchesMatchExpected: intent !== null && (expectedBatchCount === null || batchCount === expectedBatchCount),
      };
    } catch {
      return {
        exists: false,
        status: "unavailable",
        hasSnapshot: false,
        batchCount: null,
        expectedBatchCount: null,
        batchesMatchExpected: false,
      };
    }
  })();

  const [cloudDiagnosticStep, setCloudDiagnosticStep] = useState<CloudDiagnosticStep>("idle");
  const [cloudDiagnosticError, setCloudDiagnosticError] = useState<string | null>(null);
  const [cloudProfileDiagnostic, setCloudProfileDiagnostic] = useState<CloudProfileDiagnostic | null>(null);
  const [cloudVersesDiagnostic, setCloudVersesDiagnostic] = useState<CloudVerseDiagnostic[] | null>(null);
  const [cloudComparison, setCloudComparison] = useState<CloudComparison | null>(null);
  const cloudLoadInProgressRef = useRef(false);

  const compareCloudVerses = (cloudRows: CloudVerseDiagnostic[]): CloudComparison => {
    const localById = new Map(verses.map((verse) => [verse.id, verse]));
    const cloudByLocalId = new Map<string, CloudVerseDiagnostic>();
    const same: CloudComparison["same"] = [];
    const conflicts: CloudComparison["conflicts"] = [];
    const localOnly: CloudComparison["localOnly"] = [];
    const cloudOnly: CloudComparison["cloudOnly"] = [];

    for (const cloudVerse of cloudRows) {
      if (cloudVerse.localId && !cloudByLocalId.has(cloudVerse.localId)) {
        cloudByLocalId.set(cloudVerse.localId, cloudVerse);
      }
    }

    for (const localVerse of verses) {
      const cloudVerse = cloudByLocalId.get(localVerse.id);
      if (!cloudVerse) {
        localOnly.push({ localId: localVerse.id, reference: localVerse.reference });
        continue;
      }

      const differences: string[] = [];
      const addDifference = (field: string, localValue: unknown, cloudValue: unknown) => {
        differences.push(`${field}: lokálně ${String(localValue)} / cloud ${String(cloudValue)}`);
      };
      if (localVerse.reference !== cloudVerse.reference) addDifference("reference", localVerse.reference, cloudVerse.reference);
      if (localVerse.text !== cloudVerse.text) addDifference("text", localVerse.text, cloudVerse.text);
      if (localVerse.translation !== cloudVerse.translation) addDifference("translation", localVerse.translation, cloudVerse.translation);
      if (localVerse.category !== cloudVerse.category) addDifference("category", localVerse.category, cloudVerse.category);
      if (localVerse.masteryLevel !== cloudVerse.masteryLevel) addDifference("masteryLevel", localVerse.masteryLevel, cloudVerse.masteryLevel);
      if (localVerse.correctCount !== cloudVerse.correctCount) addDifference("correctCount", localVerse.correctCount, cloudVerse.correctCount);
      if (localVerse.mistakesCount !== cloudVerse.mistakesCount) addDifference("mistakesCount", localVerse.mistakesCount, cloudVerse.mistakesCount);
      if (localVerse.lastPracticedAt !== cloudVerse.lastPracticedAt) addDifference("lastPracticedAt", localVerse.lastPracticedAt, cloudVerse.lastPracticedAt);
      if (localVerse.createdAt !== undefined && cloudVerse.createdAt !== null && localVerse.createdAt !== cloudVerse.createdAt) addDifference("createdAt", localVerse.createdAt, cloudVerse.createdAt);

      if (differences.length === 0) {
        same.push({ localId: localVerse.id, reference: localVerse.reference });
      } else {
        conflicts.push({ localId: localVerse.id, reference: localVerse.reference, differences });
      }
    }

    for (const cloudVerse of cloudRows) {
      if (!cloudVerse.localId || !localById.has(cloudVerse.localId)) {
        cloudOnly.push({ localId: cloudVerse.localId || "(prázdné local_id)", reference: cloudVerse.reference || "(chybí reference)" });
      }
    }

    return { same, conflicts, localOnly, cloudOnly };
  };

  const handleLoadCloudData = async () => {
    if (cloudLoadInProgressRef.current) return;

    cloudLoadInProgressRef.current = true;
    setCloudDiagnosticStep("preparing");
    setCloudDiagnosticError(null);
    setCloudProfileDiagnostic(null);
    setCloudVersesDiagnostic(null);
    setCloudComparison(null);

    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !session?.user?.id) {
        throw new Error("Aktivní přihlášená session není dostupná.");
      }

      setCloudDiagnosticStep("profile");
      const { data: profileRow, error: profileError } = await supabase
        .from("profiles")
        .select(cloudProfileSelect)
        .eq("id", session.user.id)
        .maybeSingle();

      if (profileError) {
        throw new Error("Cloudový profil se nepodařilo načíst.");
      }

      const lockTimestamp = profileRow?.initial_sync_lock_started_at ?? null;
      const lockCurrentlyValid = typeof lockTimestamp === "string" &&
        !Number.isNaN(Date.parse(lockTimestamp)) &&
        Date.parse(lockTimestamp) > Date.now() - 60_000 &&
        profileRow?.initial_sync_completed_at == null;

      setCloudProfileDiagnostic({
        exists: profileRow != null,
        hearts: profileRow?.hearts ?? null,
        maxHearts: profileRow?.max_hearts ?? null,
        xp: profileRow?.xp ?? null,
        streak: profileRow?.streak ?? null,
        maxStreak: profileRow?.max_streak ?? null,
        lastActiveDate: profileRow?.last_active_date ?? null,
        lastHeartRefillAt: profileRow?.last_heart_refill_at ?? null,
        dailyActivity: profileRow?.daily_activity ?? null,
        gameModeStats: profileRow?.game_mode_stats ?? null,
        updatedAt: profileRow?.updated_at ?? null,
        initialSyncCompletedAt: profileRow?.initial_sync_completed_at ?? null,
        hasFencingToken: profileRow?.initial_sync_fencing_token != null,
        lockTimestamp,
        lockCurrentlyValid,
      });

      setCloudDiagnosticStep("verses");
      const { data: cloudRows, error: versesError } = await supabase
        .from("user_verses")
        .select(cloudVersesSelect)
        .eq("user_id", session.user.id);

      if (versesError) {
        throw new Error("Cloudové verše se nepodařilo načíst.");
      }

      const normalizedCloudVerses: CloudVerseDiagnostic[] = (cloudRows ?? []).map((row) => ({
        id: typeof row.id === "string" ? row.id : "(chybí id)",
        localId: typeof row.local_id === "string" ? row.local_id : null,
        reference: typeof row.reference === "string" ? row.reference : null,
        text: typeof row.text === "string" ? row.text : null,
        translation: typeof row.translation === "string" ? row.translation : null,
        category: typeof row.category === "string" ? row.category : null,
        masteryLevel: typeof row.mastery_level === "number" ? row.mastery_level : null,
        correctCount: typeof row.correct_count === "number" ? row.correct_count : null,
        mistakesCount: typeof row.mistakes_count === "number" ? row.mistakes_count : null,
        reviewCount: typeof row.review_count === "number" ? row.review_count : null,
        lastPracticedAt: typeof row.last_practiced_at === "string" ? row.last_practiced_at : null,
        createdAt: typeof row.created_at === "string" ? row.created_at : null,
      }));

      setCloudDiagnosticStep("evaluating");
      setCloudVersesDiagnostic(normalizedCloudVerses);
      setCloudComparison(compareCloudVerses(normalizedCloudVerses));
      setCloudDiagnosticStep("done");
    } catch (error) {
      setCloudDiagnosticError(error instanceof Error ? error.message : "Diagnostická data se nepodařilo načíst.");
      setCloudDiagnosticStep("error");
    } finally {
      cloudLoadInProgressRef.current = false;
    }
  };

  // Auth form state
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const registrationAttemptGateRef = useRef(new RegistrationAttemptGate());

  // JSON Restore Preview state
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [importValidationError, setImportValidationError] = useState<string | null>(null);
  const [validatedRestoreState, setValidatedRestoreState] = useState<VersikState | null>(null);
  const [isConfirmDialogOpen, setIsConfirmDialogOpen] = useState(false);
  const [restoreLoading, setRestoreLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileReadGenerationRef = useRef(0);
  const restoreInProgressRef = useRef(false);

  // Translate Supabase error messages to friendly Czech
  const translateAuthError = (message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes("invalid login credentials")) {
      return "Neplatný e-mail nebo heslo.";
    }
    if (lower.includes("user already registered")) {
      return "Tento e-mail je již registrován. Zkuste se přihlásit.";
    }
    if (lower.includes("password should be at least")) {
      return "Heslo musí mít alespoň 6 znaků.";
    }
    if (lower.includes("email not confirmed")) {
      return "E-mail nebyl dosud potvrzen. Zkontrolujte prosím svou schránku.";
    }
    if (lower.includes("rate limit") || lower.includes("too many requests")) {
      return "Příliš mnoho pokusů. Zkuste to prosím za chvíli.";
    }
    return message;
  };

  const handleDownloadJsonBackup = () => {
    setErrorMessage(null);
    setInfoMessage(null);
    try {
      const jsonString = exportJsonBackup();
      const blob = new Blob([jsonString], { type: "application/json;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");

      const now = new Date();
      const yyyy = now.getFullYear();
      const mm = String(now.getMonth() + 1).padStart(2, "0");
      const dd = String(now.getDate()).padStart(2, "0");
      const hh = String(now.getHours()).padStart(2, "0");
      const min = String(now.getMinutes()).padStart(2, "0");
      const filename = `versik-zaloha-${yyyy}-${mm}-${dd}-${hh}-${min}.json`;

      link.setAttribute("href", url);
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      setInfoMessage("JSON záloha byla úspěšně stažena do zařízení.");
    } catch (err: unknown) {
      setErrorMessage(getErrorMessage(err, "Nepodařilo se vyexportovat JSON zálohu dat."));
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) {
      return;
    }

    const file = files[0];
    const currentGeneration = ++fileReadGenerationRef.current;

    setSelectedFileName(file.name);
    setImportValidationError(null);
    setValidatedRestoreState(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      if (fileReadGenerationRef.current !== currentGeneration) {
        return;
      }
      try {
        const content = event.target?.result as string;
        if (!content) {
          throw new Error("Soubor je prázdný.");
        }
        const validated = validateImportedJsonState(content);
        if (fileReadGenerationRef.current !== currentGeneration) {
          return;
        }
        setValidatedRestoreState(validated);
        setImportValidationError(null);
      } catch (err: unknown) {
        if (fileReadGenerationRef.current !== currentGeneration) {
          return;
        }
        setValidatedRestoreState(null);
        let errorMsg = getErrorMessage(err, "Neplatný formát JSON souboru.");
        if (errorMsg.includes("Unexpected token") || errorMsg.includes("JSON syntax")) {
          errorMsg = "Soubor neobsahuje platný JSON formát.";
        } else if (errorMsg.includes("version")) {
          errorMsg = "Nepodporovaná verze zálohy v souboru.";
        } else if (errorMsg.includes("profile") || errorMsg.includes("verses") || errorMsg.includes("outbox")) {
          errorMsg = "Struktura zálohy neodpovídá požadovanému formátu aplikace Veršík.";
        } else {
          errorMsg = `Chyba validace zálohy: ${errorMsg}`;
        }
        setImportValidationError(errorMsg);
      }
    };
    reader.onerror = () => {
      if (fileReadGenerationRef.current !== currentGeneration) {
        return;
      }
      setValidatedRestoreState(null);
      setImportValidationError("Nepodařilo se přečíst vybraný soubor.");
    };

    try {
      reader.readAsText(file);
    } catch (err: unknown) {
      if (fileReadGenerationRef.current !== currentGeneration) {
        return;
      }
      setValidatedRestoreState(null);
      setImportValidationError("Nepodařilo se spustit čtení vybraného souboru.");
    }
  };

  const clearSelectedFileState = () => {
    fileReadGenerationRef.current++;
    setSelectedFileName(null);
    setImportValidationError(null);
    setValidatedRestoreState(null);
    setIsConfirmDialogOpen(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleClearSelectedFile = () => {
    if (restoreInProgressRef.current) {
      return;
    }
    clearSelectedFileState();
  };

  const handleExecuteRestore = async () => {
    if (restoreInProgressRef.current) {
      return;
    }
    if (!validatedRestoreState) {
      return;
    }

    restoreInProgressRef.current = true;
    setRestoreLoading(true);
    setErrorMessage(null);
    setInfoMessage(null);

    try {
      const jsonText = JSON.stringify(validatedRestoreState);
      const result = await restoreFromJson(jsonText);

      if (result.status === "success") {
        setInfoMessage("Záloha dat byla úspěšně obnovena.");
        setIsConfirmDialogOpen(false);
        clearSelectedFileState();
      } else if (result.status === "invalid") {
        setErrorMessage("Vybraná záloha již není platná.");
        setIsConfirmDialogOpen(false);
      } else if (result.status === "conflict") {
        setErrorMessage("Došlo ke konfliktu s lokálními daty. Data nebyla přepsána.");
        setIsConfirmDialogOpen(false);
      } else if (result.status === "blocked") {
        setErrorMessage("Obnova je dočasně blokována probíhající nebo nedokončenou registrací / počáteční synchronizací.");
        setIsConfirmDialogOpen(false);
      } else if (result.status === "no_web_locks") {
        setErrorMessage("Prohlížeč nepodporuje potřebné bezpečnostní zamykání (Web Locks API).");
        setIsConfirmDialogOpen(false);
      } else if (result.status === "stale") {
        setErrorMessage("Operace zastarala a data nebyla obnovena.");
        setIsConfirmDialogOpen(false);
      } else {
        setErrorMessage("Při obnově dat došlo k neočekávané chybě.");
        setIsConfirmDialogOpen(false);
      }
    } catch (err: unknown) {
      setErrorMessage(getErrorMessage(err, "Při obnově dat došlo k chybě."));
      setIsConfirmDialogOpen(false);
    } finally {
      restoreInProgressRef.current = false;
      setRestoreLoading(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMessage("Vyplňte prosím e-mail a heslo.");
      return;
    }

    if (isSignUp && password !== confirmPassword) {
      setErrorMessage("Hesla se neshodují.");
      return;
    }

    if (!registrationAttemptGateRef.current.tryStart()) return;
    setLoading(true);
    try {
      if (isSignUp) {
        const snapshotResult = await prepareInitialSyncSnapshot();
        if (snapshotResult.status !== "success") {
          const messages: Record<string, string> = {
            blocked: "Registraci nelze bezpečně připravit, protože probíhá změna účtu nebo ukládání dat.",
            conflict: "Lokální data se mezitím změnila. Zkuste registraci znovu.",
            no_web_locks: "Prohlížeč nepodporuje bezpečné zamykání potřebné pro registraci.",
            stale: "Příprava registrace zastarala. Zkuste ji prosím znovu.",
            state_changed: "Data se během přípravy změnila. Zkuste registraci znovu.",
            error: "Lokální data se nepodařilo bezpečně připravit.",
            snapshot_unavailable: "Synchronizační snapshot se nepodařilo připravit.",
          };
          setErrorMessage(messages[snapshotResult.status] ?? "Registraci se nepodařilo připravit.");
          return;
        }

        const intentHash = await hashInitialSyncSecret(snapshotResult.intent.secret);
        if (!intentHash || !(await savePendingRegistrationWithHash(trimmedEmail, snapshotResult.intent))) {
          setErrorMessage("Synchronizační záměr se nepodařilo bezpečně připravit.");
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              initial_sync_intent_hash: intentHash,
            },
          },
        });

        if (error) {
          const lower = error.message.toLowerCase();
          if (lower.includes("already registered") || lower.includes("already exists")) {
            clearPendingRegistration();
          }
          setErrorMessage(translateAuthError(error.message));
        } else if (data.session) {
          setInfoMessage("Účet byl vytvořen a lokální data se synchronizují do cloudu.");
        } else {
          setInfoMessage("Účet byl vytvořen. Potvrďte prosím e-mail; po potvrzení se lokální data bezpečně synchronizují.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });

        if (error) {
          setErrorMessage(translateAuthError(error.message));
        } else {
          setInfoMessage("Přihlášení proběhlo úspěšně!");
        }
      }
    } catch (err: unknown) {
      setErrorMessage(translateAuthError(getErrorMessage(err, "Neočekávaná chyba při autentizaci.")));
    } finally {
      registrationAttemptGateRef.current.finish();
      setLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-slate-500 font-medium">Načítání profilu...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-8 pb-16">
      {/* Header */}
      <div className="text-center space-y-2">
        <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
          <User className="w-8 h-8" />
        </div>
        <h1 className="text-3xl font-black text-slate-800">Uživatelský profil</h1>
        <p className="text-slate-500">
          {user ? "Správa vašeho účtu a synchronizace" : "Přihlaste se nebo si vytvořte účet pro bezpečné zálohování"}
        </p>
      </div>

      {user ? (
        /* Logged In View */
        <div className="space-y-6">
          <Card className="border-slate-200 shadow-sm rounded-3xl overflow-hidden">
            <CardHeader className="bg-gradient-to-r from-emerald-500 to-teal-600 text-white p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-emerald-100 text-sm font-medium">Přihlášený účet</p>
                  <CardTitle className="text-xl font-bold mt-1 text-white">{user.email}</CardTitle>
                </div>
                <div className="w-12 h-12 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center text-white">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6 space-y-6">
              <div className="grid grid-cols-3 gap-4 text-center">
                <div className="bg-rose-50 border border-rose-100 p-4 rounded-2xl">
                  <div className="flex items-center justify-center gap-1 text-rose-600 font-bold mb-1">
                    <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
                    <span>Srdíčka</span>
                  </div>
                  <span className="text-2xl font-black text-slate-800">{profile.hearts} / {profile.maxHearts}</span>
                </div>
                <div className="bg-amber-50 border border-amber-100 p-4 rounded-2xl">
                  <div className="flex items-center justify-center gap-1 text-amber-600 font-bold mb-1">
                    <Zap className="w-4 h-4 fill-amber-500 text-amber-500" />
                    <span>XP Body</span>
                  </div>
                  <span className="text-2xl font-black text-slate-800">{profile.xp}</span>
                </div>
                <div className="bg-orange-50 border border-orange-100 p-4 rounded-2xl">
                  <div className="flex items-center justify-center gap-1 text-orange-600 font-bold mb-1">
                    <Flame className="w-4 h-4 fill-orange-500 text-orange-500" />
                    <span>Série</span>
                  </div>
                  <span className="text-2xl font-black text-slate-800">{profile.streak} dní</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-100 p-4 rounded-2xl flex items-center justify-between text-sm text-slate-600">
                <span>Stav lokálního úložiště:</span>
                <span className="font-semibold text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">Aktivní a plně funkční</span>
              </div>
            </CardContent>
            <CardFooter className="bg-slate-50 p-6 flex flex-col sm:flex-row gap-3 justify-end items-center border-t border-slate-100">
              <Button
                variant="destructive"
                onClick={signOut}
                className="w-full sm:w-auto rounded-xl font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-[0_3px_0_0_#9F1239]"
              >
                <LogOut className="w-4 h-4 mr-2" />
                Odhlásit se
              </Button>
            </CardFooter>
          </Card>

          <Card className="border-amber-200 bg-amber-50/40 shadow-sm rounded-3xl overflow-hidden">
            <CardHeader className="p-6 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-lg font-bold text-slate-800">Diagnostika Initial Sync</CardTitle>
                  <CardDescription>Dočasný anonymizovaný přehled pouze pro diagnostiku.</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6 pt-2">
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Intent existuje</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.exists ? "Ano" : "Ne"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Status intentu</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.status}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Snapshot</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.hasSnapshot ? "Ano" : "Ne"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Počet batchů</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.batchCount ?? "—"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Očekávaný počet batchů</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.expectedBatchCount ?? "—"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2">
                  <dt className="text-slate-600">Počty souhlasí</dt>
                  <dd className="font-bold text-slate-800">{initialSyncDiagnostic.batchesMatchExpected ? "Ano" : "Ne"}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-amber-100 px-3 py-2 sm:col-span-2">
                  <dt className="text-slate-600">Aktuální syncStatus</dt>
                  <dd className="font-bold text-slate-800">{syncStatus}</dd>
                </div>
              </dl>
              {!initialSyncDiagnostic.exists && syncStatus === "local" && (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-100/70 px-4 py-3 text-sm text-amber-900">
                  Lokální data jsou dostupná, ale cloudová synchronizace nebyla dokončena. Data nebyla automaticky přenesena.
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-sky-200 bg-sky-50/40 shadow-sm rounded-3xl overflow-hidden">
            <CardHeader className="p-6 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-lg font-bold text-slate-800">Diagnostika lokálních veršů</CardTitle>
                  <CardDescription>Dočasný read-only přehled aktuální knihovny v aplikaci.</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6 pt-2">
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm mb-5">
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-sky-100 px-3 py-2">
                  <dt className="text-slate-600">Počet lokálních veršů</dt>
                  <dd className="font-bold text-slate-800">{verses.length}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-sky-100 px-3 py-2">
                  <dt className="text-slate-600">Neplatná ID</dt>
                  <dd className="font-bold text-slate-800">{localVersesDiagnostic.invalidIdCount}</dd>
                </div>
                <div className="flex items-center justify-between gap-4 rounded-xl bg-white/80 border border-sky-100 px-3 py-2">
                  <dt className="text-slate-600">Duplicitní ID</dt>
                  <dd className="font-bold text-slate-800">{localVersesDiagnostic.duplicateIdCount}</dd>
                </div>
              </dl>
              <p className="mb-3 text-sm font-semibold text-slate-700">
                Problematická ID celkem: {localVersesDiagnostic.problematicIdCount}
              </p>
              <div className="overflow-x-auto rounded-2xl border border-sky-100 bg-white">
                <table className="min-w-[980px] w-full text-left text-xs">
                  <thead className="bg-sky-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-3 font-bold">ID</th>
                      <th className="px-3 py-3 font-bold">Reference</th>
                      <th className="px-3 py-3 font-bold">Překlad</th>
                      <th className="px-3 py-3 font-bold">Kategorie</th>
                      <th className="px-3 py-3 font-bold">Mastery</th>
                      <th className="px-3 py-3 font-bold">Správně</th>
                      <th className="px-3 py-3 font-bold">Chyby</th>
                      <th className="px-3 py-3 font-bold">ID kontrola</th>
                      <th className="px-3 py-3 font-bold">Text</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sky-50">
                    {verses.map((verse, index) => {
                      const isInvalidId = typeof verse.id !== "string" || verse.id.trim() === "";
                      const isDuplicateId = !isInvalidId && verses.findIndex((item) => item.id === verse.id) !== index;

                      return (
                        <tr key={`${verse.id}-${index}`} className="text-slate-700">
                          <td className="px-3 py-2 font-mono font-semibold text-slate-800">{verse.id || "(neplatné)"}</td>
                          <td className="px-3 py-2">{verse.reference}</td>
                          <td className="px-3 py-2">{verse.translation}</td>
                          <td className="px-3 py-2">{verse.category}</td>
                          <td className="px-3 py-2">{verse.masteryLevel}</td>
                          <td className="px-3 py-2">{verse.correctCount}</td>
                          <td className="px-3 py-2">{verse.mistakesCount}</td>
                          <td className="px-3 py-2">
                            <span className={isInvalidId || isDuplicateId ? "text-rose-700 font-semibold" : "text-emerald-700"}>
                              {isInvalidId ? "Neplatné ID" : isDuplicateId ? "Duplicitní ID" : "Platné"}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <span className={verse.text.trim() ? "text-emerald-700" : "text-rose-700 font-semibold"}>
                              {verse.text.trim() ? "Ano" : "Ne"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <Card className="border-violet-200 bg-violet-50/40 shadow-sm rounded-3xl overflow-hidden">
            <CardHeader className="p-6 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <CardTitle className="text-lg font-bold text-slate-800">Diagnostika cloudových dat – READ ONLY</CardTitle>
                  <CardDescription>Dotazy se spustí pouze po kliknutí a pouze čtou vlastní data.</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-6 pt-2 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Button
                  type="button"
                  onClick={refreshCloudData}
                  disabled={syncStatus === "syncing"}
                  className="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                >
                  {syncStatus === "syncing" ? "Obnovuji stav…" : "Obnovit stav aplikace"}
                </Button>
                <Button
                  type="button"
                  onClick={handleLoadCloudData}
                  disabled={cloudDiagnosticStep !== "idle" && cloudDiagnosticStep !== "done" && cloudDiagnosticStep !== "error"}
                  className="w-full h-11 rounded-2xl bg-violet-600 hover:bg-violet-700 text-white font-bold"
                >
                  {cloudDiagnosticStep !== "idle" && cloudDiagnosticStep !== "done" && cloudDiagnosticStep !== "error"
                    ? "Načítám cloudová data…"
                    : "Načíst diagnostiku"}
                </Button>
              </div>

              {cloudDiagnosticStep !== "idle" && (
                <div className="rounded-2xl border border-violet-100 bg-white/80 px-4 py-3 text-sm text-slate-700">
                  Stav: {
                    cloudDiagnosticStep === "preparing" ? "Připravuji dotazy."
                      : cloudDiagnosticStep === "profile" ? "Načítám profil."
                        : cloudDiagnosticStep === "verses" ? "Načítám cloudové verše."
                          : cloudDiagnosticStep === "evaluating" ? "Vyhodnocuji výsledky."
                            : cloudDiagnosticStep === "done" ? "Hotovo."
                              : "Chyba."
                  }
                </div>
              )}

              {cloudDiagnosticError && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  {cloudDiagnosticError}
                </div>
              )}

              {cloudProfileDiagnostic && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">Cloudový profil</h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Profil existuje</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.exists ? "Ano" : "Ne"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Srdíčka</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.hearts ?? "—"} / {cloudProfileDiagnostic.maxHearts ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">XP</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.xp ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Streak</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.streak ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Max. streak</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.maxStreak ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Poslední aktivita</dt><dd className="font-bold text-slate-800 break-all">{cloudProfileDiagnostic.lastActiveDate ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Obnovení srdíček</dt><dd className="font-bold text-slate-800 break-all">{cloudProfileDiagnostic.lastHeartRefillAt ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Aktualizováno</dt><dd className="font-bold text-slate-800 break-all">{cloudProfileDiagnostic.updatedAt ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Initial Sync dokončen</dt><dd className="font-bold text-slate-800 break-all">{cloudProfileDiagnostic.initialSyncCompletedAt ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Fencing token</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.hasFencingToken ? "Existuje" : "Neexistuje"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Lock timestamp</dt><dd className="font-bold text-slate-800 break-all">{cloudProfileDiagnostic.lockTimestamp ?? "—"}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Lock aktuálně platný</dt><dd className="font-bold text-slate-800">{cloudProfileDiagnostic.lockCurrentlyValid ? "Ano" : "Ne"}</dd></div>
                  </dl>
                  <details className="rounded-xl border border-violet-100 bg-white px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-semibold text-slate-700">Denní aktivita a statistiky režimů</summary>
                    <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs text-slate-600">{JSON.stringify({ daily_activity: cloudProfileDiagnostic.dailyActivity, game_mode_stats: cloudProfileDiagnostic.gameModeStats }, null, 2)}</pre>
                  </details>
                </div>
              )}

              {cloudVersesDiagnostic && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">Cloudové verše ({cloudVersesDiagnostic.length})</h3>
                  <div className="overflow-x-auto rounded-2xl border border-violet-100 bg-white">
                    <table className="min-w-[1200px] w-full text-left text-xs">
                      <thead className="bg-violet-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-3 font-bold">local_id</th>
                          <th className="px-3 py-3 font-bold">Reference</th>
                          <th className="px-3 py-3 font-bold">Překlad</th>
                          <th className="px-3 py-3 font-bold">Kategorie</th>
                          <th className="px-3 py-3 font-bold">Mastery</th>
                          <th className="px-3 py-3 font-bold">Správně</th>
                          <th className="px-3 py-3 font-bold">Chyby</th>
                          <th className="px-3 py-3 font-bold">Review</th>
                          <th className="px-3 py-3 font-bold">Poslední procvičení</th>
                          <th className="px-3 py-3 font-bold">Vytvořeno</th>
                          <th className="px-3 py-3 font-bold">Text</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-violet-50">
                        {cloudVersesDiagnostic.map((verse, index) => {
                          const isLocalIdEmpty = !verse.localId || verse.localId.trim() === "";
                          const isTextEmpty = !verse.text || verse.text.trim() === "";
                          const isReferenceEmpty = !verse.reference || verse.reference.trim() === "";
                          const isTranslationEmpty = !verse.translation || verse.translation.trim() === "";
                          const isMasteryInvalid = verse.masteryLevel === null || verse.masteryLevel < 1 || verse.masteryLevel > 5;
                          return (
                            <tr key={`${verse.id}-${index}`} className="text-slate-700">
                              <td className="px-3 py-2 font-mono font-semibold">{verse.localId || "(prázdné)"}</td>
                              <td className="px-3 py-2">{verse.reference || "(chybí)"}</td>
                              <td className="px-3 py-2">{verse.translation || "(chybí)"}</td>
                              <td className="px-3 py-2">{verse.category || "(chybí)"}</td>
                              <td className={`px-3 py-2 ${isMasteryInvalid ? "text-rose-700 font-bold" : ""}`}>{verse.masteryLevel ?? "(chybí)"}</td>
                              <td className="px-3 py-2">{verse.correctCount ?? "—"}</td>
                              <td className="px-3 py-2">{verse.mistakesCount ?? "—"}</td>
                              <td className="px-3 py-2">{verse.reviewCount ?? "—"}</td>
                              <td className="px-3 py-2">{verse.lastPracticedAt ?? "—"}</td>
                              <td className="px-3 py-2">{verse.createdAt ?? "—"}</td>
                              <td className="px-3 py-2"><details><summary className={isTextEmpty ? "cursor-pointer text-rose-700 font-semibold" : "cursor-pointer text-violet-700"}>{isTextEmpty ? "Prázdný" : "Zobrazit"}</summary><p className="mt-2 max-w-sm whitespace-pre-wrap text-slate-700">{verse.text || "(chybí)"}</p></details></td>
                              {(isLocalIdEmpty || isTextEmpty || isReferenceEmpty || isTranslationEmpty) && null}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-xs text-slate-500">Kontroly integrity: duplicitní local_id a souhrn neplatných polí jsou uvedeny níže.</p>
                </div>
              )}

              {cloudVersesDiagnostic && (() => {
                const seenLocalIds = new Set<string>();
                let duplicateLocalIdCount = 0;
                let emptyLocalIdCount = 0;
                let emptyTextCount = 0;
                let missingReferenceCount = 0;
                let missingTranslationCount = 0;
                let invalidMasteryCount = 0;

                for (const verse of cloudVersesDiagnostic) {
                  if (!verse.localId || verse.localId.trim() === "") emptyLocalIdCount += 1;
                  else if (seenLocalIds.has(verse.localId)) duplicateLocalIdCount += 1;
                  else seenLocalIds.add(verse.localId);
                  if (!verse.text || verse.text.trim() === "") emptyTextCount += 1;
                  if (!verse.reference || verse.reference.trim() === "") missingReferenceCount += 1;
                  if (!verse.translation || verse.translation.trim() === "") missingTranslationCount += 1;
                  if (verse.masteryLevel === null || verse.masteryLevel < 1 || verse.masteryLevel > 5) invalidMasteryCount += 1;
                }

                return (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Neprázdné local_id</dt><dd className="font-bold text-slate-800">{cloudVersesDiagnostic.length - emptyLocalIdCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Duplicitní local_id</dt><dd className="font-bold text-slate-800">{duplicateLocalIdCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Prázdný local_id</dt><dd className="font-bold text-slate-800">{emptyLocalIdCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Prázdný text</dt><dd className="font-bold text-slate-800">{emptyTextCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Chybějící reference</dt><dd className="font-bold text-slate-800">{missingReferenceCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2"><dt className="text-slate-500">Chybějící překlad</dt><dd className="font-bold text-slate-800">{missingTranslationCount}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-white px-3 py-2 sm:col-span-2"><dt className="text-slate-500">Neplatné hodnoty</dt><dd className="font-bold text-slate-800">{invalidMasteryCount + emptyLocalIdCount + emptyTextCount + missingReferenceCount + missingTranslationCount}</dd></div>
                  </dl>
                );
              })()}

              {cloudComparison && (
                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-700">Porovnání s lokální knihovnou</h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2"><dt className="text-slate-600">Stejné ID a obsah</dt><dd className="font-bold text-emerald-800">{cloudComparison.same.length}</dd></div>
                    <div className="rounded-xl border border-amber-100 bg-amber-50 px-3 py-2"><dt className="text-slate-600">Stejné ID, odlišný obsah</dt><dd className="font-bold text-amber-800">{cloudComparison.conflicts.length}</dd></div>
                    <div className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2"><dt className="text-slate-600">Pouze lokální</dt><dd className="font-bold text-sky-800">{cloudComparison.localOnly.length}</dd></div>
                    <div className="rounded-xl border border-violet-100 bg-violet-50 px-3 py-2"><dt className="text-slate-600">Pouze cloudové</dt><dd className="font-bold text-violet-800">{cloudComparison.cloudOnly.length}</dd></div>
                  </dl>
                  {cloudComparison.conflicts.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><strong>Konflikty:</strong> {cloudComparison.conflicts.map((item) => `${item.localId} (${item.differences.join(", ")})`).join("; ")}</div>}
                  {cloudComparison.localOnly.length > 0 && <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"><strong>Pouze lokální:</strong> {cloudComparison.localOnly.map((item) => `${item.localId} (${item.reference})`).join("; ")}</div>}
                  {cloudComparison.cloudOnly.length > 0 && <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900"><strong>Pouze cloudové:</strong> {cloudComparison.cloudOnly.map((item) => `${item.localId} (${item.reference})`).join("; ")}</div>}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Logged Out View (Login / Register Form) */
        <Card className="border-slate-200 shadow-sm rounded-3xl overflow-hidden">
          <div className="flex border-b border-slate-100 bg-slate-50 p-1.5">
            <button
              type="button"
              onClick={() => { setIsSignUp(false); setErrorMessage(null); setInfoMessage(null); }}
              className={`flex-1 py-3 rounded-2xl font-bold text-sm transition ${
                !isSignUp
                  ? "bg-white text-emerald-600 shadow-sm border border-slate-200/60"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Přihlášení
            </button>
            <button
              type="button"
              onClick={() => { setIsSignUp(true); setErrorMessage(null); setInfoMessage(null); }}
              className={`flex-1 py-3 rounded-2xl font-bold text-sm transition ${
                isSignUp
                  ? "bg-white text-emerald-600 shadow-sm border border-slate-200/60"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Registrace
            </button>
          </div>

          <CardHeader className="p-6 pb-2">
            <CardTitle className="text-xl font-bold text-slate-800">
              {isSignUp ? "Vytvořit nový účet" : "Vítejte zpět"}
            </CardTitle>
            <CardDescription>
              {isSignUp
                ? "Zadejte svůj e-mail a zvolte si heslo pro registraci."
                : "Přihlaste se ke svému účtu pro přístup k vašim údajům."}
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6 pt-4">
            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {errorMessage && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm flex items-start gap-3">
                  <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {infoMessage && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-sm flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{infoMessage}</span>
                </div>
              )}

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">E-mailová adresa</label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-400" />
                  <Input
                    type="email"
                    placeholder="vas@email.cz"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    className="pl-11 h-12 rounded-2xl border-slate-200 bg-slate-50/50 focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Heslo</label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-400" />
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="pl-11 pr-11 h-12 rounded-2xl border-slate-200 bg-slate-50/50 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-600 focus:outline-none"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {isSignUp && (
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-wider">Potvrzení hesla</label>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-slate-400" />
                    <Input
                      type={showPassword ? "text" : "password"}
                      placeholder="••••••••"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      className="pl-11 h-12 rounded-2xl border-slate-200 bg-slate-50/50 focus:bg-white"
                    />
                  </div>
                </div>
              )}

              <Button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold shadow-[0_4px_0_0_#047857] transform active:translate-y-1 transition mt-2"
              >
                {loading ? (
                  <div className="flex items-center gap-2">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    <span>Zpracovávám...</span>
                  </div>
                ) : isSignUp ? (
                  "Zaregistrovat se"
                ) : (
                  "Přihlásit se"
                )}
              </Button>
            </form>
          </CardContent>
          <CardFooter className="bg-slate-50 p-6 text-center text-xs text-slate-400 border-t border-slate-100 flex justify-center">
            <span>Aplikace plně funguje i bez registrace s lokálním ukládáním dat.</span>
          </CardFooter>
        </Card>
      )}

      {/* Data Backup Section (Available to both logged in and logged out users) */}
      <Card className="border-slate-200 shadow-sm rounded-3xl overflow-hidden">
        <CardHeader className="p-6 pb-2">
          <CardTitle className="text-xl font-bold text-slate-800 flex items-center gap-2">
            <Download className="w-5 h-5 text-emerald-600" />
            Záloha dat
          </CardTitle>
          <CardDescription>
            Stáhněte si kompletní JSON zálohu vašich veršů, profilu a synchronizační fronty, nebo obnovte data ze zálohy.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-6 pt-4 space-y-6">
          {errorMessage && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm flex items-start gap-3">
              <ShieldAlert className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {infoMessage && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-sm flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Export zálohy</h3>
            <Button
              onClick={handleDownloadJsonBackup}
              className="w-full h-12 rounded-2xl bg-teal-600 hover:bg-teal-700 text-white font-bold shadow-[0_4px_0_0_#0f766e] transform active:translate-y-1 transition flex items-center justify-center gap-2"
            >
              <Download className="w-5 h-5" />
              Stáhnout JSON zálohu
            </Button>
          </div>

          <div className="border-t border-slate-100 pt-6 space-y-4">
            <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider">Obnovení ze zálohy</h3>
            <p className="text-xs text-slate-500">
              Vyberte dříve stažený JSON soubor zálohy pro kontrolu a náhled jeho obsahu před případnou obnovou.
            </p>

            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileSelect}
                  className="hidden"
                  id="json-backup-file-input"
                />
                <label
                  htmlFor="json-backup-file-input"
                  className="flex-1 flex items-center justify-center gap-2 h-12 px-4 rounded-2xl border-2 border-dashed border-slate-300 hover:border-emerald-500 bg-slate-50/50 hover:bg-emerald-50/30 text-slate-700 font-semibold cursor-pointer transition text-sm"
                >
                  <Upload className="w-5 h-5 text-emerald-600" />
                  <span>{selectedFileName ? "Změnit JSON soubor" : "Vybrat JSON soubor zálohy"}</span>
                </label>

                {selectedFileName && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClearSelectedFile}
                    className="h-12 px-4 rounded-2xl border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                    title="Zrušit výběr"
                  >
                    <X className="w-5 h-5" />
                  </Button>
                )}
              </div>

              {selectedFileName && (
                <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200">
                  <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-medium truncate">Vybraný soubor: <strong className="text-slate-800">{selectedFileName}</strong></span>
                </div>
              )}

              {importValidationError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-sm flex items-start gap-3 animate-in fade-in-50">
                  <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Neplatná záloha</p>
                    <p className="text-xs mt-0.5">{importValidationError}</p>
                  </div>
                </div>
              )}

              {validatedRestoreState && (
                <div className="space-y-4">
                  <div className="bg-emerald-50/60 border border-emerald-200 p-4 rounded-2xl space-y-4 animate-in fade-in-50">
                    <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                      <span>Záloha je platná a připravená k náhledu</span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Počet veršů</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{validatedRestoreState.verses.length}</p>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Celkové XP</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{validatedRestoreState.profile.xp}</p>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Srdce</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">
                          {validatedRestoreState.profile.hearts} / {validatedRestoreState.profile.maxHearts}
                        </p>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Aktuální streak</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{validatedRestoreState.profile.streak} dní</p>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Události outboxu</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">{validatedRestoreState.outbox.length}</p>
                      </div>
                      <div className="bg-white p-3 rounded-xl border border-emerald-100 shadow-sm">
                        <p className="text-[11px] font-bold text-slate-400 uppercase">Čekající (pending)</p>
                        <p className="text-lg font-black text-slate-800 mt-0.5">
                          {validatedRestoreState.outbox.filter((e) => e.status === "pending").length}
                        </p>
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() => setIsConfirmDialogOpen(true)}
                    className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-[0_4px_0_0_#047857] transform active:translate-y-1 transition flex items-center justify-center gap-2"
                  >
                    <Upload className="w-5 h-5" />
                    Obnovit data ze zálohy
                  </Button>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Confirmation Dialog for Restore */}
      <AlertDialog
        open={isConfirmDialogOpen}
        onOpenChange={(open) => {
          if (!open && restoreInProgressRef.current) {
            return;
          }
          setIsConfirmDialogOpen(open);
        }}
      >
        <AlertDialogContent className="rounded-3xl border-slate-200 max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-bold text-slate-800">
              Opravdu chcete obnovit data ze zálohy?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 space-y-2 pt-2 text-sm leading-relaxed">
              <span className="block">
                Tato akce <strong>nahradí současná lokální data</strong> obsahem vybraného JSON souboru.
              </span>
              <span className="block">
                Obnoven bude váš profil, verše a synchronizační fronta (outbox).
              </span>
              <span className="block text-amber-700 bg-amber-50 border border-amber-200 p-3 rounded-2xl">
                Upozornění: Tato operace sama o sobě neprovádí synchronizaci ani zápis do Supabase. Pokračujte pouze tehdy, pokud jste si jisti, že chcete přepsat stávající lokální data.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4 gap-2 sm:gap-0">
            <AlertDialogCancel
              disabled={restoreLoading}
              className="rounded-2xl border-slate-200 font-semibold h-11"
            >
              Zrušit
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={restoreLoading}
              onClick={(e) => {
                e.preventDefault();
                handleExecuteRestore();
              }}
              className="rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11 shadow-[0_3px_0_0_#047857]"
            >
              {restoreLoading ? (
                <div className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Obnovuji data...</span>
                </div>
              ) : (
                "Obnovit data"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
