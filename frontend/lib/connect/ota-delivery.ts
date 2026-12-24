import 'server-only';
import { authenticateDevice } from './device-auth';
import { parseManifest, matchesImage } from './ota-manifest';
import { PayloadError } from './ingestion';
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
export async function deliverOta(req:Request, requested?:string) {
 try {
  const {db,device}=await authenticateDevice(req);
  // Explicit single-device bench opt-in; no fleet-wide assignment.
  if(process.env.CONNECT_OTA_STAGE_ENABLED!=='true'||process.env.CONNECT_OTA_STAGE_DEVICE!==device.id) return new Response(null,{status:204,headers});
  const raw=Buffer.from(process.env.CONNECT_OTA_MANIFEST_BASE64??'','base64').toString('utf8');
  const manifest=parseManifest(raw);
  if(requested!==undefined&&requested!==String(manifest.release))return new Response(null,{status:404,headers});
  const bucket=db.storage.from('connect-firmware-private');
  const {data,error}=await bucket.download(`${manifest.release}/firmware.bin`);
  if(error||!data||data.size!==manifest.size)throw Error('Image unavailable');
  const bytes=new Uint8Array(await data.arrayBuffer());
  if(!matchesImage(bytes,manifest))throw Error('Image verification failed');
  const body=requested===undefined?Buffer.from(raw):bytes;
  return new Response(new Uint8Array(body),{headers:{...headers,'Content-Type':requested===undefined?'text/plain':'application/octet-stream','Content-Length':String(body.length)}});
 }catch(e){return new Response(null,{status:e instanceof PayloadError?e.status:503,headers});}
}
