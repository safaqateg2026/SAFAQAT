import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const [outputDir, overlay] = process.argv.slice(2);
assert.ok(outputDir, "Usage: node tools/test_marketplace_browser.mjs <screenshot-dir> [asset-overlay]");
await mkdir(outputDir, { recursive: true });
const focused = process.env.SAFAQAT_UI_FIX_ONLY === "1";
const origin = "https://safaqat-59e.pages.dev";
const profile = await mkdtemp(join(tmpdir(), "safaqat-marketplace-browser-"));
const chrome = spawn(process.env.CHROME_BIN ?? "/opt/google/chrome/chrome", [
  "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking",
  ...(focused ? ["--renderer-process-limit=1", "--no-zygote", "--disable-extensions", "--disable-software-rasterizer",
    "--disable-features=OptimizationGuideOnDeviceModel,OnDeviceModelService"] : []),
  "--no-first-run", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank",
], { stdio: ["ignore", "ignore", "inherit"] });

let ws;
try {
  let port;
  for (let attempts = 0; attempts < 450 && !port; attempts++) {
    try { port = (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]; }
    catch { await wait(100); }
  }
  assert.ok(port, "Headless Chrome did not start");
  const tabs = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
  ws = new WebSocket(tabs.find(tab => tab.type === "page").webSocketDebuggerUrl);
  await new Promise((ready, reject) => { ws.onopen = ready; ws.onerror = reject; });
  let id = 0;
  let failure;
  let session = false;
  const requests = [];
  const pending = new Map();
  const mime = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".webp": "image/webp" };
  function send(method, params = {}) {
    return new Promise((ready, reject) => {
      const requestId = ++id;
      const timeout = setTimeout(() => {
        pending.delete(requestId);
        reject(new Error("Browser timed out during " + method));
      }, 30000);
      pending.set(requestId, { ready, reject, timeout });
      ws.send(JSON.stringify({ id: requestId, method, params }));
    });
  }
  async function intercept({ requestId, request }) {
    const url = new URL(request.url);
    if (url.origin !== origin) return send("Fetch.continueRequest", { requestId });
    const path = decodeURI(url.pathname);
    const file = path.endsWith("/") ? path + "index.html" : path;
    let body;
    let status = 200;
    let contentType = mime[extname(file)] ?? "text/plain";
    if (url.pathname === "/api/account/session") {
      status = session ? 200 : 401;
      contentType = "application/json";
      body = Buffer.from(JSON.stringify(session ? { role: "retailer", expiresAt: Math.floor(Date.now() / 1000) + 90 } : {}));
    } else {
      try { body = await readFile(resolve(overlay, "." + file)); }
      catch { return send("Fetch.continueRequest", { requestId }); }
    }
    return send("Fetch.fulfillRequest", { requestId, responseCode: status,
      responseHeaders: [{ name: "Content-Type", value: contentType }, { name: "Cache-Control", value: "no-store" }],
      body: body.toString("base64") });
  }
  ws.onmessage = ({ data }) => {
    const event = JSON.parse(data);
    if (event.id) {
      const task = pending.get(event.id);
      if (!task) return;
      clearTimeout(task.timeout);
      pending.delete(event.id);
      if (event.error) task.reject(event.error);
      else task.ready(event.result);
    } else if (event.method === "Fetch.requestPaused") {
      void intercept(event.params).catch(error => {
        if (!String(error.message).includes("InterceptionId")) failure = error;
      });
    } else if (event.method === "Network.requestWillBeSent") {
      const request = event.params.request;
      if (request.url.startsWith(origin + "/api/")) requests.push([request.method, new URL(request.url).pathname]);
    }
  };
  await send("Page.enable");
  await send("Network.enable");
  if (overlay) {
    await send("Network.setBypassServiceWorker", { bypass: true });
    await send("Fetch.enable", { patterns: [{ urlPattern: origin + "/*" }] });
  }
  async function evaluate(expression) {
    if (failure) throw failure;
    const result = await send("Runtime.evaluate", { expression, returnByValue: true });
    assert.ok(!result.exceptionDetails, "Browser evaluation raised an exception");
    return result.result.value;
  }
  async function until(expression) {
    for (let count = 0; count < 300; count++) {
      if (await evaluate("Boolean(" + expression + ")")) return;
      await wait(120);
    }
    assert.fail(expression + " | " + await evaluate("JSON.stringify({url: location.href, ready: document.readyState, title: document.title})"));
  }
  async function open(path) {
    const before = await evaluate("performance.timeOrigin");
    await send("Page.navigate", { url: origin + path });
    await until(`location.pathname === ${JSON.stringify(path)} && performance.timeOrigin !== ${before}`);
  }
  async function select(selector) {
    const element = `document.querySelector(${JSON.stringify(selector)})`;
    await until(element);
    if (await evaluate(`${element}.tagName === "BUTTON" && !${element}.matches(".safaqat-guest")`)) {
      await until(`${element} && Object.keys(${element}).some(key =>
        key.startsWith("__reactProps$") && typeof ${element}[key]?.onClick === "function")`);
    }
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  }
  async function screenshot(file) {
    const result = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(outputDir, file + ".png"), Buffer.from(result.data, "base64"));
  }
  async function noOverflow() {
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  }

  async function tap(x, y) {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  async function checkScrollRing(selector, target) {
    const button = `document.querySelector(${JSON.stringify(selector)})`;
    await until(`${button}?.hidden && ${button}.style.getPropertyValue("--scroll-progress") === "0%"`);
    await until(`(${target}).scrollHeight > (${target}).clientHeight + 4`);
    await evaluate(`(() => {
      const element = ${target};
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
    })()`);
    await until(`${button} && !${button}.hidden && parseFloat(${button}.style.getPropertyValue("--scroll-progress")) > 0 &&
      parseFloat(${button}.style.getPropertyValue("--scroll-progress")) < 100`);
    await evaluate(`(${target}).scrollTop = (${target}).scrollHeight`);
    await until(`${button}.style.getPropertyValue("--scroll-progress") === "100%"`);
    await select(selector);
    await until(`${button}.hidden && (${target}).scrollTop === 0`);
  }

  for (const width of [320, 360, 393, 412, 430]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
    await open("/");
    await until('document.querySelector("[data-role=consumer]")');
    await noOverflow();
    await select('[data-role="consumer"]');
    await until(`document.querySelector('[data-registration-stage="1"] .registration-google-button')?.getBoundingClientRect().width > 0`);
    assert.equal(await evaluate('document.querySelector(".registration-google-button").disabled'), true);
    assert.equal(await evaluate('document.querySelector(".registration-phone-section")?.getBoundingClientRect().width ?? 0'), 0);
    const configChecks = requests.filter(([method, path]) => method === "GET" && path === "/api/auth/google/config").length;
    await select(".registration-gmail-section .registration-contact-section button:last-child");
    for (let attempt = 0; attempt < 50 && requests.filter(([method, path]) => method === "GET" && path === "/api/auth/google/config").length <= configChecks; attempt++) await wait(100);
    assert.ok(requests.filter(([method, path]) => method === "GET" && path === "/api/auth/google/config").length > configChecks);
    await until('!document.querySelector(".registration-gmail-section .registration-contact-section button:last-child")?.disabled');

    if (width === 393) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 450, deviceScaleFactor: 1, mobile: true });
      await checkScrollRing(".registration-stage-dock .safaqat-scroll-top", 'document.querySelector(".registration-stage-scroll")');
      await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
    }

    await open("/marketplace/");
    await until('document.querySelector(".mp-search input") && document.querySelector(".mp-nav")');
    await noOverflow();
    assert.equal(await evaluate(`innerWidth === ${width} && [...document.querySelectorAll(".mp-header > div, .mp-search, .mp-search input, .mp-main > *, .mp-nav a")].every(node => {
      const rect = node.getBoundingClientRect();
      return rect.left >= -1 && rect.right <= innerWidth + 1;
    })`), true);

    assert.equal(await evaluate(`(() => {
      const search = document.querySelector(".mp-search").getBoundingClientRect();
      return Math.abs(search.left - (innerWidth - search.right)) <= 1 && search.width >= innerWidth - 34;
    })()`), true);
    await send("Emulation.setDeviceMetricsOverride", { width, height: 520, deviceScaleFactor: 1, mobile: true });
    await checkScrollRing(".safaqat-scroll-top-page", "document.scrollingElement");
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
    await select(".mp-menu summary");
    await until('document.querySelector(".mp-menu").open');
    await noOverflow();
    const [x, y] = await evaluate(`(() => {
      const rect = document.querySelector('.mp-nav a[href="/marketplace/categories/"]').getBoundingClientRect();
      return [rect.x + rect.width / 2, rect.y + rect.height / 2];
    })()`);
    await tap(x, y);
    await until('!document.querySelector(".mp-menu").open');
    assert.equal(await evaluate("location.pathname"), "/marketplace/");
    await tap(x, y);
    await until('location.pathname === "/marketplace/categories/"');
  }
  console.log("Registration and marketplace scroll rings, symmetric layout and outside taps passed at mobile widths from 320 to 430 CSS px.");
  if (!focused) await testMarketplace();

  async function testMarketplace() {
    requests.length = 0;
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await open("/");
    await until('document.querySelector(".safaqat-guest") && document.readyState !== "loading"');
    await wait(4000);
    await screenshot("production-landing-mobile");
    await select(".safaqat-guest");
    await until('location.pathname === "/marketplace/" && document.querySelector(".mp-guest")');
    assert.equal(await evaluate('document.querySelector(".mp-guest h2").textContent'), "تصفح كزائر");
    assert.equal(await evaluate('document.querySelector(".mp-guest p").textContent'), "يمكنك الآن تصفح التطبيق ومشاهدة المنتجات والأسعار بكل حرية.");
    assert.equal(await evaluate('document.querySelector(".mp-guest p+p").textContent'), "للشراء أو طلب عروض الجملة، قم بإنشاء حساب أو تسجيل الدخول لاحقًا.");
    assert.equal(await evaluate('document.documentElement.dir'), "rtl");
    await noOverflow();
    await screenshot("marketplace-mobile-ar");
    await select('.mp-quick a[href="/marketplace/categories/"]');
    await until('document.querySelectorAll(".mp-category-grid a").length === 8');
    await select('.mp-category-grid a[href$="category=food"]');
    await until('document.querySelector(".mp-product-link") && document.querySelector(".mp-selection-trigger").textContent.includes("مواد غذائية")');
    assert.equal(await evaluate('document.querySelectorAll(".mp-product").length'), 1);
    await select(".mp-filters .mp-selection:first-child button");
    await until('document.querySelector("[role=listbox] [aria-selected=true]")?.textContent.includes("مواد غذائية")');
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until('!document.querySelector(".mp-selection-menu")');
    await select(".mp-filters .mp-selection:nth-child(2) button");
    await until('document.querySelectorAll(".mp-selection-menu [role=option]").length === 2');
    await evaluate('document.querySelector(".mp-selection-menu [role=option]:last-child").click()');
    await until('!document.querySelector(".mp-selection-menu")');
    await select(".mp-product-link");
    await until('document.querySelector(".mp-detail-info .mp-gold")');
    await select(".mp-detail-info .mp-gold");
    await until('document.querySelector(".mp-header-actions a span")?.textContent === "1"');
    await select('.mp-header-actions a[href="/marketplace/cart/"]');
    await until('document.querySelector(".mp-cart-item output")?.textContent === "1"');
    await select(".mp-stepper button:last-child");
    await until('document.querySelector(".mp-cart-item output")?.textContent === "2"');
    await open("/marketplace/cart/");
    await until('document.querySelector(".mp-cart-item output")?.textContent === "2"');
    await select(".mp-summary a");
    await until('document.querySelector(".mp-private")?.dataset.access === "guest"');
    await open("/marketplace/orders/");
    await until('document.querySelector(".mp-private")?.dataset.access === "guest"');
    await open("/marketplace/messages/");
    await until('document.querySelector(".mp-private")?.dataset.access === "guest"');
    await open("/marketplace/coverage/");
    await until('document.querySelector(".mp-map")?.textContent.includes("50 كم")');
    await screenshot("marketplace-coverage-mobile");
    await open("/marketplace/nearby/");
    await select(".mp-tabs button:last-child");
    await until('document.querySelector(".mp-tabs button:last-child").getAttribute("aria-pressed") === "true"');
    await open("/marketplace/roles/");
    await until('document.querySelectorAll(".mp-rows a").length === 5');
    if (overlay) {
      session = true;
      await open("/marketplace/account/");
      await until('document.querySelector(".mp-private")?.dataset.access === "active"');
    }

    await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 820, deviceScaleFactor: 1, mobile: false });
    await open("/marketplace/products/");
    await select('.mp-header-actions button');
    await until('document.documentElement.dir === "ltr" && document.querySelector(".mp-product h2")?.textContent === "SAFAQAT"');
    await noOverflow();
    await screenshot("marketplace-desktop-en");
    assert.ok(requests.length >= 3);
    assert.ok(requests.every(([method, path]) => method === "GET" && path === "/api/account/session"),
      "Marketplace must make no production writes or fetch private records");
    console.log("Mobile RTL and desktop LTR passed, including guest entry, catalog, cart, protected pages, coverage and role navigation.");
  }
} finally {
  ws?.close();
  chrome.kill();
  await wait(500);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
