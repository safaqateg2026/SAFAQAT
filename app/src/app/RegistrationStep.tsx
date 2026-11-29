"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { JourneyIcon } from "./MembershipCard";
import type { Language } from "./landingMessages";

export default function RegistrationStep({ enabled, index, title, activeStep, restoreStep, verifiedCount, locked, icon, language, children }: {
  enabled: boolean;
  index: number;
  title: string;
  activeStep: number; restoreStep?: number; verifiedCount: number;
  locked: boolean;
  icon: React.ComponentProps<typeof JourneyIcon>["name"];
  language: Language;
  children: ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const previousActive = useRef<number>(null);
  const completed = index <= verifiedCount;
  const current = index === activeStep;
  const ar = language === "ar";

  useEffect(() => {
    if (previousActive.current !== activeStep && details.current) {
      const restored = activeStep >= 3 && restoreStep && restoreStep >= 3;
      details.current.open = restored ? index === restoreStep : current;
    }
    previousActive.current = activeStep;
  }, [activeStep, current, index, restoreStep]);

  if (!enabled) return children;

  const label = locked ? (ar ? "قادم" : "Locked") :
    completed ? (ar ? "مكتمل" : "Completed") :
    current ? (ar ? "الحالي" : "Current") : null;
  const header = <>
    <span className="registration-step-marker" aria-hidden="true">{completed ? "✓" : index}</span>
    <span className="registration-step-icon"><JourneyIcon name={icon} /></span>
    <strong>{title}</strong>
    {label && <span className="registration-step-status">{locked && <JourneyIcon name="lock" />}{label}</span>}
  </>;
  const state = completed ? "completed" : current ? "current" : locked ? "locked" : "available";

  return <div className="registration-step" data-state={state}>
    {locked && <div className="registration-step-locked">{header}</div>}
      <details data-step={index} name="safaqat-registration-step" ref={details} hidden={locked}>
        <summary aria-current={current ? "step" : undefined}>{header}</summary>
        <fieldset className="registration-step-content" disabled={locked}>{children}</fieldset>
      </details>
  </div>;
}
