import React, { useState } from "react";
import { useVersik } from "@/context/VersikContext";
import { supabase } from "@/integrations/supabase/client";
import { 
  User, 
  Mail, 
  Lock, 
  Eye, 
  EyeOff, 
  LogOut, 
  CheckCircle2, 
  AlertCircle, 
  Sparkles, 
  ShieldCheck,
  Flame,
  Heart,
  Award,
  Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";

export function ProfileScreen() {
  const { user, authLoading, profile, signOut, refreshProfile } = useVersik();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Translate Supabase error messages to friendly Czech
  const translateAuthError = (message: string): string => {
    const lower = message.toLowerCase();
    if (lower.includes("invalid login credentials")) {
      return "Neplatný e-mail nebo heslo. Zkontrolujte prosím své údaje.";
    }
    if (lower.includes("user already registered")) {
      return "Tento e-mail je již registrován. Zkuste se přihlásit.";
    }
    if (lower.includes("password should be at least")) {
      return "Heslo musí mít alespoň 6 znaků.";
    }
    if (lower.includes("email rate limit")) {
      return "Příliš mnoho požadavků. Zkuste to prosím za chvíli.";
    }
    if (lower.includes("invalid email")) {
      return "Zadejte platnou e-mailovou adresu.";
    }
    return `Chyba ověření: ${message}`;
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!email.trim() || !password.trim()) {
      setErrorMsg("Vyplňte prosím e-mail i heslo.");
      return;
    }

    if (mode === "register") {
      if (password !== confirmPassword) {
        setErrorMsg("Zadaná hesla se neshodují.");
        return;
      }
      if (password.length < 6) {
        setErrorMsg("Heslo musí mít alespoň 6 znaků.");
        return;
      }
    }

    setLoading(true);

    try {
      const callbackUrl = new URL("/", window.location.origin).href;

      if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: callbackUrl,
            data: {
              first_name: email.split("@")[0],
            }
          }
        });

        if (error) throw error;

        // Check if session was immediately established or email confirmation is required
        if (data.session) {
          setSuccessMsg("Registrace proběhla úspěšně a jste přihlášeni!");
        } else {
          setSuccessMsg("Registrace byla úspěšná! Zkontrolujte svůj e-mail pro potvrzení účtu, poté se můžete přihlásit.");
        }
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) throw error;
        setSuccessMsg("Úspěšně přihlášeni!");
      }
    } catch (err: any) {
      setErrorMsg(translateAuthError(err.message || String(err)));
    } finally {
      setLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-500" />
      </div>
    );
  }

  // --- LOGGED IN VIEW ---
  if (user) {
    return (
      <div className="max-w-2xl mx-auto space-y-6 pb-12">
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500 text-white flex items-center justify-center font-black text-2xl shadow-[0_4px_0_0_#047857]">
              {user.email ? user.email.substring(0, 2).toUpperCase() : "V"}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs uppercase tracking-wider font-extrabold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                  Přihlášený účet
                </span>
                <ShieldCheck className="w-5 h-5 text-emerald-500" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-800 mt-1">{user.email}</h2>
              <p className="text-xs text-slate-400">ID: {user.id}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-100">
            <div className="bg-slate-50 p-4 rounded-2xl text-center border border-slate-100">
              <div className="flex items-center justify-center gap-1 text-rose-500 mb-1">
                <Heart className="w-4 h-4 fill-rose-500" />
                <span className="font-black text-lg">{profile.hearts}</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">Srdíčka</span>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl text-center border border-slate-100">
              <div className="flex items-center justify-center gap-1 text-amber-500 mb-1">
                <Zap className="w-4 h-4 fill-amber-500" />
                <span className="font-black text-lg">{profile.xp}</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">XP bodů</span>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl text-center border border-slate-100">
              <div className="flex items-center justify-center gap-1 text-orange-500 mb-1">
                <Flame className="w-4 h-4 fill-orange-500" />
                <span className="font-black text-lg">{profile.streak}</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">Série dnů</span>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl text-center border border-slate-100">
              <div className="flex items-center justify-center gap-1 text-emerald-500 mb-1">
                <Award className="w-4 h-4" />
                <span className="font-black text-lg">{profile.maxStreak}</span>
              </div>
              <span className="text-xs text-slate-500 font-medium">Max. série</span>
            </div>
          </div>

          <div className="pt-4 flex flex-col sm:flex-row gap-3">
            <Button
              variant="outline"
              onClick={refreshProfile}
              className="flex-1 rounded-2xl h-12 font-bold border-slate-200 hover:bg-slate-50"
            >
              Obnovit profil
            </Button>
            <Button
              variant="destructive"
              onClick={signOut}
              className="flex-1 rounded-2xl h-12 font-bold bg-rose-500 hover:bg-rose-600 text-white shadow-[0_3px_0_0_#9F1239]"
            >
              <LogOut className="w-4 h-4 mr-2" />
              Odhlásit se
            </Button>
          </div>
        </div>

        <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-6 text-emerald-900 flex items-start gap-4">
          <Sparkles className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
          <div className="text-sm space-y-1">
            <h4 className="font-bold text-emerald-900">Synchronizace a lokální data</h4>
            <p className="text-emerald-700">
              Váš účet je bezpečně propojen se Supabase. Vaše lokální verše a série zůstávají plně zachovány v zařízení.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // --- LOGGED OUT (LOGIN / REGISTER) VIEW ---
  return (
    <div className="max-w-md mx-auto space-y-6 pb-12">
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
            <User className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-black text-slate-800">
            {mode === "login" ? "Vítejte zpět ve Veršíku" : "Vytvořte si účet"}
          </h2>
          <p className="text-sm text-slate-500">
            {mode === "login" 
              ? "Přihlaste se ke svému účtu a sledujte svůj pokrok" 
              : "Zaregistrujte se a začněte ukládat svůj pokrok"}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="flex bg-slate-100 p-1.5 rounded-2xl">
          <button
            type="button"
            onClick={() => { setMode("login"); setErrorMsg(null); setSuccessMsg(null); }}
            className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition ${
              mode === "login" 
                ? "bg-white text-slate-800 shadow-sm" 
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Přihlášení
          </button>
          <button
            type="button"
            onClick={() => { setMode("register"); setErrorMsg(null); setSuccessMsg(null); }}
            className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition ${
              mode === "register" 
                ? "bg-white text-slate-800 shadow-sm" 
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            Registrace
          </button>
        </div>

        {errorMsg && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 p-4 rounded-2xl text-sm flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-2xl text-sm flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">E-mail</label>
            <div className="relative">
              <Mail className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vas@email.cz"
                className="w-full bg-slate-50 border-2 border-slate-200 focus:border-emerald-500 focus:bg-white rounded-2xl pl-11 pr-4 py-3 text-slate-800 font-medium outline-none transition"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Heslo</label>
            <div className="relative">
              <Lock className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
              <input
                type={showPassword ? "text" : "password"}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-slate-50 border-2 border-slate-200 focus:border-emerald-500 focus:bg-white rounded-2xl pl-11 pr-12 py-3 text-slate-800 font-medium outline-none transition"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-600 transition"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mode === "register" && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">Potvrzení hesla</label>
              <div className="relative">
                <Lock className="w-5 h-5 text-slate-400 absolute left-3.5 top-3.5" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-slate-50 border-2 border-slate-200 focus:border-emerald-500 focus:bg-white rounded-2xl pl-11 pr-4 py-3 text-slate-800 font-medium outline-none transition"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-emerald-500 hover:bg-emerald-600 active:translate-y-1 text-white font-bold py-4 rounded-2xl shadow-[0_4px_0_0_#047857] transition flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading && <Loader2 className="w-5 h-5 animate-spin" />}
            <span>{mode === "login" ? "Přihlásit se" : "Zaregistrovat se"}</span>
          </button>
        </form>

        <div className="text-center pt-2">
          <button
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            className="text-sm font-bold text-emerald-600 hover:text-emerald-700 transition"
          >
            {mode === "login" 
              ? "Nemáte ještě účet? Zaregistrujte se" 
              : "Již máte účet? Přihlaste se"}
          </button>
        </div>
      </div>
    </div>
  );
}
