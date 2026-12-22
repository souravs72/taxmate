import { useFrappePostCall } from "frappe-react-sdk";
import { useSession } from "./session";

export function useExport() {
  const session = useSession();
  const auth = useFrappePostCall<{ message: boolean }>("taxmate.api.exports.authorize");
  const allowed = session.is_app_provider || ["accountant", "owner"].includes(session.spa_role || "");
  async function authorize(kind: "report" | "customers" | "portfolio", report = "", companies = [session.company]) {
    const result = await auth.call({ kind, report, companies });
    if (!result.message) throw new Error("Export denied");
  }
  return { allowed, authorize, loading: auth.loading, error: auth.error };
}
