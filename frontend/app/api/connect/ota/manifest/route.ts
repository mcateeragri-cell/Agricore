import {deliverOta} from '@/lib/connect/ota-delivery';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){return deliverOta(request);}
