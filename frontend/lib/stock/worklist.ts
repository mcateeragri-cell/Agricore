export type DepotBalance = {quantity_in_stock:number|string|null; quantity_reserved:number|string|null; minimum_stock:number|string|null};
export type InventoryAvailability = { onHand: number; reserved: number; available: number; minimum: number; gap: number; status:"in_stock"|"low_stock"|"out_of_stock"|"not_stocked"|"unknown" };
function quantity(value:unknown) {const n=Number(value);return value!==null&&value!==undefined&&String(value).trim()!==""&&Number.isFinite(n)&&n>=0?n:null;}
const roundQuantity=(n:number)=>Math.round(n*1000)/1000;
export function availability(balances:DepotBalance[]): InventoryAvailability {
  if (!balances.length) return {onHand:0,reserved:0,available:0,minimum:0,gap:0,status:"not_stocked"};
  let onHand=0,reserved=0,minimum=0;
  for (const row of balances) {
    const stock=quantity(row.quantity_in_stock), locked=quantity(row.quantity_reserved), min=quantity(row.minimum_stock);
    if (stock===null||locked===null||min===null||locked>stock) return {onHand:0,reserved:0,available:0,minimum:0,gap:0,status:"unknown"};
    onHand+=stock;reserved+=locked;minimum+=min;
  }
  onHand=roundQuantity(onHand);reserved=roundQuantity(reserved);minimum=roundQuantity(minimum);
  const available=roundQuantity(onHand-reserved),gap=roundQuantity(Math.max(0,minimum-available));
  return {onHand,reserved,available,minimum,gap,status:available===0?"out_of_stock":available<=minimum?"low_stock":"in_stock"};
}
export const stockViews=[{value:"all",label:"All items"},{value:"reorder",label:"Review replenishment"},{value:"low_stock",label:"Low available"},{value:"out_of_stock",label:"None available"},{value:"in_stock",label:"Available"},{value:"not_stocked",label:"No depot balance"},{value:"unknown",label:"Unavailable"}] as const;
export type StockView=typeof stockViews[number]["value"];
export function matchesStockView(status:InventoryAvailability["status"],view:StockView){
 return view==="all"||(view==="reorder"?status==="low_stock"||status==="out_of_stock":view===status);
}
export const purchaseViews=[{value:"open",label:"Open orders"},{value:"late",label:"Late deliveries"},{value:"draft",label:"Draft"},{value:"ordered",label:"Ordered"},{value:"part_received",label:"Part received"},{value:"received",label:"Received"},{value:"cancelled",label:"Cancelled"},{value:"all",label:"All orders"}] as const;
export type PurchaseView=typeof purchaseViews[number]["value"];
export function purchaseMatchesView(row:{status:string;expected_date:string|null},view:PurchaseView,today:string){
  if(view==="all")return true;
  if(view==="open")return ["draft","ordered","part_received"].includes(row.status);
  if(view==="late"){const date=row.expected_date?.slice(0,10);return ["ordered","part_received"].includes(row.status)&&Boolean(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date<today);}
  return row.status===view;
}
export function matchSupplier(suppliers:{id:string;name:string}[],name:string|null|undefined){
 const key=name?.trim().toLowerCase();if(!key)return null;
 const matches=suppliers.filter(row=>row.name.trim().toLowerCase()===key);
 return matches.length===1?matches[0]:null;
}
export type PurchaseLineInput={stock_item_id:string;description:string;quantity:string;unit_cost:string;vat_rate:string};
export function validatePurchaseLines(lines:PurchaseLineInput[],allowedItems:Set<string>){
 if(!lines.length)return "Add at least one order line.";
 for(const [index,line] of lines.entries()){
   const prefix="Line "+(index+1)+": ";
   if(!line.description.trim())return prefix+"Enter a description or remove the line.";
   if(line.stock_item_id&&!allowedItems.has(line.stock_item_id))return prefix+"Select an available stock item.";
   const qty=quantity(line.quantity),cost=quantity(line.unit_cost),vat=quantity(line.vat_rate);
   if(qty===null||qty<=0||qty>99999999999.999||Math.abs(qty*1000-Math.round(qty*1000))>1e-5)return prefix+"Enter a positive quantity with up to three decimal places.";
   if(cost===null||cost>9999999999.99||Math.abs(cost*100-Math.round(cost*100))>1e-5)return prefix+"Enter a finite, non-negative unit cost with up to two decimal places.";
   if(vat===null||vat>100||Math.abs(vat*100-Math.round(vat*100))>1e-5)return prefix+"Enter a tax rate from 0 to 100 with up to two decimal places.";
 }
 return "";
}
export type ReceiptLine={id:string;stock_item_id:string|null;description:string;quantity_ordered:number|string;quantity_received:number|string};
export function prepareReceipt(lines:ReceiptLine[],input:Record<string,string>){
 const entries:{id:string;stockItemId:string;amount:number}[]=[];
 for(const line of lines){
  const raw=input[line.id]??"0",amount=raw.trim()===""?0:quantity(raw);
  const ordered=quantity(line.quantity_ordered),received=quantity(line.quantity_received);
  if(ordered===null||received===null||received>ordered)return {error:"Invalid received quantities. Reload the order.",entries:[]};
  if(amount===null||Math.abs(amount*1000-Math.round(amount*1000))>1e-5)return {error:"Enter a valid non-negative quantity for "+line.description+".",entries:[]};
  if(amount===0)continue;
  if(amount>roundQuantity(ordered-received))return {error:"Cannot receive more than outstanding for "+line.description+".",entries:[]};
  if(!line.stock_item_id)return {error:"Link "+line.description+" to a stock item first.",entries:[]};
  entries.push({id:line.id,stockItemId:line.stock_item_id,amount});
 }
 return {error:entries.length?"":"Enter the quantities actually delivered.",entries};
}
