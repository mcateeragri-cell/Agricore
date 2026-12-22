export const bankViews=[{value:"review",label:"Needs review"},{value:"unmatched",label:"Unmatched"},{value:"part_matched",label:"Part matched"},{value:"matched",label:"Matched"},{value:"ignored",label:"Ignored"},{value:"all",label:"All loaded"}] as const;
export type BankView=typeof bankViews[number]["value"];
export function bankMatches(status:string,view:BankView){return view==="all"||(view==="review"?["unmatched","part_matched"].includes(status):status===view);}
export function bankScopeAllowed(scope:string,accessibleIds:string[]){return scope==="company"&&accessibleIds.length>0;}
export function moneyCents(value:unknown){if(value===null||value===undefined||String(value).trim()==="")return null;const n=Number(value),cents=Math.round(n*100);return Number.isFinite(n)&&Number.isSafeInteger(cents)&&Math.abs(n*100-cents)<0.0001?cents:null;}
export function bankActivity(rows:{amount:number|string;reconciliation_status:string}[]){let moneyIn=0,moneyOut=0,unknown=0;for(const row of rows){const cents=moneyCents(row.amount);if(cents===null){unknown++;continue;}if(cents>0)moneyIn+=cents;else moneyOut-=cents;}return {moneyIn:unknown?null:moneyIn/100,moneyOut:unknown?null:moneyOut/100,needsReview:rows.filter(r=>bankMatches(r.reconciliation_status,"review")).length,unknown};}
export function exactBankCandidate(input:{transactionAmount:number|string;transactionDate:string;candidateAmount:number|string;candidateDate:string;transactionCurrency:string;candidateCurrency:string}){
 const a=moneyCents(input.transactionAmount),b=moneyCents(input.candidateAmount);const days=Math.abs(Date.parse(input.transactionDate)-Date.parse(input.candidateDate))/86400000;
 return a!==null&&b!==null&&a!==0&&a===b&&Number.isFinite(days)&&days<=7&&input.transactionCurrency===input.candidateCurrency;
}
export function financialYearStart(today:string,month:number,day:number){
 const year=Number(today.slice(0,4));if(!/^\d{4}-\d{2}-\d{2}$/.test(today)||!Number.isInteger(month)||month<1||month>12||!Number.isInteger(day)||day<1||day>31)throw new Error("Invalid financial year settings.");
 const get=(y:number)=>`${y}-${String(month).padStart(2,"0")}-${String(Math.min(day,new Date(Date.UTC(y,month,0)).getUTCDate())).padStart(2,"0")}`;
 const current=get(year);return current>today?get(year-1):current;
}
export type JournalSummaryLine={debit:number|string;credit:number|string;finance_accounts:{system_key:string|null;account_type:string};finance_journals:{journal_date:string;status:string;currency_code:string;exchange_rate:number|string}};
export function summarizeLedger(lines:JournalSummaryLine[],start:string,today:string,currency:string){let cash=0,revenue=0,expenses=0,tax=0;for(const line of lines){const a=line.finance_accounts,j=line.finance_journals;if(!["posted","reversed"].includes(j.status)||j.journal_date>today)continue;if(j.currency_code!==currency||Number(j.exchange_rate)!==1)return null;const debit=moneyCents(line.debit),credit=moneyCents(line.credit);if(debit===null||credit===null||debit<0||credit<0||!a)return null;const net=debit-credit;if(a.system_key==="bank")cash+=net;if(a.system_key==="tax_payable")tax-=net;if(j.journal_date>=start){if(a.account_type==="income")revenue-=net;if(a.account_type==="expense")expenses+=net;}}
 if(![cash,revenue,expenses,tax].every(Number.isSafeInteger))return null;return {cashPosition:cash/100,revenueYtd:revenue/100,expensesYtd:expenses/100,profitYtd:(revenue-expenses)/100,taxLiability:tax/100};}
export function receivableSummary(rows:{status:string;total:number|string|null;amount_paid:number|string|null;due_date:string|null}[],today:string){let outstanding=0,overdue=0,count=0;for(const x of rows){if(["void","draft","paid"].includes(x.status))continue;if(!["approved","sent","part_paid","overdue"].includes(x.status))return null;const total=moneyCents(x.total),paid=moneyCents(x.amount_paid??0);if(total===null||paid===null||total<0||paid<0)return null;const balance=Math.max(0,total-paid);outstanding+=balance;if(balance>0&&x.due_date&&x.due_date<today){overdue+=balance;count++;}}
 return Number.isSafeInteger(outstanding)&&Number.isSafeInteger(overdue)?{outstandingInvoices:outstanding/100,overdueReceivables:overdue/100,overdueCount:count}:null;}
export type ReceiptCandidateInvoice={id:string;invoice_number:string;total:number|string|null;amount_paid:number|string|null;status:string;revolut_order_id:string|null};
export function receiptCandidate(t:{id:string;reference:string|null;amount:number|string;reconciliation_status:string},invoices:ReceiptCandidateInvoice[]){
 if(t.reconciliation_status!=="unmatched"||!t.reference?.trim())return null;
 const matches=invoices.filter(i=>i.invoice_number.trim().toLowerCase()===t.reference!.trim().toLowerCase());if(matches.length!==1)return null;const i=matches[0];
 if(i.invoice_number!==t.reference.trim()||!["sent","overdue","part_paid"].includes(i.status)||i.revolut_order_id)return null;
 const amount=moneyCents(t.amount),paid=moneyCents(i.amount_paid??0),total=moneyCents(i.total);
 if(amount===null||paid===null||total===null||amount<=0||paid<0||amount>total-paid)return null;
 return {id:t.id,invoice:i.invoice_number,invoice_id:i.id,amount:amount/100,paid:paid/100,total:total/100,remaining:(total-paid-amount)/100};
}
