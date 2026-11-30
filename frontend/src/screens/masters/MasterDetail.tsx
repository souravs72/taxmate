import { useNavigate, useParams } from "react-router-dom";
import { useDoc } from "../../lib/resource";
import { ErrorBox, Loading, PageHead } from "../../components/ui";
import DocHistory from "../../components/DocHistory";
import DocTabShell from "../../components/DocTabShell";

interface MasterDetailProps {
  doctype: string;
  routeBase: string;
  title: string;
}

export default function MasterDetail({ doctype, routeBase, title }: MasterDetailProps) {
  const { name = "" } = useParams();
  const nav = useNavigate();
  const { data, error, isLoading, mutate } = useDoc<Record<string, unknown>>(doctype, name);

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={() => mutate()} />;
  if (!data) return null;

  const displayTitle = (data.employee_name || data.title || data.department_name || data.designation_name || data.branch || data.name || "") as string;

  return (
    <>
      <PageHead
        eyebrow={
          <button type="button" className="btn quiet" onClick={() => nav(routeBase)}>
            {title}
          </button>
        }
        title={displayTitle}
        actions={<DocHistory doctype={doctype} name={name} />}
      >
        <p className="sub" style={{ marginTop: 7 }}>
          <span className="ordno">{name}</span>
        </p>
      </PageHead>
      <DocTabShell doctype={doctype} name={name} doc={data} />
    </>
  );
}
