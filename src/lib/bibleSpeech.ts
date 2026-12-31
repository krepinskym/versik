const numbers = ['nula', 'jedna', 'dva', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět', 'deset', 'jedenáct', 'dvanáct', 'třináct', 'čtrnáct', 'patnáct', 'šestnáct', 'sedmnáct', 'osmnáct', 'devatenáct'];
const tens = ['', '', 'dvacet', 'třicet', 'čtyřicet', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát'];
const hundreds = ['', 'sto', 'dvě stě', 'tři sta', 'čtyři sta', 'pět set', 'šest set', 'sedm set', 'osm set', 'devět set'];

function numberToCzech(digits: string): string {
  const n = Number(digits);
  if (n < 20) return numbers[n];
  if (n < 100) return [tens[Math.floor(n / 10)], n % 10 ? numbers[n % 10] : ''].filter(Boolean).join(' ');
  if (n < 1000) return [hundreds[Math.floor(n / 100)], n % 100 ? numberToCzech(String(n % 100)) : ''].filter(Boolean).join(' ');
  return Array.from(digits, digit => numbers[Number(digit)]).join(' ');
}

const books: Record<string, string> = {
  gn: 'Genesis', ex: 'Exodus', lv: 'Leviticus', nu: 'Numeri', dt: 'Deuteronomium',
  joz: 'Jozue', sd: 'Soudců', rt: 'Rút', s: 'Samuelova', sam: 'Samuelova', kr: 'Královská', pa: 'Paralipomenon', par: 'Paralipomenon',
  ezd: 'Ezdráš', neh: 'Nehemjáš', est: 'Ester', jb: 'Jób', z: 'Žalm', zal: 'Žalm', prz: 'Přísloví', pr: 'Přísloví', kaz: 'Kazatel', pis: 'Píseň písní',
  iz: 'Izajáš', jr: 'Jeremjáš', pl: 'Pláč', ez: 'Ezechiel', da: 'Daniel', oz: 'Ozeáš', jl: 'Jóel', am: 'Ámos', abd: 'Abdijáš', jon: 'Jonáš', mi: 'Micheáš', na: 'Nahum', abk: 'Abakuk', sf: 'Sofonjáš', ag: 'Ageus', za: 'Zacharjáš', mal: 'Malachiáš',
  mt: 'Matouš', mk: 'Marek', l: 'Lukáš', lk: 'Lukáš', j: 'Jan', jn: 'Jan', sk: 'Skutky', r: 'Římanům', rim: 'Římanům',
  k: 'Korintským', kor: 'Korintským', ga: 'Galatským', gal: 'Galatským', ef: 'Efezským', fp: 'Filipským', flp: 'Filipským', ko: 'Koloským', kol: 'Koloským', te: 'Tesalonickým', tes: 'Tesalonickým', sol: 'Tesalonickým', tm: 'Timoteovi', tim: 'Timoteovi', tt: 'Titovi', tit: 'Titovi', fm: 'Filemonovi', flm: 'Filemonovi',
  zd: 'Židům', heb: 'Židům', jk: 'Jakub', jak: 'Jakub', p: 'Petrova', pt: 'Petrova', petr: 'Petrova', ju: 'Juda', jud: 'Juda', zj: 'Zjevení',
};

function spokenBook(book: string) {
  const prefix = book.match(/^([1-5])\.?\s*(?=\p{L})/u);
  const name = prefix ? book.slice(prefix[0].length) : book;
  const key = name.toLowerCase().normalize('NFD').replace(/\p{M}|[.\s]/gu, '');
  const expanded = prefix && ['j', 'jn', 'jan'].includes(key) ? 'Janova' : Object.prototype.hasOwnProperty.call(books, key) ? books[key] : name;
  if (!prefix) return expanded;
  const feminine = /(?:ova|ská)$/iu.test(expanded);
  const ordinals = ['', 'První', feminine ? 'Druhá' : 'Druhý', 'Třetí', feminine ? 'Čtvrtá' : 'Čtvrtý', feminine ? 'Pátá' : 'Pátý'];
  return `${ordinals[Number(prefix[1])]} ${expanded}`;
}

export function formatReferenceForSpeech(reference: string): string {
  const clean = reference.trim().normalize('NFC').replace(/\s+/g, ' ');
  // The first comma, colon or dot after the chapter separates it from the verses.
  const match = clean.match(/^([^;]*?\p{L}\.?)\s*(\d+)\s*([:,.]\s*\d.*)?$/u);
  if (!match) return spokenBook(clean);
  const [, book, chapter, rest] = match;
  const name = spokenBook(book);
  const section = `${name}, kapitola ${numberToCzech(chapter)}`;
  if (!rest) return section;

  const verses = rest.replace(/^[:.,]\s*/, '');
  const spoken = verses.split(/\s*;\s*/).filter(Boolean).map((part, index) => {
    if (index > 0 && /^(?:\d\.?\s*)?\p{L}/u.test(part)) return formatReferenceForSpeech(part);
    const otherChapter = index > 0 ? part.match(/^(\d+)\s*[:,.]\s*(.+)$/) : null;
    const text = otherChapter?.[2] ?? part;
    const sequence = text.replace(/\s*[-–—]\s*(\d+)\s*:\s*(\d+)/g, ', až kapitola $1, verš $2')
      .replace(/\s*[-–—]\s*/g, ' až ')
      .replace(/\s*[,.]\s*(?=\d)/g, ', ')
      .replace(/\d+/g, numberToCzech);
    const label = /[-–—]|[,.]\s*\d/.test(text) && !/[-–—]\s*\d+\s*:/.test(text) ? 'verše' : 'verš';
    return `${otherChapter ? `kapitola ${numberToCzech(otherChapter[1])}, ` : ''}${label} ${sequence}`;
  });
  return `${section}, ${spoken.join('; ')}`;
}
