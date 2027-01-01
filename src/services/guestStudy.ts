import { DEFAULT_VERSES } from '@/data/defaultVerses';
import { emptySnapshot, eventSchema, project, verseSchema, type Event } from '@/lib/versik';

export const studyKey = (userId?: string) => `versik:v3:${userId ?? 'guest'}:`;

export function guestBase() {
  return { ...emptySnapshot(), verses: DEFAULT_VERSES.map(verse => verseSchema.parse({ ...verse, createdAt: '2000-01-01T00:00:00.000Z' })) };
}

export function pendingStudyEvents(key: string): Event[] {
  try {
    const events: Event[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const entry = localStorage.key(i);
      if (!entry?.startsWith(`${key}event:`)) continue;
      try {
        const parsed = eventSchema.safeParse(JSON.parse(localStorage.getItem(entry) ?? 'null'));
        if (parsed.success) events.push(parsed.data);
      } catch {
        // Ignore one malformed event without hiding the rest of the library.
      }
    }
    return events;
  } catch {
    return [];
  }
}

export function loadGuestStudy() {
  const key = studyKey();
  try {
    const events = pendingStudyEvents(key);
    const markerKey = `${key}base`;
    const storedMarker = localStorage.getItem(markerKey);
    const marker = storedMarker === 'empty' || storedMarker === 'catalog'
      ? storedMarker
      : events.length ? 'empty' : 'catalog';
    if (storedMarker !== marker) localStorage.setItem(markerKey, marker);
    return { base: marker === 'empty' ? emptySnapshot() : guestBase(), events };
  } catch {
    return { base: guestBase(), events: [] };
  }
}

export function readGuestStudy() {
  const { base, events } = loadGuestStudy();
  try {
    return project(base, events);
  } catch {
    return project(guestBase(), []);
  }
}
