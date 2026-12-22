export function margin(profit: number, revenue: number) {
  return revenue === 0 ? null : (100 * profit) / revenue;
}

export function orderedAccounts<T extends { balance: number }>(rows: T[]) {
  return [...rows].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

export function portfolioCurrency(
  rows: { currency: string | null; receivable: { overdue: number | null } | null }[]
) {
  const units = new Set(rows.filter((r) => r.receivable?.overdue != null).map((r) => r.currency));
  return units.size === 1 ? [...units][0] : null;
}

export function scale(values: number[]) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 4) / 4;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((v) => v * unit >= rough)! * unit;
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step) || (first ? 0 : 4);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

export function overdue(buckets: number[]) {
  return buckets.slice(1).reduce((sum, value) => sum + value, 0);
}

// Inputs are posted balances rounded to two decimals. Never assume an
// inaccessible ledger or unavailable invoice conversion is a zero balance.
export function cashAfterBills(cash?: number, overdue?: number, dueSoon?: number) {
  if (cash == null || overdue == null || dueSoon == null) return null;
  return (Math.round(cash * 100) - Math.round(overdue * 100) - Math.round(dueSoon * 100)) / 100;
}

// Walk backwards from today's balance, removing each month's net movement.
// The first month's opening is outside the chart.
export function closingBalances(cash: number, movement: number[]) {
  let cents = Math.round(cash * 100);
  const balances = Array<number>(movement.length);
  for (let i = movement.length - 1; i >= 0; i--) {
    balances[i] = cents / 100;
    cents -= Math.round(movement[i] * 100);
  }
  return balances;
}
