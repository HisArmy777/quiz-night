/* Forgiving answer checking. checkAnswer(typed, answer, { alt, question }) -> "match" | "close" | "nomatch".
 * "match" may award points automatically, so it is deliberately stricter than "close". */
window.AnswerCheck = (() => {
  const UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const SCALES = { hundred: 100, thousand: 1000, million: 1000000 };
  const isNum = (w) => w in UNITS || w in TENS || w in SCALES;

  // "one hundred and six" -> "106", leaving other words alone.
  function numberWords(words) {
    const out = [];
    for (let i = 0; i < words.length; i++) {
      if (!(words[i] in UNITS || words[i] in TENS)) { out.push(words[i]); continue; }
      let total = 0, part = 0, last = "";
      for (; i < words.length; i++) {
        const w = words[i];
        if (w === "and" && (last === "scale") && isNum(words[i + 1])) continue;
        if (w in UNITS) { if (last === "unit" || (last === "ten" && UNITS[w] > 9)) break; part += UNITS[w]; last = "unit"; }
        else if (w in TENS) { if (last === "unit" || last === "ten") break; part += TENS[w]; last = "ten"; }
        else if (w === "hundred") { part *= 100; last = "scale"; }
        else if (w in SCALES) { total += part * SCALES[w]; part = 0; last = "scale"; }
        else break;
      }
      i--; out.push(String(total + part));
    }
    return out;
  }

  const LEAD = /^(?:(?:what|who|where|when|which)(?:'s| is| are| was| were)|it(?:'s| is)|i think(?: it(?:'s| is))?|is it)\s+/;
  function words(text) {
    let s = String(text ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[‘’]/g, "'").trim();
    s = s.replace(/^[\s"“”]+/, "").replace(LEAD, "");
    s = s.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/&/g, " and ").replace(/'s\b/g, "s").replace(/['.]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
    let w = numberWords(s.split(" ").filter(Boolean));
    while (w.length > 1 && ["the", "a", "an"].includes(w[0])) w = w.slice(1);
    return w;
  }
  const squash = (text) => words(text).join("");

  // Damerau-Levenshtein (a swapped pair counts once).
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  const allowed = (len) => (len <= 5 ? 0 : len <= 9 ? 1 : len <= 14 ? 2 : 3);
  const digits = (s) => (s.match(/\d+/g) || []).join(",");

  function compare(typed, target) {
    if (!typed || !target) return "nomatch";
    if (typed === target) return "match";
    if (digits(typed) !== digits(target)) return "nomatch"; // numbers are never "nearly" right
    if (/^\d+$/.test(target)) return "nomatch";
    const long = Math.max(target.length, typed.length);
    if (target.length >= 4 && (typed === target + "s" || typed + "s" === target)) return "match";
    const d = distance(typed, target);
    if (d <= allowed(target.length)) return "match";
    if (target.length >= 4 && d <= allowed(target.length) + (long >= 10 ? 2 : 1)) return "close";
    return "nomatch";
  }

  const NOT_PERSON = /\b(city|ocean|river|mountain|sea|island|islands|bowl|house|war|games?|state|states|kingdom|lake|park|wall|tower|prize|show|company|club|cup|day|church|school|team|bay|desert|falls|canal|republic|family|amendment|empire|channel|bone|system|cell|cells|scale|party|dynasty|beach|flame|jacket|series|story|boys|girls|brothers|bears|kids)\b/i;
  const PERSON_CUE = /\bwho(?:se)?\b|\bwhich\s+(?:(?!country|city|state|team|movie|film|show|book|song|band|group|company|brand|series|game)[\w'-]+\s+){0,3}?(president|actor|actress|singer|composer|author|writer|scientist|athlete|golfer|player|guitarist|director|quarterback|swimmer|sprinter|runner|leader|explorer|traveler|queen|king|nurse|inventor|artist|painter|philosopher|boxer|gymnast|star|legend|champion|host|engineer|reformer|prophet|emperor|rapper|woman|man|pioneer|doctor|scholar)\b/i;
  const SUFFIX = /^(jr|sr|ii|iii|iv)$/;
  // "George Washington" -> "washington" when the question is asking for a person.
  function lastName(answer, question) {
    const raw = answer.replace(/[.,]/g, "").split(/\s+/).filter((w) => !SUFFIX.test(w.toLowerCase()));
    if (raw.length < 2 || raw.length > 4 || NOT_PERSON.test(answer) || /^(the|a|an)$/i.test(raw[0])) return "";
    if (!raw.every((w) => /^[A-ZÀ-Þ]|^(van|von|de|da|del|la|le|of)$/.test(w)) || /\bof\b/.test(answer)) return "";
    if (!PERSON_CUE.test(question || "")) return "";
    const last = squash(raw.at(-1));
    return last.length >= 3 ? last : "";
  }

  // Every way the answer on the card can be written.
  function variants(answer, alt) {
    const out = [];
    for (const a of [answer, ...[].concat(alt || [])]) {
      const text = String(a ?? "").replace(/^\s*about\s+/i, "");
      const paren = /\(([^)]*)\)/.exec(text);
      const main = text.replace(/\([^)]*\)/g, " ").trim();
      out.push(main);
      if (paren && !/\d/.test(paren[1])) out.push(paren[1].replace(/^\s*or\s+/i, ""));
      if (/ or /i.test(main)) out.push(...main.split(/ or /i));
    }
    return out.filter(Boolean);
  }

  function check(typed, answer, { alt, question } = {}) {
    const t = squash(typed);
    if (!t) return "nomatch";
    let best = "nomatch";
    for (const v of variants(answer, alt)) {
      const target = squash(v), targets = [target];
      const last = lastName(v, question);
      if (last) targets.push(last);
      // Units may be left off: "88" for "88 miles per hour", "2" for "2 inches".
      const num = /^(\d+)[a-z]+$/.exec(target);
      if (num && !/\d/.test(t.slice(num[1].length)) && t === num[1]) targets.push(num[1]);
      for (const x of targets) {
        const r = compare(t, x);
        if (r === "match") return "match";
        if (r === "close") best = "close";
      }
      // Part of a longer answer (a first name, one word of a title) is worth a second look.
      const ws = words(v);
      if (best === "nomatch" && ws.length > 1 && t.length >= 4 && (ws.some((w) => w.length >= 4 && compare(t, w) === "match") || target.includes(t) || (target.length >= 5 && t.includes(target)))) best = "close";
      if (best === "nomatch" && ws.length === 1 && target.length >= 5 && t.includes(target)) best = "close";
    }
    return best;
  }
  return { check };
})();
