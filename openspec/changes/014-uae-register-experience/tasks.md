Review register actions, reusable onboarding fields and desktop and mobile layouts. Verify calculations and build.

- Add a restricted setup draft, migration-safe CT fields and review step.
- Verify assignment, company, entitlement, revision and input checks at the API boundary.
- Exercise each register and supported role against the isolated branch on port 8001.

## Local verification and release checklist

- [x] Follow a company draft through accountant, owner and platform review. Verify that a stale save fails and final application updates the correct company and CT settings in one transaction.
- [x] Review the twelve routes at 1440 and 390 pixels, including new forms and existing demo documents. Check late notice navigation, VAT calendar and UBO defaults.
- [x] Check the assigned and unrelated accountant, owner, clerk, viewer, platform and guest access. A Manager maps to viewer on this branch. The assignment operator cannot enter the frontend.
- [x] Exercise CT and VAT recalculation, CSV and PDF packs, local filing, cancellation and amendment. Check private bad debt evidence, customs declarations, capital goods, historical ESR, VAT group member access, UBO edits, related parties and system-managed logs.
- [ ] Before rollout, migrate the selected site, rebuild the frontend and repeat on a clean copy of the target schema. Reconcile overlapping CT settings and permissions if the earlier access-control PR lands first.
- [ ] Validate the provider connection in its sandbox with credentials. Check reviewed registrations and period dates against the client's certificates and EmaraTax before use.

## Clean installation and continuous integration

- Verify the baseline from the target branch, then migrate without demo metadata. Check Company links for all scoped masters and registration columns on the migrated schema.
- Provision the test site with ERPNext setup and reference records before testing. Keep fixtures off existing companies. Exercise the normal validation paths.
- Recheck the port 8001 preview with the compiled assets and existing roles.
