// Meeting notes (private/legacy/index.html renderNotes and friends, lines
// ~1821-1939). "+ New note" takes the name of the meeting going on now
// (phase 4's /calendar/today), unless a title's been typed meanwhile; the
// Meeting picker lets the owner pick a different one.
import { currentMeeting, todaysMeetings } from "./notes/meetings.js";
import { addNode, type CrmNode, watchNodes } from "./people/shared.js";
import { esc } from "../shared/esc.js";
import { goToPerson, takePendingNoteId } from "../shared/handoff.js";
import { deleteNote, getNote, groupLabel, type Meeting, newNote, type Note, noteWhen, saveNote, setNoteMeeting, setNotePeople, watchNotes } from "./notes/shared.js";
import { db } from "../store/localdb.js";

const clock = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
const meetLabel = (m: Meeting): string => `${clock(m.start)}–${clock(m.end)} · ${m.title} (${m.cal})`;
const sameMeeting = (a: Meeting | null, b: Meeting | null): boolean => !!a && !!b && a.title === b.title && a.start === b.start;

export function renderNotes(root: HTMLElement): () => void {
  let notes: Note[] = [];
  let nodes: CrmNode[] = [];
  let open: string | null = null;
  let query = "";
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let delArmed = false;
  let meetings: Meeting[] | null = null;
  let meetingsBusy = false;
  let meetOpts: Meeting[] = [];
  let lookaheadMinutes = 10;

  void db
    .doc("settings/config")
    .get()
    .then((snap) => {
      const minutes = (snap.data() as { notes?: { meetingLookaheadMinutes?: number } }).notes?.meetingLookaheadMinutes;
      if (typeof minutes === "number") lookaheadMinutes = minutes;
    });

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
            <div class="nmeet" id="nMeet"></div>
            <div class="npeople" id="nPeople"></div>
            <input id="nTitle" class="ntitle" placeholder="Title" maxlength="200" aria-label="Title" autocomplete="off">
            <textarea id="nBody" class="nbody" placeholder="Start typing…" aria-label="Note text"></textarea>
          </div>
        </section>
      </div>
      <datalist id="nNodeList"></datalist>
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
    renderMeeting(n);
    renderPeople(n);
  }

  function renderMeeting(n: Note): void {
    const opts = meetings ? meetings.slice() : [];
    if (n.meeting && !opts.some((m) => sameMeeting(m, n.meeting))) opts.unshift(n.meeting);
    meetOpts = opts;
    const cur = n.meeting ? opts.findIndex((m) => sameMeeting(m, n.meeting)) : -1;
    $("#nMeet").innerHTML =
      `<label for="nMeetSel">Meeting</label><select id="nMeetSel"><option value="-1">None</option>${opts
        .map((m, i) => `<option value="${i}"${i === cur ? " selected" : ""}>${esc(meetLabel(m))}</option>`)
        .join("")}</select>` +
      (meetingsBusy ? `<span>Checking your calendars…</span>` : !meetings ? `<button class="link" data-act="ncal" style="font-size:13px">Load today's meetings</button>` : "");
  }

  function renderPeople(n: Note): void {
    const ids = (n.people || []).filter((id) => nodes.some((x) => x.id === id));
    $("#nPeople").innerHTML =
      `<span>People</span>` +
      ids
        .map((id) => {
          const x = nodes.find((y) => y.id === id)!;
          return `<span class="pchip${x.type === "company" ? " cco" : ""}"><button data-act="ngo" data-id="${esc(id)}" title="Open in People">${esc(x.name || "Unnamed")}</button><button class="x" data-act="nunlink" data-id="${esc(id)}" aria-label="Unlink ${esc(x.name || "")}">×</button></span>`;
        })
        .join("") +
      `<input id="nLinkIn" list="nNodeList" placeholder="+ Link a person or company" aria-label="Link a person or company" autocomplete="off">`;
    $("#nNodeList").innerHTML = nodes
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((x) => `<option value="${esc(x.name)}">`)
      .join("");
  }

  async function linkTo(name: string): Promise<void> {
    const n = open && notes.find((x) => x.id === open);
    const v = name.trim();
    if (!n || !v) return;
    let x = nodes.find((y) => y.name.toLowerCase() === v.toLowerCase());
    if (!x) x = await addNode("person", v);
    if ((n.people || []).includes(x.id)) return;
    await setNotePeople(n.id, [...(n.people || []), x.id]);
    const inp = $<HTMLInputElement>("#nLinkIn");
    if (inp) {
      inp.value = "";
      inp.focus();
    }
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

  async function loadMeetings(force: boolean): Promise<void> {
    meetingsBusy = true;
    render();
    meetings = await todaysMeetings(force);
    meetingsBusy = false;
    render();
  }

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "nopen") openNote(b.dataset.id!);
    else if (a === "nback") openNote(null);
    else if (a === "ngo") goToPerson(b.dataset.id!);
    else if (a === "ncal") await loadMeetings(true);
    else if (a === "nunlink") {
      const n = open && notes.find((x) => x.id === open);
      if (n) await setNotePeople(n.id, (n.people || []).filter((x) => x !== b.dataset.id));
    } else if (a === "ndel") {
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

  $("#nNew").addEventListener("click", () => {
    void newNote().then(async (id) => {
      openNote(id);
      await loadMeetings(false);
      const m = currentMeeting(meetings ?? [], lookaheadMinutes);
      if (!m) return;
      const current = await getNote(id);
      if (current && !current.title && !current.meeting) await setNoteMeeting(id, m, m.title);
    });
  });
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
  const onChange = (e: Event) => {
    const sel = e.target as HTMLElement;
    if (sel.id !== "nMeetSel" || !open) return;
    const n = notes.find((x) => x.id === open);
    if (!n) return;
    const i = Number((sel as HTMLSelectElement).value);
    const m = i >= 0 ? (meetOpts[i] ?? null) : null;
    const rename = m && (!n.title || (n.meeting && n.title === n.meeting.title));
    void setNoteMeeting(open, m, rename ? m.title : undefined);
  };
  const onKeydown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.id === "nLinkIn" && e.key === "Enter") {
      e.preventDefault();
      void linkTo((target as HTMLInputElement).value);
    }
  };
  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("keydown", onKeydown);

  const onResize = () => {
    if (open) growBody();
  };
  window.addEventListener("resize", onResize);

  const stopNotes = watchNotes((n) => {
    notes = n;
    const pending = takePendingNoteId();
    if (pending && notes.some((x) => x.id === pending)) openNote(pending);
    else render();
  });
  const stopNodes = watchNodes((n) => {
    nodes = n;
    render();
  });

  return () => {
    if (saveTimer) clearTimeout(saveTimer);
    stopNotes();
    stopNodes();
    window.removeEventListener("resize", onResize);
    root.removeEventListener("click", onClick);
    root.removeEventListener("change", onChange);
    root.removeEventListener("keydown", onKeydown);
  };
}
