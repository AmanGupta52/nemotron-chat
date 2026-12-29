// One place for pop-up messages, so every page looks the same.
export function toast(text, undo) {
  let box = document.querySelector(".toasts");
  if (!box) { box = Object.assign(document.createElement("div"), { className: "toasts" }); box.setAttribute("role", "status"); document.body.append(box); }
  const item = Object.assign(document.createElement("div"), { className: "toast" });
  item.append(text);
  if (undo) {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: "Undo" });
    button.onclick = () => { item.remove(); undo(); };
    item.append(button);
  }
  box.append(item);
  setTimeout(() => item.remove(), undo ? 5000 : 2500);
}
// Deletes for real only after the Undo time has passed.
export function deferDelete(text, commit, undo) {
  const timer = setTimeout(commit, 5000);
  toast(text, () => { clearTimeout(timer); undo(); });
}
// Every copy button in the app reports "Copied".
if (navigator.clipboard?.writeText) {
  const write = navigator.clipboard.writeText.bind(navigator.clipboard);
  try { navigator.clipboard.writeText = (value) => write(value).then(() => toast("Copied")); } catch { /* read-only in this browser */ }
}
