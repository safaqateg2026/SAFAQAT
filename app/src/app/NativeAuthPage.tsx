"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import NativeAuthPanel, { type NativeAuthMode, type NativeRole } from "./NativeAuthPanel";
import type { Language } from "./marketplace/content";

const roles = new Set<NativeRole>(["consumer", "merchant", "supplier", "courier", "sales_representative", "factory"]);

export default function NativeAuthPage({ action }: { action?: "confirm" | "reset" | "delete" }) {
  const [language, setLanguage] = useState<Language>("ar");
  const [role, setRole] = useState<NativeRole>();
  const [mode, setMode] = useState<NativeAuthMode>("register");
  const [returnTo, setReturnTo] = useState("/marketplace/");
  const [token, setToken] = useState("");
  const [purpose, setPurpose] = useState("");
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");

  // Hydrate the static page from browser URL state and the email-link fragment.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem("safaqat-language") === "en") setLanguage("en");
    } catch { /* Arabic remains available as the default. */ }
    const params = new URLSearchParams(window.location.search);
    const requestedRole = params.get("role") as NativeRole | null;
    if (requestedRole && roles.has(requestedRole)) {
      setRole(requestedRole);
    }
    if (params.get("mode") === "login") {
      setMode("login");
    }
    const candidate = params.get("return_to");
    if (candidate && /^\/marketplace\/(?:account|orders|messages)\/?$/.test(candidate)) {
      setReturnTo(candidate);
    }
    const rawToken = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    if (!/^[a-f0-9]{64}$/.test(rawToken)) return;
    setToken(rawToken);
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (!action) return;
    void (async () => {
      if (action === "confirm") {
        setWorking(true);
        const response = await fetch("/api/auth/native/confirm", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: rawToken }) }).catch(() => null);
        setMessage(response?.ok ? (language === "ar" ? "تم تأكيد البريد وتفعيل الحساب. يمكنك تسجيل الدخول." : "Email confirmed. Your account is active; you can sign in.") : (language === "ar" ? "الرابط غير صالح أو انتهت صلاحيته." : "This link is invalid or has expired."));
        setWorking(false);
      } else {
        const response = await fetch("/api/auth/native/challenge", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: rawToken }) }).catch(() => null);
        if (response?.ok) {
          const result = await response.json();
          setPurpose(result.purpose);
          if (action === "delete" && result.purpose === "delete_account") setMessage(language === "ar" ? "راجع تأكيد حذف الحساب أدناه." : "Review the account deletion confirmation below.");
          else if (action === "reset" && ["password_reset", "migration"].includes(result.purpose)) setMessage(language === "ar" ? "أنشئ كلمة مرور جديدة." : "Choose a new password.");
          else setMessage(language === "ar" ? "هذا الرابط لا يطابق العملية." : "This link is for a different action.");
        } else setMessage(language === "ar" ? "الرابط غير صالح أو انتهت صلاحيته." : "This link is invalid or has expired.");
      }
    })();
  // The fragment is intentionally read once, then removed from browser history.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  async function submitAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    const values = new FormData(event.currentTarget);
    const deleting = action === "delete";
    const response = await fetch(deleting ? "/api/auth/native/delete/confirm" : "/api/auth/native/reset", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(deleting ? { token } : {
        token, password: values.get("password"), confirmPassword: values.get("confirmPassword"),
        termsAccepted: values.get("policy") === "on", privacyAcknowledged: values.get("policy") === "on", ageEligible: values.get("policy") === "on",
      }),
    }).catch(() => null);
    if (response?.ok) {
      const result = await response.json();
      setMessage(deleting
        ? result.state === "account_deleted" ? (language === "ar" ? "تم حذف حساب الدخول." : "The login account was deleted.") : (language === "ar" ? "أُوقف تسجيل الدخول؛ ستخضع سجلات العضوية للمراجعة والاحتفاظ القانوني." : "Sign-in was disabled; membership records remain subject to retention review.")
        : (language === "ar" ? "تم تحديث كلمة المرور. يمكنك تسجيل الدخول." : "Password updated. You can sign in."));
    } else setMessage(language === "ar" ? "تعذر إكمال العملية. تحقق من كلمة المرور أو حداثة الرابط." : "The request could not be completed. Check the password and link expiry.");
    setWorking(false);
  }

  const ar = language === "ar";
  return <main className="safaqat-native-page" dir={ar ? "rtl" : "ltr"} lang={language}>
    <header><Link className="safaqat-native-brand" href="/">صفقات <span>SAFAQAT</span></Link><button type="button" onClick={() => setLanguage(ar ? "en" : "ar")}>{ar ? "English" : "العربية"}</button></header>
    {action === undefined ? <NativeAuthPanel key={mode} language={language} role={role} mode={mode} returnTo={returnTo} /> : <section className="safaqat-native-auth safaqat-native-action">
      <h1>{action === "confirm" ? (ar ? "تأكيد البريد الإلكتروني" : "Confirm your email") : action === "reset" ? (ar ? "تحديث كلمة المرور" : "Update password") : (ar ? "حذف الحساب" : "Delete account")}</h1>
      <p aria-live="polite" role="status">{working ? (ar ? "جارٍ التحقق…" : "Checking…") : message}</p>
      {(action === "reset" && ["password_reset", "migration"].includes(purpose)) && <form className="safaqat-native-auth-form" onSubmit={event => void submitAction(event)}>
        <label>{ar ? "كلمة المرور الجديدة" : "New password"}<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        <label>{ar ? "تأكيد كلمة المرور" : "Confirm password"}<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        {purpose === "migration" && <label className="safaqat-native-auth-policy"><input type="checkbox" name="policy" required /><span>{ar ? "أوافق على الشروط وأقر بأني ١٨ عامًا أو أكثر وأقر بالاطلاع على إشعار الخصوصية." : "I accept the Terms, confirm I am 18 or older, and acknowledge the Privacy Notice."}</span></label>}
        <button className="safaqat-native-auth-submit" disabled={working}>{ar ? "حفظ كلمة المرور" : "Save password"}</button>
      </form>}
      {action === "delete" && purpose === "delete_account" && <form className="safaqat-native-auth-form" onSubmit={event => void submitAction(event)}><p>{ar ? "سيُحذف حساب الدخول المستقل. إن كانت له عضوية سوق قائمة، فستُعطّل بيانات الدخول وتبقى سجلات العضوية للمراجعة والاحتفاظ القانوني." : "The independent login account will be deleted. If it is linked to an existing marketplace membership, sign-in will be disabled and membership records will remain subject to retention review."}</p><button className="safaqat-native-auth-submit" disabled={working}>{ar ? "تأكيد الحذف" : "Confirm deletion"}</button></form>}
      <a className="safaqat-native-auth-link" href="/auth/?mode=login">{ar ? "العودة لتسجيل الدخول" : "Back to sign in"}</a>
    </section>}
  </main>;
}
