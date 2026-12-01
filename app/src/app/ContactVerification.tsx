"use client";
import { useEffect, useRef, useState } from "react";
import { normalizeEgyptPhone } from "../../../shared/egyptPhone.mjs";
import {
  startPhoneVerification,
  readPhoneVerification,
  cancelPhoneVerification
} from "./phoneVerificationClient";
import type { Language } from "./landingMessages";
import { registrationMessages } from "./registrationMessages";
import ContextHelp from "./ContextHelp";

export function PhoneVerification({ language, locked = false }: { language: Language; locked?: boolean }) {
  const copy = registrationMessages[language];
  const ar = language === "ar";

  const enabled =
    process.env.NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED === "true";

  const [phone, setPhone] = useState("");
  const [phase, setPhase] = useState<
    "idle" | "starting" | "waiting" | "verified" | "error"
  >("idle");
  const [link, setLink] = useState("");
  const [expiresAt, setExpiresAt] = useState(0);
  const operation = useRef<AbortController | null>(null);
  const polling = useRef<AbortController | null>(null);
  const cancelling = useRef(false);

  const fullPhone = `+20${phone}`;
  const validPhone = /^1[0-9]{9}$/.test(phone);


  useEffect(() => {
    return () => operation.current?.abort();
  }, []);

  useEffect(() => {
    if (phase !== "waiting") return;

    const controller = new AbortController();
    polling.current = controller;
    let timer: ReturnType<typeof setTimeout>;

    async function check() {
      if (controller.signal.aborted) return;

      if (Date.now() >= expiresAt * 1000) {
        setPhase("error");
        setLink("");
        return;
      }

      try {
        const verified = await readPhoneVerification(
          fullPhone,
          controller.signal
        );

        if (controller.signal.aborted) return;

        if (Date.now() >= expiresAt * 1000) {
          setPhase("error");
          setLink("");
          return;
        }

        if (verified) {
          setPhase("verified");
          setLink("");
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;

        if (error instanceof Error &&
            error.message === "verification_expired") {
          setPhase("error");
          setLink("");
          return;
        }
      }

      if (!controller.signal.aborted) {
        timer = setTimeout(check, 5000);
      }
    }

    timer = setTimeout(check, 5000);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [phase, fullPhone, expiresAt]);

  useEffect(() => {
    if (phase !== "verified" && phase !== "waiting") return;

    const expire = () => {
      if (Date.now() >= expiresAt * 1000) {
        polling.current?.abort();
        setLink("");
        setPhase("error");
      }
    };

    const timer = setTimeout(
      expire,
      Math.max(0, expiresAt * 1000 - Date.now())
    );

    document.addEventListener("visibilitychange", expire);
    window.addEventListener("focus", expire);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
      window.removeEventListener("focus", expire);
    };
  }, [phase, expiresAt]);

  async function begin() {
    if (locked || !enabled || !validPhone || cancelling.current ||
        phase === "starting" || phase === "waiting" ||
        phase === "verified") return;

    operation.current?.abort();

    const controller = new AbortController();
    operation.current = controller;

    setPhase("starting");
    setLink("");

    try {
      const result = await startPhoneVerification(
        fullPhone,
        controller.signal
      );

      if (controller.signal.aborted) return;

      setExpiresAt(result.expiresAt);
      setLink(result.whatsappUrl);
      setPhase("waiting");
    } catch {
      if (!controller.signal.aborted) setPhase("error");
    }
  }

  async function cancel() {
    if (cancelling.current) return;
    cancelling.current = true;
    polling.current?.abort();
    operation.current?.abort();
    setPhase("starting");
    setLink("");

    try {
      await cancelPhoneVerification(fullPhone);
      setExpiresAt(0);
      setPhase("idle");
    } catch {
      setPhase("error");
    } finally {
      cancelling.current = false;
    }
  }

  const status = locked ? (ar ? "وثّق بريدك الإلكتروني أولاً." : "Verify your email first.") :
    !enabled ? copy.phoneVerificationUnavailable :
    phase === "starting" ? (ar ? "جارٍ الاتصال بالخادم…" : "Connecting…") :
    phase === "waiting" ? (ar ? "أرسل الرسالة عبر واتساب وانتظر التأكيد." : "Send the WhatsApp message and wait for confirmation.") :
    phase === "verified" ? (ar ? "تم توثيق رقم الهاتف" : "Phone verified") :
    phase === "error" ? (ar ? "تعذر إكمال التحقق. حاول مرة أخرى." : "Verification could not complete. Try again.") :
    (ar ? "أدخل رقم الهاتف للتحقق عبر واتساب." : "Enter your phone number to verify through WhatsApp.");

  return <section className="registration-contact-section" aria-label={copy.phoneVerification}>
    <div className="registration-phone-help-layout">
    <div className="registration-phone-row" dir="ltr">
      <span className="registration-country-code">+20</span>
      <input type="tel" value={phone} required pattern="1[0-9]{9}" maxLength={24}
        autoComplete="tel-national" aria-label={copy.phone}
        disabled={locked || phase === "starting" || phase === "waiting" || phase === "verified"}
        onChange={event => {
          operation.current?.abort();
          setPhone(normalizeEgyptPhone(event.target.value));
          setPhase("idle");
          setLink("");
        }} />
      <button type="button"
        disabled={locked || !enabled || !validPhone || phase === "starting" || phase === "waiting" || phase === "verified"}
        onClick={() => void begin()}>
        {phase === "verified" ? <span style={{ color: "#22c55e" }}>✓</span> : copy.verifyPhone}
      </button>
    </div>
    <ContextHelp label={copy.help} text={copy.phoneVerificationHelp} />
    </div>
    <input type="hidden" name="phone" value={phone ? fullPhone : ""} />
    <p className="registration-integration-status" role="status">{status}</p>
    {enabled && phase === "waiting" && link &&
      <a href={link} target="_blank" rel="noopener noreferrer">
        {ar ? "فتح واتساب وإرسال رسالة التحقق" : "Open WhatsApp and send verification message"}
      </a>}
    {enabled && (phase === "waiting" || phase === "verified") &&
      <button type="button" onClick={() => void cancel()}>
        {ar ? "تغيير رقم الهاتف" : "Change phone number"}
      </button>}
  </section>;
}

export function GmailVerification({ language, role, googleEnabled = false, verifiedEmail = "",
  onConfirmed }: {
  language: Language; role: string; googleEnabled?: boolean; verifiedEmail?: string;
  onConfirmed?: (email: string | null) => void;
}) {
  const copy = registrationMessages[language];
  const ar = language === "ar";
  const verifiedLabel = ar ? "تم توثيق البريد الإلكتروني" : "Email verified";
  const [email, setEmail] = useState(verifiedEmail);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [challenge, setChallenge] = useState<{ id: string; expiresAt: number; deliveryReady: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [serverVerifiedEmail, setServerVerifiedEmail] = useState("");
  const effectiveVerifiedEmail = serverVerifiedEmail || verifiedEmail;
  useEffect(() => {
    setEmail(verifiedEmail);
    setConfirmed(false);
    setError("");
    onConfirmed?.(null);
  }, [verifiedEmail, onConfirmed]);
  useEffect(() => {
    if (!googleEnabled || verifiedEmail) return;
    const controller = new AbortController();
    void fetch("/api/auth/email/registration/status", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(result => {
        if (controller.signal.aborted || !result) return;
        if (result.state === "pending" && result.role === role && result.deliveryReady === true && result.expiresAt * 1000 > Date.now()) {
          setEmail(result.email);
          setChallenge({ id: result.id, expiresAt: result.expiresAt, deliveryReady: true });
        } else if (result.state === "verified" && result.role === role) {
          setServerVerifiedEmail(result.email);
        }
      }).catch(() => {});
    return () => controller.abort();
  }, [googleEnabled, verifiedEmail, role]);
  useEffect(() => {
    if (!challenge) return;
    const timer = window.setTimeout(() => {
      if (Date.now() >= challenge.expiresAt * 1000) { setChallenge(null); setCode(""); setError(ar ? "انتهت صلاحية الرمز." : "The code has expired."); }
    }, Math.max(0, challenge.expiresAt * 1000 - Date.now()));
    return () => clearTimeout(timer);
  }, [challenge, ar]);
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const matchesVerifiedEmail = Boolean(effectiveVerifiedEmail) && email.trim().toLowerCase() === effectiveVerifiedEmail.trim().toLowerCase();
  function confirmEmail() {
    if (!matchesVerifiedEmail) {
      setConfirmed(false);
      setError(ar ? "يجب أن يطابق البريد المحدد البريد الذي تم التحقق منه." : "The selected email must match the verified address.");
      return;
    }
    setError("");
    setConfirmed(true);
    onConfirmed?.(verifiedEmail);
  }
  async function requestCode() {
    if (!validEmail || !googleEnabled || busy) return;
    setBusy(true); setError(""); setChallenge(null); setCode("");
    try {
      const response = await fetch("/api/auth/email/registration/start", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), role }) });
      const result = await response.json();
      if (!response.ok || result.deliveryReady !== true || typeof result.id !== "string") throw new Error("delivery");
      setChallenge({ id: result.id, expiresAt: result.expiresAt, deliveryReady: true });
    } catch { setError(ar ? "تعذر إرسال الرمز. تحقق من البريد أو حاول لاحقاً." : "Could not send a code. Check the email address or try again later."); }
    finally { setBusy(false); }
  }
  async function verifyCode() {
    if (!challenge || Date.now() >= challenge.expiresAt * 1000 || !/^\d{6}$/.test(code) || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/auth/email/registration/confirm", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: challenge.id, code }) });
      if (!response.ok) throw new Error("code");
      const result = await response.json();
      if (result.state !== "verified" || result.email !== email.trim().toLowerCase()) throw new Error("identity");
      setServerVerifiedEmail(result.email);
      onConfirmed?.(result.email);
      setChallenge(null); setCode(""); setConfirmed(true);
    } catch { setError(ar ? "الرمز غير صالح أو منتهي الصلاحية." : "The code is invalid or expired."); }
    finally { setBusy(false); }
  }
  return <section className="registration-contact-section" aria-label={copy.gmailVerification}>
    <label className="registration-email-autofill-label">{copy.email}
      <input name="email" type="email" autoComplete="email" inputMode="email" dir="ltr"
        aria-label={copy.email} aria-describedby="registration-email-status" required maxLength={254}
        value={email} onChange={event => { setEmail(event.target.value); setServerVerifiedEmail(""); setConfirmed(false); setError(""); onConfirmed?.(null); }} />
    </label>
    {effectiveVerifiedEmail && matchesVerifiedEmail ? <>
      {confirmed ? <>
        <p className="registration-integration-status" role="status">{verifiedLabel}</p>
        <button type="button" disabled className="registration-email-verified" aria-label={verifiedLabel}>
          <span aria-hidden="true">✓</span>
        </button>
      </> : <button type="button" className="registration-email-confirm" disabled={!matchesVerifiedEmail}
        onClick={confirmEmail}>{ar ? "تأكيد هذا البريد الإلكتروني" : "Confirm this email"}</button>}
    </> : <>
      {!challenge && <button type="button" className="registration-email-confirm" disabled={!googleEnabled || !validEmail || busy}
        onClick={() => void requestCode()}>{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "إرسال رمز إلى البريد" : "Email me a verification code")}</button>}
      {challenge && <div className="registration-otp-row">
        <input type="text" inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} required
          value={code} disabled={busy} aria-label={ar ? "رمز البريد الإلكتروني" : "Email verification code"}
          onChange={event => setCode(event.target.value.replace(/[^0-9٠-٩۰-۹]/g, "").slice(0, 6).normalize("NFKC").replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16)))} />
        <button type="button" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void verifyCode()}>
          {busy ? (ar ? "جارٍ التحقق…" : "Verifying…") : (ar ? "تأكيد الرمز" : "Verify code")}
        </button>
        <p role="status">{ar ? "الرمز صالح لمدة 120 ثانية." : "This code expires in 120 seconds."}</p>
      </div>}
    </>}
    {!googleEnabled && <p id="gmail-unavailable" className="registration-integration-status" role="status">
      {ar ? "التسجيل العام غير متاح حاليًا. لن يُرسل رمز حتى تفتح متطلبات التسجيل." : "Public enrollment is currently closed. No code will be sent until its requirements are enabled."}
    </p>}
    <p id="registration-email-status" className="registration-integration-status" role="status">
      {error || (confirmed ? verifiedLabel : effectiveVerifiedEmail && !matchesVerifiedEmail
        ? (ar ? "يجب أن يطابق البريد المحدد البريد الذي تم التحقق منه." : "The selected email must match the verified address.")
        : effectiveVerifiedEmail
          ? (ar ? "أكد البريد المحدد قبل طلب رمز التحقق." : "Confirm the selected email before requesting a verification code.")
        : (ar ? "اختر بريدًا محفوظًا أو أدخله يدويًا؛ سنرسل رمز التحقق بعد تأكيدك." : "Choose a saved email or enter it manually; we will send a code after your request."))}
    </p>
    {error && <p className="registration-integration-status" role="alert">{error}</p>}
  </section>;
}
