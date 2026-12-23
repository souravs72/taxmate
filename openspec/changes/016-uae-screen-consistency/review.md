# UAE register design review

Review date 23 December 2026. Tested on the local demo at port 8001. This review covers presentation, navigation and selected interactions. It does not certify tax calculations or external filings.

## Screen findings and changes

| Menu | Problem | Change and evidence |
| --- | --- | --- |
| VAT 201 | Date fields spanned a whole row each. Labels did not target the inputs. | Paired dates on desktop, stacked dates on phones, associated labels and retained separate filing actions. Opened a draft and its setup link. |
| Corporate Tax | A long reference split status from the filing period. The registration warning and action area competed for attention. | Shared the VAT return heading, separated registration guidance, grouped the two states and isolated the filing controls. Reviewed the existing draft and new elections form. |
| ESR | A historical year was hard to identify from its generated ID. | Use the financial year when available. Preserve the historical cutoff and the permission-aware metadata form. Checked the new form, sampled detail and restricted routes. |
| UBO Register | Read-only information resembled disabled inputs. | Show readable values with a separate status. Tested opening the register, editing, discarding and adding an unsaved owner on mobile. |
| Late Filings | The due date was buried in the form. | Grouped deadline, status and reference in the header. Followed Open filing to VAT 201 as accountant and owner. |
| E-Invoice Log | The empty list offered irrelevant filters. The record ID dominated the mobile card. | Added an invoice-specific empty state, prioritized the invoice on mobile and limited selection controls to writable views. Inspected an example detail. No live provider traffic. |
| E-Invoice ASP | Unrelated settings links preceded connection settings. | Moved links below the form, retained the site-wide warning and associated credential labels with inputs. Reviewed as Administrator without editing secrets. |
| Related Parties | Company and party fields stacked into half the page. | Corrected the column layout and prioritized the party name. Reviewed new and sample saved forms. |
| VAT Groups | Member editing and representative identity lacked hierarchy. | Prioritized the group registration number, separated reading from editing and checked the second member row on mobile. |
| Bad Debt Relief | Most fields ran down one narrow column. | Split the form into original invoice, write-off and notification, claim amounts and evidence. Unit tests check preservation of custom fields and section visibility. |
| Customs Declarations | Source and declaration details wrapped into separate half-width rows. | Repaired responsive columns, used declaration number for the record title, and differentiated Edit from Submit. Checked creation and sample detail. |
| Capital Goods Adjustments | Company and dates occupied half the available width. | Paired the period fields and retained the full-width asset table. Tested adding a mobile adjustment row. |

## Verification boundaries

The final browser pass captured 100 screenshots at 1440 and 390 pixels including setup. Seven registers without saved demo records used additional browser-only document and attachment fixtures at 1280 and 320 pixels. No fixture was submitted. The Arabic dark theme was simulated via session preferences on eleven client menus. No page-level horizontal overflow was recorded. English labels from Frappe metadata remain in those views. A complete bilingual and assistive-technology review remains open.

The role matrix exercised accountant, owner, provider administrator, another accountant, clerk, manager, viewer, assignment operator and guest. Manager resolved to viewer on the demo. A first run used an administrator session with a different active company and correctly received two denials. The active company was verified on repeat. No permission rules were relaxed.
