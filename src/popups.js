// LitRPG-style system messages: "[Level Up! You are now Level 5]", "[STR +1]". They stack in a
// corner and fade after a few seconds. The container is a polite live region, so screen readers
// read each one without interrupting.

const SHOW_MS = 4500;
const MAX_SHOWN = 5;

function container() {
  let box = document.getElementById("system-popups");
  if (!box) {
    box = document.createElement("div");
    box.id = "system-popups";
    box.className = "system-popups";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    document.body.append(box);
  }
  return box;
}

/** Show events from hero.progressEvents: [{ type, text }, …]. */
export function showSystemMessages(events) {
  const box = container();
  for (const event of events) {
    const msg = document.createElement("div");
    msg.className = `system-msg system-${event.type}`;
    msg.textContent = `[${event.text}]`;
    box.append(msg);
    setTimeout(() => {
      msg.classList.add("leaving");
      setTimeout(() => msg.remove(), 400);
    }, SHOW_MS);
  }
  while (box.childElementCount > MAX_SHOWN) box.firstElementChild.remove();
}
