"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { RegistrationRole } from "./RegistrationPreview";

const completionUrl = "/api/registration/complete";
const url = "/api/auth/google/phone/draft";
const names = new Set(["fullName", "businessName", "activityCode", "premisesAddress", "address",
  "governorateCode", "districtCode", "vehicleType", "consumerBirthDate", "latitude", "longitude", "draftPhone", "locationSource", "locationAccuracy", "locationTimestamp", "plateLetters", "plateDigits"]);

export type SubmissionReceipt = {
  id: string;
  role: RegistrationRole;
  acceptedAt: number;
  state: "active" | "pending_review";
  subscriberId?: string;
  membershipNumber?: string;
};
type Completion = { policyVersions?: Record<string, string>; submission?: SubmissionReceipt };

export type Draft = { completion?: Completion; role: RegistrationRole; fields: Record<string, string>; step: number; revision: number; scope: string; confirmations: string[] };

export default function RegistrationDraft({ role, language, children }: {
  role: RegistrationRole;
  language: "ar" | "en";
  children: (draft: Draft | undefined) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft | null>();
  const [status, setStatus] = useState("");
  const ar = language === "ar";

  useEffect(() => {
    const controller = new AbortController();
    let loaded = false;
    async function load() {
      if (loaded) return;
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        const result: Draft | null = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) {
          loaded = result?.role === role;
          if (!loaded || !result) {
            setDraft(null);
            return;
          }
          let completion: Completion | undefined;
          try {
            const availability = await fetch(completionUrl, { cache: "no-store", signal: controller.signal });
            if (availability.ok) completion = await availability.json();
          } catch {
            // Submission remains unavailable when readiness cannot be verified.
          }
          if (!controller.signal.aborted) setDraft({ ...result, completion });
        }
      } catch {
        if (!controller.signal.aborted) setDraft(null);
      }
    }
    void load();
    window.addEventListener("online", load);
    return () => { controller.abort(); window.removeEventListener("online", load); };
  }, [role]);

  useEffect(() => {
    const form = root.current?.querySelector("form");
    if (!form || !draft) return;
    const { scope, step: initialStep } = draft;
    const revision = { value: draft.revision };
    let timer = 0;
    let pending = "";
    let sent = "";
    let saving = false;
    let closed = false;
    let failed = false;
    let conflict = false;
    let confirming = false;
    const snapshot = () => {
      const fields: Record<string, string> = {};
      for (const field of Array.from(form.elements)) {
        if (field instanceof HTMLInputElement && names.has(field.name)) fields[field.name] = field.value;
      }
      return JSON.stringify({ fields, step: Number(form.dataset.registrationStage ?? initialStep) });
    };
    sent = snapshot();

    async function flush() {
      window.clearTimeout(timer);
      if (closed || saving || confirming || conflict || !pending || pending === sent) return;
      const value = pending;
      saving = true;
      failed = false;
      try {
        const response = await fetch(url, {
          method: "POST", cache: "no-store", keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...JSON.parse(value), revision: revision.value, scope }),
        });
        if (response.status === 409) {
          conflict = true;
          if (!closed) setStatus("conflict");
        } else if (!response.ok) {
          failed = true;
          if (!closed) setStatus("offline");
        } else {
          const saved = await response.json();
          revision.value = saved.revision;
          sent = value;
          if (!closed) setStatus("saved");
        }
      } catch {
        failed = true;
        if (!closed) setStatus("offline");
      } finally {
        saving = false;
        if (!failed && !conflict && value !== pending) void flush();
      }
    }

    function change() {
      pending = snapshot();
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void flush(), 450);
    }
    function transition() {
      pending = snapshot();
      void flush();
    }
    function visibility() {
      if (document.visibilityState === "hidden") transition();
      else if (pending !== sent) void flush();
    }

    async function confirm(event: Event) {
      event.preventDefault();
      const { section, nextStep, done } = (event as CustomEvent<{
        section: string; nextStep: number;
        done: (ok: boolean) => void
      }>).detail;

      if (closed || confirming || conflict) {
        done(false);
        return;
      }

      confirming = true;
      window.clearTimeout(timer);
      let ok = false;

      try {
        for (let i = 0; saving && i < 100; i++) {
          await new Promise(resolve => window.setTimeout(resolve, 100));
        }
        if (closed || saving || conflict) return;

        const data = JSON.parse(snapshot());
        data.step = nextStep;
        const value = JSON.stringify(data);

        const response = await fetch(url, {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...data, confirm: section, revision: revision.value, scope
          })
        });

        if (response.status === 409) {
          conflict = true;
          setStatus("conflict");
          return;
        }
        if (!response.ok) return;

        const saved = await response.json();
        revision.value = saved.revision;
        if (!saved.confirmations?.includes(section)) return;

        sent = value;
        pending = value;
        ok = true;
        setStatus("saved");
      } catch {
        setStatus("offline");
      } finally {
        confirming = false;
        done(ok);
        change();
      }
    }

    let submitting = false;
    async function submit(event: Event) {
      event.preventDefault();
      const { done } = (event as CustomEvent<{
        ageEligible?: boolean;
        done: (receipt?: SubmissionReceipt, error?: string) => void;
      }>).detail;
      const { ageEligible } = (event as CustomEvent<{ ageEligible?: boolean }>).detail;
      const policyVersions = draft?.completion?.policyVersions;
      if (closed || submitting || confirming || conflict || !policyVersions) {
        done(undefined, conflict ? "draft_conflict" : "registration_disabled");
        return;
      }

      submitting = true;
      window.clearTimeout(timer);
      try {
        for (let i = 0; saving && i < 100; i++) {
          await new Promise(resolve => window.setTimeout(resolve, 100));
        }
        if (closed || saving || conflict || JSON.stringify(JSON.parse(snapshot()).fields) !== JSON.stringify(JSON.parse(sent).fields)) {
          done(undefined, "draft_conflict");
          return;
        }
        confirming = true;
        const response = await fetch(completionUrl, {
          method: "POST", cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accepted: true, ...(ageEligible === true ? { ageEligible: true } : {}), revision: revision.value, policyVersions }),
        });
        const result = await response.json();
        const activated = result.submission?.state === "active" &&
          /^SFQ-[0-9A-F]{16}$/.test(result.submission.membershipNumber ?? "");
        if (response.ok && (activated || result.submission?.state === "pending_review")) {
          done(result.submission);
        } else {
          done(undefined, result.error);
        }
      } catch {
        done(undefined, "unavailable");
      } finally {
        confirming = false;
        submitting = false;
      }
    }

    form.addEventListener("safaqat-confirm-section", confirm);
    form.addEventListener("safaqat-submit-registration", submit);

    const observer = new MutationObserver(records => {
      if (records.some(record => record.attributeName === "data-registration-stage")) transition();
      else if (records.some(({ target }) => target instanceof HTMLInputElement && names.has(target.name))) change();
    });
    observer.observe(form, { subtree: true, attributes: true, attributeFilter: ["value", "data-registration-stage"] });
    form.addEventListener("input", change);
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", transition);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      transition();
      closed = true;
      window.clearTimeout(timer);
      observer.disconnect();
      form.removeEventListener("safaqat-confirm-section", confirm);
      form.removeEventListener("safaqat-submit-registration", submit);
      form.removeEventListener("input", change);
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", transition);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [draft]);

  return <div ref={root} className="registration-draft">
    {draft === undefined ? <p className="registration-draft-status" role="status">{ar ? "جارٍ استعادة التسجيل…" : "Restoring registration…"}</p> :
      draft && children(draft)}
    {(status === "offline" || status === "conflict" || draft === null) && <p className="registration-draft-status" role="status">
      {status === "conflict"
        ? (ar ? "تغيرت المسودة في جهاز أو تبويب آخر. أعد تحميل الصفحة لاستعادتها." : "This draft changed in another tab or device. Reload to restore it.")
        : (ar ? "تعذر الوصول إلى حفظ المسودة. تحقق من الاتصال وتسجيل الدخول." : "Draft storage is unavailable. Check your connection and sign-in.")}
    </p>}
  </div>;
}
