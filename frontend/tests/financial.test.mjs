import test from "node:test";
import assert from "node:assert/strict";
import {
  overdue,
  margin,
  orderedAccounts,
  portfolioCurrency,
  scale,
} from "../src/screens/dashboard/financial.ts";

test("a loss stays negative and zero revenue has no margin", () => {
  assert.equal(margin(-50, 100), -50);
  assert.equal(margin(0, 0), null);
  assert.equal(margin(0, 120), 0);
});
test("balances are ranked by magnitude without changing the response", () => {
  const rows = [0, 4, -22].map((balance) => ({ balance }));
  assert.deepEqual(
    orderedAccounts(rows).map((a) => a.balance),
    [-22, 4, 0]
  );
  assert.equal(rows[0].balance, 0);
});
test("portfolio money requires one known currency", () => {
  const row = (currency) => ({ currency, receivable: { overdue: 5 } });
  assert.equal(portfolioCurrency([row("AED"), { currency: null, receivable: null }]), "AED");
  assert.equal(portfolioCurrency([row("AED"), row("USD")]), null);
  assert.equal(portfolioCurrency([row(null)]), null);
  assert.equal(portfolioCurrency([]), null);
});
test("chart domains include zero and all signed amounts", () => {
  for (const values of [[], [0], [-25], [400], [-0.1, 0.3], [-4, 10000]]) {
    const ticks = scale(values);
    assert.ok(ticks.includes(0));
    assert.ok(ticks.at(-1) > ticks[0]);
    assert.ok(values.every((v) => ticks[0] <= v && v <= ticks.at(-1)));
  }
});

test("overdue excludes current amounts and includes all late buckets", () => {
  assert.equal(overdue([500, 10, 20, 30, 40]), 100);
  assert.equal(overdue([500]), 0);
});
