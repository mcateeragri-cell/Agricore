AGRICORE PASSPORT QR FIX — 18 NOVEMBER 2026

This patch changes only two frontend files. The existing public passport page, authenticated issuing API, and SQL migration remain as they are in your source.

INSTALL
1. Back up the two files, then extract this ZIP into C:\projects\Agricore\frontend, merging folders.
2. In Supabase SQL Editor, confirm the previously supplied migration frontend/supabase/migrations/20261118_001_machine_public_passports.sql has been run. If not, review and run it once before testing. Do not publish service-role credentials.
3. In C:\projects\Agricore\frontend run: npm.cmd run build
4. Stage ONLY these two files from repository root C:\projects\Agricore:
   git add -- "frontend/utils/supabase/middleware.ts" "frontend/app/customers/[id]/machines/[machineId]/MachineQrSticker.tsx"
   git diff --cached --stat
   git commit -m "Route machine QR stickers to public passports"
   git push origin main
5. After Vercel shows Ready, generate a NEW sticker. Existing printed stickers still point to the old protected URL.
6. Scan the new QR code using a private/incognito browser. Confirm the passport displays make/model/type/year without login, while /customers/... still requires authorisation.

LIMITATIONS
- This patch does not implement verified owner/driver identities or a public service history. The public view is deliberately minimal.
- A public QR is a bearer capability: anyone who possesses it can see the limited passport fields.
- The issuing API requires machines.edit or settings.manage and a matching company machine.
- Build and production integration tests must be run locally; no Supabase credentials are included.
