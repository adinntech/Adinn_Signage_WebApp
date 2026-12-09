"use client";

import dynamic from "next/dynamic";
import type { MapViewProps } from "./map-view";

const loadingBox = () => <div role="status" className="flex h-[460px] items-center justify-center rounded-xl border border-border bg-muted/40 text-sm text-muted-foreground">Loading map…</div>;
const GoogleMapView = dynamic(() => import("./google-map-view"), { ssr: false, loading: loadingBox });
const OsmMapView = dynamic(() => import("./map-view"), { ssr: false, loading: loadingBox });

/**
 * The map every screen uses. With NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY set it is the real Google map; without it the free
 * OpenStreetMap view is shown so nothing breaks. Both need the browser, so they load on the client only.
 */
export function AllocationMap(props: MapViewProps) {
  return process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ? <GoogleMapView {...props} /> : <OsmMapView {...props} />;
}
