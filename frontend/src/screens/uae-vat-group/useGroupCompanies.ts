import { useFrappeGetCall } from "frappe-react-sdk";
import { METHOD } from "../../lib/frappe";
import { useSession } from "../../lib/session";

type Company = { name: string; country: string };

export function useGroupCompanies() {
  const session = useSession();
  const request = useFrappeGetCall<{ message: { companies: Company[] } }>(
    METHOD.listMyCompanies, undefined, session.user ? "my-companies-" + session.user : null,
  );
  const companies = request.data?.message.companies.filter(c => c.country === "United Arab Emirates") ?? [];
  const canCreate = companies.length >= 2 && companies.some(c => c.name === session.company);
  return { request, canCreate, companies };
}
