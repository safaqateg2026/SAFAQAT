"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "./content";

export default function NativeAccountActions({ language }: { language: Language }) {
  const router = useRouter();
  const ar = language === "ar";
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");

  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/supabase/logout", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (response.ok) router.push("/");
      else setMessage(ar ? "تعذر تسجيل الخروج. أعد المحاولة." : "Could not sign out. Please try again.");
    } catch {
      setMessage(ar ? "تعذر الاتصال بالخدمة." : "The service could not be reached.");
    } finally { setBusy(false); }
  }

  async function requestDeletion() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/supabase/delete", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }),
      });
      if (response.ok) {
        const result = await response.json();
        setMessage(result.state === "account_deleted_cleanup_pending"
          ? (ar ? "حُذف حساب الدخول، ويجري استكمال تنظيف سجل الموافقة." : "The sign-in account was deleted; consent-record cleanup is still pending.")
          : (ar ? "تم حذف حساب الدخول. قد تحتفظ سجلات العضوية بما يلزم وفق سياسة الاحتفاظ." : "Your sign-in account was deleted. Marketplace records may be retained as required by the retention policy."));
        setConfirming(false);
        setPassword("");
        router.push("/");
        return;
      }
      setMessage(response.status === 503
        ? (ar ? "طلب حذف الحساب غير متاح حاليًا." : "Account deletion is not available yet.")
        : response.status === 401
          ? (ar ? "كلمة المرور غير صحيحة أو انتهت الجلسة." : "The password is incorrect or the session expired.")
          : (ar ? "تعذر حذف الحساب. أعد المحاولة." : "Could not delete the account. Please try again."));
    } catch {
      setMessage(ar ? "تعذر الاتصال بالخدمة." : "The service could not be reached.");
    } finally { setBusy(false); }
  }

  return <section className="mp-account-actions" aria-label={ar ? "إدارة الحساب" : "Account controls"}>
    <button className="mp-text" type="button" disabled={busy} onClick={() => void signOut()}>
      {ar ? "تسجيل الخروج" : "Sign out"}
    </button>
    {!confirming ? <button className="mp-text" type="button" disabled={busy} onClick={() => setConfirming(true)}>
      {ar ? "طلب حذف الحساب" : "Request account deletion"}
    </button> : <div>
      <p>{ar ? "أدخل كلمة مرور SAFAQAT لتأكيد حذف حساب الدخول. قد تبقى سجلات العضوية وفق سياسة الاحتفاظ." : "Enter your SAFAQAT password to confirm deletion of the sign-in account. Marketplace records may remain under the retention policy."}</p>
      <label>{ar ? "كلمة مرور SAFAQAT" : "SAFAQAT password"}<input type="password" autoComplete="current-password" minLength={8} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} /></label>
      <button className="mp-gold" type="button" disabled={busy} onClick={() => void requestDeletion()}>
        {ar ? "تأكيد حذف الحساب" : "Confirm account deletion"}
      </button>
      <button className="mp-text" type="button" disabled={busy} onClick={() => setConfirming(false)}>
        {ar ? "إلغاء" : "Cancel"}
      </button>
    </div>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
