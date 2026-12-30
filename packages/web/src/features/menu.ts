// Native macOS menu bar: moves Settings out of the top tab bar and into
// the app's own "Moonshine" menu (Cmd+, is the standard macOS place for
// it). Desktop-only: dynamically imported from main.ts, like tray.ts and
// autostop.ts. Starts from Tauri's own default menu (Edit/Window/Help,
// and on macOS the app submenu with About/Services/Hide/Quit) rather than
// replacing it, so standard shortcuts (Cmd+Q, Cmd+Z, Cmd+C...) still work.
import { Menu, Submenu, PredefinedMenuItem } from "@tauri-apps/api/menu";

export async function startMenu(): Promise<void> {
  const menu = await Menu.default();
  const [appMenu] = await menu.items();
  if (appMenu instanceof Submenu) {
    // Default About item is first; replace it with ours (macOS only shows
    // copyright/credits, not authors/license — see AboutMetadata's own docs).
    await appMenu.removeAt(0);
    await appMenu.insert(
      await PredefinedMenuItem.new({
        item: { About: { copyright: "Created by John Cleary, Foundry HQ", credits: "MIT License" } },
      }),
      0,
    );
    // Right after "About Moonshine", matching where macOS apps put Settings.
    await appMenu.insert(
      [
        { id: "settings", text: "Settings…", accelerator: "CmdOrCtrl+,", action: () => (location.hash = "#settings") },
        { item: "Separator" },
      ],
      1,
    );
  }
  await menu.setAsAppMenu();
}
