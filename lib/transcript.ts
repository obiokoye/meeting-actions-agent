export interface Line {
  speaker: string;
  text: string;
}

// Matches "Amaka: hi", "[00:12] Amaka: hi", "00:12 Amaka Obi: hi", "Amaka (00:12): hi".
const LINE = /^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*)?([A-Z][A-Za-z.'-]*(?: [A-Z][A-Za-z.'-]*){0,2})\s*(?:\(\d{1,2}:\d{2}(?::\d{2})?\))?\s*:\s+(.+)$/;

export function parseLines(transcript: string): Line[] {
  return transcript
    .split(/\r?\n/)
    .map((raw) => LINE.exec(raw))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ speaker: m[1]!.trim(), text: m[2]!.trim() }));
}

/** Unique speakers in order of first appearance. */
export function listSpeakers(transcript: string): string[] {
  return [...new Set(parseLines(transcript).map((l) => l.speaker))];
}

export function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** True if `quote` appears in the transcript (ignoring case and whitespace). */
export function quoteIsInTranscript(quote: string, transcript: string): boolean {
  const q = normalise(quote);
  return q.length >= 8 && normalise(transcript).includes(q);
}
