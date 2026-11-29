import assert from "node:assert/strict";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

const [manifestFile, liveHtmlFile, exportDir, outputDir] = process.argv.slice(2);
assert.ok(outputDir, "Usage: node tools/prepare_marketplace_release.mjs <production-manifest> <production-html> <static-export> <output>");
const manifest = JSON.parse(await readFile(manifestFile, "utf8"));
assert.ok(manifest["/index.html"] && manifest["/sw.js"], "Use the live production asset manifest");
const html = await readFile(liveHtmlFile, "utf8");
assert.equal((html.match(/<\/head>/g) ?? []).length, 1);
assert.match(html, /<button[^>]+class="safaqat-guest"/);
assert.match(html, /اشتري لنشاطك التجاري/);
const hasGuestEntry = html.includes("/marketplace/entry.js");

const destination = resolve(outputDir);
const assets = join(destination, "assets");
const paths = new Set();
const refs = new Set();
async function copy(path) {
  const relative = path.replace(/^\//, "");
  const target = join(assets, relative);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(join(exportDir, relative), target);
  paths.add("/" + relative);
}
async function marketplaceFiles(relative) {
  for (const file of await readdir(join(exportDir, relative), { withFileTypes: true })) {
    const path = relative + "/" + file.name;
    if (file.isDirectory()) await marketplaceFiles(path);
    else if (file.isFile()) {
      await copy(path);
      if (path.endsWith(".html")) {
        const page = await readFile(join(exportDir, path), "utf8");
        for (const [, ref] of page.matchAll(/(?:src|href)="(\/_next\/static\/[^"?]+)"/g)) refs.add(decodeURI(ref));
      }
    }
  }
}
await marketplaceFiles("marketplace");
const lazyManifest = JSON.parse(await readFile(join(exportDir, "../.next/react-loadable-manifest.json"), "utf8"));
for (const [key, item] of Object.entries(lazyManifest)) {
  if (key.includes("marketplace/Marketplace.tsx")) {
    for (const file of item.files) refs.add("/_next/" + file);
  }
}
for (const ref of refs) await copy(ref);

assert.ok(paths.has("/marketplace/index.html") && paths.has("/marketplace/entry.js"));
for (const name of ["categories", "products", "product", "cart", "orders", "messages", "account", "roles", "coverage", "nearby"]) {
  assert.ok(paths.has("/marketplace/" + name + "/index.html"), "Missing route " + name);
}
const injection = '<script src="/marketplace/entry.js" defer></script>';
if (!hasGuestEntry) {
  await writeFile(join(assets, "index.html"), html.replace("</head>", injection + "</head>"));
  paths.add("/index.html");
}
await writeFile(join(destination, "candidate-paths.json"), JSON.stringify([...paths].sort(), null, 2) + "\n");
console.log("Prepared marketplace routes and their referenced chunks. " + (hasGuestEntry ? "Production landing HTML is excluded." : "Added the guest-entry script tag."));
