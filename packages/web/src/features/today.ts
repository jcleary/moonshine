// Today tab (private/legacy/index.html renderTodos, lines ~948-976, plus the
// #todayView markup). Briefing and the time tracker are still placeholders
// (separate commits); this ports the to-do list, which Board also shares.
import { isTauri } from "@tauri-apps/api/core";
import { esc } from "../shared/esc.js";
import { dayName, ymd } from "../shared/date.js";
import { renderBriefing } from "./briefing.js";
import { renderTimer } from "./timer.js";
import { addTodo, onList, saveTodo, type Tag, tagChips, type Todo, watchTags, watchTodos } from "./todos/shared.js";

export async function renderToday(root: HTMLElement, openTimes: () => void): Promise<() => void> {
  let todos: Todo[] = [];
  let tags: Tag[] = [];
  let showDone = false;
  let editing: string | null = null;
  let draft = "";
  // Shown here too (not just Settings) so which build a device is actually
  // running has a quick answer on the phone's main screen.
  const version = isTauri() ? await import("@tauri-apps/api/app").then((m) => m.getVersion()) : null;

  root.innerHTML = `
    <main class="wrap">
      <div class="dayhead">
        <div><div class="eyebrow">Today</div><h1>${esc(dayName(new Date(), true))}</h1></div>
      </div>

      <section class="card cream" aria-labelledby="dayEyebrow" id="briefingMount"></section>

      <div class="grid2">
        <section class="card white" aria-labelledby="th">
          <div class="chead">
            <div><span class="eyebrow" id="th"><b>02</b>To-do</span><span class="sub">Stays until you tick it</span></div>
            <div class="row"><a class="link" href="#board">Board →</a><button class="pill sm" id="toggleTodo"></button></div>
          </div>
          <div class="list" id="todoList"></div>
          <form id="todoForm"><label for="todoInput" class="eyebrow" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Add a to-do</label>
            <input class="add" id="todoInput" placeholder="+ Add a to-do, press Return" autocomplete="off"></form>
        </section>

        <section class="timer" aria-labelledby="tmh">
          <div class="chead" style="margin:0"><span class="eyebrow" id="tmh"><b>03</b>Time tracker</span><button class="link" id="openTimes">Edit times →</button></div>
          <div class="small" id="detectNote">Stops when you press Stop. Sleep/lock/idle auto-stop is desktop-only (not ported here).</div>
          <div id="timerMount"></div>
        </section>
      </div>

      ${version ? `<p class="small" style="text-align:center;color:var(--ink3)">Moonshine v${esc(version)}</p>` : ""}
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function render(): void {
    const t = ymd(new Date());
    const list = todos.filter(onList).sort((a, b) => Number(a.done) - Number(b.done) || a.createdAt - b.createdAt);
    const done = list.filter((x) => x.done).length;
    const rows = list
      .filter((x) => showDone || !x.done)
      .map((x) => {
        const from = x.meeting
          ? `<span class="note mtg" title="${esc("From " + x.meeting)}">from ${esc(x.meeting.split(",")[0]!)}</span>`
          : x.note === "from briefing"
            ? `<span class="note brief">from briefing</span>`
            : ymd(new Date(x.createdAt)) < t && !x.done
              ? `<span class="note">from ${esc(dayName(new Date(x.createdAt)).split(" ")[0]!)}</span>`
              : "";
        const isEditing = editing === x.id;
        return (
          `<div class="todo${x.done ? " is-done" : ""}"><input type="checkbox" id="td-${esc(x.id)}" aria-label="Mark done: ${esc(x.text)}" data-act="ttoggle" data-id="${esc(x.id)}"${x.done ? " checked" : ""}>` +
          (isEditing
            ? `<input class="tedit" id="tedit" data-id="${esc(x.id)}" aria-label="Edit to-do" value="${esc(draft)}">`
            : `<button class="tt" data-act="tedit" data-id="${esc(x.id)}" title="Click to edit">${esc(x.text)}</button>`) +
          `<span class="tmeta">${tagChips(tags, x, false)}${from}` +
          `<button class="hide" data-act="thide" data-id="${esc(x.id)}" title="Take off the to-do list (stays on the Board)" aria-label="Hide from to-do list: ${esc(x.text)}">Hide</button></span></div>`
        );
      });
    $("#todoList").innerHTML = rows.join("") || `<p class="empty">Nothing on the list.</p>`;
    if (editing) {
      const ed = root.querySelector<HTMLInputElement>("#tedit");
      if (ed && document.activeElement !== ed) {
        ed.focus();
        ed.setSelectionRange(ed.value.length, ed.value.length);
      }
    }
    $("#toggleTodo").textContent = showDone ? "Hide completed" : `Show completed (${done})`;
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

  const onClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "tedit") {
      const t = todos.find((x) => x.id === b.dataset.id);
      if (t) {
        editing = t.id;
        draft = t.text;
        render();
      }
    } else if (a === "thide") {
      void saveTodo(b.dataset.id!, { onList: false });
    }
  };
  const onChange = (e: Event) => {
    const el = e.target as HTMLElement & { dataset: DOMStringMap; checked?: boolean };
    if (el.dataset.act === "ttoggle") void saveTodo(el.dataset.id!, { done: !!el.checked, doneAt: el.checked ? Date.now() : null });
  };
  const onInput = (e: Event) => {
    if ((e.target as HTMLElement).id === "tedit") draft = (e.target as HTMLInputElement).value;
  };
  const onKeydown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).id !== "tedit") return;
    if (e.key === "Enter") {
      e.preventDefault();
      finishEdit(true);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      finishEdit(false);
    }
  };
  const onFocusout = (e: FocusEvent) => {
    if ((e.target as HTMLElement).id === "tedit" && editing) finishEdit(true);
  };
  const onSubmit = (e: Event) => {
    if ((e.target as HTMLElement).id === "todoForm") {
      e.preventDefault();
      const input = root.querySelector<HTMLInputElement>("#todoInput")!;
      const v = input.value.trim();
      if (v) {
        void addTodo(v);
        input.value = "";
      }
    }
  };

  root.addEventListener("click", onClick);
  root.addEventListener("change", onChange);
  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKeydown, true);
  root.addEventListener("focusout", onFocusout);
  root.addEventListener("submit", onSubmit);
  $("#toggleTodo").addEventListener("click", () => {
    showDone = !showDone;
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
  const stopTimer = renderTimer($("#timerMount"), openTimes);
  const stopBriefing = renderBriefing($("#briefingMount"));
  $("#openTimes").addEventListener("click", openTimes);

  return () => {
    stopTodos();
    stopTags();
    stopTimer();
    stopBriefing();
    root.removeEventListener("click", onClick);
    root.removeEventListener("change", onChange);
    root.removeEventListener("input", onInput);
    root.removeEventListener("keydown", onKeydown, true);
    root.removeEventListener("focusout", onFocusout);
    root.removeEventListener("submit", onSubmit);
  };
}
