// New in Moonshine (CONFIG.md "Add a Settings screen to edit config"). Edits
// `settings/config` as JSON, validated against the same zod schema the
// Worker and import script use, before it's written and synced.
//
// Companies live in People → Companies (crm/{id}, type "company") with an
// "onTimer" checkbox for whether they show up in the time tracker, rather
// than a separate list here — one company record instead of two.
import { isTauri } from "@tauri-apps/api/core";
import { parseConfig } from "@moonshine/shared";
import { esc } from "../shared/esc.js";
import { db } from "../store/localdb.js";

export async function renderSettings(root: HTMLElement): Promise<() => void> {
  const snap = await db.doc("settings/config").get();
  const current = snap.exists ? snap.data() : {};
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
        <p style="color:var(--ink3)">Managed in <a href="#people">People → Companies</a>: each company has a "Shown on the Time Tracker" checkbox and an hourly rate.</p>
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

  root.querySelector("#autostart")?.addEventListener("change", (e) => {
    const on = (e.target as HTMLInputElement).checked;
    void (on ? autostart!.enable() : autostart!.disable());
  });

  return () => {};
}
