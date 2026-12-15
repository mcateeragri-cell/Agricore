const url=process.env.CONNECT_URL,token=process.env.CONNECT_TOKEN;
if(!url||!token)throw Error('Set CONNECT_URL and CONNECT_TOKEN for a dedicated test machine');
for(let i=0;i<36;i++){
 const rpm=i%12<3?0:i%12<6?850:1500+Math.round(350*Math.sin(i));
 const speed=rpm>1000?12:0;
 const r=await fetch(`${url.replace(/\/$/,'')}/api/connect/ingest`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({recorded_at:new Date().toISOString(),latitude:54.35+i*.0001,longitude:-6.3+i*.0001,rpm,engine_hours:1234+i/360,fuel_percent:75-i*.05,speed_kph:speed,coolant_c:75+i%15,fuel_lph:rpm/100,networks:[1,2,3,4].map(channel=>({channel,protocol:channel===4?'ISOBUS':'J1939',state:'simulated',bitrate:250000})),faults:i%12===10?[{channel:1,code:'SIM-001',description:'Simulated diagnostic event'}]:[]})});
 console.log(r.status,await r.text());if(!r.ok)break;await new Promise(r=>setTimeout(r,10000));
}
