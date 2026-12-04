import type { Segment } from '@willy-pally/engine';

/**
 * What Willy Pally takes from the messages of the Autodarts cloud (message bus `play.ws.autodarts.com`).
 *
 * The shapes below follow what the open-source ioBroker adapter reads (board events, board state,
 * match state with `turns[].throws`). They are NOT yet checked against a real board: the parser is
 * deliberately forgiving and everything it does not understand is ignored. The raw messages are
 * kept in `source_log` so the first evening at the board can confirm or correct this file.
 */
export type AutodartsMessage =
  | { type: 'throw'; id: string; segment: Segment }
  | { type: 'takeout-started' }
  | { type: 'takeout-finished' }
  | { type: 'match-started'; matchId: string }
  | { type: 'match-ended'; matchId: string }
  | { type: 'ignored' };

type Dict = Record<string, unknown>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One Autodarts throw (`segment: { name, number, bed, multiplier }`) as a board segment. */
export function segmentOf(raw: unknown): Segment | null {
  if (!isDict(raw)) return null;
  const seg = isDict(raw.segment) ? raw.segment : raw;
  const number = typeof seg.number === 'number' ? seg.number : null;
  const multiplier = typeof seg.multiplier === 'number' ? seg.multiplier : null;
  const bed = typeof seg.bed === 'string' ? seg.bed.toLowerCase() : '';
  const name = typeof seg.name === 'string' ? seg.name.toUpperCase() : '';

  if (bed === 'outside' || name === 'M' || name === 'MISS' || number === 0) {
    return { sector: 0, ring: 'MISS' };
  }
  if (number === 25 || name === '25' || name === 'BULL' || name === 'SB' || name === 'DB') {
    const double = multiplier === 2 || bed.includes('double') || name === 'BULL' || name === 'DB';
    return { sector: 25, ring: double ? 'DB' : 'SB' };
  }
  if (number !== null && number >= 1 && number <= 20) {
    const ring =
      multiplier === 3 || bed.includes('triple') || name.startsWith('T')
        ? 'T'
        : multiplier === 2 || bed.includes('double') || name.startsWith('D')
          ? 'D'
          : 'S';
    return { sector: number, ring };
  }
  // Only the short name ("T20", "D8", "S5", "25", "Bull") is known.
  const match = /^([SDT])(\d{1,2})$/.exec(name);
  if (match) {
    const sector = Number(match[2]);
    if (sector >= 1 && sector <= 20) return { sector, ring: match[1] as 'S' | 'D' | 'T' };
  }
  return null;
}

function throwId(raw: Dict, index: number, scope: string): string {
  if (typeof raw.id === 'string' || typeof raw.id === 'number') return `${scope}:${String(raw.id)}`;
  const at = typeof raw.createdAt === 'string' ? raw.createdAt : '';
  return `${scope}:${at}:${index}`;
}

function throwsIn(list: unknown, scope: string): AutodartsMessage[] {
  if (!Array.isArray(list)) return [];
  const result: AutodartsMessage[] = [];
  list.forEach((entry, index) => {
    if (!isDict(entry)) return;
    const segment = segmentOf(entry);
    if (segment) result.push({ type: 'throw', id: throwId(entry, index, scope), segment });
  });
  return result;
}

function takeoutOf(text: unknown): AutodartsMessage | null {
  if (typeof text !== 'string') return null;
  const lower = text.toLowerCase();
  if (!lower.includes('takeout')) return null;
  if (lower.includes('finish') || lower.includes('end')) return { type: 'takeout-finished' };
  if (lower.includes('start')) return { type: 'takeout-started' };
  return null;
}

/** Turns one bus message (already JSON-decoded) into what the game needs. */
export function parseAutodartsMessage(raw: unknown): AutodartsMessage[] {
  if (!isDict(raw)) return [];
  const topic = typeof raw.topic === 'string' ? raw.topic : '';
  const channel = typeof raw.channel === 'string' ? raw.channel : '';
  const data = isDict(raw.data) ? raw.data : null;
  if (!data) return [];

  if (topic.endsWith('.matches')) {
    const event = typeof data.event === 'string' ? data.event.toLowerCase() : '';
    const matchId =
      typeof data.id === 'string' ? data.id : typeof data.matchId === 'string' ? data.matchId : '';
    if (!matchId) return [];
    if (event === 'start') return [{ type: 'match-started', matchId }];
    if (event === 'finish' || event === 'delete') return [{ type: 'match-ended', matchId }];
    return [];
  }

  if (topic.endsWith('.events')) {
    const takeout = takeoutOf(data.event);
    if (takeout) return [takeout];
    // Seen at a real board: { event: "Throw detected", throwNumber, throw: { coords, segment } }.
    const event = typeof data.event === 'string' ? data.event.toLowerCase() : '';
    if (event.includes('throw') && isDict(data.throw)) {
      const segment = segmentOf(data.throw);
      if (!segment) return [];
      const { x, y } = isDict(data.throw.coords) ? data.throw.coords : { x: '', y: '' };
      // No id comes with the message; the exact hit position tells one dart from the next.
      const id = `event:${String(data.throwNumber ?? '')}:${String(x)}:${String(y)}`;
      return [{ type: 'throw', id, segment }];
    }
    return [];
  }

  if (topic.endsWith('.state') && channel === 'autodarts.boards') {
    const messages: AutodartsMessage[] = [];
    const takeout = takeoutOf(data.event);
    messages.push(...throwsIn(data.throws, 'board'));
    if (takeout) messages.push(takeout);
    return messages;
  }

  if (channel === 'autodarts.matches' || topic.endsWith('.state')) {
    const turns = Array.isArray(data.turns) ? data.turns : [];
    const messages: AutodartsMessage[] = [];
    turns.forEach((turn, turnIndex) => {
      if (isDict(turn)) messages.push(...throwsIn(turn.throws, `turn${turnIndex}`));
    });
    return messages;
  }
  return [];
}
