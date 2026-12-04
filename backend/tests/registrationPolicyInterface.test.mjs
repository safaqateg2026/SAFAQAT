import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../../app/src/app/RegistrationPreview.tsx", import.meta.url), "utf8");
const landing = readFileSync(new URL("../../app/src/app/SafaqatLanding.tsx", import.meta.url), "utf8");
const contactVerification = readFileSync(new URL("../../app/src/app/ContactVerification.tsx", import.meta.url), "utf8");

test("policy acceptance contains the age declaration without a separate age prompt", () => {
  assert.match(source, /key: "terms", label: copy\.terms, href: "\/terms\/"[\s\S]*key: "privacy", label: copy\.privacy, href: "\/privacy\/"[\s\S]*key: "commission", label: copy\.commission, href: "\/commission\/"[\s\S]*key: "sales", label: copy\.sales, href: "\/sales\/"[\s\S]*key: "delivery", label: copy\.deliveryPolicy, href: "\/delivery\/"/);
  assert.equal([...source.matchAll(/type="checkbox"/g)].length, 1);
  assert.match(source, /\[accepted, setAccepted\] = useState\(false\)/);
  assert.match(source, /disabled=\{!canSubmit \|\| !phoneReady \|\| !accepted \|\| !requiredConfirmed \|\| Boolean\(saving\)\}/);
  assert.match(source, /ageEligible: adultOnly \? accepted : undefined/);
  assert.match(source, /I accept the referenced terms and service policies and acknowledge the Privacy Notice\$\{adultOnly \? ", and confirm that I am at least 18 years old" : ""\}/);
  assert.doesNotMatch(landing, /safaqat-google-age|I confirm I am 18|أؤكد أن عمري/);
  assert.doesNotMatch(contactVerification, /adultConfirmation|safaqat-google-age|I confirm I am 18|أؤكد أن عمري/);
  assert.match(source, /تأكيد الموافقة وإنهاء التسجيل/);
  assert.match(source, /Confirm Agreement and Complete Registration/);
  assert.doesNotMatch(source, /فحص الحقول التجريبية|experimental field check/i);
});
