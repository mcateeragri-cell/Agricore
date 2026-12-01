import { NextRequest,NextResponse } from 'next/server';
import { PDFDocument,StandardFonts } from 'pdf-lib';
import { access,reply } from '../access';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(req:NextRequest){
 const a=await access(req.nextUrl.searchParams.get('provider')||'');if(!a.ok)return a.response;
 const id=req.nextUrl.searchParams.get('id')||'',kind=req.nextUrl.searchParams.get('kind');
 if(!/^[0-9a-f-]{36}$/i.test(id)||!['quote','invoice'].includes(kind||''))return reply({error:'Invalid document'},400);
 const quote=kind==='quote';const {db,c,k}=a;
 const [doc,brand,customer]=await Promise.all([
 db.from(quote?'quotes':'invoices').select(quote?'quote_number,title,quote_date,expiry_date,subtotal,discount_total,vat_total,total,status':'invoice_number,issue_date,due_date,subtotal,vat_amount,total,status,amount_paid,billing_address').eq('id',id).eq('company_id',c).eq('customer_id',k).in('status',quote?['sent','viewed','accepted','rejected','expired','converted']:['sent','part_paid','paid','overdue']).maybeSingle(),
 db.from('company_settings').select('company_name,currency_code,phone,email').eq('company_id',c).single(),
 db.from('customers').select('business_name,contact_name').eq('company_id',c).eq('id',k).single()]);
 if(doc.error||!doc.data||brand.error||customer.error)return reply({error:'Document unavailable'},404);
 const items=await db.from(quote?'quote_items':'invoice_items').select('description,quantity,unit_price,line_total').eq('company_id',c).eq(quote?'quote_id':'invoice_id',id).order('sort_order');
 if(items.error)return reply({error:'Unable to load document'},500);
 const d=doc.data as unknown as Record<string,unknown>;const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);const bold=await pdf.embedFont(StandardFonts.HelveticaBold);let page=pdf.addPage([595,842]),y=790;
 const clean=(v:unknown)=>String(v??'').replace(/[^\x20-\x7e]/g,'?');
 function line(v:unknown,strong=false){const f=strong?bold:font;let text=clean(v);while(text.length){let n=Math.min(text.length,100);while(n>1&&f.widthOfTextAtSize(text.slice(0,n),11)>495)n--;if(y<50){page=pdf.addPage([595,842]);y=790;}page.drawText(text.slice(0,n),{x:50,y,size:11,font:f});y-=17;text=text.slice(n);} }
 const money=(v:unknown)=>`${brand.data.currency_code||'GBP'} ${Number(v??0).toFixed(2)}`;
 const number=String(d[quote?'quote_number':'invoice_number']||id);
 line(brand.data.company_name,true);line(brand.data.email);line(brand.data.phone);line(`${quote?'Quotation':'Invoice'} ${number} - portal copy`,true);line(customer.data.business_name||customer.data.contact_name);if(!quote)line(d.billing_address);line(`Date: ${d[quote?'quote_date':'issue_date']||''}`);line(`${quote?'Expiry':'Due'}: ${d[quote?'expiry_date':'due_date']||''}`);line(`Status: ${d.status}`);if(quote)line(d.title);y-=12;
 for(const item of items.data??[]){line(item.description,true);line(`${item.quantity} x ${money(item.unit_price)} = ${money(item.line_total)}`);}
 y-=12;line(`Subtotal: ${money(d.subtotal)}`);if(quote)line(`Discount: ${money(d.discount_total)}`);line(`Tax: ${money(d[quote?'vat_total':'vat_amount'])}`);line(`Total: ${money(d.total)}`,true);if(!quote){line(`Paid: ${money(d.amount_paid)}`);line(`Balance: ${money(Math.max(0,Number(d.total)-Number(d.amount_paid||0)))}`,true);}line('Contact your service provider for the original document and terms.');
 return new NextResponse(Buffer.from(await pdf.save()),{headers:{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${number.replace(/[^a-zA-Z0-9_-]/g,'_')}.pdf"`,'Cache-Control':'private, no-store'}});
}
