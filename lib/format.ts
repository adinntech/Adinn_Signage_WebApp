const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const numFmt = new Intl.NumberFormat("en-IN");
const curFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

const valid = (v?: string | number | Date | null) => {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const formatDate = (v?: string | number | Date | null) => {
  const d = valid(v);
  return d ? dateFmt.format(d) : "-";
};
export const formatDateTime = (v?: string | number | Date | null) => {
  const d = valid(v);
  return d ? dateTimeFmt.format(d) : "-";
};
const istFmt = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
/** India time with AM / PM, e.g. "28 Oct 2026, 10:43 AM". */
export const formatDateTimeIST = (v?: string | number | Date | null) => {
  const d = valid(v);
  return d ? istFmt.format(d).replace(/\b(am|pm)\b/i, (m) => m.toUpperCase()) : "-";
};
export const formatNumber = (v?: number | null) => (v === null || v === undefined ? "-" : numFmt.format(v));
export const formatCurrency = (v?: number | null) => (v === null || v === undefined ? "-" : curFmt.format(v));
export const formatBytes = (n?: number | null) => {
  if (n === null || n === undefined) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
};
/** yyyy-mm-dd for <input type="date"> */
export const toDateInput = (v?: string | null) => {
  const d = valid(v);
  return d ? d.toISOString().slice(0, 10) : "";
};
/** yyyy-mm-ddThh:mm in local time for <input type="datetime-local"> */
export const toDateTimeInput = (d = new Date()) => {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};
export const label = (v: string) => v.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
/**
 * A photo caption worth printing next to its category label. The phone sends caption = the angle label ("Back view"), so a caption that only repeats
 * the label (case-insensitive, trimmed), or is empty, gives undefined. An older photo with its own words ("Full Shop Front View") keeps its caption.
 */
export const extraCaption = (caption: string | null | undefined, categoryLabel: string): string | undefined => {
  const text = (caption ?? "").trim();
  return text && text.toLowerCase() !== categoryLabel.trim().toLowerCase() ? text : undefined;
};

/** Today in India (YYYY-MM-DD), not UTC: before 5:30 AM IST the UTC date is still yesterday. */
export const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** Inches per unit of a recce measurement (the phone sends FT or IN; others for safety). */
const INCH_PER: Record<string, number> = { FT: 12, IN: 1, CM: 1 / 2.54, MM: 1 / 25.4, M: 39.3701 };

/** Board area in square feet, 2 decimals: width x height in inches / 144. Null when a side is missing. */
export function sqft(width?: number | null, height?: number | null, unit?: string | null): number | null {
  if (!width || !height) return null;
  const k = INCH_PER[(unit ?? "FT").toUpperCase()] ?? 12;
  return Math.round(((width * k) * (height * k) / 144) * 100) / 100;
}
