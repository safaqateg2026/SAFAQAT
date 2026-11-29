import type { Language } from "./landingMessages";
import "./RegistrationJourney.css";

export default function MembershipCard({ language, role, name, number, date, tier }: {
  language: Language;
  role: string;
  name: string;
  number?: string;
  date?: string;
  tier?: { id: string; label: string };
}) {
  const ar = language === "ar";
  const title = ar ? "بطاقة العضوية" : "Membership card";
  const pending = ar ? "قيد التسجيل" : "Pending registration";
  return <section className="registration-membership-card" aria-label={title} data-tier={tier?.id}>
    <div className="registration-membership-brand"><span lang="ar">صفقات</span><span lang="en">Safaqat</span></div>
    <strong>{role}</strong>
    <dl>
      <dt>{ar ? "الاسم" : "Name"}</dt><dd><bdi>{name || pending}</bdi></dd>
      <dt>{ar ? "رقم العضوية" : "Membership number"}</dt><dd><bdi>{number ?? pending}</bdi></dd>
      <dt>{ar ? "تاريخ الاشتراك" : "Joining date"}</dt><dd><bdi>{date ?? pending}</bdi></dd>
      <dt>{ar ? "نوع العضوية" : "Membership tier"}</dt><dd>{tier?.label ?? pending}</dd>
    </dl>
  </section>;
}
