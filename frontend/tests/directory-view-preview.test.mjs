import test from "node:test";
import assert from "node:assert/strict";
import { readView, writeView, clearViews } from "../lib/directory-view-memory.ts";
test("directory views are isolated by scope and field and can be cleared", () => {
 clearViews(); writeView("company-a:customers:search", "test");
 assert.equal(readView("company-a:customers:search", ""), "test");
 assert.equal(readView("company-b:customers:search", ""), "");
 assert.equal(readView("company-a:machines:search", ""), "");
 clearViews(); assert.equal(readView("company-a:customers:search", ""), "");
});
test("memory is bounded and retains most recently written fields", () => {
 clearViews(); for(let i=0;i<32;i++) writeView(String(i),i);
 writeView("0",99); writeView("32",32);
 assert.equal(readView("1",-1),-1); assert.equal(readView("0",-1),99);
 clearViews();
});
