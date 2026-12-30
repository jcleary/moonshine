import { describe, expect, it } from "vitest";
import { migrateLegacyTags } from "../src/features/todos/migrate.js";
import { db } from "../src/store/localdb.js";

describe("migrateLegacyTags", () => {
  it("turns the old settings/tags list into tags/{name} docs, linking any matching CRM company", async () => {
    await db.doc("settings/tags").set({ list: ["Ops", "Acme Co"] });
    await db.doc("crm/co-1").set({ type: "company", name: "Acme Co", createdAt: 1, updatedAt: 1 });

    await migrateLegacyTags();

    const ops = await db.doc("tags/Ops").get();
    expect(ops.exists).toBe(true);
    expect(ops.data().crmRef).toBeUndefined();

    const acme = await db.doc("tags/Acme Co").get();
    expect(acme.data().crmRef).toBe("co-1");

    const company = await db.doc("crm/co-1").get();
    expect(company.data().isTag).toBe(true);

    const legacy = await db.doc("settings/tags").get();
    expect(legacy.exists).toBe(false);
  });

  it("is a no-op once any tag already exists", async () => {
    await db.doc("settings/tags").set({ list: ["Should Not Appear"] });
    await db.doc("tags/Existing").set({ name: "Existing", order: 0, createdAt: 1 });

    await migrateLegacyTags();

    const snap = await db.doc("tags/Should Not Appear").get();
    expect(snap.exists).toBe(false);
  });
});
