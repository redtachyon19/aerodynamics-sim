// A drop-down list in the page's own style. Browsers draw the open list of a native select themselves, so it cannot be styled.
// Used like a select: set `options` and `value`, listen for "change". Focus stays on the button; the arrow keys move the marked option.
let made = 0;
export class DropDown extends HTMLElement {
  private button = document.createElement("button"); private list = document.createElement("div");
  private items: string[][] = []; private at = 0; private mark = 0; private typed = ""; private typedAt = 0; private ready = false;

  connectedCallback() {
    if (this.ready) return; this.ready = true;
    const b = this.button, l = this.list; l.id = `drop-${++made}`; l.hidden = true; b.type = "button";
    for (const [k, v] of [["role", "combobox"], ["aria-haspopup", "listbox"], ["aria-expanded", "false"], ["aria-controls", l.id], ["aria-label", this.getAttribute("label") ?? ""]]) b.setAttribute(k, v);
    l.setAttribute("role", "listbox"); l.setAttribute("aria-label", this.getAttribute("label") ?? "");
    this.append(b, l); this.draw();
    b.addEventListener("click", () => (l.hidden ? this.open() : this.close()));
    b.addEventListener("keydown", (e) => this.key(e));
    b.addEventListener("blur", () => this.close());
    l.addEventListener("mousedown", (e) => e.preventDefault());              // keeps the focus on the button
    l.addEventListener("pointermove", (e) => { const i = this.under(e); if (i >= 0 && i !== this.mark) this.move(i, false); });
    l.addEventListener("click", (e) => { const i = this.under(e); if (i >= 0) this.choose(i); });
  }
  set options(o: string[][]) { this.items = o; this.at = 0; this.close(); this.draw(); }
  get value() { return this.items[this.at]?.[0] ?? ""; }
  set value(v: string) { const i = this.items.findIndex((o) => o[0] === v); if (i >= 0 && i !== this.at) { this.at = i; this.draw(); } }

  private under(e: Event) { return [...this.list.children].indexOf((e.target as HTMLElement).closest("[role=option]")!); }
  private draw() {
    if (!this.ready) return;
    this.button.textContent = this.items[this.at]?.[1] ?? "";
    this.list.replaceChildren(...this.items.map(([, name], i) => { const o = document.createElement("div"); o.id = `${this.list.id}-${i}`; o.setAttribute("role", "option"); o.setAttribute("aria-selected", `${i === this.at}`); o.textContent = name; return o; }));
    if (!this.list.hidden) this.move(this.mark);
  }
  private open() {
    const l = this.list, s = l.style; l.hidden = false; this.button.setAttribute("aria-expanded", "true"); this.button.focus({ preventScroll: true });
    // Below the button if it fits, else on the roomier side; never past the right edge of the page.
    s.left = "0"; s.maxHeight = ""; const r = this.button.getBoundingClientRect(), below = innerHeight - r.bottom - 12, above = r.top - 12, up = l.offsetHeight > below && above > below;
    l.classList.toggle("above", up); s.maxHeight = `${Math.max(120, Math.min(340, up ? above : below))}px`;
    s.left = `${Math.min(0, document.documentElement.clientWidth - 12 - l.getBoundingClientRect().right)}px`;
    this.move(this.at);
  }
  private close() { this.list.hidden = true; this.button.setAttribute("aria-expanded", "false"); this.button.removeAttribute("aria-activedescendant"); }
  private move(i: number, scroll = true) {
    this.mark = Math.max(0, Math.min(this.items.length - 1, i));
    [...this.list.children].forEach((o, j) => o.classList.toggle("on", j === this.mark));
    const o = this.list.children[this.mark] as HTMLElement | undefined; if (!o) return; this.button.setAttribute("aria-activedescendant", o.id);
    if (scroll) { const l = this.list; if (o.offsetTop < l.scrollTop) l.scrollTop = o.offsetTop; else if (o.offsetTop + o.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = o.offsetTop + o.offsetHeight - l.clientHeight; }
  }
  private choose(i: number) { this.close(); if (i === this.at) return; this.at = i; this.draw(); this.dispatchEvent(new Event("change", { bubbles: true })); }
  private key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) return;
    const shut = this.list.hidden, now = performance.now(), typing = this.typed !== "" && now - this.typedAt < 700, k = e.key;
    if (k === "Tab") return;
    if (k === "Escape") { if (shut) return; this.close(); }
    else if (k === "Enter" || (k === " " && !typing)) { if (shut) this.open(); else this.choose(this.mark); }
    else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(k)) { if (shut) this.open(); else this.move(k === "Home" ? 0 : k === "End" ? this.items.length - 1 : this.mark + (k === "ArrowDown" ? 1 : -1)); }
    else if (k.length === 1) { if (shut) this.open(); this.typed = (typing ? this.typed : "") + k.toLowerCase(); this.typedAt = now; const i = this.items.findIndex((o) => o[1].toLowerCase().startsWith(this.typed)); if (i >= 0) this.move(i); }
    else return;
    e.preventDefault();
  }
}
customElements.define("drop-down", DropDown);
