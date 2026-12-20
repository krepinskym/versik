import React, { useMemo } from "react";
import { useVersik } from "@/context/VersikContext";
import { 
  BarChart2, 
  Award, 
  Zap, 
  Flame, 
  CheckCircle2, 
  BookOpen, 
  Bookmark, 
  TrendingUp, 
  Calendar, 
  Sparkles,
  Layers,
  ListOrdered,
  Eye,
  Check,
  X
} from "lucide-react";

export function StatsScreen() {
  const { profile, verses } = useVersik();

  // --- A. HLAVNÍ STATISTIKY ---
  const totalXp = profile.xp;
  const userLevel = Math.floor(totalXp / 100) + 1;
  const xpInCurrentLevel = totalXp % 100;
  const xpForNextLevel = 100;
  const levelProgressPercent = Math.min(100, Math.round((xpInCurrentLevel / xpForNextLevel) * 100));

  const currentStreak = profile.streak;
  const maxStreak = profile.maxStreak;

  // Celkový počet procvičení ze souhrnných denních záznamů nebo ze součtu veršů
  const totalPracticesFromDaily = useMemo(() => {
    if (!profile.dailyActivity) return 0;
    return Object.values(profile.dailyActivity).reduce((sum, day) => sum + (day.practicesCount || 0), 0);
  }, [profile.dailyActivity]);

  const totalCorrectFromDaily = useMemo(() => {
    if (!profile.dailyActivity) return 0;
    return Object.values(profile.dailyActivity).reduce((sum, day) => sum + (day.correctCount || 0), 0);
  }, [profile.dailyActivity]);

  const totalMistakesFromDaily = useMemo(() => {
    if (!profile.dailyActivity) return 0;
    return Object.values(profile.dailyActivity).reduce((sum, day) => sum + (day.mistakesCount || 0), 0);
  }, [profile.dailyActivity]);

  // Fallback to verse counts if daily activity is empty
  const versesTotalCorrect = useMemo(() => verses.reduce((sum, v) => sum + (v.correctCount || 0), 0), [verses]);
  const versesTotalMistakes = useMemo(() => verses.reduce((sum, v) => sum + (v.mistakesCount || 0), 0), [verses]);

  const totalPractices = totalPracticesFromDaily > 0 ? totalPracticesFromDaily : (versesTotalCorrect + versesTotalMistakes);
  const totalCorrect = totalPracticesFromDaily > 0 ? totalCorrectFromDaily : versesTotalCorrect;
  const totalMistakes = totalPracticesFromDaily > 0 ? totalMistakesFromDaily : versesTotalMistakes;

  const overallAccuracy = totalPractices > 0 
    ? Math.round((totalCorrect / totalPractices) * 100) 
    : 0;

  const masteredVersesCount = verses.filter(v => v.masteryLevel >= 5).length;
  const totalVersesCount = verses.length;

  // --- B. MISTROVSTVÍ VERŠŮ (1-5) ---
  const masteryCounts = useMemo(() => {
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    verses.forEach(v => {
      const lvl = Math.max(1, Math.min(5, v.masteryLevel));
      if (counts[lvl as keyof typeof counts] !== undefined) {
        counts[lvl as keyof typeof counts] += 1;
      }
    });
    return counts;
  }, [verses]);

  // --- C. DENNÍ AKTIVITA (Lokální kalendářní data, posledních 7 a 30 dní) ---
  const last7DaysData = useMemo(() => {
    const days: { dateStr: string; label: string; practices: number; xp: number }[] = [];
    const today = new Date();

    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const dateStr = `${year}-${month}-${day}`;

      // Czech day name abbreviation (např. "Po", "Út", "St"...)
      const dayNames = ["Ne", "Po", "Út", "St", "Čt", "Pá", "So"];
      const label = dayNames[d.getDay()];

      const activity = profile.dailyActivity?.[dateStr];
      days.push({
        dateStr,
        label: i === 0 ? "Dnes" : label,
        practices: activity?.practicesCount || 0,
        xp: activity?.xpEarned || 0
      });
    }
    return days;
  }, [profile.dailyActivity]);

  const last30DaysSummary = useMemo(() => {
    let practices30 = 0;
    let xp30 = 0;
    let activeDaysCount = 0;
    const today = new Date();

    for (let i = 0; i < 30; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const dateStr = `${year}-${month}-${day}`;

      const activity = profile.dailyActivity?.[dateStr];
      if (activity && activity.practicesCount > 0) {
        practices30 += activity.practicesCount;
        xp30 += activity.xpEarned || 0;
        activeDaysCount += 1;
      }
    }
    return { practices30, xp30, activeDaysCount };
  }, [profile.dailyActivity]);

  // Max practices in last 7 days for bar chart scaling
  const maxPracticesIn7Days = useMemo(() => {
    const max = Math.max(...last7DaysData.map(d => d.practices), 1);
    return max;
  }, [last7DaysData]);

  // --- D. HERNÍ REŽIMY ---
  const gameModeStats = profile.gameModeStats || { order: 0, blanks: 0, quiz: 0, vanishing: 0 };
  const totalGameModesCount = gameModeStats.order + gameModeStats.blanks + gameModeStats.quiz + gameModeStats.vanishing;

  // --- E. NEJLEPŠÍ A NEJSILNĚJŠÍ / NEJSLABŠÍ VERŠE ---
  const { topVerses, needsPracticeVerses } = useMemo(() => {
    // Only verses with at least one practice or correct answer
    const practiced = verses.filter(v => (v.correctCount > 0 || v.mistakesCount > 0));

    // If no practiced verses, fallback to all verses or empty
    if (practiced.length === 0) {
      return { topVerses: [], needsPracticeVerses: [] };
    }

    const sortedBySuccess = [...practiced].sort((a, b) => {
      const totalA = a.correctCount + a.mistakesCount;
      const totalB = b.correctCount + b.mistakesCount;
      const ratioA = totalA > 0 ? a.correctCount / totalA : 0;
      const ratioB = totalB > 0 ? b.correctCount / totalB : 0;
      if (ratioB !== ratioA) return ratioB - ratioA; // higher accuracy first
      return b.masteryLevel - a.masteryLevel; // secondary: mastery level
    });

    const top = sortedBySuccess.slice(0, 3);
    const weakest = [...practiced].sort((a, b) => {
      const totalA = a.correctCount + a.mistakesCount;
      const totalB = b.correctCount + b.mistakesCount;
      const ratioA = totalA > 0 ? a.correctCount / totalA : 0;
      const ratioB = totalB > 0 ? b.correctCount / totalB : 0;
      if (ratioA !== ratioB) return ratioA - ratioB; // lower accuracy first
      return a.masteryLevel - b.masteryLevel; // secondary: lower mastery
    }).slice(0, 3);

    return { topVerses: top, needsPracticeVerses: weakest };
  }, [verses]);

  return (
    <div className="space-y-8 pb-20 md:pb-8">
      {/* Top Header */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-800 tracking-tight flex items-center gap-2">
            <BarChart2 className="w-7 h-7 text-emerald-500" /> Statistiky a pokrok
          </h1>
          <p className="text-sm text-slate-500">Detailní přehled tvé paměťové cesty, denní aktivity a úspěšnosti ve verších</p>
        </div>

        <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 px-4 py-2.5 rounded-2xl">
          <Award className="w-6 h-6 text-emerald-600" />
          <div>
            <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Úroveň {userLevel}</div>
            <div className="text-sm font-black text-slate-800">{totalXp} celkem XP</div>
          </div>
        </div>
      </div>

      {/* A. HLAVNÍ STATISTIKY (Grid cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* XP & Level Card */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Získáno XP</span>
            <div className="w-10 h-10 bg-yellow-50 text-yellow-600 rounded-2xl flex items-center justify-center font-black">
              <Zap className="w-5 h-5 fill-yellow-500 text-yellow-500" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-slate-800">{totalXp}</div>
            <div className="text-xs text-slate-500 mt-1 font-medium">Úroveň {userLevel} ({xpInCurrentLevel}/{xpForNextLevel} XP)</div>
          </div>
          <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
            <div className="bg-yellow-500 h-full rounded-full transition-all duration-500" style={{ width: `${levelProgressPercent}%` }}></div>
          </div>
        </div>

        {/* Streak Card */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Aktivní série</span>
            <div className="w-10 h-10 bg-orange-50 text-orange-500 rounded-2xl flex items-center justify-center font-black">
              <Flame className="w-5 h-5 fill-orange-500" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-orange-500">{currentStreak} <span className="text-base text-slate-400 font-medium">dní</span></div>
            <div className="text-xs text-slate-500 mt-1 font-medium">Nejdelší série: {maxStreak} dní</div>
          </div>
          <div className="text-xs font-bold text-orange-600 bg-orange-50 px-3 py-1.5 rounded-xl w-fit">
            {currentStreak > 0 ? "Skvělá vytrvalost!" : "Začni sérii dnes!"}
          </div>
        </div>

        {/* Total Practices Card */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Celkem procvičení</span>
            <div className="w-10 h-10 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center font-black">
              <BookOpen className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-slate-800">{totalPractices}</div>
            <div className="text-xs text-slate-500 mt-1 font-medium">Úspěšnost: <strong className="text-emerald-600">{overallAccuracy}%</strong></div>
          </div>
          <div className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl w-fit">
            {totalCorrect} správně / {totalMistakes} chyb
          </div>
        </div>

        {/* Mastered Verses Card */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Mistrovství 5/5</span>
            <div className="w-10 h-10 bg-purple-50 text-purple-600 rounded-2xl flex items-center justify-center font-black">
              <Award className="w-5 h-5" />
            </div>
          </div>
          <div>
            <div className="text-3xl font-black text-purple-600">{masteredVersesCount} <span className="text-base text-slate-400 font-medium">/ {totalVersesCount}</span></div>
            <div className="text-xs text-slate-500 mt-1 font-medium">Zvládnuté biblické verše</div>
          </div>
          <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
            <div 
              className="bg-purple-600 h-full rounded-full transition-all duration-500" 
              style={{ width: `${totalVersesCount > 0 ? Math.round((masteredVersesCount / totalVersesCount) * 100) : 0}%` }}
            ></div>
          </div>
        </div>
      </div>

      {/* B. MISTROVSTVÍ VERŠŮ */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
              <Bookmark className="w-5 h-5 text-emerald-500" /> Rozložení mistrovství veršů
            </h2>
            <p className="text-xs text-slate-500">Přehled stavu zapamatování všech veršů v knihovně (Úrovně 1 až 5)</p>
          </div>
          <span className="text-xs font-bold bg-slate-100 text-slate-600 px-3 py-1.5 rounded-xl w-fit">
            Celkem veršů: {totalVersesCount}
          </span>
        </div>

        {totalVersesCount > 0 ? (
          <div className="space-y-4 pt-2">
            {[
              { level: 5, label: "Úroveň 5 • Mistr", desc: "Dokonale zvládnuté verše", color: "bg-emerald-500", count: masteryCounts[5] },
              { level: 4, label: "Úroveň 4 • Pokročilý", desc: "Téměř bez chyb", color: "bg-teal-500", count: masteryCounts[4] },
              { level: 3, label: "Úroveň 3 • Střední", desc: "Pravidelně procvičované", color: "bg-blue-500", count: masteryCounts[3] },
              { level: 2, label: "Úroveň 2 • Mírně pokročilý", desc: "Základní znalost", color: "bg-amber-500", count: masteryCounts[2] },
              { level: 1, label: "Úroveň 1 • Začátečník", desc: "Nové nebo vyžadující pozornost", color: "bg-rose-400", count: masteryCounts[1] }
            ].map((item) => {
              const pct = totalVersesCount > 0 ? Math.round((item.count / totalVersesCount) * 100) : 0;
              return (
                <div key={item.level} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <div className="flex items-center gap-2 font-bold text-slate-700">
                      <span className={`w-3 h-3 rounded-full ${item.color}`}></span>
                      <span>{item.label}</span>
                      <span className="text-xs text-slate-400 font-normal">({item.desc})</span>
                    </div>
                    <div className="font-black text-slate-800">
                      {item.count} <span className="text-xs font-normal text-slate-400">({pct}%)</span>
                    </div>
                  </div>
                  <div className="w-full bg-slate-100 h-3 rounded-xl overflow-hidden p-0.5">
                    <div 
                      className={`h-full rounded-lg transition-all duration-500 ${item.color}`} 
                      style={{ width: `${pct}%` }}
                    ></div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-8 text-center bg-slate-50 rounded-2xl text-slate-500 text-sm">
            Knihovna veršů je prázdná. Přidejte verše v sekci „Moje verše“.
          </div>
        )}
      </div>

      {/* C. DENNÍ AKTIVITA (Graf za 7 dní + souhrn za 30 dní) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Graf za posledních 7 dní */}
        <div className="lg:col-span-2 bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-emerald-500" /> Denní aktivita (posledních 7 dní)
              </h2>
              <p className="text-xs text-slate-500">Počet procvičení za jednotlivé dny podle lokálního kalendáře</p>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-black text-emerald-700 bg-emerald-50 px-3 py-1.5 rounded-xl">
              <Calendar className="w-4 h-4" /> 7 dní
            </div>
          </div>

          {/* Bar Chart Container */}
          <div className="pt-6 pb-2 flex items-end justify-between gap-2 sm:gap-4 h-56 border-b border-slate-100 px-2">
            {last7DaysData.map((item, idx) => {
              const heightPct = maxPracticesIn7Days > 0 ? Math.max(12, Math.round((item.practices / maxPracticesIn7Days) * 100)) : 12;
              const hasActivity = item.practices > 0;

              return (
                <div key={idx} className="flex-1 flex flex-col items-center h-full justify-end group relative">
                  {/* Tooltip on hover */}
                  <div className="absolute -top-12 bg-slate-900 text-white text-xs font-bold px-2.5 py-1 rounded-xl opacity-0 group-hover:opacity-100 transition pointer-events-none z-10 whitespace-nowrap shadow-lg">
                    {item.practices} procvičení (+{item.xp} XP)
                  </div>

                  <span className="text-xs font-black text-slate-700 mb-2">
                    {item.practices > 0 ? item.practices : ""}
                  </span>

                  <div 
                    className={`w-full max-w-[48px] rounded-2xl transition-all duration-500 ${
                      hasActivity 
                        ? "bg-emerald-500 shadow-[0_4px_0_0_#047857]" 
                        : "bg-slate-100 border border-slate-200"
                    }`}
                    style={{ height: `${hasActivity ? heightPct : 10}%` }}
                  ></div>

                  <span className={`text-xs font-bold mt-3 ${item.label === "Dnes" ? "text-emerald-600 font-black" : "text-slate-400"}`}>
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs text-slate-500 font-medium pt-2">
            <span>Dny bez aktivity jsou zobrazeny jako nulové hodnoty.</span>
            <span className="font-bold text-slate-700">Celkem za 7 dní: {last7DaysData.reduce((s, d) => s + d.practices, 0)} procvičení</span>
          </div>
        </div>

        {/* Přehled za posledních 30 dní */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
              <Calendar className="w-5 h-5 text-purple-500" /> Posledních 30 dní
            </h2>
            <p className="text-xs text-slate-500 mt-1">Souhrnná statistika aktivity za uplynulý měsíc</p>
          </div>

          <div className="space-y-4">
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Aktivní dny</span>
              <div className="text-2xl font-black text-purple-600">
                {last30DaysSummary.activeDaysCount} <span className="text-sm font-normal text-slate-500">/ 30 dní</span>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Procvičení za 30 dní</span>
              <div className="text-2xl font-black text-emerald-600">
                {last30DaysSummary.practices30} <span className="text-sm font-normal text-slate-500">zápisů</span>
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Získáno XP za 30 dní</span>
              <div className="text-2xl font-black text-yellow-600">
                +{last30DaysSummary.xp30} XP
              </div>
            </div>
          </div>

          <div className="text-xs font-bold text-slate-400 text-center">
            Statistiky počítané z lokálního kalendáře
          </div>
        </div>
      </div>

      {/* D. HERNÍ REŽIMY */}
      <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
        <div>
          <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-yellow-500" /> Využití herních režimů
          </h2>
          <p className="text-xs text-slate-500">Počet úspěšně dokončených procvičení v jednotlivých módech</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Režim 1: Skládání slov */}
          <div className="bg-emerald-50/60 p-6 rounded-2xl border border-emerald-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">Skládání slov</span>
              <div className="w-10 h-10 bg-emerald-500 text-white rounded-xl flex items-center justify-center font-black shadow-sm">
                <Sparkles className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="text-3xl font-black text-emerald-700">{gameModeStats.order}</div>
              <div className="text-xs text-emerald-800/80 mt-1 font-medium">dokončených lekcí</div>
            </div>
          </div>

          {/* Režim 2: Doplňování slov */}
          <div className="bg-blue-50/60 p-6 rounded-2xl border border-blue-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-800 uppercase tracking-wider">Doplňování slov</span>
              <div className="w-10 h-10 bg-blue-500 text-white rounded-xl flex items-center justify-center font-black shadow-sm">
                <Layers className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="text-3xl font-black text-blue-700">{gameModeStats.blanks}</div>
              <div className="text-xs text-blue-800/80 mt-1 font-medium">dokončených lekcí</div>
            </div>
          </div>

          {/* Režim 3: Kvíz odkazů */}
          <div className="bg-purple-50/60 p-6 rounded-2xl border border-purple-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-purple-800 uppercase tracking-wider">Kvíz odkazů</span>
              <div className="w-10 h-10 bg-purple-600 text-white rounded-xl flex items-center justify-center font-black shadow-sm">
                <ListOrdered className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="text-3xl font-black text-purple-700">{gameModeStats.quiz}</div>
              <div className="text-xs text-purple-800/80 mt-1 font-medium">dokončených lekcí</div>
            </div>
          </div>

          {/* Režim 4: Mizející text */}
          <div className="bg-amber-50/60 p-6 rounded-2xl border border-amber-200 flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">Mizející text</span>
              <div className="w-10 h-10 bg-amber-500 text-white rounded-xl flex items-center justify-center font-black shadow-sm">
                <Eye className="w-5 h-5" />
              </div>
            </div>
            <div>
              <div className="text-3xl font-black text-amber-700">{gameModeStats.vanishing}</div>
              <div className="text-xs text-amber-800/80 mt-1 font-medium">dokončených lekcí</div>
            </div>
          </div>
        </div>

        <div className="text-xs text-slate-500 text-center font-medium pt-2">
          Celkem odehráno herních lekcí: <strong className="text-slate-800">{totalGameModesCount}</strong>
        </div>
      </div>

      {/* E. NEJLEPŠÍ A NEJSILNĚJŠÍ / NEJSLABŠÍ VERŠE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Nejlépe zvládnuté verše */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-500" /> Nejlépe zvládnuté verše
            </h2>
            <p className="text-xs text-slate-500">Verše s nejvyšší úspěšností a mistrovstvím</p>
          </div>

          {topVerses.length > 0 ? (
            <div className="space-y-4">
              {topVerses.map((verse) => {
                const total = verse.correctCount + verse.mistakesCount;
                const acc = total > 0 ? Math.round((verse.correctCount / total) * 100) : 100;
                return (
                  <div key={verse.id} className="p-4 bg-emerald-50/50 border border-emerald-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-slate-800 text-base">{verse.reference}</span>
                      <span className="text-xs font-black bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-xl">
                        Úroveň {verse.masteryLevel}/5
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 italic font-medium">„{verse.text}“</p>
                    <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-emerald-100">
                      <span>Úspěšnost: <strong className="text-emerald-700">{acc}%</strong></span>
                      <span>Správně: {verse.correctCount}x | Chybně: {verse.mistakesCount}x</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center bg-slate-50 rounded-2xl text-slate-500 text-sm">
              Zatím nemáme dostatek dat z procvičování. Procvičte si některé verše.
            </div>
          )}
        </div>

        {/* Verše, které potřebují procvičit */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div>
            <h2 className="text-xl font-black text-slate-800 flex items-center gap-2">
              <Bookmark className="w-5 h-5 text-rose-500" /> Vyžadují více pozornosti
            </h2>
            <p className="text-xs text-slate-500">Verše s nižší úspěšností nebo nižším stupněm mistrovství</p>
          </div>

          {needsPracticeVerses.length > 0 ? (
            <div className="space-y-4">
              {needsPracticeVerses.map((verse) => {
                const total = verse.correctCount + verse.mistakesCount;
                const acc = total > 0 ? Math.round((verse.correctCount / total) * 100) : 0;
                return (
                  <div key={verse.id} className="p-4 bg-rose-50/50 border border-rose-200 rounded-2xl space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-black text-slate-800 text-base">{verse.reference}</span>
                      <span className="text-xs font-black bg-rose-100 text-rose-800 px-2.5 py-1 rounded-xl">
                        Úroveň {verse.masteryLevel}/5
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 italic font-medium">„{verse.text}“</p>
                    <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-rose-100">
                      <span>Úspěšnost: <strong className="text-rose-600">{acc}%</strong></span>
                      <span>Správně: {verse.correctCount}x | Chybně: {verse.mistakesCount}x</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-8 text-center bg-slate-50 rounded-2xl text-slate-500 text-sm">
              Skvělé! Všechny procvičované verše mají skvělou úspěšnost.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
