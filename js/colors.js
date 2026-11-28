/* Team colors, shared by the host and the phones. Each has the text color that reads on it
 * (white or ink), checked to at least 4.5:1 contrast. */
window.TeamColors = (() => {
  const INK = "#141a3a", WHITE = "#ffffff";
  const list = [
    ["red", "Red", "#c81e1e"], ["orange", "Orange", "#fb7a14"], ["amber", "Amber", "#f7b500"], ["lime", "Lime", "#8fd40f"],
    ["green", "Green", "#107a37"], ["teal", "Teal", "#0f766e"], ["cyan", "Cyan", "#12c6e0"], ["sky", "Sky", "#8ecbff"],
    ["blue", "Blue", "#1d4ed8"], ["indigo", "Indigo", "#35267f"], ["violet", "Violet", "#7c3aed"], ["purple", "Purple", "#8e1b9c"],
    ["magenta", "Magenta", "#c4005f"], ["pink", "Pink", "#ff9bc9"], ["brown", "Brown", "#84481c"], ["slate", "Slate", "#52607a"],
  ];
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const textOn = (hex) => (contrast(hex, WHITE) >= contrast(hex, INK) ? WHITE : INK);
  const all = list.map(([id, name, hex]) => ({ id, name, hex, ink: textOn(hex) }));
  // Default order for new teams: neighbors in the list look different from each other.
  const order = ["red", "blue", "amber", "green", "purple", "cyan", "orange", "magenta", "lime", "indigo", "pink", "teal", "brown", "sky", "violet", "slate"];
  const byId = (id) => all.find((c) => c.id === id);
  const byHex = (hex) => all.find((c) => c.hex === String(hex).toLowerCase());
  const nth = (n) => byId(order[n % order.length]).hex;
  const firstFree = (used) => order.map((id) => byId(id).hex).find((h) => !used.includes(h)) || nth(0);
  return { all, byId, byHex, nth, firstFree, textOn, contrast };
})();
