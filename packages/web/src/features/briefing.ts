// Email briefing card on Today (private/legacy/index.html renderBrief,
// lines ~808-862). Unlike the rest of the page, this card's own day
// navigation is scoped to itself: Today's to-do list and timer always
// mean today, so browsing an older briefing for reference doesn't change
// the page's own heading (legacy changes #dayTitle itself; that coupling
// isn't carried over).
import { addTodo, matchCompanyTags, type Tag, watchTags } from "./todos/shared.js";
import { archiveItem, respondInvite, retryPending } from "./briefing/actions.js";
import { openMailLink } from "./briefing/chrome-tab.js";
import { type Day, LABEL, openCount, RSVP_LABEL, setItemStatus, watchDays } from "./briefing/shared.js";
import { dayName, today } from "../shared/date.js";
import { esc } from "../shared/esc.js";

export function renderBriefing(root: HTMLElement): () => void {
  let days: Day[] = [];
  let tags: Tag[] = [];
  let viewDay: string | null = null;
  let showDone = false;
  let expanded = new Set<string>();

  root.innerHTML = `
    <div class="chead">
      <div><span class="eyebrow" id="dayEyebrow"><b>01</b>Today</span><span class="sub" id="briefSub"></span></div>
      <div class="row"><button class="pill" id="prevDay" disabled>← Previous</button><button class="pill" id="nextDay" disabled>Next →</button><button class="pill sm" id="toggleBrief">Show completed</button></div>
    </div>
    <div class="list" id="briefList"></div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function currentDay(): Day | null {
    return days.find((d) => d.id === viewDay) || days[0] || null;
  }

  function render(): void {
    const day = currentDay();
    const latest = days[0];
    const idx = day ? days.indexOf(day) : -1;
    if (day) {
      const isToday = day.id === today();
      $("#dayEyebrow").innerHTML = `<b>01</b>${esc((isToday ? "Today" : "Briefing") + (day.covers ? ` · covers ${day.covers}` : ""))}`;
    } else {
      $("#dayEyebrow").innerHTML = `<b>01</b>Today`;
    }
    const older = idx >= 0 ? days[idx + 1] : null;
    const newer = idx > 0 ? days[idx - 1] : null;
    $<HTMLButtonElement>("#prevDay").disabled = !older;
    $("#prevDay").textContent = older ? `← ${dayName(older.id)}${openCount(older) ? ` · ${openCount(older)} left open` : ""}` : "← Previous";
    $<HTMLButtonElement>("#nextDay").disabled = !newer;
    $("#nextDay").textContent = newer ? `${dayName(newer.id)} →` : "Next →";

    const rows: string[] = [];
    const items = day ? day.items : [];
    let closed = 0;
    for (const it of items) {
      if (it.status) closed++;
      if (it.status && !showDone) continue;
      const key = `${day!.id}|${it.id}`;
      const url = it.url;
      const open = url ? ` <a class="src" href="${esc(url)}" data-act="mail" data-url="${esc(url)}" target="ms-mail" rel="noopener">open ↗</a>` : "";
      const head =
        `<div class="txt"><div class="t">${esc(it.title)} <span class="badge b-${esc(it.tag)}">${esc(it.tag || "Note")}</span><span class="src">${esc(it.source || "")}</span>${open}</div><div class="d">${esc(it.detail)}</div>` +
        (it.invite?.when ? `<div class="when">${esc(it.invite.when)}${it.invite.response ? ` · ${esc(RSVP_LABEL[it.invite.response] ?? it.invite.response)}` : ""}</div>` : "") +
        (it.invite?.clash && !it.status ? `<div class="clash">Clashes with ${esc(it.invite.clash)}</div>` : "") +
        (it.more ? (expanded.has(key) ? `<div class="more">${esc(it.more)}</div>` : "") + `<button class="link morebtn" data-act="more" data-key="${esc(key)}" aria-expanded="${expanded.has(key)}">${expanded.has(key) ? "Show less" : "Show more"}</button>` : "") +
        `</div>`;
      const attrs = ` data-day="${esc(day!.id)}" data-id="${esc(it.id)}"`;
      const archivable = !!(it.threadIds?.length || it.messageIds?.length);
      const canRsvp = !!it.invite && !it.invite.response;
      const pendingLabel: Record<string, string> = { archive: "Archiving…", undoArchive: "Undoing…", accepted: "Accepting…", tentative: "Responding…", declined: "Declining…" };
      const acts = it.pending
        ? `<div class="acts" style="align-items:center"><span class="done-tag">${esc(pendingLabel[it.pending] ?? "Working…")}</span></div>`
        : it.status
          ? `<div class="acts" style="align-items:center"><span class="done-tag">${esc(LABEL[it.status] || it.status)}</span><button class="link" data-act="undo"${attrs}>Undo</button></div>`
          : `<div class="acts">` +
            (canRsvp
              ? `<button class="pill sm" data-act="rsvp" data-response="accepted"${attrs}>Accept</button><button class="pill sm" data-act="rsvp" data-response="tentative"${attrs}>Maybe</button><button class="pill sm" data-act="rsvp" data-response="declined"${attrs}>Decline</button>`
              : "") +
            (archivable ? `<button class="pill sm" data-act="archive"${attrs}>Archive</button>` : "") +
            `<button class="pill sm" data-act="done"${attrs}>✓ Done</button><button class="pill sm" data-act="move"${attrs}>→ To-do</button></div>`;
      rows.push(`<div class="item${it.status ? " closed" : ""}">${head}${acts}</div>`);
    }
    const left = items.length - closed;
    $("#briefSub").textContent = day ? `${left} left to deal with` : "";
    $("#toggleBrief").textContent = showDone ? "Hide completed" : `Show completed (${closed})`;
    if (!rows.length) rows.push(`<p class="empty">${!day ? "No briefing yet. It arrives on weekday mornings." : "All clear. Nothing left in this briefing."}</p>`);
    $("#briefList").innerHTML = rows.join("");
  }

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (b) {
      const a = b.dataset.act;
      if (a === "more") {
        const key = b.dataset.key!;
        if (expanded.has(key)) expanded.delete(key);
        else expanded.add(key);
        render();
      } else if (a === "mail") {
        e.preventDefault();
        await openMailLink(b.dataset.url!);
      } else if (a === "done") await setItemStatus(b.dataset.day!, b.dataset.id!, "done");
      else if (a === "move") {
        const day = days.find((d) => d.id === b.dataset.day);
        const it = day?.items.find((i) => i.id === b.dataset.id);
        if (it) {
          const tagIds = matchCompanyTags(tags, `${it.title} ${it.detail}`);
          await addTodo(it.title, { note: "from briefing", fromItem: `${day!.id}/${it.id}`, ...(tagIds.length ? { tags: tagIds } : {}) });
          await setItemStatus(day!.id, it.id, "moved");
        }
      } else if (a === "archive" || a === "undo" || a === "rsvp") {
        const day = days.find((d) => d.id === b.dataset.day);
        const it = day?.items.find((i) => i.id === b.dataset.id);
        if (!day || !it) return;
        if (a === "archive") await archiveItem(day.id, it, false);
        else if (a === "rsvp") await respondInvite(day.id, it, b.dataset.response as "accepted" | "tentative" | "declined");
        else if (it.status === "archived") await archiveItem(day.id, it, true);
        else await setItemStatus(day.id, it.id, "");
      }
      return;
    }
    if ((e.target as HTMLElement).id === "prevDay") {
      const day = currentDay();
      const idx = day ? days.indexOf(day) : -1;
      if (days[idx + 1]) {
        viewDay = days[idx + 1]!.id;
        render();
      }
    } else if ((e.target as HTMLElement).id === "nextDay") {
      const day = currentDay();
      const idx = day ? days.indexOf(day) : -1;
      if (idx > 0) {
        viewDay = days[idx - 1]!.id;
        render();
      }
    } else if ((e.target as HTMLElement).id === "toggleBrief") {
      showDone = !showDone;
      render();
    }
  };
  root.addEventListener("click", onClick);

  let retriedOnMount = false;
  const stopDays = watchDays((d) => {
    days = d;
    render();
    if (!retriedOnMount) {
      retriedOnMount = true;
      void retryPending(days);
    }
  });
  const onOnline = () => void retryPending(days);
  window.addEventListener("online", onOnline);
  const stopTags = watchTags((t) => (tags = t));

  return () => {
    stopDays();
    window.removeEventListener("online", onOnline);
    stopTags();
    root.removeEventListener("click", onClick);
  };
}
