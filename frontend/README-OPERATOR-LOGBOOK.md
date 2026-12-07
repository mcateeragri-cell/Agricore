# AgriCore Digital Machine Passport — Operator Logbook (initial patch)

## Included
- Public passport operator form: daily six-point checks, engine hours, breakdowns, operator name and PIN.
- Authenticated per-machine PIN configuration API: `PUT /api/machines/{machineId}/operator-pin` with JSON `{ "pin": "123456" }` (6–10 digits). Only users with `machines.edit` or `settings.manage` in the machine-owning company can set/rotate PINs.
- Service-role-only tables for PIN hashes and pending submissions; no browser read access to private records.
- Basic database-backed per-machine/IP failed-attempt throttling (8 attempts / 15 min). Review stronger atomic throttling and edge protection before broad public rollout.
- Shell exemption so the passport page does not inherit private subscription/MFA/module gates.

## Install
1. Extract `frontend/` files over `C:\projects\Agricore\frontend` (merge folders). Back up/commit your current work first.
2. Run `frontend/supabase/migrations/20261118_002_passport_operator_logbook.sql` in production Supabase SQL Editor, **after** the original passport migration. Review any existing inconsistent passport rows before applying the ownership trigger.
3. Configure `SUPABASE_SERVICE_ROLE_KEY` server-side (existing AgriCore configuration). Optional: `PASSPORT_RATE_LIMIT_SECRET` (long random server-side secret).
4. Set a machine PIN using an authenticated request from an authorised AgriCore session. Example in the signed-in browser devtools console (on the AgriCore domain):
   `fetch('/api/machines/MACHINE_UUID/operator-pin',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin:'YOUR_6_TO_10_DIGIT_PIN'})}).then(r=>r.json()).then(console.log)`
   Replace placeholders. Do not share the PIN in screenshots. A settings UI is still needed for routine PIN management.
5. Run `npm.cmd run build` from frontend, then commit only reviewed patch files and deploy. Test the public form on a preview deployment before production.

## Important scope and safeguards
- Operator submissions go into `machine_operator_submissions` with status `pending`. They do **not** automatically create billable jobs or update machine hours in the canonical machine table. An authenticated review/integration UI is a follow-up task.
- The PIN is machine-specific and is hashed with scrypt; rotating it invalidates the old PIN. The public page reveals no PIN hash or submission history.
- This patch does **not** yet provide photo upload, automatic notifications, owner/driver identity verification, or multi-company machine assignment. Those require separate schema, policy, and UI work.
- A shared PIN identifies possession of a PIN, not a specific person. Operator names are self-reported. Avoid using these entries as a legally certified safety inspection without further controls.
- Current attempt throttling is not atomic under concurrency; deploy additional upstream rate limiting for high-volume production usage.
- Do not use public QR possession to grant authenticated company access. Existing machine permissions remain in force.
