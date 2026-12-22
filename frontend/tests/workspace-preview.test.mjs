import { test } from "node:test";
import assert from "node:assert/strict";
import { isLinkActive, bestNavigationHref } from "../Components/navigation/navigation-match.ts";
import { canUseOfficeAssistant } from "../Components/assistant/availability.ts";
import { summarizeInvoices } from "../lib/assistant/ledger.ts";

test("department query is ignored for active route matching", () => {
  assert.equal(isLinkActive("/quotes", "/quotes?scope=service"), true);
  assert.equal(isLinkActive("/quotes/abc", "/quotes?scope=service"), true);
  assert.equal(isLinkActive("/quotes-new", "/quotes?scope=service"), false);
});
test("nested destination has precedence over parent link", () => {
  assert.equal(bestNavigationHref("/stock/purchase-orders/abc", ["/stock", "/stock/purchase-orders"]), "/stock/purchase-orders");
  assert.equal(bestNavigationHref("/unknown", ["/stock"]), null);
  assert.equal(isLinkActive("/administration/finance/dashboard", "/administration/finance"), false);
});
test("assistant launch is limited to company-wide administrators with feature enabled", () => {
  const old = process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED;
  process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED = "true";
  try {
    const allowed = { activeCompany: { id: "test" }, role: "company_admin", enabledFeatures: ["ai_diagnostics"], branchAccess: { operationsScope: "company", financeScope: "company" } };
    assert.equal(canUseOfficeAssistant(allowed), true);
    assert.equal(canUseOfficeAssistant({ ...allowed, role: "technician" }), false);
    assert.equal(canUseOfficeAssistant({ ...allowed, activeCompany: null }), false);
    assert.equal(canUseOfficeAssistant({ ...allowed, enabledFeatures: [] }), false);
    assert.equal(canUseOfficeAssistant({ ...allowed, branchAccess: { operationsScope: "company", financeScope: "branch" } }), false);
  } finally { if (old === undefined) delete process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED; else process.env.NEXT_PUBLIC_AGRICORE_ASSISTANT_ENABLED = old; }
});
test("ledger separates drafts, receivables and overdue amounts", () => {
  const rows = [
    { status: "sent", total: 100, amount_paid: 25, due_date: "2026-12-01", customer_name: "Fixture" },
    { status: "draft", total: 50, amount_paid: 0 },
    { status: "void", total: 500, amount_paid: 0 },
    { status: "paid", total: 200, amount_paid: 200 },
    { status: "sent", total: 25, amount_paid: 0, due_date: "2027-01-01" }
  ];
  const result = summarizeInvoices(rows, "2026-12-19");
  assert.equal(result.outstanding, 100);
  assert.equal(result.overdue, 75);
  assert.equal(result.draftBalance, 50);
});
test("invalid invoice status is not silently interpreted as zero", () => {
  assert.throws(() => summarizeInvoices([{ status: "unexpected", total: 10 }], "2026-12-19"));
});
