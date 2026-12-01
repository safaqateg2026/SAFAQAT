"use client";

import { FormEvent, useEffect, useRef, useState } from "react";

type View = "loading" | "start" | "sent" | "link" | "preparing" | "enroll" | "login" | "login-code" | "ready" | "complete" | "error";
type Setup = { secret: string; otpAuthUri: string };

const ownerEmail = "safaqat.eg2026@gmail.com";

async function post(path: string, body: Record<string, string>): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const response = await fetch(path, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) };
}

export default function OwnerBootstrapPage() {
  const token = useRef("");
  const [view, setView] = useState<View>("loading");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [emailCode, setEmailCode] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [smtpAvailable, setSmtpAvailable] = useState(false);
  const [message, setMessage] = useState("");
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);

  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const timer = window.setTimeout(() => setRetryAfterSeconds(value => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [retryAfterSeconds]);

  useEffect(() => {
    let alive = true;
    async function initialize() {
      const fragment = window.location.hash.slice(1);
      if (fragment) {
        window.history.replaceState(window.history.state, "", window.location.pathname);
        token.current = /^[a-f0-9]{64}$/.test(fragment) ? fragment : "";
        if (!token.current) {
          if (alive) { setView("error"); setMessage("The setup link is invalid or expired. · رابط الإعداد غير صالح أو منتهي."); }
          return;
        }
        if (alive) setView("link");
        return;
      }
      const response = await fetch("/api/owner/session", { cache: "no-store", credentials: "same-origin" }).catch(() => null);
      if (!alive) return;
      if (response?.ok) {
        const data = await response.json().catch(() => ({}));
        setSmtpAvailable(data.smtpTestAvailable === true);
        setView("ready");
      } else setView("start");
    }
    void initialize();
    return () => { alive = false; };
  }, []);

  async function startBootstrap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setView("loading");
    const result = await post("/api/owner/bootstrap/start", { email: ownerEmail, membershipNumber: "000000" }).catch(() => null);
    if (typeof result?.data.retryAfterSeconds === "number") setRetryAfterSeconds(result.data.retryAfterSeconds);
    if (result?.ok && result.data.deliveryStatus === "smtp_accepted") {
      setView("sent");
      setMessage("The mail server accepted the secure setup email. Check the official mailbox. · قبل خادم البريد رسالة الإعداد الآمن. تحقق من البريد الرسمي.");
    } else if (result?.data.deliveryStatus === "cooldown" || result?.data.deliveryStatus === "rate_limited") {
      setView("error");
      setMessage(result.data.deliveryStatus === "cooldown"
        ? "A delivery was just requested. Retry when the countdown ends. · طُلب الإرسال للتو. أعد المحاولة عند انتهاء العد التنازلي."
        : "The hourly delivery limit was reached. Retry when the countdown ends. · تم بلوغ حد الإرسال بالساعة. أعد المحاولة عند انتهاء العد التنازلي.");
    } else if (result?.data.deliveryStatus === "setup_in_progress") {
      setView("error");
      setMessage("Owner setup is already in progress. Use the latest secure link. · إعداد المالك جارٍ بالفعل. استخدم أحدث رابط آمن.");
    } else {
      setView("error");
      setMessage(result?.data.deliveryStatus === "failed"
        ? "SMTP did not accept the setup email. No valid setup link was created. Retry after the countdown. · لم يقبل SMTP رسالة الإعداد. لم يُنشأ رابط صالح. أعد المحاولة بعد انتهاء العد التنازلي."
        : "The secure setup request could not be completed. Try again later. · تعذر إكمال طلب الإعداد الآمن. حاول لاحقًا.");
    }
  }

  async function completeBootstrap(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token.current) return;
    setView("loading");
    const result = await post("/api/owner/bootstrap/complete", { token: token.current, code: mfaCode }).catch(() => null);
    if (result?.ok) {
      token.current = "";
      setSetup(null);
      setMfaCode("");
      setSmtpAvailable(result.data.smtpTestAvailable === true);
      setView("ready");
      setMessage("Owner identity verified and MFA enrolled. · تم التحقق من هوية المالك وتسجيل المصادقة المتعددة.");
    } else {
      setView("enroll");
      setMessage(result?.status === 401
        ? "That authenticator code was not accepted. Enter the current six-digit code. · رمز تطبيق المصادقة غير صحيح؛ أدخل الرمز الحالي."
        : "The setup could not be completed. The one-time link may have expired. · تعذر إكمال الإعداد؛ ربما انتهت صلاحية الرابط.");
    }
  }

  async function prepareBootstrap() {
    if (!token.current) return;
    setView("preparing");
    const result = await post("/api/owner/bootstrap/prepare", { token: token.current }).catch(() => null);
    if (result?.ok && typeof result.data.secret === "string" && typeof result.data.otpAuthUri === "string") {
      setSetup({ secret: result.data.secret, otpAuthUri: result.data.otpAuthUri });
      setView("enroll");
    } else {
      setView("error");
      setMessage("The setup link was already used or expired. · استُخدم رابط الإعداد أو انتهت صلاحيته.");
    }
  }

  async function startLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setView("loading");
    const result = await post("/api/owner/auth/start", { email: ownerEmail }).catch(() => null);
    if (result?.ok && typeof result.data.challengeId === "string") {
      setChallengeId(result.data.challengeId);
      setView("login-code");
      setMessage("A sign-in code was sent to the official mailbox. It expires in 120 seconds. · أُرسل رمز الدخول إلى البريد الرسمي، وتنتهي صلاحيته خلال 120 ثانية.");
    } else {
      setView("login");
      setMessage("Owner sign-in is unavailable. · تسجيل دخول المالك غير متاح.");
    }
  }

  async function verifyLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setView("loading");
    const result = await post("/api/owner/auth/verify", { challengeId, emailCode, mfaCode }).catch(() => null);
    if (result?.ok) {
      setSmtpAvailable(result.data.smtpTestAvailable === true);
      setEmailCode("");
      setMfaCode("");
      setView("ready");
      setMessage("Owner signed in with email verification and MFA. · تم تسجيل دخول المالك بالتحقق من البريد والمصادقة المتعددة.");
    } else {
      setView("login-code");
      setMessage("Sign-in failed or the code expired. Request a new code. · تعذر تسجيل الدخول أو انتهت صلاحية الرمز. اطلب رمزًا جديدًا.");
    }
  }

  async function sendSmtpTest() {
    setView("loading");
    const result = await post("/api/operations/gmail-smtp-test", {}).catch(() => null);
    setSmtpAvailable(false);
    if (result?.ok) {
      setView("complete");
      setMessage("One test email was delivered to the official mailbox. The one-time test flag is now disabled. · تم إرسال رسالة اختبار واحدة إلى البريد الرسمي وتعطيل صلاحية الاختبار.");
    } else {
      setView("error");
      setMessage("The one-time SMTP test failed and is now disabled. · تعذر اختبار SMTP لمرة واحدة وتم تعطيل الاختبار.");
    }
  }

  async function logout() {
    await post("/api/owner/logout", {}).catch(() => null);
    setView("start");
    setMessage("Signed out. · تم تسجيل الخروج.");
  }

  const buttonStyle = { minHeight: 48, border: 0, borderRadius: 12, padding: "10px 18px", background: "#e9c46a", color: "#2b1035", fontWeight: 700, cursor: "pointer" as const };
  const inputStyle = { width: "100%", minHeight: 48, padding: "10px 12px", borderRadius: 10, border: "1px solid #b99350", background: "#fff", color: "#23122a", fontSize: 16 };

  return <main dir="auto" style={{ minHeight: "100dvh", boxSizing: "border-box", display: "grid", placeItems: "center", padding: "24px 16px", background: "#24082b", color: "#fff", fontFamily: "Arial, sans-serif" }}>
    <section style={{ width: "min(100%, 540px)", boxSizing: "border-box", border: "2px solid #d7ad53", borderRadius: 22, padding: "clamp(20px, 5vw, 34px)", background: "#32103d", boxShadow: "0 12px 40px #120319" }}>
      <header style={{ textAlign: "center" }}>
        <p style={{ color: "#e9c46a", fontWeight: 800, letterSpacing: 1 }}>SAFAQAT · صفقات</p>
        <h1 style={{ fontSize: "clamp(22px, 5vw, 30px)" }}>Secure owner setup · إعداد المالك الآمن</h1>
        <p>Verified owner: <bdi>{ownerEmail}</bdi></p>
        <p>Reserved membership number: <strong>000000</strong></p>
      </header>

      {(view === "start" || view === "error") && <div style={{ display: "grid", gap: 14 }}>
        <p>Public subscriber registration stays closed. · يظل تسجيل المشتركين العام مغلقًا.</p>
        {view === "error" && <p role="alert">{message}</p>}
        <form onSubmit={startBootstrap}><button style={{ ...buttonStyle, opacity: retryAfterSeconds > 0 ? 0.65 : 1 }} type="submit" disabled={retryAfterSeconds > 0}>
          {retryAfterSeconds > 0 ? `Retry in ${retryAfterSeconds}s · أعد المحاولة خلال ${retryAfterSeconds}ث` : "Start one-time secure setup · بدء الإعداد الآمن لمرة واحدة"}
        </button></form>
        <form onSubmit={startLogin}><button style={{ ...buttonStyle, background: "transparent", color: "#e9c46a", border: "1px solid #e9c46a" }} type="submit">Owner sign in · دخول المالك</button></form>
      </div>}

      {view === "sent" && <div style={{ display: "grid", gap: 14 }}>
        <p role="status" aria-live="polite">{message}</p>
        <p>The one-time link expires in 10 minutes. · تنتهي صلاحية الرابط لمرة واحدة خلال 10 دقائق.</p>
        <form onSubmit={startBootstrap}><button style={{ ...buttonStyle, opacity: retryAfterSeconds > 0 ? 0.65 : 1 }} type="submit" disabled={retryAfterSeconds > 0}>
          {retryAfterSeconds > 0 ? `Resend in ${retryAfterSeconds}s · أعد الإرسال خلال ${retryAfterSeconds}ث` : "Resend setup email · إعادة إرسال رسالة الإعداد"}
        </button></form>
      </div>}

      {view === "link" && <div style={{ display: "grid", gap: 14 }}>
        <p>The one-time link is ready. Continue only if you requested owner setup. · الرابط لمرة واحدة جاهز. تابع فقط إذا طلبت إعداد حساب المالك.</p>
        <button type="button" onClick={() => void prepareBootstrap()} style={buttonStyle}>Continue secure setup · متابعة الإعداد الآمن</button>
      </div>}

      {view === "enroll" && setup && <form onSubmit={completeBootstrap} style={{ display: "grid", gap: 14 }}>
        <p>Set up an authenticator app, then enter its current code to finish provisioning. · أعد تطبيق مصادقة ثم أدخل رمزه الحالي لإكمال التهيئة.</p>
        <label>Authenticator setup URI<input readOnly value={setup.otpAuthUri} style={inputStyle} onFocus={event => event.currentTarget.select()} /></label>
        <label>Secret for manual authenticator entry<input readOnly value={setup.secret} style={{ ...inputStyle, direction: "ltr", fontFamily: "monospace" }} onFocus={event => event.currentTarget.select()} /></label>
        <label>Current authenticator code · رمز تطبيق المصادقة الحالي<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} style={{ ...inputStyle, direction: "ltr" }} /></label>
        <button style={buttonStyle} type="submit">Verify MFA and provision owner · تحقق من MFA وأنشئ حساب المالك</button>
      </form>}

      {view === "login" && <form onSubmit={startLogin}><button style={buttonStyle} type="submit">Send email sign-in code · إرسال رمز الدخول للبريد</button></form>}

      {view === "login-code" && <form onSubmit={verifyLogin} style={{ display: "grid", gap: 14 }}>
        <label>Email code · رمز البريد<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={emailCode} onChange={event => setEmailCode(event.target.value.replace(/\D/g, "").slice(0, 6))} style={{ ...inputStyle, direction: "ltr" }} /></label>
        <label>Authenticator code · رمز تطبيق المصادقة<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={mfaCode} onChange={event => setMfaCode(event.target.value.replace(/\D/g, "").slice(0, 6))} style={{ ...inputStyle, direction: "ltr" }} /></label>
        <button style={buttonStyle} type="submit">Verify and sign in · تحقق وسجل الدخول</button>
      </form>}

      {(view === "ready" || view === "complete") && <div style={{ display: "grid", gap: 14 }}>
        <p>Authenticated owner session · جلسة مالك موثقة</p>
        {smtpAvailable && <button type="button" onClick={() => void sendSmtpTest()} style={buttonStyle}>Send the one-time SMTP test · إرسال اختبار SMTP لمرة واحدة</button>}
        {!smtpAvailable && view !== "complete" && <p>The one-time SMTP test is unavailable or already used. · اختبار SMTP لمرة واحدة غير متاح أو استُخدم.</p>}
        <button type="button" onClick={() => void logout()} style={{ ...buttonStyle, background: "transparent", color: "#e9c46a", border: "1px solid #e9c46a" }}>Sign out · تسجيل الخروج</button>
      </div>}

      {(view === "loading" || view === "preparing") && <p role="status">Working securely… · جارٍ التنفيذ الآمن…</p>}
      {message && view !== "error" && view !== "sent" && <p role="status" aria-live="polite">{message}</p>}
    </section>
  </main>;
}
