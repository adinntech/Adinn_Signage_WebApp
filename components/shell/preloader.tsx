"use client";

/**
 * Start-up screen of the whole CRM: shown on every full page load for a few seconds (and until the session has been
 * checked), then faded out. Moving between pages does not bring it back (the root layout stays mounted).
 * NEXT_PUBLIC_PRELOADER_MS sets the time in milliseconds; 0 switches it off (used by the browser tests).
 */
import { useEffect, useState } from "react";
import { AdinnLogo } from "@/components/shell/adinn-logo";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import "./preloader.css";

/** The four sides of the sign box, in turning order: logo and "SIGNAGE" take turns. */
const FACES = ["front", "right", "back", "left"] as const;

/** One wave of 720 units repeated across 2880 (two screen widths). */
const WAVE = "M0 160 Q180 70 360 160 T720 160 T1080 160 T1440 160 T1800 160 T2160 160 T2520 160 T2880 160";
/** Glow dots: [left %, size px, seconds to rise, seconds already risen]. Fixed values, so server and browser agree. */
const SPARKS = [
  [6, 4, 4.2, 1], [13, 6, 5.4, 3.1], [21, 3, 3.8, 2.2], [29, 5, 4.8, 0.6], [37, 3, 5.8, 4],
  [46, 4, 4.4, 2.8], [55, 3, 5.2, 1.4], [63, 6, 4.6, 3.6], [71, 3, 3.9, 0.9], [79, 5, 5.6, 2.4],
  [87, 4, 4.1, 3.3], [94, 3, 5, 1.8],
] as const;

const SHOW_MS = Number(process.env.NEXT_PUBLIC_PRELOADER_MS || 2200);
/** A session check that never answers must not keep the app covered: the screens have their own loading states. */
const MAX_MS = 8000;
/** Matches `duration-[400ms]` below. */
const FADE_MS = 400;

export function Preloader() {
  const { status } = useAuth();
  const [elapsed, setElapsed] = useState<"none" | "min" | "max">("none");
  const [gone, setGone] = useState(SHOW_MS <= 0);
  const leaving = elapsed === "max" || (elapsed === "min" && status !== "loading");

  useEffect(() => {
    const min = window.setTimeout(() => setElapsed((v) => (v === "none" ? "min" : v)), SHOW_MS);
    const max = window.setTimeout(() => setElapsed("max"), Math.max(SHOW_MS, MAX_MS));
    return () => {
      window.clearTimeout(min);
      window.clearTimeout(max);
    };
  }, []);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setGone(true), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  if (gone) return null;
  return (
    <div
      role="status"
      aria-label="Loading Adinn Signage CRM"
      data-testid="app-preloader"
      className={cn("preloader-screen fixed inset-0 z-[200] flex items-center justify-center overflow-hidden text-white transition-opacity duration-[400ms]", leaving && "pointer-events-none opacity-0")}
    >
      <div aria-hidden="true">
        {[1, 2, 3].map((layer) => (
          <svg key={layer} className={`preloader-wave preloader-wave-${layer}`} viewBox="0 0 2880 320" preserveAspectRatio="none">
            <path d={`${WAVE} V320 H0 Z`} />
            <path d={WAVE} />
          </svg>
        ))}
        {SPARKS.map(([left, size, seconds, risen]) => (
          <span key={left} className="preloader-spark" style={{ left: `${left}%`, width: size, height: size, animationDuration: `${seconds}s`, animationDelay: `-${risen}s` }} />
        ))}
      </div>
      <div className="preloader-stage" aria-hidden="true">
        <div className="preloader-tilt">
          <div className="preloader-platform">
            <span className="preloader-halo" />
            <span className="preloader-ring" />
            <span className="preloader-ripple" />
            <span className="preloader-orbit" />
          </div>
          <div className="preloader-float">
            <div className="preloader-box">
              {FACES.map((face, index) => (
                <div key={face} className={cn("preloader-face", `preloader-${face}`, index % 2 === 1 && "preloader-blue")}>
                  {index % 2 === 0 ? (
                    <AdinnLogo className="size-full rounded-none shadow-none [&_img]:h-16" />
                  ) : (
                    <span className="preloader-word">SIGNAGE</span>
                  )}
                </div>
              ))}
              <div className="preloader-top" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
