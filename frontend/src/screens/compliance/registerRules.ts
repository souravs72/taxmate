export function validPeriod(start: string, end: string) {
  return !!start && !!end && start <= end;
}

type Member = { company: string; from_date: string; to_date: string; is_representative: number };

export function validMembers(representative: string, members: Member[]) {
  const reps = members.filter(row => row.is_representative);
  return members.length >= 2 && reps.length === 1 && reps[0].company === representative
    && new Set(members.map(row => row.company)).size === members.length
    && members.every(row => !!row.company && !!row.from_date
      && (!row.to_date || validPeriod(row.from_date, row.to_date)));
}

export function sourcePath(doctype?: string, name?: string) {
  const path = doctype === "UAE VAT 201 Filing Log" ? "/vat-201"
    : doctype === "UAE CT Filing Log" ? "/ct-filings"
    : doctype === "UAE ESR Filing" ? "/esr" : null;
  return path && name ? path + "/" + encodeURIComponent(name) : null;
}
