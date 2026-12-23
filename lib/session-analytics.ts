/** Display rules of the travel distance / session KPIs (pure; unit-tested). Values always come from the server. */
export const kmText = (m: number | null | undefined) => (m === null || m === undefined ? "Not available" : `${(m / 1000).toFixed(2)} km`);
export const CONFIDENCE_TEXT: Record<string, string> = {
  DENSE: "Dense GPS", MIXED: "Mixed (some sparse legs)", SPARSE: "Sparse GPS — low confidence", NONE: "No measured leg",
};
export const AVAILABILITY_TEXT: Record<string, string> = {
  MEASURED: "Measured", PARTIAL: "Partial (some legs not counted)", SINGLE_POINT: "Only one GPS point", NO_GPS: "No GPS recorded",
};
export const END_TEXT: Record<string, string> = { MANUAL: "Manually ended", AUTO: "Automatically ended", FORCE: "Force ended (Operations)", COMPLETE: "Complete & End" };
