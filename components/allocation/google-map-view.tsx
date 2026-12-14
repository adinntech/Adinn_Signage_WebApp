"use client";

import { useEffect, useRef, useState } from "react";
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
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The real Google map (same look as Google Maps: roads, shop and landmark names, street view). Takes the same props as the
 * OpenStreetMap view so every screen that shows a map can use either.
 */
export default function GoogleMapView({ pins, origin, routes = [], onPick, height = 460, focusId = null, onPinClick, fitIds = null }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null);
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

  // Create the map once.
  useEffect(() => {
    let dead = false;
    (window as unknown as Record<string, unknown>).gm_authFailure = () => setError("Google rejected the map key for this website. In Google Cloud, allow this site's address (for example http://localhost:3000/*) on the browser key and turn on Maps JavaScript API.");
    loadGoogleMaps()
      .then(async () => {
        await google.maps.importLibrary("maps");
        await google.maps.importLibrary("marker");
        if (dead || !box.current) return;
        const m = new google.maps.Map(box.current, {
          center: { lat: 10.8505, lng: 78.6866 }, // Tamil Nadu
          zoom: 7,
          gestureHandling: "greedy", // the wheel zooms the map, as in Google Maps
          mapTypeControl: true,
          streetViewControl: true,
          fullscreenControl: true,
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
    const show = (m: google.maps.Marker, title: string, sub?: string, extra?: string) => {
      info.current?.setContent(`<div style="font:13px system-ui;max-width:240px"><strong>${esc(title)}</strong>${sub ? `<br>${esc(sub)}` : ""}${extra ? `<br>${extra}` : ""}</div>`);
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
  }, [map, pins, origin, routes, focusId, focused]);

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

  // Fly to the focused shop at street level and open its card.
  useEffect(() => {
    if (!map || !focused) return;
    map.panTo({ lat: focused.lat, lng: focused.lng });
    map.setZoom(Math.max(map.getZoom() ?? 0, 19));
    const t = setTimeout(() => { const m = markers.current.get(focused.id); if (m) { info.current?.setContent(`<div style="font:13px system-ui;max-width:240px"><strong>${esc(focused.name)}</strong>${focused.sub ? `<br>${esc(focused.sub)}` : ""}</div>`); info.current?.open({ map, anchor: m }); } }, 500);
    return () => clearTimeout(t);
  }, [map, focused]);

  return (
    <div style={{ height }} className="relative overflow-hidden rounded-xl border border-border">
      <div ref={box} style={{ height: "100%", width: "100%" }} />
      {!map && !error && <div role="status" className="absolute inset-0 flex items-center justify-center bg-muted/40 text-sm text-muted-foreground">Loading Google map…</div>}
      {error && <div role="alert" className="absolute inset-0 flex items-center justify-center bg-background p-6 text-center text-sm text-destructive">{error}</div>}
    </div>
  );
}
