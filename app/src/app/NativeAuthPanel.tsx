"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { Language } from "./marketplace/content";

export type NativeRole = "consumer" | "merchant" | "supplier" | "courier" | "sales_representative" | "factory";
export type NativeAuthMode = "register" | "login";

type Props = { language: Language; role?: NativeRole; mode: NativeAuthMode; returnTo?: string; notice?: string };
type Versions = { terms: string; privacy: string };

const roleNames = {
  ar: { consumer: "مشتري", merchant: "تاجر", supplier: "مورد", courier: "مندوب توصيل", sales_representative: "مندوب مبيعات شركات", factory: "مصنع" },
  en: { consumer: "Buyer", merchant: "Merchant", supplier: "Supplier", courier: "Delivery courier", sales_representative: "Company sales representative", factory: "Factory" },
} as const;

const messages = {
  ar: {
    name: "اسم الشهرة", email: "عنوان Gmail", password: "كلمة مرور SAFAQAT", confirm: "تأكيد كلمة المرور",
    passwordPurpose: "كلمة المرور هذه لحساب SAFAQAT فقط. لا تُدخل كلمة مرور Gmail.",
    gmailHint: "استخدم عنوان Gmail الخاص بك.",
    gmailOnly: "استخدم عنوانًا ينتهي بـ @gmail.com.",
    subscribe: "إنشاء الحساب", signIn: "تسجيل الدخول", register: "إنشاء حساب", switchLogin: "لديك حساب؟ تسجيل الدخول",
    switchRegister: "إنشاء حساب جديد", forgot: "نسيت كلمة المرور؟", sendReset: "إرسال رابط الاستعادة", wait: "جارٍ الإرسال…",
    confirmNotice: "إذا أمكن إنشاء الحساب، ستصلك رسالة تأكيد على البريد المدخل. افتح الرابط لإكمال التفعيل.",
    recoverNotice: "إذا كان البريد مرتبطًا بحساب، ستصلك تعليمات الاستعادة أو إعداد كلمة المرور.",
    loginError: "تعذر تسجيل الدخول بهذه البيانات.", genericError: "تعذر إكمال الطلب الآن. حاول لاحقًا.",
    mismatch: "كلمتا المرور غير متطابقتين.", passwordRule: "استخدم ٨ أحرف على الأقل.",
    demoDraft: "نسخة DEMO: السياسات المعروضة مسودات للمراجعة؛ استخدم بيانات اختبار فقط.",
    unavailable: "التسجيل غير متاح حاليًا.",
  },
  en: {
    name: "Nickname", email: "Gmail address", password: "SAFAQAT password", confirm: "Confirm password",
    passwordPurpose: "This password is for SAFAQAT only. Never enter your Gmail password.",
    gmailHint: "Use your Gmail address.",
    gmailOnly: "Use an address ending in @gmail.com.",
    subscribe: "Subscribe", signIn: "Sign in", register: "Create account", switchLogin: "Already have an account? Sign in",
    switchRegister: "Create a new account", forgot: "Forgot your password?", sendReset: "Send recovery link", wait: "Sending…",
    confirmNotice: "If the account can be created, a confirmation email will be sent to that address. Open its link to activate the account.",
    recoverNotice: "If an account is associated with this address, recovery or password setup instructions will be sent.",
    loginError: "Those credentials could not be verified.", genericError: "The request could not be completed. Please try again later.",
    mismatch: "The passwords do not match.", passwordRule: "Use at least 8 characters.",
    demoDraft: "DEMO only: the linked policies are review drafts. Use test data only.",
    unavailable: "Registration is currently unavailable.",
  },
} as const;

function safeReturnTo(value: string | undefined) {
  if (!value || !/^\/marketplace\/(?:account|orders|messages)\/?$/.test(value)) return "/marketplace/";
  return value;
}

export default function NativeAuthPanel({ language, role, mode, returnTo, notice }: Props) {
  const ar = language === "ar";
  const copy = messages[language];
  const [view, setView] = useState<"register" | "login" | "recovery">(mode);
  const [versions, setVersions] = useState<Versions | null>(null);
  const [registrationEnabled, setRegistrationEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(notice ?? "");
  const [selectedRole, setSelectedRole] = useState<NativeRole>(role ?? "consumer");

  useEffect(() => {
    let active = true;
    void fetch("/api/auth/native/config", { cache: "no-store", credentials: "same-origin" })
      .then(async response => response.ok ? response.json() : null)
      .then(value => {
        if (!active || !value) return;
        setVersions(value.policyVersions ?? null);
        setRegistrationEnabled(value.registrationEnabled === true);
      }).catch(() => { if (active) setRegistrationEnabled(false); });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const email = String(values.get("email") ?? "").trim();
    setBusy(true);
    setStatus("");
    try {
      if (view === "recovery") {
        const response = await fetch("/api/auth/native/recovery", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }),
        });
        if (response.ok) setStatus(copy.recoverNotice);
        else setStatus(copy.genericError);
        return;
      }
      if (view === "login") {
        const response = await fetch("/api/auth/native/login", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password: String(values.get("password") ?? "") }),
        });
        if (!response.ok) { setStatus(response.status === 429 ? copy.genericError : copy.loginError); return; }
        window.location.assign(safeReturnTo(returnTo));
        return;
      }
      if (view === "register" && !email.toLowerCase().endsWith("@gmail.com")) { setStatus(copy.gmailOnly); return; }
      const password = String(values.get("password") ?? "");
      const confirmPassword = String(values.get("confirmPassword") ?? "");
      if (password !== confirmPassword) { setStatus(copy.mismatch); return; }
      if ([...password].length < 8) { setStatus(copy.passwordRule); return; }
      if (!registrationEnabled || !versions) { setStatus(copy.unavailable); return; }
      const acceptedPolicies = values.get("policyAcceptance") === "on";
      const response = await fetch("/api/auth/native/register", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nickname: String(values.get("nickname") ?? ""), email, password, confirmPassword, role: selectedRole,
          termsAccepted: acceptedPolicies,
          privacyAcknowledged: acceptedPolicies,
          // Adult eligibility remains enforced server-side and by the age clause in the accepted Terms.
          ageEligible: acceptedPolicies,
          termsVersion: versions.terms, privacyVersion: versions.privacy,
        }),
      });
      if (response.status === 202) setStatus(copy.confirmNotice);
      else setStatus(response.status === 429 ? copy.genericError : copy.unavailable);
    } catch {
      setStatus(copy.genericError);
    } finally { setBusy(false); }
  }

  const title = view === "register" ? copy.register : view === "login" ? copy.signIn : copy.forgot;
  return <section className="safaqat-native-auth" dir={ar ? "rtl" : "ltr"} lang={language}>
    {role && <p className="safaqat-native-auth-role">{roleNames[language][role]}</p>}
    {view === "register" && <p className="safaqat-native-auth-demo-note">{copy.demoDraft}</p>}
    <form className="safaqat-native-auth-form" onSubmit={event => void submit(event)}>
      <h3>{title}</h3>
      {view === "register" && <label>{copy.name}<input name="nickname" autoComplete="nickname" maxLength={40} required /></label>}
      <label>{copy.email}<input name="email" type="email" autoComplete="email" maxLength={254} placeholder="name@gmail.com" aria-describedby={view === "register" ? "safaqat-gmail-hint" : undefined} required />{view === "register" && <small id="safaqat-gmail-hint">{copy.gmailHint}</small>}</label>
      {view === "register" && !role && <label>{ar ? "نوع الحساب" : "Account type"}<select value={selectedRole} onChange={event => setSelectedRole(event.target.value as NativeRole)}>
        {(Object.keys(roleNames.en) as NativeRole[]).map(value => <option key={value} value={value}>{roleNames[language][value]}</option>)}
      </select></label>}
      {view !== "recovery" && <label>{copy.password}<input name="password" type="password" autoComplete={view === "login" ? "current-password" : "new-password"} minLength={8} maxLength={128} required />{view === "register" && <small>{copy.passwordPurpose}</small>}</label>}
      {view === "register" && <label>{copy.confirm}<input name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={128} required /></label>}
      {view === "register" && <label className="safaqat-native-auth-policy"><input name="policyAcceptance" type="checkbox" required />
        <span>{ar ? "أوافق على " : "I agree to the "}<a href="/policy-review/terms.html" target="_blank" rel="noopener noreferrer">{ar ? "شروط الاستخدام" : "Terms of Use"}</a>{ar ? " وال" : " and "}<a href="/policy-review/privacy.html" target="_blank" rel="noopener noreferrer">{ar ? "خصوصية" : "Privacy Policy"}</a></span>
      </label>}
      <button type="submit" className="safaqat-native-auth-submit" disabled={busy || (view === "register" && !registrationEnabled)}>
        {busy ? copy.wait : view === "register" ? copy.subscribe : view === "login" ? copy.signIn : copy.sendReset}
      </button>
      {view === "login" && <button type="button" className="safaqat-native-auth-link" onClick={() => { setView("recovery"); setStatus(""); }}>{copy.forgot}</button>}
      {view === "recovery" && <button type="button" className="safaqat-native-auth-link" onClick={() => { setView("login"); setStatus(""); }}>{copy.signIn}</button>}
      {view === "register" && <button type="button" className="safaqat-native-auth-link" onClick={() => { setView("login"); setStatus(""); }}>{copy.switchLogin}</button>}
      {view === "login" && registrationEnabled && <button type="button" className="safaqat-native-auth-link" onClick={() => { setView("register"); setStatus(""); }}>{copy.switchRegister}</button>}
      <p className="safaqat-native-auth-status" role="status" aria-live="polite">{status}</p>
    </form>
  </section>;
}
