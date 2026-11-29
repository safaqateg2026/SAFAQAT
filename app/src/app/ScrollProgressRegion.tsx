"use client";

import { type ReactNode, useEffect, useRef } from "react";
import "./ScrollProgressRegion.css";

export default function ScrollProgressRegion({ children, scrollLabel, topLabel }: {
  children: ReactNode;
  scrollLabel: string;
  topLabel: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = viewport.current;
    const body = content.current;
    const button = control.current;
    if (!element || !body || !button) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const available = element.scrollHeight - element.clientHeight;
      const progress = available <= 0 ? 0 : Math.min(1, Math.max(0, element.scrollTop / available));
      button.hidden = available <= 0 || element.scrollTop <= Math.min(32, available / 2);
      button.style.setProperty("--scroll-progress", `${progress * 100}%`);
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    observer.observe(body);
    element.addEventListener("scroll", schedule, { passive: true });
    measure();

    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  function backToTop() {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    viewport.current?.focus({ preventScroll: true });
    viewport.current?.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  }

  return <div className="safaqat-scroll-region">
    <div className="safaqat-scroll-viewport" ref={viewport} role="region" aria-label={scrollLabel} tabIndex={0}>
      <div ref={content}>{children}</div>
    </div>
    <div className="safaqat-scroll-dock">
      <button ref={control} className="safaqat-scroll-top" type="button" hidden aria-label={topLabel} onClick={backToTop}>
        <span aria-hidden="true">↑</span>
      </button>
    </div>
  </div>;
}
