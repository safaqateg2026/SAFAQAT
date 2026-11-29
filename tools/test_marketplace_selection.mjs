import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { nextOption } from "../app/src/app/marketplace/selectionKeys.ts";
import { categories, products } from "../app/src/app/marketplace/content.ts";

test("listbox arrow keys wrap, Home and End work, and selection keys are distinct", () => {
  assert.equal(nextOption("ArrowDown", 2, 3), 0);
  assert.equal(nextOption("ArrowUp", 0, 3), 2);
  assert.equal(nextOption("Home", 2, 3), 0);
  assert.equal(nextOption("End", 0, 3), 2);
  for (const key of ["Escape", "Enter", "Tab", " "]) assert.equal(nextOption(key, 1, 3), null);
  assert.equal(nextOption("ArrowDown", 0, 0), null);
});

test("the corrected Arabic category retains its existing identifier and product relationships", () => {
  assert.deepEqual(categories.find(item => item.id === "frozen")?.name, ["مجمدات", "Frozen"]);
  assert.equal(products.find(item => item.id === "preview-frozen")?.category, "frozen");
  assert.ok(products.every(product => product.placeholder && !product.priceLabel && !product.availabilityLabel));
});

test("static pages render accessible custom selection triggers and no native selects", async () => {
  for (const [route, expected] of [["products", 2], ["coverage", 1], ["nearby", 1]]) {
    const html = await readFile(new URL("../app/out/marketplace/" + route + "/index.html", import.meta.url), "utf8");
    assert.doesNotMatch(html, /<select(?:\s|>)/);
    const triggers = html.match(/<button[^>]+class="mp-selection-trigger"[^>]+>/g) ?? [];
    assert.equal(triggers.length, expected);
    assert.ok(triggers.every(trigger => trigger.includes('aria-haspopup="listbox"') && trigger.includes('aria-expanded="false"')));
    assert.match(html, /dir="rtl"/);
  }
});
