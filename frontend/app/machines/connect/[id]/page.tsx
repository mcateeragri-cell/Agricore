import ConnectFleet from "@/Components/connect/ConnectFleet";
export default async function Page({params}:{params:Promise<{id:string}>}){const {id}=await params;return <main className="p-4 sm:p-8"><ConnectFleet machineId={id}/></main>}
