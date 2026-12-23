# Operational review decisions

Managers can return or reject a draft with a required reason. Both decisions stop submission and remove the draft from pending. Rejection records a declined revision. The original creator can save corrections and explicitly request review again. No stock, accounting or cancellation events occur until final ERPNext submission.

Use a private, append-only review DocType and Frappe Notification Log links. Check tenant, entitlement, available workflow action, document version and actor at every transition. Serialize decisions against the current document. Enforce holds on native submission too.

- Verify decision, notification, correction, resubmission, subsequent approval and history.
- Verify stale, conflicting, foreign and direct-submit denials.
- Verify manager and creator screens on desktop and mobile with isolated temporary records.
