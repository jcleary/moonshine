import { describe, expect, it } from "vitest";
import { initials, linkOrder, personLine } from "../src/features/people/shared.js";
import type { CrmLink, CrmNode } from "../src/features/people/shared.js";

const person = (id: string, name: string, role?: string): CrmNode => ({ id, type: "person", name, role, createdAt: 0, updatedAt: 0 });
const company = (id: string, name: string): CrmNode => ({ id, type: "company", name, createdAt: 0, updatedAt: 0 });

describe("people helpers", () => {
  it("initials takes the first letter of up to two words", () => {
    expect(initials("Jane Doe")).toBe("JD");
    expect(initials("Cher")).toBe("C");
    expect(initials("")).toBe("?");
  });

  it("linkOrder puts the person first when a person meets a company", () => {
    const co = company("co", "Example Ltd");
    const p = person("p", "Jane");
    expect(linkOrder(co, p)).toEqual(["p", "co"]);
    expect(linkOrder(p, co)).toEqual(["p", "co"]);
  });

  it("personLine shows role and employer for a person, connection count for a company", () => {
    const co = company("co", "Example Ltd");
    const p = person("p", "Jane", "CTO");
    const nodes = [co, p];
    const links: CrmLink[] = [{ id: "l1", a: "p", b: "co", label: "works for", createdAt: 0 }];
    expect(personLine(p, nodes, links)).toBe("CTO · Example Ltd");
    expect(personLine(co, nodes, links)).toBe("1 connection");
  });
});
