// Sleep/lock/idle auto-stop, the resume prompt, and bringing the window
// forward on unlock (DESKTOP.md "Sleep stop"/"Lock / idle stop"/"Resume
// prompt"/"Bring to front on unlock"). Ported from private/legacy/
// index.html's beat()/probe()/watchUnlock()/onUnlock()/showResume()
// (~lines 1183-1249). Desktop-only: dynamically imported from main.ts.
//
// Single-user, one device for now (Android is phase 6), so this skips
// legacy's `isMine(session)`/DEVICE check that lets other devices keep a
// session open for 2h before closing it — there's only ever one device
// running this.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { esc } from "../../shared/esc.js";
import { hm, clockOf } from "../../shared/date.js";
import { toast } from "../../shared/toast.js";
import { type Company, type Session, running, startTimer, stopTimer, watchCompanies, watchSessions } from "./shared.js";

const BEAT_MS = 15_000;
const UNLOCK_WATCH_MS = 3_000;
const SLEEP_GAP_MS = 60_000;
const IDLE_STOP_S = 600;
const RESUME_IDLE_S = 30;

type StopReason = "sleep" | "lock" | "idle";

interface ResumePrompt {
  company: string;
  companyId: string;
  end: number;
  reason: StopReason;
  dur: number;
  waitForReturn: boolean;
}

const WHY: Record<StopReason, string> = { sleep: "the Mac slept", lock: "the Mac locked", idle: "there was no activity for 10 minutes" };

export interface IdleProbe {
  idleSeconds: number;
  locked: boolean;
}

/** What a 15s beat should do with a running session, given the sleep gap and the latest idle probe. Pure, so it's testable without mocking Tauri. */
export function decideStop(now: number, slept: number, idleBefore: number, probeResult: IdleProbe | null): { reason: StopReason; end: number } | null {
  if (slept > SLEEP_GAP_MS) return { reason: "sleep", end: idleBefore };
  if (!probeResult) return null;
  if (probeResult.locked) return { reason: "lock", end: now - probeResult.idleSeconds * 1000 };
  if (probeResult.idleSeconds >= IDLE_STOP_S) return { reason: "idle", end: now - probeResult.idleSeconds * 1000 };
  return null;
}

/** Whether a pending resume prompt should now pop up: back, unlocked, and settled. */
export function shouldShowResume(waitForReturn: boolean, overlayHidden: boolean, probeResult: IdleProbe): boolean {
  return waitForReturn && overlayHidden && !probeResult.locked && probeResult.idleSeconds < RESUME_IDLE_S;
}

async function probe(): Promise<{ idleSeconds: number; locked: boolean }> {
  return invoke("probe_idle");
}

async function bringToFront(): Promise<void> {
  const w = getCurrentWindow();
  await w.unminimize().catch(() => {});
  await w.show().catch(() => {});
  await w.setFocus().catch(() => {});
}

export function startAutostop(): void {
  let sessions: Session[] = [];
  let companies: Company[] = [];
  let prompt: ResumePrompt | null = null;
  let wasLocked = false;
  let lastWall = Date.now();
  let lastPerf = performance.now();

  const overlay = document.createElement("div");
  overlay.className = "overlay";
  overlay.hidden = true;
  overlay.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-labelledby="resTitle">
      <h2 id="resTitle"></h2>
      <p id="resSub"></p>
      <div class="row"><button class="pill dark" id="resYes">Resume</button><button class="pill" id="resNo">Keep stopped</button></div>
    </div>`;
  document.body.appendChild(overlay);
  const resYes = overlay.querySelector<HTMLButtonElement>("#resYes")!;
  const resNo = overlay.querySelector<HTMLButtonElement>("#resNo")!;

  function showResume(): void {
    if (!prompt) return;
    overlay.querySelector("#resTitle")!.innerHTML = `Welcome back. Still working for <em>${esc(prompt.company)}?</em>`;
    overlay.querySelector("#resSub")!.textContent =
      `Stopped at ${clockOf(prompt.end)} because ${WHY[prompt.reason]}, after ${hm(prompt.dur)}. The time away wasn't counted.`;
    resYes.textContent = `Resume ${prompt.company}`;
    overlay.hidden = false;
    resYes.focus();
    void bringToFront();
  }

  resYes.onclick = () => {
    const p = prompt;
    prompt = null;
    overlay.hidden = true;
    if (p) void startTimer(companies, sessions, p.companyId);
  };
  resNo.onclick = () => {
    prompt = null;
    overlay.hidden = true;
  };

  function onUnlock(): void {
    if (prompt) {
      showResume();
      return;
    }
    if (running(sessions)) return;
    void bringToFront();
    toast("Welcome back. Pick a company and start the clock.");
    document.getElementById("startStop")?.focus();
  }

  async function watchUnlockTick(): Promise<void> {
    if (!wasLocked) return;
    let p;
    try {
      p = await probe();
    } catch {
      return;
    }
    if (!p.locked) {
      wasLocked = false;
      onUnlock();
    }
  }

  async function beat(): Promise<void> {
    const now = Date.now();
    const perf = performance.now();
    const slept = now - lastWall - (perf - lastPerf);
    const before = lastWall;
    lastWall = now;
    lastPerf = perf;
    const r = running(sessions);

    if (slept > SLEEP_GAP_MS) wasLocked = true;

    let p: IdleProbe | null = null;
    try {
      p = await probe();
    } catch {
      /* ioreg unavailable or timed out; sleep detection above still works */
    }
    if (p?.locked) wasLocked = true;
    else if (wasLocked) {
      wasLocked = false;
      onUnlock();
    }

    const stop = r && decideStop(now, slept, before, p);
    if (r && stop) {
      await stopTimer(r, stop.end, stop.reason);
      const waitForReturn = stop.reason !== "sleep";
      prompt = { company: r.company, companyId: r.companyId, end: stop.end, reason: stop.reason, dur: stop.end - r.start, waitForReturn };
      // Sleep means the Mac just woke, so the user is already back; lock/idle
      // wait for the next beat to find them actually unlocked and present.
      if (!waitForReturn) showResume();
    } else {
      const pending = prompt;
      if (pending && p && shouldShowResume(pending.waitForReturn, !!overlay.hidden, p)) showResume();
    }
  }

  watchCompanies((cs) => (companies = cs));
  watchSessions((ss) => (sessions = ss));
  setInterval(() => void beat(), BEAT_MS);
  setInterval(() => void watchUnlockTick(), UNLOCK_WATCH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void beat();
  });
}
