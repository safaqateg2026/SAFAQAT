"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePwaInstall, type InstallNotice } from "./usePwaInstall";
import { landingMessages, type Language } from "./landingMessages";
import { useStandaloneRootBack } from "./useStandaloneRootBack";
import RegistrationDraft from "./RegistrationDraft";
import RegistrationPreview, { type RegistrationRole } from "./RegistrationPreview";
import { registrationMessages } from "./registrationMessages";
import "./SafaqatLanding.css";
import "./ProductionLandingArtwork.css";

const iconPaths = {
  phone: "M15 3h18a5 5 0 0 1 5 5v32a5 5 0 0 1-5 5H15a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5zM20 8h8M20 40h8M24 16v16m-6-6 6 6 6-6",
  download: "M24 4v27m-10-10 10 10 10-10M7 34v8h34v-8",
};

const roleArtwork = {
  shop: (
    <>
      <path fill="#f0bb71" d="M13 23h54v22H13z" />
      <path fill="#47bfe6" stroke="#432440" strokeWidth="2" d="M18 28h26v12H18z" />
      <path stroke="#ddf9ff" strokeWidth="2" d="m20 38 9-9m1 9 9-9" />
      <path fill="#713319" d="M51 27h11v18H51z" />
      <path fill="#ff611c" d="M15 7h50l9 15a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4z" />
      <path fill="#fff2cd" d="M24 9h8l-3 16H17zm12 0h8l2 16H34zm12 0h8l7 16H51z" />
      <path stroke="#ffec9d" strokeWidth="2" strokeLinecap="round" d="M16 8h48M12 45h56" />
    </>
  ),
  factory: (
    <>
      <path fill="#ffac24" d="M49 7h9v23h-9zM62 4h9v26h-9z" />
      <path stroke="#ffed96" strokeWidth="2" d="M49 11h9m4-3h9m-22 9h9m4-3h9" />
      <path fill="#e8dbe5" d="M7 21 25 9v12L42 9v18h33v18H7z" />
      <path fill="#ffa82d" d="M49 28h26v17H49z" />
      <path fill="#3b76a6" d="M12 25h12v8H12zm17 0h12v8H29zm25 6h7v6h-7zm11 0h6v6h-6z" />
      <path fill="#754c62" d="M15 37h18v8H15zm23 0h7v8h-7z" />
      <path stroke="#fff0cb" strokeWidth="2" strokeLinecap="round" d="M7 45h68" />
    </>
  ),
  home: (
    <>
      <path fill="#fdd691" d="M11 24 30 9l19 15v20H11z" />
      <path fill="none" stroke="#ff6725" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" d="M7 25 30 6l23 19" />
      <path fill="#6a301d" d="M25 29h11v15H25z" />
      <path fill="#55c8ee" stroke="#8f3923" strokeWidth="1.5" d="M15 28h7v8h-7zm24 0h7v8h-7z" />
      <path fill="#ff3e58" stroke="#ffcfbe" strokeWidth="2" d="M74 20c0 8-10 20-10 20S54 28 54 20a10 10 0 1 1 20 0z" />
      <circle fill="#fff6e8" cx="64" cy="20" r="4" />
      <path stroke="#86d34d" strokeWidth="3" strokeLinecap="round" d="M7 44h45" />
    </>
  ),
  delivery: (
    <>
      <path stroke="#f675ff" strokeWidth="2" strokeLinecap="round" d="M3 21h12M1 29h10M5 36h8" />
      <circle fill="#33213e" stroke="#e1d3e8" strokeWidth="2" cx="25" cy="39" r="6" />
      <circle fill="#33213e" stroke="#e1d3e8" strokeWidth="2" cx="64" cy="39" r="6" />
      <path fill="#ffc32b" d="M18 39c0-8 9-12 17-7h13l8-15h6l-5 13c11-3 15 2 15 9H56l-3-5-6 5z" />
      <path fill="#ffab2b" stroke="#ffe29a" strokeWidth="1.5" d="M19 18h17v13H19z" />
      <path fill="#292b62" d="m43 22 8 8-3 8h-6l3-8-9-5z" />
      <path fill="#ff8b32" stroke="#fff0ad" strokeWidth="1.5" strokeLinejoin="round" d="m39 13 6 1 6 7 7 1-1 3-9-1-5-4-4 8-6-2z" />
      <circle fill="#fdd6a3" cx="43" cy="9" r="5" />
      <path fill="#ffcd23" d="M37 9a6 6 0 0 1 12 0h3v2H37z" />
    </>
  ),
};

const roles = [
  { id: "merchant", icon: "shop" },
  { id: "supplier", icon: "factory" },
  { id: "courier", icon: "delivery" },
  { id: "consumer", icon: "home" },
] as const;

const browseRoleLabels = {
  ar: { consumer: "المشتري", merchant: "التاجر", supplier: "المورد", courier: "مندوب التوصيل" },
  en: { consumer: "Buyer", merchant: "Merchant", supplier: "Supplier", courier: "Delivery courier" },
} as const;

function registrationRole(value: string | null | undefined): RegistrationRole | undefined {
  return value && Object.hasOwn(registrationMessages.en.title, value) ? value as RegistrationRole : undefined;
}

function marketplaceReturnPath(value: string | null): string | null {
  if (!value || value.length > 512) return null;
  try {
    const target = new URL(value, window.location.origin);
    if (target.origin !== window.location.origin || target.hash || target.username || target.password ||
        !/^\/marketplace\/(?:orders|messages|account)\/?$/.test(target.pathname)) return null;
    return target.pathname + target.search;
  } catch { return null; }
}

const languageKey = "safaqat-language";

type GoogleStatus = {
  state: "pending_enrollment" | "signed_in";
  email: string;
  role?: RegistrationRole;
  canRestartEnrollment?: boolean;
  expiresIn: number;
} | { state: "supabase_authenticated"; email: string }
  | { state: "signed_out" };

const googleFailureCodes = new Set([
  "access_denied", "account_unavailable", "adult_confirmation_required", "browser_cookie", "demo_tester_required", "embedded_browser",
  "enrollment_disabled", "enrollment_storage", "flow_cookie_missing", "flow_expired", "flow_lookup_failed", "flow_state", "flow_storage",
  "identity_invalid", "identity_keys", "identity_nonce", "provider_denied", "supabase_exchange",
  "status_cookie", "status_proof", "status_session", "status_storage", "status_unavailable",
  "token_client", "token_exchange", "token_grant", "token_redirect", "token_response",
]);
const googleBrowserErrors = new Set(["browser_cookie", "embedded_browser", "status_cookie"]);

const googleMessages = {
  ar: {
    title: "التحقق باستخدام Google",
    loading: "جارٍ التحقق من نتيجة تسجيل الدخول…",
    expired: "تعذر تأكيد تسجيل الدخول. حاول مرة أخرى.",
    browser: "افتح صفقات في Chrome وابدأ تسجيل الدخول من جديد.",
    testerRequired: "استخدم حساب Google المخصص لاختبار التسجيل في النسخة التجريبية.",
    code: "رمز التشخيص",
    signedIn: "تم تسجيل الدخول باستخدام Google.",
    signIn: "تسجيل الدخول باستخدام Google",
    disclosure: "يُستخدم تسجيل الدخول للمصادقة وتصفح المنتجات فقط. قد تحتفظ Supabase Auth بمعرّف Google والبريد الإلكتروني وحالة التحقق وبعض بيانات الملف الشخصي التي يرسلها Google. لن ينشئ هذا الإجراء عضوية أو ملف مشترك أو يطلب الهاتف أو مستندات الهوية أو بيانات الدفع.",
    adult: "أؤكد أن عمري 18 عاماً أو أكثر.",
    continueEnrollment: "متابعة التسجيل بهذا الحساب",
    ageRequired: "أكد استيفاء شرط العمر قبل متابعة التسجيل.",
    roleConflict: "هذا الحساب مرتبط بعضوية بدور آخر. سجّل الدخول بالدور المسجل أو استخدم حساب Google آخر.",
    sessionRequired: "انتهت جلسة Google. سجّل الدخول مرة أخرى للمتابعة.",
    enrollmentUnavailable: "تعذر بدء التسجيل الآن. لم تُنشأ عضوية.",
    browse: "متابعة تصفح المنتجات",
    signOut: "تسجيل الخروج",
  },
  en: {
    title: "Google verification",
    loading: "Checking your sign-in…",
    expired: "We couldn’t confirm your sign-in. Please try again.",
    browser: "Open SAFAQAT in Chrome and start Google sign-in again.",
    testerRequired: "Use the Google account configured for DEMO registration testing.",
    code: "Diagnostic code",
    signedIn: "You’re signed in with Google.",
    signIn: "Sign in with Google",
    disclosure: "Sign-in is used only for authentication and product browsing. Supabase Auth may retain your Google ID, email, verification status, and profile fields Google provides. This does not create a SAFAQAT subscriber membership or profile, and does not request a phone number, identity documents, or payment details.",
    adult: "I confirm that I am 18 years of age or older.",
    continueEnrollment: "Continue registration with this account",
    ageRequired: "Confirm the age requirement before continuing enrollment.",
    roleConflict: "This Google account is linked to a different membership role. Continue with its registered role or use another Google account.",
    sessionRequired: "Your Google session has expired. Sign in again to continue.",
    enrollmentUnavailable: "Registration can’t start right now. No membership was created.",
    browse: "Continue browsing products",
    signOut: "Sign out",
  },
};

function Icon({ name, className }: { name: keyof typeof iconPaths; className: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}

const shareData = {
  title: "صفقات - SAFAQAT",
  url: "https://safaqat-59e.pages.dev/",
};

function copyWithSelection(text: string) {
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(field);
  try {
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

export default function SafaqatLanding() {
  const [dialog, setDialog] = useState<(InstallNotice & {
    shareUrl?: string; registration?: RegistrationRole; google?: boolean;
  }) | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googleSignInEnabled, setGoogleSignInEnabled] = useState(false);
  const [adultOnly, setAdultOnly] = useState(true);
  const [ownerEntry, setOwnerEntry] = useState("");
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | "loading" | "expired">("loading");
  const [googleReturnTo, setGoogleReturnTo] = useState("/marketplace/");
  const [googleFailure, setGoogleFailure] = useState("");
  const [embeddedAndroid, setEmbeddedAndroid] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const sharing = useRef(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [language, setLanguage] = useState<Language>("ar");
  const messages = landingMessages[language];
  const googleCopy = googleMessages[language];
  const verifiedEmail = typeof googleStatus === "object" && googleStatus.state !== "signed_out" ? googleStatus.email : undefined;
  const canRestartEnrollment = googleEnabled && typeof googleStatus === "object" && googleStatus.state !== "signed_out" &&
    "canRestartEnrollment" in googleStatus && googleStatus.canRestartEnrollment === true;
  const direction = language === "ar" ? "rtl" : "ltr";
  const requestInstall = usePwaInstall(language);

  useEffect(() => {
    let controller: AbortController;
    let enrollmentEnabled = false;
    let signInEnabled = false;
    const configRequest = new AbortController();
    let expiry: ReturnType<typeof setTimeout>;

    async function recover(initial = false, browseAuth = signInEnabled) {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      const params = new URLSearchParams(window.location.search);
      const role = enrollmentEnabled ? registrationRole(params.get("registration")) : undefined;
      const result = params.get("google");
      const authIntent = params.get("auth") === "google";
      const returnTo = marketplaceReturnPath(params.get("return_to")) ?? "/marketplace/";
      if (initial && (params.has("code") || params.has("error"))) {
        const callback = new URL("/api/auth/google/callback", window.location.origin);
        const code = params.get("code");
        const error = params.get("error");
        if (code && /^[A-Za-z0-9._~-]{1,4096}$/.test(code)) callback.searchParams.set("code", code);
        else if (error === "access_denied") callback.searchParams.set("error", error);
        else callback.searchParams.set("error", "provider_denied");
        window.location.replace(callback.href);
        return;
      }
      if (initial && authIntent) setGoogleReturnTo(returnTo);
      if (initial && params.get("enrollment_error")) {
        const reason = params.get("enrollment_error");
        setGoogleFailure(reason === "role_already_linked" ? "role_already_linked"
          : reason === "google_session_required" ? "google_session_required"
            : reason === "adult_confirmation_required" ? "adult_confirmation_required" : "enrollment_unavailable");
      }
      if (initial && (authIntent || result === "failed" || result === "signed_in")) {
        setDialog({ google: true, title: "", description: "" });
      }
      if (initial && result === "failed") {
        const reason = params.get("reason") ?? "";
        if (googleFailureCodes.has(reason)) setGoogleFailure(reason);
        setGoogleStatus("expired");
        return;
      }

      try {
        const useBrowseAuth = browseAuth && !role;
        let response = await fetch(useBrowseAuth ? "/api/auth/google/browse/status" : "/api/auth/google/status", {
          cache: "no-store", signal,
          ...(useBrowseAuth && result === "signed_in" && { headers: { "X-Safaqat-Auth-Return": "1" } }),
        });
        if (!useBrowseAuth && role && !response.ok) {
          const browseResponse = await fetch("/api/auth/google/browse/status", { cache: "no-store", signal });
          if (browseResponse.ok) {
            const browseStatus = await browseResponse.json();
            if (browseStatus.state === "signed_in" && typeof browseStatus.email === "string") {
              setGoogleStatus({ state: "supabase_authenticated", email: browseStatus.email });
              return;
            }
          }
        }
        if (!response.ok) {
          const { reason } = await response.json();
          if (!signal.aborted && result !== "failed") {
            setGoogleFailure(googleFailureCodes.has(reason) ? reason : "status_unavailable");
            setGoogleStatus("expired");
          }
          return;
        }
        const status: GoogleStatus = await response.json();
        if (signal.aborted) return;
        if (useBrowseAuth) {
          if (status.state !== "signed_in" && status.state !== "signed_out") throw new Error("google_status_invalid");
          if (result === "signed_in" && status.state !== "signed_in") throw new Error("google_status_expired");
          setGoogleStatus(status);
          return;
        }
        if (status.state === "signed_out" || status.state === "supabase_authenticated" ||
            !Number.isInteger(status.expiresIn) || status.expiresIn < 1 || status.expiresIn > 1800) {
          throw new Error("google_status_expired");
        }
        clearTimeout(expiry);
        setGoogleStatus(status);
        if (initial && (role || result === "signed_in") && status.state === "signed_in") {
          setDialog({ google: true, title: "", description: "" });
        }
        expiry = setTimeout(() => setGoogleStatus("expired"), status.expiresIn * 1000);
        if (initial && !role && result === "registration_required" && status.state === "pending_enrollment") {
          const savedRole = registrationRole(status.role);
          if (savedRole) {
            window.history.replaceState(window.history.state, "", "/?registration=" + savedRole);
            setDialog({ registration: savedRole, title: "", description: "" });
          }
        }
      } catch {
        if (!signal.aborted && result !== "failed") {
          setGoogleFailure("status_unavailable");
          setGoogleStatus("expired");
        }
      }
    }

    async function configure() {
      const role = registrationRole(new URLSearchParams(window.location.search).get("registration"));
      try {
        const response = await fetch("/api/auth/google/config", { cache: "no-store", signal: configRequest.signal });
        if (!response.ok) return;
        const configuration = await response.json();
        if (configRequest.signal.aborted) return;
        setAdultOnly(configuration.adultEligibilityRequired === true);
        signInEnabled = configuration.googleSignInEnabled === true;
        setGoogleSignInEnabled(signInEnabled);
        if (configuration.enrollmentEnabled === true) {
          enrollmentEnabled = true;
          if (role) setDialog({ registration: role, title: "", description: "" });
          setOwnerEntry(document.querySelector<HTMLMetaElement>('meta[name="safaqat-owner-entry"]')?.content ?? "");
          setGoogleEnabled(true);
          const agent = navigator.userAgent;
          setEmbeddedAndroid(/Android/i.test(agent) && /; wv\b|FBAN\/|FBAV\/|Instagram/i.test(agent));
        }
        if (signInEnabled || enrollmentEnabled) void recover(true, signInEnabled);
      } catch {
        // An unavailable capability endpoint leaves enrollment gated.

      }
    }
    void configure();
    const recheck = () => {
      if ((enrollmentEnabled || signInEnabled) && document.visibilityState === "visible") void recover(false);
    };
    const restorePage = (event: PageTransitionEvent) => {
      if ((enrollmentEnabled || signInEnabled) && event.persisted) void recover(false);
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("pageshow", restorePage);
    return () => {
      configRequest.abort();
      clearTimeout(expiry);
      controller?.abort();
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("pageshow", restorePage);
    };
  }, []);

  useEffect(() => {
    const restorePreference = window.setTimeout(() => {
      try {
        if (localStorage.getItem(languageKey) === "en") setLanguage("en");
      } catch {
        // Language can still be selected for this launch.
      }
    });
    return () => window.clearTimeout(restorePreference);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
  }, [language, direction]);

  function openBrowseGoogleSignIn() {
    const url = new URL(window.location.href);
    url.searchParams.delete("registration");
    url.searchParams.delete("google");
    url.searchParams.delete("reason");
    window.history.replaceState(window.history.state, "", url);
    setDialog({ google: true, title: "", description: "" });
  }

  function toggleLanguage() {
    const next = language === "ar" ? "en" : "ar";
    setLanguage(next);
    setShareFeedback("");
    try {
      localStorage.setItem(languageKey, next);
    } catch {
      // The selection still applies to this launch.
    }
  }

  const closeDialog = useCallback(() => {
    if (!dialogRef.current?.open) return;
    dialogRef.current.close();
    setDialog(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("registration");
    url.searchParams.delete("google");
    url.searchParams.delete("reason");
    window.history.replaceState(window.history.state, "", url);
  }, []);
  useStandaloneRootBack(closeDialog);

  useEffect(() => {
    if (dialog && !dialogRef.current?.open) {
      dialogRef.current?.showModal();
      if (dialogRef.current) dialogRef.current.scrollTop = 0;
    }
  }, [dialog]);

  async function install() {
    const notice = await requestInstall();
    if (notice) setDialog(notice);
  }

  async function shareApp() {
    if (sharing.current) return;
    sharing.current = true;
    setShareFeedback("");
    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ ...shareData, text: messages.shareText });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }

      let copied = false;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareData.url);
          copied = true;
        }
      } catch {
        // Some preview origins or browsers only support copying a selection.
      }
      if (copied || copyWithSelection(shareData.url)) {
        setShareFeedback(messages.copied);
      } else {
        setDialog({
          title: messages.shareTitle,
          description: messages.copyManually,
          shareUrl: shareData.url,
        });
      }
    } finally {
      sharing.current = false;
    }
  }

  return (
    <main className="safaqat-landing" lang={language} dir={direction}>
      <button type="button" className="safaqat-share" aria-label={messages.share} onClick={shareApp}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="m8.7 10.6 6.6-3.7m-6.6 6.5 6.6 3.7" />
          <circle cx="6.5" cy="12" r="2.5" />
          <circle cx="17.5" cy="5.5" r="2.5" />
          <circle cx="17.5" cy="18.5" r="2.5" />
        </svg>
      </button>
      <button type="button" className="safaqat-language" aria-label={messages.language} lang={language === "ar" ? "en" : "ar"} onClick={toggleLanguage}>
        <span lang="en">{language.toUpperCase()}</span>
      </button>
      <p role="status" className="safaqat-share-status">{shareFeedback}</p>
      <div className="safaqat-content">
        <header className="safaqat-brand">
          <div className="safaqat-brand-mark">
            {/* eslint-disable-next-line @next/next/no-img-element -- Preserve the original approved artwork. */}
            <img src="/images/brand-original.png" width={1198} height={1193} alt="صفقات SAFAQAT" />
            <p className="safaqat-slogan">{messages.slogan}</p>
          </div>
        </header>
        <div className="safaqat-cart">
          {/* eslint-disable-next-line @next/next/no-img-element -- Serve the original artwork on static hosting. */}
          <img src="/images/cart-original.png" width={1179} height={1018} alt={messages.cart} />
        </div>
        <div className="safaqat-actions">
          <button type="button" className="safaqat-guest"
            aria-label={language === "ar" ? "دخول الزوار" : "Continue as a guest"}
            onClick={() => window.location.assign(new URL("/marketplace/", window.location.origin))}>
            {language === "ar" ? "دخول الزوار" : "Continue as a guest"}
          </button>
          <section aria-labelledby="safaqat-role-heading">
            <h2 id="safaqat-role-heading" className="safaqat-role-heading">{messages.roleHeading}</h2>
            <div className="safaqat-roles">
              {roles.map(role => (
                <button
                  key={role.id}
                  type="button"
                  className="safaqat-role"
                  data-role={role.id}
                  aria-label={browseRoleLabels[language][role.id]}
                  aria-haspopup="dialog"
                  onClick={openBrowseGoogleSignIn}
                >
                  <svg className="safaqat-role-icon" viewBox="0 0 80 48" aria-hidden="true">
                    {roleArtwork[role.icon]}
                  </svg>
                  <strong>{messages.roles[role.id][0]}</strong>
                  <small>{messages.roles[role.id][1]}</small>
                </button>
              ))}
            </div>
          </section>
          <button type="button" className="safaqat-download" onClick={install}>
            <Icon name="download" className="safaqat-download-arrow" />
            <span className="safaqat-download-text">
              <strong>{messages.download}</strong>
              <small>{messages.downloadSubtitle}</small>
            </span>
            <Icon name="phone" className="safaqat-download-phone" />
          </button>
        </div>
      </div>
      <dialog
        ref={dialogRef}
        className={dialog?.registration ? "safaqat-dialog safaqat-registration-dialog" : "safaqat-dialog"}
        aria-labelledby="safaqat-dialog-title"
        aria-describedby="safaqat-dialog-description"
        onCancel={event => {
          event.preventDefault();
          closeDialog();
        }}
        onClick={event => {
          if (event.target === event.currentTarget) closeDialog();
        }}
      >
        <div className="safaqat-dialog-content">
          <button type="button" className="safaqat-close" aria-label={messages.close} onClick={closeDialog}>
            ×
          </button>
          <h2 id="safaqat-dialog-title">{dialog?.registration ? registrationMessages[language].title[dialog.registration] : dialog?.google ? googleCopy.title : dialog?.title}</h2>
          <p id="safaqat-dialog-description" role={dialog?.google ? "status" : undefined}>
            {dialog?.google ? (
              googleStatus === "loading" ? googleCopy.loading :
                googleStatus === "expired" ? googleCopy.expired :
                  googleStatus.state === "signed_out" ? googleCopy.disclosure : <>
                    <bdi dir="ltr" style={{ overflowWrap: "anywhere" }}>{googleStatus.email}</bdi>
                    <br />{googleCopy.signedIn}
                  </>
            ) : dialog?.registration ? registrationMessages[language].preview : dialog?.description}
          </p>
          {dialog?.google && googleStatus === "expired" && googleFailure && (
            <p>
              {googleFailure === "demo_tester_required" && <>{googleCopy.testerRequired}<br /></>}
              {googleBrowserErrors.has(googleFailure) && <>{googleCopy.browser}<br /></>}
              {googleCopy.code} <code dir="ltr">{googleFailure}</code>
            </p>
          )}
          {dialog?.registration && typeof googleStatus === "object" && googleStatus.state === "supabase_authenticated" ? <>
            <p>{googleCopy.signedIn} <bdi dir="ltr">{googleStatus.email}</bdi></p>
            {googleFailure && <p role="status">{googleFailure === "role_already_linked" ? googleCopy.roleConflict
              : googleFailure === "google_session_required" ? googleCopy.sessionRequired
                : googleFailure === "adult_confirmation_required" ? googleCopy.ageRequired : googleCopy.enrollmentUnavailable}</p>}
            <p>
              <a href="/privacy/" target="_blank" rel="noopener noreferrer">{registrationMessages[language].privacy}</a>
              {" · "}
              <a href="/terms/" target="_blank" rel="noopener noreferrer">{registrationMessages[language].terms}</a>
            </p>
            <form className="safaqat-google-consent" method="post" action={`/api/auth/google/enrollment/start?role=${encodeURIComponent(dialog.registration)}`}>
              {adultOnly && <label className="safaqat-google-age"><input type="checkbox" name="adult" value="1" required />{googleCopy.adult}</label>}
              <button type="submit" className="safaqat-google-submit">{googleCopy.continueEnrollment}</button>
            </form>
            <div className="safaqat-google-session-actions">
              <form method="post" action="/api/auth/google/browse/logout">
                <button type="submit">{googleCopy.signOut}</button>
              </form>
            </div>
          </> : dialog?.registration && (
            verifiedEmail && typeof googleStatus === "object" && googleStatus.state === "pending_enrollment" &&
              googleStatus.role === dialog.registration ?
              <RegistrationDraft key={verifiedEmail + ":" + dialog.registration} role={dialog.registration} language={language}>
                {draft => <RegistrationPreview role={dialog.registration!} language={language} adultOnly={adultOnly} googleEnabled
                  embeddedAndroid={embeddedAndroid} verifiedEmail={verifiedEmail} draft={draft}
                  canRestartEnrollment={canRestartEnrollment} />}
              </RegistrationDraft> :
              <RegistrationPreview key={dialog.registration + ":" + (verifiedEmail ?? "")}
                role={dialog.registration} language={language} adultOnly={adultOnly} googleEnabled={googleEnabled}
                embeddedAndroid={embeddedAndroid} />
          )}
          {dialog?.shareUrl && (
            <input className="safaqat-share-link" aria-label={messages.shareLink} dir="ltr" readOnly value={dialog.shareUrl} onFocus={event => event.currentTarget.select()} />
          )}
          {dialog?.google && googleSignInEnabled && googleStatus !== "loading" && googleStatus !== "expired" && googleStatus.state === "signed_out" && (
            <form className="safaqat-google-consent" method="post" action="/api/auth/google/browse/start">
              {adultOnly && <label className="safaqat-google-age"><input type="checkbox" name="adult" value="1" required />{googleCopy.adult}</label>}
              <input type="hidden" name="return_to" value={googleReturnTo} />
              <button type="submit" className="safaqat-google-submit"><span aria-hidden="true">G</span>{googleCopy.signIn}</button>
            </form>
          )}
          {dialog?.google && googleStatus !== "loading" && googleStatus !== "expired" && googleStatus.state === "signed_in" && (
            <div className="safaqat-google-session-actions">
              <a href={googleReturnTo}>{googleCopy.browse}</a>
              <form method="post" action="/api/auth/google/browse/logout">
                <button type="submit">{googleCopy.signOut}</button>
              </form>
            </div>
          )}
        </div>
      </dialog>
      {googleEnabled && dialog?.registration && <>
        <form id="safaqat-google-sign-in" method="post" action={!adultOnly && ownerEntry ? "/?owner-test=1&role=" + dialog.registration : "/api/auth/google/start?role=" + dialog.registration} hidden>
          {!adultOnly && ownerEntry && <input name="entry" type="hidden" value={ownerEntry} />}
        </form>
        <form id="safaqat-google-switch" method="post" action={"/api/auth/google/start?mode=switch&role=" + dialog.registration} hidden />
        {canRestartEnrollment && (
          <form id="safaqat-google-restart" method="post" action={"/api/auth/google/start?mode=restart&role=" + dialog.registration} hidden />
        )}
      </>}
    </main>
  );
}
