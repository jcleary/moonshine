// One-time upgrade from `settings/tags` (the old flat `{list: [names]}`
// Board tag list, DATA_MODEL.md) to the `tags/{name}` collection (todos/
// shared.ts's Tag, CRM-linked tags). Safe to call on every launch, on every
// device: it's a no-op once any `tags/{id}` doc exists, and a tag's id is
// deterministic (its name), so two devices racing this converge anyway.
import { db } from "../../store/localdb.js";
import type { CrmNode } from "../people/shared.js";

export async function migrateLegacyTags(): Promise<void> {
  const already = await db.collection("tags").get();
  if (already.docs.length) return;
  const legacy = await db.doc("settings/tags").get();
  const list = (legacy.exists ? (legacy.data().list as string[] | undefined) : undefined) || [];
  if (!list.length) return;
  const nodes = (await db.collection("crm").get()).docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CrmNode, "id">) }));
  for (let i = 0; i < list.length; i++) {
    const name = list[i]!;
    const match = nodes.find((n) => (n.name || "").toLowerCase() === name.toLowerCase());
    await db
      .collection("tags")
      .doc(name)
      .set({ name, order: i, createdAt: Date.now(), ...(match ? { crmRef: match.id } : {}) });
    if (match && !match.isTag) await db.doc(`crm/${match.id}`).update({ isTag: true, updatedAt: Date.now() });
  }
  await db.doc("settings/tags").delete();
}
