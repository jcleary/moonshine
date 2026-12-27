// FreeAgent invoicing rules (docs/INTEGRATIONS.md "Invoice rules"), ported
// from private/legacy/index.html's I object (lines ~1566-1732) so the
// Worker (re-checking before it creates an invoice) and the web app
// (showing which weeks are open) use exactly the same logic.

export interface FaInvoiceItem {
  description?: string;
  item_type?: string;
  price?: string | number;
}

export interface FaInvoice {
  url?: string;
  reference?: string;
  status?: string;
  dated_on?: string;
  total_value?: string | number;
  discount_percent?: string | number;
  payment_terms_in_days?: number;
  comments?: string;
  bank_account?: string;
  send_reminder_emails?: boolean;
  invoice_items?: FaInvoiceItem[];
}

export interface FaContact {
  url: string;
  organisation_name?: string;
  first_name?: string;
  last_name?: string;
}

export interface Terms {
  price: number;
  discountPercent: number;
  paymentTermsDays: number;
  comments: string;
  bankAccount: string;
  reference: string;
  reminders: boolean;
}

export interface WeekRow {
  week: string;
  minutes: number;
}

/** The Monday on or before this ISO date. */
export function mondayOf(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** The invoice line description for a week, from config.freeagent.invoiceDefaults.itemDescription (no zero padding). */
export function wcLabel(weekIso: string, template: string): string {
  const [y, m, d] = weekIso.split("-").map(Number) as [number, number, number];
  return template.replace("{d}", String(d)).replace("{m}", String(m)).replace("{yyyy}", String(y));
}

const WEEK_LINE = /week\s+comm\w*\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/i;

/** Every week (as its Monday, ISO) already on a non-cancelled invoice, mapped to that invoice's reference. */
export function invoicedWeeks(invoices: FaInvoice[]): Map<string, string> {
  const set = new Map<string, string>();
  for (const v of invoices) {
    if (/cancel/i.test(v.status ?? "")) continue;
    for (const it of v.invoice_items ?? []) {
      const m = WEEK_LINE.exec(it.description ?? "");
      if (m) set.set(mondayOf(`${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`), v.reference ?? v.url ?? "");
    }
  }
  return set;
}

/** A Work Log company name's FreeAgent contact, falling back to organisation-name matching (INTEGRATIONS.md "Client matching"). */
export function matchContact(contacts: FaContact[], companyName: string): FaContact | null {
  const n = companyName.toLowerCase().trim();
  return (
    contacts.find((c) => {
      const o = (c.organisation_name || `${c.first_name ?? ""} ${c.last_name ?? ""}`).toLowerCase().trim();
      return o && (o === n || o.startsWith(`${n} `) || n.startsWith(`${o} `));
    }) ?? null
  );
}

/** Rate, discount, terms, bank account and comments, copied from the client's most recent invoice with hours lines (INTEGRATIONS.md). */
export function clientTerms(invoices: FaInvoice[], fallbackRate: number | null, defaults: { paymentTermsDays: number; comments: string }): Terms {
  const last = invoices.find((v) => v.invoice_items?.some((it) => it.item_type === "Hours"));
  if (!last) return { price: fallbackRate ?? 0, discountPercent: 0, paymentTermsDays: defaults.paymentTermsDays, comments: defaults.comments, bankAccount: "", reference: "", reminders: false };
  const hoursItem = last.invoice_items!.find((it) => it.item_type === "Hours")!;
  return {
    price: Number(hoursItem.price ?? 0),
    discountPercent: Number(last.discount_percent ?? 0),
    paymentTermsDays: last.payment_terms_in_days ?? defaults.paymentTermsDays,
    comments: last.comments ?? defaults.comments,
    bankAccount: last.bank_account ?? "",
    reference: last.reference ?? "",
    reminders: !!last.send_reminder_emails,
  };
}

/** Minutes logged per Monday-to-Sunday week for a company, from Work Log entries dated on or after `sinceIso`. */
export function weekRows(entries: { companyId: string; date: string; hours: number }[], companyId: string, sinceIso: string): WeekRow[] {
  const by = new Map<string, number>();
  for (const e of entries) {
    if (e.companyId !== companyId) continue;
    const week = mondayOf(e.date);
    by.set(week, (by.get(week) ?? 0) + Math.round((Number(e.hours) || 0) * 60));
  }
  const since = mondayOf(sinceIso);
  return [...by.entries()]
    .filter(([week, minutes]) => minutes > 0 && week >= since)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([week, minutes]) => ({ week, minutes }));
}

/** An invoice line's net amount for a week, after the whole-invoice discount. */
export function lineAmount(minutes: number, terms: Pick<Terms, "price" | "discountPercent">): number {
  const gross = Math.round((minutes / 60) * terms.price * 100) / 100;
  return Math.round(gross * (1 - terms.discountPercent / 100) * 100) / 100;
}
