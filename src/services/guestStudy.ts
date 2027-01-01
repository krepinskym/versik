import { DEFAULT_VERSES } from '@/data/defaultVerses';
import { emptySnapshot, eventSchema, project, verseSchema, type Event } from '@/lib/versik';

export const studyKey = (userId?: string) => `versik:v3:${userId ?? 'guest'}:`;

export function guestBase() {
  return { ...emptySnapshot(), verses: DEFAULT_VERSES.map(verse => verseSchema.parse({ ...verse, createdAt: '2000-01-01T00:00:00.000Z' })) };
}

export function pendingStudyEvents(key: string): Event[] {
  const events: Event[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const entry = localStorage.key(i);
    if (!entry?.startsWith(`${key}event:`)) continue;
    try {
      const parsed = eventSchema.safeParse(JSON.parse(localStorage.getItem(entry) ?? 'null'));
      if (parsed.success) events.push(parsed.data);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return events;
}

export function loadGuestStudy() {
  const key = studyKey();
  const events = pendingStudyEvents(key);
  const markerKey = `${key}base`;
  let marker = localStorage.getItem(markerKey);
  if (marker === null) {
    // Existing guest libraries were built on an empty base. Keep their content unchanged.
    marker = events.length ? 'empty' : 'catalog';
    localStorage.setItem(markerKey, marker);
  }
  return { base: marker === 'empty' ? emptySnapshot() : guestBase(), events };
}

export function readGuestStudy() {
  const { base, events } = loadGuestStudy();
  return project(base, events);
}
