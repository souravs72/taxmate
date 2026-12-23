// Use UTC calendar arithmetic so browser location cannot shift a filing date.
export function completedPeriod(today?: string, frequency?: string, anchor?: string) {
  if (!today || !validDay(today)) return null;
  const end = new Date(today);
  end.setUTCDate(1);
  const step = frequency === "Monthly" ? 1 : frequency === "Quarterly" ? 3 : 0;
  if (!step || (step === 3 && !anchor)) return null;
  if (anchor) {
    if (!validDay(anchor) || !anchor.endsWith("-01")) return null;
    const first = new Date(anchor);
    const elapsed = (end.getUTCFullYear() - first.getUTCFullYear()) * 12 + end.getUTCMonth() - first.getUTCMonth();
    if (elapsed < step) return null;
    end.setUTCMonth(end.getUTCMonth() - elapsed % step);
  }
  const start = new Date(end);
  start.setUTCMonth(start.getUTCMonth() - step);
  end.setUTCDate(0);
  return {start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10)};
}

function validDay(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().startsWith(value);
}
