import { segmentLabel, segmentPoints } from '@willy-pally/engine';
import type { Segment } from '@willy-pally/engine';

/** Short label for a dart: S20, D8, T20, 25, BULL, MISS (as in the checkout bar). */
export function dartLabel(segment: Segment): string {
  return segmentLabel(segment);
}

/** "Triple 20", "Double 8", "Bull"… for screen readers and tooltips. */
export function dartName(segment: Segment): string {
  switch (segment.ring) {
    case 'S':
      return `Single ${segment.sector}`;
    case 'D':
      return `Double ${segment.sector}`;
    case 'T':
      return `Triple ${segment.sector}`;
    case 'SB':
      return '25';
    case 'DB':
      return 'Bull';
    case 'MISS':
      return 'Daneben';
  }
}

export function dartPoints(segment: Segment): number {
  return segmentPoints(segment);
}

/** "vor 3 s", "vor 2 min", "noch keine Nachricht". */
export function relativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'noch keine Nachricht';
  const seconds = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return 'gerade eben';
  if (seconds < 60) return `vor ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `vor ${minutes} min`;
  return `vor ${Math.round(minutes / 60)} h`;
}

/** Compact player list from this many players on (PLAN.md §4). */
export const COMPACT_FROM = 9;
