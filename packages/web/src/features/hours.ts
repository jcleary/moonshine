// Hours ledger (private/legacy/index.html renderHours and friends, lines
// ~1423-1565). Reads worklog/{id} directly instead of the old Work Log MCP
// connector — see features/hours/shared.ts. Invoicing (FreeAgent via
// Composio) is phase 4 and stays a placeholder here.
import { esc } from "../shared/esc.js";
import { toast } from "../shared/toast.js";
import { coById, type Company, watchCompanies } from "./timer/shared.js";
import {
  addEntry,
  addMin,
  amount,
  deleteEntry,
  downloadCsv,
  fmtDate,
  hhmm,
  isoOf,
  money,
  MONTHS,
  nowHM,
  parseIso,
  periods,
  toCsv,
  updateEntry,
  watchWorklog,
  type WorklogEntry,
} from "./hours/shared.js";
import { today } from "../shared/date.js";

export function renderHours(root: HTMLElement): () => void {
  let entries: WorklogEntry[] = [];
  let companies: Company[] = [];
  let year = new Date().getFullYear();
  let month = new Date().getMonth();
  let companyFilter = "all";
  let day: string | null = null;
  let editingId: string | null = null;

  root.innerHTML = `
    <main class="wrap">
      <div class="dayhead">
        <div><div class="eyebrow"><b>05</b>Hours</div><h1>Hours <em>logged.</em></h1></div>
        <div class="row hfilters">
          <label class="eyebrow" for="hPeriod">Month</label><select class="f" id="hPeriod"></select>
          <label class="eyebrow" for="hCompany">Company</label><select class="f" id="hCompany"></select>
          <button class="pill sm" id="hExport">Export CSV</button>
        </div>
      </div>
      <div class="hstats" id="hStats"></div>
      <div class="hgrid">
        <section class="card white" aria-labelledby="hCalTitle">
          <div class="chead"><h2 id="hCalTitle"></h2><span class="small" style="color:var(--ink3)">Click a day to see its entries</span></div>
          <div class="hcal hcalhead" id="hCalHead" aria-hidden="true"></div>
          <div class="hcal" id="hCal"></div>
          <div class="hlegend"><span><i class="lg-w"></i>Logged</span><span><i class="lg-m"></i>Weekday, nothing logged</span><span><i class="lg-e"></i>Weekend</span></div>
        </section>
        <section class="card cream" aria-labelledby="hFormTitle">
          <div class="chead"><h2 id="hFormTitle">Log time</h2></div>
          <form class="hform" id="hForm">
            <div class="hf"><label class="eyebrow" for="hfCompany">Company</label><select class="f" id="hfCompany"></select></div>
            <div class="hf"><label class="eyebrow" for="hfDate">Date</label><input class="f" type="date" id="hfDate" required></div>
            <div class="hf"><label class="eyebrow" for="hfDur">Duration</label>
              <select class="f" id="hfDur"><option value="10">10 min</option><option value="15">15 min</option><option value="20">20 min</option><option value="30">30 min</option><option value="45">45 min</option><option value="60" selected>1 hr</option><option value="other">Other…</option></select>
              <input class="f" type="time" id="hfDurOther" value="01:00" aria-label="Duration (hours:minutes)" hidden></div>
            <div class="hf"><label class="eyebrow" for="hfStart">Start</label><input class="f" type="time" id="hfStart"></div>
            <div class="hf"><label class="eyebrow" for="hfEnd">End</label><input class="f" type="time" id="hfEnd" readonly tabindex="-1" aria-readonly="true"></div>
            <div class="hf"><label class="eyebrow" for="hfNotes">Notes</label><input class="f" type="text" id="hfNotes" placeholder="Optional" maxlength="1000"></div>
            <div class="hf wide"><button class="pill dark" type="submit" id="hfAdd">Add entry</button><span class="warn-t" id="hfMsg" role="status"></span></div>
          </form>
        </section>
      </div>
      <section class="card white" aria-labelledby="hEntTitle">
        <div class="chead"><h2 id="hEntTitle">Entries</h2><span class="sub" id="hEntSub"></span></div>
        <div class="scroll"><table class="htable">
          <thead><tr><th>Date</th><th>Company</th><th>Start</th><th>End</th><th class="r">Hours</th><th>Notes</th><th><span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Actions</span></th></tr></thead>
          <tbody id="hRows"></tbody>
        </table></div>
      </section>
      <section class="card cream" aria-labelledby="iTitle">
        <div class="chead"><h2 id="iTitle">Invoices</h2></div>
        <p class="empty">FreeAgent invoicing isn't connected yet (phase 4). Hours stay here, as drafts, until then.</p>
      </section>
    </main>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function hCompanies(): Company[] {
    const by = new Map<string, Company>();
    for (const c of companies) by.set(c.id, c);
    for (const e of entries) if (!by.has(e.companyId)) by.set(e.companyId, { id: e.companyId, name: e.company, hourlyRate: null });
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
  const hMatch = (e: WorklogEntry) => companyFilter === "all" || e.companyId === companyFilter;

  function hDurMin(): number | null {
    const v = $<HTMLSelectElement>("#hfDur").value;
    if (v !== "other") return Number(v);
    const o = $<HTMLInputElement>("#hfDurOther").value;
    if (!o) return null;
    const [a, b] = o.split(":").map(Number);
    return a! * 60 + b!;
  }
  function hDefaults(): void {
    const dur = hDurMin();
    if (!dur || dur <= 0) return;
    if ($<HTMLInputElement>("#hfDate").value === today()) {
      $<HTMLInputElement>("#hfEnd").value = nowHM();
      $<HTMLInputElement>("#hfStart").value = addMin(nowHM(), -dur);
    } else {
      $<HTMLInputElement>("#hfStart").value = "09:00";
      $<HTMLInputElement>("#hfEnd").value = addMin("09:00", dur);
    }
  }
  function hRecalcEnd(): void {
    const dur = hDurMin();
    const st = $<HTMLInputElement>("#hfStart").value;
    $<HTMLInputElement>("#hfEnd").value = st && dur && dur > 0 ? addMin(st, dur) : "";
  }

  function hRow(e: WorklogEntry): string {
    if (editingId === e.id) {
      return (
        `<tr data-id="${esc(e.id)}" class="editing"><td><input class="f" type="date" data-f="date" aria-label="Date" value="${esc(e.date)}"></td>` +
        `<td><select class="f" data-f="companyId" aria-label="Company">${hCompanies()
          .map((c) => `<option value="${esc(c.id)}"${c.id === e.companyId ? " selected" : ""}>${esc(c.name)}</option>`)
          .join("")}</select></td>` +
        `<td><input class="f" type="time" data-f="start" aria-label="Start" value="${esc(e.start || "")}"></td>` +
        `<td><input class="f" type="time" data-f="end" aria-label="End" value="${esc(e.end || "")}"></td>` +
        `<td><input class="f" type="number" step="0.25" min="0" data-f="hours" aria-label="Hours" value="${esc(String(e.hours))}" style="width:80px"></td>` +
        `<td><input class="f" type="text" data-f="notes" aria-label="Notes" value="${esc(e.notes || "")}"></td>` +
        `<td><div class="acts"><button class="pill sm dark" data-act="hsave" data-id="${esc(e.id)}">Save</button><button class="pill sm" data-act="hcancel">Cancel</button></div></td></tr>`
      );
    }
    const acts = `<div class="acts"><button class="pill sm" data-act="hedit" data-id="${esc(e.id)}">Edit</button><button class="pill sm" data-act="hdel" data-id="${esc(e.id)}">Delete</button></div>`;
    return (
      `<tr data-id="${esc(e.id)}"><td class="hd">${esc(fmtDate(e.date))}${e.start ? `<span class="mt mono">${esc(e.start + (e.end ? `–${e.end}` : ""))}</span>` : ""}</td>` +
      `<td class="hco"><span class="badge">${esc(e.company)}</span></td><td class="mono hst">${esc(e.start || "—")}</td><td class="mono hst">${esc(e.end || "—")}</td>` +
      `<td class="hh">${hhmm(e.hours)}</td><td class="notes${e.notes ? "" : " none"}" title="${esc(e.notes || "")}">${esc(e.notes || "—")}</td><td>${acts}</td></tr>`
    );
  }

  function render(): void {
    const cos = hCompanies();
    const ids = cos.map((c) => c.id);
    if (companyFilter !== "all" && !ids.includes(companyFilter)) companyFilter = "all";
    const opt = (c: Company) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`;
    const fc = $<HTMLSelectElement>("#hfCompany").value;
    $<HTMLSelectElement>("#hfCompany").innerHTML = cos.map(opt).join("");
    if (ids.includes(fc)) $<HTMLSelectElement>("#hfCompany").value = fc;
    $<HTMLSelectElement>("#hCompany").innerHTML = `<option value="all">All companies</option>${cos.map(opt).join("")}`;
    $<HTMLSelectElement>("#hCompany").value = companyFilter;

    const per = periods(entries);
    if (!per.some(([y, m]) => y === year && m === month)) {
      year = new Date().getFullYear();
      month = new Date().getMonth();
    }
    $<HTMLSelectElement>("#hPeriod").innerHTML = per.map(([y, m]) => `<option value="${y}-${m}">${MONTHS[m]} ${y}</option>`).join("");
    $<HTMLSelectElement>("#hPeriod").value = `${year}-${month}`;

    const coLabel = companyFilter === "all" ? "All companies" : (cos.find((c) => c.id === companyFilter)?.name ?? "");

    let monthHours = 0;
    let monthAmt = 0;
    let all = 0;
    let last: string | null = null;
    for (const e of entries.filter(hMatch)) {
      all += e.hours;
      const d = parseIso(e.date);
      if (d.getFullYear() === year && d.getMonth() === month) {
        monthHours += e.hours;
        monthAmt += amount(e);
      }
      if (!last || e.date > last) last = e.date;
    }
    let since = "—";
    if (last) {
      const diff = Math.round((parseIso(today()).getTime() - parseIso(last).getTime()) / 86400000);
      since = diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : `${diff} days ago`;
    }
    const stat = (cls: string, l: string, v: string, sub: string) => `<div class="hstat${cls}"><div class="eyebrow">${esc(l)}</div><div class="v">${esc(v)}</div><div class="s">${esc(sub)}</div></div>`;
    $("#hStats").innerHTML =
      stat(" first", `${MONTHS[month]} ${year}`, hhmm(monthHours), `${coLabel} · ${money(monthAmt)}`) + stat("", "Last logged", since, last ? fmtDate(last) : "No entries yet") + stat("", "All time", hhmm(all), coLabel);

    $("#hCalTitle").textContent = `${MONTHS[month]} ${year}`;
    $("#hCalHead").innerHTML = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", "Week"].map((d) => `<span>${d}</span>`).join("");
    const first = new Date(year, month, 1);
    const lead = (first.getDay() + 6) % 7;
    const start = new Date(year, month, 1 - lead);
    const weeks = Math.ceil((lead + new Date(year, month + 1, 0).getDate()) / 7);
    const t = today();
    const byDay = new Map<string, [number, number]>();
    for (const e of entries.filter(hMatch)) {
      const b = byDay.get(e.date) ?? [0, 0];
      b[0] += e.hours;
      b[1] += amount(e);
      byDay.set(e.date, b);
    }
    let html = "";
    for (let w = 0; w < weeks; w++) {
      let wh = 0;
      let wa = 0;
      for (let i = 0; i < 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + i);
        const iso = isoOf(d.getFullYear(), d.getMonth(), d.getDate());
        const [h, a] = byDay.get(iso) ?? [0, 0];
        wh += h;
        wa += a;
        const we = d.getDay() === 0 || d.getDay() === 6;
        const cls = `cday${d.getMonth() !== month ? " pad" : ""}${we ? " weekend" : h > 0 ? " worked" : iso <= t ? " missed" : " future"}${iso === day ? " sel" : ""}${iso === t ? " today" : ""}`;
        html += `<button class="${cls}" data-act="hday" data-iso="${iso}" aria-pressed="${iso === day}" aria-label="${esc(fmtDate(iso) + (h > 0 ? `, ${hhmm(h)} logged` : ""))}"><span class="n">${d.getDate()}</span><span class="h">${h > 0 ? hhmm(h) : ""}</span></button>`;
      }
      html += wh > 0 ? `<div class="hwk"><i>Week ${w + 1}</i><b>${hhmm(wh)}</b><span>${money(wa)}</span></div>` : `<div class="hwk empty"></div>`;
    }
    $("#hCal").innerHTML = html;

    const label = day
      ? (() => {
          const d = parseIso(day!);
          return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
        })()
      : `${MONTHS[month]} ${year}`;
    $("#hEntSub").innerHTML = esc(`Showing ${label}${companyFilter !== "all" ? ` for ${coLabel}` : ""}`) + (day ? ` <button class="link" data-act="hclearday" style="font-size:13px">Clear date</button>` : "");

    const rows = entries
      .filter((e) => hMatch(e) && (day ? e.date === day : (() => { const d = parseIso(e.date); return d.getFullYear() === year && d.getMonth() === month; })()))
      .sort((a, b) => (b.date + (b.start || "")).localeCompare(a.date + (a.start || "")));
    $("#hRows").innerHTML = rows.length ? rows.map(hRow).join("") : `<tr><td colspan="7" class="empty">${entries.length ? `No entries for ${esc(label)}${companyFilter !== "all" ? ` for ${esc(coLabel)}` : ""}.` : "No entries yet. Log your first one above."}</td></tr>`;
  }

  const onSubmit = async (e: Event) => {
    if ((e.target as HTMLElement).id !== "hForm") return;
    e.preventDefault();
    const msg = $("#hfMsg");
    msg.textContent = "";
    const co = hCompanies().find((c) => c.id === $<HTMLSelectElement>("#hfCompany").value);
    const date = $<HTMLInputElement>("#hfDate").value;
    const dur = hDurMin();
    const st = $<HTMLInputElement>("#hfStart").value;
    const notes = $<HTMLInputElement>("#hfNotes").value.trim();
    if (!co) return void (msg.textContent = "Pick a company.");
    if (!date) return void (msg.textContent = "Pick a date.");
    if (!dur || dur <= 0) return void (msg.textContent = "Pick a duration.");
    if (!st) return void (msg.textContent = "Pick a start time.");
    const end = addMin(st, dur);
    const hours = Math.round((dur / 60) * 100) / 100;
    const full = coById(companies, co.id);
    await addEntry({ date, companyId: co.id, company: co.name, start: st, end, hours, notes, hourlyRate: full?.hourlyRate ?? null });
    $<HTMLSelectElement>("#hfDur").value = "60";
    $<HTMLInputElement>("#hfDurOther").hidden = true;
    $<HTMLInputElement>("#hfDurOther").value = "01:00";
    $<HTMLInputElement>("#hfNotes").value = "";
    hDefaults();
    toast(`Logged ${hhmm(hours)} for ${co.name} on ${fmtDate(date)}.`);
  };

  const onChange = (e: Event) => {
    const el = e.target as HTMLElement;
    if (el.id === "hfDur") {
      $<HTMLInputElement>("#hfDurOther").hidden = $<HTMLSelectElement>("#hfDur").value !== "other";
      hDefaults();
    } else if (el.id === "hfDurOther" || el.id === "hfDate") hDefaults();
    else if (el.id === "hfStart") hRecalcEnd();
    else if (el.id === "hPeriod") {
      const [y, m] = $<HTMLSelectElement>("#hPeriod").value.split("-").map(Number);
      year = y!;
      month = m!;
      day = null;
      render();
    } else if (el.id === "hCompany") {
      companyFilter = $<HTMLSelectElement>("#hCompany").value;
      render();
    }
  };

  const onClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act]");
    if (!b) return;
    const a = b.dataset.act;
    if (a === "hday") {
      day = day === b.dataset.iso ? null : (b.dataset.iso ?? null);
      if (day) {
        $<HTMLInputElement>("#hfDate").value = day;
        hDefaults();
      }
      render();
    } else if (a === "hclearday") {
      day = null;
      render();
    } else if (a === "hedit") {
      editingId = b.dataset.id!;
      render();
    } else if (a === "hcancel") {
      editingId = null;
      render();
    } else if (a === "hsave") {
      const tr = root.querySelector(`tr[data-id="${CSS.escape(b.dataset.id!)}"]`)!;
      const f: Record<string, string> = {};
      tr.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-f]").forEach((el) => (f[el.dataset.f!] = el.value));
      const co = hCompanies().find((c) => c.id === f.companyId);
      if (!co) return toast("Pick a company.");
      await updateEntry(b.dataset.id!, { date: f.date, companyId: co.id, company: co.name, start: f.start, end: f.end, hours: Number(f.hours) || 0, notes: f.notes });
      editingId = null;
      render();
    } else if (a === "hdel") {
      if (b.dataset.confirm !== "1") {
        b.dataset.confirm = "1";
        b.textContent = "Confirm?";
        b.classList.add("danger");
        return;
      }
      await deleteEntry(b.dataset.id!);
    }
  };

  $("#hExport").addEventListener("click", () => {
    const rows = entries.filter((e) => hMatch(e) && (() => { const d = parseIso(e.date); return d.getFullYear() === year && d.getMonth() === month; })());
    const coName = companyFilter === "all" ? "all" : (hCompanies().find((c) => c.id === companyFilter)?.name ?? "company");
    downloadCsv(`hours_${coName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}_${year}-${String(month + 1).padStart(2, "0")}.csv`, toCsv(rows));
  });

  root.addEventListener("submit", (e) => void onSubmit(e));
  root.addEventListener("change", onChange);
  root.addEventListener("click", (e) => void onClick(e));

  $<HTMLInputElement>("#hfDate").value = today();
  hDefaults();

  const stopWorklog = watchWorklog((e) => {
    entries = e;
    if (!editingId) render();
  });
  const stopCompanies = watchCompanies((c) => {
    companies = c;
    render();
  });

  return () => {
    stopWorklog();
    stopCompanies();
  };
}
