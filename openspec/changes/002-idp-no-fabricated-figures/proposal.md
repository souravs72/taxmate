# Change Proposal: 002 - IDP Scan Never Presents Invented Figures As Read

## 1. Problem Statement
Clerks report that a Scan "hallucinates" qty and amounts. Tracing the read path
(`taxmate.idp.pipeline.read_once` -> `idp.extractors.extract_content` ->
`HybridFieldMapper` -> `taxmate.idp.pipeline.normalize_mapped`) shows that a
large share of the wrong figures are produced by our own code, not the model:

1. `masters._ensure_line_from_total` seeds one line `qty 1 x grand_total` when
   the item table was not read.
2. `masters.salvage_from_ocr_text` does the same with `rate = net_total`, and
   when it finds a printed quantity `N` it still sets `rate = amount = total`,
   so `qty x rate != amount` for any `N > 1`.
3. `masters._apply_printed_vat` rewrites each row's amount and rate by a VAT
   ratio and pushes the rounding remainder onto the last row.
4. The model page reader (`idp.extractors.llm_vision`) reads at most 3 pages
   and says nothing about the rest.
5. The vision path reports a hard-coded `confidence = 0.85`.

The review panel shows all of these exactly like figures read off the page.

## 2. Proposed Changes (Phase 1)
- Synthesised rows stay (a draft still needs one line) but are internally
  consistent (`rate = total / qty`, `amount = total`) and are recorded in a
  `derived` list on `extracted_data`, with a reason key.
- VAT-split rows are recorded as `derived` with reason `vat_split`.
- `review_from_extract` returns `derived`, marks the affected items, and turns
  `can_submit` off while anything is derived. A draft can still be saved.
- The SPA shows a warning callout naming each derived reason (English and Arabic).
- IDP reports `pages_read` vs `page_count` for model reads; TaxMate records
  `pages_truncated` as derived when pages were skipped.
- IDP drops the invented `0.85` confidence (returns `None`, as the text-layer
  path already does).

## 3. Out of Scope (later phases)
- Single structured vision call with typed schema and source quotes (phase 2).
- Arithmetic reconciliation that drives confidence and targeted re-reads (phase 3).
- Line-item eval set and correction-driven few-shot (phase 4).
