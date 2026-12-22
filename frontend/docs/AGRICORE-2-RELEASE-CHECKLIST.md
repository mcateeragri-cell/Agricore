# AgriCore 2.0 release gate

Feature freeze: Preview 20. Do not deploy solely because a build passes.

## Local gate
- [ ] Run `node scripts/validate-release.mjs` from frontend; record results.
- [ ] Review git diff and migration inventory; no secrets in commit.
- [ ] Resolve any release-blocking defects.

## Isolated staging gate
- [ ] Separate Supabase project with synthetic data, verified migration order and RLS policies.
- [ ] Vercel preview uses staging credentials only; sandbox payments and email recipients; disable live scheduled workers.
- [ ] Verify company A cannot read or mutate company B data, including APIs, storage, assistant and depot scopes.
- [ ] Test administrator, technician, read-only and customer roles.
- [ ] Customer and machine -> job -> technician completion -> office approval -> invoice -> payment -> reporting.
- [ ] Check VAT rounding, credit notes, duplicate invoice prevention, failed and retried writes, bank reconciliation.
- [ ] Test stock reservation, purchase receipt, parts sales and supplier follow-up.
- [ ] Test assistant approval expiry and stale records; no unapproved sends or writes.
- [ ] Test portal, passport, Connect ingestion, mobile and offline recovery.
- [ ] Verify desktop/mobile navigation, keyboard access, loading and error recovery.

## Production pilot gate
- [ ] Backup database and storage; prove restoration in isolated environment.
- [ ] Record current production deployment and compatible rollback plan (database rollback is separate).
- [ ] Confirm production environment variables and migration compatibility before promoting.
- [ ] Create pilot company and verify permissions, invoice numbering, VAT and payment settings.
- [ ] Monitor errors, failed writes and financial reconciliation daily; stop on data leakage or incorrect financial records.
- [ ] Approve pilot explicitly before broader customer onboarding.

Record tester, date, evidence and outcome for each item. Unchecked items are not passed.
