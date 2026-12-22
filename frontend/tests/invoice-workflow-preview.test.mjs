import test from "node:test";
import assert from "node:assert/strict";
import { invoiceFocusId, invoiceQueueHref, focusedInvoiceEntry } from "../lib/service/invoice-workflow.ts";
const id="12345678-1234-1234-1234-123456789abc";
test("invoice queue links accept only record UUIDs",()=>{assert.equal(invoiceQueueHref(id),`/invoices/from-job?job=${id}`);for(const v of ["../admin","https://example.com","",null,{},id+"&x=1"])assert.equal(invoiceFocusId(v),null);});
test("focused job must exist in the supplied authorised queue",()=>{const row={id,kind:"exception"};assert.equal(focusedInvoiceEntry([row],id),row);assert.equal(focusedInvoiceEntry([],id),undefined);assert.equal(focusedInvoiceEntry([row],null),undefined);});
