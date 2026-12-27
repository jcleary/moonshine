// Non-blocking status message (private/legacy/index.html's toast(), line 684).
// The shell (main.ts) renders a single <div id="toast"> that this writes into.
let hideTimer: ReturnType<typeof setTimeout> | undefined;

export function toast(msg: string, action?: string, fn?: () => void): void {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.hidden = false;
  if (action && fn) {
    const b = document.createElement("button");
    b.className = "toastbtn";
    b.textContent = action;
    b.onclick = () => {
      t.hidden = true;
      fn();
    };
    t.append(" ", b);
  }
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    t.hidden = true;
  }, action ? 7000 : 5000);
}
