import React, { useState } from "react";
import { useVersik } from "@/context/VersikContext";
import { Verse } from "@/types/versik";
import { DEFAULT_VERSES } from "@/data/defaultVerses";
import { selectIntelligentVerses } from "@/services/intelligentSelection";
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
  ListOrdered,
  Eye,
  Layers,
  Check
} from "lucide-react";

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

type GameModeType = "order" | "blanks" | "quiz" | "vanishing";

interface QueueItem {
  id: string; // unique queue item id
  verse: Verse;
  attemptsCount: number; // 0 for 1st attempt, 1 for 1st retry, 2 for 2nd retry
  currentMode: GameModeType;
  isRetry: boolean;
}

export function LearningScreen({
  setActiveTab,
  targetVerseId,
  onExitIndividual
}: {
  setActiveTab: (tab: string) => void;
  targetVerseId?: string | null;
  onExitIndividual?: () => void;
}) {
  const { verses, profile, recordPracticeResult, recordVanishingAssessment, refillHearts, isPersistenceBlocked } = useVersik();
  
  // Lesson configuration state
  const [lessonLengthChoice, setLessonLengthChoice] = useState<5 | 10 | null>(null);
  const [sessionStarted, setSessionStarted] = useState(false);
  const [sessionFinished, setSessionFinished] = useState(false);

  // Queue state for adaptive learning
  const [verseQueue, setVerseQueue] = useState<QueueItem[]>([]);
  const [currentQueueItem, setCurrentQueueItem] = useState<QueueItem | null>(null);

  // Individual initialization ref
  const initializedIndividualRef = React.useRef<string | null>(null);
  const individualHasErrorRef = React.useRef<boolean>(false);

  React.useEffect(() => {
    if (targetVerseId) {
      if (initializedIndividualRef.current !== targetVerseId) {
        const targetVerse = verses.find(v => v.id === targetVerseId);
        if (targetVerse) {
          initializedIndividualRef.current = targetVerseId;
          individualHasErrorRef.current = false;
          const queue: QueueItem[] = [
            { id: `ind-order-${targetVerse.id}`, verse: targetVerse, attemptsCount: 0, currentMode: "order", isRetry: false },
            { id: `ind-blanks-${targetVerse.id}`, verse: targetVerse, attemptsCount: 0, currentMode: "blanks", isRetry: false },
            { id: `ind-quiz-${targetVerse.id}`, verse: targetVerse, attemptsCount: 0, currentMode: "quiz", isRetry: false },
            { id: `ind-vanishing-${targetVerse.id}`, verse: targetVerse, attemptsCount: 0, currentMode: "vanishing", isRetry: false }
          ];
          setVerseQueue(queue);
          setCurrentQueueItem(queue[0]);
          setInitialVersesCount(1);
          setSolvedVerseIds(new Set());
          setUnsolvedVerseIds(new Set());
          setTotalAttemptsCompleted(0);
          setSessionXpEarned(0);
          setSessionStarted(true);
          setSessionFinished(false);
        }
      }
    } else {
      initializedIndividualRef.current = null;
      individualHasErrorRef.current = false;
    }
  }, [targetVerseId, verses]);
  
  // Statistics tracking for summary
  const [initialVersesCount, setInitialVersesCount] = useState(0);
  const [solvedVerseIds, setSolvedVerseIds] = useState<Set<string>>(new Set());
  const [unsolvedVerseIds, setUnsolvedVerseIds] = useState<Set<string>>(new Set());
  const [totalAttemptsCompleted, setTotalAttemptsCompleted] = useState(0);
  const [sessionXpEarned, setSessionXpEarned] = useState(0);

  // --- Mode 1: Skládání slov state ---
  const [shuffledWords, setShuffledWords] = useState<WordItem[]>([]);
  const [selectedWords, setSelectedWords] = useState<WordItem[]>([]);

  // --- Mode 2: Doplňování chybějících slov state ---
  const [blankTokens, setBlankTokens] = useState<BlankToken[]>([]);
  const [missingOptions, setMissingOptions] = useState<MissingWordOption[]>([]);
  const [userAnswers, setUserAnswers] = useState<Record<number, string>>({});
  const [activeBlankIndex, setActiveBlankIndex] = useState<number | null>(null);

  // --- Mode 3: Kvíz biblických odkazů state ---
  const [quizOptions, setQuizOptions] = useState<QuizOption[]>([]);
  const [selectedQuizReference, setSelectedQuizReference] = useState<string | null>(null);

  // --- Mode 4: Mizející text state ---
  const [vanishingPhase, setVanishingPhase] = useState<1 | 2 | 3 | 4>(1);
  const [vanishingLevelIndex, setVanishingLevelIndex] = useState<number>(0);
  const [vanishingTokens, setVanishingTokens] = useState<{ id: string; word: string; isHidden: boolean }[]>([]);
  const [vanishingRating, setVanishingRating] = useState<number | null>(null);
  const [vanishingRecorded, setVanishingRecorded] = useState<boolean>(false);

  // Common evaluation state (for order, blanks, quiz)
  const [isEvaluated, setIsEvaluated] = useState(false);
  const [isCorrectResult, setIsCorrectResult] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const currentVerse = currentQueueItem?.verse || null;
  const gameMode = currentQueueItem?.currentMode || "order";

  // Check if hearts are depleted
  const hasNoHearts = profile.hearts <= 0;

  // Prepare puzzle based on mode and verse
  const preparePuzzleForQueueItem = (item: QueueItem) => {
    const verse = item.verse;
    const mode = item.currentMode;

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
      setSelectedQuizReference(null);

      const correctRef = verse.reference;
      const otherVerses = verses.filter(v => v.id !== verse.id);
      
      const shuffledOthers = [...otherVerses].sort(() => Math.random() - 0.5);
      const uniqueOtherRefs: string[] = [];
      for (const ov of shuffledOthers) {
        if (ov.reference !== correctRef && !uniqueOtherRefs.includes(ov.reference)) {
          uniqueOtherRefs.push(ov.reference);
        }
      }

      if (uniqueOtherRefs.length < 3) {
        const fallbackRefs = DEFAULT_VERSES
          .map(v => v.reference)
          .filter(ref => ref !== correctRef && !uniqueOtherRefs.includes(ref));
        const shuffledFallback = [...fallbackRefs].sort(() => Math.random() - 0.5);
        for (const ref of shuffledFallback) {
          if (!uniqueOtherRefs.includes(ref)) {
            uniqueOtherRefs.push(ref);
          }
          if (uniqueOtherRefs.length >= 3) break;
        }
      }

      const selectedDistractors = uniqueOtherRefs.slice(0, 3);

      const optionsArray: QuizOption[] = [
        { id: `opt-correct-${Math.random()}`, reference: correctRef, isCorrect: true },
        ...selectedDistractors.map((ref, i) => ({
          id: `opt-other-${i}-${Math.random()}`,
          reference: ref,
          isCorrect: false
        }))
      ];

      const shuffledQuizOpts = optionsArray.sort(() => Math.random() - 0.5);
      setQuizOptions(shuffledQuizOpts);
    } else if (mode === "vanishing") {
      setVanishingPhase(1);
      setVanishingLevelIndex(0);
      setVanishingRating(null);
      setVanishingRecorded(false);
      prepareVanishingLevels(verse, 0);
    }
  };

  const prepareVanishingLevels = (verse: Verse, levelIdx: number) => {
    const rawTokens = verse.text.replace(/[„“”«»]/g, "").trim().split(/\s+/);
    const totalWords = rawTokens.length;
    
    const percentages = [0.25, 0.50, 0.75];
    const targetPct = percentages[levelIdx] || 0.25;
    let countToHide = Math.round(totalWords * targetPct);
    if (countToHide < 1 && totalWords > 0) countToHide = 1;
    if (countToHide >= totalWords) countToHide = Math.max(1, totalWords - 1);

    const hiddenIndices = new Set<number>();
    while (hiddenIndices.size < countToHide && hiddenIndices.size < totalWords) {
      const randIdx = Math.floor(Math.random() * totalWords);
      hiddenIndices.add(randIdx);
    }

    const tokens = rawTokens.map((word, idx) => ({
      id: `v-token-${idx}`,
      word,
      isHidden: hiddenIndices.has(idx)
    }));
    setVanishingTokens(tokens);
  };

  // Start lesson with 5 or 10 verses selected intelligently
  const handleStartSessionWithLength = (length: 5 | 10) => {
    setLessonLengthChoice(length);
    const selected = selectIntelligentVerses(verses, length);
    if (selected.length === 0) return;

    setInitialVersesCount(selected.length);
    setSolvedVerseIds(new Set());
    setUnsolvedVerseIds(new Set());
    setTotalAttemptsCompleted(0);
    setSessionXpEarned(0);

    const allModes: GameModeType[] = ["order", "blanks", "quiz", "vanishing"];

    const initialQueue: QueueItem[] = selected.map((verse, index) => {
      const randomMode = allModes[Math.floor(Math.random() * allModes.length)];
      return {
        id: `q-item-${verse.id}-${index}`,
        verse,
        attemptsCount: 0,
        currentMode: randomMode,
        isRetry: false
      };
    });

    setVerseQueue(initialQueue);
    setCurrentQueueItem(initialQueue[0]);
    setSessionFinished(false);
    setSessionStarted(true);

    preparePuzzleForQueueItem(initialQueue[0]);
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

  // Mode 4 handlers
  const handleVanishingNextLevelOrPhase = () => {
    if (vanishingPhase === 1) {
      setVanishingPhase(2);
      setVanishingLevelIndex(0);
      if (currentVerse) prepareVanishingLevels(currentVerse, 0);
    } else if (vanishingPhase === 2) {
      if (vanishingLevelIndex < 2) {
        const nextLvl = vanishingLevelIndex + 1;
        setVanishingLevelIndex(nextLvl);
        if (currentVerse) prepareVanishingLevels(currentVerse, nextLvl);
      } else {
        setVanishingPhase(3);
      }
    } else if (vanishingPhase === 3) {
      setVanishingPhase(4);
    }
  };

  // Handle vanishing assessment (score 1 = incorrect/unsolved, 2-4 = correct)
  const handleVanishingSelectRating = (ratingScore: number, xpValue: number) => {
    if (vanishingRecorded || !currentVerse || !currentQueueItem) return;
    setVanishingRating(ratingScore);
    setVanishingRecorded(true);

    const isSuccess = ratingScore > 1;
    setTotalAttemptsCompleted(prev => prev + 1);

    const result = recordVanishingAssessment(currentVerse.id, ratingScore, xpValue);
    if (isSuccess) {
      setSessionXpEarned(prev => prev + result.xpEarned);
      if (!targetVerseId) {
        setSolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
      }
    } else {
      if (targetVerseId) {
        individualHasErrorRef.current = true;
      } else {
        setUnsolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
        const nextAttemptsCount = currentQueueItem.attemptsCount + 1;
        if (nextAttemptsCount <= 2) {
          const retryModes: GameModeType[] = ["blanks", "vanishing"];
          const nextMode = retryModes[Math.floor(Math.random() * retryModes.length)];

          const retryItem: QueueItem = {
            id: `retry-${currentVerse.id}-${Date.now()}`,
            verse: currentVerse,
            attemptsCount: nextAttemptsCount,
            currentMode: nextMode,
            isRetry: true
          };

          // Add retry to the end of queue without premature removal of current item
          setVerseQueue(prev => [...prev, retryItem]);
        }
      }
    }
  };

  // Advance queue after vanishing assessment
  const handleVanishingAdvanceQueue = () => {
    const remaining = verseQueue.slice(1);
    setVerseQueue(remaining);

    if (remaining.length > 0) {
      setCurrentQueueItem(remaining[0]);
      preparePuzzleForQueueItem(remaining[0]);
    } else {
      if (targetVerseId && currentVerse) {
        if (individualHasErrorRef.current) {
          setUnsolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
          setSolvedVerseIds(prev => {
            const copy = new Set(prev);
            copy.delete(currentVerse.id);
            return copy;
          });
        } else {
          setSolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
          setUnsolvedVerseIds(prev => {
            const copy = new Set(prev);
            copy.delete(currentVerse.id);
            return copy;
          });
        }
      }
      setSessionFinished(true);
    }
  };

  // Check answer for standard modes (order, blanks, quiz)
  const handleCheckAnswer = () => {
    if (!currentVerse || !currentQueueItem || isEvaluated || profile.hearts <= 0) return;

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
    setTotalAttemptsCompleted(prev => prev + 1);

    const result = recordPracticeResult(currentVerse.id, correct, undefined, gameMode);
    if (correct) {
      setSessionXpEarned(prev => prev + result.xpEarned);
      if (!targetVerseId) {
        setSolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
      }
    } else {
      if (targetVerseId) {
        individualHasErrorRef.current = true;
      } else {
        setUnsolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
        const nextAttemptsCount = currentQueueItem.attemptsCount + 1;
        if (nextAttemptsCount <= 2) {
          const retryModes: GameModeType[] = ["blanks", "vanishing"];
          const nextMode = retryModes[Math.floor(Math.random() * retryModes.length)];

          const retryItem: QueueItem = {
            id: `retry-${currentVerse.id}-${Date.now()}`,
            verse: currentVerse,
            attemptsCount: nextAttemptsCount,
            currentMode: nextMode,
            isRetry: true
          };

          // Add retry to the end of queue without premature removal of current item
          setVerseQueue(prev => [...prev, retryItem]);
        }
      }
    }
  };

  // Advance queue after standard evaluation result banner
  const handleNextVerseInQueue = () => {
    if (profile.hearts <= 0) return;

    const remaining = verseQueue.slice(1);
    setVerseQueue(remaining);

    if (remaining.length > 0) {
      setCurrentQueueItem(remaining[0]);
      preparePuzzleForQueueItem(remaining[0]);
    } else {
      if (targetVerseId && currentVerse) {
        if (individualHasErrorRef.current) {
          setUnsolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
          setSolvedVerseIds(prev => {
            const copy = new Set(prev);
            copy.delete(currentVerse.id);
            return copy;
          });
        } else {
          setSolvedVerseIds(prev => new Set(prev).add(currentVerse.id));
          setUnsolvedVerseIds(prev => {
            const copy = new Set(prev);
            copy.delete(currentVerse.id);
            return copy;
          });
        }
      }
      setSessionFinished(true);
    }
  };

  // If hearts are depleted while in session, show the hearts replenishment screen
  if (sessionStarted && hasNoHearts && !sessionFinished && gameMode !== "vanishing") {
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
              Pro pokračování v procvičování v tomto režimu musíš nejprve doplnit svá srdíčka. Srdíčka se ti automaticky plní nebo je můžeš doplnit hned teď.
            </p>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              onClick={() => {
                if (targetVerseId && onExitIndividual) {
                  onExitIndividual();
                } else {
                  refillHearts(5);
                }
              }}
              className="w-full sm:w-auto bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm flex items-center justify-center gap-2"
            >
              <Heart className="w-4 h-4 fill-white" /> {targetVerseId ? "Zpět do knihovny" : "Doplnit srdíčka"}
            </button>
            <button
              onClick={() => {
                if (targetVerseId && onExitIndividual) {
                  onExitIndividual();
                } else {
                  setSessionStarted(false);
                  setLessonLengthChoice(null);
                }
              }}
              className="w-full sm:w-auto bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3.5 rounded-2xl text-sm transition"
            >
              Ukončit lekci
            </button>
          </div>
        </div>
      </div>
    );
  }

  // STEP 1: Choose lesson length (5 or 10 verses) in Duolingo style when session has not started yet
  if (!sessionStarted) {
    const totalAvailable = verses.length;

    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-2xl mx-auto">
        <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-100 shadow-sm text-center space-y-6">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-2xl mx-auto flex items-center justify-center border-2 border-emerald-200 shadow-inner">
            <Sparkles className="w-8 h-8" />
          </div>

          <div className="space-y-3">
            <span className="bg-emerald-100 text-emerald-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Adaptivní lekce • Veršík
            </span>
            <h1 className="text-3xl font-black text-slate-800 tracking-tight">
              Zvol délku lekce
            </h1>
            <p className="text-slate-500 max-w-md mx-auto text-sm">
              Aplikace automaticky vybere nejvhodnější verše z tvé knihovny ({totalAvailable} dostupných) a namixuje pro tebe pestré herní úkoly.
            </p>
          </div>

          {totalAvailable > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* 5 veršů – rychlá lekce */}
              <button
                onClick={() => handleStartSessionWithLength(5)}
                className="p-6 rounded-3xl text-left flex flex-col justify-between group bg-white hover:bg-emerald-50/60 border-2 border-slate-200 hover:border-emerald-400 shadow-[0_4px_0_0_#e2e8f0] hover:shadow-[0_4px_0_0_#34d399] transform active:translate-y-1 transition space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="bg-emerald-100 text-emerald-800 font-black px-3 py-1 rounded-xl text-xs">
                    Rychlá lekce
                  </span>
                  <span className="text-2xl font-black text-slate-800">5 veršů</span>
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  Ideální pro rychlé procvičení během dne a udržení denní série.
                </p>
                <div className="text-xs font-bold text-emerald-600 flex items-center gap-1 group-hover:translate-x-1 transition">
                  Zahájit lekci <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              {/* 10 veršů – dlouhá lekce */}
              <button
                onClick={() => handleStartSessionWithLength(10)}
                className="p-6 rounded-3xl text-left flex flex-col justify-between group bg-white hover:bg-blue-50/60 border-2 border-slate-200 hover:border-blue-400 shadow-[0_4px_0_0_#e2e8f0] hover:shadow-[0_4px_0_0_#60a5fa] transform active:translate-y-1 transition space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="bg-blue-100 text-blue-800 font-black px-3 py-1 rounded-xl text-xs">
                    Intenzivní lekce
                  </span>
                  <span className="text-2xl font-black text-slate-800">10 veršů</span>
                </div>
                <p className="text-xs text-slate-500 font-medium">
                  Důkladné procvičení většího množství veršů pro hlubší zapamatování.
                </p>
                <div className="text-xs font-bold text-blue-600 flex items-center gap-1 group-hover:translate-x-1 transition">
                  Zahájit lekci <ArrowRight className="w-3.5 h-3.5" />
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

  // If session is finished (Comprehensive adaptive lesson summary)
  if (sessionFinished) {
    const solvedCount = solvedVerseIds.size;
    const unsolvedCount = unsolvedVerseIds.size;

    return (
      <div className="space-y-8 pb-20 md:pb-8 max-w-2xl mx-auto">
        <div className="bg-white p-8 sm:p-12 rounded-3xl border border-slate-100 shadow-sm text-center space-y-6">
          <div className="w-20 h-20 bg-yellow-50 text-yellow-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-yellow-200 shadow-inner">
            <Award className="w-10 h-10" />
          </div>

          <div className="space-y-2">
            <span className="bg-yellow-100 text-yellow-800 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-wider inline-block">
              Adaptivní lekce dokončena • {lessonLengthChoice} vybraných veršů
            </span>
            <h2 className="text-3xl font-black text-slate-800">Skvělá práce!</h2>
            <p className="text-slate-500">Úspěšně jsi dokončil adaptivní lekci veršů.</p>
          </div>

          {/* Detailed summary statistics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-lg mx-auto py-2">
            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Vybráno</span>
              <div className="text-xl font-black text-slate-800 mt-1">
                {initialVersesCount}
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Zvládnuto</span>
              <div className="text-xl font-black text-emerald-600 mt-1">
                {solvedCount}
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Nezvládnuto</span>
              <div className="text-xl font-black text-rose-600 mt-1">
                {unsolvedCount}
              </div>
            </div>

            <div className="bg-slate-50 p-3 rounded-2xl border border-slate-100 text-center">
              <span className="text-[10px] text-slate-400 font-bold uppercase">Získáno XP</span>
              <div className="text-xl font-black text-yellow-600 mt-1 flex items-center justify-center gap-0.5">
                <Zap className="w-4 h-4 fill-yellow-500" /> +{sessionXpEarned}
              </div>
            </div>
          </div>

          <div className="text-xs text-slate-400 font-medium">
            Celkem dokončených úloh včetně opakování: <span className="font-bold text-slate-700">{totalAttemptsCompleted}</span>
          </div>

          {/* List of unsolved verses to practice again */}
          {unsolvedCount > 0 && (
            <div className="space-y-2 text-left">
              <h3 className="text-xs font-bold text-slate-400 uppercase px-1">Verše vhodné k procvičení</h3>
              <div className="bg-rose-50/50 rounded-2xl p-4 border border-rose-100 space-y-2 max-h-48 overflow-y-auto">
                {verses
                  .filter(v => unsolvedVerseIds.has(v.id))
                  .map(v => (
                    <div key={v.id} className="flex items-center justify-between bg-white p-3 rounded-xl border border-rose-200/70 text-xs">
                      <div>
                        <span className="font-bold text-slate-800">{v.reference}</span>
                        <span className="text-slate-400 ml-2 truncate max-w-[200px] inline-block align-bottom">„{v.text}“</span>
                      </div>
                      <span className="bg-rose-100 text-rose-800 font-black px-2 py-0.5 rounded-lg shrink-0">
                        Nezvládnuto
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
            {!targetVerseId && (
              <button
                onClick={() => { setSessionStarted(false); setLessonLengthChoice(null); }}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold px-6 py-3.5 rounded-2xl text-sm transition flex items-center gap-2"
              >
                <RotateCcw className="w-4 h-4" /> Další lekce
              </button>
            )}
            <button
              onClick={() => {
                if (targetVerseId && onExitIndividual) {
                  onExitIndividual();
                } else {
                  setActiveTab("domu");
                }
              }}
              className="bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm flex items-center gap-2"
            >
              {targetVerseId ? "Zpět do knihovny" : "Zpět domů"} <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const modeBadgeText = gameMode === "order" 
    ? "Skládání slov" 
    : gameMode === "blanks" 
    ? "Doplňování slov" 
    : gameMode === "quiz" 
    ? "Kvíz odkazů" 
    : "Mizející text";

  return (
    <div className="space-y-6 pb-20 md:pb-8 max-w-3xl mx-auto">
      {/* Top Header / Progress in adaptive queue */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-100 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                if (targetVerseId && onExitIndividual) {
                  onExitIndividual();
                } else {
                  setSessionStarted(false);
                  setLessonLengthChoice(null);
                }
              }}
              className="text-slate-400 hover:text-slate-700 font-bold text-sm px-3 py-1.5 rounded-xl bg-slate-50"
            >
              Ukončit
            </button>
            <span className="text-xs font-black bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
              {modeBadgeText}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 font-black text-rose-500 bg-rose-50 px-3 py-1 rounded-xl border border-rose-200 text-sm">
              <Heart className="w-4 h-4 fill-rose-500" /> {profile.hearts}/{profile.maxHearts}
            </div>
            <div className="flex items-center gap-1 font-black text-yellow-600 bg-yellow-50 px-3 py-1 rounded-xl border border-yellow-200 text-sm">
              <Zap className="w-4 h-4 fill-yellow-500" /> {profile.xp}
            </div>
          </div>
        </div>

        {/* Horizontal colored progress bar */}
        {(() => {
          const total = initialVersesCount > 0 ? initialVersesCount : 1;
          const greenCount = solvedVerseIds.size;
          
          // Count unique verses in queue that are currently marked as retry (attemptsCount > 0) and not yet solved
          const retryVerseIds = new Set<string>();
          verseQueue.forEach(item => {
            if (item.attemptsCount > 0 && !solvedVerseIds.has(item.verse.id) && !unsolvedVerseIds.has(item.verse.id)) {
              retryVerseIds.add(item.verse.id);
            }
          });
          const yellowCount = Math.min(
            new Set([
                  ...unsolvedVerseIds,
                  ...retryVerseIds,
                ]).size,
              total - greenCount
          );
          
          const greyCount = Math.max(0, total - greenCount - yellowCount);

          const greenPct = (greenCount / total) * 100;
          const yellowPct = (yellowCount / total) * 100;
          const greyPct = (greyCount / total) * 100;

          return (
            <div className="space-y-1.5 pt-1">
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden flex shadow-inner">
                {greenPct > 0 && (
                  <div
                    style={{ width: `${greenPct}%` }}
                    className="bg-[#58CC02] transition-all duration-300 h-full"
                    title={`Zvládnuté verše: ${greenCount}`}
                  />
                )}
                {yellowPct > 0 && (
                  <div
                    style={{ width: `${yellowPct}%` }}
                    className="bg-[#FFC800] transition-all duration-300 h-full"
                    title={`Verše čekající na opakování: ${yellowCount}`}
                  />
                )}
                {greyPct > 0 && (
                  <div
                    style={{ width: `${greyPct}%` }}
                    className="bg-slate-200 transition-all duration-300 h-full"
                    title={`Nezpracované verše: ${greyCount}`}
                  />
                )}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Retry / Adaptive banner */}
      {currentQueueItem?.isRetry && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 animate-in fade-in">
          <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
          <span>Opakování — zkusíme to jednodušeji ({currentQueueItem.attemptsCount}. pokus)</span>
        </div>
      )}

      {/* Main Puzzle / Blanks / Quiz / Vanishing Card */}
      {currentVerse && (
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-100 shadow-sm space-y-6">
          <div className="space-y-2 text-center">
            {gameMode !== "quiz" && (
              <span className="bg-emerald-50 text-emerald-700 font-black px-3 py-1 rounded-full text-xs border border-emerald-200 inline-block">
                {currentVerse.reference} ({currentVerse.translation}) • Mistrovství: Úroveň {currentVerse.masteryLevel}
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
              {gameMode === "vanishing" && (
                vanishingPhase === 1 ? "1. Fáze: Přečti si verš" :
                vanishingPhase === 2 ? `2. Fáze: Mizící slova (${vanishingLevelIndex === 0 ? "25%" : vanishingLevelIndex === 1 ? "50%" : "75%"} skryto)` :
                vanishingPhase === 3 ? "3. Fáze: Vybav si verš" : "4. Fáze: Sebehodnocení"
              )}
            </h2>
            <p className="text-xs text-slate-400">
              {gameMode === "order" && "Kliknutím na slova v dolní části je přesuneš do věty."}
              {gameMode === "blanks" && "Klikni na prázdné místo a zvol správné slovo z nabídky."}
              {gameMode === "quiz" && "Přečti si verš níže a vyber správný biblický odkaz z možností."}
              {gameMode === "vanishing" && vanishingPhase === 1 && "Zapamatuj si celý biblický verš včetně odkazu."}
              {gameMode === "vanishing" && vanishingPhase === 2 && "Z verše postupně mizí slova. Můžeš si verš připomenout."}
              {gameMode === "vanishing" && vanishingPhase === 3 && "Zkus si celý verš vybavit zpaměti."}
              {gameMode === "vanishing" && vanishingPhase === 4 && "Ohodnoť, jak se ti podařilo verš vybavit."}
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
                {blankTokens.map((token) => {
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

              {/* Four reference options */}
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

          {/* GAME MODE 4: Mizející text (Vanishing text) */}
          {gameMode === "vanishing" && (
            <div className="space-y-6">
              {/* Progress Indicator of Vanishing Phases */}
              <div className="flex items-center justify-center gap-2 pb-2">
                {[
                  { phase: 1, label: "1. Přečíst" },
                  { phase: 2, label: "2. Mizení" },
                  { phase: 3, label: "3. Vybavit" },
                  { phase: 4, label: "4. Hodnocení" }
                ].map((item) => {
                  const isActive = vanishingPhase === item.phase;
                  const isPassed = vanishingPhase > item.phase;
                  return (
                    <div 
                      key={item.phase}
                      className={`px-3 py-1 rounded-full text-xs font-bold transition flex items-center gap-1 ${
                        isActive 
                          ? "bg-amber-500 text-white shadow-sm" 
                          : isPassed 
                          ? "bg-amber-100 text-amber-800" 
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      <span>{item.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Fáze 1: Přečti si verš */}
              {vanishingPhase === 1 && (
                <div className="p-8 bg-amber-50/60 border border-amber-200 rounded-3xl text-center space-y-4">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-700 bg-amber-100 px-3 py-1 rounded-full">
                    {currentVerse.reference}
                  </span>
                  <p className="text-2xl sm:text-3xl font-black text-slate-800 font-serif leading-relaxed">
                    „{currentVerse.text}“
                  </p>
                  <p className="text-xs text-slate-500 italic pt-2">
                    Přečti si verš v klidu a snaž se si jej zapamatovat.
                  </p>
                </div>
              )}

              {/* Fáze 2: Mizící slova */}
              {vanishingPhase === 2 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-500 px-1">
                    <span>Úroveň mizení: {vanishingLevelIndex === 0 ? "25% slov" : vanishingLevelIndex === 1 ? "50% slov" : "75% slov"}</span>
                    <span>Krok {vanishingLevelIndex + 1} ze 3</span>
                  </div>

                  <div className="p-6 sm:p-8 bg-slate-50 border border-slate-200 rounded-3xl flex flex-wrap gap-2.5 items-center justify-center text-lg leading-loose font-medium text-slate-800">
                    {vanishingTokens.map((tok) => {
                      if (tok.isHidden) {
                        return (
                          <span 
                            key={tok.id} 
                            className="px-3 py-1 bg-slate-200 text-slate-400 rounded-xl tracking-widest select-none font-mono"
                          >
                            ••••
                          </span>
                        );
                      }
                      return (
                        <span key={tok.id} className="text-slate-800 font-bold px-1">
                          {tok.word}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Fáze 3: Vybav si verš */}
              {vanishingPhase === 3 && (
                <div className="p-8 bg-slate-900 text-white rounded-3xl text-center space-y-4 shadow-inner">
                  <div className="w-12 h-12 bg-amber-500 text-white rounded-2xl mx-auto flex items-center justify-center font-black">
                    ?
                  </div>
                  <h3 className="text-xl font-black">Vybav si verš zpaměti</h3>
                  <p className="text-sm text-slate-300 max-w-md mx-auto font-serif tracking-wide">
                    {currentVerse.reference}
                  </p>
                  <p className="text-xs text-amber-400 font-medium pt-2">
                    Zkus si nahlas odříkat celý verš. Až budeš připraven, pokračuj na sebehodnocení.
                  </p>
                </div>
              )}

              {/* Fáze 4: Sebehodnocení */}
              {vanishingPhase === 4 && (
                <div className="space-y-6">
                  <div className="p-6 bg-amber-50/50 border border-amber-200 rounded-3xl text-center space-y-2">
                    <span className="text-xs font-bold text-amber-700 uppercase">Odpověď</span>
                    <h3 className="text-xl font-black text-slate-800">{currentVerse.reference}</h3>
                    <p className="text-base text-slate-600 font-serif">„{currentVerse.text}“</p>
                  </div>

                  <div className="space-y-3">
                    <div className="text-xs font-bold text-slate-400 uppercase text-center">
                      Jak se ti podařilo verš vybavit zpaměti?
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {[
                        { score: 1, xp: 0, title: "Vůbec jsem si nevzpomněl", desc: "0 XP", color: "border-rose-200 hover:bg-rose-50 text-rose-800" },
                        { score: 2, xp: 3, title: "Vzpomněl jsem si jen na část", desc: "+3 XP", color: "border-amber-200 hover:bg-amber-50 text-amber-800" },
                        { score: 3, xp: 7, title: "Většinu verše jsem si vybavil", desc: "+7 XP", color: "border-blue-200 hover:bg-blue-50 text-blue-800" },
                        { score: 4, xp: 10, title: "Zvládl jsem celý verš", desc: "+10 XP", color: "border-emerald-200 hover:bg-emerald-50 text-emerald-800" }
                      ].map((opt) => {
                        const isSelected = vanishingRating === opt.score;
                        return (
                          <button
                            key={opt.score}
                            disabled={vanishingRecorded}
                            onClick={() => handleVanishingSelectRating(opt.score, opt.xp)}
                            className={`p-4 rounded-2xl border-2 text-left transition flex flex-col justify-between gap-2 ${opt.color} ${
                              isSelected ? "ring-2 ring-offset-2 ring-amber-500 font-bold bg-white shadow-md" : "bg-white"
                            }`}
                          >
                            <div className="font-bold text-sm">{opt.title}</div>
                            <div className="text-xs font-black opacity-75">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {vanishingRecorded && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 p-4 rounded-2xl text-center space-y-2 animate-in fade-in">
                      <div className="font-black text-base flex items-center justify-center gap-1">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" /> Výsledek byl zaznamenán!
                      </div>
                      <p className="text-xs text-slate-600">Bodové ohodnocení bylo přičteno do tvého profilu.</p>
                      <button
                        onClick={handleVanishingAdvanceQueue}
                        className="mt-2 bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-6 py-3 rounded-xl text-sm shadow inline-flex items-center gap-2"
                      >
                        Pokračovat <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Navigation buttons for Vanishing mode */}
              {vanishingPhase < 4 && (
                <div className="flex justify-between items-center pt-2">
                  <button
                    onClick={() => {
                      if (targetVerseId && onExitIndividual) {
                        onExitIndividual();
                      } else {
                        setSessionStarted(false);
                        setLessonLengthChoice(null);
                      }
                    }}
                    className="text-sm font-bold text-slate-500 hover:text-slate-800"
                  >
                    Ukončit režim
                  </button>
                  <button
                    onClick={handleVanishingNextLevelOrPhase}
                    className="bg-amber-500 hover:bg-amber-600 text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#b45309] transform active:translate-y-1 transition text-sm flex items-center gap-2"
                  >
                    {vanishingPhase === 1 ? "Začít mizet slova" :
                     vanishingPhase === 2 && vanishingLevelIndex < 2 ? "Zvýšit obtížnost (více mizení)" :
                     vanishingPhase === 2 ? "Vybavit zpaměti" : "Už si vzpomínám"} <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Evaluation Result Banner (for standard modes) */}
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
                    {isCorrectResult ? "Správně! Výborná práce!" : "Chyba! Verš zařadíme na konec k opakování."}
                  </h4>
                  <p className="text-xs opacity-90 mt-0.5">
                    Správná reference: <span className="font-bold underline">{currentVerse.reference}</span>
                    {gameMode !== "quiz" && ` („${currentVerse.text}“)`}
                  </p>
                </div>
              </div>

              <button
                onClick={handleNextVerseInQueue}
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

          {/* Action Check Button (for standard modes) */}
          {!isEvaluated && gameMode !== "vanishing" && (
            <div className="flex justify-between items-center pt-2">
              <button
                onClick={() => { setSessionStarted(false); setLessonLengthChoice(null); }}
                className="text-sm font-bold text-slate-500 hover:text-slate-800"
              >
                Ukončit lekci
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
