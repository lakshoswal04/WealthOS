"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Counts from 0 to `to` once the element scrolls into view. Returns a ref
 * and the current value. Under reduced motion it shows the final value.
 */
export function useCountUp<T extends HTMLElement>(to: number, duration = 1600) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setValue(to); return; }
    let frame = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / duration);
        setValue(to * (1 - Math.pow(1 - k, 3)));
        if (k < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(frame); };
  }, [to, duration]);
  return [ref, value] as const;
}
