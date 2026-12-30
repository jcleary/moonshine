// Edit times page (private/legacy/index.html renderTimes, lines ~1273-1310).
// "Fix a start you forgot, trim a session, or add one after the fact."
import { esc } from "../shared/esc.js";
import { clockOf, hm, round5, today } from "../shared/date.js";
import { toast } from "../shared/toast.js";
import { db } from "../store/localdb.js";
import { addSession, type Company, type Session, editSession, watchCompanies, watchSessions } from "./timer/shared.js";

export function renderTimes(root: HTMLElement, backToToday: () => void): () => void {
  let sessions: Session[] = [];
  let companies: Company[] = [];
  let date = today();

  root.innerHTML = `
    <main class="wrap">
      <button class="link" id="backToday" style="align-self:flex-start">← Back to today</button>
      <div>
        <div class="eyebrow"><b>03</b>Time tracker</div>
        <h1>Edit <em>times.</em></h1>
        <p style="margin:8px 0 0;color:var(--ink3);max-width:68ch">Fix a start you forgot, trim a session, or add one after the fact. Logged sessions are locked.</p>
      </div>
      <div class="row"><label for="timesDate" class="eyebrow">Day</label><input type="date" class="f" id="timesDate" value="${esc(date)}"></div>
      <div class="scroll"><table>
        <thead><tr><th>Company</th><th>Start</th><th>End</th><th>Note</th><th class="r">Length</th><th><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Actions</span></th></tr></thead>
        <tbody id="timesBody"></tbody>
      </table></div>
      <div class="row" style="justify-content:space-between">
        <button class="pill" id="addSession">+ Add a session I forgot to time</button>
        <span class="mono" id="timesTotals" style="color:var(--ink3);font-size:14px"></span>
      </div>
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function render(): void {
    const list = sessions.filter((s) => s.date === date).sort((a, b) => a.start - b.start);
    const opts = (id: string) => companies.map((c) => `<option value="${esc(c.id)}"${c.id === id ? " selected" : ""}>${esc(c.name)}</option>`).join("");
    $("#timesBody").innerHTML =
      list
        .map((s) => {
          const lock = s.logged ? " disabled" : "";
          const a = ` data-id="${esc(s.id)}"`;
          return (
            `<tr><td><select class="f" aria-label="Company" data-f="company"${a}${lock}>${opts(s.companyId)}</select></td>` +
            `<td><input type="time" class="f" aria-label="Start" data-f="start" value="${clockOf(s.start)}"${a}${lock}></td>` +
            `<td>${s.end ? `<input type="time" class="f" aria-label="End" data-f="end" value="${clockOf(s.end)}"${a}${lock}>` : `<span class="mono">running</span>`}</td>` +
            `<td><input class="f wide" aria-label="Note" placeholder="What you worked on" data-f="note" value="${esc(s.note)}"${a}${lock}></td>` +
            `<td class="r mono">${hm((s.end || Date.now()) - s.start)}</td>` +
            `<td class="r">${s.logged ? `<span class="done-tag">logged</span>` : `<button class="link" style="color:var(--coraldeep)" data-act="sdel"${a}>Delete</button>`}</td></tr>`
          );
        })
        .join("") || `<tr><td colspan="6" class="empty">No sessions on this day.</td></tr>`;
    const by: Record<string, number> = {};
    for (const s of list.filter((x) => !x.logged)) by[s.company] = (by[s.company] ?? 0) + ((s.end || Date.now()) - s.start);
    $("#timesTotals").textContent = Object.entries(by)
      .map(([c, ms]) => `${c} ${hm(ms)} → ${hm(round5(ms / 60000) * 60000)}`)
      .join(" · ");
  }

  const onChange = async (e: Event) => {
    const el = e.target as HTMLElement & { dataset: DOMStringMap; value: string };
    if (el.id === "timesDate") {
      date = (el as HTMLInputElement).value || today();
      render();
      return;
    }
    if (el.dataset.f) {
      const msg = await editSession(companies, sessions, el.dataset.id!, el.dataset.f, el.value);
      if (msg) {
        toast(msg);
        render();
      }
    }
  };

  const onClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.id === "backToday") backToToday();
    else if (target.id === "addSession") await addSession(companies, date, companies[0]?.id ?? "");
    else if (target.dataset.act === "sdel") await db.doc(`sessions/${target.dataset.id}`).delete();
  };

  root.addEventListener("change", onChange);
  root.addEventListener("click", onClick);

  const stopSessions = watchSessions((s) => {
    sessions = s;
    render();
  });
  const stopCompanies = watchCompanies((c) => {
    companies = c;
    render();
  });

  return () => {
    stopSessions();
    stopCompanies();
    root.removeEventListener("change", onChange);
    root.removeEventListener("click", onClick);
  };
}
