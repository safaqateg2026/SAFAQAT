"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { normalizeEgyptPhone } from "../../../shared/egyptPhone.mjs";
import type { Language } from "./landingMessages";

type Progress = {
  deliveryReady: boolean;
  authorizedPhone: string | null;
  challenge: { id: string; phone: string; sent: boolean; expiresIn: number; resendIn: number; attemptsRemaining: number } | null;
};

const route = "/api/auth/google/phone/";

function normalizeCode(value: string) {
  return value.normalize("NFKC")
    .replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16))
    .replace(/[^0-9]/g, "")
    .slice(0, 6);
}
const copy = {
  ar: {
    title: "تفويض رقم الهاتف عبر البريد الإلكتروني",
    phone: "رقم الهاتف المحمول", code: "رمز التأكيد", send: "أرسل رمز التأكيد", resend: "إعادة الإرسال",
    confirm: "تأكيد الرمز", change: "تغيير الرقم", authorized: "تم تفويض رقم الهاتف عبر البريد الإلكتروني",
    distinction: "التفويض عبر البريد الإلكتروني لا يثبت ملكية رقم الهاتف.",
    blocked: "إرسال رموز البريد الإلكتروني غير متاح حالياً.",
    loading: "جارٍ تحميل حالة التفويض…", verifyGoogle: "وثّق حساب Google أولاً.",
    sent: "أرسلنا رمزاً إلى بريد Google الموثّق.", wrong: "الرمز غير صالح أو منتهي الصلاحية.",
    wait: "انتظر دقيقة قبل طلب رمز آخر.", error: "تعذر إكمال التفويض. حاول مرة أخرى.",
    expired: "انتهت صلاحية الرمز. اطلب رمزاً جديداً.",
    hourly: "بلغت حد إرسال الرموز لهذه الساعة. حاول مرة أخرى لاحقاً.",
    daily: "بلغت خدمة التفويض حد الإرسال اليومي. حاول مرة أخرى بعد منتصف الليل بالتوقيت العالمي.",
    paste: "لصق الرمز", manualPaste: "اضغط مطولًا في خانة الرمز للصق.", attempts: "المحاولات المتبقية", close: "إلغاء تغيير الرقم",
  },
  en: {
    title: "Authorize your mobile number by email",
    phone: "Mobile number", code: "Confirmation code", send: "Email a confirmation code", resend: "Resend code",
    confirm: "Confirm code", change: "Change number", authorized: "Mobile number authorized by email",
    distinction: "Email authorization does not verify phone-number ownership.",
    blocked: "Email code delivery is currently unavailable.",
    loading: "Loading authorization status…", verifyGoogle: "Verify your Google account first.",
    sent: "We sent a code to your verified Google email.", wrong: "The code is invalid or expired.",
    wait: "Wait one minute before requesting another code.", error: "Authorization could not be completed. Try again.",
    expired: "The code has expired. Request a new code.",
    hourly: "The hourly email limit was reached. Try again later.",
    daily: "The daily email limit was reached. Try again after midnight UTC.",
    paste: "Paste code", manualPaste: "Press and hold in the code field to paste.", attempts: "Attempts remaining", close: "Cancel number change",
  },
};

export default function EmailPhoneAuthorization({ language, verified, onAuthorized, initialPhone = "" }: {
  language: Language;
  verified: boolean; initialPhone?: string;
  onAuthorized: (phone: string | null) => void;
}) {
  const text = copy[language];
  const [progress, setProgress] = useState<Progress | null>(null);
  const [phone, setPhone] = useState(initialPhone);
  const [entry, setEntry] = useState<{ challengeId: string; value: string } | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  const focusedChallenge = useRef<string>(undefined);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"wrong" | "expired" | "wait" | "hourly" | "daily" | "error" | "manualPaste" | "">("");

  const recover = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(route + "status", { cache: "no-store", signal });
    if (!response.ok) throw new Error("status_unavailable");
    const value: Progress = await response.json();
    if (!signal?.aborted) setProgress(value);
  }, []);

  useEffect(() => {
    if (!verified) return;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void recover(controller.signal).catch(() => {
          if (!controller.signal.aborted) { setProgress(null); setStatus("error"); }
        });
      }
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("online", refresh);
    const channel = "BroadcastChannel" in window ? new BroadcastChannel("safaqat-enrollment") : null;
    if (channel) channel.onmessage = refresh;
    return () => {
      controller.abort();
      channel?.close();
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [verified, recover]);

  const challenge = verified ? progress?.challenge : null;
  const challengeId = challenge?.id;
  const code = entry && entry.challengeId === challengeId ? entry.value : "";
  const focusChallengeId = challenge?.sent && !editing && progress?.deliveryReady ? challengeId : undefined;
  useEffect(() => {
    if (!focusChallengeId || busy || focusedChallenge.current === focusChallengeId) return;
    const input = codeInput.current;
    if (!input) return;
    const focus = () => {
      input.focus({ preventScroll: true });
      if (document.activeElement === input) focusedChallenge.current = focusChallengeId;
    };
    focus();
    const section = input.closest("details");
    if (section && !section.open) section.addEventListener("toggle", focus, { once: true });
    return () => section?.removeEventListener("toggle", focus);
  }, [focusChallengeId, busy]);
  useEffect(() => {
    if (!challenge) return;
    const seconds = challenge.resendIn || challenge.expiresIn;
    const timer = window.setTimeout(() => {
      if (seconds >= challenge.expiresIn) setStatus("expired");
      void recover().catch(() => setStatus("error"));
    }, seconds * 1000 + 250);
    return () => clearTimeout(timer);
  }, [challenge, recover]);

  const authorized = verified ? progress?.authorizedPhone : null;
  useEffect(() => {
    onAuthorized(authorized ?? null);
  }, [authorized, onAuthorized]);

  const showingCode = Boolean(challenge?.sent && !editing && progress?.deliveryReady);
  const locked = Boolean(authorized && !editing && !challenge);
  const number = locked ? authorized!.slice(3) : challenge && !editing ? challenge.phone.slice(3) : phone;
  const valid = /^1[0125][0-9]{8}$/.test(number);

  const canConfirm = !busy && /^[0-9]{6}$/.test(code) && Boolean(challenge?.attemptsRemaining);

  async function submit(action: "start" | "confirm") {
    if (!verified || !progress?.deliveryReady || submitting.current || (action === "confirm" && !canConfirm)) return;
    submitting.current = true;
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(route + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "start" ? { phone: "+20" + number } : { id: challenge?.id, code }),
      });
      if (response.ok) {
        if (action === "confirm" && "BroadcastChannel" in window) {
          const channel = new BroadcastChannel("safaqat-enrollment");
          channel.postMessage("refresh");
          channel.close();
        }
        setProgress(await response.json());
        setEntry(null);
        setEditing(false);
      } else {
        const failure = await response.json();
        setStatus(failure.error === "resend_cooldown" ? "wait" :
          failure.error === "email_rate_limited" ? "hourly" :
          failure.error === "email_daily_limit" ? "daily" :
          failure.error === "code_invalid_or_expired" ? "wrong" : "error");
        await recover().catch(() => {});
      }
    } catch {
      setStatus("error");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function pasteCode() {
    try {
      const value = normalizeCode(await navigator.clipboard.readText());
      if (value.length !== 6 || !challengeId) throw new Error("invalid_clipboard");
      setEntry({ challengeId, value });
      setStatus("");
    } catch {
      setStatus("manualPaste");
    }
    codeInput.current?.focus();
  }

  return <section className="registration-contact-section" aria-label={text.title}>
    <div className="registration-phone-row" dir="ltr">
      <span className="registration-country-code">+20</span>
      <input type="tel" inputMode="tel" autoComplete="tel-national" maxLength={24}
        aria-label={text.phone} value={number} readOnly={locked || Boolean(challenge && !editing)}
        disabled={!verified || !progress || busy} onChange={event => setPhone(normalizeEgyptPhone(event.target.value))} />
      {locked ? <button type="button" disabled className="registration-phone-authorized" aria-label={text.authorized}>
        <span aria-hidden="true">✓</span>
      </button> : <button type="button" onClick={() => void submit("start")}
        disabled={!verified || !progress?.deliveryReady || !valid || busy || Boolean(challenge?.resendIn)}>
        {challenge && !editing ? text.resend : text.send}
      </button>}
    </div>
    <input type="hidden" name="draftPhone" value={number} />
    <input type="hidden" name="phone" value={authorized ?? ""} />
    {showingCode && <div className="registration-otp-row">
      <input ref={codeInput} type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr"
        aria-label={text.code} disabled={busy || !challenge?.attemptsRemaining} placeholder={text.code} value={code}
        onChange={event => { if (challengeId) setEntry({ challengeId, value: normalizeCode(event.target.value) }); }}
        onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void submit("confirm");
          }
        }} />
      <button type="button" className="registration-otp-paste" aria-label={text.paste} disabled={busy}
        onClick={() => void pasteCode()}>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
          <rect x="7" y="7" width="13" height="13" rx="2" />
          <path d="M16 4H6a2 2 0 0 0-2 2v10" />
        </svg>
      </button>
      <button type="button" onClick={() => void submit("confirm")}
        disabled={!canConfirm}>{text.confirm}</button>
    </div>}
    <p className="registration-integration-status" role="status">
      {status ? text[status] : !verified ? text.verifyGoogle : !progress ? text.loading :
        locked ? text.authorized : !progress.deliveryReady ? text.blocked : showingCode ? text.sent : ""}
      {showingCode && <> {text.attempts} {challenge?.attemptsRemaining}</>}
    </p>
    <p className="registration-integration-status">{text.distinction}</p>
    {(locked || (challenge && !editing)) && <div className="registration-google-actions">
      <button type="button" disabled={busy} onClick={() => { setEntry(null); setPhone((challenge?.phone ?? authorized ?? "").slice(3)); setEditing(true); setStatus(""); }}>{text.change}</button>
    </div>}
    {editing && (authorized || challenge) && <button type="button" disabled={busy} onClick={() => { setEditing(false); setStatus(""); }}>{text.close}</button>}
  </section>;
}
