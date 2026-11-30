import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { scrollProgress } from "../../app/src/app/scrollProgress.ts";

test("scroll progress is hidden at the top and on content that fits", () => {
  assert.equal(scrollProgress(0, 1000, 400), 0);
  assert.equal(scrollProgress(-12, 1000, 400), 0);
  assert.equal(scrollProgress(3, 400, 400), 0);
  assert.equal(scrollProgress(300, 1000, 400), 0.5);
  assert.equal(scrollProgress(599.5, 1000, 400), 1);
  assert.equal(scrollProgress(620, 1000, 400), 1);
});

test("registration targets its content viewport and reserves a dock slot while the control is visible", () => {
  const source = readFileSync(new URL("../../app/src/app/RegistrationPreview.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../app/src/app/RegistrationPreview.css", import.meta.url), "utf8");
  assert.match(source, /registration-stage-scroll" ref=\{viewport}/);
  assert.match(source, /ref=\{scrollContent}/);
  assert.match(source, /<ScrollToTop viewport=\{viewport} content=\{scrollContent}/);
  assert.match(css, /:has\(\.safaqat-scroll-top:not\(\[hidden\]\)\) \{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) 44px/);
});
