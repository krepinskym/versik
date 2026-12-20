import React from "react";
import { useVersik } from "@/context/VersikContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { 
  Heart, 
  Zap, 
  Flame, 
  Play, 
  BookOpen, 
  Award, 
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Bookmark
} from "lucide-react";

export function HomeScreen({ setActiveTab }: { setActiveTab: (tab: string) => void }) {
  const { profile, verses, refillHearts } = useVersik();

  // Pick a recommended verse (e.g. first verse or one with lowest mastery)
  const recommendedVerse = verses.length > 0 ? verses[0] : null;

  // Calculate overall stats
  const totalVerses = verses.length;
  const masteredVerses = verses.filter(v => v.masteryLevel >= 5).length;
  const progressPercent = totalVerses > 0 ? Math.round((masteredVerses / totalVerses) * 100) : 0;

  return (
    <div className="space-y-8 pb-16 md:pb-8">
      {/* Top Header Stats Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-3xl border border-slate-100 shadow-sm">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight flex items-center gap-2">
            Veršík <Sparkles className="w-6 h-6 text-yellow-500 fill-yellow-400" />
          </h1>
          <p className="text-sm text-slate-500">Procvičuj biblické verše každý den</p>
        </div>

        <div className="flex items-center gap-4 sm:gap-6">
          {/* Streak */}
          <div className="flex items-center gap-1.5 font-black text-orange-500 bg-orange-50 px-3 py-1.5 rounded-2xl border border-orange-200">
            <Flame className="w-5 h-5 fill-orange-500 animate-pulse" />
            <span>{profile.streak}</span>
          </div>

          {/* XP */}
          <div className="flex items-center gap-1.5 font-black text-yellow-600 bg-yellow-50 px-3 py-1.5 rounded-2xl border border-yellow-200">
            <Zap className="w-5 h-5 fill-yellow-500" />
            <span>{profile.xp} XP</span>
          </div>

          {/* Hearts */}
          <div className="flex items-center gap-1.5 font-black text-rose-500 bg-rose-50 px-3 py-1.5 rounded-2xl border border-rose-200">
            <Heart className="w-5 h-5 fill-rose-500" />
            <span>{profile.hearts}/{profile.maxHearts}</span>
            {profile.hearts < profile.maxHearts && (
              <button 
                onClick={() => refillHearts()} 
                title="Doplnit srdíčka"
                className="ml-1 text-xs text-rose-600 hover:underline font-bold"
              >
                +
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Hero Banner / Action */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-gradient-to-br from-emerald-500 to-teal-600 text-white p-6 sm:p-8 rounded-3xl shadow-[0_8px_0_0_#047857] flex flex-col justify-between relative overflow-hidden">
          <div className="absolute right-[-20px] bottom-[-20px] opacity-10 pointer-events-none">
            <BookOpen className="w-64 h-64" />
          </div>

          <div className="relative z-10 space-y-3">
            <span className="bg-emerald-400/40 text-emerald-100 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Denní výzva
            </span>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight">Připraven na procvičování?</h2>
            <p className="text-emerald-100 text-sm sm:text-base max-w-md">
              Zopakuj si své verše, upevni si je v paměti a získej další XP do denní série!
            </p>
          </div>

          <div className="relative z-10 pt-6">
            <button
              onClick={() => setActiveTab("uceni")}
              className="bg-[#FFC800] hover:bg-[#ffb700] text-slate-900 font-black px-8 py-4 rounded-2xl shadow-[0_4px_0_0_#d99b00] transform active:translate-y-1 transition flex items-center justify-center gap-3 text-lg w-full sm:w-auto"
            >
              <Play className="w-6 h-6 fill-slate-900" />
              Začít učení
            </button>
          </div>
        </div>

        {/* Quick Progress Card */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div>
            <h3 className="text-lg font-black text-slate-800 mb-1 flex items-center gap-2">
              <Award className="w-5 h-5 text-purple-500" /> Můj pokrok
            </h3>
            <p className="text-xs text-slate-500 mb-6">Celková úroveň zvládnutí veršů</p>

            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-sm font-bold text-slate-700 mb-1">
                  <span>Zvládnuté verše</span>
                  <span>{masteredVerses} / {totalVerses}</span>
                </div>
                <Progress value={progressPercent} className="h-3 bg-slate-100" />
              </div>

              <div className="bg-slate-50 p-4 rounded-2xl space-y-2">
                <div className="flex justify-between text-xs text-slate-600 font-medium">
                  <span>Celkem veršů v databázi:</span>
                  <span className="font-bold text-slate-800">{totalVerses}</span>
                </div>
                <div className="flex justify-between text-xs text-slate-600 font-medium">
                  <span>Aktivní série:</span>
                  <span className="font-bold text-orange-500">{profile.streak} dní</span>
                </div>
              </div>
            </div>
          </div>

          <button
            onClick={() => setActiveTab("statistiky")}
            className="mt-6 w-full py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-sm transition flex items-center justify-center gap-2"
          >
            Zobrazit statistiky <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Recommended Verse Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-emerald-500" /> Doporučený verš k procvičení
          </h3>
          <button 
            onClick={() => setActiveTab("verze")}
            className="text-sm font-bold text-emerald-600 hover:underline"
          >
            Všechny verše ({totalVerses})
          </button>
        </div>

        {recommendedVerse ? (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border-2 border-emerald-100 shadow-sm relative overflow-hidden group hover:border-emerald-300 transition">
            <div className="absolute top-4 right-4 bg-emerald-50 text-emerald-700 text-xs font-black px-3 py-1 rounded-full border border-emerald-200">
              {recommendedVerse.category}
            </div>

            <div className="space-y-3 max-w-2xl">
              <span className="text-lg font-black text-emerald-600">{recommendedVerse.reference}</span>
              <p className="text-lg sm:text-xl font-medium text-slate-800 leading-relaxed">
                „{recommendedVerse.text}“
              </p>
              <div className="flex items-center gap-3 pt-2">
                <span className="text-xs bg-slate-100 text-slate-600 font-bold px-2.5 py-1 rounded-lg">
                  {recommendedVerse.translation}
                </span>
                <span className="text-xs text-slate-400">
                  Úroveň zvládnutí: {recommendedVerse.masteryLevel}/5
                </span>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>Správně zodpovězeno: {recommendedVerse.correctCount}x</span>
              </div>
              <button
                onClick={() => setActiveTab("uceni")}
                className="bg-emerald-500 hover:bg-emerald-600 text-white font-bold px-5 py-2.5 rounded-xl shadow-[0_3px_0_0_#047857] transform active:translate-y-0.5 transition text-sm flex items-center gap-2"
              >
                Procvičit tento verš <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white p-8 rounded-3xl text-center border border-slate-100 shadow-sm">
            <p className="text-slate-500 mb-4">Zatím nemáš žádné verše v aplikaci.</p>
            <button
              onClick={() => setActiveTab("verze")}
              className="bg-emerald-500 text-white font-bold px-6 py-3 rounded-xl shadow"
            >
              Přidat první verš
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
