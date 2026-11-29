/**
 * Deterministic deadline resolution. The model never does date maths itself:
 * it hands the words people used ("by Friday") to the resolve_date tool.
 * All dates are handled in UTC as plain calendar days.
 */

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

export interface ResolvedDate {
  date: string; // YYYY-MM-DD
  weekday: string; // e.g. "Friday"
}

const DAY_MS = 86_400_000;

export function parseIsoDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCMonth() === Number(m[2]) - 1 ? d : null;
}

export function toIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * DAY_MS);
}

function describe(d: Date): ResolvedDate {
  const name = WEEKDAYS[d.getUTCDay()] ?? "";
  return { date: toIso(d), weekday: name.charAt(0).toUpperCase() + name.slice(1) };
}

/** Next occurrence of a weekday strictly after `from`. */
function nextWeekday(from: Date, weekday: number): Date {
  const diff = (weekday - from.getUTCDay() + 7) % 7 || 7;
  return addDays(from, diff);
}

/** Monday of the calendar week after `from` (weeks start on Monday). */
function mondayOfNextWeek(from: Date): Date {
  const daysSinceMonday = (from.getUTCDay() + 6) % 7;
  return addDays(from, 7 - daysSinceMonday);
}

/**
 * Turn a spoken deadline into a calendar date, relative to the meeting date.
 * Returns null when the phrase isn't understood (the agent is told to leave the date empty).
 */
export function resolveDeadline(phrase: string, meetingDate: string): ResolvedDate | null {
  const base = parseIsoDate(meetingDate);
  if (!base) return null;
  const p = phrase
    .toLowerCase()
    .replace(/[.,!?]/g, " ")
    .replace(/^\s*(by|before|on|until|no later than)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();

  const iso = parseIsoDate(p);
  if (iso) return describe(iso);

  if (["today", "tonight", "eod", "end of day", "end of the day"].includes(p)) return describe(base);
  if (p === "tomorrow") return describe(addDays(base, 1));
  if (["eow", "end of week", "end of the week", "this week"].includes(p)) {
    const friday = (5 - base.getUTCDay() + 7) % 7;
    return describe(addDays(base, friday));
  }
  if (["eom", "end of month", "end of the month", "this month"].includes(p)) {
    return describe(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)));
  }
  if (p === "next week") return describe(mondayOfNextWeek(base));

  const inN = /^in (\d{1,3}) (day|days|week|weeks)$/.exec(p);
  if (inN) {
    const n = Number(inN[1]);
    return describe(addDays(base, inN[2]!.startsWith("week") ? n * 7 : n));
  }

  const wd = /^(this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/.exec(p);
  if (wd) {
    const target = WEEKDAYS.indexOf(wd[2]!);
    if (wd[1] === "next ") {
      // "next Tuesday" = the Tuesday in the following calendar week.
      const monday = mondayOfNextWeek(base);
      return describe(addDays(monday, (target + 6) % 7));
    }
    return describe(nextWeekday(base, target));
  }

  const md = /^([a-z]+)\.? (\d{1,2})(?:st|nd|rd|th)?$/.exec(p) ?? /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]+)$/.exec(p);
  if (md) {
    const [monthWord, dayStr] = /^\d/.test(md[1]!) ? [md[2]!, md[1]!] : [md[1]!, md[2]!];
    const month = MONTHS.findIndex((m) => m.startsWith(monthWord.slice(0, 3)) && monthWord.length >= 3);
    const day = Number(dayStr);
    if (month >= 0 && day >= 1 && day <= 31) {
      let d = new Date(Date.UTC(base.getUTCFullYear(), month, day));
      if (d.getUTCMonth() !== month) return null;
      if (d < base) d = new Date(Date.UTC(base.getUTCFullYear() + 1, month, day));
      return describe(d);
    }
  }
  return null;
}
