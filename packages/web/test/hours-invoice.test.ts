import { describe, expect, it } from "vitest";
import { contactForCompany } from "../src/features/hours/invoice.js";
import type { FaContact } from "@moonshine/shared";

const contacts: FaContact[] = [
  { url: "/contacts/1", organisation_name: "Client A Ltd" },
  { url: "/contacts/2", organisation_name: "Client B Ltd" },
];

describe("contactForCompany", () => {
  it("uses an explicit contactUrl mapping first", () => {
    const clients = [{ workLogCompanyId: "co-1", contactUrl: "/contacts/2" }];
    expect(contactForCompany("Client A Ltd", "co-1", contacts, clients)?.url).toBe("/contacts/2");
  });

  it("uses an explicit contactName mapping when there's no url", () => {
    const clients = [{ workLogCompanyId: "co-1", contactName: "Client B Ltd" }];
    expect(contactForCompany("Client A Ltd", "co-1", contacts, clients)?.url).toBe("/contacts/2");
  });

  it("falls back to organisation-name matching with no mapping", () => {
    expect(contactForCompany("Client A Ltd", "co-9", contacts, [])?.url).toBe("/contacts/1");
  });

  it("returns null when nothing matches", () => {
    expect(contactForCompany("Nobody", "co-9", contacts, [])).toBeNull();
  });
});
