"use client";

import { useState } from "react";
import { matchesRegisterSearch } from "@/lib/commercial/worklist";

export type QuoteCustomerOption = {
  id: string;
  name?: string | null;
  company_name?: string | null;
  business_name?: string | null;
  contact_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
};

export type QuoteMachineOption = {
  id: string;
  customer_id?: string | null;
  make?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  registration?: string | null;
  registration_number?: string | null;
  serial_number?: string | null;
};

type QuoteCustomerProps = {
  customers: QuoteCustomerOption[];
  machines: QuoteMachineOption[];
  customerId: string;
  machineId: string;
  onCustomerChange: (value: string) => void;
  onMachineChange: (value: string) => void;
};

export default function QuoteCustomer({
  customers,
  machines,
  customerId,
  machineId,
  onCustomerChange,
  onMachineChange,
}: QuoteCustomerProps) {
  const [customerSearch,setCustomerSearch]=useState("");
  const [machineSearch,setMachineSearch]=useState("");
  const filteredCustomers=customers.filter(row=>row.id===customerId || matchesRegisterSearch(customerSearch,[getCustomerName(row)]));
  const filteredMachines=machines.filter(row=>row.id===machineId || matchesRegisterSearch(machineSearch,[getMachineName(row),row.serial_number]));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <label className="space-y-2">
        <span className="text-sm font-semibold text-slate-700">
          Customer
        </span>

        <input type="search" aria-label="Find customer" placeholder="Find customer" className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-sm" value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)}/>
        <select
          value={customerId}
          onChange={(event) => {
            setMachineSearch("");
            onCustomerChange(event.target.value);
          }}
          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-100"
        >
          <option value="">Select a customer</option>

          {filteredCustomers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {getCustomerName(customer)}
            </option>
          ))}
        </select>
      </label>

      <label className="space-y-2">
        <span className="text-sm font-semibold text-slate-700">
          Machine
        </span>

        <input type="search" aria-label="Find machine" placeholder="Find machine or serial number" disabled={!customerId} className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-raised)] px-3 py-2 text-sm disabled:opacity-50" value={machineSearch} onChange={e=>setMachineSearch(e.target.value)}/>
        <select
          value={machineId}
          onChange={(event) => {
            onMachineChange(event.target.value);
          }}
          disabled={!customerId}
          className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-green-700 focus:ring-2 focus:ring-green-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
        >
          <option value="">
            {!customerId
              ? "Select a customer first"
              : machines.length === 0
                ? "No machine selected"
                : "Select a machine"}
          </option>

          {filteredMachines.map((machine) => (
            <option key={machine.id} value={machine.id}>
              {getMachineName(machine)}
            </option>
          ))}
        </select>

        {customerId && machines.length === 0 ? (
          <p className="text-xs text-slate-500">
            This customer does not currently have any machines recorded.
          </p>
        ) : null}
      </label>
    </div>
  );
}

function getCustomerName(customer: QuoteCustomerOption) {
  const businessName =
    customer.business_name?.trim() ||
    customer.company_name?.trim() ||
    customer.name?.trim();

  const personalName = [
    customer.first_name?.trim(),
    customer.last_name?.trim(),
  ]
    .filter(Boolean)
    .join(" ");

  return (
    businessName ||
    customer.contact_name?.trim() ||
    personalName ||
    "Unnamed customer"
  );
}

function getMachineName(machine: QuoteMachineOption) {
  const manufacturer =
    machine.manufacturer?.trim() || machine.make?.trim() || "";

  const model = machine.model?.trim() || "";

  const primaryName = [manufacturer, model].filter(Boolean).join(" ");

  const registration =
    machine.registration_number?.trim() ||
    machine.registration?.trim() ||
    "";

  const serialNumber = machine.serial_number?.trim() || "";

  const identifier = registration || serialNumber;

  if (primaryName && identifier) {
    return `${primaryName} · ${identifier}`;
  }

  return primaryName || identifier || "Unnamed machine";
}