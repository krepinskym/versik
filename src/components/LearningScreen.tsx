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
  Bookmark
} from "lucide-react";
import { Button } from "@/components/ui/button";

interface WordItem {
  id: string;
  word: string;
}

export function LearningScreen({ setActiveTab }: { setActiveTab: (tab: string) => void }) {
  const { verses, profile, recordPracticeResult, useHeart } = useVersik();

  // Active verse being practiced
  const [currentVerseIndex, setCurrentVerseIndex] = useState(0);
  
  // State for the active learning session
  const [sessionStarted, setSessionStarted] = useState(false);
  const [sessionFinished, setSessionFinished] = useState(false);
  const [sessionXpEarned, setSessionXpEarned] = useState(0);
  const [sessionCorrectCount, setSessionCorrectCount] = useState(0);

  // Puzzle state
  const [shuffledWords, setShuffledWords] = useState<WordItem[]>([]);
  const [selectedWords, setSelectedWords] = useState<WordItem[]>([]);
  const [isEvaluated, setIsEvaluated] = useState(false);
  const [isCorrectResult, setIsCorrectResult] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  // Select verses available for practice (must have at least 1 verse)
  const availableVerses = verses;

  // Current verse
  const currentVerse = availableVerses[currentVerseIndex] || null;

  // Initialize words for current verse
  const preparePuzzle = (verse: Verse) => {
    if (!verse || !verse.text) return;

    // Clean text or keep exact words
    // Split by whitespace
    const rawTokens = verse.text.replace(/[„“”«»]/g, "").trim().split(/\s+/);
    
    const items: WordItem[] = rawTokens.map((word, idx) => ({
      id: `w-${idx}-${Math.random().toString(36).substring(2, 6)}`,
      word
    }));

    // Shuffle items
    const shuffled = [...items].sort(() => Math.random() - 0.5);
    setShuffledWords(shuffled);
    setSelectedWords([]);
    setIsEvaluated(false);
    setIsCorrectResult(false);
    setErrorMessage("");
  };

  // Start practice session
  const handleStartSession = () => {
    if (availableVerses.length === 0) return;
    setCurrentVerseIndex(0);
    setSessionXpEarned(0);
    setSessionCorrectCount(0);
    setSessionFinished(false);
    setSessionStarted(true);
    preparePuzzle(availableVerses[0]);
  };

  // Move word from bank to selected area
  const handleSelectWord = (item: WordItem) => {
    if (isEvaluated) return;
    setShuffledWords(prev => prev.filter(w => w.id !== item.id));
    setSelectedWords(prev => [...prev, item]);
  };

  // Move word back from selected area to bank
  const handleDeselectWord = (item: WordItem) => {
    if (isEvaluated) return;
    setSelectedWords(prev => prev.filter(w => w.id !== item.id));
    setShuffledWords(prev => [...prev, item]);
  };

  // Check user's built sentence
  const handleCheckAnswer = () => {
    if (!currentVerse || selectedWords.length === 0) {
      setErrorMessage("Nejprve sestav větev z dostupných slov.");
      return;
    }

    setErrorMessage("");
    const userSentence = selectedWords.map(w => w.word).join(" ");
    
    // Normalize punctuation/spaces for comparison if needed, or compare exact tokens
    const originalClean = currentVerse.text.replace(/[„“”«»]/g, "").trim();
    const userClean = userSentence.trim();

    const correct = userClean === originalClean;
    setIsEvaluated(true);
    setIsCorrectResult(correct);

    // Record result in VersikContext
    const result = recordPracticeResult(currentVerse.id, correct);

    if (correct) {
      setSessionXpEarned(prev => prev + result.xpEarned);
      setSessionCorrectCount(prev => prev + 1);
    } else {
      // If incorrect, heart might be decreased
      if (result.heartsDecreased) {
        // heart decreased
      }
    }
  };

  // Move to next verse or finish
  const handleNextVerse = () => {
    const nextIdx = currentVerseIndex + 1;
    if (nextIdx < availableVerses.length) {
      setCurrentVerseIndex(nextIdx);
      preparePuzzle(availableVerses[nextIdx]);
    } else {
      setSessionFinished(true);
    }
  };

  // If session hasn't started and we have verses
  if (!sessionStarted) {
    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-3xl mx-auto">
        <div className="bg-white p-8 sm:p-10 rounded-3xl border border-slate-100 shadow-sm text-center space-y-6">
          <div className="w-20 h-20 bg-emerald-50 text-emerald-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
            <BookOpen className="w-10 h-10" />
          </div>

          <div className="space-y-3">
            <span className="bg-emerald-100 text-emerald-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Herní režim • Skládání veršů
            </span>
            <h1 className="text-3xl sm:text-4xl font-black text-slate-800 tracking-tight">
              Procvičování s paměťovou skládačkou
            </h1>
            <p className="text-slate-500 max-w-md mx-auto text-base">
              Skládej slova biblických veršů ve správném pořadí, procvičuj si paměť a získej cenná XP!
            </p>
          </div>

          {availableVerses.length > 0 ? (
            <div className="pt-4">
              <button
                onClick={handleStartSession}
                className="bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-10 py-4 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-lg inline-flex items-center gap-3"
              >
                <Sparkles className="w-6 h-6" /> Začít procvičovat ({availableVerses.length} veršů)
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
            <p className="text-slate-500">Úspěšně jsi dokončil dnešní procvičování veršů.</p>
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
              onClick={handleStartSession}
              className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3.5 rounded-2xl text-sm transition flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" /> Procvičit znovu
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
          <span className="text-sm font-bold text-slate-600">
            Verš {currentVerseIndex + 1} z {availableVerses.length}
          </span>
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

      {/* Puzzle Card */}
      {currentVerse && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            <span className="bg-emerald-50 text-emerald-700 font-black px-3 py-1 rounded-full text-xs border border-emerald-200 inline-block">
              {currentVerse.reference} ({currentVerse.translation})
            </span>
            <h2 className="text-xl sm:text-2xl font-black text-slate-800">
              Slož verš ve správném pořadí
            </h2>
            <p className="text-xs text-slate-400">
              Kliknutím na slova v dolní části je přesuneš do věty. Kliknutím ve větě je vrátíš zpět.
            </p>
          </div>

          {errorMessage && (
            <div className="bg-rose-50 text-rose-800 p-3 rounded-xl text-sm font-medium border border-rose-200 text-center">
              {errorMessage}
            </div>
          )}

          {/* Selected Words Area (Working Area) */}
          <div className="min-h-[100px] p-4 bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl flex flex-wrap gap-2 items-center content-start">
            {selectedWords.length > 0 ? (
              selectedWords.map((item) => (
                <button
                  key={item.id}
                  disabled={isEvaluated}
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
                disabled={isEvaluated}
                onClick={() => handleSelectWord(item)}
                className="bg-slate-100 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-300 text-slate-700 font-bold px-4 py-2.5 rounded-xl border-2 border-slate-200 shadow-[0_2px_0_0_#cbd5e1] transform active:translate-y-0.5 transition text-sm"
              >
                {item.word}
              </button>
            ))}
          </div>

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
                  {!isCorrectResult && (
                    <p className="text-xs opacity-80 mt-0.5">
                      Správné znění: „{currentVerse.text}“
                    </p>
                  )}
                </div>
              </div>

              <button
                onClick={handleNextVerse}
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
            <div className="flex justify-end pt-2">
              <button
                onClick={handleCheckAnswer}
                disabled={selectedWords.length === 0}
                className={`font-black px-8 py-3.5 rounded-2xl text-white text-sm transition flex items-center gap-2 ${
                  selectedWords.length > 0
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
