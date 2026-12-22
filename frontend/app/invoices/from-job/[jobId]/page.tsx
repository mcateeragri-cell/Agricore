"use client";
import { useParams } from "next/navigation";
import { useNavigationUser } from "@/Components/navigation/use-navigation-user";
import { workspaceKey } from "@/lib/customer-machine-workspace";
import JobInvoicePreparation from "@/Components/invoices/JobInvoicePreparation";

export default function Page(){
  const {jobId}=useParams<{jobId:string}>();
  const {userState,loading,switchingCompany,switchingBranch}=useNavigationUser();
  if(loading||switchingCompany||switchingBranch)return <p className="p-6">Loading invoice preparation…</p>;
  if(!userState.activeCompany)return <p className="p-6">Select a company first.</p>;
  const scope={companyId:userState.activeCompany.id,branchId:userState.activeBranchId,financeBranchId:userState.activeFinanceBranchId};
  return <JobInvoicePreparation key={workspaceKey(userState)+":"+jobId} jobId={jobId} scope={scope}/>;
}
