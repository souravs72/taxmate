import { useFrappePostCall } from "frappe-react-sdk";
import { useListViewSpec } from "../../lib/listMeta";
import { useState, useEffect } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useDeskForm } from "../../lib/deskForm";
import { useSession } from "../../lib/session";
import { canWrite } from "../../lib/roles";
import { t } from "../../i18n/strings";
import { ErrorBox, Loading, PageHead, Pill } from "../../components/ui";
import { statusClass } from "../../components/DocList";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

interface MasterDetailProps {
  doctype: string;
  routeBase: string;
  title: string;
}

export default function MasterDetail({ doctype, routeBase, title }: MasterDetailProps) {
  const { name = "new" } = useParams();
  const nav = useNavigate();
  const declaration = useFrappePostCall("taxmate.uae_corporate_tax.doctype.uae_ct_exemption_review.uae_ct_exemption_review.confirm");
  const session = useSession();
  const { spec, error: specError, mutate: reloadSpec } = useListViewSpec(doctype);

  const { isNew, existing, values, seed, setValues, setField, save, busy, saveError } = useDeskForm(doctype, name);
  const [params] = useSearchParams();
  useEffect(() => {
    if (isNew && doctype.startsWith("UAE ") && session.company) {
      seed({ company: session.company });
    }
    if (isNew && doctype === "Item Price") {
      seed({ item_code: params.get("item_code"), uom: params.get("uom") });
    }
  }, [doctype, isNew, params, seed, session.company]);
  const [isEditing, setIsEditing] = useState(false);
  const log = doctype === "UAE E-Invoice Log";
  const writable = (!log || (!isNew && values.status === "Failed" && !values.asp_document_id && !!values.uuid))
    && canWrite(session) && !!spec?.permissions?.[isNew ? "create" : "write"]
    && !Number(values.docstatus);
  const editing = writable && (isNew || isEditing);

  if (isNew && doctype.startsWith("UAE ")) {
    if (specError) return <ErrorBox error={specError} onRetry={() => reloadSpec()} />;
    if (!spec) return <Loading />;
    if (!writable) return <PageHead title={t("filing.unavailable")} />;
  }
  if (!isNew && existing.isLoading) return <Loading />;
  if (!isNew && existing.error) return <ErrorBox error={existing.error} onRetry={() => existing.mutate()} />;

  const singular = doctype === "UAE CT Filing Log" ? t("nav.ct")
    : doctype === "UAE ESR Filing" ? t("nav.esr")
    : doctype === "UAE UBO Register" ? t("nav.ubo") : doctype;
  const displayTitle = (
    values.employee_name ||
    values.title ||
    values.department_name ||
    values.designation_name ||
    values.branch ||
    values.salary_component ||
    values.agent_name ||
    values.name ||
    name
  ) as string;

  async function onSave() {
    if (!editing || busy) return;
    try {
      const doc = await save(!isNew && doctype.startsWith("UAE ") ? { modified: values.modified } : {});
      setIsEditing(false);
      nav(`${doctype === "Item Price" ? "/item-prices" : routeBase}/${encodeURIComponent(String(doc.name))}`);
    } catch {
      /* saveError displayed via ErrorBox */
    }
  }

  const status = values.status ? String(values.status) : null;
  const isActive = values.is_active != null ? String(values.is_active) : null;
  const isDisabled = values.disabled != null ? Number(values.disabled) : null;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav(routeBase)}>
            {doctype.startsWith("UAE ") ? singular : title}
          </button>
        }
        title={isNew ? `${t("list.new")} ${singular}` : displayTitle}
        actions={
          <>
            {doctype === "UAE CT Exemption Review" && !editing && writable && values.status === "Awaiting confirmation" &&
              <button type="button" className="btn" style={{ minHeight: 44 }} disabled={declaration.loading || !values.authority_reference || !values.authority_receipt || !values.authority_date}
                onClick={() => {
                  if (window.confirm(t("ct.verifyDeclaration"))) {
                    void declaration.call({ name, modified: values.modified }).then(() => existing.mutate()).catch(() => undefined);
                  }
                }}>{t("ct.recordDeclaration")}</button>}
            {!isNew && <DocHistory doctype={doctype} name={name} />}
            {editing ? (
              <>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() => {
                    if (isNew) nav(routeBase);
                    else { setValues({ ...existing.data }); setIsEditing(false); }
                  }}
                >
                  {t("soc.discard")}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => void onSave()}
                >
                  {busy ? t("soc.saving") : t("form.save")}
                </button>
              </>
            ) : writable ? (
              <button
                type="button"
                className="btn"
                onClick={() => setIsEditing(true)}
              >
                {t("form.edit")}
              </button>
            ) : null}
          </>
        }
      >
        {!isNew && (
          <p className="sub" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 7 }}>
            <span className="ordno">{name}</span>
            {status && <Pill cls={statusClass(status)}>{status}</Pill>}
            {isActive && (
              <Pill cls={isActive === "Yes" ? "p-done" : "p-cxl"}>
                {isActive === "Yes" ? t("list.yes") || "Active" : t("list.no") || "Inactive"}
              </Pill>
            )}
            {isDisabled !== null && (
              <Pill cls={isDisabled ? "p-cxl" : "p-done"}>
                {isDisabled ? t("common.disabled") || "Disabled" : t("mop.enabled") || "Enabled"}
              </Pill>
            )}
            {values.company ? <Pill cls="p-flat">{String(values.company)}</Pill> : null}
          </p>
        )}
      </PageHead>

      {log && editing && <label className="field">
        {t("elog.evidence")}
        <input className="ctl" value={String(values.absence_reference ?? "")} disabled={busy}
          onChange={e => setField("absence_reference", e.target.value)} />
      </label>}
      <DocTabShell
        doctype={doctype}
        name={isNew ? "" : name}
        doc={doctype === "UAE CT Exemption Review" ? { ...values, doctype } : values}
        disabled={busy || !editing || log}
        onChange={editing && !log ? setField : undefined}
      >
        {declaration.error && <ErrorBox error={declaration.error} />}
        {saveError ? <ErrorBox error={saveError} /> : null}
      </DocTabShell>
    </>
  );
}
