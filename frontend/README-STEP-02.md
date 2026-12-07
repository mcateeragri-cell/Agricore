# Step 02: Office review and company assignments

Apply only AFTER installing Step 01 and applying SQL migration 20261118_002.

1. Extract this ZIP into C:\projects\Agricore (it contains frontend/...). Merge folders.
2. In Supabase SQL Editor, run frontend/supabase/migrations/20261118_003_operator_review_and_assignments.sql.
3. Run npm.cmd run build from frontend and inspect errors before deploying.
4. Components/passport/operator-pin-manager.tsx and operator-reports-panel.tsx are ready for embedding in the existing authenticated machine details page; they are NOT mounted automatically because the original machine page is large and should not be overwritten without merging.
5. Example in machine detail page: import OperatorPinManager from "@/Components/passport/operator-pin-manager"; import OperatorReportsPanel from "@/Components/passport/operator-reports-panel"; then render <OperatorPinManager machineId={machineId} /> and <OperatorReportsPanel machineId={machineId} /> in the authenticated area. Only show to users with appropriate edit/settings permissions.
6. APIs: GET /api/operator-logbook/reports?machineId=UUID; PATCH /api/operator-logbook/reports/REPORT_UUID with {"status":"reviewed"}; GET and PUT /api/machines/MACHINE_UUID/company-assignments. PUT JSON {"companyId":"UUID","canViewMachine":true,"canReceiveBreakdowns":true,"canViewOperatorReports":true,"enabled":true}.
7. Assignment records do not yet change normal AgriCore machine access, and do not grant access to private jobs, invoices or notes. A company with an explicit canViewOperatorReports assignment can view only those reports via the new API. Only the owner can approve/reject.
8. No automatic job creation, photos, notification dispatch, or full shared machine editing is included. Those need integration with the existing jobs, storage, and notification systems and testing.
9. IMPORTANT: The existing Step 01 PIN throttle is basic, not atomic; add upstream abuse protection before public rollout. Avoid using PIN submissions as certified statutory safety checks.
