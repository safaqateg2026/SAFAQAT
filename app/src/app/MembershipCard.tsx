import Image from "next/image";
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
    <div className="registration-membership-brand"><Image src="/images/membership/approved-lockup.webp" width={320} height={54} unoptimized alt="صفقات · Safaqat" /></div>
    <strong>{role}</strong>
    <div className="registration-membership-referral" aria-label={ar ? "رمز الإحالة غير متاح بعد" : "Referral code unavailable"}>
      <JourneyIcon name="lock" />
      <span>{ar ? "رمز الإحالة" : "Referral QR"}</span>
    </div>
    <dl>
      <dt>{ar ? "الاسم" : "Name"}</dt><dd><bdi>{name || pending}</bdi></dd>
      <dt>{ar ? "رقم العضوية" : "Membership number"}</dt><dd><bdi>{number ?? pending}</bdi></dd>
      <dt>{ar ? "تاريخ الاشتراك" : "Joining date"}</dt><dd><bdi>{date ?? pending}</bdi></dd>
      <dt>{ar ? "نوع العضوية" : "Membership tier"}</dt><dd>{tier?.label ?? pending}</dd>
    </dl>
  </section>;
}

const paths = {
  email: "M3 5h18v14H3zM3 6l9 7 9-7",
  phone: "M7 3h10v18H7zM11 18h2",
  identity: "M3 5h18v14H3zM13 10h5m-5 4h5M5 16c0-4 6-4 6 0M10 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0",
  business: "M4 10h16v10H4zM3 10l2-6h14l2 6M9 20v-6h6v6",
  location: "M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 0 1 14 0zM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
  review: "M5 4h14v17H5zM9 4V2h6v2m-7 9 3 3 5-6",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  card: "M3 5h18v14H3zM3 10h18m-14 5h5",
  star: "m12 3 2.8 5.8 6.4.9-4.6 4.6 1.1 6.4-5.7-3-5.7 3 1.1-6.4L2.8 9.7l6.4-.9z",
};

export function JourneyIcon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}
