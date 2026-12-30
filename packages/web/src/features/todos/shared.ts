// Shared data shape and pure helpers for to-dos, used by both the Today
// list and the Board (private/legacy/index.html's `S.todos`, `colOf`,
// `tagChips`, `matchFilter`, etc.) so the two views stay in lock-step.
import { esc } from "../../shared/esc.js";
import { db } from "../../store/localdb.js";

export interface Todo {
  id: string;
  text: string;
  done: boolean;
  createdAt: number;
  doneAt?: number | null;
  note?: string;
  fromItem?: string;
  src?: { source: string; threadIds?: string[]; messageIds?: string[]; url?: string };
  archived?: boolean;
  meeting?: string;
  col?: string; // never "done" by convention: done:true is what means Done
  onList?: boolean;
  tags?: string[]; // tag ids (Tag.id, stable even if the tag is later renamed)
  order?: number;
}

// A tag's id is the name it was created with, so existing `Todo.tags` entries
// (and any already-synced data) keep matching it even after a rename — only
// `name` changes, read for display instead of the id. `crmRef` is set when
// this tag mirrors a CRM company/person (people/shared.ts's `isTag`).
export interface Tag {
  id: string;
  name: string;
  crmRef?: string;
  order: number;
  createdAt: number;
  updatedAt?: number;
}

export const COLS: Array<[string, string]> = [
  ["backlog", "Backlog"],
  ["notstarted", "Not started"],
  ["inprogress", "In progress"],
  ["waiting", "Waiting"],
  ["done", "Done"],
];

// A to-do's column is derived: ticked means Done; otherwise its saved column (Backlog if none).
// 'col' never stores 'done', so unticking a to-do returns the card to where it was.
export const colOf = (x: Todo): string => (x.done ? "done" : COLS.some(([k]) => k === x.col) && x.col !== "done" ? x.col! : "backlog");
export const ordOf = (x: Todo): number => x.order ?? x.createdAt ?? 0;
export const onList = (x: Todo): boolean => x.onList !== false;

export const TAGC: Array<[string, string]> = [
  ["#dce2fa", "#2a40ae"],
  ["#cdeeea", "#17736a"],
  ["#ffdcd3", "#c23b22"],
  ["#fff0b8", "#6e5200"],
  ["#e9dcf7", "#6a3fa0"],
  ["#dff0d0", "#3d6b1f"],
  ["#f5ebd3", "#5b5f7a"],
];

export function tagStyle(tags: Tag[], id: string): string {
  const i = tags.findIndex((t) => t.id === id);
  const [bg, fg] = TAGC[i < 0 ? 6 : i % 6]!;
  return `background:${bg};color:${fg}`;
}

export function tagChips(allTags: Tag[], x: Todo, editable: boolean): string {
  return (x.tags || [])
    .map((id) => allTags.find((t) => t.id === id) ?? { id, name: id })
    .map(
      (t) =>
        `<span class="tag${editable ? "" : " ro"}" style="${tagStyle(allTags, t.id)}">${esc(t.name)}` +
        (editable ? `<button data-act="untag" data-id="${esc(x.id)}" data-tag="${esc(t.id)}" aria-label="Remove tag ${esc(t.name)}">×</button>` : "") +
        `</span>`,
    )
    .join("");
}

export function searchWords(search: string): string[] {
  return (search || "").toLowerCase().split(/\s+/).filter(Boolean);
}

export function matchSearch(x: Todo, search: string, tags: Tag[]): boolean {
  const ws = searchWords(search);
  if (!ws.length) return true;
  const tagNames = (x.tags || []).map((id) => tags.find((t) => t.id === id)?.name ?? id);
  const hay = [x.text, ...tagNames, x.meeting || "", x.note || ""].join(" ").toLowerCase();
  return ws.every((w) => hay.includes(w));
}

export function hl(text: string, search: string): string {
  const ws = searchWords(search);
  if (!ws.length) return esc(text);
  const re = new RegExp("(" + ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "gi");
  return String(text)
    .split(re)
    .map((part, k) => (k % 2 ? `<mark>${esc(part)}</mark>` : esc(part)))
    .join("");
}

export function matchFilter(x: Todo, filter: string, search: string, tags: Tag[]): boolean {
  const ids = x.tags || [];
  return (!filter ? true : filter === "__none" ? !ids.length : ids.includes(filter)) && matchSearch(x, search, tags);
}

export function watchTodos(onNext: (todos: Todo[]) => void): () => void {
  return db.collection("todos").onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Todo, "id">) }))));
}

export function watchTags(onNext: (tags: Tag[]) => void): () => void {
  return db
    .collection("tags")
    .orderBy("order")
    .onSnapshot((snap) => onNext(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Tag, "id">) }))));
}

export async function addTodo(text: string, extra?: Partial<Todo>): Promise<void> {
  const ref = db.collection("todos").doc();
  await ref.set({ text: text.slice(0, 300), done: false, createdAt: Date.now(), note: "", ...extra });
}

export async function saveTodo(id: string, upd: Partial<Todo>): Promise<void> {
  await db.doc(`todos/${id}`).update(upd as Record<string, unknown>);
}

export async function addTag(tags: Tag[], name: string, crmRef?: string): Promise<Tag> {
  const order = tags.reduce((m, t) => Math.max(m, t.order), -1) + 1;
  const data = { name, order, createdAt: Date.now(), ...(crmRef ? { crmRef } : {}) };
  await db.collection("tags").doc(name).set(data);
  return { id: name, ...data };
}

export async function renameTag(id: string, name: string): Promise<void> {
  await db.doc(`tags/${id}`).update({ name, updatedAt: Date.now() });
}

export async function removeTag(id: string): Promise<void> {
  await db.doc(`tags/${id}`).delete();
}

/** How many to-dos still carry this tag — checked before letting a CRM record stop being a tag. */
export async function tagUsage(tagId: string): Promise<number> {
  const snap = await db.collection("todos").get();
  return snap.docs.filter((d) => ((d.data().tags as string[] | undefined) || []).includes(tagId)).length;
}

/** CRM-backed tags (companies/people shown as tags) whose name appears in the given text — used to
 * auto-tag a to-do made from a briefing item when the item mentions a tagged company by name. */
export function matchCompanyTags(tags: Tag[], text: string): string[] {
  const hay = text.toLowerCase();
  return tags.filter((t) => t.crmRef && hay.includes(t.name.toLowerCase())).map((t) => t.id);
}

export function moveCard(todos: Todo[], id: string, col: string, beforeId: string | null): Promise<void> {
  const x = todos.find((t) => t.id === id);
  if (!x) return Promise.resolve();
  const upd: Partial<Todo> = {};
  if (col === "done") {
    if (!x.done) {
      upd.done = true;
      upd.doneAt = Date.now();
    }
  } else {
    if (x.done) {
      upd.done = false;
      upd.doneAt = null;
    }
    if (x.col !== col) upd.col = col;
    const peers = todos.filter((t) => t.id !== id && colOf(t) === col).sort((a, b) => ordOf(a) - ordOf(b));
    const i = beforeId ? peers.findIndex((t) => t.id === beforeId) : -1;
    if (i >= 0) {
      const hi = ordOf(peers[i]!);
      const lo = i > 0 ? ordOf(peers[i - 1]!) : hi - 1000;
      upd.order = (lo + hi) / 2;
    } else {
      upd.order = peers.length ? Math.max(ordOf(peers[peers.length - 1]!), 0) + 1000 : Date.now();
    }
  }
  return Object.keys(upd).length ? saveTodo(id, upd) : Promise.resolve();
}
