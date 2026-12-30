// Today's time tracker card (private/legacy/index.html renderTimer, lines
// ~1136-1165, plus the review & commit overlay at ~1321-1355). Sleep/lock/
// idle auto-stop and the OS tray are Tauri-only (phase 3, DESKTOP.md) and
// are not ported here.
//
// The review overlay is appended to document.body, not left inside this
// card: CSS `color` inherits down the DOM tree regardless of `position:
// fixed`, so nesting it in the dark .timer card would paint its light .dlg
// dialog with the card's light-on-dark text colours.
import { esc } from "../shared/esc.js";
import { clockOf, hm, hms, round5, today } from "../shared/date.js";
import { toast } from "../shared/toast.js";
import {
  commitGroup,
  coById,
  type Company,
  groups,
  nudgeStart,
  running,
  type Session,
  startTimer,
  stopTimer,
  watchCompanies,
  watchSessions,
} from "./timer/shared.js";

export function renderTimer(root: HTMLElement, openTimes: () => void): () => void {
  let sessions: Session[] = [];
  let companies: Company[] = [];
  let pickedCompany: string | null = null;
  let reviewOpen = false;
  let reviewDate = today();
  const reviewErr = "";

  root.innerHTML = `
    <div class="clockrow">
      <div><div class="small" id="timerLabel">Pick a company and start</div><div class="clock" id="clock">0:00:00</div></div>
      <div class="nudge" id="nudge" role="group" aria-label="Adjust start time" hidden>
        <button data-act="nudge" data-min="5" aria-label="Add 5 minutes (started 5 minutes earlier)">+5m</button>
        <button data-act="nudge" data-min="15" aria-label="Add 15 minutes (started 15 minutes earlier)">+15m</button>
        <button data-act="nudge" data-min="-5" aria-label="Remove 5 minutes (started 5 minutes later)">−5m</button>
        <button data-act="nudge" data-min="-15" aria-label="Remove 15 minutes (started 15 minutes later)">−15m</button>
      </div>
      <button class="big" id="startStop">Start</button>
    </div>
    <div class="cos" id="cos" role="group" aria-label="Working for"></div>
    <div class="sess" id="sessList"></div>
    <div class="tfoot">
      <span class="mono" id="todayTotal">Total 0h 00m</span>
      <button class="pill inv" id="commitToday">Review &amp; commit →</button>
    </div>`;

  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.hidden = true;
  overlay.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="revTitle">
      <div class="eyebrow"><b>●</b>Review before committing</div>
      <h2 id="revTitle">Today's hours</h2>
      <p>Rounded to the nearest 5 minutes. Nothing is sent until you press Commit.</p>
      <div id="revBody" style="display:flex;flex-direction:column;gap:10px"></div>
      <div class="err" id="revErr"></div>
      <div class="row"><button class="pill dark" id="revCommit">Commit to Hours</button><button class="pill" id="revEdit">Edit times</button><button class="pill" id="revClose">Cancel</button></div>
    </div>`;
  document.body.appendChild(overlay);

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends HTMLElement>(sel: string) => overlay.querySelector<T>(sel)!;

  function render(): void {
    const r = running(sessions);
    const now = Date.now();
    if (!pickedCompany && companies.length) pickedCompany = (r && r.companyId) || companies[0]!.id;
    $("#cos").innerHTML = companies.length
      ? companies.map((c) => `<button class="co" data-act="pick" data-id="${esc(c.id)}" aria-pressed="${(r ? r.companyId : pickedCompany) === c.id}">${esc(c.name)}</button>`).join("")
      : `<span class="small">No companies yet — add one in Settings.</span>`;
    $("#clock").textContent = r ? hms(now - r.start) : "0:00:00";
    $("#clock").classList.toggle("on", !!r);
    $("#timerLabel").textContent = r ? `Working for ${r.company} since ${clockOf(r.start)}` : "Pick a company and start";
    $("#startStop").textContent = r ? "Stop" : "Start";
    $("#startStop").classList.toggle("stop", !!r);
    const nudgeEl = $("#nudge");
    nudgeEl.hidden = !r;
    if (r) {
      for (const b of nudgeEl.querySelectorAll<HTMLButtonElement>("button")) {
        const m = Number(b.dataset.min);
        b.disabled = m < 0 && now - r.start < (1 - m) * 60000;
      }
    }
    const t = today();
    const list = sessions.filter((s) => s.date === t).sort((a, b) => a.start - b.start);
    const unlogged = list.filter((s) => !s.logged);
    $("#sessList").innerHTML =
      `<span class="eyebrow">Today, not yet logged</span>` +
      (unlogged.length
        ? unlogged.map((s) => `<div class="srow"><span>${esc(s.company)} <span>· ${clockOf(s.start)}–${s.end ? clockOf(s.end) : "now"}</span></span><span class="mono">${hm((s.end || now) - s.start)}</span></div>`).join("")
        : `<span class="small">Nothing yet.</span>`);
    $("#todayTotal").textContent = `Total ${hm(unlogged.reduce((a, s) => a + ((s.end || now) - s.start), 0))}`;
    (root.querySelector<HTMLButtonElement>("#commitToday")!).disabled = !unlogged.some((s) => s.end);
  }

  function renderReview(): void {
    overlay.hidden = !reviewOpen;
    if (!reviewOpen) return;
    const gs = groups(sessions, reviewDate);
    const r = running(sessions);
    $$("#revErr").textContent = reviewErr || (r && r.date === reviewDate ? `The timer is still running for ${r.company}. That session will be left out until you stop it.` : "");
    $$("#revBody").innerHTML = gs.length
      ? gs
          .map((g) => {
            const min = round5(g.ms / 60000);
            return (
              `<div class="ccard"><div class="hd"><span>${esc(g.company)}</span><span class="mono">${hm(g.ms)} → ${hm(min * 60000)}</span></div>` +
              `<div class="small" style="color:var(--ink3)">${esc(g.sess.map((s) => `${clockOf(s.start)}–${clockOf(s.end!)}`).join(", "))}</div>` +
              `<label class="eyebrow" for="rn-${esc(g.companyId)}">Notes for Hours</label><textarea class="f" id="rn-${esc(g.companyId)}" data-co="${esc(g.companyId)}">${esc(g.notes.join("; "))}</textarea></div>`
            );
          })
          .join("")
      : `<p>Nothing left to commit for this day.</p>`;
    $$<HTMLButtonElement>("#revCommit").disabled = !gs.length;
  }

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (b) {
      const a = b.dataset.act;
      if (a === "pick") {
        const id = b.dataset.id!;
        const r = running(sessions);
        pickedCompany = id;
        if (r && r.companyId !== id) await startTimer(companies, sessions, id);
        render();
      } else if (a === "nudge") {
        const msg = await nudgeStart(sessions, Number(b.dataset.min));
        if (msg) toast(msg);
      }
      return;
    }
    const target = e.target as HTMLElement;
    if (target.id === "startStop") {
      const r = running(sessions);
      if (r) await stopTimer(r, Date.now(), "");
      else if (pickedCompany) await startTimer(companies, sessions, pickedCompany);
    } else if (target.id === "commitToday") {
      reviewDate = today();
      reviewOpen = true;
      renderReview();
    }
  };

  const onOverlayClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.id === "revClose") {
      reviewOpen = false;
      renderReview();
    } else if (target.id === "revEdit") {
      reviewOpen = false;
      renderReview();
      openTimes();
    } else if (target.id === "revCommit") {
      const gs = groups(sessions, reviewDate);
      const commitBtn = target as HTMLButtonElement;
      commitBtn.disabled = true;
      commitBtn.textContent = "Committing…";
      for (const g of gs) {
        const notes = overlay.querySelector<HTMLTextAreaElement>(`#rn-${CSS.escape(g.companyId)}`)?.value ?? "";
        await commitGroup(g, reviewDate, notes, coById(companies, g.companyId)?.hourlyRate ?? null);
      }
      commitBtn.textContent = "Commit to Hours";
      reviewOpen = false;
      renderReview();
      toast(`Logged ${gs.map((g) => `${g.company} ${hm(round5(g.ms / 60000) * 60000)}`).join(", ")} for today.`);
    }
  };

  root.addEventListener("click", onClick);
  overlay.addEventListener("click", onOverlayClick);

  const stopSessions = watchSessions((s) => {
    sessions = s;
    render();
    renderReview();
  });
  const stopCompanies = watchCompanies((c) => {
    companies = c;
    render();
  });
  const tick = setInterval(render, 1000);

  return () => {
    stopSessions();
    stopCompanies();
    clearInterval(tick);
    overlay.remove();
    root.removeEventListener("click", onClick);
  };
}
