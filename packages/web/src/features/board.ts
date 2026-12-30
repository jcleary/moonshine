// Kanban board (private/legacy/index.html renderBoard/cardHtml, lines ~1007-1131).
// Drag-and-drop plus the move <select> (for touch and keyboard); the legacy
// phone swipe-between-columns gesture is not ported (nice-to-have, not core).
import { esc } from "../shared/esc.js";
import {
  addTag,
  addTodo,
  COLS,
  colOf,
  hl,
  matchFilter,
  moveCard,
  ordOf,
  saveTodo,
  type Tag,
  tagChips,
  type Todo,
  watchTags,
  watchTodos,
} from "./todos/shared.js";

const TOUCH = typeof matchMedia === "function" ? matchMedia("(pointer: coarse)").matches : false;

export function renderBoard(root: HTMLElement): () => void {
  let todos: Todo[] = [];
  let tags: Tag[] = [];
  let filter = localStorage.getItem("moonshine-board-filter") ?? "";
  let search = "";
  let showOldDone = false;
  let mcol = localStorage.getItem("moonshine-board-col") ?? "backlog";
  let editing: string | null = null;
  let draft = "";
  let drag: string | null = null;

  root.innerHTML = `
    <main class="wrap wide">
      <div class="dayhead">
        <div><div class="eyebrow"><b>04</b>Board</div><h1>Every <em>to-do.</em></h1></div>
        <div class="row"><a class="link" href="#">← Today</a><button class="pill sm" id="toggleOldDone"></button></div>
      </div>
      <div class="boardtools">
        <div class="ksearch"><label for="boardSearch" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Search cards</label>
          <input type="search" id="boardSearch" placeholder="Search cards  ( / )" autocomplete="off" spellcheck="false">
          <span class="small" id="searchCount" role="status"></span></div>
        <div class="tagbar" id="tagBar" role="group" aria-label="Filter by tag"></div>
      </div>
      <div class="ktabs" id="ktabs" role="tablist" aria-label="Columns"></div>
      <div class="board" id="board"></div>
      <p class="small" style="color:var(--ink3);margin:0">Drag cards between columns, or use the menu on each card. The switch puts a card on your Today to-do list; Done is the same as ticking it.</p>
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function chip(val: string, label: string, n: number, dot?: string): string {
    return (
      `<button class="chip" data-act="filter" data-tag="${esc(val)}" aria-pressed="${filter === val}">` +
      (dot ? `<span class="dot" style="background:${dot}"></span>` : "") +
      `${esc(label)}<span class="n">${n}</span></button>`
    );
  }

  function cardHtml(x: Todo): string {
    const k = colOf(x);
    const isEditing = editing === x.id;
    const avail = tags.filter((t) => !(x.tags || []).includes(t.id));
    const from = x.meeting
      ? `<span class="note mtg" title="${esc("From " + x.meeting)}">from ${esc(x.meeting.split(",")[0]!)}</span>`
      : x.note === "from briefing"
        ? `<span class="note brief">from briefing</span>`
        : "";
    return (
      `<article class="kc${x.done ? " is-done" : ""}" data-id="${esc(x.id)}" draggable="${!isEditing && !TOUCH}">` +
      (isEditing
        ? `<input class="tedit" id="tedit" data-id="${esc(x.id)}" aria-label="Edit card" value="${esc(draft)}">`
        : `<button class="tt" data-act="tedit" data-id="${esc(x.id)}" title="Click to edit">${hl(x.text, search)}</button>`) +
      `<div class="kc-tags">${tagChips(tags, x, true)}` +
      (avail.length
        ? `<select class="kc-add" data-act="addtag" data-id="${esc(x.id)}" aria-label="Add a tag"><option value="">+ Tag</option>${avail.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("")}</select>`
        : "") +
      from +
      `</div>` +
      `<div class="kc-foot"><label class="sw"><input type="checkbox" data-act="onlist" data-id="${esc(x.id)}"${x.onList !== false ? " checked" : ""}>To-do list</label>` +
      `<select class="kc-move" data-act="kmove" data-id="${esc(x.id)}" aria-label="Move card">${COLS.map(([c, l]) => `<option value="${c}"${c === k ? " selected" : ""}>${l}</option>`).join("")}</select></div></article>`
    );
  }

  function render(): void {
    if (filter && filter !== "__none" && !tags.some((t) => t.id === filter)) filter = "";
    const live = todos.filter((x) => !x.done);
    const count = (fn: (x: Todo) => boolean) => live.filter(fn).length;
    $("#tagBar").innerHTML =
      chip("", "All", live.length) +
      tags
        .map((t, i) => chip(t.id, t.name, count((x) => (x.tags || []).includes(t.id)), (["#dce2fa", "#cdeeea", "#ffdcd3", "#fff0b8", "#e9dcf7", "#dff0d0"] as const)[i % 6]))
        .join("") +
      chip("__none", "Untagged", count((x) => !(x.tags || []).length)) +
      `<form class="newtag" id="newTagForm"><label for="newTag" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">New tag</label><input id="newTag" placeholder="+ New tag" maxlength="30" autocomplete="off"><button class="pill sm">Add</button></form>`;

    const vis = todos.filter((x) => matchFilter(x, filter, search, tags));
    const cutoff = Date.now() - 14 * 86400000;
    const searchActive = search.trim().length > 0;
    let older = 0;
    const counts: Record<string, number> = {};
    $("#board").innerHTML = COLS.map(([k, label]) => {
      let cards = vis.filter((x) => colOf(x) === k);
      if (k === "done") {
        cards.sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
        if (!showOldDone && !searchActive) {
          const keep = cards.filter((x) => (x.doneAt || x.createdAt || 0) >= cutoff);
          older = cards.length - keep.length;
          cards = keep;
        }
      } else cards.sort((a, b) => ordOf(a) - ordOf(b));
      counts[k] = cards.length;
      return (
        `<section class="kcol${k === mcol ? " cur" : ""}" data-col="${k}" aria-label="${label}"><h2>${label}<span class="n">${cards.length}</span></h2>` +
        `<div class="kcards">${cards.map(cardHtml).join("")}</div>` +
        (k === "backlog" ? `<form class="kaddf"><label for="kadd" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Add a card</label><input class="kadd" id="kadd" placeholder="+ Add a card" autocomplete="off"></form>` : "") +
        `</section>`
      );
    }).join("");
    $("#searchCount").textContent = searchActive ? (vis.length === 1 ? "1 card" : `${vis.length} cards`) : "";
    $("#ktabs").innerHTML = COLS.map(([k, label]) => `<button role="tab" data-act="mcol" data-col="${k}" aria-selected="${k === mcol}"><span>${label}</span><b>${counts[k]}</b></button>`).join("");
    $("#toggleOldDone").textContent = showOldDone ? "Hide older done" : `Show older done${older ? ` (${older})` : ""}`;
    if (editing) {
      const ed = root.querySelector<HTMLInputElement>("#tedit");
      if (ed && document.activeElement !== ed) {
        ed.focus();
        ed.setSelectionRange(ed.value.length, ed.value.length);
      }
    }
  }

  function setMcol(k: string): void {
    if (!COLS.some(([c]) => c === k)) return;
    mcol = k;
    localStorage.setItem("moonshine-board-col", k);
    root.querySelectorAll(".kcol").forEach((c) => c.classList.toggle("cur", (c as HTMLElement).dataset.col === k));
    root.querySelectorAll("#ktabs [data-act=mcol]").forEach((b) => b.setAttribute("aria-selected", String((b as HTMLElement).dataset.col === k)));
  }

  function finishEdit(save: boolean): void {
    const id = editing;
    if (!id) return;
    const t = todos.find((x) => x.id === id);
    const text = (draft || "").trim().slice(0, 300);
    editing = null;
    render();
    if (save && t && text && text !== t.text) void saveTodo(id, { text }).catch(() => {});
  }

  function clearDrag(): void {
    root.querySelectorAll(".dragging,.over,.drop-before").forEach((n) => n.classList.remove("dragging", "over", "drop-before"));
  }

  const onClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b || (b as HTMLButtonElement).disabled) return;
    const a = b.dataset.act;
    if (a === "tedit") {
      const t = todos.find((x) => x.id === b.dataset.id);
      if (t) {
        editing = t.id;
        draft = t.text;
        render();
      }
    } else if (a === "mcol") setMcol(b.dataset.col!);
    else if (a === "filter") {
      filter = b.dataset.tag!;
      localStorage.setItem("moonshine-board-filter", filter);
      render();
    } else if (a === "untag") {
      const t = todos.find((x) => x.id === b.dataset.id);
      if (t) void saveTodo(t.id, { tags: (t.tags || []).filter((g) => g !== b.dataset.tag) });
    }
  };

  const onChange = (e: Event) => {
    const el = e.target as HTMLElement & { dataset: DOMStringMap; value: string; checked?: boolean };
    if (el.dataset.act === "onlist") void saveTodo(el.dataset.id!, { onList: el.checked });
    if (el.dataset.act === "kmove") moveCard(todos, el.dataset.id!, el.value, null);
    if (el.dataset.act === "addtag" && el.value) {
      const t = todos.find((x) => x.id === el.dataset.id);
      if (t) void saveTodo(t.id, { tags: [...(t.tags || []), el.value] });
    }
  };

  const onInput = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el.id === "tedit") draft = (el as HTMLInputElement).value;
    if (el.id === "boardSearch") {
      search = (el as HTMLInputElement).value;
      render();
    }
  };

  const onKeydown = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (el.id === "tedit") {
      if (e.key === "Enter") {
        e.preventDefault();
        finishEdit(true);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finishEdit(false);
      }
    } else if (el.id === "boardSearch" && e.key === "Escape") {
      e.stopPropagation();
      (el as HTMLInputElement).value = "";
      search = "";
      render();
      el.blur();
    }
  };

  const onFocusout = (e: FocusEvent) => {
    if ((e.target as HTMLElement).id === "tedit" && editing) finishEdit(true);
  };

  const onSubmit = (e: Event) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains("kaddf")) {
      e.preventDefault();
      const input = root.querySelector<HTMLInputElement>("#kadd")!;
      const v = input.value.trim();
      if (!v) return;
      const f = filter && filter !== "__none" ? [filter] : [];
      void addTodo(v, { onList: false, col: "backlog", tags: f }).then(() => root.querySelector<HTMLInputElement>("#kadd")?.focus());
      input.value = "";
    } else if (t.id === "newTagForm") {
      e.preventDefault();
      const input = root.querySelector<HTMLInputElement>("#newTag")!;
      const v = input.value.trim().slice(0, 30);
      if (!v) return;
      if (tags.some((g) => g.name.toLowerCase() === v.toLowerCase())) return;
      input.value = "";
      void addTag(tags, v);
    }
  };

  const onDragStart = (e: DragEvent) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>(".kc");
    if (!c) return;
    drag = c.dataset.id!;
    c.classList.add("dragging");
    e.dataTransfer!.effectAllowed = "move";
    e.dataTransfer!.setData("text/plain", c.dataset.id!);
  };
  const onDragEnd = () => {
    clearDrag();
    drag = null;
  };
  const onDragOver = (e: DragEvent) => {
    const col = drag && (e.target as HTMLElement).closest<HTMLElement>(".kcol");
    if (!col) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = "move";
    const card = (e.target as HTMLElement).closest<HTMLElement>(".kc");
    root.querySelectorAll(".over,.drop-before").forEach((n) => {
      if (n !== col && n !== card) n.classList.remove("over", "drop-before");
    });
    col.classList.add("over");
    if (card && card.dataset.id !== drag && col.dataset.col !== "done") card.classList.add("drop-before");
  };
  const onDrop = (e: DragEvent) => {
    const col = drag && (e.target as HTMLElement).closest<HTMLElement>(".kcol");
    if (!col) return;
    e.preventDefault();
    const card = (e.target as HTMLElement).closest<HTMLElement>(".kc");
    const id = drag!;
    clearDrag();
    drag = null;
    if (card && card.dataset.id === id) return;
    moveCard(todos, id, col.dataset.col!, card && card.dataset.id !== id ? card.dataset.id! : null);
  };

  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKeydown, true);
  root.addEventListener("focusout", onFocusout);
  root.addEventListener("submit", onSubmit);
  root.addEventListener("dragstart", onDragStart);
  root.addEventListener("dragend", onDragEnd);
  root.addEventListener("dragover", onDragOver);
  root.addEventListener("drop", onDrop);
  $("#toggleOldDone").addEventListener("click", () => {
    showOldDone = !showOldDone;
    render();
  });

  const stopTodos = watchTodos((t) => {
    todos = t;
    render();
  });
  const stopTags = watchTags((t) => {
    tags = t;
    render();
  });

  return () => {
    stopTodos();
    stopTags();
    root.removeEventListener("click", onClick);
    root.removeEventListener("change", onChange);
    root.removeEventListener("input", onInput);
    root.removeEventListener("keydown", onKeydown, true);
    root.removeEventListener("focusout", onFocusout);
    root.removeEventListener("submit", onSubmit);
    root.removeEventListener("dragstart", onDragStart);
    root.removeEventListener("dragend", onDragEnd);
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("drop", onDrop);
  };
}
