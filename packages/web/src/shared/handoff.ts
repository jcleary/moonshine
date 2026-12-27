// Lets the People view open a note on the Notes view (legacy's
// `location.hash = 'notes'; route(); openNote(id)` sequence), without the
// two views importing each other's internals.
let pendingNoteId: string | null = null;
let pendingPersonId: string | null = null;

export function goToNote(id: string): void {
  pendingNoteId = id;
  location.hash = "#notes";
}

export function takePendingNoteId(): string | null {
  const id = pendingNoteId;
  pendingNoteId = null;
  return id;
}

export function goToPerson(id: string): void {
  pendingPersonId = id;
  location.hash = "#people";
}

export function takePendingPersonId(): string | null {
  const id = pendingPersonId;
  pendingPersonId = null;
  return id;
}
