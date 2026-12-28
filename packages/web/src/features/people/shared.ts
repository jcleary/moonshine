// People/CRM data shape (DATA_MODEL.md crm/{id}, crmlinks/{id}) and pure
// helpers (private/legacy/index.html's C object, lines ~1975-2066). The
// custom combobox legacy built to replace <datalist> (because the Mac
// app's webview didn't show it reliably) isn't ported: that's a Tauri/
// phase 3 concern, and a plain browser renders <datalist> fine.
import { db } from "../../store/localdb.js";
import type { Note } from "../notes/shared.js";

export interface CrmNode {
  id: string;
  type: "person" | "company";
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedin?: string;
  website?: string;
  about?: string;
  hourlyRate?: number | null;
  onTimer?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CrmLink {
  id: string;
  a: string;
  b: string;
  label: string;
  note?: string;
  createdAt: number;
  updatedAt?: number;
}

export const initials = (s: string): string =>
  String(s || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

export const cNode = (nodes: CrmNode[], id: string): CrmNode | undefined => nodes.find((x) => x.id === id);
export const cName = (nodes: CrmNode[], id: string): string => cNode(nodes, id)?.name || "Unnamed";

export function personLine(x: CrmNode, nodes: CrmNode[], links: CrmLink[]): string {
  if (x.type === "company") {
    const n = links.filter((l) => (l.a === x.id || l.b === x.id) && cNode(nodes, l.a === x.id ? l.b : l.a)).length;
    return n ? `${n} connection${n > 1 ? "s" : ""}` : x.location || x.website || "Company";
  }
  const w = links.find((l) => l.a === x.id && cNode(nodes, l.b)?.type === "company");
  return [x.role, w ? `${w.label === "works for" ? "" : `${w.label} `}${cName(nodes, w.b)}` : ""].filter(Boolean).join(" · ") || x.email || "Person";
}

export function watchNodes(onNext: (nodes: CrmNode[]) => void): () => void {
  return db.collection("crm").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CrmNode, "id">) }))));
}

export function watchLinks(onNext: (links: CrmLink[]) => void): () => void {
  return db.collection("crmlinks").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CrmLink, "id">) }))));
}

export async function addNode(type: CrmNode["type"], name: string): Promise<CrmNode> {
  const now = Date.now();
  const data = { type, name, createdAt: now, updatedAt: now };
  const ref = db.collection("crm").doc();
  await ref.set(data);
  return { id: ref.id, ...data };
}

export async function updateNode(id: string, patch: Partial<CrmNode>): Promise<void> {
  await db.doc(`crm/${id}`).update({ ...patch, updatedAt: Date.now() });
}

export async function deleteNode(id: string, links: CrmLink[], notes: Note[]): Promise<void> {
  await Promise.all(links.filter((l) => l.a === id || l.b === id).map((l) => db.doc(`crmlinks/${l.id}`).delete()));
  await Promise.all(
    notes
      .filter((n) => (n.people || []).includes(id))
      .map(async (n) => {
        // notes is a caller-held snapshot, possibly stale: re-check the note still
        // exists so this doesn't resurrect one just deleted elsewhere as a stub
        // holding only `people` (update() on a missing doc creates it).
        const ref = db.doc(`notes/${n.id}`);
        const snap = await ref.get();
        if (snap.exists) await ref.update({ people: n.people.filter((p) => p !== id) });
      }),
  );
  await db.doc(`crm/${id}`).delete();
}

export async function addLink(a: string, b: string, label: string, note: string): Promise<void> {
  const ref = db.collection("crmlinks").doc();
  await ref.set({ a, b, label: label || "works for", note, createdAt: Date.now() });
}

export async function updateLink(id: string, patch: Partial<Pick<CrmLink, "label" | "note">>): Promise<void> {
  await db.doc(`crmlinks/${id}`).update({ ...patch, updatedAt: Date.now() });
}

export async function deleteLink(id: string): Promise<void> {
  await db.doc(`crmlinks/${id}`).delete();
}

/** "Susan works for Microsoft": the person is the subject when a person meets a company. */
export function linkOrder(x: CrmNode, o: CrmNode): [string, string] {
  return x.type === "company" && o.type === "person" ? [o.id, x.id] : [x.id, o.id];
}
