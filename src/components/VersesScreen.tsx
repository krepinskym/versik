import React, { useState, useMemo, useRef, useEffect } from "react";
import { useVersik } from "@/context/VersikContext";
import { Verse } from "@/types/versik";
import { 
  Bookmark, 
  Search, 
  Plus, 
  Filter, 
  Award, 
  Download, 
  Upload, 
  Trash2, 
  Edit3, 
  CheckCircle2, 
  X, 
  AlertTriangle, 
  BookOpen, 
  Sparkles, 
  RefreshCw,
  Flame,
  Check,
  Volume2,
  Square
} from "lucide-react";
import { Button } from "@/components/ui/button";

export function VersesScreen({
  onStartIndividualPractice
}: {
  onStartIndividualPractice?: (verseId: string) => void;
}) {
  const {
    verses,
    addVerse,
    updateVerse,
    deleteVerse,
    exportToCsv,
    importFromCsv,
    resetToDefaults,
    isPersistenceBlocked
  } = useVersik();

  // Search & Filters state
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedMastery, setSelectedMastery] = useState<string>("all");

  // Dialog / Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingVerse, setEditingVerse] = useState<Verse | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Form states for Add / Edit
  const [formData, setFormData] = useState({
    reference: "",
    text: "",
    translation: "ČEP",
    category: "Obecné"
  });
  const [formError, setFormError] = useState("");

  // CSV Import feedback
  const [importMessage, setImportMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Text-to-Speech (TTS) states & Refs
  const [speakingVerseId, setSpeakingVerseId] = useState<string | null>(null);
  const [ttsSupported, setTtsSupported] = useState<boolean>(true);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setTtsSupported(false);
    }
    
    // Cleanup on unmount: stop speech synthesis when leaving library screen
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const formatReferenceForSpeech = (ref: string): string => {
    let spoken = ref.trim();

    // Replace ordinal abbreviations like "1.", "2.", "3." at start with full words
    spoken = spoken
      .replace(/^1\.\s*/, "První ")
      .replace(/^2\.\s*/, "Druhý ")
      .replace(/^3\.\s*/, "Třetí ");

    // Handle book name, chapter and verse(s), e.g., "Jan 3:16", "Žalm 23:1", "1. Korintským 13:4"
    // Pattern matches: [Book] [Chapter]:[Verse(s)] or [Book] [Chapter]:[Verse]-[Verse]
    const match = spoken.match(/^(.+?)\s+(\d+):(\d+(?:-\d+)?)$/);
    if (match) {
      const book = match[1];
      const chapter = match[2];
      const versePart = match[3];
      return `${book}, kapitola ${chapter}, verš ${versePart}`;
    }

    // Fallback replacement for any remaining colon if pattern didn't match perfectly
    spoken = spoken.replace(/:(\d+)/g, ", verš $1");

    return spoken;
  };

  
const numberToCzech = (num: number): string => {
  const numbers: Record<number, string> = {
    0: "nula",
    1: "jedna",
    2: "dva",
    3: "tři",
    4: "čtyři",
    5: "pět",
    6: "šest",
    7: "sedm",
    8: "osm",
    9: "devět",
    10: "deset",
    11: "jedenáct",
    12: "dvanáct",
    13: "třináct",
    14: "čtrnáct",
    15: "patnáct",
    16: "šestnáct",
    17: "sedmnáct",
    18: "osmnáct",
    19: "devatenáct",
    20: "dvacet",
    30: "třicet",
    40: "čtyřicet",
    50: "padesát",
    60: "šedesát",
    70: "sedmdesát",
    80: "osmdesát",
    90: "devadesát",
    100: "sto",
  };

  if (numbers[num]) return numbers[num];

  if (num > 20 && num < 100) {
    const tens = Math.floor(num / 10) * 10;
    const units = num % 10;
    return `${numbers[tens]} ${numbers[units]}`;
  }

  return String(num);
};

const handleSpeakVerse = (verse: Verse) => {
  if (!ttsSupported || !("speechSynthesis" in window)) return;

  if (speakingVerseId === verse.id) {
    window.speechSynthesis.cancel();
    setSpeakingVerseId(null);
    return;
  }

  window.speechSynthesis.cancel();

  const spokenReference = verse.reference
    .replace(/^(\d+)\.\s*/, (_, number) => {
      const ordinals: Record<string, string> = {
        "1": "První",
        "2": "Druhý",
        "3": "Třetí",
      };
      return `${ordinals[number] ?? number} `;
    })
    .replace(/(\d+),\s*(\d+)/g, (_, chapter, verseNumber) => {
      return `${numberToCzech(Number(chapter))}, ${numberToCzech(Number(verseNumber))}`;
    });

  const fullText = `${spokenReference}. ${verse.text}`;
  const utterance = new SpeechSynthesisUtterance(fullText);

  utterance.lang = "cs-CZ";
  utterance.rate = 1;

  const voices = window.speechSynthesis.getVoices();
  const czechVoice = voices.find(v => v.lang.toLowerCase().startsWith("cs"));

  if (czechVoice) {
    utterance.voice = czechVoice;
  }

  utterance.onstart = () => {
    setSpeakingVerseId(verse.id);
  };

  utterance.onend = () => {
    setSpeakingVerseId(null);
  };

  utterance.onerror = () => {
    setSpeakingVerseId(null);
  };

  window.speechSynthesis.speak(utterance);
};

const handleStopSpeech = () => {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  setSpeakingVerseId(null);
};


  // Extract unique categories from verses
  const categories = useMemo(() => {
    const set = new Set<string>();
    verses.forEach(v => {
      if (v.category) set.add(v.category);
    });
    return Array.from(set).sort();
  }, [verses]);

  // Filtered verses
  const filteredVerses = useMemo(() => {
    return verses.filter(v => {
      const matchesSearch = 
        searchQuery.trim() === "" ||
        v.reference.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.text.toLowerCase().includes(searchQuery.toLowerCase()) ||
        v.category.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesCategory = selectedCategory === "all" || v.category === selectedCategory;
      const matchesMastery = selectedMastery === "all" || v.masteryLevel.toString() === selectedMastery;

      return matchesSearch && matchesCategory && matchesMastery;
    });
  }, [verses, searchQuery, selectedCategory, selectedMastery]);

  // Stats calculation
  const totalCount = verses.length;
  const masteredCount = verses.filter(v => v.masteryLevel >= 5).length;
  const inProgressCount = verses.filter(v => v.masteryLevel > 1 && v.masteryLevel < 5).length;
  const beginnerCount = verses.filter(v => v.masteryLevel === 1).length;

  // Handle opening Add Modal
  const handleOpenAdd = () => {
    if (isPersistenceBlocked) return;
    setFormData({ reference: "", text: "", translation: "ČEP", category: "Obecné" });
    setFormError("");
    setEditingVerse(null);
    setIsAddModalOpen(true);
  };

  // Handle opening Edit Modal
  const handleOpenEdit = (verse: Verse) => {
    if (isPersistenceBlocked) return;
    setEditingVerse(verse);
    setFormData({
      reference: verse.reference,
      text: verse.text,
      translation: verse.translation || "ČEP",
      category: verse.category || "Obecné"
    });
    setFormError("");
    setIsAddModalOpen(true);
  };

  // Save Verse (Add or Edit)
  const handleSaveVerse = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPersistenceBlocked) return;
    if (!formData.reference.trim() || !formData.text.trim()) {
      setFormError("Biblický odkaz i text verše jsou povinné.");
      return;
    }

    if (editingVerse) {
      updateVerse(editingVerse.id, {
        reference: formData.reference.trim(),
        text: formData.text.trim(),
        translation: formData.translation.trim(),
        category: formData.category.trim(),
      });
      setIsAddModalOpen(false);
      setEditingVerse(null);
    } else {
      const newVerse = addVerse({
        reference: formData.reference.trim(),
        text: formData.text.trim(),
        translation: formData.translation.trim(),
        category: formData.category.trim(),
      });
      if (newVerse) {
        setIsAddModalOpen(false);
        setEditingVerse(null);
      } else {
        setFormError("Ukládání verše selhalo kvůli problému s persistencí.");
      }
    }
  };

  // Export CSV download
  const handleExport = () => {
    const csvString = exportToCsv();
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `versik_export_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Trigger file input for CSV import
  const handleFileTrigger = () => {
    if (isPersistenceBlocked) return;
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  // Handle CSV file upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isPersistenceBlocked) return;
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      if (isPersistenceBlocked) return;
      const content = event.target?.result as string;
      if (content) {
        const result = importFromCsv(content);
        if (result.added > 0) {
          setImportMessage({
            type: "success",
            text: `Úspěšně importováno ${result.added} veršů.`
          });
        } else {
          setImportMessage({
            type: "error",
            text: `Import se zdařil s chybami: ${result.errors.join(", ")}`
          });
        }
        setTimeout(() => setImportMessage(null), 6000);
      }
    };
    reader.readAsText(file, "UTF-8");
    // Reset input
    e.target.value = "";
  };

  return (
    <div className="space-y-8 pb-20 md:pb-8">
      {/* Hidden file input for CSV import */}
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileChange} 
        accept=".csv,text/csv" 
        className="hidden" 
      />

      {/* Header & Main Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight flex items-center gap-2">
            <Bookmark className="w-7 h-7 text-emerald-500" /> Moje verše
          </h1>
          <p className="text-sm text-slate-500">Spravujte svou knihovnu biblických veršů k memorování</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {speakingVerseId && (
            <button
              onClick={handleStopSpeech}
              className="flex items-center gap-2 px-4 py-2.5 bg-rose-100 hover:bg-rose-200 text-rose-700 font-bold rounded-2xl text-sm transition animate-pulse"
            >
              <Square className="w-4 h-4 fill-rose-600 text-rose-600" /> Zastavit čtení
            </button>
          )}

          <button
            onClick={handleExport}
            title="Exportovat do CSV"
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-sm transition"
          >
            <Download className="w-4 h-4 text-slate-600" /> Export CSV
          </button>

          <button
            onClick={handleFileTrigger}
            disabled={isPersistenceBlocked}
            title="Importovat z CSV"
            className={`flex items-center gap-2 px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-sm transition ${isPersistenceBlocked ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            <Upload className="w-4 h-4 text-slate-600" /> Import CSV
          </button>

          <button
            onClick={handleOpenAdd}
            disabled={isPersistenceBlocked}
            className={`flex items-center gap-2 bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-6 py-3 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm ${isPersistenceBlocked ? "opacity-50 cursor-not-allowed shadow-none" : ""}`}
          >
            <Plus className="w-5 h-5 stroke-[3]" /> Přidat verš
          </button>
        </div>
      </div>

      {/* Persistence Blocked Warning Banner */}
      {isPersistenceBlocked && (
        <div className="p-4 rounded-2xl flex items-center justify-between border bg-rose-50 border-rose-200 text-rose-800">
          <div className="flex items-center gap-3 font-medium text-sm">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <span>Ukládání dat selhalo. Změny knihovny veršů jsou dočasně zablokovány, aby nedošlo ke ztrátě dat.</span>
          </div>
        </div>
      )}

      {/* Import Notification Banner */}
      {importMessage && (
        <div className={`p-4 rounded-2xl flex items-center justify-between border ${
          importMessage.type === "success" 
            ? "bg-emerald-50 border-emerald-200 text-emerald-800" 
            : "bg-rose-50 border-rose-200 text-rose-800"
        }`}>
          <div className="flex items-center gap-3 font-medium text-sm">
            {importMessage.type === "success" ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-rose-600" />}
            <span>{importMessage.text}</span>
          </div>
          <button onClick={() => setImportMessage(null)} className="text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Statistics Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Celkem veršů</span>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-3xl font-black text-slate-800">{totalCount}</span>
            <BookOpen className="w-5 h-5 text-emerald-500" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Zvládnuté (5/5)</span>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-3xl font-black text-emerald-600">{masteredCount}</span>
            <Award className="w-5 h-5 text-emerald-500" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Procvičované (2-4)</span>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-3xl font-black text-blue-600">{inProgressCount}</span>
            <Sparkles className="w-5 h-5 text-blue-500" />
          </div>
        </div>

        <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Začátečníci (1)</span>
          <div className="flex items-baseline justify-between mt-2">
            <span className="text-3xl font-black text-amber-600">{beginnerCount}</span>
            <Bookmark className="w-5 h-5 text-amber-500" />
          </div>
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
          {/* Search Input */}
          <div className="relative w-full md:w-96">
            <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-400" />
            <input
              type="text"
              placeholder="Hledat odkaz, text nebo kategorii..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm focus:outline-none focus:border-emerald-500 font-medium"
            />
            {searchQuery && (
              <button 
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            {/* Category Filter */}
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-700 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Všechny kategorie ({categories.length})</option>
              {categories.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>

            {/* Mastery Filter */}
            <select
              value={selectedMastery}
              onChange={(e) => setSelectedMastery(e.target.value)}
              className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-bold text-slate-700 focus:outline-none focus:border-emerald-500"
            >
              <option value="all">Všechny úrovně mistrovství</option>
              <option value="1">Úroveň 1 (Začátečník)</option>
              <option value="2">Úroveň 2</option>
              <option value="3">Úroveň 3</option>
              <option value="4">Úroveň 4</option>
              <option value="5">Úroveň 5 (Mistr)</option>
            </select>

            {(searchQuery || selectedCategory !== "all" || selectedMastery !== "all") && (
              <button
                onClick={() => {
                  setSearchQuery("");
                  setSelectedCategory("all");
                  setSelectedMastery("all");
                }}
                className="text-xs font-bold text-rose-500 hover:text-rose-700 px-3 py-2 bg-rose-50 rounded-xl"
              >
                Zrušit filtry
              </button>
            )}
          </div>
        </div>

        <div className="flex justify-between items-center text-xs font-bold text-slate-400 pt-2 border-t border-slate-100">
          <span>Zobrazeno {filteredVerses.length} z {totalCount} veršů</span>
        </div>
      </div>

      {/* Verses Grid / List */}
      {filteredVerses.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredVerses.map((verse) => {
            // Determine mastery color badge
            let masteryColor = "bg-amber-100 text-amber-800 border-amber-300";
            if (verse.masteryLevel >= 5) masteryColor = "bg-emerald-100 text-emerald-800 border-emerald-300";
            else if (verse.masteryLevel >= 3) masteryColor = "bg-blue-100 text-blue-800 border-blue-300";

            const isPlaying = speakingVerseId === verse.id;

            return (
              <div 
                key={verse.id} 
                className={`bg-white p-6 rounded-3xl border shadow-sm flex flex-col justify-between relative group transition ${
                  isPlaying ? "border-emerald-400 ring-2 ring-emerald-400/20 bg-emerald-50/20" : "border-slate-100 hover:shadow-md"
                }`}
              >
                <div className="space-y-4">
                  {/* Top row: Reference & Category */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xl font-black text-slate-800">{verse.reference}</span>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs bg-slate-100 text-slate-600 font-bold px-2.5 py-0.5 rounded-lg">
                          {verse.translation}
                        </span>
                        <span className="text-xs bg-emerald-50 text-emerald-700 font-bold px-2.5 py-0.5 rounded-lg border border-emerald-200">
                          {verse.category}
                        </span>
                      </div>
                    </div>

                    {/* Mastery Level Badge */}
                    <div className={`px-3 py-1 rounded-xl text-xs font-black border ${masteryColor} flex items-center gap-1 shrink-0`}>
                      <Award className="w-3.5 h-3.5" />
                      <span>Úroveň {verse.masteryLevel}/5</span>
                    </div>
                  </div>

                  {/* Verse Text */}
                  <p className="text-slate-700 font-medium leading-relaxed italic">
                    „{verse.text}“
                  </p>
                </div>

                {/* Bottom row: Stats & Action buttons */}
                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-emerald-600 font-bold" title="Správně">
                      <CheckCircle2 className="w-4 h-4" /> {verse.correctCount}x
                    </span>
                    <span className="flex items-center gap-1 text-rose-500 font-bold" title="Chybně">
                      <X className="w-4 h-4" /> {verse.mistakesCount}x
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Individual practice button */}
                    <button
                      onClick={() => onStartIndividualPractice?.(verse.id)}
                      disabled={isPersistenceBlocked}
                      title="Procvičit tento verš"
                      className={`p-2.5 rounded-xl transition flex items-center gap-1.5 font-bold text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-700 ${
                        isPersistenceBlocked ? "opacity-50 cursor-not-allowed" : ""
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Procvičit</span>
                    </button>

                    {/* TTS Play / Stop Button */}
                    <button
                      onClick={() => handleSpeakVerse(verse)}
                      disabled={!ttsSupported}
                      title={!ttsSupported ? "Prohlížeč nepodporuje předčítání" : isPlaying ? "Zastavit čtení" : "Předčíst verš"}
                      className={`p-2.5 rounded-xl transition flex items-center gap-1.5 font-bold text-xs ${
                        !ttsSupported 
                          ? "bg-slate-100 text-slate-300 cursor-not-allowed" 
                          : isPlaying 
                            ? "bg-emerald-500 text-white animate-pulse shadow-md" 
                            : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                      }`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="w-4 h-4 fill-white" />
                          <span>Čtu...</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => handleOpenEdit(verse)}
                      title="Upravit verš"
                      className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-xl transition"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => {
                        if (isPersistenceBlocked) return;
                        setDeletingId(verse.id);
                      }}
                      disabled={isPersistenceBlocked}
                      title="Smazat verš"
                      className={`p-2 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl transition ${isPersistenceBlocked ? "opacity-55 cursor-not-allowed" : ""}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div className="bg-white p-12 rounded-3xl border border-slate-100 shadow-sm text-center max-w-lg mx-auto space-y-6">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl mx-auto flex items-center justify-center border-2 border-emerald-200">
            <Bookmark className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <h3 className="text-2xl font-black text-slate-800">Žádné verše nenalezeny</h3>
            <p className="text-slate-500 text-sm">
              {searchQuery || selectedCategory !== "all" || selectedMastery !== "all"
                ? "Zkus upravit vyhledávací dotaz nebo filtr."
                : "Zatím nemáš v knihovně žádné biblické verše. Přidej svůj první verš k memorování!"}
            </p>
          </div>
          <button
            onClick={handleOpenAdd}
            className="bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-8 py-3.5 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm inline-flex items-center gap-2"
          >
            <Plus className="w-5 h-5 stroke-[3]" /> Přidat první verš
          </button>
        </div>
      )}

      {/* Add / Edit Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg p-6 sm:p-8 rounded-3xl shadow-2xl space-y-6 animate-in fade-in zoom-in duration-200">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-black text-slate-800">
                {editingVerse ? "Upravit biblický verš" : "Přidat nový biblický verš"}
              </h3>
              <button 
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 p-3 rounded-xl text-sm font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSaveVerse} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Biblický odkaz * (např. Jan 3:16)
                </label>
                <input
                  type="text"
                  required
                  placeholder="např. Římanům 8:28"
                  value={formData.reference}
                  onChange={(e) => setFormData({ ...formData, reference: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                  Text verše *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="Napište znění biblického verše..."
                  value={formData.text}
                  onChange={(e) => setFormData({ ...formData, text: e.target.value })}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:outline-none focus:border-emerald-500 resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Překlad Bible
                  </label>
                  <input
                    type="text"
                    placeholder="např. ČEP, B21, CEP"
                    value={formData.translation}
                    onChange={(e) => setFormData({ ...formData, translation: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                    Kategorie
                  </label>
                  <input
                    type="text"
                    placeholder="např. Láska, Útěcha, Víra"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-medium focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-sm transition"
                >
                  Zrušit
                </button>
                <button
                  type="submit"
                  disabled={isPersistenceBlocked}
                  className={`bg-[#58CC02] hover:bg-[#46a302] text-white font-black px-6 py-3 rounded-2xl shadow-[0_4px_0_0_#388E3C] transform active:translate-y-1 transition text-sm ${isPersistenceBlocked ? "opacity-50 cursor-not-allowed shadow-none" : ""}`}
                >
                  {editingVerse ? "Uložit změny" : "Přidat verš"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {deletingId && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md p-6 sm:p-8 rounded-3xl shadow-2xl space-y-6 text-center animate-in fade-in zoom-in duration-200">
            <div className="w-14 h-14 bg-rose-50 text-rose-500 rounded-3xl mx-auto flex items-center justify-center border-2 border-rose-200">
              <Trash2 className="w-7 h-7" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-black text-slate-800">Smazat tento verš?</h3>
              <p className="text-slate-500 text-sm">
                Tato akce je nevratná. Verš bude trvale odstraněn z vaší knihovny.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                onClick={() => setDeletingId(null)}
                className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-2xl text-sm transition"
              >
                Zrušit
              </button>
              <button
                onClick={() => {
                  if (isPersistenceBlocked) return;
                  if (deletingId) {
                    deleteVerse(deletingId);
                    setDeletingId(null);
                  }
                }}
                disabled={isPersistenceBlocked}
                className={`bg-[#FF4B4B] hover:bg-[#e03e3e] text-white font-black px-6 py-3 rounded-2xl shadow-[0_4px_0_0_#c72c2c] transform active:translate-y-1 transition text-sm ${isPersistenceBlocked ? "opacity-50 cursor-not-allowed shadow-none" : ""}`}
              >
                Smazat verš
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
