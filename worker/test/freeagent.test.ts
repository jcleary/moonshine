import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleCreateInvoice, handleListContacts, handleListInvoices } from "../src/freeagent.js";
import type { ComposioClient, ComposioResult } from "../src/composio.js";
import type { Env } from "../src/freeagent.js";

const testEnv = env as unknown as Env;

beforeAll(async () => {
  const config = {
    owner: { name: "Alex Example", timezone: "Europe/London" },
    accounts: [],
    freeagent: {
      subdomain: "example-ltd",
      composio: "conn-freeagent-1",
      clients: [],
      invoiceDefaults: { paymentTermsDays: 14, comments: "Services", itemDescription: "Week commencing {d}/{m}/{yyyy}" },
    },
  };
  await testEnv.DB.prepare("INSERT INTO docs (collection, id, data, updated_at, deleted, seq) VALUES ('settings', 'config', ?, 0, 0, 1)")
    .bind(JSON.stringify(config))
    .run();
});

function ok(data: unknown): ComposioResult {
  return { successful: true, data, error: null };
}

describe("handleListContacts", () => {
  it("lists FreeAgent clients", async () => {
    const execute: ComposioClient = vi.fn(async () => ok({ contacts: [{ url: "/contacts/1", organisation_name: "Client A" }] }));
    const res = await handleListContacts(new Request("http://worker/freeagent/contacts"), testEnv, execute);
    expect((await res.json()) as unknown).toEqual({ contacts: [{ url: "/contacts/1", organisation_name: "Client A" }] });
    expect(execute).toHaveBeenCalledWith("FREEAGENT_LIST_CONTACTS", "conn-freeagent-1", { view: "clients", per_page: 100 }, testEnv);
  });
});

describe("handleListInvoices", () => {
  it("requires a contact query param", async () => {
    const res = await handleListInvoices(new Request("http://worker/freeagent/invoices"), testEnv, vi.fn());
    expect(res.status).toBe(400);
  });

  it("filters out non-invoice rows", async () => {
    const execute: ComposioClient = vi.fn(async () => ok({ invoices: [{ url: "/invoices/1" }, { url: "/other/2" }] }));
    const res = await handleListInvoices(new Request("http://worker/freeagent/invoices?contact=/contacts/1"), testEnv, execute);
    const { invoices } = (await res.json()) as { invoices: { url: string }[] };
    expect(invoices).toEqual([{ url: "/invoices/1" }]);
  });
});

describe("handleCreateInvoice", () => {
  function req(body: unknown): Request {
    return new Request("http://worker/freeagent/invoices", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  }

  it("creates an invoice for the requested weeks and applies a discount in a follow-up update", async () => {
    const execute: ComposioClient = vi.fn(async (toolSlug: string) => {
      if (toolSlug === "FREEAGENT_LIST_INVOICES") return ok({ invoices: [] });
      if (toolSlug === "FREEAGENT_CREATE_INVOICE") return ok({ invoice: { url: "/invoices/42", reference: "INV-042", total_value: "120.00" } });
      if (toolSlug === "FREEAGENT_UPDATE_INVOICE") return ok({ invoice: { url: "/invoices/42", reference: "INV-042", total_value: "108.00" } });
      throw new Error(`unexpected tool ${toolSlug}`);
    });
    const res = await handleCreateInvoice(
      req({
        contactUrl: "/contacts/1",
        weeks: [{ week: "2026-01-05", label: "Week commencing 5/1/2026", minutes: 120 }],
        price: 60,
        discountPercent: 10,
        paymentTermsDays: 14,
        comments: "Services",
        reminders: false,
      }),
      testEnv,
      execute,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; reference: string; total: number; url: string };
    expect(body).toMatchObject({ id: "42", reference: "INV-042", total: 108, url: "https://example-ltd.freeagent.com/invoices/42" });
    expect(execute).toHaveBeenCalledWith("FREEAGENT_UPDATE_INVOICE", "conn-freeagent-1", { id: "42", invoice: { discount_percent: "10.0" } }, testEnv);
  });

  it("refuses to bill a week that's already on an invoice in FreeAgent", async () => {
    const execute: ComposioClient = vi.fn(async (toolSlug: string) => {
      if (toolSlug === "FREEAGENT_LIST_INVOICES") return ok({ invoices: [{ status: "sent", invoice_items: [{ description: "Week commencing 5/1/2026" }] }] });
      throw new Error(`unexpected tool ${toolSlug}`);
    });
    const res = await handleCreateInvoice(
      req({ contactUrl: "/contacts/1", weeks: [{ week: "2026-01-05", label: "Week commencing 5/1/2026", minutes: 120 }], price: 60, discountPercent: 0, paymentTermsDays: 14, comments: "", reminders: false }),
      testEnv,
      execute,
    );
    expect(res.status).toBe(409);
    expect(execute).toHaveBeenCalledTimes(1);
  });

  it("rejects a request with no weeks", async () => {
    const res = await handleCreateInvoice(req({ contactUrl: "/contacts/1", weeks: [] }), testEnv, vi.fn());
    expect(res.status).toBe(400);
  });
});
