import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const verification = readFileSync(new URL("../../app/src/app/ContactVerification.tsx", import.meta.url), "utf8");
const journey = readFileSync(new URL("../../app/src/app/RegistrationPreview.tsx", import.meta.url), "utf8");

test("email entry enables native browser autofill without device-account permissions", () => {
  assert.match(verification, /name="email" type="email" autoComplete="email" inputMode="email"/);
  assert.match(verification, /value=\{email\} onChange=/);
  assert.doesNotMatch(verification, /requestPermission|navigator\.accounts|navigator\.credentials/);
});

test("OTP authorization stays inaccessible until the subscriber confirms the server-verified email", () => {
  assert.match(verification, /Confirm this email/);
  assert.match(verification, /onConfirmed\?\.\(verifiedEmail\)/);
  assert.match(journey, /const phoneReady = emailReady && emailConfirmed && authorization\?\.email === verifiedEmail/);
  assert.match(journey, /verified=\{emailReady && emailConfirmed\}/);
  assert.match(journey, /email OTP|EmailPhoneAuthorization/);
});
