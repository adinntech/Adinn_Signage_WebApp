/**
 * What can be attached to a mail (one rule for every mail screen: code requests, vendor registration, in-house allowance).
 * It is what the mail service takes AND what the file service stores; the server checks the same sizes again.
 */
export const MAIL_ATTACH_EXTENSIONS = [".pdf", ".xls", ".xlsx", ".csv", ".doc", ".docx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png", ".webp", ".gif"];
export const MAIL_ATTACH_ACCEPT = MAIL_ATTACH_EXTENSIONS.join(",");
export const MAIL_ATTACH_TYPES_TEXT = "PDF, Excel, Word, PowerPoint, CSV or image (JPG, PNG, WEBP, GIF)";
export const MAIL_ATTACH_MAX_MB = 8;
export const MAIL_ATTACH_MAX_FILES = 8;
/** All files of one mail together (the mail service refuses more). */
export const MAIL_ATTACH_MAX_TOTAL_MB = 12;

const mb = (n: number) => n * 1024 * 1024;

/**
 * Why the picked files cannot be added to the ones already attached, or null when they fit. `existingCount` and
 * `existingBytes` are what is already on the mail (files from the CRM count too).
 */
export function mailAttachmentProblem(picked: { name: string; size: number }[], existingCount = 0, existingBytes = 0): string | null {
  const bad = picked.find((f) => !MAIL_ATTACH_EXTENSIONS.some((x) => f.name.toLowerCase().endsWith(x)));
  if (bad) return `${bad.name}: this file type cannot be attached. Use ${MAIL_ATTACH_TYPES_TEXT}.`;
  const big = picked.find((f) => f.size > mb(MAIL_ATTACH_MAX_MB));
  if (big) return `${big.name} is over ${MAIL_ATTACH_MAX_MB} MB. Compress it or send a smaller file.`;
  if (existingCount + picked.length > MAIL_ATTACH_MAX_FILES) return `At most ${MAIL_ATTACH_MAX_FILES} files can be attached to one mail.`;
  if (existingBytes + picked.reduce((n, f) => n + f.size, 0) > mb(MAIL_ATTACH_MAX_TOTAL_MB)) return `The files are over ${MAIL_ATTACH_MAX_TOTAL_MB} MB together, the most one mail takes.`;
  return null;
}
