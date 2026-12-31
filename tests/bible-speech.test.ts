import { describe, expect, it, vi } from 'vitest';
import { formatReferenceForSpeech } from '../src/lib/bibleSpeech';
import { createVerseReader } from '../src/lib/verseReader';

describe('české předčítání biblických odkazů', () => {
  it.each([
    ['Jan 3:16', 'Jan, kapitola tři, verš šestnáct'],
    ['Žalm 23:1', 'Žalm, kapitola dvacet tři, verš jedna'],
    ['1. Korintským 13:4', 'První Korintským, kapitola třináct, verš čtyři'],
    ['2. Timoteovi 2:15', 'Druhý Timoteovi, kapitola dva, verš patnáct'],
    ['3. Janova 1:2', 'Třetí Janova, kapitola jedna, verš dva'],
    ['Ž 119, 105', 'Žalm, kapitola sto devatenáct, verš sto pět'],
    ['2Sam 22.31', 'Druhá Samuelova, kapitola dvacet dva, verš třicet jedna'],
    ['1K 13,4–7.13', 'První Korintským, kapitola třináct, verše čtyři až sedm, třináct'],
    ['J 3:16–18,20', 'Jan, kapitola tři, verše šestnáct až osmnáct, dvacet'],
    ['Jan 3:36–4:2', 'Jan, kapitola tři, verš třicet šest, až kapitola čtyři, verš dva'],
    ['J 3,16; 4,2; Ř 8,28', 'Jan, kapitola tři, verš šestnáct; kapitola čtyři, verš dva; Římanům, kapitola osm, verš dvacet osm'],
  ])('převádí %s', (reference, expected) => expect(formatReferenceForSpeech(reference)).toBe(expected));
});

function voice(lang: string, name = lang): SpeechSynthesisVoice {
  return { lang, name, voiceURI: name, localService: true, default: false };
}

function fakeReader(voices = [voice('en-US'), voice('cs-CZ'), voice('cs-CZ', 'Czech Premium')]) {
  const spoken: SpeechSynthesisUtterance[] = [];
  const onChange = vi.fn(), onError = vi.fn(), cancel = vi.fn();
  const reader = createVerseReader({ getVoices: () => voices, cancel, speak: utterance => { spoken.push(utterance); } }, text => ({ text }) as SpeechSynthesisUtterance, onChange, onError);
  return {reader, spoken, onChange, onError, cancel};
}

const verse = {id: 'first', reference: 'Jan 3:16', text: 'Tak Bůh miloval svět.'};
const finish = (utterance: SpeechSynthesisUtterance) => utterance.onend?.(undefined as never);

describe('ovládání předčítání', () => {
  it('vybere český hlas, nejprve přečte odkaz a přehraje celý dlouhý text', () => {
    const {reader, spoken, onChange} = fakeReader();
    const text = 'Tak Bůh miloval svět. '.repeat(240).trim();
    reader.toggle({...verse, text});
    expect(spoken).toHaveLength(1);
    expect(onChange).toHaveBeenLastCalledWith('first');
    expect(spoken[0].lang).toBe('cs-CZ');
    expect(spoken[0].voice?.name).toBe('Czech Premium');
    for (let i = 0; i < spoken.length; i++) finish(spoken[i]);
    expect(spoken.length).toBeGreaterThan(1);
    expect(spoken.map(item => item.text).join(' ')).toBe(`Jan, kapitola tři, verš šestnáct. ${text}`);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('přepne na druhý verš, ignoruje opožděné události a druhým klikem zastaví', () => {
    const {reader, spoken, onChange, onError, cancel} = fakeReader();
    const other = {...verse, id: 'other'};
    reader.toggle(verse);
    reader.toggle(other);
    finish(spoken[0]);
    spoken[0].onerror?.(undefined as never);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith('other');
    expect(onError).not.toHaveBeenCalled();
    reader.toggle(other);
    finish(spoken[1]);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(spoken).toHaveLength(2);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('zruší přehrávání pokynem k ukončení obrazovky', () => {
    const {reader, spoken, onChange, cancel} = fakeReader();
    reader.toggle(verse);
    reader.stop();
    finish(spoken[0]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(spoken).toHaveLength(1);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('bez češtiny upozorní a nepoužije cizojazyčný hlas', () => {
    const {reader, spoken, onChange, onError} = fakeReader([voice('en-US')]);
    reader.toggle(verse);
    expect(spoken).toHaveLength(0);
    expect(onChange).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Český hlas není dostupný'));
  });

  it('po chybě vrátí tlačítko do klidového stavu', () => {
    const {reader, spoken, onChange, onError} = fakeReader();
    reader.toggle(verse);
    spoken[0].onerror?.(undefined as never);
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(onError).toHaveBeenCalledOnce();
  });
});
