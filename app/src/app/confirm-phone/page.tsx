"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

export default function ConfirmPhonePage() {
  const token = useRef("");
  const submitted = useRef(false);
  const [state, setState] = useState("loading");

  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (value) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      token.current = /^[a-f0-9]{64}$/.test(value) ? value : "";
    }
    const timer = window.setTimeout(() => setState(token.current ? "ready" : "invalid"), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function confirm() {
    if (submitted.current || !token.current) return;
    submitted.current = true;
    setState("sending");
    try {
      const response = await fetch("/api/auth/google/phone/confirm-link", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.current }),
      });
      if (response.ok) {
        token.current = "";
        setState("confirmed");
        if ("BroadcastChannel" in window) {
          const channel = new BroadcastChannel("safaqat-enrollment");
          channel.postMessage("refresh");
          channel.close();
        }
      } else {
        setState(response.status === 401 ? "session" : "invalid");
      }
    } catch {
      setState("retry");
    } finally {
      submitted.current = false;
    }
  }

  return <main style={{ minHeight: "100dvh", background: "#24082b", color: "#fff4ff", padding: "2rem", textAlign: "center" }}>
    <h1>صفقات · SAFAQAT</h1>
    <h2>تفويض رقم الهاتف · Confirm mobile number</h2>
    {(state === "ready" || state === "retry" || state === "sending") &&
      <button type="button" onClick={() => void confirm()} disabled={state === "sending"}
        style={{ background: "#ffda70", color: "#24082b", border: 0, borderRadius: "1rem", minHeight: 48, padding: ".5rem 1rem" }}>
        {state === "sending" ? "جارٍ التأكيد · Confirming…" : "تأكيد التفويض · Confirm authorization"}
      </button>}
    <p role="status">
      {state === "confirmed" && "تم التفويض. عد إلى التسجيل. · Authorized. Return to your registration."}
      {state === "session" && "أكمل التحقق في نافذة التسجيل الأصلية. · Use the original registration browser, or request a new code after signing in."}
      {state === "invalid" && "الرابط غير صالح أو منتهي. · This link is invalid or expired."}
      {state === "retry" && "تعذر الاتصال. حاول مجددًا. · Could not connect. Try again."}
    </p>
    <Link prefetch={false} href="/" style={{ color: "#ffda70" }}>العودة إلى صفقات · Return to SAFAQAT</Link>
  </main>;
}
