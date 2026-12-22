import { createHash } from "node:crypto";

export type PreparedLine = {
  item_type: "labour" | "part" | "callout" | "travel" | "other";
  source_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  sort_order: number;
};
export type DraftOptions = { vatRate: number; dueInDays: number; includeZeroValueWorkDescription: boolean; travelCharge: number; calloutCharge: number };
export type DraftDefaults = { vatRate: unknown; dueInDays: unknown };
const maxAmount = 9_999_999.99;
export function validNumber(value: unknown, max: number): number | null {
  if(typeof value!=="number"&&typeof value!=="string")return null;
  if(typeof value==="string"&&!/^\d+(?:\.\d+)?$/.test(value.trim()))return null;
  const n=Number(value);
  return Number.isFinite(n)&&n>=0&&n<=max?n:null;
}
function roundPositive(value:number){return Math.round(value+Number.EPSILON*Math.max(1,Math.abs(value)));}
export function moneyCents(value:number){return roundPositive(value*100);}
export function readDraftOptions(input:Record<string,unknown>,defaults:DraftDefaults):DraftOptions|null {
  const vatRate=validNumber(input.vatRate===undefined?defaults.vatRate:input.vatRate,100);
  const dueInDays=validNumber(input.dueInDays===undefined?defaults.dueInDays:input.dueInDays,365);
  const travelCharge=validNumber(input.travelCharge===undefined?0:input.travelCharge,maxAmount);
  const calloutCharge=validNumber(input.calloutCharge===undefined?0:input.calloutCharge,maxAmount);
  const include=input.includeZeroValueWorkDescription;
  if(vatRate===null||dueInDays===null||travelCharge===null||calloutCharge===null||!Number.isInteger(dueInDays)||Math.abs(vatRate*1000-Math.round(vatRate*1000))>1e-7||Math.abs(travelCharge*100-moneyCents(travelCharge))>1e-6||Math.abs(calloutCharge*100-moneyCents(calloutCharge))>1e-6||(include!==undefined&&typeof include!=="boolean"))return null;
  return {vatRate,dueInDays,travelCharge,calloutCharge,includeZeroValueWorkDescription:include!==false};
}
export function prepareLine(type:PreparedLine["item_type"],sourceId:string|null,description:string,quantity:unknown,rate:unknown,order:number):PreparedLine|null {
  const qty=validNumber(quantity,1_000_000);
  const price=validNumber(rate,maxAmount);
  if(qty===null||price===null||!description.trim()||qty===0)return null;
  const unitCents=moneyCents(price);
  const lineCents=roundPositive(qty*unitCents);
  if(!Number.isSafeInteger(lineCents)||lineCents>moneyCents(maxAmount))return null;
  return {item_type:type,source_id:sourceId,description,quantity:qty,unit_price:unitCents/100,line_total:lineCents/100,sort_order:order};
}
export function preparedTotals(lines:readonly PreparedLine[],vatRate:number){
  if(validNumber(vatRate,100)===null)return null;
  if(lines.some(line=>!Number.isFinite(line.line_total)||line.line_total<0))return null;
  const subtotal=lines.reduce((sum,line)=>sum+moneyCents(line.line_total),0);
  if(!Number.isSafeInteger(subtotal)||subtotal>moneyCents(maxAmount))return null;
  const vat=Math.round(subtotal*Math.round(vatRate*1000)/100000);
  if(!Number.isSafeInteger(subtotal+vat)||subtotal+vat>moneyCents(maxAmount))return null;
  return {subtotal:subtotal/100,vatAmount:vat/100,total:(subtotal+vat)/100};
}
// A version fingerprint is a stale-preview detector, never an authorization token.
function canonical(value:unknown):unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,val])=>[key,canonical(val)]));
  return value;
}
export function preparationFingerprint(value:unknown){
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
export function completeVisibleRows(visibleCount:number|null,loaded:number,actualCount:number|null){
  return Number.isInteger(actualCount)&&actualCount===visibleCount&&visibleCount===loaded;
}

// Match returned persisted items by stable sort order, not response ordering.
export function persistedLinesMatch(expected:readonly PreparedLine[],actual:readonly Record<string,unknown>[]|null|undefined){
  if(!actual||actual.length!==expected.length)return false;
  const seen=new Set<number>();
  for(const row of actual){
    const order=validNumber(row.sort_order,expected.length-1);
    if(order===null||!Number.isInteger(order)||seen.has(order))return false;
    seen.add(order);const wanted=expected[order];
    if(!wanted||row.item_type!==wanted.item_type||row.source_id!==wanted.source_id||row.description!==wanted.description||
       validNumber(row.quantity,1_000_000)!==wanted.quantity||validNumber(row.unit_price,maxAmount)!==wanted.unit_price||validNumber(row.line_total,maxAmount)!==wanted.line_total)return false;
  }
  return true;
}
