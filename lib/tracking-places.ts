import type { StayPlace } from "@/lib/api/recceSessions";

/**
 * Display text of a stay's place (decided on the server). Never guesses: no place = "Stationary location"; several shops in range
 * that the app-open record could not separate = "Ambiguous" with the count, never the nearest shop.
 */
export function placeLabel(place: StayPlace | null | undefined): string {
  if (!place) return "Stationary location";
  if (place.kind === "AMBIGUOUS") return `Ambiguous · ${place.candidates} shops nearby`;
  if (place.kind === "SHOP") return place.code ? `${place.name} (${place.code})` : place.name;
  return place.name;
}

/** How the place was decided (one short line for the stay card). */
export function placeBasis(place: StayPlace | null | undefined): string | null {
  if (!place) return null;
  if (place.kind === "FACTORY" || place.kind === "HEAD_OFFICE") return `ADINN location, ${place.distanceM} m from its point (50 m zone)`;
  if (place.kind === "SHOP") return place.basis === "APP_OPEN" ? `Assigned shop, ${place.distanceM} m away; shop was open in the app` : `Assigned shop, ${place.distanceM} m away (50 m zone)`;
  return "Several assigned shops within 50 m and no shop open in the app: not attributed";
}

/** Map marker letter: F = Factory, H = Head Office, S = shop, ? = ambiguous, P = plain stay. */
export function placeLetter(place: StayPlace | null | undefined): string {
  if (!place) return "P";
  return place.kind === "FACTORY" ? "F" : place.kind === "HEAD_OFFICE" ? "H" : place.kind === "SHOP" ? "S" : "?";
}
