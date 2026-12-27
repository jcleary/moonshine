// Desktop-only token backend (sync.ts), backed by the OS Keychain through
// two Rust commands (apps/desktop/src-tauri/src/lib.rs). Loaded with a
// dynamic import so a plain browser build never calls Tauri's invoke().
import { invoke } from "@tauri-apps/api/core";

export const keychainTokenBackend = {
  async get(): Promise<string | null> {
    return invoke<string | null>("get_device_token");
  },
  async set(token: string): Promise<void> {
    await invoke("set_device_token", { token });
  },
};
