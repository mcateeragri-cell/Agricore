import {deliverOta} from '@/lib/connect/ota-delivery';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,{params}:{params:Promise<{release:string}>}){return deliverOta(request,(await params).release);}
