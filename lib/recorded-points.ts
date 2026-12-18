/**
 * Recorded GPS layer of the tracking map: EVERY accepted point the server sends for the selected sessions / days, independent of GPS
 * cleaning, stationary grouping, gap splitting and road estimates (those only decide which LINES are drawn). Pure and presentation-only:
 * coordinates are never moved or invented; clusters only decide which markers are drawn at the current zoom.
 */
import { GAP_MS, dayKeyIST } from "@/lib/tracking-playback";

export interface RawPoint { at: string; lat: number; lng: number; accuracy: number; source: string; quality?: "PREFERRED" | "ACCEPTABLE" | "LOW" | null; sync?: "ON_TIME" | "DELAYED" }
export interface RecordedSessionInput { id: string; personName: string; sessionLabel: string; points: RawPoint[] }
export interface RecordedPoint {
  id: string; sessionId: string; person: string; session: string; day: string;
  at: string; lat: number; lng: number; accuracy: number;
  kind: "START" | "PERIODIC" | "END"; quality: "PREFERRED" | "ACCEPTABLE" | "LOW"; qualityDerived: boolean; sync: "ON_TIME" | "DELAYED";
  color: string; prevGapMs: number | null; nextGapMs: number | null;
}
export interface RecordedCluster { id: string; lat: number; lng: number; points: RecordedPoint[] }

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
/** Same defaults as the server (GPS_QUALITY_PREFERRED_M 20, GPS_QUALITY_ACCEPTABLE_M 50); used only when the server did not send a quality. */
export const qualityOf = (accuracy: number): RecordedPoint["quality"] => (accuracy <= 20 ? "PREFERRED" : accuracy <= 50 ? "ACCEPTABLE" : "LOW");

/** A coordinate is plottable only when it is a real position (finite, in range, not the 0,0 placeholder). Invalid ones are counted, never drawn. */
export const plottable = (p: { lat: number; lng: number }) => finite(p.lat) && finite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);

/**
 * `day` = IST day key (YYYY-MM-DD, by CAPTURE time) or null for all days. `colorOf(sessionId, day)` gives the route group colour.
 * Points are ordered by capture time (never by sync time); the gap to the previous / next point is within the same session.
 */
export function recordedPoints(sessions: RecordedSessionInput[], day: string | null, colorOf: (sessionId: string, day: string) => string): { points: RecordedPoint[]; invalid: number } {
  const out: RecordedPoint[] = [];
  let invalid = 0;
  for (const s of sessions) {
    const sorted = [...s.points].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    const ok: RawPoint[] = [];
    for (const p of sorted) { if (plottable(p) && !Number.isNaN(new Date(p.at).getTime())) ok.push(p); else invalid++; }
    ok.forEach((p, i) => {
      const d = dayKeyIST(p.at);
      if (day && d !== day) return;
      const t = new Date(p.at).getTime();
      const prev = ok[i - 1], next = ok[i + 1];
      const kind = p.source === "START" || p.source === "END" ? p.source : "PERIODIC";
      out.push({
        id: `${s.id}|${p.at}|${p.source}|${i}`, sessionId: s.id, person: s.personName, session: s.sessionLabel, day: d, at: p.at, lat: p.lat, lng: p.lng, accuracy: p.accuracy,
        kind, quality: p.quality ?? qualityOf(p.accuracy), qualityDerived: !p.quality, sync: p.sync ?? "ON_TIME", color: colorOf(s.id, d),
        prevGapMs: prev ? t - new Date(prev.at).getTime() : null, nextGapMs: next ? new Date(next.at).getTime() - t : null,
      });
    });
  }
  return { points: out, invalid };
}

/** Web-mercator world pixel at a zoom level (256 px tiles): the same projection Google Maps uses, so clusters match what the eye sees. */
export function worldPx(lat: number, lng: number, zoom: number) {
  const scale = 256 * 2 ** zoom;
  const s = Math.sin((Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * scale, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale };
}

/** Greedy pixel clustering: a point joins the first cluster whose first point is within `radiusPx`. Every point lands in exactly one cluster. */
export function clusterByPixel(points: RecordedPoint[], zoom: number, radiusPx = 16): RecordedCluster[] {
  const clusters: { px: { x: number; y: number }; c: RecordedCluster }[] = [];
  for (const p of points) {
    const px = worldPx(p.lat, p.lng, zoom);
    const hit = clusters.find((k) => Math.hypot(k.px.x - px.x, k.px.y - px.y) <= radiusPx);
    if (hit) hit.c.points.push(p);
    else clusters.push({ px, c: { id: p.id, lat: p.lat, lng: p.lng, points: [p] } });
  }
  return clusters.map((k) => k.c);
}

const metresBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180));
export interface ClusterArea { id: string; lat: number; lng: number; radiusM: number }
/**
 * Organised view: points inside a stationary place (the grey circle) become ONE count marker at the circle centre, at every zoom, instead of a
 * crowd of dots; the rest are clustered by screen distance. Every point is in exactly one cluster; stored coordinates are never changed
 * (the popup still lists each point with its own latitude / longitude).
 */
export function clusterWithAreas(points: RecordedPoint[], zoom: number, areas: ClusterArea[], radiusPx = 24): RecordedCluster[] {
  const out: RecordedCluster[] = [];
  const free: RecordedPoint[] = [];
  const byArea = new Map<string, RecordedPoint[]>();
  for (const p of points) {
    const a = areas.find((x) => metresBetween(p, x) <= x.radiusM);
    if (a) { const l = byArea.get(a.id) ?? []; l.push(p); byArea.set(a.id, l); } else free.push(p);
  }
  for (const a of areas) { const l = byArea.get(a.id); if (l?.length) out.push({ id: `area:${a.id}`, lat: a.lat, lng: a.lng, points: l }); }
  return [...out, ...clusterByPixel(free, zoom, radiusPx)];
}

/** Counts shown above the map: totals are always the recorded points; markers = clusters drawn right now (a cluster of n holds n points). */
export function layerSummary(points: RecordedPoint[], clusters: RecordedCluster[], gapMs = GAP_MS) {
  const single = clusters.filter((c) => c.points.length === 1).length;
  const gaps = points.filter((p) => p.nextGapMs !== null && p.nextGapMs > gapMs).length;
  return {
    total: points.length, sessions: new Set(points.map((p) => p.sessionId)).size, days: new Set(points.map((p) => p.day)).size,
    markers: clusters.length, single, clusters: clusters.length - single, represented: clusters.reduce((n, c) => n + c.points.length, 0), gaps,
  };
}

const IST = (iso: string) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });
const gapText = (ms: number | null) => (ms === null ? "none" : ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.round(ms / 60_000)} min` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)} min`);

/** Plain-text detail lines of one point (rendered with textContent, never as HTML). */
export function pointLines(p: RecordedPoint): string[] {
  return [
    `${p.person} · ${p.session}`,
    `${IST(p.at)} IST · ${p.kind}`,
    `Accuracy ±${Math.round(p.accuracy)} m · ${p.quality.charAt(0)}${p.quality.slice(1).toLowerCase()}${p.qualityDerived ? " (from accuracy)" : ""}`,
    p.sync === "DELAYED" ? "Sync: late (captured offline)" : "Sync: on time",
    `Lat ${p.lat.toFixed(6)}, Lng ${p.lng.toFixed(6)}`,
    `Gap before: ${gapText(p.prevGapMs)}${p.prevGapMs !== null && p.prevGapMs > GAP_MS ? " (GPS gap)" : ""} · after: ${gapText(p.nextGapMs)}${p.nextGapMs !== null && p.nextGapMs > GAP_MS ? " (GPS gap)" : ""}`,
  ];
}

/** The points to draw: none in Live Track (it draws its own numbered samples); one route entry alone when the user isolated it. */
export function pickRecorded(all: RecordedPoint[], off: boolean, sessionId: string | null, day: string | null): RecordedPoint[] {
  if (off) return [];
  return sessionId ? all.filter((p) => p.sessionId === sessionId && p.day === day) : all;
}

/** Same markers (ids and counts): lets the parent ignore a repeated report so a re-render can never loop. */
export const sameClusters = (a: RecordedCluster[], b: RecordedCluster[]) => a.length === b.length && a.every((c, i) => c.id === b[i]!.id && c.points.length === b[i]!.points.length);
