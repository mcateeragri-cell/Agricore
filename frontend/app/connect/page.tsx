import { notFound } from "next/navigation";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
import { mayUseConnect } from "@/lib/connect/private-access";
import ConnectFleet from "@/Components/connect/ConnectFleet";
export default async function Page(){
  if (!mayUseConnect(await getAuthenticatedUserContext())) notFound();
  return <main className="p-4 sm:p-8"><ConnectFleet showMachineList /></main>}
