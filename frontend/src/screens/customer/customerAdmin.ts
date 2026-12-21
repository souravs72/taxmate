import { t } from "../../i18n/strings";
import type { ActionItem } from "../../components/ActionMenu";

export function customerAdmin(admin = false, developer = false, list = false): ActionItem[] {
  const link = (key: string, path: string) => ({
    key,
    label: t("cust." + key),
    onClick: () => {
      window.open(path, "_blank", "noopener,noreferrer");
    },
  });
  return [
    ...(admin
      ? [
          link("settings", "/desk/customer?tm_customer_tool=settings"),
          link("customize", "/desk/customize-form?doc_type=Customer"),
          ...(developer ? [link("doctype", "/desk/doctype/Customer")] : []),
          ...(list
            ? [
                link("listSettings", "/desk/customer?tm_customer_tool=list"),
                link("userPerm", "/desk/user-permission?allow=Customer"),
                link("rolePerm", "/desk/permission-manager/Customer"),
                link("import", "/desk/data-import?reference_doctype=Customer"),
              ]
            : []),
        ]
      : []),
    link("docs", "https://docs.frappe.io/erpnext/user/manual/en/customer"),
  ];
}

/** The local bench can run over HTTP, where Clipboard API is unavailable. */
export async function copyCustomerUrl() {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(window.location.href);
  const input = document.createElement("textarea");
  input.value = window.location.href;
  input.readOnly = true;
  document.body.append(input);
  try {
    input.select();
    if (!document.execCommand("copy")) throw new Error(t("cust.copyFailed"));
  } finally {
    input.remove();
  }
}
