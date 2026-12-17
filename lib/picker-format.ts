/**
 * Text helpers shared by DateInput, TimeInput and DateTimeInput.
 *
 * Every value is a plain string ("YYYY-MM-DD", "HH:mm", "YYYY-MM-DDTHH:mm") and is never run through a Date's time
 * zone, so a stored India date or time can not shift by a day or by 5:30 hours. The calendar needs a Date object only
 * for drawing; `parseIsoDate` / `toIsoDate` build it from the parts in local time and read the parts back the same way.
 */

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Placeholders for the three masks: # is one digit, the rest is fixed text. */
export const DATE_MASK = "##-##-####";
export const TIME_MASK = "##:##";
export const DATE_TIME_MASK = "##-##-#### ##:##";

/**
 * Keeps only digits and lays them into the mask. A fixed character (the dash or colon) is written only when another
 * digit follows it, so Backspace never gets stuck behind an automatic separator.
 */
export const maskDigits = (raw: string, mask: string): string => {
  const digits = raw.replace(/\D/g, "");
  let out = "";
  let i = 0;
  for (const ch of mask) {
    if (i >= digits.length) break;
    out += ch === "#" ? digits[i++] : ch;
  }
  return out;
};

const isRealDate = (y: number, m: number, d: number) => {
  const probe = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && y <= 2200 && probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
};

/** "YYYY-MM-DD" (or the date part of a date-time) to "DD-MM-YYYY"; "" when it is not a date. */
export const dateToText = (iso?: string | null): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
/** "DD-MM-YYYY" to "YYYY-MM-DD"; undefined while it is incomplete or not a real calendar date (31-02-2026). */
export const dateFromText = (text: string): string | undefined => {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(text);
  if (!m || !isRealDate(+m[3], +m[2], +m[1])) return undefined;
  return `${m[3]}-${m[2]}-${m[1]}`;
};

/** "HH:mm" (or the time part of a date-time) to "HH:mm"; "" when there is none. */
export const timeToText = (value?: string | null): string => /(\d{2}):(\d{2})$/.exec(value ?? "")?.[0] ?? "";
/** "HH:mm" typed text to a valid time (00:00 - 23:59) or undefined. */
export const timeFromText = (text: string): string | undefined => {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  return m && +m[1] < 24 && +m[2] < 60 ? text : undefined;
};

/** "YYYY-MM-DDTHH:mm" to "DD-MM-YYYY HH:mm". */
export const dateTimeToText = (value?: string | null): string => {
  const d = dateToText(value);
  const t = timeToText(value);
  return d && t ? `${d} ${t}` : d;
};
/** "DD-MM-YYYY HH:mm" to "YYYY-MM-DDTHH:mm"; undefined while incomplete or not real. */
export const dateTimeFromText = (text: string): string | undefined => {
  const m = /^(\d{2}-\d{2}-\d{4}) (\d{2}:\d{2})$/.exec(text);
  const d = m && dateFromText(m[1]);
  const t = m && timeFromText(m[2]);
  return d && t ? `${d}T${t}` : undefined;
};

/** A pasted ISO value ("2026-12-15" or "2026-12-15T14:30") is turned into the typed layout before masking. */
export const pastedToText = (raw: string, withTime: boolean): string => {
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(raw);
  if (!m) return raw;
  return `${m[3]}-${m[2]}-${m[1]}${withTime && m[4] ? ` ${m[4]}:${m[5]}` : ""}`;
};

/** The calendar's Date for a "YYYY-MM-DD" value (local midnight); undefined when empty or invalid. */
export const parseIsoDate = (iso?: string | null): Date | undefined => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m && isRealDate(+m[1], +m[2], +m[3]) ? new Date(+m[1], +m[2] - 1, +m[3]) : undefined;
};
/** "YYYY-MM-DD" from a calendar Date's local parts. */
export const toIsoDate = (d: Date): string => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Splits "HH:mm" into numbers; undefined when it is empty or invalid. */
export const timeParts = (value?: string | null): { h: number; m: number } | undefined => {
  const t = timeFromText(timeToText(value));
  return t ? { h: +t.slice(0, 2), m: +t.slice(3, 5) } : undefined;
};
export const joinTime = (h: number, m: number) => `${pad(h)}:${pad(m)}`;

/** "14:05" to "2:05 PM" (the quick read-back shown in the time panel). */
export const to12Hour = (value?: string | null): string => {
  const p = timeParts(value);
  if (!p) return "";
  return `${p.h % 12 || 12}:${pad(p.m)} ${p.h < 12 ? "AM" : "PM"}`;
};

/** The current India time as "HH:mm" (for the Now button). */
export const nowTimeIst = (): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
