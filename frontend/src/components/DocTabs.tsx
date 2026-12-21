/**
 * Desk-style form tabs (form-tabs-list / nav-link).
 * Callers: DocTabShell for every sidebar DocType detail/form.
 * Schema: tabs[{id,label}]; mirrors frappe/public/scss/desk/form.scss .form-tabs.
 * User: keep the design of documents, tabs, and fields similar to frappe/erpnext.
 */
import type { DocTab } from "../lib/docLayout";

type Props = {
  tabs: DocTab[];
  active: string;
  onChange: (id: string) => void;
};

export default function DocTabs({ tabs, active, onChange }: Props) {
  if (tabs.length <= 1) return null;
  return (
    <div className="tm-form-tabs-list" role="tablist">
      <ul className="tm-form-tabs">
        {tabs.map((tab, index) => {
          const on = active === tab.id;
          return (
            <li key={tab.id} role="presentation" className="tm-nav-item">
              <button
                type="button"
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                onKeyDown={event => {
                  const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
                  const step = rtl ? -1 : 1;
                  const target = {
                    ArrowRight: index + step,
                    ArrowLeft: index - step,
                    Home: 0,
                    End: tabs.length - 1,
                  }[event.key];
                  if (target === undefined) return;
                  event.preventDefault();
                  const next = (target + tabs.length) % tabs.length;
                  const group = event.currentTarget.closest('[role="tablist"]');
                  group?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
                  onChange(tabs[next].id);
                }}
                className={`tm-nav-link${on ? " active" : ""}`}
                onClick={() => onChange(tab.id)}
              >
                {tab.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
