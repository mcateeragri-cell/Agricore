import { NextResponse } from "next/server";
import { connectAccess } from "@/lib/connect/access";
import { randomBytes, createHash } from "node:crypto";
export const dynamic="force-dynamic";
export async function GET(req:Request){
 try {const ctx=await connectAccess(); if(!ctx)return NextResponse.json({error:"Access denied"},{status:403});
 const {db,auth,machines}=ctx; const id=new URL(req.url).searchParams.get("machine");
 const selected=id?machines.filter(m=>m.id===id):machines;
 if(id&&!selected.length)return NextResponse.json({error:"Machine not found"},{status:404});
 if(!selected.length)return NextResponse.json({machines:[]});
 const {data:devices,error}=await db.from("connect_devices").select("id,machine_id,enabled").eq("company_id",auth.companyId).in("machine_id",selected.map(m=>m.id)); if(error)throw error;
 const ids=(devices??[]).map(d=>d.id); const latest=ids.length?await db.from("connect_latest").select("*").in("device_id",ids):{data:[],error:null}; if(latest.error)throw latest.error;
 const rows=selected.map(m=>{const device=devices?.find(d=>d.machine_id===m.id);return {...m,device:device??null,latest:latest.data?.find(s=>s.device_id===device?.id)??null}});

let history: unknown[] = [];
let telemetryHistory: unknown[] = [];
let resolution = 0;
let performance: unknown = null;

if (id && rows[0]?.device) {
  const minutes = Number(
    new URL(req.url).searchParams.get("minutes") ?? 60
  );

  if (![15, 60, 1440, 10080, 43200, 129600, 525600].includes(minutes)) {
    return NextResponse.json(
      { error: "Invalid history window" },
      { status: 400 }
    );
  }

  const deviceId = rows[0].device.id;
  const now = Date.now();
  const from = new Date(now - minutes * 60000).toISOString();

  const raw = await db
    .from("connect_samples")
    .select("*")
    .eq("device_id", deviceId)
    .gte("recorded_at", from)
    .lte("recorded_at", new Date(now).toISOString())
    .order("recorded_at", { ascending: false })
    .limit(500);

  if (raw.error) throw raw.error;
  history = raw.data ?? [];

  resolution =
    minutes <= 60 ? 0 :
    minutes <= 1440 ? 1 :
    minutes <= 10080 ? 15 :
    minutes <= 129600 ? 60 : 1440;

  if (resolution === 0) {
    telemetryHistory = history;
  } else {
    const table = resolution === 1
      ? "connect_telemetry_1m"
      : "connect_telemetry_rollup";

    const bucketMs = resolution * 60000;
    const bucketFrom = new Date(
      Math.ceil(Date.parse(from) / bucketMs) * bucketMs
    ).toISOString();

    let query = db
      .from(table)
      .select("*")
      .eq("device_id", deviceId)
      .gte("bucket_start", bucketFrom)
      .lt("bucket_start", new Date(Math.floor(now / bucketMs) * bucketMs).toISOString());

    if (resolution !== 1) {
      query = query.eq("resolution_minutes", resolution);
    }

    const collected = [];
    for (let offset = 0; offset < 3000; offset += 500) {
      const result = await query
        .order("bucket_start", { ascending: false })
        .range(offset, offset + 499);

      if (result.error) throw result.error;
      collected.push(...(result.data ?? []));
      if ((result.data ?? []).length < 500) break;
    }

    telemetryHistory = collected.map(s => ({
      ...s,
      recorded_at: s.bucket_start,
      rpm: s.rpm_avg,
      fuel_percent: s.fuel_percent_avg,
      coolant_c: s.coolant_avg,
      speed_kph: s.speed_avg,
      fuel_lph: s.fuel_lph_avg,
      engine_hours: s.engine_hours_max,
      adblue_percent: s.adblue_percent_avg
    }));
  }
  // Use disjoint completed buckets only; never mix raw and summary totals.
  const step = resolution || 1;
  const ms = step * 60000;
  const start = Math.ceil(Date.parse(from) / ms) * ms;
  const end = Math.floor(now / ms) * ms;
  const columns = "bucket_start,moving_seconds,stationary_seconds,stopped_seconds,observed_seconds,engine_running_seconds,fuel_used_litres,fuel_valid_seconds";
  const sums = {moving:0,idle:0,stopped:0,observed:0,running:0,fuel:0,fuelSeconds:0};
  const daily = new Map<string,{day:string;moving:number;stationary:number;fuel:number|null;observed:number}>();
  let validBuckets = 0;
  for (let offset=0; offset<3000 && start<end; offset+=500) {
    let q = db.from(step===1?"connect_telemetry_1m":"connect_telemetry_rollup")
      .select(columns).eq("device_id",deviceId)
      .gte("bucket_start",new Date(start).toISOString())
      .lt("bucket_start",new Date(end).toISOString());
    if(step!==1) q=q.eq("resolution_minutes",step);
    const result=await q.order("bucket_start",{ascending:true}).range(offset,offset+499);
    if(result.error) throw result.error;
    for(const b of result.data??[]) {
      const vals=[b.moving_seconds,b.stationary_seconds,b.stopped_seconds,b.observed_seconds,b.engine_running_seconds,b.fuel_used_litres,b.fuel_valid_seconds];
      if(vals.some(v=>v==null||!Number.isFinite(Number(v))||Number(v)<0)) continue;
      const [moving,idle,stopped,observed,running,fuel,fuelSeconds]=vals.map(Number);
      validBuckets++;
      sums.moving+=moving;sums.idle+=idle;sums.stopped+=stopped;sums.observed+=observed;sums.running+=running;sums.fuel+=fuel;sums.fuelSeconds+=fuelSeconds;
      const day=String(b.bucket_start).slice(0,10);
      const d=daily.get(day)??{day,moving:0,stationary:0,fuel:null,observed:0};
      d.moving+=moving/3600;d.stationary+=idle/3600;d.observed+=observed;
      if(fuelSeconds>0)d.fuel=(d.fuel??0)+fuel;
      daily.set(day,d);
    }
    if((result.data??[]).length<500)break;
  }
  performance={...sums,validBuckets,windowSeconds:minutes*60,unknown:Math.max(0,minutes*60-sums.moving-sums.idle-sums.stopped),resolution:step,from:new Date(start).toISOString(),to:new Date(end).toISOString(),daily:[...daily.values()]};
}

return NextResponse.json(
  {
    machines: rows,
    history,
    telemetryHistory,
    resolution,
    performance
  },
  {
    headers: {
      "Cache-Control": "no-store"
    }
  }
);
 }catch{return NextResponse.json({error:"Connect unavailable. Check database migration and configuration."},{status:500});}
}
export async function POST(req:Request){
 try{const ctx=await connectAccess();if(!ctx||!["company_admin","administrator"].includes(ctx.auth.role))return NextResponse.json({error:"Access denied"},{status:403});
 if(req.headers.get("origin")!==new URL(req.url).origin)return NextResponse.json({error:"Invalid origin"},{status:403});
 const {machine_id,action}=await req.json();if(!ctx.machines.some(m=>m.id===machine_id))return NextResponse.json({error:"Machine not found"},{status:404});
 if(action==="disable"){const {error}=await ctx.db.from("connect_devices").update({enabled:false}).eq("company_id",ctx.auth.companyId).eq("machine_id",machine_id);if(error)throw error;return NextResponse.json({ok:true});}
 if(action!=="register")return NextResponse.json({error:"Invalid action"},{status:400});
 const token=randomBytes(32).toString("hex");const token_hash=createHash("sha256").update(token).digest("hex");
 const {data,error}=await ctx.db.from("connect_devices").upsert({company_id:ctx.auth.companyId,machine_id,token_hash,enabled:true},{onConflict:"machine_id"}).select("id").single();if(error)throw error;
 return NextResponse.json({device_id:data.id,token},{headers:{"Cache-Control":"no-store"}});
 }catch{return NextResponse.json({error:"Unable to configure device"},{status:500});}
}
