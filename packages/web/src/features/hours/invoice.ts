// FreeAgent invoicing: the Worker calls (INTEGRATIONS.md), on top of the
// shared business logic in @moonshine/shared/freeagent.
import { matchContact, parseConfig, type FaContact, type FaInvoice } from "@moonshine/shared";
import { api } from "../../store/sync.js";
import { db } from "../../store/localdb.js";

export interface FreeAgentSettings {
  subdomain: string;
  clients: { workLogCompanyId: string | number; contactName?: string; contactUrl?: string }[];
  invoiceDefaults: { paymentTermsDays: number; comments: string; itemDescription: string };
}

export async function loadFreeAgentSettings(): Promise<FreeAgentSettings | null> {
  const snap = await db.doc("settings/config").get();
  if (!snap.exists) return null;
  try {
    return parseConfig(snap.data()).freeagent ?? null;
  } catch {
    return null;
  }
}

/** Work Log company → FreeAgent contact (INTEGRATIONS.md "Client matching"): explicit config mapping first, else organisation-name matching. */
export function contactForCompany(companyName: string, companyId: string, contacts: FaContact[], clients: FreeAgentSettings["clients"]): FaContact | null {
  const mapping = clients.find((c) => String(c.workLogCompanyId) === companyId);
  if (mapping?.contactUrl) return contacts.find((c) => c.url === mapping.contactUrl) ?? null;
  if (mapping?.contactName) {
    const n = mapping.contactName.toLowerCase().trim();
    return contacts.find((c) => (c.organisation_name ?? "").toLowerCase().trim() === n) ?? null;
  }
  return matchContact(contacts, companyName);
}

export async function fetchContacts(): Promise<FaContact[]> {
  const res = await api("/freeagent/contacts");
  const data = (await res.json()) as { contacts?: FaContact[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't load FreeAgent contacts.");
  return data.contacts ?? [];
}

export async function fetchInvoices(contactUrl: string): Promise<FaInvoice[]> {
  const res = await api(`/freeagent/invoices?contact=${encodeURIComponent(contactUrl)}`);
  const data = (await res.json()) as { invoices?: FaInvoice[]; error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't load FreeAgent invoices.");
  return data.invoices ?? [];
}

export interface CreateInvoiceResult {
  id: string;
  reference: string;
  total: number;
  url: string;
  weeks: string[];
  note?: string;
}

export async function createInvoice(params: {
  contactUrl: string;
  weeks: { week: string; label: string; minutes: number }[];
  price: number;
  discountPercent: number;
  paymentTermsDays: number;
  comments: string;
  bankAccount?: string;
  reminders: boolean;
}): Promise<CreateInvoiceResult> {
  const res = await api("/freeagent/invoices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
  const data = (await res.json()) as CreateInvoiceResult & { error?: string };
  if (!res.ok) throw new Error(data.error ?? "Couldn't create the invoice.");
  return data;
}
