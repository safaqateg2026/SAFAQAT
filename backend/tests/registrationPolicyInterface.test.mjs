import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../app/src/app/RegistrationPreview.tsx", import.meta.url), "utf8");

test("all five policies share one initially unchecked agreement and submission stays gated", () => {
  assert.match(source, /\{ label: copy\.terms, href: "\/terms\/" \}[\s\S]*\{ label: copy\.privacy, href: "\/privacy\/" \}[\s\S]*\{ label: copy\.commission, href: "\/commission\/" \}[\s\S]*\{ label: copy\.sales, href: "\/sales\/" \}[\s\S]*\{ label: copy\.deliveryPolicy, href: "\/delivery\/" \}/);
  assert.equal([...source.matchAll(/type="checkbox"/g)].length, 1);
  assert.match(source, /\[accepted, setAccepted\] = useState\(false\)/);
  assert.match(source, /disabled=\{!canSubmit \|\| !phoneReady \|\| !accepted \|\| !requiredConfirmed \|\| Boolean\(saving\)\}/);
  assert.match(source, /تأكيد الموافقة وإنهاء التسجيل/);
  assert.match(source, /Confirm Agreement and Complete Registration/);
  assert.doesNotMatch(source, /فحص الحقول التجريبية|experimental field check/i);
});
