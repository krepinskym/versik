import { formatReferenceForSpeech } from './bibleSpeech';
import type { Verse } from './versik';

type ReadableVerse = Pick<Verse, 'id' | 'reference' | 'text'>;

export function createVerseReader(
  synth: Pick<SpeechSynthesis, 'getVoices' | 'cancel' | 'speak'>,
  makeUtterance: (text: string) => SpeechSynthesisUtterance,
  onChange: (id: string | null) => void,
  onError: (message: string) => void,
) {
  let current: { id: string; utterance?: SpeechSynthesisUtterance } | null = null;

  function stop() {
    if (!current) return;
    current = null;
    synth.cancel();
    onChange(null);
  }

  function toggle(verse: ReadableVerse) {
    const wasReading = current?.id === verse.id;
    stop();
    if (wasReading) return;

    const voices = synth.getVoices();
    const voice = voices.filter(v => /^cs(?:[-_]|$)/i.test(v.lang)).sort((a, b) => score(b) - score(a))[0];
    if (!voice) {
      onError(voices.length ? 'Český hlas není dostupný. Přidejte češtinu v nastavení hlasového výstupu zařízení nebo zkuste jiný prohlížeč.' : 'Prohlížeč zatím nenabízí žádné hlasy. Zkuste čtení znovu nebo zkontrolujte nastavení hlasového výstupu zařízení.');
      return;
    }

    const reference = formatReferenceForSpeech(verse.reference);
    const text = `${reference.replace(/[.!?]+$/, '')}. ${verse.text}`;
    // Short utterances avoid browser limits; prefer a sentence boundary, then a word boundary.
    const chunks = text.match(/.{1,180}[.!?…](?=\s|$)|.{1,180}(?=\s|$)|\S+/gs) ?? [];
    const job: NonNullable<typeof current> = { id: verse.id };
    current = job;
    onChange(verse.id);

    function speak(index: number) {
      if (current !== job) return;
      if (index === chunks.length) {
        current = null;
        onChange(null);
        return;
      }
      const utterance = makeUtterance(chunks[index].trim());
      job.utterance = utterance;
      utterance.lang = 'cs-CZ';
      utterance.voice = voice!;
      utterance.rate = 0.95;
      utterance.onend = () => { if (job.utterance === utterance) speak(index + 1); };
      utterance.onerror = () => {
        if (current !== job || job.utterance !== utterance) return;
        stop();
        onError('Předčítání se nepodařilo. Zkuste to znovu.');
      };
      synth.speak(utterance);
    }
    speak(0);
  }

  return { toggle, stop };
}

function score(voice: SpeechSynthesisVoice) {
  return (/natural|neural|premium|enhanced/i.test(voice.name) ? 4 : 0) + (/^cs[-_]cz$/i.test(voice.lang) ? 2 : 0) + Number(voice.default);
}
