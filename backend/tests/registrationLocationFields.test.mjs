import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../app/src/app/RegistrationLocation.tsx", import.meta.url),
  "utf8"
);

test("registration exposes named location fields", () => {
  for (const name of [
    "address",
    "governorateCode",
    "districtCode",
    "latitude",
    "longitude",
    "locationSource",
    "locationAccuracy",
    "locationTimestamp"
  ]) {
    assert.ok(source.includes(`name="${name}"`));
  }
});

test("coordinates require a selected point and approved locality selection", () => {
  assert.match(source, /const selectedPoint = locality \? selection : undefined/);
  assert.match(source, /name="latitude" value=\{selectedPoint\?\.point\[1\] \?\? ""}/);
  assert.match(source, /name="longitude" value=\{selectedPoint\?\.point\[0\] \?\? ""}/);
});

test("address edits discard the point and invalidate section confirmation", () => {
  assert.match(source, /setAddress\(event\.target\.value\);\s*setSelection\(undefined\);\s*onEdit\?\.\(\);/);
});

test("locality changes require reconfirmation", () => {
  assert.match(source, /setLocality\(id\);\s*onEdit\?\.\(\);/);
});
