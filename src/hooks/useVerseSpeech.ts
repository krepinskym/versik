import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { createVerseReader } from '@/lib/verseReader';

type VerseReader = ReturnType<typeof createVerseReader>;

export function useVerseSpeech() {
  const [speakingVerseId, setSpeakingVerseId] = useState<string | null>(null);
  const reader = useRef<VerseReader | null>(null);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  useEffect(() => {
    if (!ttsSupported) return;
    const instance = createVerseReader(window.speechSynthesis, text => new SpeechSynthesisUtterance(text), setSpeakingVerseId, toast.error);
    reader.current = instance;
    // Some browsers only begin loading the voice list after the first call.
    window.speechSynthesis.getVoices();
    window.addEventListener('pagehide', instance.stop);
    return () => {
      window.removeEventListener('pagehide', instance.stop);
      reader.current = null;
      instance.stop();
    };
  }, [ttsSupported]);

  return {
    speakingVerseId,
    ttsSupported,
    handleSpeakVerse: (verse: Parameters<VerseReader['toggle']>[0]) => {
      if (reader.current) reader.current.toggle(verse);
      else toast.error('Tento prohlížeč nepodporuje hlasové čtení.');
    },
    handleStopSpeech: () => reader.current?.stop(),
  };
}
