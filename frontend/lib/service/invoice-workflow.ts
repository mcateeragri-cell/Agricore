const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function invoiceFocusId(value:unknown):string|null { return typeof value==="string"&&uuid.test(value)?value.toLowerCase():null; }
export function invoiceQueueHref(id:string):string { const valid=invoiceFocusId(id); return valid?`/invoices/from-job?job=${encodeURIComponent(valid)}`:"/invoices/from-job"; }
export function focusedInvoiceEntry<T extends {id:string}>(entries:readonly T[],id:string|null):T|undefined { return id?entries.find(e=>e.id.toLowerCase()===id):undefined; }
