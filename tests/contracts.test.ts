import { test } from "node:test";
import assert from "node:assert/strict";
import { clean } from "../shared/contracts";

test("cleanup accepts selections larger than the old action cap", () => {
  const ids = Array.from({ length: 75 }, (_, index) => `action-${index}`);
  assert.equal(clean.input.safeParse({ token: "scan-token", ids }).success, true);
});

test("cleanup still requires at least one selected action", () => {
  assert.equal(clean.input.safeParse({ token: "scan-token", ids: [] }).success, false);
  assert.equal(clean.input.safeParse({ token: "scan-token", ids: ["npm"] }).success, true);
});
