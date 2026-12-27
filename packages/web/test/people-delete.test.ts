import { describe, expect, it } from "vitest";
import { deleteNode } from "../src/features/people/shared.js";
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
    await deleteNode(personId, [], staleNotes);

    const snap = await db.doc(`notes/${noteId}`).get();
    expect(snap.exists).toBe(false);
  });
});
