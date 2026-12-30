import { describe, expect, it } from "vitest";
import { deleteNode, type CrmNode } from "../src/features/people/shared.js";
import type { Note } from "../src/features/notes/shared.js";
import { db } from "../src/store/localdb.js";

describe("deleteNode", () => {
  it("does not resurrect a note that was deleted elsewhere before the unlink runs", async () => {
    const personId = "person-del-test";
    const noteId = "note-del-test";
    await db.doc(`crm/${personId}`).set({ type: "person", name: "Jane", createdAt: 0, updatedAt: 0 });
    await db.doc(`notes/${noteId}`).set({ title: "t", body: "b", createdAt: 0, updatedAt: 0, meeting: null, people: [personId] });
    // Simulate another view deleting the note after this caller read its stale snapshot.
    await db.doc(`notes/${noteId}`).delete();

    const staleNotes: Note[] = [{ id: noteId, title: "t", body: "b", createdAt: 0, updatedAt: 0, meeting: null, people: [personId] }];
    const nodes: CrmNode[] = [{ id: personId, type: "person", name: "Jane", createdAt: 0, updatedAt: 0 }];
    await deleteNode(personId, [], staleNotes, nodes);

    const snap = await db.doc(`notes/${noteId}`).get();
    expect(snap.exists).toBe(false);
  });

  it("refuses to delete a company that still has logged hours", async () => {
    const companyId = "company-del-test";
    await db.doc(`crm/${companyId}`).set({ type: "company", name: "Acme", createdAt: 0, updatedAt: 0 });
    await db.doc("worklog/wl-1").set({ companyId, company: "Acme", date: "2026-01-01", start: 0, end: 0, hours: 1, notes: "", hourlyRate: null });

    const nodes: CrmNode[] = [{ id: companyId, type: "company", name: "Acme", createdAt: 0, updatedAt: 0 }];
    await expect(deleteNode(companyId, [], [], nodes)).rejects.toThrow(/logged hour/);

    const snap = await db.doc(`crm/${companyId}`).get();
    expect(snap.exists).toBe(true);
  });
});
