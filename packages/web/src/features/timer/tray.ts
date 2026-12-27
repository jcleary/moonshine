// Menu bar timer (DESKTOP.md "Menu bar timer"). Desktop-only: dynamically
// imported from main.ts, so a plain browser build never touches
// @tauri-apps/api's tray/menu bindings. The tray icon itself is created in
// Rust (src-tauri/src/lib.rs); everything reactive (title, menu) is set
// from here, since a JS menu item can run its own `action` callback
// directly, with no need to round-trip through a Rust command.
import { Menu, type MenuItemOptions } from "@tauri-apps/api/menu";
import { TrayIcon } from "@tauri-apps/api/tray";
import { hm } from "../../shared/date.js";
import { type Company, running, startTimer, stopTimer, watchCompanies, watchSessions, type Session } from "./shared.js";

const TICK_MS = 30_000;

export async function startTray(): Promise<void> {
  const tray = await TrayIcon.getById("main");
  if (!tray) return;

  let companies: Company[] = [];
  let sessions: Session[] = [];

  const rebuild = async (): Promise<void> => {
    const r = running(sessions);
    await tray.setTitle(r ? `${r.company} ${hm(Date.now() - r.start)}` : null);

    const items: MenuItemOptions[] = [];
    if (r) items.push({ id: "stop", text: `Stop (${r.company})`, action: () => void stopTimer(r, Date.now(), "") });
    for (const c of companies) {
      if (r?.companyId === c.id) continue;
      items.push({ id: `start:${c.id}`, text: `Start ${c.name}`, action: () => void startTimer(companies, sessions, c.id) });
    }
    if (items.length === 0) items.push({ id: "none", text: "No companies yet", enabled: false });
    await tray.setMenu(await Menu.new({ items }));
  };

  watchCompanies((cs) => {
    companies = cs;
    void rebuild();
  });
  watchSessions((ss) => {
    sessions = ss;
    void rebuild();
  });
  setInterval(() => void rebuild(), TICK_MS);
}
