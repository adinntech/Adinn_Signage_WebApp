"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Map as MapIcon, Maximize2, Minimize2, PersonStanding } from "lucide-react";
import type { MapViewProps } from "./map-view";

/** The browser key (Maps JavaScript API only, restricted to this website in Google Cloud). Public by nature; never the backend key. */
export const GOOGLE_BROWSER_KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? "";

let loading: Promise<void> | null = null;
/** Loads Google Maps once for the whole app. */
export function loadGoogleMaps(): Promise<void> {
  if (typeof google !== "undefined" && typeof google.maps?.importLibrary === "function") return Promise.resolve();
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(GOOGLE_BROWSER_KEY)}&v=weekly&loading=async&language=en&region=IN&callback=__signageGmapsReady`;
    s.async = true;
    (window as unknown as Record<string, unknown>).__signageGmapsReady = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Google Maps could not be loaded. Check the internet connection")); };
    document.head.appendChild(s);
  });
  return loading;
}

/** Google-style teardrop pin (24 x 36, the tip at 12,36). */
export const PIN_PATH = "M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z";
const numberOf = (p: { label?: string | undefined; name: string }) => p.label ?? /^(d{1,3})./.exec(p.name)?.[1];
type Overlay = { setMap(map: google.maps.Map | null): void };

/** Compass bearing in degrees from one point to another (which way to face in Street View to look at the shop). */
const bearing = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
};

/** A point a number of metres away from another, in a compass direction. */
const moved = (p: { lat: number; lng: number }, metres: number, degrees: number) => {
  const r = Math.PI / 180;
  return { lat: p.lat + (metres * Math.cos(degrees * r)) / 111320, lng: p.lng + (metres * Math.sin(degrees * r)) / (111320 * Math.cos(p.lat * r)) };
};
/** Straight-line distance in metres (good enough for "which of these is closer"). */
const metresBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180;
  return Math.hypot((a.lat - b.lat) * 111320, (a.lng - b.lng) * 111320 * Math.cos(((a.lat + b.lat) / 2) * r));
};
/** Google's own road pictures carry Google's copyright; a shop's or temple's photo sphere carries its owner's. */
const isGoogleOwn = (d: google.maps.StreetViewPanoramaData) => /google/i.test(d.copyright ?? "");

/** The small card on a pin: the name, a detail line, and a button that opens the real Street View at that place. Built from DOM nodes, so no text needs escaping. */
function card(title: string, sub: string | undefined, onStreet: (() => void) | undefined): HTMLElement {
  const root = document.createElement("div");
  root.style.cssText = "font:13px system-ui;max-width:240px";
  const strong = document.createElement("strong");
  strong.textContent = title;
  root.appendChild(strong);
  if (sub) {
    root.appendChild(document.createElement("br"));
    root.appendChild(document.createTextNode(sub));
  }
  if (onStreet) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "Street view";
    b.style.cssText = "display:block;margin-top:6px;padding:3px 10px;border-radius:8px;border:1px solid #2563eb;color:#2563eb;background:#fff;font:600 12px system-ui;cursor:pointer";
    b.addEventListener("click", onStreet);
    root.appendChild(b);
  }
  return root;
}

/**
 * The real Google map (same look as Google Maps: roads, shop and landmark names, street view). Takes the same props as the
 * OpenStreetMap view so every screen that shows a map can use either.
 */
export default function GoogleMapView({ pins, origin, routes = [], onPick, height = 460, focusId = null, onPinClick, fitIds = null }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const pano = useRef<google.maps.StreetViewPanorama | null>(null);
  const street = useRef<google.maps.StreetViewService | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [inPano, setInPano] = useState(false);
  const [full, setFull] = useState(false);
  const [note, setNote] = useState("");
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const [error, setError] = useState<string | null>(null);
  const overlays = useRef<Overlay[]>([]);
  const info = useRef<google.maps.InfoWindow | null>(null);
  const markers = useRef(new Map<string, google.maps.Marker>());
  const fitSig = useRef("");
  const pick = useRef(onPick);
  useEffect(() => { pick.current = onPick; }, [onPick]);
  const pinClick = useRef(onPinClick);
  useEffect(() => { pinClick.current = onPinClick; }, [onPinClick]);
  // The pins the map fits to: the ones in fitIds when given (and found), else all.
  const fitKey = fitIds ? fitIds.join(",") : "";
  const focused = focusId ? pins.find((p) => p.id === focusId) : undefined;

  /** A short message over the map (it fades after a few seconds). */
  const say = useCallback((text: string) => {
    setNote(text);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(""), 5000);
  }, []);
  useEffect(() => () => { if (noteTimer.current) clearTimeout(noteTimer.current); }, []);

  /**
   * Opens Google's Street View near a place, preferring Google's own road pictures over a shop's or temple's photo sphere, turned to face it, with all the normal movement (arrows on the
   * road, click to go, drag to look, zoom). When Google has no pictures there it goes back to the map and says so.
   */
  const openStreet = useCallback((lat: number, lng: number, name: string) => {
    const p = pano.current;
    const s = street.current;
    if (!p || !s) return;
    const ask = (at: { lat: number; lng: number }, radius: number) =>
      s.getPanorama({ location: at, radius, preference: google.maps.StreetViewPreference.NEAREST, source: google.maps.StreetViewSource.OUTDOOR }).then((r) => r.data, () => null);
    const find = async () => {
      const nearest = await ask({ lat, lng }, 100);
      if (nearest && isGoogleOwn(nearest)) return nearest;
      // The nearest picture is somebody's photo sphere (a shop or temple inside): look for Google's road pictures around the place instead.
      const ring = [30, 60, 100].flatMap((m) => [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => moved({ lat, lng }, m, deg)));
      const own = (await Promise.all(ring.map((at) => ask(at, 25)))).filter((d): d is google.maps.StreetViewPanoramaData => !!d && isGoogleOwn(d) && !!d.location?.latLng);
      own.sort((a, b) => metresBetween({ lat, lng }, { lat: a.location!.latLng!.lat(), lng: a.location!.latLng!.lng() }) - metresBetween({ lat, lng }, { lat: b.location!.latLng!.lat(), lng: b.location!.latLng!.lng() }));
      return own[0] ?? nearest;
    };
    find()
      .then((data) => {
        const at = data?.location;
        if (!at?.pano || !at.latLng) throw new Error("no street view");
        p.setPano(at.pano);
        p.setPov({ heading: bearing({ lat: at.latLng.lat(), lng: at.latLng.lng() }, { lat, lng }), pitch: 0 });
        p.setZoom(1);
        p.setVisible(true);
      })
      .catch(() => { p.setVisible(false); say(`No Street View within 100 m of ${name}. Showing the map.`); });
  }, [say]);

  // Create the map once.
  useEffect(() => {
    let dead = false;
    (window as unknown as Record<string, unknown>).gm_authFailure = () => setError("Google rejected the map key for this website. In Google Cloud, allow this site's address (for example http://localhost:3000/*) on the browser key and turn on Maps JavaScript API.");
    loadGoogleMaps()
      .then(async () => {
        await google.maps.importLibrary("maps");
        await google.maps.importLibrary("marker");
        await google.maps.importLibrary("streetView");
        if (dead || !box.current) return;
        const m = new google.maps.Map(box.current, {
          center: { lat: 10.8505, lng: 78.6866 }, // Tamil Nadu
          zoom: 7,
          gestureHandling: "greedy", // the wheel zooms the map, as in Google Maps
          mapTypeControl: true,
          streetViewControl: true, // the little yellow person: drag it onto a road
          fullscreenControl: false, // the full-screen button over the map (below) also covers Street View
          clickableIcons: false,
          // A map ID makes it the vector map: tilt and rotate with the compass control, Ctrl + drag, or two fingers (like Google Maps 3D).
          mapId: process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID",
          rotateControl: true,
          tiltInteractionEnabled: true,
          headingInteractionEnabled: true,
        });
        m.addListener("click", (e: google.maps.MapMouseEvent) => {
          if (!pick.current || !e.latLng) return;
          pick.current(Math.round(e.latLng.lat() * 1e6) / 1e6, Math.round(e.latLng.lng() * 1e6) / 1e6);
        });
        // Street View: all the real movement and look-around controls.
        const p = m.getStreetView();
        p.setOptions({ addressControl: true, linksControl: true, panControl: true, zoomControl: true, fullscreenControl: false, enableCloseButton: true, clickToGo: true, scrollwheel: true, showRoadLabels: true, imageDateControl: true });
        p.addListener("visible_changed", () => setInPano(p.getVisible()));
        pano.current = p;
        street.current = new google.maps.StreetViewService();
        info.current = new google.maps.InfoWindow();
        setMap(m);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Google Maps could not be loaded"));
    return () => { dead = true; };
  }, []);

  useEffect(() => { map?.setOptions({ draggableCursor: onPick ? "crosshair" : "" }); }, [map, onPick]);

  // Draw pins, the start point and the route lines again whenever they change.
  useEffect(() => {
    if (!map) return;
    overlays.current.forEach((o) => o.setMap(null));
    overlays.current = [];
    markers.current.clear();
    const keep = (o: Overlay) => { overlays.current.push(o); return o; };
    const show = (m: google.maps.Marker, title: string, sub?: string) => {
      const at = m.getPosition();
      info.current?.setContent(card(title, sub, at ? () => openStreet(at.lat(), at.lng(), title) : undefined));
      info.current?.open({ map, anchor: m });
    };

    for (const r of routes) {
      const path = r.coords.map(([lat, lng]) => ({ lat, lng }));
      if (r.arrows) {
        // One short line per leg with an arrow in the middle, so the visiting order can be followed.
        for (let i = 1; i < path.length; i++) {
          keep(new google.maps.Polyline({ map, path: [path[i - 1]!, path[i]!], strokeColor: r.color, strokeOpacity: 0.85, strokeWeight: 3, clickable: false, icons: [{ icon: { path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW, scale: 3, strokeColor: r.color, fillColor: r.color, fillOpacity: 1 }, offset: "50%" }] }));
        }
      } else if (r.dashed) {
        // The short dashed walk from the road to the exact pin.
        keep(new google.maps.Polyline({ map, path, strokeOpacity: 0, clickable: false, zIndex: 6, icons: [{ icon: { path: "M 0,-1 0,1", strokeOpacity: 1, strokeColor: r.color, scale: 2.5 }, offset: "0", repeat: "9px" }] }));
      } else {
        keep(new google.maps.Polyline({ map, path, strokeColor: r.color, strokeOpacity: 0.9, strokeWeight: 5, clickable: false, zIndex: 5 }));
      }
    }

    for (const p of pins) {
      const isFocus = p.id === focusId;
      const m = keep(new google.maps.Marker({
        map, position: { lat: p.lat, lng: p.lng }, title: p.name, zIndex: isFocus ? 30 : 10,
        // A Google-style teardrop pin in the route's colour, numbered in visiting order.
        icon: { path: PIN_PATH, scale: isFocus ? 1.05 : 0.8, anchor: new google.maps.Point(12, 36), labelOrigin: new google.maps.Point(12, 12), fillColor: p.color, fillOpacity: 1, strokeColor: isFocus ? "#102449" : "#ffffff", strokeWeight: isFocus ? 2.5 : 1.5 },
        ...(numberOf(p) ? { label: { text: numberOf(p)!, color: "#ffffff", fontSize: "12px", fontWeight: "700" } } : {}),
      })) as google.maps.Marker;
      m.addListener("click", () => { show(m, p.name, p.sub); pinClick.current?.(p.id); });
      markers.current.set(p.id, m);
    }
    if (origin) {
      const o = keep(new google.maps.Marker({ map, position: { lat: origin.lat, lng: origin.lng }, title: origin.name, zIndex: 40 }) /* the standard red Google pin */) as google.maps.Marker;
      o.addListener("click", () => show(o, origin.name, origin.address ? `Start point · ${origin.address}` : "Start point"));
    }
  }, [map, pins, origin, routes, focusId, focused, openStreet]);

  // Show everything, unless a shop is focused (then the map stays on that shop).
  useEffect(() => {
    if (!map || focused) return;
    const own = fitKey ? pins.filter((p) => fitKey.split(",").includes(p.id)) : [];
    const pts = (own.length ? own : pins).map((p) => ({ lat: p.lat, lng: p.lng }));
    if (origin) pts.push({ lat: origin.lat, lng: origin.lng });
    if (!pts.length) return;
    // Fit only when the points really changed. Re-renders, hover/focus clearing or a refetch must not undo the user's zoom and pan.
    const sig = pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join("|");
    if (sig === fitSig.current) return;
    fitSig.current = sig;
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    map.fitBounds(b, 40);
    const once = google.maps.event.addListenerOnce(map, "idle", () => { if ((map.getZoom() ?? 0) > 14) map.setZoom(14); });
    return () => once.remove();
  }, [map, pins, origin, focused, fitKey]);

  // Fly to the focused shop at street level and open its card. When Street View is open, it moves to that shop too (the real street, not the old one).
  const fId = focused?.id;
  const fLat = focused?.lat;
  const fLng = focused?.lng;
  const fName = focused?.name;
  const fSub = focused?.sub;
  useEffect(() => {
    if (!map || fId === undefined || fLat === undefined || fLng === undefined) return;
    map.panTo({ lat: fLat, lng: fLng });
    map.setZoom(Math.max(map.getZoom() ?? 0, 19));
    if (pano.current?.getVisible()) openStreet(fLat, fLng, fName ?? "this shop");
    const t = setTimeout(() => { const m = markers.current.get(fId); if (m) { info.current?.setContent(card(fName ?? "", fSub, () => openStreet(fLat, fLng, fName ?? "this shop"))); info.current?.open({ map, anchor: m }); } }, 500);
    return () => clearTimeout(t);
  }, [map, fId, fLat, fLng, fName, fSub, openStreet]);

  // Full screen covers the map and Street View together; both must re-measure when it changes.
  useEffect(() => {
    if (!map) return;
    const on = () => {
      setFull(document.fullscreenElement === wrap.current);
      google.maps.event.trigger(map, "resize");
      if (pano.current) google.maps.event.trigger(pano.current, "resize");
    };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, [map]);

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else wrap.current?.requestFullscreen().catch(() => say("The browser did not allow full screen."));
  };
  const toggleStreet = () => {
    const p = pano.current;
    if (!p || !map) return;
    if (p.getVisible()) { p.setVisible(false); return; }
    const c = map.getCenter();
    const at = focused ?? (c ? { lat: c.lat(), lng: c.lng(), name: "the middle of the map" } : null);
    if (at) openStreet(at.lat, at.lng, at.name);
  };
  const barBtn = "flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-navy transition-colors hover:bg-brand-soft focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div ref={wrap} style={{ height }} className="relative overflow-hidden rounded-xl border border-border bg-surface [&:fullscreen]:rounded-none [&:fullscreen]:border-0">
      <div ref={box} style={{ height: "100%", width: "100%" }} />
      {map && (
        <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex flex-col items-center gap-1.5">
          <div role="toolbar" aria-label="Map view" className="pointer-events-auto flex divide-x divide-border overflow-hidden rounded-lg border border-border bg-surface/95 shadow-card backdrop-blur">
            <button type="button" aria-pressed={inPano} onClick={toggleStreet} className={barBtn} title={inPano ? "Back to the map" : "Walk the real street (Google Street View)"}>
              {inPano ? <MapIcon className="size-4" aria-hidden /> : <PersonStanding className="size-4 text-royal" aria-hidden />}
              {inPano ? "Back to map" : "Street view"}
            </button>
            <button type="button" aria-pressed={full} onClick={toggleFull} className={barBtn} title={full ? "Exit full screen (Esc)" : "Full screen"}>
              {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
              {full ? "Exit full screen" : "Full screen"}
            </button>
          </div>
          {note && <p role="status" className="pointer-events-auto max-w-[90%] rounded-lg bg-navy px-3 py-1.5 text-xs font-medium text-white shadow-card">{note}</p>}
        </div>
      )}
      {!map && !error && <div role="status" className="absolute inset-0 flex items-center justify-center bg-muted/40 text-sm text-muted-foreground">Loading Google map…</div>}
      {error && <div role="alert" className="absolute inset-0 flex items-center justify-center bg-background p-6 text-center text-sm text-destructive">{error}</div>}
    </div>
  );
}
