export type PartyAgeing = {
  rows: { party: string; label: string; buckets: number[]; total: number }[];
  others: null | { count: number; buckets: number[]; total: number };
  total: { buckets: number[]; total: number };
  parties: number;
};

// The server groups positive open balances at booked rates. Keep its rounded
// amounts for labels, and include the residual group in the common bar scale.
export function ageingBars(data: PartyAgeing) {
  const rows = [
    ...data.rows,
    ...(data.others ? [{ ...data.others, party: null, label: null }] : []),
  ];
  const max = Math.max(0, ...rows.map(row => row.total));
  return rows.map(row => ({
    ...row,
    width: max ? (row.total / max) * 100 : 0,
  }));
}
