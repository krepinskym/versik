import React, { useState, useEffect, useMemo } from "react";
import { useVersik } from "@/context/VersikContext";
import { Verse } from "@/types/versik";
import { 
  BookOpen, 
  CheckCircle2, 
  X, 
  ArrowRight, 
  RotateCcw, 
  Sparkles, 
  Award, 
  Heart, 
  Zap, 
  Flame, 
  AlertTriangle,
  Check,
  Bookmark,
  Layers,
  HelpCircle,
  RefreshCw,
  ListOrdered
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface WordItem {
  id: string;
  word: string;
}

interface BlankToken {
  id: string;
  originalWord: string;
  isBlank: boolean;
  blankIndex?: number;
}

interface MissingWordOption {
  id: string;
  word: string;
}

interface QuizOption {
  id: string;
  reference: string;
  isCorrect: boolean;
}

export function LearningScreen({ setActiveTab }: { setActiveTab: (tab: string) => void }) {
  const { verses, profile, recordPracticeResult, refillHearts } = useVersik();

  // Mode selection: "order" (Skládání slov) | "blanks" (Doplňování chybějících slov) | "quiz" (Kvíz biblických odkazů)
  const [gameMode, setGameMode] = useState<"order" | "blanks" | "quiz">("order");

  // Active verse being practiced
  const [currentVerseIndex, setCurrentVerseIndex] = useState(0);
  
  // State for the active learning session
  const [sessionStarted, setSessionStarted] = useState(false);
  const [sessionFinished, setSessionFinished] = useState(false);
  const [sessionXpEarned, setSessionXpEarned] = useState(0);
  const [sessionCorrectCount, setSessionCorrectCount] = useState(0);

  // --- Mode 1: Skládání slov state ---
  const [shuffledWords, setShuffledWords] = useState<WordItem[]>([]);
  const [selectedWords, setSelectedWords] = useState<WordItem[]>([]);

  // --- Mode 2: Doplňování chybějících slov state ---
  const [blankTokens, setBlankTokens] = useState<BlankToken[]>([]);
  const [missingOptions, setMissingOptions] = useState<MissingWordOption[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({}); // blankIndex -> chosen word
  const [activeBlankIndex, setActiveBlankIndex] = useState<number | null>(null);

  // --- Mode 3: Kvíz biblických odkazů state ---
  const [quizOptions, setQuizOptions] = useState<QuizOption[]>([]);
  const [selectedQuizReference, setSelectedQuizReference] = useState<string | null>(null);

  // Common evaluation state
  const [isEvaluated, setIsEvaluated] = useState(false);
  const [isCorrectResult, setIsCorrectResult] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const availableVerses = verses;
  const currentVerse = availableVerses[currentVerseIndex] || null;

  // Check if hearts are depleted
  const hasNoHearts = profile.hearts <= 0;

  // Prepare puzzle based on current game mode
  const preparePuzzle = (verse: Verse, mode: "order" | "blanks" | "quiz") => {
    if (!verse || !verse.text) return;

    setIsEvaluated(false);
    setIsCorrectResult(false);
    setErrorMessage("");

    if (mode === "order") {
      const rawTokens = verse.text.replace(/[„“”«»]/g, "").trim().split(/\s+/);
      const items: WordItem[] = rawTokens.map((word, idx) => ({
        id: `w-${idx}-${Math.random().toString(36).substring(2, 6)}`,
        word
      }));
      const shuffled = [...items].sort(() => Math.random() - 0.5);
      setShuffledWords(shuffled);
      setSelectedWords([]);
    } else if (mode === "blanks") {
      const rawTokens = verse.text.replace(/[„“”«»]/g, "").trim().split(/\s+/);
      const totalWords = rawTokens.length;
      let blanksCount = Math.floor(totalWords * 0.35);
      if (blanksCount < 1) blanksCount = 1;
      if (blanksCount > 6) blanksCount = 6;
      if (blanksCount >= totalWords) blanksCount = Math.max(1, totalWords - 1);

      const indicesSet = new Set<number>();
      while (indicesSet.size < blanksCount && indicesSet.size < totalWords) {
        const randIdx = Math.floor(Math.random() * totalWords);
        indicesSet.add(randIdx);
      }

      const newBlankTokens: BlankToken[] = [];
      const correctWordsForBlanks: { blankIndex: number; word: string }[] = [];
      let blankCounter = 0;

      rawTokens.forEach((word, idx) => {
        const isBlank = indicesSet.has(idx);
        if (isBlank) {
          const bIdx = blankCounter++;
          newBlankTokens.push({
            id: `token-${idx}`,
            originalWord: word,
            isBlank: true,
            blankIndex: bIdx
          });
          correctWordsForBlanks.push({ blankIndex: bIdx, word });
        } else {
          newBlankTokens.push({
            id: `token-${idx}`,
            originalWord: word,
            isBlank: false
          });
        }
      });

      setBlankTokens(newBlankTokens);
      setUserAnswers({});
      setActiveBlankIndex(null);

      const optionsList: MissingWordOption[] = correctWordsForBlanks.map((item, i) => ({
        id: `opt-corr-${i}-${Math.random().toString(36).substring(2, 5)}`,
        word: item.word
      }));

      const nonBlankWords = rawTokens.filter((_, idx) => !indicesSet.has(idx));
      const distractorCount = Math.min(4, nonBlankWords.length);
      for (let i = 0; i < distractorCount; i++) {
        const randWord = nonBlankWords[Math.floor(Math.random() * nonBlankWords.length)];
        optionsList.push({
          id: `opt-dist-${i}-${Math.random().toString(36).substring(2, 5)}`,
          word: randWord
        });
      }

      const extraPool = ["Hospodin", "Ježíš", "Bůh", "láska", "srdce", "duch", "slovo", "světlo", "víra"];
      while (optionsList.length < blanksCount + 3) {
        const randExtra = extraPool[Math.floor(Math.random() * extraPool.length)];
        if (!optionsList.some(o => o.word.toLowerCase() === randExtra.toLowerCase())) {
          optionsList.push({
            id: `opt-extra-${Math.random().toString(36).substring(2, 5)}`,
            word: randExtra
          });
        }
      }

      const shuffledOptions = [...optionsList].sort(() => Math.random() - 0.5);
      setMissingOptions(shuffledOptions);
    } else if (mode === "quiz") {
      // 1. Zobraz text aktuálního biblického verše bez jeho reference.
      // 2. Nabídni čtyři různé biblické odkazy jako odpovědi.
      // 3. Pouze jedna možnost musí odpovídat skutečné referenci z knihovny.
      // 4. Ostatní možnosti vybírej z jiných dostupných veršů v knihovně.
      // 5. Zabraň duplicitním možnostem.
      // 6. Pokud knihovna obsahuje méně než čtyři vhodné verše, bezpečně ošetři nedostatek možností.
      setSelectedQuizReference(null);

      const correctRef = verse.reference;
      const otherVerses = availableVerses.filter(v => v.id !== verse.id);
      
      // Shuffle other verses and pick up to 3 distinct references
      const shuffledOthers = [...otherVerses].sort(() => Math.random() - 0.5);
      const uniqueOtherRefs: string[] = [];
      for (const ov of shuffledOthers) {
        if (ov.reference !== correctRef && !uniqueOtherRefs.includes(ov.reference)) {
          uniqueOtherRefs.push(ov.reference);
        }
        if (uniqueOtherRefs.length >= 3) break;
      }

      // Build options array (correctRef + uniqueOtherRefs)
      const optionsArray: QuizOption[] = [
        { id: `opt-correct-${Math.random()}`, reference: correctRef, isCorrect: true },
        ...uniqueOtherRefs.map((ref, i) => ({
          id: `opt-other-${i}-${Math.random()}`,
          reference: ref,
          isCorrect: false
        }))
      ];

      // Shuffle final options
      const shuffledQuizOpts = optionsArray.sort(() => Math.random() - 0.5);
      setQuizOptions(shuffledQuizOpts);
    }
  };

  const handleStartSession = (mode?: "order" | "blanks" | "quiz") => {
    if (availableVerses.length === 0) return;
    if (profile.hearts <= 0) return;
    const chosenMode = mode || gameMode;
    setGameMode(chosenMode);
    setCurrentVerseIndex(0);
    setSessionXpEarned(0);
    setSessionCorrectCount(0);
    setSessionFinished(false);
    setSessionStarted(true);
    preparePuzzle(availableVerses[0], chosenMode);
  };

  // Mode 1 handlers
  const handleSelectWord = (item: WordItem) => {
    if (isEvaluated || profile.hearts <= 0) return;
    setShuffledWords(prev => prev.filter(w => w.id !== item.id));
    setSelectedWords(prev => [...prev, item]);
  };

  const handleDeselectWord = (item: WordItem) => {
    if (isEvaluated || profile.hearts <= 0) return;
    setSelectedWords(prev => prev.filter(w => w.id !== item.id));
    setShuffledWords(prev => [...prev, item]);
  };

  // Mode 2 handlers
  const handleChooseOption = (word: string) => {
    if (isEvaluated || activeBlankIndex === null || profile.hearts <= 0) return;
    setUserAnswers(prev => ({
      ...prev,
      [activeBlankIndex]: word
    }));
    const totalBlanks = blankTokens.filter(t => t.isBlank).length;
    let nextUnfilled: number | null = null;
    for (let i = 0; i < totalBlanks; i++) {
      const targetIdx = (activeBlankIndex + 1 + i) % totalBlanks;
      if (!userAnswers[targetIdx] && targetIdx !== activeBlankIndex) {
        nextUnfilled = targetIdx;
        break;
      }
    }
    setActiveBlankIndex(nextUnfilled);
  };

  const handleClearBlank = (blankIndex: number) => {
    if (isEvaluated || profile.hearts <= 0) return;
    setUserAnswers(prev => {
      const copy = { ...prev };
      delete copy[blankIndex];
      return copy;
    });
    setActiveBlankIndex(blankIndex);
  };

  // Mode 3 handlers
  const handleSelectQuizReference = (ref: string) => {
    if (isEvaluated || profile.hearts <= 0) return;
    setSelectedQuizReference(ref);
  };

  // Check answer for all modes
  const handleCheckAnswer = () => {
    if (!currentVerse || isEvaluated || profile.hearts <= 0) return;

    let correct = false;

    if (gameMode === "order") {
      if (selectedWords.length === 0) {
        setErrorMessage("Nejprve sestav větu z dostupných slov.");
        return;
      }
      setErrorMessage("");
      const userSentence = selectedWords.map(w => w.word).join(" ");
      const originalClean = currentVerse.text.replace(/[„“”«»]/g, "").trim();
      correct = userSentence.trim() === originalClean;
    } else if (gameMode === "blanks") {
      const totalBlanks = blankTokens.filter(t => t.isBlank).length;
      const filledCount = Object.keys(userAnswers).length;
      if (filledCount < totalBlanks) {
        setErrorMessage("Prosím doplň všechna chybějící slova.");
        return;
      }
      setErrorMessage("");

      let allCorrect = true;
      blankTokens.forEach(token => {
        if (token.isBlank && token.blankIndex !== undefined) {
          const userWord = userAnswers[token.blankIndex]?.trim() || "";
          if (userWord.toLowerCase() !== token.originalWord.toLowerCase()) {
            allCorrect = false;
          }
        }
      });
      correct = allCorrect;
    } else if (gameMode === "quiz") {
      if (!selectedQuizReference) {
        setErrorMessage("Vyberte prosím jednu z možností odkazu.");
        return;
      }
      setErrorMessage("");
      correct = selectedQuizReference === currentVerse.reference;
    }

    setIsEvaluated(true);
    setIsCorrectResult(correct);

    const result = recordPracticeResult(currentVerse.id, correct);
    if (correct) {
      setSessionXpEarned(prev => prev + result.xpEarned);
      setSessionCorrectCount(prev => prev + 1);
    }
  };

  const handleNextVerse = () => {
    if (profile.hearts <= 0) return;
    const nextIdx = currentVerseIndex + 1;
    if (nextIdx < availableVerses.length) {
      setCurrentVerseIndex(nextIdx);
      preparePuzzle(availableVerses[nextIdx], gameMode);
    } else {
      setSessionFinished(true);
    }
  };

  // If hearts are depleted while in session, show the "Došla ti srdíčka!" screen
  if (sessionStarted && hasNoHearts && !sessionFinished) {
    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-2xl mx-auto">
        <div className="bg-white p-8 sm:p-12 rounded-3xl border border-rose-100 shadow-sm text-center space-y-6">
          <div className="w-20 h-20 bg-rose-50 text-rose-500 rounded-3xl mx-auto flex items-center justify-center border-2 border-rose-200 shadow-inner animate-pulse">
            <Heart className="w-10 h-10 fill-rose-500" />
          </div>

          <div className="space-y-3">
            <span className="bg-rose-100 text-rose-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Vyčerpána všechna srdíčka
            </span>
            <h2 className="text-3xl font-black text-slate-800">Došla ti srdíčka!</h2>
            <p className="text-slate-500 max-w-md mx-auto text-sm">
              Pro pokračování v procvičování musíš nejprve doplnit svá srdíčka. Srdíčka se ti automaticky plní nebo je můžeš doplnit hned teď.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => refillHearts(5)}
              className="w-full sm:w-auto bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm flex items-center justify-center gap-2"
            >
              <Heart className="w-4 h-4 fill-white" /> Doplnit srdíčka
            </button>
            <button
              onClick={() => setSessionStarted(false)}
              className="w-full sm:w-auto bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3.5 rounded-2xl text-sm transition"
            >
              Ukončit lekci
            </button>
          </div>
        </div>
      </div>
    );
  }

  // If session hasn't started
  if (!sessionStarted) {
    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-3xl mx-auto">
        <div className="bg-white p-8 sm:p-10 rounded-3xl border border-slate-100 shadow-sm text-center space-y-6">
          <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
            <BookOpen className="w-10 h-10" />
          </div>

          <div className="space-y-3">
            <span className="bg-emerald-100 text-emerald-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Herní zóna • Učení veršů
            </span>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-800 tracking-tight">
              Vyber si způsob procvičování
            </h1>
            <p className="text-slate-500 max-w-md mx-auto text-base">
              Zvol si herní režim a procvičuj své biblické verše interaktivní formou.
            </p>
          </div>

          {hasNoHearts && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 p-4 rounded-2xl text-sm flex items-center justify-between gap-4">
              <div className="flex items-center gap-2 font-bold text-left">
                <Heart className="w-5 h-5 fill-rose-500 text-rose-500 shrink-0" />
                <span>Nemáš žádná srdíčka. Pro spuštění lekce je doplň.</span>
              </div>
              <button
                onClick={() => refillHearts(5)}
                className="bg-rose-500 hover:bg-rose-600 text-white font-bold px-4 py-2 rounded-xl text-xs shrink-0"
              >
                Doplnit
              </button>
            </div>
          )}

          {availableVerses.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
              <button
                disabled={hasNoHearts}
                onClick={() => handleStartSession("order")}
                className={`p-6 rounded-2xl text-left flex flex-col justify-between group transition ${
                  hasNoHearts 
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none" 
                    : "bg-emerald-500 hover:bg-emerald-600 text-white shadow-[0_4px_0_0_#047857] transform active:translate-y-1"
                }`}
              >
                <div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${hasNoHearts ? "bg-slate-300 text-slate-500" : "bg-emerald-400/40 text-white"}`}>
                    <Sparkles className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-black mb-1">Skládání slov</h3>
                  <p className={`text-xs font-medium ${hasNoHearts ? "text-slate-500" : "text-emerald-100"}`}>
                    Skládej přeházená slova verše ve správném pořadí.
                  </p>
                </div>
                <div className={`mt-4 text-xs font-bold px-3 py-1.5 rounded-xl inline-flex items-center gap-1 w-fit ${hasNoHearts ? "bg-slate-300 text-slate-600" : "bg-emerald-600 text-white"}`}>
                  Spustit <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              <button
                disabled={hasNoHearts}
                onClick={() => handleStartSession("blanks")}
                className={`p-6 rounded-2xl text-left flex flex-col justify-between group transition ${
                  hasNoHearts 
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none" 
                    : "bg-blue-500 hover:bg-blue-600 text-white shadow-[0_4px_0_0_#1d4ed8] transform active:translate-y-1"
                }`}
              >
                <div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${hasNoHearts ? "bg-slate-300 text-slate-500" : "bg-blue-400/40 text-white"}`}>
                    <Layers className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-black mb-1">Doplňování slov</h3>
                  <p className={`text-xs font-medium ${hasNoHearts ? "text-slate-500" : "text-blue-100"}`}>
                    Doplňuj chybějící slova do úplného textu verše.
                  </p>
                </div>
                <div className={`mt-4 text-xs font-bold px-3 py-1.5 rounded-xl inline-flex items-center gap-1 w-fit ${hasNoHearts ? "bg-slate-300 text-slate-600" : "bg-blue-600 text-white"}`}>
                  Spustit <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              <button
                disabled={hasNoHearts || availableVerses.length < 4}
                onClick={() => handleStartSession("quiz")}
                className={`p-6 rounded-2xl text-left flex flex-col justify-between group transition ${
                  hasNoHearts || availableVerses.length < 4
                    ? "bg-slate-200 text-slate-400 cursor-not-allowed shadow-none" 
                    : "bg-purple-600 hover:bg-purple-700 text-white shadow-[0_4px_0_0_#581c87] transform active:translate-y-1"
                }`}
              >
                <div>
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-3 ${hasNoHearts || availableVerses.length < 4 ? "bg-slate-300 text-slate-500" : "bg-purple-500/50 text-white"}`}>
                    <ListOrdered className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-black mb-1">Kvíz odkazů</h3>
                  <p className={`text-xs font-medium ${hasNoHearts || availableVerses.length < 4 ? "text-slate-500" : "text-purple-100"}`}>
                    {availableVerses.length < 4 
                      ? "Pro kvíz je potřeba alespoň 4 verše v knihovně." 
                      : "Uhodni správný biblický odkaz k danému verši."}
                  </p>
                </div>
                <div className={`mt-4 text-xs font-bold px-3 py-1.5 rounded-xl inline-flex items-center gap-1 w-fit ${hasNoHearts || availableVerses.length < 4 ? "bg-slate-300 text-slate-600" : "bg-purple-800 text-white"}`}>
                  Spustit <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            </div>
          ) : (
            <div className="space-y-4 pt-2">
              <p className="text-rose-600 font-bold text-sm">V knihovně nemáš žádné verše k procvičování.</p>
              <button
                onClick={() => setActiveTab("verze")}
                className="bg-[#58CC02] text-white font-bold px-6 py-3 rounded-2xl shadow"
              >
                Přejít do Moje verše
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // If session is finished
  if (sessionFinished) {
    const modeTitle = gameMode === "order" ? "Skládání slov" : gameMode === "blanks" ? "Doplňování slov" : "Kvíz biblických odkazů";
    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-2xl mx-auto">
        <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-100 shadow-sm text-center space-y-6">
          <div className="w-20 h-20 bg-yellow-50 text-yellow-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-yellow-200 shadow-inner">
            <Award className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <span className="bg-yellow-100 text-yellow-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Procvičování dokončeno!
            </span>
            <h2 className="text-3xl font-black text-slate-800">Skvělá práce!</h2>
            <p className="text-slate-500">Úspěšně jsi dokončil lekci v režimu {modeTitle}.</p>
          </div>

          <div className="grid grid-cols-2 gap-4 max-w-sm mx-auto py-4">
            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <span className="text-xs text-slate-400 font-bold uppercase">Získáno XP</span>
              <div className="text-2xl font-black text-yellow-600 mt-1 flex items-center justify-center gap-1">
                <Zap className="w-5 h-5 fill-yellow-500" /> +{sessionXpEarned}
              </div>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
              <span className="text-xs text-slate-400 font-bold uppercase">Správně</span>
              <div className="text-2xl font-black text-emerald-600 mt-1 flex items-center justify-center gap-1">
                <CheckCircle2 className="w-5 h-5" /> {sessionCorrectCount}/{availableVerses.length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
            <button
              onClick={() => setSessionStarted(false)}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3.5 rounded-2xl text-sm transition flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" /> Zvolit jiný režim
            </button>
            <button
              onClick={() => setActiveTab("domu")}
              className="bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm flex items-center gap-2"
            >
              Zpět domů <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const modeBadgeText = gameMode === "order" ? "Skládání slov" : gameMode === "blanks" ? "Doplňování slov" : "Kvíz biblických odkazů";

  return (
    <div className="space-y-6 pb-20 md:pb-8 max-w-3xl mx-auto">
      {/* Top Header / Progress in session */}
      <div className="flex items-center justify-between bg-white p-4 rounded-3xl border border-slate-100 shadow-sm">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setSessionStarted(false)}
            className="text-slate-400 hover:text-slate-700 font-bold text-sm px-3 py-1.5 rounded-xl bg-slate-50"
          >
            Ukončit
          </button>
          <div className="flex items-center gap-2">
            <span className="text-xs font-black bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
              {modeBadgeText}
            </span>
            <span className="text-sm font-bold text-slate-600">
              Verš {currentVerseIndex + 1} z {availableVerses.length}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1 font-black text-rose-500 bg-rose-50 px-3 py-1 rounded-xl border border-rose-200 text-sm">
            <Heart className="w-4 h-4 fill-rose-500" /> {profile.hearts}/{profile.maxHearts}
          </div>
          <div className="flex items-center gap-1 font-black text-yellow-600 bg-yellow-50 px-3 py-1 rounded-xl border border-yellow-200 text-sm">
            <Zap className="w-4 h-4 fill-yellow-500" /> {profile.xp}
          </div>
        </div>
      </div>

      {/* Main Puzzle / Blanks / Quiz Card */}
      {currentVerse && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            {gameMode !== "quiz" && (
              <span className="bg-emerald-50 text-emerald-700 font-black px-3 py-1 rounded-full text-xs border border-emerald-200 inline-block">
                {currentVerse.reference} ({currentVerse.translation})
              </span>
            )}
            {gameMode === "quiz" && (
              <span className="bg-purple-50 text-purple-700 font-black px-3 py-1 rounded-full text-xs border border-purple-200 inline-block">
                Kvíz odkazů ({currentVerse.translation})
              </span>
            )}
            <h2 className="text-xl sm:text-2xl font-black text-slate-800">
              {gameMode === "order" && "Slož verš ve správném pořadí"}
              {gameMode === "blanks" && "Doplň chybějící slova do verše"}
              {gameMode === "quiz" && "Kterému verši patří tento odkaz?"}
            </h2>
            <p className="text-xs text-slate-400">
              {gameMode === "order" && "Kliknutím na slova v dolní části je přesuneš do věty."}
              {gameMode === "blanks" && "Klikni na prázdné místo a zvol správné slovo z nabídky."}
              {gameMode === "quiz" && "Přečti si verš níže a vyber správný biblický odkaz z možností."}
            </p>
          </div>

          {errorMessage && (
            <div className="bg-rose-50 text-rose-800 p-3 rounded-xl text-sm font-medium border border-rose-200 text-center">
              {errorMessage}
            </div>
          )}

          {/* GAME MODE 1: Skládání slov */}
          {gameMode === "order" && (
            <>
              {/* Selected Words Area (Working Area) */}
              <div className="min-h-[100px] p-4 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl flex flex-wrap gap-2 items-center content-start">
                {selectedWords.length > 0 ? (
                  selectedWords.map((item) => (
                    <button
                      key={item.id}
                      disabled={isEvaluated || hasNoHearts}
                      onClick={() => handleDeselectWord(item)}
                      className="bg-white hover:bg-slate-100 text-slate-800 font-bold px-4 py-2.5 rounded-xl border-2 border-slate-200 shadow-[0_2px_0_0_#cbd5e1] transform active:translate-y-0.5 transition text-sm flex items-center gap-1.5"
                    >
                      <span>{item.word}</span>
                    </button>
                  ))
                ) : (
                  <span className="text-slate-400 text-sm italic mx-auto my-auto py-6">
                    Zde se skládá věta... Klikni na slova níže.
                  </span>
                )}
              </div>

              {/* Words Bank */}
              <div className="p-4 bg-white border border-slate-100 rounded-2xl flex flex-wrap gap-2 items-center justify-center min-h-[90px]">
                {shuffledWords.map((item) => (
                  <button
                    key={item.id}
                    disabled={isEvaluated || hasNoHearts}
                    onClick={() => handleSelectWord(item)}
                    className="bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 text-slate-700 font-bold px-4 py-2.5 rounded-xl border-2 border-slate-200 shadow-[0_2px_0_0_#cbd5e1] transform active:translate-y-0.5 transition text-sm"
                  >
                    {item.word}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* GAME MODE 2: Doplňování chybějících slov */}
          {gameMode === "blanks" && (
            <div className="space-y-6">
              {/* Text with interactive blanks */}
              <div className="p-6 bg-slate-50 border border-slate-200 rounded-3xl flex flex-wrap gap-2.5 items-center text-lg leading-loose font-medium text-slate-800">
                {blankTokens.map((token, idx) => {
                  if (!token.isBlank || token.blankIndex === undefined) {
                    return <span key={token.id}>{token.originalWord}</span>;
                  }

                  const bIdx = token.blankIndex;
                  const chosenWord = userAnswers[bIdx];
                  const isActive = activeBlankIndex === bIdx;

                  let blankStyle = "bg-white border-2 border-dashed border-slate-300 text-slate-400";
                  if (chosenWord) {
                    blankStyle = "bg-emerald-50 border-2 border-solid border-emerald-400 text-emerald-800 font-bold";
                  }
                  if (isActive) {
                    blankStyle += " ring-2 ring-blue-500 border-blue-400";
                  }

                  if (isEvaluated) {
                    const isTokenCorrect = chosenWord?.trim().toLowerCase() === token.originalWord.toLowerCase();
                    blankStyle = isTokenCorrect 
                      ? "bg-emerald-100 border border-emerald-400 text-emerald-900 font-bold" 
                      : "bg-rose-100 border border-rose-400 text-rose-900 font-bold";
                  }

                  return (
                    <button
                      key={token.id}
                      disabled={isEvaluated || hasNoHearts}
                      onClick={() => setActiveBlankIndex(bIdx)}
                      className={`px-3 py-1 rounded-xl text-base transition inline-flex items-center gap-1 ${blankStyle}`}
                    >
                      <span>{chosenWord || "______"}</span>
                      {chosenWord && !isEvaluated && (
                        <span 
                          onClick={(e) => { e.stopPropagation(); handleClearBlank(bIdx); }}
                          className="text-xs text-slate-400 hover:text-rose-500 ml-1"
                        >
                          ✕
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Options bank */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-400 uppercase">
                  {activeBlankIndex !== null ? "Vyber slovo pro označené prázdné místo:" : "Vyber prázdné místo v textu výše:"}
                </div>
                <div className="p-4 bg-white border border-slate-100 rounded-2xl flex flex-wrap gap-2 items-center justify-center min-h-[90px]">
                  {missingOptions.map((opt) => {
                    return (
                      <button
                        key={opt.id}
                        disabled={isEvaluated || activeBlankIndex === null || hasNoHearts}
                        onClick={() => handleChooseOption(opt.word)}
                        className={`font-bold px-4 py-2.5 rounded-xl border-2 transition text-sm ${
                          activeBlankIndex === null
                            ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed"
                            : "bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300 text-slate-700 border-slate-200 shadow-[0_2px_0_0_#cbd5e1] transform active:translate-y-0.5"
                        }`}
                      >
                        {opt.word}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* GAME MODE 3: Kvíz biblických odkazů */}
          {gameMode === "quiz" && (
            <div className="space-y-6">
              {/* Verse text without reference */}
              <div className="p-6 sm:p-8 bg-purple-50/50 border border-purple-100 rounded-3xl text-center space-y-3">
                <span className="text-xs font-bold text-purple-600 uppercase tracking-wider">Biblický verš</span>
                <p className="text-xl sm:text-2xl font-bold text-slate-800 leading-relaxed font-serif">
                  „{currentVerse.text}“
                </p>
              </div>

              {/* Four reference options as clear colored buttons */}
              <div className="space-y-3">
                <div className="text-xs font-bold text-slate-400 uppercase">
                  Vyber správný biblický odkaz:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {quizOptions.map((opt) => {
                    const isSelected = selectedQuizReference === opt.reference;
                    
                    let btnStyle = "bg-white hover:bg-purple-50 text-slate-700 border-2 border-slate-200 shadow-[0_3px_0_0_#cbd5e1]";
                    if (isSelected && !isEvaluated) {
                      btnStyle = "bg-purple-100 text-purple-900 border-2 border-purple-500 shadow-[0_3px_0_0_#a855f7] ring-2 ring-purple-400";
                    }

                    if (isEvaluated) {
                      if (opt.isCorrect) {
                        btnStyle = "bg-emerald-100 text-emerald-900 border-2 border-emerald-500 font-black";
                      } else if (isSelected && !opt.isCorrect) {
                        btnStyle = "bg-rose-100 text-rose-900 border-2 border-rose-500 font-black";
                      } else {
                        btnStyle = "bg-slate-100 text-slate-400 border-2 border-slate-200 opacity-60";
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        disabled={isEvaluated || hasNoHearts}
                        onClick={() => handleSelectQuizReference(opt.reference)}
                        className={`p-4 rounded-2xl text-center font-bold text-base transition flex items-center justify-center gap-2 ${btnStyle}`}
                      >
                        <span>{opt.reference}</span>
                        {isEvaluated && opt.isCorrect && (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        )}
                        {isEvaluated && isSelected && !opt.isCorrect && (
                          <X className="w-5 h-5 text-rose-600 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Evaluation Result Banner */}
          {isEvaluated && (
            <div className={`p-5 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in zoom-in duration-200 ${
              isCorrectResult 
                ? "bg-emerald-50 border-emerald-200 text-emerald-900" 
                : "bg-rose-50 border-rose-200 text-rose-900"
            }`}>
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white ${
                  isCorrectResult ? "bg-emerald-500 shadow-[0_3px_0_0_#388E3C]" : "bg-rose-500 shadow-[0_3px_0_0_#C62828]"
                }`}>
                  {isCorrectResult ? <Check className="w-6 h-6 stroke-[3]" /> : <X className="w-6 h-6 stroke-[3]" />}
                </div>
                <div>
                  <h4 className="font-black text-base">
                    {isCorrectResult ? "Správně! Výborná práce!" : "Chyba! Zkus to příště lépe."}
                  </h4>
                  <p className="text-xs opacity-90 mt-0.5">
                    Správná reference: <span className="font-bold underline">{currentVerse.reference}</span>
                    {gameMode !== "quiz" && ` („${currentVerse.text}“)`}
                  </p>
                </div>
              </div>

              <button
                onClick={handleNextVerse}
                disabled={hasNoHearts}
                className={`font-black px-6 py-3 rounded-xl text-white shadow transition text-sm flex items-center gap-2 shrink-0 ${
                  isCorrectResult 
                    ? "bg-[#58CC02] hover:bg-[#46a302] shadow-[0_3px_0_0_#388E3C]" 
                    : "bg-slate-800 hover:bg-slate-900 shadow-[0_3px_0_0_#0f172a]"
                }`}
              >
                Pokračovat <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Action Check Button */}
          {!isEvaluated && (
            <div className="flex justify-between items-center pt-2">
              <button
                onClick={() => setSessionStarted(false)}
                className="text-sm font-bold text-slate-500 hover:text-slate-800"
              >
                Změnit herní režim
              </button>
              <button
                onClick={handleCheckAnswer}
                disabled={
                  isEvaluated || 
                  hasNoHearts || 
                  (gameMode === "order" && selectedWords.length === 0) ||
                  (gameMode === "blanks" && Object.keys(userAnswers).length === 0) ||
                  (gameMode === "quiz" && !selectedQuizReference)
                }
                className={`font-black px-8 py-3.5 rounded-2xl text-white text-sm transition flex items-center gap-2 ${
                  (!isEvaluated && !hasNoHearts && (
                    (gameMode === "order" && selectedWords.length > 0) ||
                    (gameMode === "blanks" && Object.keys(userAnswers).length > 0) ||
                    (gameMode === "quiz" && selectedQuizReference !== null)
                  ))
                    ? "bg-[#58CC02] hover:bg-[#46a302] shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1"
                    : "bg-slate-200 text-slate-400 cursor-not-allowed"
                }`}
              >
                Zkontrolovat <CheckCircle2 className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
