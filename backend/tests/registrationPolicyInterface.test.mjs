import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../app/src/app/RegistrationPreview.tsx", import.meta.url), "utf8");

test("all five policies share one initially unchecked agreement and submission stays gated", () => {
  assert.match(source, /\[copy\.terms, copy\.privacy, copy\.commission, copy\.sales, copy\.deliveryPolicy\]/);
  assert.equal([...source.matchAll(/type="checkbox"/g)].length, 1);
  assert.match(source, /\[accepted, setAccepted\] = useState\(false\)/);
  assert.match(source, /<button type="button" className="registration-confirm-basics" aria-describedby="registration-completion-status"[\s\S]*?\{ar \? "تأكيد الموافقة وإنهاء التسجيل"/);
  assert.doesNotMatch(source, /فحص الحقول التجريبية|experimental field check/i);
});
