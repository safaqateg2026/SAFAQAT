import { notFound } from "next/navigation";
import Marketplace from "../Marketplace";
import { governorates } from "../../registrationGeography";
import { sections, type Section } from "../content";

export function generateStaticParams() {
  return [{ section: [] }, ...sections.map(section => ({ section: [section] }))];
}

export default async function MarketplacePage({ params }: { params: Promise<{ section?: string[] }> }) {
  const { section = [] } = await params;
  const view = section[0] ?? "dashboard";
  if (section.length > 1 || (view !== "dashboard" && !sections.includes(view as Section))) notFound();
  const options = view === "coverage" || view === "nearby"
    ? governorates.map(({ code, ar, en }) => ({ code, ar, en }))
    : undefined;
  return <Marketplace section={view as Section | "dashboard"} governorates={options} />;
}
