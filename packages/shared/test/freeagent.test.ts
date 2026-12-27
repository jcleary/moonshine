import { describe, expect, it } from "vitest";
import { clientTerms, invoicedWeeks, lineAmount, matchContact, mondayOf, wcLabel, weekRows } from "../src/freeagent.js";
import type { FaInvoice } from "../src/freeagent.js";

describe("mondayOf", () => {
  it("returns the same date for a Monday", () => {
    expect(mondayOf("2026-01-05")).toBe("2026-01-05");
  });
  it("returns the preceding Monday for a Sunday", () => {
    expect(mondayOf("2026-01-11")).toBe("2026-01-05");
  });
});

describe("wcLabel", () => {
  it("fills the template with no zero padding", () => {
    expect(wcLabel("2026-01-05", "Week commencing {d}/{m}/{yyyy}")).toBe("Week commencing 5/1/2026");
  });
});

describe("invoicedWeeks", () => {
  it("maps a week to its invoice reference", () => {
    const invoices: FaInvoice[] = [{ url: "/invoices/1", reference: "INV-001", status: "sent", invoice_items: [{ description: "Week commencing 5/1/2026", item_type: "Hours" }] }];
    expect(invoicedWeeks(invoices).get("2026-01-05")).toBe("INV-001");
  });

  it("tolerates a typo in 'commencing'", () => {
    const invoices: FaInvoice[] = [{ url: "/invoices/1", reference: "INV-002", invoice_items: [{ description: "Week commending 5/1/2026" }] }];
    expect(invoicedWeeks(invoices).has("2026-01-05")).toBe(true);
  });

  it("ignores cancelled invoices, so their weeks are free again", () => {
    const invoices: FaInvoice[] = [{ url: "/invoices/1", status: "Cancelled", invoice_items: [{ description: "Week commencing 5/1/2026" }] }];
    expect(invoicedWeeks(invoices).size).toBe(0);
  });
});

describe("matchContact", () => {
  const contacts = [{ url: "/contacts/1", organisation_name: "Acme Ltd" }];
  it("matches exactly, case-insensitively", () => {
    expect(matchContact(contacts, "acme ltd")?.url).toBe("/contacts/1");
  });
  it("matches when the contact name starts with the company name plus a space", () => {
    expect(matchContact([{ url: "/contacts/2", organisation_name: "Acme Ltd (UK)" }], "Acme Ltd")?.url).toBe("/contacts/2");
  });
  it("returns null with no match", () => {
    expect(matchContact(contacts, "Other Co")).toBeNull();
  });
});

describe("clientTerms", () => {
  it("falls back to the Work Log rate and config defaults with no prior invoice", () => {
    const t = clientTerms([], 50, { paymentTermsDays: 14, comments: "Fractional CTO Services" });
    expect(t).toEqual({ price: 50, discountPercent: 0, paymentTermsDays: 14, comments: "Fractional CTO Services", bankAccount: "", reference: "", reminders: false });
  });

  it("copies rate, discount, terms, bank account and comments from the most recent hours invoice", () => {
    const invoices: FaInvoice[] = [
      { reference: "INV-010", discount_percent: "5", payment_terms_in_days: 30, comments: "Retainer", bank_account: "GBP main", invoice_items: [{ item_type: "Hours", price: "60.00" }] },
    ];
    expect(clientTerms(invoices, 50, { paymentTermsDays: 14, comments: "x" })).toEqual({
      price: 60,
      discountPercent: 5,
      paymentTermsDays: 30,
      comments: "Retainer",
      bankAccount: "GBP main",
      reference: "INV-010",
      reminders: false,
    });
  });
});

describe("weekRows", () => {
  it("sums minutes per week, only for the given company and on or after the window start", () => {
    const entries = [
      { companyId: "a", date: "2026-01-05", hours: 2 },
      { companyId: "a", date: "2026-01-07", hours: 1.5 },
      { companyId: "b", date: "2026-01-05", hours: 10 },
      { companyId: "a", date: "2025-01-01", hours: 10 },
    ];
    expect(weekRows(entries, "a", "2026-01-01")).toEqual([{ week: "2026-01-05", minutes: 210 }]);
  });
});

describe("lineAmount", () => {
  it("computes the net amount after discount", () => {
    expect(lineAmount(600, { price: 50, discountPercent: 10 })).toBeCloseTo(450, 2);
  });
});
