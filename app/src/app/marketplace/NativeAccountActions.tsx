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

  async function signOut() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/native/logout", {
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
      const response = await fetch("/api/auth/native/delete/request", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      setMessage(response.ok
        ? (ar ? "إذا كان الحساب مؤهلًا، ستصلك رسالة لتأكيد طلب الحذف. لن يحدث الحذف قبل فتح الرابط." : "If the account can be deleted, a confirmation link will be emailed. Nothing is deleted until you open it.")
        : (ar ? "تعذر بدء طلب الحذف. أعد المحاولة." : "Could not start the deletion request. Please try again."));
      setConfirming(false);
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
      <p>{ar ? "سيُرسل رابط تأكيد إلى البريد. إذا كان الحساب مرتبطًا بملف سوق، تُحفظ بيانات العضوية للمراجعة القانونية ولا تُحذف تلقائيًا." : "A confirmation link will be emailed. If the account is linked to a marketplace profile, membership data is retained for legal review and is not automatically deleted."}</p>
      <button className="mp-gold" type="button" disabled={busy} onClick={() => void requestDeletion()}>
        {ar ? "إرسال رابط التأكيد" : "Send confirmation link"}
      </button>
      <button className="mp-text" type="button" disabled={busy} onClick={() => setConfirming(false)}>
        {ar ? "إلغاء" : "Cancel"}
      </button>
    </div>}
    <p role="status" aria-live="polite">{message}</p>
  </section>;
}
