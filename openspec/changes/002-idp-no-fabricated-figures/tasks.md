# Tasks Checklist: 002 - IDP Scan Never Presents Invented Figures As Read

## Phase 1: Stop silent fabrication
- [x] Pure helpers in `taxmate/idp/provenance.py`: `mark_derived`, `line_from_total`.
- [x] `_ensure_line_from_total` and the salvage fallback use `line_from_total` and mark `items_from_total`.
- [x] `_apply_printed_vat` marks `vat_split` when it rewrites rows.
- [x] `pipeline.normalize_mapped` marks `pages_truncated` from IDP metadata.
- [x] `review_from_extract` exposes `derived`, flags derived items, blocks submit.
- [x] SPA callout + `idp.derived.*` strings (en, ar); rebuild bundle.
- [x] IDP: `llm_vision.read_pages_meta` reports pages read; extractor metadata carries it; no invented confidence.
- [x] Tests: unit tests for helpers and each path; existing scan tests updated.
- [x] Semgrep (frappe rules) on changed Python files.

## Verification notes
- `bench --site taxmate.site run-tests --module taxmate.tests.test_idp_provenance`: 11/11 pass.
- `idp.tests.test_llm_vision_meta`: 5/5 pass.
- `test_idp_desk` has 9 failures that are identical before and after this change (pre-existing).
- `idp.tests.test_scan_api` / `test_scan_state_machine` failures are pre-existing (same counts on the base).
- Semgrep (frappe rules): 4 findings, all on lines not touched by this change.
