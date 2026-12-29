"use client";

import { memo, useEffect, useRef, useState } from "react";
import { edgeZone } from "@/lib/map-scroll-zones";
import { GOOGLE_BROWSER_KEY, loadGoogleMaps, PIN_PATH } from "@/components/allocation/google-map-view";
import { routeMarkerPoints, segmentsOf, splitRuns, undrawnPoints, type RunLook } from "@/lib/tracking-playback";
import { lineIcons } from "@/lib/route-replay";
import { clusterWithAreas, pointLines, type RecordedCluster, type RecordedPoint } from "@/lib/recorded-points";
import { ACCURACY_CIRCLE_STYLE, accuracyCircleRadius, STATIONARY_CIRCLE_STYLE, UNVERIFIED_COLOR } from "@/lib/gps-location";

/** Road route still being generated (provisional): amber, dashed. */
export const PENDING_ROUTE_COLOR = "#F59E0B";
/** Progressive road route looks (lib/route-confirmation.ts): provisional = blue dashed, uncertain = grey dashed. */
export const PROVISIONAL_ROUTE_COLOR = "#2563EB";
export const UNCERTAIN_ROUTE_COLOR = "#9CA3AF";

/**
 * The Project Live Tracking map. One map instance for the whole screen: it is created once, markers and the route line are updated in
 * place (stable ids), and the view (zoom / centre) is changed ONLY by an explicit action (first data, project change, Fit All, Locate).
 * Polling, timers and selecting a person never move or reset the map. The shared allocation map is untouched.
 */
/**
 * `accuracyCircle` (opt-in): draw the reading's REPORTED accuracy around the marker (nothing when accuracy is unknown). `tone` "unverified" =
 * a newer reading that is not trusted (amber "!", never the trusted colour). `title` replaces the plain name as the hover text.
 */
export interface MapPerson { id: string; name: string; color: string; lat: number; lng: number; stale: boolean; live: boolean; accuracy?: number; interrupted?: boolean; accuracyCircle?: boolean; tone?: "trusted" | "unverified"; title?: string }
export interface MapShop { id: string; code: string; name: string; lat: number; lng: number; color: string }
export interface MapRoutePoint { lat: number; lng: number; source: string }
/** `area`: show the given points (a clicked timeline interval); one point = pan + zoom. */
export type MapCommand = { kind: "fit" | "person" | "shop" | "route" | "area"; id?: string; points?: { lat: number; lng: number }[]; token: number };
/** One session's own route (Track Overall). Never joined to another session; a gap longer than `gapMs` is not drawn as travel. */
export interface MapRoute {
  id: string; color: string; label: string; dashed?: boolean;
  points: { lat: number; lng: number; accuracy: number; at: string; endAt?: string; episodeId?: string | null }[];
  start: { lat: number; lng: number } | null; end: { lat: number; lng: number } | null;
  /** All Days: colour of each segment by its END point (day colour). `colorKey` must change whenever the mapping changes. */
  colorOf?: (at: string) => string; colorKey?: string;
  /** Estimated Road Route view: hide unmatched sampled chords (each one breaks the line; nothing is bridged). */
  hideSampled?: boolean;
  /** false = no per-sample markers for the selected route (road view keeps Start / End / idle / shop markers only). */
  pointMarkers?: boolean;
  /** Live Track: each recorded sample is a numbered marker (1, 2, 3 ...) in recorded order. */
  numbered?: boolean;
  /** White forward arrows along the solid (matched) lines, in recorded travel order. */
  arrows?: boolean;
  /** Start / End marker texts. `endTone` "last" = the last LOADED point of a session that is still running (not a completed session). */
  startTitle?: string; endTitle?: string; endTone?: "stop" | "last";
}
const svgIcon = (inner: string, fill: string): google.maps.Icon => ({
  url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34"><circle cx="17" cy="17" r="14.5" fill="${fill}" stroke="#fff" stroke-width="3"/>${inner}</svg>`)}`,
  scaledSize: new google.maps.Size(34, 34), anchor: new google.maps.Point(17, 17),
});
/** Green circle + white play triangle (start), red circle + white stop square (end), amber circle + white dot (last point of a running session). */
const START_ICON = () => svgIcon('<path d="M13.5 10.5 L23 17 L13.5 23.5 Z" fill="#fff"/>', "#16A34A");
const END_ICON = (tone: "stop" | "last") => (tone === "last" ? svgIcon('<circle cx="17" cy="17" r="4.5" fill="#fff"/>', "#F59E0B") : svgIcon('<rect x="11.5" y="11.5" width="11" height="11" rx="1.5" fill="#fff"/>', "#DC2626"));
/** A stationary location (one or more episodes at the same place): one marker + a translucent circle of the detection radius. */
export interface MapStationary { id: string; lat: number; lng: number; radiusM: number; color: string; title: string; label: string }

interface Props {
  persons: MapPerson[];
  shops: MapShop[];
  route: MapRoutePoint[];
  routeColor: string;
  selectedPersonId: string | null;
  selectedShopId: string | null;
  command: MapCommand;
  onPickPerson: (id: string) => void;
  onPickShop: (ids: string[]) => void;
  height?: number;
  /** A click on a drawn route: the route id and the time of the clicked piece (the parent resolves it to a recorded pair). */
  onPickSegment?: (p: { routeId: string; at: string }) => void;
  /** Several session routes at once (Track Overall). Hidden sessions are simply left out by the caller. */
  routes?: MapRoute[];
  /** The session whose GPS points and accuracy circles are drawn (all points of every route would crowd the map). */
  selectedRouteId?: string | null;
  gapMs?: number;
  /** Receives the single map instance once it exists (the route playback layer draws its own overlays on it). */
  onMap?: (map: google.maps.Map) => void;
  /** Draws the static routes faint while a playback reveals the travelled path on top (no map recreation, no view change). */
  faded?: boolean;
  /** Manual (ON_DEMAND) readings: a distinct violet diamond with an "M" and its own title, never part of any line. */
  manual?: { id: string; lat: number; lng: number; title: string; recent?: boolean }[];
  stationary?: MapStationary[];
  onPickStationary?: (id: string) => void;
  checkpoints?: MapCheckpoint[];
  onPickCheckpoint?: (id: string) => void;
  /** Every accepted recorded GPS point of the selection (independent of cleaning / gaps / road). Overlapping ones are clustered with a count. */
  recorded?: RecordedPoint[];
  /** Google's traffic overlay: conditions NOW, never the traffic at the time of a recorded route. */
  traffic?: boolean;
  /** Told when the traffic overlay could not be switched on (null = fine). */
  onTrafficError?: (message: string | null) => void;
  /** Changes with the selection (person / session / day); the view is fitted to the recorded points once per key. */
  recordedKey?: string;
  /** Receives the clusters drawn at the current zoom (for the summary line). */
  onClusters?: (c: RecordedCluster[]) => void;
}
const NO_STATIONARY: MapStationary[] = [];
/**
 * Stationary checkpoint (config v3): a real reading taken at a 10-minute boundary of a stop. Green triangle (the stop's anchor = green square "A"), never joined by a line,
 * never counted as distance. `radiusM` (anchor = first captured checkpoint of a stop) draws the stationary radius as a dashed-look ring.
 */
export interface MapCheckpoint { id: string; lat: number; lng: number; title: string; label: string; radiusM?: number | null; warn?: boolean; anchor?: boolean }
const NO_CHECKPOINTS: MapCheckpoint[] = [];
const NO_MANUAL: { id: string; lat: number; lng: number; title: string; recent?: boolean }[] = [];

const GROUP_M = 20; // shops closer than this share one marker (a count); clicking it lets the user choose
const key = (n: number) => n.toFixed(6);
const label = (code: string) => /(\d+)$/.exec(code)?.[1]?.replace(/^0+(?=\d)/, "") ?? code.slice(0, 2);
function near(a: MapShop, b: MapShop) {
  const dy = (a.lat - b.lat) * 111_320;
  const dx = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy) < GROUP_M;
}

const NO_ROUTES: MapRoute[] = [];
const NO_RECORDED: RecordedPoint[] = [];

function TrackingMapImpl({ onPickSegment, persons, shops, route, routeColor, selectedPersonId, selectedShopId, command, onPickPerson, onPickShop, height = 460, routes = NO_ROUTES, selectedRouteId = null, gapMs = 30 * 60_000, onMap, faded = false, manual = NO_MANUAL, stationary = NO_STATIONARY, onPickStationary, checkpoints = NO_CHECKPOINTS, onPickCheckpoint, recorded = NO_RECORDED, recordedKey = "", onClusters, traffic = false, onTrafficError }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [error, setError] = useState<string | null>(null);
  const personMarkers = useRef(new Map<string, { m: google.maps.Marker; sig: string; circle: google.maps.Circle | null }>());
  const shopMarkers = useRef(new Map<string, { m: google.maps.Marker; sig: string }>());
  const routeLine = useRef<google.maps.Polyline | null>(null);
  const routeEnds = useRef<google.maps.Marker[]>([]);
  const routeSig = useRef("");
  const pickSegRef = useRef(onPickSegment);
  useEffect(() => { pickSegRef.current = onPickSegment; }, [onPickSegment]);
  const multi = useRef(new Map<string, { sig: string; objs: { setMap: (m: google.maps.Map | null) => void }[] }>());
  const latest = useRef({ persons, shops, route, routes, recorded });
  const recObjs = useRef<google.maps.Marker[]>([]);
  const info = useRef<google.maps.InfoWindow | null>(null);
  const recFitKey = useRef<string | null>(null);
  const [zoom, setZoom] = useState(12);
  const clustersCb = useRef(onClusters);
  useEffect(() => { clustersCb.current = onClusters; });
  const pickers = useRef({ onPickPerson, onPickShop, onPickStationary, onPickCheckpoint });
  const manualObjs = useRef(new Map<string, { sig: string; marker: google.maps.Marker }>());
  const stayObjs = useRef(new Map<string, { sig: string; objs: { setMap: (m: google.maps.Map | null) => void }[] }>());
  const checkpointObjs = useRef(new Map<string, { sig: string; objs: { setMap: (m: google.maps.Map | null) => void }[] }>());
  const handled = useRef(-1);
  const fitted = useRef(false);
  useEffect(() => { latest.current = { persons, shops, route, routes, recorded }; pickers.current = { onPickPerson, onPickShop, onPickStationary, onPickCheckpoint }; });
  useEffect(() => { if (map && onMap) onMap(map); }, [map, onMap]);

  // The map is created ONCE.
  useEffect(() => {
    let dead = false;
    (window as unknown as Record<string, unknown>).gm_authFailure = () => setError("Google rejected the map key for this website. Allow this site's address on the browser key and turn on Maps JavaScript API.");
    loadGoogleMaps().then(async () => {
      await google.maps.importLibrary("maps");
      if (dead || !box.current) return;
      setMap(new google.maps.Map(box.current, {
        center: { lat: 10.8505, lng: 78.6866 }, zoom: 7,
        gestureHandling: "greedy", // wheel, drag, trackpad and pinch work on the map itself
        zoomControl: true, scrollwheel: true, draggable: true, disableDoubleClickZoom: false,
        mapTypeControl: true, streetViewControl: false, fullscreenControl: true, clickableIcons: false,
      }));
    }).catch((e: unknown) => setError(e instanceof Error ? e.message : "Google Maps could not be loaded"));
    return () => { dead = true; };
  }, []);

  // People: markers are created once per person id and only moved / recoloured when their own data changed.
  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    for (const p of persons) {
      seen.add(p.id);
      const unverified = p.tone === "unverified";
      const radius = p.accuracyCircle ? accuracyCircleRadius(p.accuracy) : null;
      const sig = `${key(p.lat)}|${key(p.lng)}|${p.color}|${p.stale}|${p.interrupted}|${p.id === selectedPersonId}|${p.tone ?? ""}|${radius ?? ""}|${p.title ?? ""}`;
      const cur = personMarkers.current.get(p.id);
      if (cur?.sig === sig) continue;
      // Grey fill = not recent (never shown as live); an orange ring = tracking interrupted; amber "!" = a newer reading that is not trusted.
      const fill = unverified ? UNVERIFIED_COLOR : p.stale ? "#94A3B8" : p.color;
      const icon: google.maps.Symbol = { path: google.maps.SymbolPath.CIRCLE, scale: p.id === selectedPersonId ? 12 : unverified ? 8 : 9, fillColor: fill, fillOpacity: 1, strokeColor: p.interrupted ? "#F97316" : p.id === selectedPersonId ? "#102449" : "#fff", strokeWeight: p.interrupted || p.id === selectedPersonId ? 3 : 2 };
      const labelText = { text: unverified ? "!" : p.name.slice(0, 1).toUpperCase(), color: "#fff", fontSize: "11px", fontWeight: "700" };
      cur?.circle?.setMap(null);
      // The circle is the reading's REPORTED accuracy, centred on that same reading (never a fixed or stationary radius).
      const circle = radius !== null ? new google.maps.Circle({ map, center: { lat: p.lat, lng: p.lng }, radius, strokeColor: fill, fillColor: fill, ...ACCURACY_CIRCLE_STYLE, clickable: false, zIndex: 12 }) : null;
      if (!cur) {
        const m = new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, title: p.title ?? p.name, icon, zIndex: unverified ? 48 : 50, label: labelText });
        m.addListener("click", () => pickers.current.onPickPerson(p.id));
        personMarkers.current.set(p.id, { m, sig, circle });
      } else {
        cur.m.setPosition({ lat: p.lat, lng: p.lng });
        cur.m.setIcon(icon);
        cur.m.setLabel(labelText);
        cur.m.setTitle(p.title ?? p.name);
        cur.sig = sig;
        cur.circle = circle;
      }
    }
    for (const [id, v] of personMarkers.current) if (!seen.has(id)) { v.m.setMap(null); v.circle?.setMap(null); personMarkers.current.delete(id); }
  }, [map, persons, selectedPersonId]);

  // Shops: grouped when they sit on top of each other; one marker per group with a stable id.
  useEffect(() => {
    if (!map) return;
    const groups: MapShop[][] = [];
    for (const s of shops) { const g = groups.find((x) => near(x[0]!, s)); if (g) g.push(s); else groups.push([s]); }
    const seen = new Set<string>();
    for (const g of groups) {
      const head = g[0]!;
      const id = g.map((x) => x.id).sort().join("+");
      seen.add(id);
      const sel = g.some((x) => x.id === selectedShopId);
      const sig = `${key(head.lat)}|${key(head.lng)}|${head.color}|${g.length}|${sel}`;
      const text = g.length > 1 ? `${g.length}` : label(head.code);
      const icon: google.maps.Symbol = { path: PIN_PATH, scale: sel ? 1 : 0.75, anchor: new google.maps.Point(12, 36), labelOrigin: new google.maps.Point(12, 12), fillColor: g.length > 1 ? "#475569" : head.color, fillOpacity: 1, strokeColor: sel ? "#102449" : "#fff", strokeWeight: sel ? 2.5 : 1.5 };
      const cur = shopMarkers.current.get(id);
      if (!cur) {
        const m = new google.maps.Marker({ map, position: { lat: head.lat, lng: head.lng }, title: g.map((x) => x.name || x.code).join(", "), icon, zIndex: sel ? 30 : 10, label: { text, color: "#fff", fontSize: "11px", fontWeight: "700" } });
        m.addListener("click", () => pickers.current.onPickShop(g.map((x) => x.id)));
        shopMarkers.current.set(id, { m, sig });
      } else if (cur.sig !== sig) {
        cur.m.setIcon(icon); cur.m.setZIndex(sel ? 30 : 10); cur.m.setLabel({ text, color: "#fff", fontSize: "11px", fontWeight: "700" }); cur.sig = sig;
      }
    }
    for (const [id, v] of shopMarkers.current) if (!seen.has(id)) { v.m.setMap(null); shopMarkers.current.delete(id); }
  }, [map, shops, selectedShopId]);

  // Route line: replaced only when its points really changed.
  useEffect(() => {
    if (!map) return;
    const sig = `${routeColor}|${faded}|${route.length}|${route.length ? `${key(route[0]!.lat)},${key(route[0]!.lng)}|${key(route[route.length - 1]!.lat)},${key(route[route.length - 1]!.lng)}` : ""}`;
    if (sig === routeSig.current) return;
    routeSig.current = sig;
    routeLine.current?.setMap(null);
    routeEnds.current.forEach((m) => m.setMap(null));
    routeEnds.current = [];
    if (route.length < 1) return;
    routeLine.current = new google.maps.Polyline({ map, path: route.map((p) => ({ lat: p.lat, lng: p.lng })), strokeColor: routeColor, strokeOpacity: faded ? 0.25 : 0.9, strokeWeight: 4, clickable: false, zIndex: 5 });
    const dot = (p: MapRoutePoint, color: string, text: string) => new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, zIndex: 40, title: text === "S" ? "Start" : "Last point", icon: { path: google.maps.SymbolPath.CIRCLE, scale: 7, fillColor: color, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 } });
    routeEnds.current.push(dot(route[0]!, "#16A34A", "S"));
    if (route.length > 1) routeEnds.current.push(dot(route[route.length - 1]!, "#DC2626", "E"));
  }, [map, route, routeColor, faded]);

  // Session routes (Track Overall): each id keeps its own objects; only a route whose data / colour / selection changed is redrawn.
  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    for (const r of routes) {
      seen.add(r.id);
      const sel = r.id === selectedRouteId;
      const last = r.points[r.points.length - 1];
      const sig = `${r.color}|${r.colorKey ?? ""}|${r.dashed}|${sel}|${faded}|${r.points.length}|${r.points.reduce((n, p) => n + ((p as { sampled?: boolean }).sampled ? 1 : 0), 0)}|${r.points.reduce((n, p) => n + ((p as { break?: boolean }).break ? 1 : 0), 0)}|${r.points.reduce((n, p) => n + ((p as { pending?: boolean }).pending ? 1 : 0), 0)}|${r.points.reduce((n, p) => { const f = p as { provisional?: boolean; uncertain?: boolean; recorded?: boolean; sparse?: boolean }; return n + (f.provisional ? 1 : 0) + (f.uncertain ? 1000 : 0) + (f.recorded ? 1_000_000 : 0) + (f.sparse ? 1_000_000_000 : 0); }, 0)}|${last ? `${key(last.lat)},${key(last.lng)},${last.at}` : ""}|${r.start ? key(r.start.lat) : ""}|${r.end ? key(r.end.lat) : ""}|${!!r.hideSampled}|${r.pointMarkers !== false}|${!!r.numbered}|${!!r.arrows}|${r.endTone ?? ""}|${r.startTitle ?? ""}|${r.endTitle ?? ""}|${recorded.length > 0}`;
      const cur = multi.current.get(r.id);
      if (cur?.sig === sig) continue;
      cur?.objs.forEach((o) => o.setMap(null));
      const objs: { setMap: (m: google.maps.Map | null) => void }[] = [];
      for (const seg of segmentsOf(r.points, gapMs)) {
        if (seg.length < 2) continue;
        // A run of segments with the same day colour and the same kind; a pair the road service could not resolve (`sampled`) is dashed.
        const line = (pts: typeof seg, runColor: string, sampled: boolean, pending = false, look: RunLook = "") => {
          // Dashed: the caller's route flag, a PENDING road route (amber), a provisional pair (blue) and an uncertain pair (grey).
          // Solid: road-aligned road / cleaned GPS; lighter solid: suggested road (sparse GPS, LOW); thin: recorded line not loaded yet.
          const dashed = !!r.dashed || pending || look === "provisional" || look === "uncertain";
          const color = pending ? PENDING_ROUTE_COLOR : look === "provisional" ? PROVISIONAL_ROUTE_COLOR : look === "uncertain" ? UNCERTAIN_ROUTE_COLOR : runColor;
          const arrows = !!r.arrows && !sampled && !pending && look === "";
          const icons = lineIcons({ dashed, arrows, faded, arrowPath: google.maps.SymbolPath.FORWARD_CLOSED_ARROW });
          const opacity = dashed ? 0 : faded ? 0.25 : look === "sparse" ? 0.45 : look === "recorded" ? 0.7 : 0.9;
          const weight = look === "recorded" ? 2.5 : arrows ? 5 : sel ? 6 : 4;
          const pl = new google.maps.Polyline({ map, path: pts.map((p) => ({ lat: p.lat, lng: p.lng })), strokeColor: color, strokeOpacity: opacity, strokeWeight: weight, clickable: true, zIndex: look === "provisional" ? 7 : sel ? 8 : 5, ...(icons.length ? { icons: icons as unknown as google.maps.IconSequence[] } : {}) });
          // Click -> the nearer drawn piece (two consecutive vertices): its middle time lies inside exactly one recorded pair.
          pl.addListener("click", (e: google.maps.PolyMouseEvent) => {
            const cb = pickSegRef.current;
            if (!cb || !e.latLng) return;
            const x = e.latLng.lng(), y = e.latLng.lat();
            let best = -1, bestD = Infinity;
            for (let i = 1; i < pts.length; i++) {
              const a = pts[i - 1]!, b = pts[i]!;
              const dx = b.lng - a.lng, dy = b.lat - a.lat, len = dx * dx + dy * dy;
              const u = len ? Math.max(0, Math.min(1, ((x - a.lng) * dx + (y - a.lat) * dy) / len)) : 0;
              const d = (a.lng + u * dx - x) ** 2 + (a.lat + u * dy - y) ** 2;
              if (d < bestD) { bestD = d; best = i; }
            }
            if (best < 1) return;
            const t0 = new Date(pts[best - 1]!.at).getTime(), t1 = new Date(pts[best]!.at).getTime();
            cb({ routeId: r.id, at: new Date((t0 + t1) / 2).toISOString() });
          });
          objs.push(pl);
        };
        for (const run of splitRuns(seg as (typeof seg[number] & { sampled?: boolean; break?: boolean; pending?: boolean; provisional?: boolean; uncertain?: boolean; recorded?: boolean; sparse?: boolean })[], (at) => (r.colorOf ? r.colorOf(at) : r.color), !!r.hideSampled)) line(run.pts, run.color, run.sampled, run.pending, run.look);
      }
      const end = (p: { lat: number; lng: number }, text: string) => new google.maps.Marker({ map, position: p, zIndex: 45, clickable: false, title: text === "S" ? (r.startTitle ?? `${r.label} · Start`) : (r.endTitle ?? `${r.label} · End`), icon: text === "S" ? START_ICON() : END_ICON(r.endTone ?? "stop") });
      // A recorded point with no line through it (alone between GPS gaps) still gets a small dot, so no accepted point is invisible.
      // Skipped where the selected route already marks every sample, and where a Start / End marker stands.
      if (recorded.length === 0 && !(sel && r.pointMarkers !== false)) {
        for (const p of undrawnPoints(r.points as (typeof r.points[number] & { estimated?: boolean; episodeId?: string | null })[], gapMs, !!r.hideSampled)) {
          if ([r.start, r.end].some((m) => m && m.lat === p.lat && m.lng === p.lng)) continue;
          objs.push(new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, zIndex: 18, clickable: true,
            title: `${r.label} · ${new Date(p.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST · ±${Math.round(p.accuracy)} m · recorded GPS point (no line: GPS gap before and after)`,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 5, fillColor: r.color, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 } }));
        }
      }
      if (r.start) objs.push(end(r.start, "S"));
      if (r.end) objs.push(end(r.end, "E"));
      if (sel) {
        // Only RECORDED samples get a marker (routeMarkerPoints): estimated road vertices are geometry, never GPS evidence; road view draws none.
        let n = 0;
        for (const p of routeMarkerPoints(r.points as (typeof r.points[number] & { estimated?: boolean })[], r.pointMarkers !== false)) {
          n += 1;
          const title = `${r.numbered ? `Point ${n} · ` : ""}${new Date(p.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · ±${Math.round(p.accuracy)} m`;
          objs.push(new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, zIndex: 20, title,
            ...(r.numbered ? { label: { text: String(n), color: "#fff", fontSize: "10px", fontWeight: "700" } } : {}),
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: r.numbered ? 9 : 3, fillColor: r.color, fillOpacity: 1, strokeColor: "#fff", strokeWeight: r.numbered ? 2 : 1 } }));
          objs.push(new google.maps.Circle({ map, center: { lat: p.lat, lng: p.lng }, radius: p.accuracy, strokeColor: r.color, strokeOpacity: 0.3, strokeWeight: 1, fillColor: r.color, fillOpacity: 0.05, clickable: false }));
        }
      }
      multi.current.set(r.id, { sig, objs });
    }
    for (const [id, v] of multi.current) if (!seen.has(id)) { v.objs.forEach((o) => o.setMap(null)); multi.current.delete(id); }
  }, [map, routes, selectedRouteId, gapMs, faded, recorded.length]);

  // Scroll zones: the left and right 10% of the map hand wheel / touch scrolling to the PAGE; the middle 80% is the map (greedy: wheel zooms,
  // drag pans). Capture-phase listeners keep the events away from Google's handlers only in the edge zones; map controls and markers still click.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const inEdge = (clientX: number) => { const r = el.getBoundingClientRect(); return edgeZone(clientX - r.left, r.width) !== "map"; };
    const onWheel = (e: WheelEvent) => { if (inEdge(e.clientX)) e.stopPropagation(); }; // not prevented: the browser scrolls the page
    const onDown = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.("button, [role=button], .gm-control-active, .gmnoprint, .gm-style-mtc")) return; // controls keep working
      const x = (e as MouseEvent).clientX;
      if (typeof x === "number" && inEdge(x)) e.stopPropagation();
    };
    // Touch: the map ignores a touch that starts in an edge; the page is scrolled by hand (the map element does not allow native panning).
    let last: number | null = null, scroller: HTMLElement | null = null;
    const scrollParent = () => { for (let n = el.parentElement; n; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === "auto" || o === "scroll") && n.scrollHeight > n.clientHeight) return n; } return (document.scrollingElement as HTMLElement | null); };
    const onTouchStart = (e: TouchEvent) => { const t = e.touches[0]; if (t && inEdge(t.clientX)) { e.stopPropagation(); last = t.clientY; scroller = scrollParent(); } else last = null; };
    const onTouchMove = (e: TouchEvent) => { const t = e.touches[0]; if (last === null || !t) return; e.stopPropagation(); scroller?.scrollBy({ top: last - t.clientY }); last = t.clientY; };
    const onTouchEnd = () => { last = null; };
    el.addEventListener("wheel", onWheel, { capture: true, passive: true });
    for (const n of ["mousedown", "pointerdown", "dblclick"]) el.addEventListener(n, onDown, { capture: true });
    el.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    el.addEventListener("touchmove", onTouchMove, { capture: true, passive: true });
    el.addEventListener("touchend", onTouchEnd, { capture: true });
    return () => {
      el.removeEventListener("wheel", onWheel, { capture: true });
      for (const n of ["mousedown", "pointerdown", "dblclick"]) el.removeEventListener(n, onDown, { capture: true });
      el.removeEventListener("touchstart", onTouchStart, { capture: true });
      el.removeEventListener("touchmove", onTouchMove, { capture: true });
      el.removeEventListener("touchend", onTouchEnd, { capture: true });
    };
  }, []);

  // Traffic: Google's own overlay on the same map. Created on first use; routes keep their own lines above it.
  const trafficCb = useRef(onTrafficError);
  useEffect(() => { trafficCb.current = onTrafficError; });
  useEffect(() => {
    if (!map || !traffic) return;
    let off = false;
    let layer: google.maps.TrafficLayer | null = null;
    google.maps.importLibrary("maps").then((lib) => {
      if (off) return;
      layer = new (lib as google.maps.MapsLibrary).TrafficLayer();
      layer.setMap(map);
      trafficCb.current?.(null);
    }).catch(() => { if (!off) trafficCb.current?.("Google traffic could not be loaded. The recorded routes are not affected."); });
    return () => { off = true; layer?.setMap(null); };
  }, [map, traffic]);

  // Recorded GPS layer: every accepted point, clustered by screen distance (presentation only; stored coordinates are never moved).
  useEffect(() => {
    if (!map) return;
    const z = () => setZoom(Math.round(map.getZoom() ?? 12));
    z();
    const l = map.addListener("zoom_changed", z);
    return () => l.remove();
  }, [map]);
  useEffect(() => {
    if (!map) return;
    recObjs.current.forEach((m) => m.setMap(null));
    recObjs.current = [];
    const clusters = clusterWithAreas(recorded, zoom, stationary.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, radiusM: s.radiusM })), 24);
    clustersCb.current?.(clusters);
    const open = (c: RecordedCluster, at: google.maps.Marker) => {
      info.current?.close();
      const box = document.createElement("div");
      box.style.cssText = "max-height:240px;overflow:auto;min-width:240px;font:12px/1.4 system-ui,sans-serif;color:#102449";
      const head = document.createElement("div");
      head.style.cssText = "font-weight:700;margin-bottom:4px";
      head.textContent = c.points.length > 1 ? `${c.points.length} recorded GPS points at this location` : "Recorded GPS point";
      box.appendChild(head);
      [...c.points].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()).forEach((p, i) => {
        const item = document.createElement("div");
        item.style.cssText = `padding:6px 0;${i ? "border-top:1px solid #E5E7EB;" : ""}`;
        pointLines(p).forEach((t, k) => { const row = document.createElement("div"); if (k === 1) row.style.fontWeight = "600"; row.textContent = t; item.appendChild(row); });
        box.appendChild(item);
      });
      const w = info.current ?? (info.current = new google.maps.InfoWindow());
      w.setContent(box);
      w.open({ map, anchor: at });
    };
    for (const c of clusters) {
      const one = c.points.length === 1 ? c.points[0]! : null;
      const kindColor = one?.kind === "START" ? "#16A34A" : one?.kind === "END" ? "#DC2626" : one?.color ?? "#102449";
      // A cluster of several points is a small translucent dot with NO number on it (a big numbered circle hid the route line it sits on);
      // the count is in its tooltip and in the list that opens on click. Single points and Start / End look as before.
      const m = new google.maps.Marker({ map, position: { lat: c.lat, lng: c.lng }, zIndex: one ? 30 : 12, clickable: true,
        title: one ? `${one.person} · ${one.session} · ${new Date(one.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST` : `${c.points.length} recorded GPS points (click to list them)`,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: one ? 6 : 5, fillColor: one ? kindColor : "#102449", fillOpacity: one ? (one.sync === "DELAYED" ? 0.75 : 1) : 0.55, strokeColor: "#fff", strokeWeight: one ? 2 : 1 } });
      m.addListener("click", () => open(c, m));
      recObjs.current.push(m);
    }
    return () => { recObjs.current.forEach((m) => m.setMap(null)); recObjs.current = []; };
  }, [map, recorded, zoom, stationary]);
  // The view follows the selection: fit to every recorded point (start / end and isolated points included) once per selection key.
  useEffect(() => {
    if (!map || !recorded.length || recFitKey.current === recordedKey) return;
    recFitKey.current = recordedKey;
    const b = new google.maps.LatLngBounds();
    recorded.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
    map.fitBounds(b, 60);
    google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 17) map.setZoom(17); });
  }, [map, recorded, recordedKey]);

  // Manual readings: one marker per id, redrawn only when its own data changed.
  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    for (const p of manual) {
      seen.add(p.id);
      const old = p.recent === false; // undefined (other screens) keeps the original look
      const sig = `${key(p.lat)}|${key(p.lng)}|${p.title}|${old}`;
      const cur = manualObjs.current.get(p.id);
      if (cur?.sig === sig) continue;
      cur?.marker.setMap(null);
      // An older manual reading is history: smaller, faded and below the live markers, never styled as a current location.
      const marker = new google.maps.Marker({ map, position: { lat: p.lat, lng: p.lng }, zIndex: old ? 22 : 50, title: p.title, label: { text: "M", color: "#fff", fontSize: old ? "9px" : "10px", fontWeight: "700" }, icon: { path: "M 0,-11 11,0 0,11 -11,0 z", scale: old ? 0.8 : 1, fillColor: old ? "#A78BFA" : "#7C3AED", fillOpacity: old ? 0.6 : 1, strokeColor: "#fff", strokeWeight: 2 } });
      manualObjs.current.set(p.id, { sig, marker });
    }
    for (const [id, v] of manualObjs.current) if (!seen.has(id)) { v.marker.setMap(null); manualObjs.current.delete(id); }
  }, [map, manual]);

  // Stationary locations: created once per id; redrawn only when their own data changed.
  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    for (const s of stationary) {
      seen.add(s.id);
      const sig = `${key(s.lat)}|${key(s.lng)}|${s.radiusM}|${s.color}|${s.label}|${s.title}|${faded}`;
      const cur = stayObjs.current.get(s.id);
      if (cur?.sig === sig) continue;
      cur?.objs.forEach((o) => o.setMap(null));
      // Place-DETECTION radius, styled apart from a GPS accuracy circle: thin grey ring, almost no fill (see the map legend).
      const circle = new google.maps.Circle({ map, center: { lat: s.lat, lng: s.lng }, radius: s.radiusM, strokeColor: STATIONARY_CIRCLE_STYLE.color, strokeOpacity: faded ? 0.25 : STATIONARY_CIRCLE_STYLE.strokeOpacity, strokeWeight: STATIONARY_CIRCLE_STYLE.strokeWeight, fillColor: STATIONARY_CIRCLE_STYLE.color, fillOpacity: faded ? 0.01 : STATIONARY_CIRCLE_STYLE.fillOpacity, clickable: true, zIndex: 9 });
      const marker = new google.maps.Marker({ map, position: { lat: s.lat, lng: s.lng }, zIndex: 35, title: s.title, label: { text: s.label, color: "#fff", fontSize: "10px", fontWeight: "700" }, icon: { path: "M -9,-9 9,-9 9,9 -9,9 z", scale: 1, fillColor: s.color, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2 } });
      circle.addListener("click", () => pickers.current.onPickStationary?.(s.id));
      marker.addListener("click", () => pickers.current.onPickStationary?.(s.id));
      stayObjs.current.set(s.id, { sig, objs: [circle, marker] });
    }
    for (const [id, v] of stayObjs.current) if (!seen.has(id)) { v.objs.forEach((o) => o.setMap(null)); stayObjs.current.delete(id); }
  }, [map, stationary, faded]);

  // Stationary checkpoints: created once per id, removed when gone; never part of a polyline.
  useEffect(() => {
    if (!map) return;
    const seen = new Set<string>();
    for (const c of checkpoints) {
      seen.add(c.id);
      const sig = `${key(c.lat)}|${key(c.lng)}|${c.radiusM ?? 0}|${c.label}|${c.title}|${c.warn ? 1 : 0}|${c.anchor ? 1 : 0}`;
      const cur = checkpointObjs.current.get(c.id);
      if (cur?.sig === sig) continue;
      cur?.objs.forEach((o) => o.setMap(null));
      const color = c.warn ? "#B45309" : "#15803D";
      const objs: { setMap: (m: google.maps.Map | null) => void }[] = [];
      if (c.radiusM) objs.push(new google.maps.Circle({ map, center: { lat: c.lat, lng: c.lng }, radius: c.radiusM, strokeColor: "#15803D", strokeOpacity: 0.7, strokeWeight: 1.5, fillColor: "#15803D", fillOpacity: 0.04, clickable: false, zIndex: 8 }));
      const marker = new google.maps.Marker({ map, position: { lat: c.lat, lng: c.lng }, zIndex: c.anchor ? 35 : 36, title: c.title, label: { text: c.label, color: "#fff", fontSize: "9px", fontWeight: "700" }, icon: { path: c.anchor ? "M -9,-9 9,-9 9,9 -9,9 z" : "M 0,-11 10,7 -10,7 z", scale: 1, fillColor: color, fillOpacity: 1, strokeColor: "#fff", strokeWeight: 2, labelOrigin: new google.maps.Point(0, c.anchor ? 0 : 2) } });
      marker.addListener("click", () => pickers.current.onPickCheckpoint?.(c.id));
      objs.push(marker);
      checkpointObjs.current.set(c.id, { sig, objs });
    }
    for (const [id, v] of checkpointObjs.current) if (!seen.has(id)) { v.objs.forEach((o) => o.setMap(null)); checkpointObjs.current.delete(id); }
  }, [map, checkpoints]);

  // The view changes ONLY here: the first time there is something to show, and on an explicit command.
  useEffect(() => {
    if (!map) return;
    const L = latest.current;
    const fitAll = () => {
      const pts = [...L.persons.map((p) => p), ...L.shops, ...L.route, ...L.recorded, ...L.routes.flatMap((r) => [...r.points, ...(r.start ? [r.start] : []), ...(r.end ? [r.end] : [])])];
      if (!pts.length) return false;
      const b = new google.maps.LatLngBounds();
      pts.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
      map.fitBounds(b, 50);
      google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 16) map.setZoom(16); });
      return true;
    };
    if (!fitted.current && (L.persons.length || L.shops.length || L.route.length || L.routes.length)) { fitted.current = fitAll(); }
    if (handled.current === command.token) return;
    handled.current = command.token;
    if (command.token === 0) return;
    if (command.kind === "fit") fitAll();
    else if (command.kind === "route") {
      const r = L.routes.find((x) => x.id === command.id);
      const pts = r ? [...r.points, ...(r.start ? [r.start] : []), ...(r.end ? [r.end] : [])] : [];
      if (pts.length) { const b = new google.maps.LatLngBounds(); pts.forEach((p) => b.extend(p)); map.fitBounds(b, 60); google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 17) map.setZoom(17); }); }
    } else if (command.kind === "area") {
      const pts = command.points ?? [];
      if (pts.length === 1) { map.panTo(pts[0]!); map.setZoom(17); }
      else if (pts.length > 1) { const b = new google.maps.LatLngBounds(); pts.forEach((p) => b.extend(p)); map.fitBounds(b, 80); google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 17) map.setZoom(17); }); }
    } else {
      const p = command.kind === "person" ? L.persons.find((x) => x.id === command.id) : L.shops.find((x) => x.id === command.id);
      if (p) { map.panTo({ lat: p.lat, lng: p.lng }); map.setZoom(17); }
    }
  }, [map, command, persons, shops, route, routes]);

  if (!GOOGLE_BROWSER_KEY) return <div role="status" className="flex items-center justify-center rounded-xl border border-border bg-muted/40 p-6 text-sm text-muted-foreground" style={{ height }}>The live map needs the Google Maps browser key (NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY).</div>;
  return (
    <div ref={wrap} className="relative" style={{ height }}>
      <div ref={box} className="size-full rounded-xl" role="application" aria-label="Live tracking map" />
      {error ? <p className="absolute inset-x-2 top-2 rounded-lg bg-[#FEF2F2] p-2 text-xs text-[#B91C1C]">{error}</p> : null}
    </div>
  );
}

export const TrackingMap = memo(TrackingMapImpl);
