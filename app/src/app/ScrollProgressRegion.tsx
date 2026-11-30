"use client";

import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import "./ScrollProgressRegion.css";
import { scrollProgress } from "./scrollProgress";

type Props = { topLabel: string } & (
  { children: ReactNode; scrollLabel: string; page?: false } |
  { children?: never; scrollLabel?: never; page: true }
);

type ScrollTarget = RefObject<HTMLElement | null>;
type ControlProps = { topLabel: string } & (
  { page: true; viewport?: never; content?: never } |
  { page?: false; viewport: ScrollTarget; content: ScrollTarget }
);

export function ScrollToTop({ topLabel, page = false, viewport, content }: ControlProps) {
  const control = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = page ? document.scrollingElement : viewport?.current;
    const body = page ? document.body : content?.current;
    const button = control.current;
    if (!element || !body || !button) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const progress = scrollProgress(element.scrollTop, element.scrollHeight, element.clientHeight);
      button.hidden = progress === 0;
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
  }, [page, viewport, content]);

  function backToTop() {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = page ? document.querySelector<HTMLElement>("main") : viewport?.current;
    target?.focus({ preventScroll: true });
    (page ? window : viewport?.current)?.scrollTo({ top: 0, behavior: reducedMotion ? "instant" : "smooth" });
  }

  return <button ref={control} className={page ? "safaqat-scroll-top safaqat-scroll-top-page" : "safaqat-scroll-top"}
    type="button" hidden aria-label={topLabel} onClick={backToTop}>
    <span aria-hidden="true">↑</span>
  </button>;

}

export default function ScrollProgressRegion({ children, scrollLabel, topLabel, page = false }: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  if (page) return <ScrollToTop topLabel={topLabel} page />;

  return <div className="safaqat-scroll-region">
    <div className="safaqat-scroll-viewport" ref={viewport} role="region" aria-label={scrollLabel} tabIndex={0}>
      <div ref={content}>{children}</div>
    </div>
    <div className="safaqat-scroll-dock"><ScrollToTop topLabel={topLabel} viewport={viewport} content={content} /></div>
  </div>;
}
