import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = name => readFileSync(new URL("../../app/src/app/" + name, import.meta.url), "utf8");

test("registration screens are isolated while their fields stay available to the draft serializer", () => {
  const form = read("RegistrationPreview.tsx");
  const draft = read("RegistrationDraft.tsx");
  assert.match(form, /data-registration-stage=\{activeStep}/);
  assert.match(form, /hidden=\{index !== activeStep} inert=\{index !== activeStep}/);
  assert.doesNotMatch(form, /<details|<summary/);
  assert.match(draft, /form\.dataset\.registrationStage/);
  assert.match(draft, /Array\.from\(form\.elements\)/);
});

test("seals display trusted confirmation and preserve email-first authorization", () => {
  const form = read("RegistrationPreview.tsx");
  assert.match(form, /!emailReady \|\| !emailConfirmed \? 1 : !phoneReady \? 2 : finalStep/);
  assert.match(form, /const completed = completedSteps\.has\(index\)/);
  assert.match(form, /if \(ok\) \{\s*setConfirmed/);
  assert.match(form, /previousAuthorizedPhone\.current && phone !== previousAuthorizedPhone\.current/);
  assert.match(form, /<EmailPhoneAuthorization/);
  assert.doesNotMatch(form, /<PhoneVerification/);
});
