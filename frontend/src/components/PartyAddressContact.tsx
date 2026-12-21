/**
 * Desk's Address & Contact tab body for a saved Supplier/Customer: linked
 * addresses and contacts, with New buttons that open the forms already linked.
 * Callers: SupplierForm (tab "contact_and_address_tab").
 * API: METHOD.partyAddressContact → taxmate.api.party_links.get.
 */
import { useFrappeGetCall } from "frappe-react-sdk";
import { useNavigate } from "react-router-dom";

import { ActionMenu } from "./ActionMenu";
import { t } from "../i18n/strings";
import { METHOD, readableError } from "../lib/frappe";

type AddressRow = {
  name: string;
  address_title?: string | null;
  address_type?: string | null;
  display?: string | null;
  is_primary_address?: number;
  is_shipping_address?: number;
};

type ContactRow = {
  name: string;
  full_name?: string | null;
  email_id?: string | null;
  phone?: string | null;
  mobile_no?: string | null;
  is_primary_contact?: number;
};

export default function PartyAddressContact({
  doctype,
  name,
  canCreate,
  changeLink,
  busy,
}: {
  doctype: string;
  name: string;
  canCreate?: (dt: string) => boolean;
  changeLink?: (kind: string, target: string, action: string) => Promise<void>;
  busy?: boolean;
}) {
  const nav = useNavigate();
  const { data, isLoading, error } = useFrappeGetCall<{
    message: { addresses: AddressRow[]; contacts: ContactRow[] };
  }>(METHOD.partyAddressContact, { doctype, name }, `party-links-${doctype}-${name}`);
  const addresses = data?.message?.addresses ?? [];
  const contacts = data?.message?.contacts ?? [];
  const linkQuery = `link_doctype=${encodeURIComponent(doctype)}&link_name=${encodeURIComponent(name)}`;

  function menu(kind: string, target: string, primary?: number) {
    if (doctype !== "Customer") return null;
    const route = kind === "Address" ? "/addresses/" : "/contacts/";
    return (
      <div className="cust-tools">
        <ActionMenu
          label={t("cust.actions")}
          items={[
            { key: "edit", label: t("cust.edit"), onClick: () => nav(route + encodeURIComponent(target)) },
            ...(changeLink
              ? [primary ? "unset" : "primary", "unlink"].map((action) => ({
                  key: action,
                  label: t("cust." + action),
                  disabled: busy,
                  onClick: () => void changeLink(kind, target, action),
                }))
              : []),
          ]}
        />
      </div>
    );
  }

  if (error) {
    return (
      <p className="tm-attachments-error" role="alert">
        {readableError(error).join(" ") || t("attach.failed")}
      </p>
    );
  }

  return (
    <div className="tm-party-links">
      <section aria-labelledby="party-addr-title">
        <div className="tm-party-links-head">
          <h3 id="party-addr-title">{t("party.addresses")}</h3>
          <button
            hidden={canCreate && !canCreate("Address")}
            type="button"
            className="btn ghost sm"
            onClick={() => nav(`/addresses/new?${linkQuery}`)}
          >
            {t("party.newAddress")}
          </button>
        </div>
        {isLoading ? <p className="tm-party-links-empty">{t("party.loading")}</p> : null}
        {!isLoading && !addresses.length ? <p className="tm-party-links-empty">{t("party.noAddress")}</p> : null}
        <ul className="tm-party-cards">
          {addresses.map((row) => (
            <li key={row.name}>
              <button
                type="button"
                className="tm-party-card"
                onClick={() => nav(`/addresses/${encodeURIComponent(row.name)}`)}
              >
                <span className="tm-party-card-title">
                  {row.address_title || row.name}
                  {row.address_type ? <span className="tm-party-tag">{row.address_type}</span> : null}
                  {row.is_primary_address ? <span className="tm-party-tag">{t("party.primary")}</span> : null}
                </span>
                {row.display ? <span className="tm-party-card-body">{row.display}</span> : null}
              </button>
              {menu("Address", row.name, row.is_primary_address)}
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="party-contact-title">
        <div className="tm-party-links-head">
          <h3 id="party-contact-title">{t("party.contacts")}</h3>
          <button
            hidden={canCreate && !canCreate("Contact")}
            type="button"
            className="btn ghost sm"
            onClick={() => nav(`/contacts/new?${linkQuery}`)}
          >
            {t("party.newContact")}
          </button>
        </div>
        {isLoading ? <p className="tm-party-links-empty">{t("party.loading")}</p> : null}
        {!isLoading && !contacts.length ? <p className="tm-party-links-empty">{t("party.noContact")}</p> : null}
        <ul className="tm-party-cards">
          {contacts.map((row) => (
            <li key={row.name}>
              <button
                type="button"
                className="tm-party-card"
                onClick={() => nav(`/contacts/${encodeURIComponent(row.name)}`)}
              >
                <span className="tm-party-card-title">
                  {row.full_name || row.name}
                  {row.is_primary_contact ? <span className="tm-party-tag">{t("party.primary")}</span> : null}
                </span>
                <span className="tm-party-card-body">
                  {[row.email_id, row.mobile_no || row.phone].filter(Boolean).join("\n")}
                </span>
              </button>
              {menu("Contact", row.name, row.is_primary_contact)}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
