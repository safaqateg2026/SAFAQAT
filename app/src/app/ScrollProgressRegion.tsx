"use client";

import { type ReactNode, useEffect, useRef } from "react";
import "./ScrollProgressRegion.css";

type Props = { topLabel: string } & (
  { children: ReactNode; scrollLabel: string; page?: false } |
  { children?: never; scrollLabel?: never; page: true }
);

export default function ScrollProgressRegion({ children, scrollLabel, topLabel, page = false }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = page ? document.scrollingElement : viewport.current;
    const body = page ? document.body : content.current;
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
    const source = page ? window : element;
    source.addEventListener("scroll", schedule, { passive: true });
    measure();

    return () => {
      observer.disconnect();
      source.removeEventListener("scroll", schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [page]);

  function backToTop() {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = page ? document.querySelector<HTMLElement>("main") : viewport.current;
    target?.focus({ preventScroll: true });
    (page ? window : viewport.current)?.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  }

  const button = <button ref={control} className={page ? "safaqat-scroll-top safaqat-scroll-top-page" : "safaqat-scroll-top"}
    type="button" hidden aria-label={topLabel} onClick={backToTop}>
    <span aria-hidden="true">↑</span>
  </button>;

  if (page) return button;

  return <div className="safaqat-scroll-region">
    <div className="safaqat-scroll-viewport" ref={viewport} role="region" aria-label={scrollLabel} tabIndex={0}>
      <div ref={content}>{children}</div>
    </div>
    <div className="safaqat-scroll-dock">{button}</div>
  </div>;
}
