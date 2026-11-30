"use client";

import createGlobe from "cobe";
import { useEffect, useRef, useState } from "react";

// Mumbai (NSE, BSE) and the exchanges whose hours overlap with or follow India's.
const MUMBAI: [number, number] = [19.076, 72.8777];
const MARKERS: { location: [number, number]; size: number }[] = [
  { location: MUMBAI, size: 0.09 },
  { location: [40.7128, -74.006], size: 0.05 },   // New York
  { location: [51.5072, -0.1276], size: 0.05 },   // London
  { location: [35.6762, 139.6503], size: 0.05 },  // Tokyo
  { location: [1.3521, 103.8198], size: 0.04 },   // Singapore
  { location: [22.3193, 114.1694], size: 0.04 },  // Hong Kong
  { location: [25.2048, 55.2708], size: 0.04 },   // Dubai
  { location: [50.1109, 8.6821], size: 0.04 },    // Frankfurt
];
const ARCS = MARKERS.slice(1).map((m) => ({ from: MUMBAI, to: m.location }));

function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * A dotted WebGL globe with an emerald glow, centred on India. It turns on
 * its own, can be dragged, and stops drawing when scrolled out of view.
 * Without WebGL it shows a static SVG globe instead.
 */
export default function Globe({ className, size = 640, speed = 0.0032 }: {
  className?: string; size?: number; speed?: number;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; phi: number } | null>(null);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!webglAvailable()) { setFallback(true); return; }
    // cobe wraps its canvas in a div of its own, so the canvas is created
    // here rather than by React: React never has to remove a moved node.
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "A globe marking Mumbai and other stock exchanges");
    canvas.style.cssText = "width:100%;height:100%;cursor:grab;touch-action:pan-y";
    host.appendChild(canvas);

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.offsetWidth || size;
    // Start with India facing the viewer (cobe's angle for a longitude is
    // pi - (lon - pi/2)), a little early so it turns into view.
    let phi = Math.PI - ((MUMBAI[1] * Math.PI) / 180 - Math.PI / 2) - 0.35;
    let dragOffset = 0;
    let visible = true;
    let frame = 0;

    const globe = createGlobe(canvas, {
      devicePixelRatio: dpr,
      width: width * dpr,
      height: width * dpr,
      phi,
      theta: 0.3,
      dark: 1,
      diffuse: 1.4,
      mapSamples: 16000,
      mapBrightness: 5.5,
      mapBaseBrightness: 0.04,
      baseColor: [0.07, 0.16, 0.12],
      markerColor: [0.2, 0.83, 0.6],
      glowColor: [0.06, 0.45, 0.3],
      markers: MARKERS,
      arcs: ARCS,
      arcColor: [0.2, 0.83, 0.6],
      arcWidth: 0.6,
      arcHeight: 0.25,
      markerElevation: 0.01,
      opacity: 0.92,
    });

    const tick = () => {
      if (!drag.current && !reduce) phi += speed;
      globe.update({ phi: phi + dragOffset, width: width * dpr, height: width * dpr });
      frame = visible ? requestAnimationFrame(tick) : 0;
    };
    frame = requestAnimationFrame(tick);
    const fadeIn = window.setTimeout(() => setReady(true), 60);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !frame) frame = requestAnimationFrame(tick);
    });
    io.observe(canvas);
    const ro = new ResizeObserver(() => { width = canvas.offsetWidth || width; });
    ro.observe(canvas);

    const down = (e: PointerEvent) => {
      drag.current = { x: e.clientX, phi: dragOffset };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
    };
    const move = (e: PointerEvent) => {
      if (drag.current) dragOffset = drag.current.phi + (e.clientX - drag.current.x) / 180;
    };
    const up = () => { drag.current = null; canvas.style.cursor = "grab"; };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);

    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(fadeIn);
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      globe.destroy();
      host.replaceChildren();
    };
  }, [size, speed]);

  if (fallback) return <StaticGlobe className={className} />;
  return (
    <div ref={hostRef} className={className}
      style={{
        width: "100%", maxWidth: size, aspectRatio: "1",
        opacity: ready ? 1 : 0, transition: "opacity 1200ms ease",
      }} />
  );
}

/** Static fallback: an emerald wireframe sphere. */
export function StaticGlobe({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label="Globe" style={{ width: "100%", aspectRatio: "1" }}>
      <defs>
        <radialGradient id="sg-fill" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#10b981" stopOpacity="0.35" />
          <stop offset="1" stopColor="#050807" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="90" fill="url(#sg-fill)" stroke="rgb(52 211 153 / 0.5)" />
      {[20, 40, 60, 80].map((r) => (
        <ellipse key={`v${r}`} cx="100" cy="100" rx={r} ry="90" fill="none" stroke="rgb(52 211 153 / 0.18)" />
      ))}
      {[-60, -30, 0, 30, 60].map((y) => (
        <ellipse key={`h${y}`} cx="100" cy={100 + y} rx={Math.sqrt(90 * 90 - y * y)} ry="6" fill="none" stroke="rgb(52 211 153 / 0.18)" />
      ))}
      <circle cx="128" cy="86" r="4" fill="#34d399" />
    </svg>
  );
}
