// Open email in one Chrome tab (DESKTOP.md "Open email in one Chrome tab").
// Desktop-only: falls back to a plain named-window open in the browser.
import { isTauri, invoke } from "@tauri-apps/api/core";

const TAB_KEY = "moonshine-mail-tab";

export async function openMailLink(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, "ms-mail");
    return;
  }
  try {
    const tabId = await invoke<string>("open_in_chrome_tab", { url, tabId: localStorage.getItem(TAB_KEY) });
    localStorage.setItem(TAB_KEY, tabId);
  } catch {
    // The Rust command already opens the URL in the default browser when its
    // own AppleScript fails; this only covers an IPC-level failure before
    // that ever ran.
    window.open(url, "ms-mail");
  }
}
