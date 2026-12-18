/** Map interaction zones (Linear): the outer 10% on each side scrolls the PAGE, the middle 80% is the map (pan / zoom). */
export const EDGE_FRACTION = 0.1;
export type Zone = "page-left" | "map" | "page-right";
/** `x` = pointer offset from the map's left edge, `width` = map width (both CSS px). Outside the box counts as the nearest edge. */
export function edgeZone(x: number, width: number, fraction = EDGE_FRACTION): Zone {
  if (!(width > 0)) return "map";
  if (x < width * fraction) return "page-left";
  if (x > width * (1 - fraction)) return "page-right";
  return "map";
}
