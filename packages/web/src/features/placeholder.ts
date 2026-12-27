// Today/Board/Hours/Notes/People haven't been ported from private/legacy/index.html yet
// (docs/PLAN.md phase 2). This keeps the shell and routing honest in the meantime.
import { esc } from "../shared/esc.js";

export function renderPlaceholder(root: HTMLElement, label: string): void {
  root.innerHTML = `
    <div class="wrap">
      <section class="card cream" style="max-width:640px;margin:40px auto;text-align:center">
        <h2>${esc(label)}</h2>
        <p style="color:var(--ink3)">Not ported from the legacy app yet.</p>
      </section>
    </div>`;
}
