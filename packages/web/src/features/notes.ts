// Meeting notes (private/legacy/index.html renderNotes and friends, lines
// ~1821-1939). Meeting auto-naming (todaysMeetings, via Composio calendar)
// and linking a note to a person or company aren't ported yet: calendar
// comes with the phase 4/5 Composio integration, and people-linking needs
// the People/CRM feature, built after this one.
import { esc } from "../shared/esc.js";
import { deleteNote, groupLabel, newNote, type Note, noteWhen, saveNote, watchNotes } from "./notes/shared.js";

export function renderNotes(root: HTMLElement): () => void {
  let notes: Note[] = [];
  let open: string | null = null;
  let query = "";
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let delArmed = false;

  root.innerHTML = `
    <main class="wrap wide" id="notesView">
      <div class="notes" id="notes">
        <aside class="npane" aria-label="All notes">
          <div class="nhead"><h1>Notes</h1><button class="pill dark sm" id="nNew">+ New note</button></div>
          <input type="search" class="f" id="nSearch" placeholder="Search notes" autocomplete="off">
          <div class="nlist" id="nList" role="list"></div>
        </aside>
        <section class="neditor" aria-label="Note">
          <div class="nempty" id="nEmpty"><p>Select a note, or start a new one.</p></div>
          <div class="nform" id="nForm" hidden>
            <div class="nbar">
              <button class="link nback" data-act="nback">← Notes</button>
              <span class="nmeta" id="nMeta"></span>
              <span class="nsaved" id="nSaved" role="status"></span>
              <button class="pill sm" data-act="ndel" id="nDel">Delete</button>
            </div>
            <input id="nTitle" class="ntitle" placeholder="Title" maxlength="200" aria-label="Title" autocomplete="off">
            <textarea id="nBody" class="nbody" placeholder="Start typing…" aria-label="Note text"></textarea>
          </div>
        </section>
      </div>
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function growBody(): void {
    const b = $<HTMLTextAreaElement>("#nBody");
    b.style.height = "auto";
    b.style.height = `${Math.max(b.scrollHeight, window.innerHeight * 0.6)}px`;
  }
  function setSaved(text: string, warn = false): void {
    $("#nSaved").textContent = text;
    $("#nSaved").classList.toggle("warn", warn);
  }

  function render(): void {
    const q = query.toLowerCase().trim();
    const list = notes.filter((x) => !q || `${x.title} ${x.body}`.toLowerCase().includes(q)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    let html = "";
    let grp = "";
    for (const x of list) {
      const g = groupLabel(x.updatedAt || 0);
      if (g !== grp) {
        html += `<div class="ngroup">${g}</div>`;
        grp = g;
      }
      const snip = String(x.body || "").replace(/\s+/g, " ").trim().slice(0, 90);
      html += `<button class="nitem" role="listitem" data-act="nopen" data-id="${esc(x.id)}" aria-current="${x.id === open}"><div class="t${x.title ? "" : " untitled"}">${esc(x.title || "Untitled note")}</div><div class="m"><b>${esc(noteWhen(x.updatedAt || x.createdAt))}</b><span>${esc(snip || "No text")}</span></div></button>`;
    }
    $("#nList").innerHTML = html || `<p class="empty">${q ? `No notes match "${esc(query)}".` : "No notes yet."}</p>`;
    $("#notes").classList.toggle("open", !!open);

    const n = open && notes.find((x) => x.id === open);
    $("#nEmpty").hidden = !!n;
    $("#nForm").hidden = !n;
    if (!n) return;
    if (document.activeElement !== $("#nTitle") && $<HTMLInputElement>("#nTitle").value !== (n.title || "")) $<HTMLInputElement>("#nTitle").value = n.title || "";
    if (document.activeElement !== $("#nBody") && $<HTMLTextAreaElement>("#nBody").value !== (n.body || "")) {
      $<HTMLTextAreaElement>("#nBody").value = n.body || "";
      growBody();
    }
    const created = noteWhen(n.createdAt);
    $("#nMeta").textContent = `Created ${created}${new Date(n.createdAt).toDateString() !== new Date().toDateString() ? `, ${created}` : ""}`;
  }

  function openNote(id: string | null): void {
    open = id;
    delArmed = false;
    $("#nDel").textContent = "Delete";
    $("#nDel").classList.remove("danger");
    setSaved("");
    render();
    growBody();
  }

  function queueSave(id: string, patch: { title?: string; body?: string }): void {
    setSaved("Editing…");
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveNote(id, patch).then(() => setSaved("Saved"));
    }, 700);
  }

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "nopen") openNote(b.dataset.id!);
    else if (a === "nback") openNote(null);
    else if (a === "ndel") {
      if (!delArmed) {
        delArmed = true;
        b.textContent = "Confirm delete?";
        b.classList.add("danger");
        return;
      }
      const id = open!;
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      openNote(null);
      await deleteNote(id);
    }
  };

  $("#nNew").addEventListener("click", () => void newNote().then((id) => openNote(id)));
  $("#nSearch").addEventListener("input", () => {
    query = $<HTMLInputElement>("#nSearch").value;
    render();
  });
  $("#nTitle").addEventListener("input", () => {
    if (!open) return;
    queueSave(open, { title: $<HTMLInputElement>("#nTitle").value });
  });
  $("#nTitle").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#nBody").focus();
    }
  });
  $("#nBody").addEventListener("input", () => {
    if (!open) return;
    growBody();
    queueSave(open, { body: $<HTMLTextAreaElement>("#nBody").value });
  });
  root.addEventListener("click", (e) => void onClick(e));

  const onResize = () => {
    if (open) growBody();
  };
  window.addEventListener("resize", onResize);

  const stopNotes = watchNotes((n) => {
    notes = n;
    render();
  });

  return () => {
    if (saveTimer) clearTimeout(saveTimer);
    stopNotes();
    window.removeEventListener("resize", onResize);
  };
}
