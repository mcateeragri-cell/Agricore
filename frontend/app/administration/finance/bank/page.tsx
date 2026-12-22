import { canReadCompanyBank } from "@/lib/finance/bank-access";
import { redirect } from "next/navigation";
import BankReconciliationClient from "@/Components/finance/BankReconciliationClient";
import { getAuthenticatedUserContext } from "@/lib/auth/require-permission";
export const dynamic = "force-dynamic";
export default async function BankReconciliationPage(){const auth=await getAuthenticatedUserContext();if(!auth)redirect("/login?redirectTo=/administration/finance/bank");if(!canReadCompanyBank(auth))redirect("/unauthorised");return <BankReconciliationClient/>;}
