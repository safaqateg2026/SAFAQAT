"use client";

import { FormEvent, useEffect, useState } from "react";

type Dashboard = {
  owner: { membershipNumber: string; sessionVerified: boolean; mfaVerified: boolean };
  system: { api: string; database: string };
  security: { mfaRotationRequired: boolean; mfaRotationCompletedAt: number | null };
  services: { publicRegistration: boolean; delivery: boolean; sms: boolean; whatsapp: boolean; financial: boolean };
  sections: { subscribers: boolean; permissions: boolean; statistics: boolean; settings: boolean };
};

async function post(path: string, body: Record<string, string>) {
  const response = await fetch(path, {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  return { ok: response.ok, status: response.status, data: await response.json().catch(() => ({})) as Record<string, unknown> };
}

export default function OwnerDashboardPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [currentCode, setCurrentCode] = useState("");
  const [newCode, setNewCode] = useState("");
  const [rotationSecret, setRotationSecret] = useState("");
  const [otpAuthUri, setOtpAuthUri] = useState("");
  const [rotationExpiresAt, setRotationExpiresAt] = useState<number | null>(null);

  async function loadDashboard() {
    const response = await fetch("/api/owner/dashboard", { cache: "no-store", credentials: "same-origin" }).catch(() => null);
    if (!response) {
      setNotice("تعذر الاتصال بالخادم. حاول مرة أخرى.");
      setLoading(false);
      return;
    }
    if (response.status === 401) {
      window.location.replace("/owner/bootstrap/");
      return;
    }
    const data = await response.json().catch(() => null) as Dashboard | null;
    if (!response.ok || !data?.owner?.sessionVerified) {
      setNotice("تعذر التحقق من جلسة المالك. لم تُعرض بيانات خاصة.");
      setLoading(false);
      return;
    }
    setDashboard(data);
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    fetch("/api/owner/dashboard", { cache: "no-store", credentials: "same-origin" })
      .then(async response => {
        if (!active) return;
        if (response.status === 401) {
          window.location.replace("/owner/bootstrap/");
          return;
        }
        const data = await response.json().catch(() => null) as Dashboard | null;
        if (!response.ok || !data?.owner?.sessionVerified) {
          setNotice("تعذر التحقق من جلسة المالك. لم تُعرض بيانات خاصة.");
          setLoading(false);
          return;
        }
        setDashboard(data);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setNotice("تعذر الاتصال بالخادم. حاول مرة أخرى.");
          setLoading(false);
        }
      });
    return () => { active = false; };
  }, []);

  async function startRotation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const result = await post("/api/owner/mfa-rotation/start", { currentMfaCode: currentCode }).catch(() => null);
    setBusy(false);
    if (result?.ok && typeof result.data.secret === "string" && typeof result.data.otpAuthUri === "string") {
      setRotationSecret(result.data.secret);
      setOtpAuthUri(result.data.otpAuthUri);
      setRotationExpiresAt(typeof result.data.expiresAt === "number" ? result.data.expiresAt : null);
      setCurrentCode("");
      setNotice("امسح رمز الإعداد أو أدخل المفتاح في تطبيق المصادقة. لا تشارك المفتاح.");
      return;
    }
    setNotice(result?.status === 429
      ? "تجاوزت محاولات التحقق المسموحة مؤقتًا. انتظر قبل المحاولة مجددًا."
      : "لم يقبل النظام رمز المصادقة الحالي أو تعذر بدء التدوير.");
  }

  async function confirmRotation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice("");
    const result = await post("/api/owner/mfa-rotation/confirm", { newMfaCode: newCode }).catch(() => null);
    setBusy(false);
    if (result?.ok && result.data.rotated === true) {
      setRotationSecret("");
      setOtpAuthUri("");
      setNewCode("");
      setNotice("تم تدوير مفتاح المصادقة وتأكيده. أُبطلت الجلسات السابقة.");
      await loadDashboard();
      return;
    }
    setNotice(result?.status === 410
      ? "انتهت مهلة الإعداد. ابدأ التدوير من جديد."
      : "لم يُقبل رمز المفتاح الجديد. تحقق من تطبيق المصادقة ثم أعد المحاولة.");
  }

  async function signOut() {
    setBusy(true);
    await post("/api/owner/logout", {}).catch(() => null);
    window.location.replace("/owner/bootstrap/");
  }

  const disabledCard = (title: string, detail: string) => <article style={cardStyle}>
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
      <h2 style={cardTitle}>{title}</h2><span style={disabledBadge}>غير مفعّل</span>
    </div>
    <p style={mutedText}>{detail}</p>
  </article>;

  if (loading) return <main dir="rtl" lang="ar" style={pageStyle}><p role="status">جارٍ التحقق من جلسة المالك…</p></main>;
  if (!dashboard) return <main dir="rtl" lang="ar" style={pageStyle}><section style={shellStyle}>
    <h1 style={headingStyle}>تعذر فتح لوحة المالك</h1><p role="alert">{notice || "لم تُعرض بيانات خاصة."}</p>
    <a href="/owner/bootstrap/" style={linkStyle}>العودة إلى تسجيل دخول المالك</a>
  </section></main>;

  return <main dir="rtl" lang="ar" style={pageStyle}>
    <section style={shellStyle}>
      <header style={headerStyle}>
        <div><p style={eyebrow}>SAFAQAT · صفقات</p><h1 style={headingStyle}>لوحة المالك</h1>
          <p style={mutedText}>مساحة خاصة محمية بجلسة المالك والمصادقة المتعددة.</p></div>
        <button type="button" disabled={busy} onClick={() => void signOut()} style={secondaryButton}>تسجيل الخروج</button>
      </header>

      <section style={identityStyle} aria-label="حالة حساب المالك">
        <div><span style={eyebrow}>رقم عضوية المالك</span><strong dir="ltr" style={membershipStyle}>{dashboard.owner.membershipNumber}</strong></div>
        <div style={statusGroup}>
          <span style={verifiedBadge}>{dashboard.owner.sessionVerified && dashboard.owner.mfaVerified ? "جلسة موثقة بـ MFA" : "التحقق غير مكتمل"}</span>
          <span style={plainStatus}>الخادم: {dashboard.system.api === "reachable" ? "متاح" : "غير متاح"}</span>
          <span style={plainStatus}>قاعدة البيانات: {dashboard.system.database === "reachable" ? "متاحة" : "غير متاحة"}</span>
        </div>
      </section>

      {dashboard.security.mfaRotationRequired && <section style={rotationCard} aria-labelledby="mfa-title">
        <span style={warningBadge}>يلزم إجراء أمني</span>
        <h2 id="mfa-title" style={cardTitle}>تدوير مفتاح المصادقة</h2>
        <p style={mutedText}>تحقق برمز المفتاح الحالي، ثم أضف المفتاح الجديد إلى تطبيق المصادقة وأكّد الرمز الجديد. تبقى الوظائف الإدارية الحساسة متوقفة حتى التأكيد.</p>
        {!rotationSecret ? <form onSubmit={startRotation} style={formStyle}>
          <label htmlFor="current-mfa">رمز المصادقة الحالي</label>
          <input id="current-mfa" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={currentCode}
            onChange={event => setCurrentCode(event.target.value.replace(/\D/g, "").slice(0, 6))} style={inputStyle} />
          <button type="submit" disabled={busy} style={goldButton}>{busy ? "جارٍ التحقق…" : "إنشاء مفتاح جديد"}</button>
        </form> : <div style={formStyle}>
          <label htmlFor="mfa-uri">رابط إعداد تطبيق المصادقة</label>
          <input id="mfa-uri" readOnly value={otpAuthUri} onFocus={event => event.currentTarget.select()} style={{ ...inputStyle, direction: "ltr" }} />
          <label htmlFor="mfa-secret">المفتاح الجديد — احفظه داخل تطبيق المصادقة فقط</label>
          <input id="mfa-secret" readOnly value={rotationSecret} onFocus={event => event.currentTarget.select()} style={{ ...inputStyle, direction: "ltr", fontFamily: "monospace" }} />
          {rotationExpiresAt && <p style={mutedText}>تنتهي مهلة الإعداد عند {new Date(rotationExpiresAt * 1000).toLocaleString("ar-EG")}.</p>}
          <form onSubmit={confirmRotation} style={formStyle}>
            <label htmlFor="new-mfa">الرمز الحالي من المفتاح الجديد</label>
            <input id="new-mfa" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={newCode}
              onChange={event => setNewCode(event.target.value.replace(/\D/g, "").slice(0, 6))} style={inputStyle} />
            <button type="submit" disabled={busy} style={goldButton}>{busy ? "جارٍ التأكيد…" : "تأكيد تدوير المفتاح"}</button>
          </form>
        </div>}
        {notice && <p role="status" aria-live="polite" style={noticeStyle}>{notice}</p>}
      </section>}

      {!dashboard.security.mfaRotationRequired && <section style={rotationComplete}>
        <span style={verifiedBadge}>تم تأكيد تدوير مفتاح MFA</span>
        <p style={mutedText}>الأقسام الإدارية أدناه تبقى غير مفعّلة إلى حين اعتماد وظائفها وضوابطها.</p>
      </section>}

      {notice && !dashboard.security.mfaRotationRequired && <p role="status" aria-live="polite" style={noticeStyle}>{notice}</p>}

      <div style={gridStyle}>
        {disabledCard("المشتركون", "عرض وإدارة الحسابات غير متاح حاليًا. لا تُحمّل بيانات المشتركين في هذه اللوحة.")}
        {disabledCard("الصلاحيات", "إدارة الصلاحيات متوقفة حتى اعتماد مسارات الإدارة والتدقيق.")}
        {disabledCard("الإحصاءات", "لا توجد إحصاءات معروضة؛ لن تُعرض أرقام غير محققة.")}
        <article style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
            <h2 style={cardTitle}>الأمان</h2><span style={dashboard.security.mfaRotationRequired ? warningBadge : verifiedBadge}>
              {dashboard.security.mfaRotationRequired ? "يتطلب تدوير المفتاح" : "تم التأكيد"}</span>
          </div>
          <p style={mutedText}>الجلسة الحالية موثقة؛ لا تُعرض مفاتيح أو رموز أو بيانات شخصية هنا.</p>
        </article>
        {disabledCard("إعدادات المنصة", "تغيير إعدادات المنصة غير متاح من هذه النسخة.")}
      </div>

      <section style={serviceStyle} aria-labelledby="service-title">
        <h2 id="service-title" style={cardTitle}>حالة الخدمات</h2>
        <div style={serviceGrid}>
          <Status label="التسجيل العام" enabled={dashboard.services.publicRegistration} />
          <Status label="التوصيل" enabled={dashboard.services.delivery} />
          <Status label="SMS" enabled={dashboard.services.sms} />
          <Status label="واتساب" enabled={dashboard.services.whatsapp} />
          <Status label="الخدمات المالية" enabled={dashboard.services.financial} />
        </div>
      </section>
    </section>
  </main>;
}

function Status({ label, enabled }: { label: string; enabled: boolean }) {
  return <div style={statusItem}><span>{label}</span><strong style={enabled ? enabledStatus : disabledStatus}>{enabled ? "مفعّل" : "متوقف"}</strong></div>;
}

const pageStyle = { minHeight: "100dvh", boxSizing: "border-box" as const, padding: "clamp(16px, 4vw, 40px)", background: "radial-gradient(ellipse at top, #50125e 0%, #210729 48%, #16031d 100%)", color: "#fff", fontFamily: "Tahoma, Arial, sans-serif" };
const shellStyle = { width: "min(100%, 1100px)", margin: "0 auto", display: "grid", gap: 20 };
const headerStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" as const, padding: "18px 0" };
const eyebrow = { color: "#f0cf79", margin: "0 0 8px", fontWeight: 800, letterSpacing: ".04em" };
const headingStyle = { color: "#fff", margin: 0, fontSize: "clamp(28px, 5vw, 42px)" };
const cardTitle = { color: "#f0cf79", margin: 0, fontSize: 20 };
const mutedText = { color: "#e0d4e5", lineHeight: 1.8, margin: "8px 0 0" };
const identityStyle = { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" as const, gap: 18, padding: 20, border: "1px solid #d5ad58", borderRadius: 20, background: "linear-gradient(135deg, #3b1248, #281032)" };
const membershipStyle = { display: "block", color: "#f3d174", fontSize: 30, letterSpacing: ".12em", marginTop: 5 };
const statusGroup = { display: "flex", gap: 8, flexWrap: "wrap" as const, alignItems: "center" };
const verifiedBadge = { display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "8px 12px", background: "#064e3b", border: "1px solid #00a86b", color: "#d7fff0", fontWeight: 700 };
const warningBadge = { display: "inline-flex", alignItems: "center", borderRadius: 999, padding: "8px 12px", background: "#493414", border: "1px solid #e9c46a", color: "#ffe7a7", fontWeight: 700 };
const plainStatus = { color: "#e0d4e5", border: "1px solid #62456d", borderRadius: 999, padding: "8px 12px" };
const rotationCard = { border: "1px solid #e9c46a", borderRadius: 20, padding: "clamp(18px, 4vw, 28px)", background: "#32103d", display: "grid", gap: 12 };
const rotationComplete = { border: "1px solid #00a86b", borderRadius: 18, padding: 18, background: "#103629" };
const gridStyle = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))", gap: 14 };
const cardStyle = { minWidth: 0, border: "1px solid #654c70", borderRadius: 18, padding: 18, background: "linear-gradient(150deg, #32103d, #25102d)" };
const disabledBadge = { color: "#c9bbcF", border: "1px solid #68586f", padding: "6px 10px", borderRadius: 999, fontSize: 13, whiteSpace: "nowrap" as const };
const formStyle = { display: "grid", gap: 10 };
const inputStyle = { boxSizing: "border-box" as const, width: "100%", minHeight: 48, borderRadius: 10, border: "1px solid #c9a956", padding: "10px 12px", background: "#fff", color: "#21122a", fontSize: 16 };
const goldButton = { minHeight: 48, border: 0, borderRadius: 12, padding: "10px 18px", background: "linear-gradient(180deg,#f5d77e,#d6a943)", color: "#29112f", fontWeight: 800, cursor: "pointer" as const };
const secondaryButton = { minHeight: 44, border: "1px solid #e9c46a", borderRadius: 12, padding: "8px 16px", background: "transparent", color: "#f0cf79", fontWeight: 700, cursor: "pointer" as const };
const noticeStyle = { borderRadius: 12, padding: 12, background: "#2a1735", color: "#f8e7ad", lineHeight: 1.7 };
const linkStyle = { color: "#f0cf79", fontWeight: 700 };
const serviceStyle = { border: "1px solid #654c70", borderRadius: 18, padding: 18, background: "#25102d" };
const serviceGrid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))", gap: 10, marginTop: 14 };
const statusItem = { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderRadius: 12, background: "#32103d", padding: 12 };
const enabledStatus = { color: "#b8f7d6" };
const disabledStatus = { color: "#f5d77e" };
