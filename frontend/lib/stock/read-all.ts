// Fetch bounded, consistently ordered pages. Stop only at an empty result,
// not an assumed default database row limit. Never return a partial inventory.
export async function readAllRows<T>(load:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>,limit=30000,pageSize=250){
 const rows:T[]=[];
 while(true){
  const result=await load(rows.length,rows.length+pageSize-1);
  if(result.error)throw new Error(result.error.message);
  if(!result.data?.length)return rows;
  rows.push(...result.data);
  if(rows.length>limit)throw new Error("Inventory exceeds the safe retrieval limit. Narrow the selected scope before reviewing stock.");
 }
}
