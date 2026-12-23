import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { mayUseConnect } from "@/lib/connect/private-access";
import ConnectFleet from "@/Components/connect/ConnectFleet";
export default async function Page(){
  if (!mayUseConnect(await getAuthenticatedUserContext())) notFound();
  return <main className="p-4 sm:p-8"><div className="mb-4 flex justify-end"><Link className="rounded-lg border px-4 py-2 font-semibold" href="/connect/devices">Device management</Link></div><ConnectFleet showMachineList /></main>}
