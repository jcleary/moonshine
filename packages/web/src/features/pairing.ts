// First-run screen: no device token yet, so nothing syncs. The owner gets a
// one-time code by calling POST /auth/pair-code with the admin secret
// (docs/DATA_MODEL.md "Auth"), then pastes it here to pair this device.
import { pairDevice } from "../store/sync.js";

export function renderPairing(root: HTMLElement, onPaired: () => void): void {
  root.innerHTML = `
    <div class="wrap">
      <section class="card white" style="max-width:480px;margin:40px auto">
        <h2>Pair this device</h2>
        <p style="color:var(--ink3)">Get a one-time code by calling <code>POST /auth/pair-code</code> with the admin secret, then paste it below.</p>
        <form id="pairForm" class="row" style="flex-direction:column;align-items:stretch;gap:10px;margin-top:14px">
          <input class="f wide" id="pairCode" placeholder="Pairing code" autocomplete="off" required>
          <input class="f wide" id="pairName" placeholder="This device's name (e.g. John's Mac)" autocomplete="off">
          <button class="pill dark" type="submit">Pair</button>
          <p class="err" id="pairErr" hidden></p>
        </form>
      </section>
    </div>`;

  root.querySelector("#pairForm")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = (root.querySelector("#pairCode") as HTMLInputElement).value.trim();
    const name = (root.querySelector("#pairName") as HTMLInputElement).value.trim() || "This device";
    const errEl = root.querySelector("#pairErr") as HTMLElement;
    errEl.hidden = true;
    try {
      await pairDevice(code, name);
      onPaired();
    } catch {
      errEl.textContent = "Couldn't pair with that code. It may be wrong or expired (codes last 10 minutes).";
      errEl.hidden = false;
    }
  });
}
