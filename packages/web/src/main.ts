import "./styles/base.css";
import { isTauri } from "@tauri-apps/api/core";
import { renderBoard } from "./features/board.js";
import { renderHours } from "./features/hours.js";
import { renderNotes } from "./features/notes.js";
import { renderPairing } from "./features/pairing.js";
import { renderPeople } from "./features/people.js";
import { renderPlaceholder } from "./features/placeholder.js";
import { renderSettings } from "./features/settings.js";
import { renderTimes } from "./features/times.js";
import { renderToday } from "./features/today.js";
import { isAndroid } from "./shared/platform.js";
import { getDeviceToken, startSyncLoop } from "./store/sync.js";

// Settings isn't a tab: on Tauri (desktop and Android alike) it's reached
// another way (the macOS app menu; Android has none yet, see main() below),
// so it's only shown in the tab bar for the plain browser dev build.
const TABS = [
  { hash: "", id: "tabToday", view: "today", label: "Today" },
  { hash: "#board", id: "tabBoard", view: "board", label: "Board" },
  { hash: "#hours", id: "tabHours", view: "hours", label: "Hours" },
  { hash: "#notes", id: "tabNotes", view: "notes", label: "Notes" },
  { hash: "#people", id: "tabPeople", view: "people", label: "CRM" },
  ...(isTauri() ? [] : [{ hash: "#settings", id: "tabSettings", view: "settings", label: "Settings" }]),
];

function currentView(): string {
  const hash = location.hash;
  if (hash === "#settings") return "settings";
  return TABS.find((t) => t.hash === hash)?.view ?? "today";
}

function shellHtml(): string {
  return `
    <header class="top" data-tauri-drag-region>
      <img class="mark" src="/icon.png" alt="" />
      <span class="brand">Moonshine</span>
      <nav class="tabs" aria-label="Views">
        ${TABS.map((t) => `<a href="${t.hash || "#"}" id="${t.id}">${t.label}</a>`).join("")}
      </nav>
      <span class="status" id="status">Loading…</span>
    </header>
    <div id="view"></div>
    <div id="toast" role="status" hidden></div>`;
}

let cleanupView: (() => void) | null = null;

async function route(): Promise<void> {
  cleanupView?.();
  cleanupView = null;

  const view = location.hash === "#times" ? "times" : currentView();
  for (const t of TABS) {
    document.getElementById(t.id)?.setAttribute("aria-current", t.view === view ? "page" : "false");
  }

  const container = document.getElementById("view")!;
  if (!(await getDeviceToken()) && view !== "settings") {
    renderPairing(container, () => {
      setStatus("Synced");
      startSyncLoop();
      route();
    });
    return;
  }
  if (view === "settings") {
    cleanupView = await renderSettings(container);
    return;
  }
  if (view === "today") {
    cleanupView = await renderToday(container, () => (location.hash = "times"));
    return;
  }
  if (view === "times") {
    cleanupView = renderTimes(container, () => (location.hash = ""));
    return;
  }
  if (view === "board") {
    cleanupView = renderBoard(container);
    return;
  }
  if (view === "hours") {
    cleanupView = renderHours(container);
    return;
  }
  if (view === "notes") {
    cleanupView = renderNotes(container);
    return;
  }
  if (view === "people") {
    cleanupView = renderPeople(container);
    return;
  }
  renderPlaceholder(container, TABS.find((t) => t.view === view)!.label);
}

function setStatus(text: string): void {
  document.getElementById("status")!.textContent = text;
}

const app = document.querySelector<HTMLDivElement>("#app")!;
app.innerHTML = shellHtml();
window.addEventListener("hashchange", route);
void route();
void (async () => {
  const token = await getDeviceToken();
  setStatus(token ? "Synced" : "Not paired");
  if (token) {
    startSyncLoop();
    void import("./features/todos/migrate.js")
      .then((m) => m.migrateLegacyTags())
      .catch((e) => console.error("migrateLegacyTags failed", e));
  }
})();
if (isTauri()) void import("./features/timer/tray.js").then((m) => m.startTray());
if (isTauri()) void import("./features/timer/autostop.js").then((m) => m.startAutostop());
if (isTauri() && !isAndroid()) void import("./features/menu.js").then((m) => m.startMenu());
