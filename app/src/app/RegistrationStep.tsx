"use client";

import { type ReactNode, useEffect, useRef } from "react";
import type { Language } from "./landingMessages";

export default function RegistrationStep({ enabled, index, title, activeStep, locked, language, children }: {
  enabled: boolean;
  index: number;
  title: string;
  activeStep: number;
  locked: boolean;
  language: Language;
  children: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const previousActive = useRef<number>(null);
  const completed = index < activeStep;
  const current = index === activeStep;
  const ar = language === "ar";

  useEffect(() => {
    if (previousActive.current !== activeStep && details.current) {
      details.current.open = current;
    }
    previousActive.current = activeStep;
  }, [activeStep, current]);

  if (!enabled) return children;

  const label = locked ? (ar ? "قادم" : "Locked") :
    completed ? (ar ? "مكتمل" : "Completed") :
    current ? (ar ? "الحالي" : "Current") : null;
  const header = <>
    <span className="registration-step-marker" aria-hidden="true">{completed ? "✓" : index}</span>
    <strong>{title}</strong>
    {label && <span className="registration-step-status">{label}</span>}
  </>;
  const state = completed ? "completed" : current ? "current" : locked ? "locked" : "available";

  return <div className="registration-step" data-state={state}>
    {locked && <div className="registration-step-locked">{header}</div>}
      <details ref={details} hidden={locked}>
        <summary aria-current={current ? "step" : undefined}>{header}</summary>
        <fieldset className="registration-step-content" disabled={locked}>{children}</fieldset>
      </details>
  </div>;
}
