// Hours ledger (private/legacy/index.html renderHours and friends, lines
// ~1423-1565), plus FreeAgent invoicing (lines ~1566-1747, phase 4): the
// shared business logic (which weeks are invoiced, client terms) lives in
// @moonshine/shared/freeagent so this uses exactly the same rules the
// Worker re-checks before it creates an invoice.
import { clientTerms, invoicedWeeks, lineAmount, mondayOf, wcLabel, weekRows as faWeekRows, type FaContact, type FaInvoice } from "@moonshine/shared";
import { esc } from "../shared/esc.js";
import { toast } from "../shared/toast.js";
import { contactForCompany, createInvoice, fetchContacts, fetchInvoices, loadFreeAgentSettings, type FreeAgentSettings } from "./hours/invoice.js";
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

  let faSettings: FreeAgentSettings | null = null;
  let invActive = false;
  let invContacts: FaContact[] | null = null;
  let invLoadingContacts = false;
  const invByCompany = new Map<string, { at: number; list: FaInvoice[] }>();
  const invLoadingCompany = new Set<string>();
  let invErr = "";
  let invClient = "";
  const invSel = new Map<string, Set<string>>();
  let invShowOld = false;
  let invBusy = false;
  let invDone: { html: string } | null = null;
  void loadFreeAgentSettings().then((s) => {
    faSettings = s;
    renderInvoices();
  });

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
        <div class="chead"><h2 id="iTitle">Invoices</h2><span class="sub" id="iSub" hidden>Draft invoices in FreeAgent, one line per week</span><button class="pill sm" id="iRefresh" data-act="irefresh" hidden>Refresh from FreeAgent</button></div>
        <p class="err" id="iBanner" hidden></p>
        <div class="iweeks">
          <div class="iidle" id="iIdle"><button class="pill dark" id="iLoad" data-act="iload">Load weeks to invoice</button><span class="small">Checks FreeAgent for what's already invoiced (last 12 months).</span></div>
          <div id="iHead" hidden>
            <div class="hf"><label class="eyebrow" for="iClient">Client</label><select class="f" id="iClient"></select></div>
            <p class="small" id="iTerms"></p>
          </div>
          <div id="iWeeks"></div>
          <div class="ifoot" id="iFoot" hidden><span class="mono" id="iSum"></span><button class="pill dark" id="iCreate" data-act="icreate" disabled>Create draft invoice</button></div>
        </div>
        <div class="idone" id="iDone" hidden></div>
        <div class="irecent" id="iRecent"></div>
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
    renderInvoices();
  }

  // ---------- FreeAgent invoicing (private/legacy/index.html's I object) ----------
  function invSinceIso(): string {
    const d = parseIso(today());
    d.setMonth(d.getMonth() - 12);
    return isoOf(d.getFullYear(), d.getMonth(), d.getDate());
  }
  function invSelFor(k: string): Set<string> {
    let s = invSel.get(k);
    if (!s) invSel.set(k, (s = new Set()));
    return s;
  }
  function invContactFor(co: Company): FaContact | null {
    if (!invContacts) return null;
    return contactForCompany(co.name, co.id, invContacts, faSettings?.clients ?? []);
  }

  async function loadInvoicingContacts(): Promise<void> {
    invLoadingContacts = true;
    try {
      invContacts = await fetchContacts();
      invErr = "";
    } catch (e) {
      invErr = e instanceof Error ? e.message : "Couldn't load FreeAgent contacts.";
    }
    invLoadingContacts = false;
    renderInvoices();
  }

  async function loadCompanyInvoices(co: Company, force: boolean): Promise<void> {
    const ct = invContactFor(co);
    if (!ct) return;
    const k = co.id;
    const cur = invByCompany.get(k);
    if (invLoadingCompany.has(k) || (!force && cur && Date.now() - cur.at < 60_000)) return;
    invLoadingCompany.add(k);
    renderInvoices();
    try {
      invByCompany.set(k, { at: Date.now(), list: await fetchInvoices(ct.url) });
      invErr = "";
    } catch (e) {
      invErr = e instanceof Error ? e.message : "Couldn't load FreeAgent invoices.";
    }
    invLoadingCompany.delete(k);
    renderInvoices();
  }

  function renderInvoices(): void {
    const cos = hCompanies();
    if (!invClient && cos.length) invClient = cos[0]!.id;
    $<HTMLSelectElement>("#iClient").innerHTML = cos.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
    $<HTMLSelectElement>("#iClient").value = invClient;
    const co = cos.find((c) => c.id === invClient);
    const k = invClient;
    $("#iBanner").hidden = !invErr;
    $("#iBanner").textContent = invErr;
    const ct = co ? invContactFor(co) : null;

    // Fetch whatever's missing once the client list can arrive after the tab opens.
    if (invActive && co && !invErr) {
      if (!invContacts && !invLoadingContacts) void loadInvoicingContacts();
      else if (ct && !invByCompany.has(k) && !invLoadingCompany.has(k)) void loadCompanyInvoices(co, false);
    }

    $("#iSub").hidden = $("#iRefresh").hidden = !invActive;
    $("#iIdle").hidden = invActive;
    $("#iHead").hidden = $("#iFoot").hidden = !invActive;
    if (!invActive) {
      $("#iWeeks").innerHTML = "";
      $("#iDone").hidden = true;
      $("#iRecent").innerHTML = "";
      return;
    }
    if (!co) {
      $("#iTerms").textContent = "";
      $("#iWeeks").innerHTML = "";
      $("#iSum").textContent = "";
      $<HTMLButtonElement>("#iCreate").disabled = true;
      return;
    }
    if (invContacts && !ct) {
      $("#iTerms").textContent = "";
      $("#iWeeks").innerHTML = `<p class="empty">No FreeAgent client matches "${esc(co.name)}". Add them as a contact in FreeAgent, or configure the mapping in Settings.</p>`;
      $("#iSum").textContent = "";
      $<HTMLButtonElement>("#iCreate").disabled = true;
      $("#iRecent").innerHTML = "";
      return;
    }
    const inv = invByCompany.get(k);
    if (!ct || !inv || !faSettings) {
      $("#iTerms").textContent = "";
      $("#iWeeks").innerHTML = `<p class="empty">${invErr ? "" : "Loading invoices from FreeAgent…"}</p>`;
      $("#iSum").textContent = "";
      $<HTMLButtonElement>("#iCreate").disabled = true;
      return;
    }

    const t = clientTerms(inv.list, coById(companies, k)?.hourlyRate ?? null, faSettings.invoiceDefaults);
    const done = invoicedWeeks(inv.list);
    const thisWeek = mondayOf(today());
    const person = [ct.first_name, ct.last_name].filter(Boolean).join(" ");
    $("#iTerms").textContent =
      `To ${ct.organisation_name || person}${person && ct.organisation_name ? ` (${person})` : ""} · £${t.price.toFixed(2)}/hr` +
      `${t.discountPercent ? ` less ${t.discountPercent}%` : ""} · ${t.paymentTermsDays} days${t.reference ? ` · as invoice ${t.reference}` : ""}`;

    const lastDone = [...done.keys()].sort().pop() ?? "";
    const open = faWeekRows(entries, k, invSinceIso()).filter((r) => !done.has(r.week));
    const recent = open.filter((r) => !lastDone || r.week > lastDone);
    const older = open.filter((r) => lastDone && r.week < lastDone);
    const sel = invSelFor(k);
    for (const w of [...sel]) if (!open.some((r) => r.week === w)) sel.delete(w);

    const row = (r: { week: string; minutes: number }) => {
      const cur = r.week === thisWeek;
      const net = lineAmount(r.minutes, t);
      return (
        `<label class="iwk${cur ? " cur" : ""}"><input type="checkbox" data-act="iweek" data-week="${r.week}"${sel.has(r.week) ? " checked" : ""}>` +
        `<span class="wl">w/c ${esc(fmtDate(r.week))}${cur ? "<small>this week, still in progress</small>" : ""}</span><span class="wh">${hhmm(r.minutes / 60)}</span><span class="wa">${money(net)}</span></label>`
      );
    };
    let html = recent.map(row).join("") || `<p class="empty">Every week with hours for ${esc(co.name)} has been invoiced${lastDone ? ` (latest: w/c ${esc(fmtDate(lastDone))})` : ""}.</p>`;
    if (older.length) {
      html += invShowOld
        ? `<div class="imore"><span class="eyebrow">Earlier weeks not on any invoice</span></div>${older
            .slice()
            .reverse()
            .map(row)
            .join("")}<div class="imore"><button class="link" data-act="iold">Hide earlier weeks</button></div>`
        : `<div class="imore"><button class="link" data-act="iold">Show ${older.length} earlier week${older.length > 1 ? "s" : ""} not on any invoice</button></div>`;
    }
    if (recent.filter((r) => r.week !== thisWeek).length > 1) html += `<div class="imore"><button class="link" data-act="iall">Select all finished weeks</button><button class="link" data-act="inone">Clear</button></div>`;
    $("#iWeeks").innerHTML = html;

    const picked = open.filter((r) => sel.has(r.week));
    const net = picked.reduce((a, r) => a + lineAmount(r.minutes, t), 0);
    $("#iSum").textContent = picked.length ? `${picked.length} week${picked.length > 1 ? "s" : ""} · ${hhmm(picked.reduce((a, r) => a + r.minutes, 0) / 60)} · ${money(net)}` : "";
    $<HTMLButtonElement>("#iCreate").disabled = invBusy || !picked.length || !t.price;
    $<HTMLButtonElement>("#iCreate").textContent = invBusy ? "Creating…" : "Create draft invoice";

    const recentList = inv.list.slice(0, 4);
    $("#iRecent").innerHTML = recentList.length
      ? `<h3>Recent invoices</h3>${recentList
          .map((v) => {
            const id = /\/invoices\/(\d+)/.exec(v.url ?? "")?.[1] ?? "";
            return `<div class="irow"><a class="ref" href="${esc(`https://${faSettings!.subdomain}.freeagent.com/invoices/${id}`)}" target="_blank" rel="noopener">${esc(v.reference || "")}</a><span>${esc(fmtDate(v.dated_on ?? ""))}</span><span class="st">${esc(v.status || "")}</span><span class="amt">${money(Number(v.total_value || 0))}</span></div>`;
          })
          .join("")}`
      : "";

    $("#iDone").hidden = !invDone;
    if (invDone) $("#iDone").innerHTML = invDone.html;
  }

  async function onCreateInvoice(): Promise<void> {
    const k = invClient;
    const co = hCompanies().find((c) => c.id === k);
    if (!co || invBusy) return;
    const ct = invContactFor(co);
    if (!ct || !faSettings) return;
    invBusy = true;
    invDone = null;
    renderInvoices();
    try {
      const inv = invByCompany.get(k)?.list ?? [];
      const t = clientTerms(inv, coById(companies, k)?.hourlyRate ?? null, faSettings.invoiceDefaults);
      const done = invoicedWeeks(inv);
      const sel = invSelFor(k);
      const weeks = faWeekRows(entries, k, invSinceIso()).filter((r) => sel.has(r.week) && !done.has(r.week));
      if (!weeks.length) throw new Error("Those weeks are already on an invoice in FreeAgent.");
      const result = await createInvoice({
        contactUrl: ct.url,
        weeks: weeks.map((r) => ({ week: r.week, label: wcLabel(r.week, faSettings!.invoiceDefaults.itemDescription), minutes: r.minutes })),
        price: t.price,
        discountPercent: t.discountPercent,
        paymentTermsDays: t.paymentTermsDays,
        comments: t.comments,
        bankAccount: t.bankAccount || undefined,
        reminders: t.reminders,
      });
      for (const w of weeks) sel.delete(w.week);
      await loadCompanyInvoices(co, true);
      invDone = {
        html: `Draft invoice <b>${esc(result.reference)}</b> created for ${esc(ct.organisation_name || co.name)}: ${weeks.length} week${weeks.length > 1 ? "s" : ""}, ${money(result.total)}. <a href="${esc(result.url)}" target="_blank" rel="noopener">Open in FreeAgent ↗</a>${esc(result.note || "")}`,
      };
    } catch (e) {
      invErr = e instanceof Error ? e.message : "Couldn't create the invoice.";
      await loadCompanyInvoices(co, true);
    }
    invBusy = false;
    renderInvoices();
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
    } else if (el.id === "iClient") {
      invClient = $<HTMLSelectElement>("#iClient").value;
      invDone = null;
      invErr = "";
      renderInvoices();
    } else if ((el as HTMLInputElement).dataset.act === "iweek") {
      const input = el as HTMLInputElement;
      const sel = invSelFor(invClient);
      if (input.checked) sel.add(input.dataset.week!);
      else sel.delete(input.dataset.week!);
      renderInvoices();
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
    } else if (a === "iload") {
      invActive = true;
      renderInvoices();
    } else if (a === "irefresh") {
      invContacts = null;
      invByCompany.clear();
      invErr = "";
      renderInvoices();
    } else if (a === "iold") {
      invShowOld = !invShowOld;
      renderInvoices();
    } else if (a === "iall") {
      const co = hCompanies().find((c) => c.id === invClient);
      const inv = invByCompany.get(invClient)?.list ?? [];
      const done = invoicedWeeks(inv);
      const thisWeek = mondayOf(today());
      const lastDone = [...done.keys()].sort().pop() ?? "";
      const sel = invSelFor(invClient);
      if (co) for (const r of faWeekRows(entries, invClient, invSinceIso())) if (!done.has(r.week) && r.week !== thisWeek && (!lastDone || r.week > lastDone)) sel.add(r.week);
      renderInvoices();
    } else if (a === "inone") {
      invSelFor(invClient).clear();
      renderInvoices();
    } else if (a === "icreate") {
      await onCreateInvoice();
    }
  };

  $("#hExport").addEventListener("click", () => {
    const rows = entries.filter((e) => hMatch(e) && (() => { const d = parseIso(e.date); return d.getFullYear() === year && d.getMonth() === month; })());
    const coName = companyFilter === "all" ? "all" : (hCompanies().find((c) => c.id === companyFilter)?.name ?? "company");
    downloadCsv(`hours_${coName.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}_${year}-${String(month + 1).padStart(2, "0")}.csv`, toCsv(rows));
  });

  root.addEventListener("submit", onSubmit);
  root.addEventListener("change", onChange);
  root.addEventListener("click", onClick);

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
    root.removeEventListener("submit", onSubmit);
    root.removeEventListener("change", onChange);
    root.removeEventListener("click", onClick);
  };
}
