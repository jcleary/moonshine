// FreeAgent invoicing (INTEGRATIONS.md "Invoice", "Invoice rules"). Business
// logic (which weeks are invoiced, client terms) lives in
// @moonshine/shared/freeagent so the web app and this re-check use the
// exact same rules.
import { invoicedWeeks, type FaInvoice } from "@moonshine/shared";
import { type ComposioClient, type Env as ComposioEnv } from "./composio.js";
import { loadConfig, type Env as ConfigEnv } from "./config.js";

export interface Env extends ComposioEnv, ConfigEnv {}

async function fa<T>(toolSlug: string, args: Record<string, unknown>, connectedAccountId: string, env: Env, execute: ComposioClient): Promise<T> {
  const result = await execute(toolSlug, connectedAccountId, args, env);
  if (!result.successful) throw new Error(result.error ?? "FreeAgent didn't answer.");
  return result.data as T;
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** `GET /freeagent/contacts` */
export async function handleListContacts(_request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const config = await loadConfig(env);
  if (!config?.freeagent) return Response.json({ error: "FreeAgent isn't configured" }, { status: 400 });
  try {
    const data = await fa<{ contacts?: unknown[] }>("FREEAGENT_LIST_CONTACTS", { view: "clients", per_page: 100 }, config.freeagent.composio, env, execute);
    return Response.json({ contacts: data.contacts ?? [] });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "couldn't list contacts" }, { status: 502 });
  }
}

/** `GET /freeagent/invoices?contact=<url>` */
export async function handleListInvoices(request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const config = await loadConfig(env);
  if (!config?.freeagent) return Response.json({ error: "FreeAgent isn't configured" }, { status: 400 });
  const contact = new URL(request.url).searchParams.get("contact");
  if (!contact) return Response.json({ error: "contact required" }, { status: 400 });
  try {
    const data = await fa<{ invoices?: FaInvoice[] }>(
      "FREEAGENT_LIST_INVOICES",
      { contact, view: "last_12_months", per_page: 100, sort: "-created_at", nested_invoice_items: true },
      config.freeagent.composio,
      env,
      execute,
    );
    const invoices = (data.invoices ?? []).filter((v) => /\/invoices\//.test(v.url ?? ""));
    return Response.json({ invoices });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "couldn't list invoices" }, { status: 502 });
  }
}

interface CreateInvoiceRequest {
  contactUrl: string;
  weeks: { week: string; label: string; minutes: number }[];
  price: number;
  discountPercent: number;
  paymentTermsDays: number;
  comments: string;
  bankAccount?: string;
  reminders: boolean;
}

/** `POST /freeagent/invoices`: re-checks FreeAgent first, so a week invoiced elsewhere (or from another device) isn't billed twice. Drafts only, emails off. */
export async function handleCreateInvoice(request: Request, env: Env, execute: ComposioClient): Promise<Response> {
  const config = await loadConfig(env);
  if (!config?.freeagent) return Response.json({ error: "FreeAgent isn't configured" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as CreateInvoiceRequest | null;
  if (!body?.contactUrl || !body.weeks?.length) return Response.json({ error: "contactUrl and weeks required" }, { status: 400 });

  try {
    const data = await fa<{ invoices?: FaInvoice[] }>(
      "FREEAGENT_LIST_INVOICES",
      { contact: body.contactUrl, view: "last_12_months", per_page: 100, nested_invoice_items: true },
      config.freeagent.composio,
      env,
      execute,
    );
    const done = invoicedWeeks(data.invoices ?? []);
    const weeks = body.weeks.filter((w) => !done.has(w.week));
    if (!weeks.length) return Response.json({ error: "Those weeks are already on an invoice in FreeAgent." }, { status: 409 });

    const dated = new Date();
    const due = new Date(dated);
    due.setDate(due.getDate() + body.paymentTermsDays);

    const created = await fa<{ invoice?: Record<string, unknown> }>(
      "FREEAGENT_CREATE_INVOICE",
      {
        contact: body.contactUrl,
        dated_on: isoOf(dated),
        due_on: isoOf(due),
        payment_terms_in_days: body.paymentTermsDays,
        currency: "GBP",
        comments: body.comments,
        send_new_invoice_emails: false,
        send_thank_you_emails: false,
        send_reminder_emails: body.reminders,
        invoice_items: weeks.map((w) => ({ description: w.label, item_type: "Hours", quantity: Number((w.minutes / 60).toFixed(8)), price: body.price.toFixed(2) })),
      },
      config.freeagent.composio,
      env,
      execute,
    );
    let invoice = created.invoice ?? created;
    const url = (invoice as { url?: string }).url ?? "";
    const id = /\/invoices\/(\d+)/.exec(url)?.[1];
    if (!id) return Response.json({ error: "FreeAgent didn't return the new invoice. Check FreeAgent before trying again." }, { status: 502 });

    // Create doesn't accept discount or bank account, so they're set in a follow-up update.
    let note: string | undefined;
    const update: Record<string, unknown> = {};
    if (body.discountPercent) update.discount_percent = body.discountPercent.toFixed(1);
    if (body.bankAccount && (invoice as { bank_account?: string }).bank_account !== body.bankAccount) update.bank_account = body.bankAccount;
    if (Object.keys(update).length) {
      try {
        const updated = await fa<{ invoice?: Record<string, unknown> }>("FREEAGENT_UPDATE_INVOICE", { id, invoice: update }, config.freeagent.composio, env, execute);
        if (updated.invoice) invoice = updated.invoice;
      } catch {
        note = ` The ${update.discount_percent ? `${String(update.discount_percent).replace(/\.0$/, "")}% discount` : "bank account"} couldn't be set, so add it in FreeAgent.`;
      }
    }

    return Response.json({
      id,
      reference: (invoice as { reference?: string }).reference ?? "",
      total: Number((invoice as { total_value?: string | number }).total_value ?? 0),
      url: `https://${config.freeagent.subdomain}.freeagent.com/invoices/${id}`,
      weeks: weeks.map((w) => w.week),
      note,
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "couldn't create the invoice" }, { status: 502 });
  }
}
