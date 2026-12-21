import test from "node:test";
import assert from "node:assert/strict";
import {
  overdue,
  cashAfterBills,
  closingBalances,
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

test("supplier bill coverage preserves missing inputs, cents and shortfalls", () => {
  assert.equal(cashAfterBills(undefined, 0, 0), null);
  assert.equal(cashAfterBills(0, undefined, 0), null);
  assert.equal(cashAfterBills(0, 0, undefined), null);
  assert.equal(cashAfterBills(0, 0, 0), 0);
  assert.equal(cashAfterBills(0.3, 0.2, 0.1), 0);
  assert.equal(cashAfterBills(100.01, 90, 12.1), -2.09);
  assert.equal(cashAfterBills(95499.39, 55156, 0), 40343.39);
});

test("cash history includes the partial month and preserves prior opening balances", () => {
  assert.deepEqual(closingBalances(0, []), []);
  assert.deepEqual(closingBalances(-40, [20]), [-40]);
  const series = Object.freeze([17, -500.33, 20.12, 0]);
  assert.deepEqual(closingBalances(-40.2, series), [440.01, -60.32, -40.2, -40.2]);
});
