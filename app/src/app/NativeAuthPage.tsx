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
  const [purpose, setPurpose] = useState("");
  const [pendingVerification, setPendingVerification] = useState<{ tokenHash: string; type: string } | null>(null);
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
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    const accessToken = fragment.get("access_token") ?? "";
    const refreshToken = fragment.get("refresh_token") ?? "";
    if (accessToken && refreshToken && action) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
      const flowType = fragment.get("type");
      if ((action === "confirm" && ["signup", "email"].includes(flowType ?? "")) ||
          (action === "reset" && flowType === "recovery")) {
        setWorking(true);
        void fetch("/api/auth/supabase/session", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ access_token: accessToken, refresh_token: refreshToken }) })
          .then(response => {
            if (!response.ok) throw new Error("confirmation_failed");
            if (action === "reset") {
              setPurpose("password_reset");
              setMessage(language === "ar" ? "أنشئ كلمة مرور جديدة." : "Choose a new password.");
            } else setMessage(language === "ar" ? "تم تأكيد البريد وتفعيل الحساب. يمكنك تسجيل الدخول." : "Email confirmed. Your account is active; you can sign in.");
          })
          .catch(() => setMessage(language === "ar" ? "تعذر إكمال التأكيد." : "Confirmation could not be completed."))
          .finally(() => setWorking(false));
      } else setMessage(language === "ar" ? "هذا الرابط غير صالح أو انتهت صلاحيته." : "This link is invalid or has expired.");
      return;
    }
    const paramsToken = new URLSearchParams(window.location.search);
    const tokenHash = paramsToken.get("token_hash") ?? "";
    const flowType = paramsToken.get("type") ?? "";
    if (tokenHash && action) {
      window.history.replaceState(window.history.state, "", window.location.pathname);
      if (!((action === "confirm" && ["signup", "email"].includes(flowType)) ||
          (action === "reset" && flowType === "recovery"))) {
        setMessage(language === "ar" ? "هذا الرابط غير صالح أو انتهت صلاحيته." : "This link is invalid or has expired.");
        return;
      }
      setPendingVerification({ tokenHash, type: flowType });
      setPurpose("confirm_link");
      return;
    }
    if (action && (fragment.has("error") || paramsToken.has("error"))) setMessage(language === "ar" ? "الرابط غير صالح أو انتهت صلاحيته." : "The link is invalid or has expired.");
  // The fragment is intentionally read once, then removed from browser history.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [action]);

  async function verifyEmailLink() {
    if (!pendingVerification || working) return;
    setWorking(true);
    try {
      const response = await fetch("/api/auth/supabase/verify", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token_hash: pendingVerification.tokenHash, type: pendingVerification.type }),
      });
      if (!response.ok) throw new Error("verification_failed");
      setPendingVerification(null);
      if (pendingVerification.type === "recovery") {
        setPurpose("password_reset");
        setMessage(language === "ar" ? "أنشئ كلمة مرور جديدة." : "Choose a new password.");
      } else {
        setPurpose("confirmed");
        setMessage(language === "ar" ? "تم تأكيد البريد وتفعيل الحساب." : "Email confirmed. Your account is active.");
      }
    } catch {
      setMessage(language === "ar" ? "الرابط غير صالح أو انتهت صلاحيته." : "The link is invalid or has expired.");
    } finally { setWorking(false); }
  }

  async function submitAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working) return;
    setWorking(true);
    const values = new FormData(event.currentTarget);
    const deleting = action === "delete";
    const response = await fetch(deleting ? "/api/auth/supabase/delete" : "/api/auth/supabase/reset", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(deleting ? {} : { password: values.get("password"), confirmPassword: values.get("confirmPassword") }),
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
      {purpose === "confirm_link" && <button type="button" className="safaqat-native-auth-submit" disabled={working} onClick={() => void verifyEmailLink()}>{ar ? "تأكيد ومتابعة" : "Confirm and continue"}</button>}
      {(action === "reset" && purpose === "password_reset") && <form className="safaqat-native-auth-form" onSubmit={event => void submitAction(event)}>
        <label>{ar ? "كلمة المرور الجديدة" : "New password"}<input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        <label>{ar ? "تأكيد كلمة المرور" : "Confirm password"}<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>
        <button className="safaqat-native-auth-submit" disabled={working}>{ar ? "حفظ كلمة المرور" : "Save password"}</button>
      </form>}
      {action === "delete" && purpose === "delete_account" && <form className="safaqat-native-auth-form" onSubmit={event => void submitAction(event)}><p>{ar ? "سيُحذف حساب الدخول المستقل. إن كانت له عضوية سوق قائمة، فستُعطّل بيانات الدخول وتبقى سجلات العضوية للمراجعة والاحتفاظ القانوني." : "The independent login account will be deleted. If it is linked to an existing marketplace membership, sign-in will be disabled and membership records will remain subject to retention review."}</p><button className="safaqat-native-auth-submit" disabled={working}>{ar ? "تأكيد الحذف" : "Confirm deletion"}</button></form>}
      <a className="safaqat-native-auth-link" href="/auth/?mode=login">{ar ? "العودة لتسجيل الدخول" : "Back to sign in"}</a>
    </section>}
  </main>;
}
