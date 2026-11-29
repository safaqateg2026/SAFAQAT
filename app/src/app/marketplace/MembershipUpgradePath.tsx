"use client";

import { type ReactNode, useEffect, useState } from "react";
import MembershipCard, { JourneyIcon } from "../MembershipCard";
import type { Language } from "../landingMessages";
import "./membership.css";

const tiers = {
  basic: ["العضوية الأساسية", "Basic"],
  silver: ["العضوية الفضية", "Silver"],
  gold: ["العضوية الذهبية", "Gold"],
  platinum: ["العضوية البلاتينية", "Platinum"],
  vip_success_partner: ["VIP شركاء النجاح", "VIP Success Partner"],
};
type Tier = keyof typeof tiers;
const roles = {
  consumer: ["مستهلك", "Consumer"],
  retailer: ["تاجر", "Merchant"],
  supplier: ["مورد", "Supplier"],
  sales_representative: ["مندوب مبيعات شركة", "Company sales representative"],
  factory: ["مصنع", "Factory"],
  courier: ["مندوب توصيل", "Delivery courier"],
};

type Progress = {
  role: keyof typeof roles;
  name: string;
  membershipNumber: string;
  joinedAt: number;
  tier: Tier;
  unit: "completed_deliveries" | "egp_minor";
  eligibleProgress: number;
  completedTiers: Tier[];
  next: { tier: Tier; target: number; remaining: number } | null;
};

export default function MembershipUpgradePath({ language, children }: { language: Language; children: ReactNode }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const ar = language === "ar";
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/account/membership", { cache: "no-store", signal: controller.signal });
      if (response.ok && !controller.signal.aborted) {
        const data: Progress = await response.json();
        if (!controller.signal.aborted) setProgress(data);
      }
    }
    void load().catch(() => {});
    return () => controller.abort();
  }, []);
  if (!progress) return children;

  const locale = ar ? "ar-EG" : "en-EG";
  const format = progress.unit === "egp_minor"
    ? new Intl.NumberFormat(locale, { style: "currency", currency: "EGP", minimumFractionDigits: 0 })
    : new Intl.NumberFormat(locale);
  const value = (amount: number) => progress.unit === "egp_minor" ? format.format(amount / 100) :
    ar ? `${format.format(amount)} طلب توصيل مكتمل` : `${format.format(amount)} completed deliveries`;
  const label = (tier: Tier) => tiers[tier][ar ? 0 : 1];

  const joiningDate = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Africa/Cairo" })
    .format(progress.joinedAt * 1000);
  return <div className="membership-account">
    <MembershipCard language={language} name={progress.name} role={roles[progress.role][ar ? 0 : 1]}
      number={progress.membershipNumber} date={joiningDate} tier={{ id: progress.tier, label: label(progress.tier) }} />
    <section className="membership-path" aria-labelledby="membership-path-title" dir={ar ? "rtl" : "ltr"}>
      <h2 id="membership-path-title">{ar ? "مسار ترقية العضوية" : "Membership upgrade path"}</h2>
      <ol>
        {(Object.keys(tiers) as Tier[]).map(tier => {
          const current = tier === progress.tier;
          const completed = progress.completedTiers.includes(tier);
          const next = tier === progress.next?.tier;
          const status = current ? (ar ? "العضوية الحالية" : "Current tier") :
            completed ? (ar ? "مكتملة" : "Completed") :
            next ? (ar ? "الترقية التالية" : "Next tier") : (ar ? "مغلقة" : "Locked");
          return <li key={tier} data-tier={tier} data-state={current || completed ? "earned" : next ? "next" : "locked"}
            aria-current={current ? "step" : undefined}>
            <span className="membership-tier-icon" aria-hidden="true"><JourneyIcon name={current || completed ? "card" : next ? "star" : "lock"} /></span>
            <strong>{label(tier)}</strong>
            <small>{status}</small>
            {progress.next?.tier === tier && <span className="membership-next-target">{value(progress.next.target)}</span>}
          </li>;
        })}
      </ol>
      {progress.next && <dl>
        <div><dt>{ar ? "التقدم المؤهل" : "Eligible progress"}</dt><dd>{value(progress.eligibleProgress)}</dd></div>
        <div><dt>{ar ? "المتبقي" : "Remaining"}</dt><dd>{value(progress.next.remaining)}</dd></div>
      </dl>}
    </section>
  </div>;
}
