// New in Moonshine (CONFIG.md "Add a Settings screen to edit config"). Edits
// `settings/config` as JSON, validated against the same zod schema the
// Worker and import script use, before it's written and synced.
//
// Also manages companies/{id} (name + hourly rate): nothing else creates
// them now that Work Log is retired as a separate connector (PLAN.md open
// decision 1), so this is the only place to add one.
import { isTauri } from "@tauri-apps/api/core";
import { parseConfig } from "@moonshine/shared";
import { addCompany, type Company, deleteCompany, updateCompany, watchCompanies } from "./timer/shared.js";
import { esc } from "../shared/esc.js";
import { db } from "../store/localdb.js";

export async function renderSettings(root: HTMLElement): Promise<() => void> {
  const snap = await db.doc("settings/config").get();
  const current = snap.exists ? snap.data() : {};
  let companies: Company[] = [];
  const desktop = isTauri();
  const autostart = desktop ? await import("@tauri-apps/plugin-autostart") : null;
  const autostartOn = autostart ? await autostart.isEnabled() : false;

  root.innerHTML = `
    <div class="wrap">
      <section class="card white" style="max-width:720px;margin:24px auto">
        <h2>Settings</h2>
        <p style="color:var(--ink3)">Your configuration (CONFIG.md): accounts, owner, FreeAgent, invoice defaults. Synced like any other document.</p>
        <textarea class="f wide" id="configJson" style="min-height:420px;font-family:'DM Mono',monospace;font-size:13px;margin-top:12px">${esc(JSON.stringify(current, null, 2))}</textarea>
        <div class="row" style="margin-top:10px">
          <button class="pill dark" id="saveConfig">Save</button>
          <span id="configStatus" class="small" style="color:var(--ink3)"></span>
        </div>
        <p class="err" id="configErr" hidden></p>
      </section>

      <section class="card white" style="max-width:720px;margin:24px auto">
        <h2>Companies</h2>
        <p style="color:var(--ink3)">Used by the time tracker and Hours. Add the clients you bill for.</p>
        <div id="companyRows" style="margin-top:12px"></div>
        <form class="row" id="addCompanyForm" style="margin-top:10px">
          <input class="f" id="newCoName" placeholder="Company name" required style="flex:1">
          <input class="f" id="newCoRate" type="number" step="0.01" min="0" placeholder="£/hour (optional)" style="width:160px">
          <button class="pill dark" type="submit">+ Add</button>
        </form>
      </section>

      ${
        desktop
          ? `<section class="card white" style="max-width:720px;margin:24px auto">
        <h2>Desktop</h2>
        <label class="row" style="gap:10px;align-items:center">
          <input type="checkbox" id="autostart" ${autostartOn ? "checked" : ""}>
          Start Moonshine at login
        </label>
      </section>`
          : ""
      }
    </div>`;

  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;

  function renderCompanies(): void {
    $("#companyRows").innerHTML = companies.length
      ? companies
          .map(
            (c) =>
              `<div class="row" data-id="${esc(c.id)}" style="gap:10px;align-items:center;margin-bottom:8px">` +
              `<input class="f" data-f="name" value="${esc(c.name)}" style="flex:1">` +
              `<input class="f" data-f="hourlyRate" type="number" step="0.01" min="0" value="${c.hourlyRate ?? ""}" placeholder="£/hour" style="width:140px">` +
              `<button class="pill sm" data-act="delCo" data-id="${esc(c.id)}">Delete</button></div>`,
          )
          .join("")
      : `<p class="empty">No companies yet.</p>`;
  }

  root.querySelector("#saveConfig")!.addEventListener("click", async () => {
    const textarea = root.querySelector("#configJson") as HTMLTextAreaElement;
    const errEl = root.querySelector("#configErr") as HTMLElement;
    const statusEl = root.querySelector("#configStatus") as HTMLElement;
    errEl.hidden = true;
    statusEl.textContent = "";
    let parsed: unknown;
    try {
      parsed = JSON.parse(textarea.value);
    } catch (e) {
      errEl.textContent = "That's not valid JSON: " + (e instanceof Error ? e.message : String(e));
      errEl.hidden = false;
      return;
    }
    try {
      const config = parseConfig(parsed);
      await db.doc("settings/config").set(config);
      statusEl.textContent = "Saved.";
    } catch (e) {
      errEl.textContent = e instanceof Error ? e.message : "Couldn't save that configuration.";
      errEl.hidden = false;
    }
  });

  const onCompanyChange = async (e: Event) => {
    const el = e.target as HTMLInputElement;
    const row = el.closest<HTMLElement>("[data-id]");
    if (!row || !el.dataset.f) return;
    const id = row.dataset.id!;
    if (el.dataset.f === "name") await updateCompany(id, { name: el.value });
    else if (el.dataset.f === "hourlyRate") await updateCompany(id, { hourlyRate: el.value === "" ? null : Number(el.value) });
  };
  const onCompanyClick = async (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-act=delCo]");
    if (!b) return;
    if (b.dataset.confirm !== "1") {
      b.dataset.confirm = "1";
      b.textContent = "Confirm?";
      return;
    }
    await deleteCompany(b.dataset.id!);
  };
  const onAddCompany = async (e: Event) => {
    e.preventDefault();
    const nameEl = $("#newCoName") as HTMLInputElement;
    const rateEl = $("#newCoRate") as HTMLInputElement;
    const name = nameEl.value.trim();
    if (!name) return;
    await addCompany(name, rateEl.value === "" ? null : Number(rateEl.value));
    nameEl.value = "";
    rateEl.value = "";
  };

  root.addEventListener("change", (e) => void onCompanyChange(e));
  root.addEventListener("click", (e) => void onCompanyClick(e));
  $("#addCompanyForm").addEventListener("submit", (e) => void onAddCompany(e));

  root.querySelector("#autostart")?.addEventListener("change", (e) => {
    const on = (e.target as HTMLInputElement).checked;
    void (on ? autostart!.enable() : autostart!.disable());
  });

  const stopCompanies = watchCompanies((c) => {
    companies = c;
    renderCompanies();
  });

  return () => stopCompanies();
}
