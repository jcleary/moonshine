// People (light CRM): private/legacy/index.html's renderCrm and friends,
// lines ~2004-2118. The custom combobox legacy built to replace <datalist>
// isn't ported (see people/shared.ts); relationship and "connect to"
// suggestions use plain <datalist> here, which a browser renders natively.
import {
  addLink,
  addNode,
  cName,
  cNode,
  type CrmLink,
  type CrmNode,
  deleteLink,
  deleteNode,
  initials,
  linkOrder,
  personLine,
  updateLink,
  updateNode,
  watchLinks,
  watchNodes,
} from "./people/shared.js";
import { esc } from "../shared/esc.js";
import { goToNote, takePendingPersonId } from "../shared/handoff.js";
import { toast } from "../shared/toast.js";
import { newNote, noteWhen, type Note, watchNotes } from "./notes/shared.js";
import { addTag, removeTag, renameTag, type Tag, tagUsage, watchTags } from "./todos/shared.js";

const REL_PRESETS = ["works for", "founder of", "director of", "advisor to", "client of", "reports to", "colleague of", "introduced by", "investor in", "partner of"];

export function renderPeople(root: HTMLElement): () => void {
  let nodes: CrmNode[] = [];
  let links: CrmLink[] = [];
  let notes: Note[] = [];
  let tags: Tag[] = [];
  let open: string | null = null;
  let kind: "all" | "person" | "company" = (localStorage.getItem("ms-crm-kind") as "all" | "person" | "company" | null) || "all";
  let query = "";
  let delArmed = false;
  let editLink: string | null = null;
  let rendered: string | null = null;

  root.innerHTML = `
    <main class="wrap wide" id="peopleView">
      <div class="notes" id="crm">
        <aside class="npane" aria-label="People and companies">
          <div class="nhead"><h1>CRM</h1><span class="row" style="gap:6px"><button class="pill dark sm" id="cNewP">+ Person</button><button class="pill sm" id="cNewC">+ Company</button></span></div>
          <input type="search" class="f" id="cSearch" placeholder="Search people and companies" autocomplete="off">
          <div class="cfilter" id="cFilter" role="group" aria-label="Show"></div>
          <div class="nlist" id="cList" role="list"></div>
        </aside>
        <section class="neditor" aria-label="Details">
          <div class="nempty" id="cEmpty"><p>Pick someone, or add a person or company.</p><p class="small">Link people to companies ("works for"), and link meeting notes to people.</p></div>
          <div class="nform" id="cForm" hidden></div>
        </section>
      </div>
      <datalist id="cRelList">${REL_PRESETS.map((r) => `<option value="${esc(r)}">`).join("")}</datalist>
      <datalist id="cNodeList"></datalist>
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function setCSaved(t: string, warn = false): void {
    const el = root.querySelector("#cSaved");
    if (el) {
      el.textContent = t;
      el.classList.toggle("warn", warn);
    }
  }

  function field(k: string, label: string, type: string, ph = "", wide = false): string {
    return `<div class="cf${wide ? " wide" : ""}"><label class="eyebrow" for="cf-${k}">${label}</label><input class="f" id="cf-${k}" data-field="${k}" type="${type}" placeholder="${esc(ph)}" autocomplete="off"></div>`;
  }

  function checkField(k: string, label: string): string {
    return `<div class="cf"><label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="cf-${k}" data-field="${k}" data-check="1">${label}</label></div>`;
  }

  function renderForm(x: CrmNode): void {
    rendered = x.id;
    delArmed = false;
    editLink = null;
    const person = x.type === "person";
    $("#cForm").innerHTML =
      `<div class="nbar"><button class="link nback" data-act="cback">← People</button><span class="ckind${person ? "" : " company"}">${person ? "Person" : "Company"}</span><span class="nsaved" id="cSaved" role="status"></span><button class="pill sm" data-act="cdel">Delete</button></div>` +
      `<input class="ntitle" data-field="name" placeholder="${person ? "Full name" : "Company name"}" aria-label="Name" maxlength="150" autocomplete="off">` +
      `<div class="cfields">${
        person
          ? field("role", "Job title", "text", "e.g. CTO") +
            field("email", "Email", "email", "name@company.com") +
            field("phone", "Phone", "tel") +
            field("location", "Location", "text") +
            field("linkedin", "LinkedIn", "url", "https://linkedin.com/in/…", true) +
            checkField("isTag", "Show as a tag on the Board")
          : field("website", "Website", "url", "https://…") +
            field("location", "Location", "text") +
            field("hourlyRate", "Hourly rate (£)", "number", "e.g. 75") +
            checkField("onTimer", "Shown on the Time Tracker") +
            checkField("isTag", "Show as a tag on the Board")
      }</div>` +
      `<div class="csec"><h2>Notes</h2><textarea class="cabout" data-field="about" aria-label="Notes about ${esc(x.name || "")}" placeholder="Anything worth remembering…"></textarea></div>` +
      `<div class="csec"><h2>Connections <span class="n" id="cConnN"></span></h2><div class="cconn" id="cConn"></div>` +
      `<form class="cadd" id="cAdd"><input class="f" id="cTo" list="cNodeList" placeholder="${person ? "Company or person" : "Person or company"}" aria-label="Connect to" autocomplete="off">` +
      `<input class="f" id="cRel" list="cRelList" placeholder="Relationship, e.g. works for" aria-label="Relationship" autocomplete="off">` +
      `<input class="f" id="cLinkNote" placeholder="Note (optional)" aria-label="Note on this connection" autocomplete="off">` +
      `<button class="pill dark sm">Connect</button></form></div>` +
      `<div class="csec"><h2>Meeting notes <span class="n" id="cNotesN"></span><button class="link" data-act="cnewnote" style="margin-left:auto;font-size:13px">+ New note</button></h2><div class="cconn cnotes" id="cNotes"></div></div>`;
    syncFields(x, true);
    renderLinks(x);
  }

  function syncFields(x: CrmNode, all = false): void {
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("#cForm [data-field]").forEach((el) => {
      if (all || document.activeElement !== el) {
        if (el instanceof HTMLInputElement && el.dataset.check) {
          el.checked = !!(x as unknown as Record<string, boolean>)[el.dataset.field!];
          return;
        }
        const v = (x as unknown as Record<string, string>)[el.dataset.field!] || "";
        if (el.value !== v) el.value = v;
      }
    });
  }

  function sentence(l: CrmLink, me: string): string {
    const side = (id: string) => (id === me ? `<span class="me">${esc(cName(nodes, id))}</span>` : `<button class="lnk" data-act="copen" data-id="${esc(id)}">${esc(cName(nodes, id))}</button>`);
    return `${side(l.a)} <span class="rel">${esc(l.label || "is connected to")}</span> ${side(l.b)}`;
  }

  function renderLinks(x: CrmNode): void {
    const ls = links.filter((l) => (l.a === x.id || l.b === x.id) && cNode(nodes, l.a) && cNode(nodes, l.b)).sort((p, q) => (p.createdAt || 0) - (q.createdAt || 0));
    $("#cConnN").textContent = ls.length ? String(ls.length) : "";
    $("#cConn").innerHTML =
      ls
        .map(
          (l) =>
            `<div class="crow" data-link="${esc(l.id)}"><div class="s">${sentence(l, x.id)}<span class="acts">${editLink === l.id ? "" : `<button class="pill sm" data-act="cledit" data-id="${esc(l.id)}">Edit</button>`}<button class="pill sm" data-act="clrm" data-id="${esc(l.id)}" aria-label="Remove connection">Remove</button></span></div>` +
            (editLink === l.id
              ? `<div class="ed"><input class="f" data-le="label" list="cRelList" autocomplete="off" value="${esc(l.label || "")}" aria-label="Relationship"><input class="f" data-le="note" value="${esc(l.note || "")}" placeholder="Note on this connection" aria-label="Note on this connection"><button class="pill dark sm" data-act="clsave" data-id="${esc(l.id)}">Save</button></div>`
              : l.note
                ? `<div class="ln">${esc(l.note)}</div>`
                : "") +
            `</div>`,
        )
        .join("") || `<p class="empty">No connections yet.</p>`;
    const ns = notes.filter((n) => (n.people || []).includes(x.id)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    $("#cNotesN").textContent = ns.length ? String(ns.length) : "";
    $("#cNotes").innerHTML =
      ns
        .map(
          (n) =>
            `<div class="crow" data-act="cnote" data-id="${esc(n.id)}" role="button" tabindex="0"><div class="s"><b>${esc(n.title || "Untitled note")}</b><span class="mono" style="margin-left:auto;font-size:12px;color:var(--ink3)">${esc(noteWhen(n.updatedAt || n.createdAt))}</span></div>${n.body ? `<div class="ln">${esc(String(n.body).replace(/\s+/g, " ").slice(0, 140))}</div>` : ""}</div>`,
        )
        .join("") || `<p class="empty">No notes linked yet. Link one from a note, or start one here.</p>`;
  }

  function render(): void {
    const q = query.toLowerCase().trim();
    $("#cNodeList").innerHTML = nodes
      .filter((n) => n.name && n.id !== open)
      .map((n) => `<option value="${esc(n.name)}">`)
      .join("");
    const count = (k: string) => nodes.filter((x) => k === "all" || x.type === k).length;
    $("#cFilter").innerHTML = ([
      ["all", "All"],
      ["person", "People"],
      ["company", "Companies"],
    ] as const)
      .map(([k, l]) => `<button class="chip" data-act="ckind" data-k="${k}" aria-pressed="${kind === k}">${l} <span class="n">${count(k)}</span></button>`)
      .join("");
    const list = nodes
      .filter((x) => (kind === "all" || x.type === kind) && (!q || [x.name, x.role, x.email, x.location, x.about, personLine(x, nodes, links)].join(" ").toLowerCase().includes(q)))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "en", { sensitivity: "base" }));
    $("#cList").innerHTML =
      list
        .map(
          (x) =>
            `<button class="nitem" role="listitem" data-act="copen" data-id="${esc(x.id)}" aria-current="${x.id === open}"><div class="t${x.name ? "" : " untitled"}"><span class="ico${x.type === "company" ? " cco" : ""}" aria-hidden="true">${esc(initials(x.name))}</span>${esc(x.name || (x.type === "company" ? "Unnamed company" : "Unnamed person"))}</div><div class="m"><span>${esc(personLine(x, nodes, links))}</span></div></button>`,
        )
        .join("") || `<p class="empty">${q ? `Nobody matches "${esc(query)}".` : "No one here yet. Add a person or a company."}</p>`;
    $("#crm").classList.toggle("open", !!open);
    const x = open && cNode(nodes, open);
    $("#cEmpty").hidden = !!x;
    $("#cForm").hidden = !x;
    if (!x) {
      rendered = null;
      return;
    }
    if (rendered !== x.id) renderForm(x);
    else {
      syncFields(x);
      renderLinks(x);
    }
  }

  async function openNewNote(): Promise<void> {
    const id = open;
    if (!id) return;
    const noteId = await newNote([id]);
    goToNote(noteId);
  }

  const onInput = async (e: Event) => {
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    const f = el.dataset.field;
    const x = open && cNode(nodes, open);
    if (!f || !x) return;
    const value = el instanceof HTMLInputElement && el.dataset.check ? el.checked : f === "hourlyRate" ? (el.value === "" ? null : Number(el.value)) : el.value;
    if (f === "isTag") {
      const linked = tags.find((t) => t.crmRef === x.id);
      if (value) {
        const clash = tags.find((t) => t.id === (x.name || "Unnamed") && t.crmRef !== x.id);
        if (clash) {
          toast(`A tag named "${x.name}" already exists.`);
          (el as HTMLInputElement).checked = false;
          return;
        }
        if (!linked) await addTag(tags, x.name || "Unnamed", x.id);
      } else if (linked) {
        const n = await tagUsage(linked.id);
        if (n) {
          toast(`Can't hide: ${n} card${n > 1 ? "s" : ""} still use${n > 1 ? "" : "s"} this tag.`);
          (el as HTMLInputElement).checked = true;
          return;
        }
        await removeTag(linked.id);
      }
    }
    await updateNode(x.id, { [f]: value } as Partial<CrmNode>);
    if (f === "name") {
      const linked = tags.find((t) => t.crmRef === x.id);
      if (linked && linked.name !== value) await renameTag(linked.id, String(value));
    }
    if (f === "name" || f === "role") {
      const a = document.activeElement;
      render();
      if (a instanceof HTMLElement && a !== document.activeElement) a.focus();
    }
  };

  const onSubmit = async (e: Event) => {
    if ((e.target as HTMLElement).id !== "cAdd") return;
    e.preventDefault();
    const x = open && cNode(nodes, open);
    const to = $<HTMLInputElement>("#cTo");
    const v = to.value.trim();
    if (!x || !v) {
      to?.focus();
      return;
    }
    let o = nodes.find((y) => y.id !== x.id && (y.name || "").toLowerCase() === v.toLowerCase());
    if (!o) o = await addNode(x.type === "person" ? "company" : "person", v);
    const [a, b] = linkOrder(x, o);
    await addLink(a, b, $<HTMLInputElement>("#cRel").value.trim(), $<HTMLInputElement>("#cLinkNote").value.trim());
    to.value = "";
    $<HTMLInputElement>("#cRel").value = "";
    $<HTMLInputElement>("#cLinkNote").value = "";
    to.focus();
  };

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "copen") open = b.dataset.id!;
    else if (a === "ckind") {
      kind = b.dataset.k as "all" | "person" | "company";
      localStorage.setItem("ms-crm-kind", kind);
    } else if (a === "cback") open = null;
    else if (a === "cledit") editLink = b.dataset.id!;
    else if (a === "clsave") {
      const row = b.closest(".crow")!;
      const label = row.querySelector<HTMLInputElement>("[data-le=label]")!.value.trim();
      const note = row.querySelector<HTMLInputElement>("[data-le=note]")!.value.trim();
      editLink = null;
      await updateLink(b.dataset.id!, { label: label || undefined, note });
    } else if (a === "clrm") {
      if (b.dataset.armed !== "1") {
        b.dataset.armed = "1";
        b.textContent = "Confirm?";
        b.classList.add("danger");
        return;
      }
      await deleteLink(b.dataset.id!);
    } else if (a === "cnote") goToNote(b.dataset.id!);
    else if (a === "cnewnote") await openNewNote();
    else if (a === "cdel") {
      if (!delArmed) {
        delArmed = true;
        b.textContent = "Confirm delete?";
        b.classList.add("danger");
        return;
      }
      const id = open!;
      delArmed = false;
      try {
        await deleteNode(id, links, notes, nodes);
        open = null;
      } catch (e) {
        toast(e instanceof Error ? e.message : "Couldn't delete.");
      }
    }
    render();
  };

  $("#cNewP").addEventListener("click", () => {
    void addNode("person", "").then((x) => {
      open = x.id;
      query = "";
      $<HTMLInputElement>("#cSearch").value = "";
      if (kind !== "all" && kind !== "person") kind = "all";
      render();
      root.querySelector<HTMLInputElement>('#cForm [data-field=name]')?.focus();
    });
  });
  $("#cNewC").addEventListener("click", () => {
    void addNode("company", "").then((x) => {
      open = x.id;
      query = "";
      $<HTMLInputElement>("#cSearch").value = "";
      if (kind !== "all" && kind !== "company") kind = "all";
      render();
      root.querySelector<HTMLInputElement>('#cForm [data-field=name]')?.focus();
    });
  });
  $("#cSearch").addEventListener("input", () => {
    query = $<HTMLInputElement>("#cSearch").value;
    render();
  });
  root.addEventListener("input", onInput);
  root.addEventListener("submit", onSubmit);
  root.addEventListener("click", onClick);

  const stopNodes = watchNodes((n) => {
    nodes = n;
    const pending = takePendingPersonId();
    if (pending && nodes.some((x) => x.id === pending)) open = pending;
    render();
  });
  const stopLinks = watchLinks((l) => {
    links = l;
    render();
  });
  const stopNotes = watchNotes((n) => {
    notes = n;
    render();
  });
  const stopTags = watchTags((t) => {
    tags = t;
  });

  return () => {
    stopNodes();
    stopLinks();
    stopNotes();
    stopTags();
    root.removeEventListener("input", onInput);
    root.removeEventListener("submit", onSubmit);
    root.removeEventListener("click", onClick);
  };
}
