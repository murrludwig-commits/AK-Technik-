// Tastenkürzel im Format "Mod+K", "Alt+N", "Shift+Mod+S". Mod = Strg (Windows) bzw. ⌘ (Apple).

export function comboFromEvent(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Mod");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  let key = e.key;
  if (e.code?.startsWith("Key")) key = e.code.slice(3);
  else if (e.code?.startsWith("Digit")) key = e.code.slice(5);
  if (["Control", "Meta", "Alt", "Shift"].includes(key)) return parts.join("+");
  parts.push(key.length === 1 ? key.toUpperCase() : key);
  return parts.join("+");
}

export function prettyCombo(c: string): string {
  const apple = typeof navigator !== "undefined" && /Mac|iPad|iPhone/.test(navigator.platform + navigator.userAgent);
  return c
    .split("+")
    .map((p) => (p === "Mod" ? (apple ? "⌘" : "Strg") : p === "Alt" ? (apple ? "⌥" : "Alt") : p === "Shift" ? "⇧" : p))
    .join(apple ? "" : "+");
}

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}
