/* eslint-disable @next/next/no-html-link-for-pages -- The production landing is a separate static export. */
"use client";

import ScrollProgressRegion from "../ScrollProgressRegion";
import MembershipUpgradePath from "./MembershipUpgradePath";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { categories, copy, labels, products, roles, type Language, type Product, type Section } from "./content";
import Selection from "./Selection";
import "./marketplace.css";

const CoverageMap = dynamic(() => import("./CoverageMap"), { loading: () => <div className="mp-map mp-map-reserved" aria-hidden="true" /> });

export { sections } from "./content";
export type { Section } from "./content";
type View = Section | "dashboard";
type Cart = Record<string, number>;
export type GovernorateOption = { code: string; ar: string; en: string };
type Translate = (value: readonly [string, string]) => string;

const root = "/marketplace/";
const cartKey = "safaqat.marketplace.preview-cart.v1";
const languageKey = "safaqat-language";
const privateSections = new Set<View>(["orders", "messages", "account"]);
const navigation = [
  ["dashboard", "home"], ["categories", "layers"], ["cart", "cart"],
  ["orders", "clipboard"], ["messages", "message"], ["account", "user"],
] as const;

const icons: Record<string, string> = {
  home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z",
  layers: "M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
  cart: "M2 3h3l3 13h11l3-10H6M10 21h.01M18 21h.01",
  clipboard: "M8 5H5v16h14V5h-3M8 3h8v5H8zM8 12h8M8 16h6",
  message: "M3 4h18v12H9l-6 5zM7 9h.01M12 9h.01M17 9h.01",
  user: "M16 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM4 21v-3a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v3z",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9M7 5l10 5",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l6 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  lock: "M6 10V7a6 6 0 0 1 12 0v3M4 10h16v11H4zM12 14v3",
  chev: "M9 5l7 7-7 7",
  store: "M3 9l2-5h14l2 5v3h-3v8H6v-8H3zM6 9h12M10 20v-6h4v6",
  drink: "M8 3h8m-6 0v5l-3 4v9h10v-9l-3-4V3M7 15h10",
  drop: "M12 3c4 5 7 8 7 12a7 7 0 1 1-14 0c0-4 3-7 7-12z",
  spark: "M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z",
  bag: "M5 7h14l2 14H3zM8 7V5a4 4 0 0 1 8 0v2",
  snow: "M12 2v20M3 7l18 10M3 17L21 7M9 4l3 3 3-3M9 20l3-3 3 3",
  team: "M8 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20v-4a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v4zM15 12h3a4 4 0 0 1 4 4v4h-5",
  eye: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
};

function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name] ?? icons.box} /></svg>;
}

function href(view: View, query = "") {
  return (view === "dashboard" ? root : root + view + "/") + query;
}

const ProductImage = memo(function ProductImage({ product, size = 100 }: { product: Product; size?: number }) {
  const branded = product.image === "/images/brand-original.png";
  const visibleWidth = size === 100 ? 75 : size === 76 ? 58 : size;
  // The public export has no image optimizer. These are pre-sized derivatives of the production wordmark.
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="mp-product-art" src={branded ? "/marketplace/product-logo-144-v1.webp" : product.image}
    srcSet={branded ? [144, 256, 512].map(width => `/marketplace/product-logo-${width}-v1.webp ${width}w`).join(", ") : undefined}
    sizes={branded ? visibleWidth + "px" : undefined} alt="" width={size} height={size}
    loading={size === 216 ? "eager" : "lazy"} decoding="async" />;
});

function RouteQuery({ onChange }: { onChange: (params: string) => void }) {
  const params = useSearchParams().toString();
  useEffect(() => onChange(params), [params, onChange]);
  return null;
}

export default function Marketplace({ section, governorates }: { section: View; governorates?: GovernorateOption[] }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [lang, setLang] = useState<Language>("ar");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [productId, setProductId] = useState("");
  const [sort, setSort] = useState("");
  const [governorate, setGovernorate] = useState("");
  const router = useRouter();
  const [cart, setCart] = useState<Cart>({});
  const [announcement, setAnnouncement] = useState("");
  const [nearbyFilter, setNearbyFilter] = useState<"all" | "requests" | "offers">("all");
  const [sessionCheck, setSession] = useState<{ view: View; result: "guest" | "active" } | null>(null);
  const session = sessionCheck?.view === section ? sessionCheck.result : "loading";
  const t: Translate = useCallback(value => value[lang === "ar" ? 0 : 1], [lang]);
  const applyQuery = useCallback((search: string) => {
    const params = new URLSearchParams(search);
    setQuery(params.get("q")?.slice(0, 100) ?? "");
    setCategory(categories.find(item => item.id === params.get("category"))?.id ?? "");
    setProductId(params.get("id") ?? "");
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (localStorage.getItem(languageKey) === "en") setLang("en");
        const saved: unknown = JSON.parse(sessionStorage.getItem(cartKey) ?? "{}");
        if (saved && typeof saved === "object") {
          const items = Object.fromEntries(products.flatMap(({ id }) => {
            const amount: unknown = (saved as Record<string, unknown>)[id];
            return typeof amount === "number" && Number.isInteger(amount) && amount > 0 && amount <= 99 ? [[id, amount]] : [];
          }));
          setCart(items);
        }
      } catch { /* Browsing remains available with storage disabled. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    if (!privateSections.has(section)) return;
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch("/api/account/session", {
          cache: "no-store", credentials: "same-origin", signal: controller.signal,
        });
        const result = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) {
          setSession({ view: section, result: result && typeof result.role === "string" && result.expiresAt * 1000 > Date.now() ? "active" : "guest" });
        }
      } catch {
        if (!controller.signal.aborted) setSession({ view: section, result: "guest" });
      }
    }
    void check();
    return () => controller.abort();
  }, [section]);

  function changeLanguage() {
    const next = lang === "ar" ? "en" : "ar";
    setLang(next);
    try { localStorage.setItem(languageKey, next); } catch { /* This page can still switch. */ }
  }

  function quantity(id: string, amount: number) {
    const next = { ...cart };
    if (amount <= 0) delete next[id];
    else next[id] = Math.min(amount, 99);
    setCart(next);
    try { sessionStorage.setItem(cartKey, JSON.stringify(next)); } catch { /* Use the current view. */ }
    setAnnouncement(amount > 0 ? t(copy.added) : t(copy.remove));
  }

  const count = Object.values(cart).reduce((sum, n) => sum + n, 0);
  const search = query.trim().toLocaleLowerCase();
  const matches = (name: readonly [string, string]) => name.some(value => value.toLocaleLowerCase().includes(search));
  const categoryName = (id: string) => categories.find(item => item.id === id)?.name ?? copy.all;
  const visibleProducts = products.filter(item => (!category || item.category === category) &&
    (matches(item.name) || matches(categoryName(item.category))));
  if (sort === "category") visibleProducts.sort((a, b) => t(categoryName(a.category)).localeCompare(t(categoryName(b.category)), lang));
  const selected = products.find(item => item.id === productId);
  const governorateFilter = governorates && <Selection label={t(copy.governorateFilter)} value={governorate}
    options={[{ value: "", label: t(copy.all) }, ...governorates.map(item => ({ value: item.code, label: item[lang] }))]}
    onChange={setGovernorate} />;
  const empty = (icon: string, text: string) => <div className="mp-empty mp-panel"><Icon name={icon} /><p>{text}</p></div>;
  const rowLink = (view: View, icon: string, text?: string) => <Link prefetch={false} className="mp-row mp-panel" href={href(view)}>
    <span className="mp-icon"><Icon name={icon} /></span><span><strong>{text ?? t(labels[view])}</strong></span><Icon name="chev" />
  </Link>;

  let body: ReactNode;
  switch (section) {
    case "dashboard":
      body = <>
        <section className="mp-guest">
          <div><h2><Icon name="eye" />{t(copy.guest)}</h2><p>{t(copy.guestBrowse)}</p><p>{t(copy.guestJoin)}</p></div>
          {/* eslint-disable-next-line @next/next/no-img-element -- The illustration is already optimized for this static export. */}
          <img src="/marketplace/guest-store.webp" alt="" width={288} height={312} decoding="async" />
        </section>
        <form className="mp-search mp-panel" method="get" action={href("products")} onSubmit={event => {
          event.preventDefault();
          const value = String(new FormData(event.currentTarget).get("q") ?? "");
          router.push(href("products", "?q=" + encodeURIComponent(value)));
        }}><Icon name="search" />
          <input name="q" type="search" aria-label={t(copy.search)} placeholder={t(copy.search)} maxLength={100} />
        </form>
        <div className="mp-quick">{[["categories", "layers"], ["products", "box"], ["roles", "team"], ["cart", "cart"]].map(([view, icon]) =>
          <Link prefetch={false} className="mp-panel" href={href(view as View)} key={view}><Icon name={icon} />{t(labels[view as View])}</Link>)}</div>
        <div className="mp-rows">{rowLink("nearby", "pin")}{rowLink("coverage", "pin")}</div>
      </>;
      break;
    case "categories": {
      const filtered = categories.filter(item => matches(item.name));
      body = <>
        <label className="mp-search mp-panel"><Icon name="search" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t(copy.search)} aria-label={t(copy.search)} /></label>
        {filtered.length ? <div className="mp-category-grid">{filtered.map(item =>
          <Link prefetch={false} className="mp-panel" key={item.id} href={href("products", "?category=" + item.id)}><Icon name={item.icon} /><strong>{t(item.name)}</strong></Link>
        )}</div> : empty("search", t(copy.none))}
      </>;
      break;
    }
    case "products":
      body = <>
        <label className="mp-search mp-panel"><Icon name="search" /><input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={t(copy.search)} aria-label={t(copy.search)} /></label>
        <div className="mp-filters">
          <Selection label={t(labels.categories)} value={category} onChange={setCategory}
            options={[{ value: "", label: t(copy.all) }, ...categories.map(item => ({ value: item.id, label: t(item.name) }))]} />
          <Selection label={t(copy.sort)} value={sort} onChange={setSort}
            options={[{ value: "", label: t(copy.defaultSort) }, { value: "category", label: t(copy.categorySort) }]} />
        </div>
        <p className="mp-note">{t(copy.noCatalog)}</p>
        {visibleProducts.length ? <div className="mp-product-grid">{visibleProducts.map(item =>
          <article key={item.id} className="mp-product mp-panel">
            <Link prefetch={false} href={href("product", "?id=" + item.id)} className="mp-product-link">
              <ProductImage product={item} /><div><h2>{t(item.name)}</h2><p>{t(categoryName(item.category))}</p>
                {item.placeholder && <span className="mp-tag">{t(copy.sample)}</span>}</div>
            </Link>
            <div className="mp-product-bottom"><span>{t(item.priceLabel ?? copy.noPrice)}</span>
              <button className="mp-gold" type="button" onClick={() => quantity(item.id, (cart[item.id] ?? 0) + 1)}>{t(copy.add)}</button>
            </div>
          </article>)}</div> : empty("search", t(copy.none))}
      </>;
      break;
    case "product":
      body = selected ? <article className="mp-detail">
        <div className="mp-product-hero mp-panel"><ProductImage product={selected} size={216} /></div>
        <div className="mp-detail-info"><h2>{t(selected.name)}</h2><p>{t(categoryName(selected.category))}</p>
          {selected.placeholder && <span className="mp-tag">{t(copy.sample)}</span>}
          <dl className="mp-panel mp-facts"><div><dt>{t(copy.wholesale)}</dt><dd>{t(selected.priceLabel ?? copy.noPrice)}</dd></div>
            <div><dt>{t(copy.supplier)}</dt><dd>{t(selected.supplierLabel ?? copy.unavailable)}</dd></div>
            <div><dt>{t(copy.stock)}</dt><dd>{t(selected.availabilityLabel ?? copy.unavailable)}</dd></div></dl>
          <button className="mp-gold" type="button" onClick={() => quantity(selected.id, (cart[selected.id] ?? 0) + 1)}><Icon name="cart" />{t(copy.add)}</button>
        </div>
      </article> : <>{empty("box", t(copy.none))}{rowLink("products", "box", t(copy.browse))}</>;
      break;
    case "cart":
      body = <>
        <p className="mp-note">{t(copy.previewCart)}</p>
        {count === 0 ? <>{empty("cart", t(copy.emptyCart))}{rowLink("products", "box", t(copy.browse))}</> :
          <div className="mp-cart">
            <div className="mp-rows">{products.filter(({ id }) => cart[id]).map(item => <article className="mp-panel mp-cart-item" key={item.id}>
              <ProductImage product={item} size={76} /><div><strong>{t(item.name)}</strong><p>{t(categoryName(item.category))} · {t(copy.sample)}</p>
              <div className="mp-stepper"><button type="button" aria-label={t(copy.decrease)} onClick={() => quantity(item.id, cart[item.id] - 1)}>−</button>
                <output aria-label={t(copy.units)}>{cart[item.id]}</output>
                <button type="button" aria-label={t(copy.increase)} onClick={() => quantity(item.id, cart[item.id] + 1)}>+</button></div></div>
              <button type="button" className="mp-text" onClick={() => quantity(item.id, 0)}>{t(copy.remove)}</button>
            </article>)}</div>
            <aside className="mp-panel mp-summary"><h2>{t(copy.summary)}</h2><p>{t(copy.units)} <strong>{count}</strong></p>
              <p>{t(copy.noPrice)}</p><Link prefetch={false} className="mp-gold" href={href("account")}><Icon name="lock" />{t(copy.checkout)}</Link>
            </aside>
          </div>}
      </>;
      break;
    case "coverage":
      body = <div className="mp-geo"><div className="mp-rows">{governorateFilter}
        <dl className="mp-panel mp-facts"><div><dt>{t(copy.governorate)}</dt><dd>{t(copy.noLocation)}</dd></div>
          <div><dt>{t(copy.radius)}</dt><dd>{t(copy.distance)}</dd></div>
          <div><dt>{t(copy.priority)}</dt><dd>{t(copy.localFirst)}</dd></div></dl>
        {rowLink("nearby", "pin")}
      </div><CoverageMap t={t} /></div>;
      break;
    case "nearby":
      body = <>{governorateFilter}
        <div className="mp-tabs" role="group" aria-label={t(labels.nearby)}>
          {(["all", "requests", "offers"] as const).map(filter => <button type="button" key={filter} aria-pressed={nearbyFilter === filter}
            onClick={() => setNearbyFilter(filter)}>{t(copy[filter])}</button>)}
        </div>
        <p className="mp-note">{t(copy.localFirst)}</p>
        {empty(nearbyFilter === "offers" ? "box" : "pin", t(copy.noNearby))}
        {rowLink("coverage", "pin")}
      </>;
      break;
    case "roles":
      body = <><p className="mp-note">{t(copy.roleNote)}</p><div className="mp-rows">
        {roles.map(role => <Link prefetch={false} className="mp-row mp-panel" key={role.name[1]} href={href(role.section)}>
          <span className="mp-icon"><Icon name={role.icon} /></span><span><strong>{t(role.name)}</strong><small>{t(role.description)}</small></span><Icon name="chev" />
        </Link>)}
        <a className="mp-row mp-panel" href="/?registration=sales_representative">
          <span className="mp-icon"><Icon name="team" /></span><strong>{lang === "ar" ? "تسجيل مندوب مبيعات شركات" : "Sales representative registration"}</strong><Icon name="chev" />
        </a>
        <a className="mp-row mp-panel" href="/?registration=factory">
          <span className="mp-icon"><Icon name="store" /></span><strong>{lang === "ar" ? "تسجيل مصنع" : "Factory registration"}</strong><Icon name="chev" />
        </a>
      </div></>;
      break;
    default: {
      const accessPanel = <section className="mp-panel mp-empty mp-private" data-access={session}>
        <Icon name={session === "active" ? navigation.find(([view]) => view === section)?.[1] ?? "box" : "lock"} />
        <p>{t(session === "loading" ? copy.session : session === "active" ? copy.empty : copy.private)}</p>
        {session === "guest" && <a className="mp-gold" href="/">{t(copy.signIn)}</a>}
      </section>;
      body = section === "account" && session === "active"
        ? <MembershipUpgradePath language={lang}>{accessPanel}</MembershipUpgradePath>
        : accessPanel;
    }
  }

  function dismissMenu() {
    const menu = menuRef.current;
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus({ preventScroll: true });
  }

  const hasScrollControl = ["dashboard", "categories", "products", "account"].includes(section);
  return <div className="mp" data-scroll-control={hasScrollControl} lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
    <Suspense fallback={null}><RouteQuery onChange={applyQuery} /></Suspense>
    <header className="mp-header"><div>
      <details className="mp-menu" ref={menuRef} onKeyDown={event => {
        if (event.key === "Escape" && event.currentTarget.open) dismissMenu();
      }}><summary aria-label={t(copy.menu)}><Icon name="menu" /></summary>
        <button className="mp-menu-dismiss" type="button" onClick={dismissMenu} aria-label={lang === "ar" ? "إغلاق القائمة" : "Close menu"} />
        <nav><a href="/">{t(copy.back)}</a>{(["roles", "coverage", "nearby"] as const).map(view => <Link prefetch={false} href={href(view)} key={view}>{t(labels[view])}</Link>)}</nav>
      </details>
      <Link prefetch={false} className="mp-brand" href={root}><Icon name="cart" /><span>صفقات <bdi>SAFAQAT</bdi></span></Link>
      <div className="mp-header-actions"><Link prefetch={false} href={href("cart")} aria-label={t(labels.cart)}><Icon name="cart" />{count > 0 && <span>{count}</span>}</Link>
        <button type="button" onClick={changeLanguage} aria-label={lang === "ar" ? "English" : "العربية"}>{lang === "ar" ? "EN" : "ع"}</button></div>
    </div></header>
    <main className="mp-main" tabIndex={-1}>
      <div className="mp-heading"><h1>{t(labels[section])}</h1>{section !== "dashboard" && <Link prefetch={false} href={root} aria-label={t(labels.dashboard)}><Icon name="home" /></Link>}</div>
      {body}
      <span className="mp-sr" role="status">{announcement}</span>
    </main>
    {hasScrollControl &&
      <ScrollProgressRegion page topLabel={lang === "ar" ? "العودة إلى الأعلى" : "Back to top"} />}
    <nav className="mp-nav" aria-label={t(copy.menu)}><div>{navigation.map(([view, icon]) =>
      <Link prefetch={false} key={view} href={href(view)} aria-current={view === section ? "page" : undefined}><Icon name={icon} /><span>{t(labels[view])}</span></Link>)}</div></nav>
  </div>;
}
