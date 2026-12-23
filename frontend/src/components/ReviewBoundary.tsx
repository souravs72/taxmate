import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useFrappeGetCall, useFrappePostCall } from "frappe-react-sdk";
import { METHOD } from "../lib/frappe";
import { operations } from "../lib/operations";
import { useSession } from "../lib/session";
import { getLang } from "../lib/i18n";
import { ErrorBox } from "./ui";

const Hold = createContext(false);
export const useReviewHold = () => useContext(Hold);
const tr = (en: string, ar: string) => (getLang() === "ar" ? ar : en);
type Review = {
  decision?: "Returned" | "Rejected" | "Resubmitted";
  creator?: boolean;
  corrected?: boolean;
  remarks?: string;
  modified?: string;
  review?: string;
};

export function ReviewBoundary({ path, children }: { path: string; children: ReactNode }) {
  const [, slug, encoded, mode, extra] = path.split("/");
  const doctype = Object.entries(operations).find(([, v]) => v[1] === slug)?.[0];
  if (!doctype || !encoded || encoded === "new" || extra || (mode && mode !== "edit")) return <>{children}</>;
  let name: string;
  try {
    name = decodeURIComponent(encoded);
  } catch {
    return <>{children}</>;
  }
  return (
    <ReviewState key={path} doctype={doctype} name={name} path={path} editing={mode === "edit"}>
      {children}
    </ReviewState>
  );
}

function ReviewState({
  doctype,
  name,
  path,
  editing,
  children,
}: {
  doctype: string;
  name: string;
  path: string;
  editing: boolean;
  children: ReactNode;
}) {
  const { company, user } = useSession();
  const params = { company, doctype, name };
  const status = useFrappeGetCall<{ message: Review }>(
    METHOD.reviewStatus,
    params,
    company ? [user, company, path, "review"].join(":") : null,
    { refreshInterval: 30000, dedupingInterval: 0 }
  );
  const post = useFrappePostCall(METHOD.reviewResubmit);
  const [error, setError] = useState<unknown>();
  const lock = useRef(false);
  const review = status.data?.message;
  const held = review?.decision === "Returned" || review?.decision === "Rejected";
  const waiting = review?.decision === "Resubmitted" && review.creator;
  async function resubmit() {
    if (lock.current || !review?.corrected) return;
    lock.current = true;
    setError(undefined);
    try {
      await post.call({ ...params, review: review.review, modified: review.modified });
      await status.mutate();
    } catch (err) {
      setError(err);
      void status.mutate();
    } finally {
      lock.current = false;
    }
  }
  return (
    <Hold.Provider value={held || !!waiting || !review || !!status.error}>
      {status.error ? (
        <ErrorBox error={status.error} onRetry={() => void status.mutate()} />
      ) : (
        (held || waiting) && (
          <section className="mq-revision mq-banner" role="status">
            <div>
              <strong>
                {waiting
                  ? tr("Resubmitted for approval", "أعيد الإرسال للموافقة")
                  : review.decision === "Rejected"
                  ? tr("Revision rejected", "تم رفض النسخة")
                  : tr("Corrections requested", "مطلوب تصحيح")}
              </strong>
              {!waiting && review.remarks && <p>{review.remarks}</p>}
              {held && (
                <small>
                  {review.creator
                    ? tr(
                        "Save your corrections, then resubmit this document for approval.",
                        "احفظ التصحيحات ثم أعد إرسال المستند للموافقة."
                      )
                    : tr(
                        "Waiting for the creator to correct and resubmit.",
                        "بانتظار التصحيح وإعادة الإرسال من المنشئ."
                      )}
                </small>
              )}
              {error != null && <ErrorBox error={error} />}
            </div>
            {!editing &&
              held &&
              review.creator &&
              (review.corrected ? (
                <button type="button" className="btn" disabled={post.loading} onClick={() => void resubmit()}>
                  {tr("Resubmit for approval", "إعادة الإرسال للموافقة")}
                </button>
              ) : (
                <Link className="btn ghost" to={path + "/edit"}>
                  {tr("Edit draft", "تعديل المسودة")}
                </Link>
              ))}
          </section>
        )
      )}
      {children}
    </Hold.Provider>
  );
}
