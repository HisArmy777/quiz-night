/* Quiz Night: main app.
 * Plain JS, no build step.
 *  - Games live in games/*.js (QuizGames.add) and are listed in games/library.js.
 *  - Extra bank categories live in bank/*.js (QuizBank.category / QuizBank.final), listed in BANK_FILES.
 *  - Every category of every game is also in the category bank, so it can be used on its own.
 * Scores are COMPUTED (never stored) from:
 *   team.adjust (manual fix)  +  clue marks (+1 / -1 x clue value)  +  final result (+/- wager)
 * Two windows: the host window (answers visible) and an optional TV window (?tv) that only mirrors,
 * kept in sync with BroadcastChannel. The TV window never saves or accepts input.
 */
{
  const STORE_KEY = "quizboard.v2";
  const DEFAULT_VALUES = [100, 200, 300, 400, 500];
  const THEMES = ["Bible", "Geography", "Movies", "Music", "Sports", "Food & Drink", "TV & Cartoons", "Science & Nature", "History", "Video Games", "Kids' Night", "Throwback", "Christmas", "Medical & EMT", "General"];
  const IS_TV = new URLSearchParams(location.search).has("tv");
  const chan = "BroadcastChannel" in window ? new BroadcastChannel("quiznight") : null;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (IS_TV) document.body.classList.add("tv");

  /* ---------- Game modes ----------
   * To add a mode: push an object here. nextTurn() decides whose turn it is after a fresh question closes.
   * hint() is the line shown to the room on the clue screen. */
  const MODES = [
    {
      id: "classic", name: "Classic",
      blurb: "Like the TV show. The team whose turn it is picks a question and answers first. If they miss, the other teams can steal. Whoever gets it right picks next.",
      hint: (t) => `${t.name} answers first. Miss it and anyone can steal.`,
      nextTurn: ({ correctId, current }) => correctId || current,
    },
    {
      id: "turns", name: "Take turns",
      blurb: "Teams pick questions one after another, in order. The host can mark any team right or wrong on any question: right adds the points, wrong takes them away.",
      hint: (t) => `${t.name}'s question.`,
      nextTurn: ({ current, teams }) => { const i = teams.findIndex((t) => t.id === current); return teams[(i + 1) % teams.length]?.id; },
    },
    {
      id: "party", name: "Party (phones join)", phones: true,
      blurb: "Everyone joins on their phone with a code. First to buzz answers, and whoever gets it right picks next. Needs internet.",
      hint: (t) => `${t.name} picks. First to buzz types an answer.`,
      nextTurn: ({ correctId, current }) => correctId || current,
    },
    {
      id: "race", name: "Race", phones: true,
      blurb: "Everyone can buzz, then type. One guess each per round, up to 3 rounds of 20 seconds. Everyone who answers right scores, most for the earliest buzz, or switch that off in the lobby so only the first right buzzer scores. Later rounds are worth half, then a quarter. Needs internet.",
      hint: (t) => `${t.name} picked. Buzz early, then type your answer.`,
      nextTurn: ({ correctId, current }) => correctId || current,
    },
  ];

  /* ---------- Content: games + category bank ---------- */
  const GAMES = [], EXTRA_CATS = [], EXTRA_FINALS = [];
  window.QuizGames = { add: (game) => GAMES.push(game) };
  window.QuizBank = { category: (c) => EXTRA_CATS.push(c), final: (f) => EXTRA_FINALS.push(f) };
  const loadScripts = (paths) => Promise.all(paths.map((src) => new Promise((res) => {
    const s = document.createElement("script"); s.src = src; s.onload = s.onerror = res; document.head.appendChild(s);
  })));
  const themeOf = (game) => {
    if (THEMES.includes(game.tag)) return game.tag;
    const s = `${game.tag || ""} ${game.theme || ""} ${game.title || ""}`;
    return /bible/i.test(s) ? "Bible" : /geograph/i.test(s) ? "Geography" : /movie/i.test(s) ? "Movies" : "General";
  };
  let BANK = [], FINALS = [];
  function buildBank() {
    BANK = []; FINALS = [];
    GAMES.forEach((game) => {
      if (game.personal) return; // made about one person, so never mixed into other games
      const theme = themeOf(game);
      (game.categories || []).forEach((c) => BANK.push({ id: `${game.title}/${c.name}`, name: c.name, theme, clues: c.clues, from: game.title }));
      if (game.final) FINALS.push({ id: `${game.title}/final`, theme, ...game.final });
    });
    EXTRA_CATS.forEach((c) => BANK.push({ id: `bank/${c.name}`, name: c.name, theme: THEMES.includes(c.theme) ? c.theme : "General", clues: c.clues, from: "Category bank" }));
    EXTRA_FINALS.forEach((f, i) => FINALS.push({ id: `bank/final/${i}`, theme: THEMES.includes(f.theme) ? f.theme : "General", ...f }));
    BANK.sort((a, b) => a.name.localeCompare(b.name));
  }
  // Up to n categories with no repeated names, picked at random.
  function pickDistinct(pool, n) {
    const out = [], seen = new Set();
    for (const c of shuffle([...pool])) {
      const k = c.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k); out.push(c);
      if (out.length === n) break;
    }
    return out;
  }
  const randomFinal = (theme) => {
    const pool = theme ? FINALS.filter((f) => f.theme === theme) : FINALS;
    const list = pool.length ? pool : FINALS;
    return list[Math.floor(Math.random() * list.length)];
  };
  function randomGame(theme) {
    const cats = pickDistinct(theme ? BANK.filter((c) => c.theme === theme) : BANK, 5);
    if (cats.length < 5) return null;
    return { title: theme ? `Random ${theme} game` : "Random game", categories: cats.map((c) => ({ name: c.name, clues: c.clues })), final: randomFinal(theme) };
  }

  /* ---------- State ---------- */
  function boardFromGame(game) {
    const values = (game.values && game.values.length ? game.values : DEFAULT_VALUES).map(Number);
    return {
      title: game.title, values,
      categories: (game.categories || []).map((c) => ({
        name: c.name || "",
        clues: values.map((_, i) => ({ q: c.clues?.[i]?.q || "", a: c.clues?.[i]?.a || "", alt: c.clues?.[i]?.alt, used: false, marks: {} })),
      })),
      final: { category: game.final?.category || "", q: game.final?.q || "", a: game.final?.a || "", alt: game.final?.alt, step: "category", wagers: {}, results: {} },
    };
  }
  const defaultTeams = () => ["Team 1", "Team 2"].map((name, i) => ({ id: uid(), name, color: TeamColors.nth(i), adjust: 0 }));

  let state;
  try { state = JSON.parse(localStorage.getItem(STORE_KEY)); } catch {}
  if (!state || !Array.isArray(state.teams)) state = { screen: "title", teams: defaultTeams(), game: null };
  if (!MODES.some((m) => m.id === state.mode)) state.mode = "classic";
  // Teams saved with the old colors move to the shared palette.
  [state.teams, state.teamsBackup].forEach((list) => list?.forEach((t, i) => { if (!TeamColors.byHex(t.color)) t.color = TeamColors.nth(i); }));
  // Live UI that both windows need to agree on (not saved).
  const ui = { open: null, revealed: false, clueEnd: 0, finalEnd: 0, wheel: null, party: null, finalAnswers: {}, pick: null };
  let tvOpen = false;
  const undoStack = [];
  const isParty = () => !!MODES.find((m) => m.id === state.mode)?.phones; // modes where phones join
  const party = window.PartyHost({
    state: () => state, ui, IS_TV, esc, uid,
    ask: (...a) => ask(...a), go: (s) => go(s), save: () => save(), sync: () => sync(), checkpoint: () => checkpoint(),
    score: (t) => score(t), preFinalScore: (t) => preFinalScore(t), playedCount: () => playedCount(),
    renderScores: () => renderScores(), openWheel: () => openWheel(),
    mark: (id, v) => toggleMark(id, v), refreshClue: () => showClue(), isPhones: () => isParty(), setPoints: (p) => setPoints(p),
    refreshFinal: () => { if (state.screen === "final") renderFinal(); },
    pickColor: (...a) => pickColor(...a),
  });

  function save() {
    if (IS_TV) return;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
    sync();
  }
  function sync() { if (IS_TV) return; chan?.postMessage({ state, ui }); party.publish(); }
  function checkpoint() { undoStack.push(JSON.stringify(state)); if (undoStack.length > 60) undoStack.shift(); }
  function undo() {
    const prev = undoStack.pop();
    if (!prev) return;
    const screen = state.screen, room = state.party;
    state = JSON.parse(prev); state.screen = screen; state.party = room;
    save(); renderScores(); go(screen);
  }
  const g = () => state.game;
  const mode = () => MODES.find((m) => m.id === state.mode) || MODES[0];
  const turnTeam = () => state.teams.find((t) => t.id === state.turn) || state.teams[0];
  const playedCount = () => g() ? g().categories.reduce((n, c) => n + c.clues.filter((x) => x.used).length, 0) : 0;

  /* ---------- Scoring ---------- */
  function score(team) {
    let total = team.adjust || 0;
    if (!g()) return total;
    g().categories.forEach((c) => c.clues.forEach((cl, i) => { total += (cl.marks?.[team.id] || 0) * g().values[i] + (cl.pts?.[team.id] || 0); })); // pts: Race mode awards
    const r = g().final.results?.[team.id];
    if (r) total += r * (Number(g().final.wagers?.[team.id]) || 0);
    return total;
  }
  function preFinalScore(team) {
    const r = g().final.results?.[team.id];
    return score(team) - (r ? r * (Number(g().final.wagers?.[team.id]) || 0) : 0);
  }

  /* ---------- Dialog ---------- */
  function ask(text, { input = null, ok = "OK" } = {}) {
    return new Promise((resolve) => {
      const d = $("#dialog"), inp = $("#dialogInput");
      $("#dialogText").textContent = text;
      $("#dialogOk").textContent = ok;
      inp.hidden = input === null;
      if (input !== null) inp.value = input;
      d.hidden = false;
      (input !== null ? inp : $("#dialogOk")).focus();
      if (input !== null) inp.select();
      const done = (yes) => { d.hidden = true; cleanup(); resolve(yes ? (input !== null ? inp.value : true) : null); };
      const okH = () => done(true), noH = () => done(false);
      const keyH = (e) => { if (e.key === "Enter") okH(); if (e.key === "Escape") noH(); e.stopPropagation(); };
      function cleanup() { $("#dialogOk").removeEventListener("click", okH); $("#dialogCancel").removeEventListener("click", noH); d.removeEventListener("keydown", keyH); }
      $("#dialogOk").addEventListener("click", okH);
      $("#dialogCancel").addEventListener("click", noH);
      d.addEventListener("keydown", keyH);
    });
  }

  /* ---------- Navigation ---------- */
  const PRE_GAME = ["title", "modes", "split", "library", "builder"];
  function go(screen) {
    if (!g() && !PRE_GAME.includes(screen)) screen = "library";
    state.screen = screen;
    $$(".screen").forEach((s) => s.classList.toggle("on", s.id === "screen-" + screen));
    $("#topbar").hidden = PRE_GAME.includes(screen) || screen === "teams" || screen === "lobby";
    $("#scoreboard").hidden = !["board", "final"].includes(screen);
    $("#gameTitle").textContent = g()?.title || "";
    $("#navBoard").hidden = screen === "board";
    $("#navFinal").hidden = screen === "final" || screen === "end";
    $("#boardLeft").textContent = "";
    $("#randomBtn").hidden = screen !== "board";
    if (screen !== "board" && !IS_TV) ui.pick = null;
    document.title = g() && !PRE_GAME.includes(screen) ? g().title + " · Quiz Night" : "Quiz Night";
    ({ modes: renderModes, split: party.renderSplit, library: renderLibrary, builder: renderBuilder, teams: renderTeams, lobby: party.renderLobby, board: renderBoard, final: renderFinal, end: renderEnd })[screen]?.();
    renderScores();
    save();
    party.onScreen(screen);
  }

  /* ---------- Modes ---------- */
  function renderModes() {
    $("#modeList").innerHTML = MODES.map((m) => `
      <button class="mode-card${m.id === state.mode ? " current" : ""}" data-mode="${esc(m.id)}">
        <span class="mode-name">${esc(m.name)}</span>
        <span class="mode-blurb">${esc(m.blurb)}</span>
      </button>`).join("");
  }

  // Party mode builds its own teams; leaving it brings back the teams used by the other modes.
  async function chooseMode(id) {
    const phones = !!MODES.find((m) => m.id === id)?.phones;
    if (!phones && state.teamsBackup) {
      if (g() && playedCount() > 0 && !(await ask("Switching modes ends the party game in progress. Continue?", { ok: "Switch" }))) return;
      checkpoint(); state.teams = state.teamsBackup; delete state.teamsBackup; state.game = null; state.turn = null;
    }
    state.mode = id;
    go(phones ? "split" : "library");
  }

  /* ---------- Library ---------- */
  function renderLibrary() {
    const resume = $("#resumeBtn");
    const inProgress = g() && playedCount() > 0;
    resume.hidden = !inProgress;
    $("#endGameBtn").hidden = !inProgress;
    if (inProgress) resume.innerHTML = `<span><strong>Continue</strong> ${esc(g().title)}</span><span class="muted">${playedCount()} of ${g().categories.length * g().values.length} played</span>`;
    $("#modeBack").textContent = `← Mode: ${mode().name}`;
    $("#randomChips").innerHTML = [["", "Any theme"], ...THEMES.map((t) => [t, t])]
      .map(([t, label]) => `<button class="chip" data-random="${esc(t)}">${esc(label)}</button>`).join("");

    const q = $("#search").value.trim().toLowerCase();
    const list = GAMES
      .map((game, i) => ({ game, i }))
      .filter(({ game }) => !q || [game.title, game.theme, ...(game.categories || []).map((c) => c.name)].join(" ").toLowerCase().includes(q))
      .sort((a, b) => a.game.title.localeCompare(b.game.title, undefined, { sensitivity: "base", numeric: true }));

    let html = "", letter = "";
    list.forEach(({ game, i }) => {
      const first = game.title.trim()[0]?.toUpperCase() || "#";
      const L = /[A-Z]/.test(first) ? first : "#";
      if (L !== letter) { letter = L; html += `<h3 class="letter">${esc(L)}</h3>`; }
      html += `<button class="game" data-game="${i}">
        <div class="game-title">${esc(game.title)}</div>
        <div class="game-cats">${(game.categories || []).map((c) => esc(c.name)).join(", ")}</div>
      </button>`;
    });
    $("#gameList").innerHTML = html || `<p class="empty">${GAMES.length ? "No games match that search." : "No games yet."}</p>`;
  }
  async function startGame(game) {
    if (!game) return;
    if (g() && playedCount() > 0 && !(await ask(`Start "${game.title}"? This ends the game in progress.`, { ok: "Start" }))) return;
    checkpoint();
    state.game = boardFromGame(game);
    state.turn = null;
    state.teams.forEach((t) => (t.adjust = 0));
    go(isParty() ? "lobby" : "teams");
  }

  /* ---------- Build my own ---------- */
  const build = { picks: [], theme: "", final: "random" };
  function renderBuilder() {
    $("#bankThemes").innerHTML = [["", "All"], ...THEMES.map((t) => [t, t])]
      .map(([t, label]) => `<button class="chip${build.theme === t ? " on" : ""}" data-bank-theme="${esc(t)}">${esc(label)}</button>`).join("");
    renderBankList();
    renderPicks();
    $("#finalSelect").innerHTML = `<option value="random">Random final question</option>` +
      FINALS.map((f) => `<option value="${esc(f.id)}"${build.final === f.id ? " selected" : ""}>${esc(f.theme)}: ${esc(f.category)}</option>`).join("");
  }
  function renderBankList() {
    const q = $("#bankSearch").value.trim().toLowerCase();
    const list = BANK.filter((c) => (!build.theme || c.theme === build.theme) &&
      (!q || `${c.name} ${c.theme} ${c.clues.map((x) => x.q).join(" ")}`.toLowerCase().includes(q)));
    const pickedNames = new Set(build.picks.map((id) => BANK.find((c) => c.id === id)?.name.toLowerCase()));
    $("#bankList").innerHTML = list.map((c) => {
      const picked = build.picks.includes(c.id), clash = !picked && pickedNames.has(c.name.toLowerCase());
      const full = build.picks.length >= 5;
      return `<button class="bank-row${picked ? " picked" : ""}" data-bank="${esc(c.id)}" ${!picked && (full || clash) ? "disabled" : ""}>
        <span class="bank-name">${esc(c.name)} <span class="bank-theme">${esc(c.theme)}</span></span>
        <span class="bank-sample">${esc(c.clues[0]?.q || "")}</span>
      </button>`;
    }).join("") || `<p class="empty">No categories match.</p>`;
  }
  function renderPicks() {
    const cats = build.picks.map((id) => BANK.find((c) => c.id === id)).filter(Boolean);
    $("#pickCount").textContent = `${cats.length} of 5`;
    $("#pickList").innerHTML = Array.from({ length: 5 }, (_, i) => cats[i]
      ? `<li class="pick"><span>${esc(cats[i].name)}</span><button class="link" data-unpick="${esc(cats[i].id)}" aria-label="Remove ${esc(cats[i].name)}">✕</button></li>`
      : `<li class="pick empty-slot">Pick a category</li>`).join("");
    $("#buildStart").disabled = cats.length < 5;
  }
  function buildGame() {
    const cats = build.picks.map((id) => BANK.find((c) => c.id === id)).filter(Boolean);
    if (cats.length < 5) return null;
    const final = build.final === "random" ? randomFinal("") : FINALS.find((f) => f.id === build.final);
    return { title: $("#buildTitle").value.trim() || "My game", categories: cats.map((c) => ({ name: c.name, clues: c.clues })), final };
  }

  /* ---------- Teams ---------- */
  function renderTeams() {
    $("#teamsGame").textContent = `${g().title}, ${mode().name} mode`;
    $("#teamList").innerHTML = state.teams.map((t) => `
      <li data-id="${esc(t.id)}" style="--c:${esc(t.color)}">
        <button class="swatch" data-act="color" aria-label="Change color for ${esc(t.name)}" title="Change color"></button>
        <input type="text" value="${esc(t.name)}" maxlength="20" aria-label="Team name">
        <button class="link" data-act="remove" aria-label="Remove ${esc(t.name)}">✕</button>
      </li>`).join("");
  }

  /* ---------- Wheel: who goes first ---------- */
  function wedge(i, n) {
    const s = 360 / n, a0 = (i * s * Math.PI) / 180, a1 = ((i + 1) * s * Math.PI) / 180;
    const p = (a) => `${(92 * Math.sin(a)).toFixed(2)} ${(-92 * Math.cos(a)).toFixed(2)}`;
    return n === 1 ? `M0 -92 A92 92 0 1 1 -0.01 -92 Z` : `M0 0 L${p(a0)} A92 92 0 ${s > 180 ? 1 : 0} 1 ${p(a1)} Z`;
  }
  function drawWheel(teams) {
    const n = teams.length, s = 360 / n, size = n > 6 ? 9 : n > 4 ? 11 : 13;
    $("#wheel").innerHTML = teams.map((t, i) => `
      <path d="${wedge(i, n)}" fill="${esc(t.color)}" stroke="#fff" stroke-width="2"/>
      <text style="fill:${TeamColors.textOn(t.color)}" transform="rotate(${i * s + s / 2}) translate(0 -54) rotate(${i * s + s / 2 < 180 ? -90 : 90})" font-size="${size}" text-anchor="middle" dominant-baseline="middle">${esc(t.name.length > 12 ? t.name.slice(0, 11) + "…" : t.name)}</text>`).join("") +
      `<circle r="14" fill="#fff"/>`;
  }
  function showWheel() {
    const w = ui.wheel;
    $("#wheelModal").hidden = !w;
    if (!w) return;
    drawWheel(w.teams);
    const el = $("#wheel");
    el.style.transition = w.spinning && !reducedMotion() ? "" : "none";
    el.style.transform = `rotate(${w.rot}deg)`;
    $("#wheelResult").textContent = w.result || "";
    $("#wheelBtns").hidden = w.spinning || !!w.result;
    $("#wheelGo").hidden = !w.result;
  }
  function openWheel() {
    if (state.teams.length < 2) { startPlaying(); return; }
    ui.wheel = { teams: state.teams.map((t) => ({ name: t.name, color: t.color })), rot: 0, spinning: false, result: "" };
    showWheel(); sync(); $("#wheelSpin").focus();
  }
  function spinWheel() {
    const n = state.teams.length, s = 360 / n, k = Math.floor(Math.random() * n);
    const jitter = (Math.random() - 0.5) * s * 0.6;
    ui.wheel.rot = 360 * 6 - (k * s + s / 2) + jitter;
    ui.wheel.spinning = true;
    showWheel(); sync();
    setTimeout(() => {
      checkpoint();
      state.teams = [...state.teams.slice(k), ...state.teams.slice(0, k)]; // clockwise from the winner
      state.turn = state.teams[0].id;
      ui.wheel.spinning = false;
      ui.wheel.result = `${state.teams[0].name} goes first!`;
      showWheel(); save(); $("#wheelPlay").focus();
    }, reducedMotion() ? 50 : 4700);
  }
  function startPlaying() {
    ui.wheel = null; showWheel();
    if (!state.turn || !state.teams.some((t) => t.id === state.turn)) state.turn = state.teams[0]?.id;
    go("board");
  }

  /* ---------- Board ---------- */
  function renderBoard() {
    const b = $("#board");
    b.style.setProperty("--cols", Math.max(g().categories.length, 1));
    b.style.setProperty("--rows", g().values.length);
    let html = g().categories.map((c) => `<div class="cat">${esc(c.name)}</div>`).join("");
    g().values.forEach((v, i) => g().categories.forEach((c, ci) => {
      const used = c.clues[i]?.used;
      html += `<button class="tile${used ? " used" : ""}" data-c="${ci}" data-i="${i}" aria-label="${esc(c.name)} for ${v}${used ? ", played" : ""}">${v}</button>`;
    }));
    b.innerHTML = html;
    glowPick();
    const total = g().categories.length * g().values.length, left = total - playedCount();
    $("#randomBtn").disabled = !left || !!ui.pick;
    $("#cleared").hidden = left > 0;
    $("#boardLeft").textContent = left ? `${turnTeam()?.name || ""} picks next. ${left} question${left === 1 ? "" : "s"} left.` : "Board cleared";
  }

  /* ---------- Random pick: a short shuffle across the unplayed tiles, then open one ---------- */
  function glowPick() {
    $$(".tile").forEach((t) => t.classList.toggle("pick-glow", !!ui.pick && +t.dataset.c === ui.pick.c && +t.dataset.i === ui.pick.i));
  }
  function randomPick() {
    if (ui.pick || ui.open || state.screen !== "board" || !g()) return;
    const left = [];
    g().categories.forEach((c, ci) => c.clues.forEach((x, i) => { if (!x.used) left.push({ c: ci, i }); }));
    if (!left.length) return;
    const chosen = left[Math.floor(Math.random() * left.length)];
    if (reducedMotion()) { openClue(chosen.c, chosen.i); return; }
    // Steps slow down and add up to about 1.5 seconds; the last one lands on the chosen tile.
    const waits = [70, 70, 80, 80, 90, 100, 110, 130, 150, 170, 200, 250];
    let step = 0, last = null;
    const next = () => {
      if (state.screen !== "board" || ui.open) { ui.pick = null; glowPick(); sync(); return; }
      if (step === waits.length) { ui.pick = null; openClue(chosen.c, chosen.i); return; }
      const others = left.filter((x) => x !== last);
      last = step === waits.length - 1 || !others.length ? chosen : others[Math.floor(Math.random() * others.length)];
      ui.pick = { c: last.c, i: last.i };
      $("#randomBtn").disabled = true; glowPick(); sync();
      setTimeout(next, waits[step++]);
    };
    next();
  }

  /* ---------- Scoreboard ---------- */
  function renderScores(bumpId) {
    const showTurn = state.screen === "board" && g();
    const turnId = turnTeam()?.id;
    $("#scoreboard").classList.toggle("many", state.teams.length > 6);
    $("#scoreboard").innerHTML = state.teams.map((t) => {
      const s = score(t), isTurn = showTurn && t.id === turnId;
      return `<div class="score${t.id === bumpId ? " bump" : ""}${isTurn ? " turn" : ""}" style="--c:${esc(t.color)}" data-id="${esc(t.id)}"${isTurn ? ' aria-current="true"' : ""}>
        ${isTurn ? '<span class="turn-label">Your turn</span>' : ""}
        <button class="name" data-act="turn" title="Make it ${esc(t.name)}'s turn">${esc(t.name)}</button>
        <button class="pts${s < 0 ? " neg" : ""}" data-act="setscore" title="Click to fix score">${s}</button>
      </div>`;
    }).join("");
  }
  function setTurn(id) { checkpoint(); state.turn = id; save(); renderScores(); if (state.screen === "board") renderBoard(); }

  /* ---------- Clue ---------- */
  function openClue(c, i) {
    const clue = g().categories[c].clues[i];
    ui.open = { c, i, wasUsed: clue.used, lastCorrect: null };
    ui.revealed = false;
    ui.clueEnd = Date.now() + 30000;
    if (isParty()) party.startClue();
    showClue(); sync();
    if (!IS_TV) $("#revealBtn").focus();
  }
  // Draws the clue screen from ui (used by both windows).
  function showClue() {
    party.renderBuzz();
    if (!ui.open || !g()) { $("#clueModal").hidden = true; clearInterval(clueTimer); return; }
    const cat = g().categories[ui.open.c], clue = cat.clues[ui.open.i];
    const peek = !IS_TV && tvOpen && !ui.revealed;
    const done = clue.used || ui.revealed;
    $("#clueMeta").textContent = `${cat.name} for ${g().values[ui.open.i]}`;
    $("#clueQuestion").textContent = clue.q || "(No question)";
    $("#clueAnswer").textContent = clue.a || "(No answer)";
    $("#clueAnswer").hidden = !(ui.revealed || peek);
    $("#clueAnswer").classList.toggle("peek", peek);
    $("#revealBtn").hidden = ui.revealed;
    $("#revealBtn").textContent = tvOpen ? "Reveal on the TV" : "Reveal answer";
    $("#awardRows").hidden = !done || !!ui.open.race;
    const back = canBack();
    $("#doneBtn").classList.toggle("primary", back);
    $("#doneBtn").innerHTML = back ? "Back to board <kbd>B / Enter</kbd>" : "Back to board";
    const team = turnTeam();
    $("#clueTurn").textContent = team && !ui.open.wasUsed ? mode().hint(team) : "";
    $("#keysHint").textContent = ui.open.race ? (ui.revealed ? "Tap a check or a cross to change a call" : state.raceAll !== false ? "Every right answer scores, more for an earlier buzz. Close guesses wait for your call." : "Earliest right buzzer wins. Close guesses wait for your call.") : ui.revealed
      ? "Tap a check or a cross for each team, or press 1 to 9 (Shift for wrong)"
      : peek ? "Only this screen shows the answer. Press Space to reveal it on the TV." : "Press Space to reveal the answer";
    renderAward();
    $("#clueModal").hidden = false;
    startClueTimer();
    fit($("#clueQuestion"), $("#clueMain"));
  }
  // B / Enter go back only once the clue has been revealed or judged.
  function canBack() {
    if (!ui.open || !g()) return false;
    const clue = g().categories[ui.open.c].clues[ui.open.i];
    return ui.revealed || !!ui.open.judged || Object.values(clue.marks || {}).some(Boolean);
  }
  // Long text shrinks until it fits, so the action bar below never moves off screen.
  function fit(text, box) {
    if (!text || !box) return;
    text.style.fontSize = "";
    let px = parseFloat(getComputedStyle(text).fontSize);
    while (box.scrollHeight > box.clientHeight + 1 && px > 18) { px -= 2; text.style.fontSize = px + "px"; }
  }
  const fitScreens = () => { if (ui.open) fit($("#clueQuestion"), $("#clueMain")); else fit($(".final-q"), $(".final-body")); };
  addEventListener("resize", () => fitScreens());
  document.fonts?.ready.then(() => fitScreens());
  // 30s countdown, visual only: nothing happens when it hits 0.
  let clueTimer = null;
  function startClueTimer() {
    clearInterval(clueTimer);
    const bar = $("#clueBar"), out = $("#clueTime");
    const tick = () => {
      // Party mode: a 5s "Read" countdown, then the 30s clock, which stops while someone types.
      const o = ui.open, phase = isParty() ? o?.phase : "";
      if (o?.race && phase !== "read") { // Race: each guess round has its own 20 seconds
        const ms = phase === "guessing" ? Math.max(0, o.roundEnd - Date.now()) : 0;
        bar.style.transform = `scaleX(${ms / 20000})`;
        out.textContent = Math.ceil(ms / 1000);
        out.classList.toggle("low", ms <= 5000);
        return;
      }
      if (phase === "read") {
        bar.style.transform = "scaleX(1)";
        out.textContent = `Read ${Math.max(1, Math.ceil((o.readUntil - Date.now()) / 1000))}`;
        out.classList.remove("low");
        return;
      }
      const left = !phase || phase === "open" ? Math.max(0, (phase ? o.clueEnd : ui.clueEnd) - Date.now()) : o.left || 0;
      bar.style.transform = `scaleX(${left / 30000})`;
      out.textContent = Math.ceil(left / 1000);
      out.classList.toggle("low", left <= 5000);
      if (!left && !phase) clearInterval(clueTimer);
    };
    tick(); clueTimer = setInterval(tick, 100);
  }
  function renderAward() {
    const clue = g().categories[ui.open.c].clues[ui.open.i], turnId = turnTeam()?.id;
    $("#awardRows").classList.toggle("many", state.teams.length > 6);
    $("#awardRows").innerHTML = state.teams.map((t) => {
      const m = clue.marks?.[t.id] || 0;
      const isTurn = t.id === turnId && !ui.open.wasUsed;
      return `<div class="award${isTurn ? " turn" : ""}" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
        ${isTurn ? '<span class="turn-label">Your turn</span>' : ""}<span class="who">${esc(t.name)}</span>
        <button class="mark yes${m === 1 ? " on" : ""}" data-mark="1" aria-label="${esc(t.name)} correct">✓</button>
        <button class="mark no${m === -1 ? " on" : ""}" data-mark="-1" aria-label="${esc(t.name)} wrong">✕</button>
      </div>`;
    }).join("");
  }
  function toggleMark(teamId, val) {
    checkpoint();
    const clue = g().categories[ui.open.c].clues[ui.open.i];
    clue.marks = clue.marks || {};
    clue.marks[teamId] = clue.marks[teamId] === val ? 0 : val;
    clue.used = true;
    if (clue.marks[teamId] === 1) ui.open.lastCorrect = teamId;
    else if (ui.open.lastCorrect === teamId) ui.open.lastCorrect = state.teams.find((t) => clue.marks[t.id] === 1)?.id || null;
    if (isParty()) party.onMark(teamId, clue.marks[teamId]);
    save(); showClue(); renderScores(teamId);
  }
  // Race mode sets the open clue's points per team (they may be half values or penalties).
  function setPoints(points) {
    const clue = g().categories[ui.open.c].clues[ui.open.i];
    if (JSON.stringify(clue.pts || {}) !== JSON.stringify(points)) checkpoint();
    const scored = Object.keys(points).find((id) => points[id] > 0);
    clue.pts = points; clue.used = true;
    save(); renderScores(scored);
  }
  function reveal() { if (!ui.open) return; ui.revealed = true; if (isParty()) party.onReveal(); showClue(); sync(); $("#doneBtn").focus(); }
  function closeClue() {
    if (!ui.open) return;
    const clue = g().categories[ui.open.c].clues[ui.open.i];
    checkpoint();
    clue.used = true;
    if (!ui.open.wasUsed) state.turn = mode().nextTurn({ correctId: ui.open.lastCorrect, current: turnTeam()?.id, teams: state.teams }) || state.turn;
    ui.open = null; ui.revealed = false;
    showClue();
    renderBoard(); renderScores(); save();
  }

  /* ---------- Final round ---------- */
  let timer = null;
  function renderFinal() {
    const f = g().final;
    $("#finalCategory").textContent = f.category || "Final round";
    const st = $("#finalStage");
    const rows = (body) => `<div class="wager-list${state.teams.length > 5 ? " many" : ""}">${state.teams.map(body).join("")}</div>`;
    // Content shrinks (or scrolls); the action bar stays pinned underneath with a way back to the board.
    const layout = (body, buttons = "") => `<div class="final-body">${body}</div><div class="final-actions host-only">
      <button class="btn" data-go="board">Back to board${f.step === "answer" ? " <kbd>B / Enter</kbd>" : ""}</button>${buttons}</div>`;
    const peek = !IS_TV && tvOpen ? `<p class="clue-answer peek">${esc(f.a)}</p><p class="muted">Only this screen shows the answer.</p>` : "";
    const typedBy = (t) => (isParty() ? ui.finalAnswers?.[t.id] : null);
    const answersIn = isParty() ? `<p class="muted">${state.teams.filter(typedBy).length} of ${state.teams.length} teams have sent an answer from their phones.</p>` : "";

    if (f.step === "category") {
      st.innerHTML = layout(`<p class="muted">Each team secretly writes down a wager, up to their current score.</p>`, `<button class="btn primary big" data-final="wager">Enter wagers</button>`);
    } else if (f.step === "wager") {
      st.innerHTML = layout(IS_TV ? `<p class="muted">Teams are writing down their wagers.</p>` : rows((t) => {
        const max = Math.max(preFinalScore(t), 0);
        return `<div class="wager-row" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
          <strong>${esc(t.name)}</strong>
          <input type="number" min="0" max="${max}" step="1" value="${esc(f.wagers[t.id] ?? "")}" placeholder="0" aria-label="${esc(t.name)} wager" data-wager>
          <span class="hint">max ${max}</span>
        </div>`;
      }) + `<p id="wagerMsg" class="muted"></p>`, `<button class="btn" data-final="category">Back</button><button class="btn primary big" data-final="question">Show question</button>`);
    } else if (f.step === "question") {
      st.innerHTML = layout(`<p class="final-q">${esc(f.q) || "(No final question)"}</p>${peek}${answersIn}
        <p id="timerText" class="timer" aria-live="polite"></p>`, `<button class="btn" id="timerBtn">Start 30s timer</button><button class="btn primary big" data-final="answer">Reveal answer</button>`);
      runFinalTimer();
    } else if (f.step === "answer") {
      st.innerHTML = layout(`<p class="final-q">${esc(f.q)}</p>
        <p class="clue-answer">${esc(f.a) || "(No answer)"}</p>` +
        rows((t) => {
          const r = f.results[t.id] || 0, w = Number(f.wagers[t.id]) || 0;
          const a = typedBy(t), hint = !IS_TV && a && !r ? a.verdict : "";
          const verdict = a && !IS_TV ? `<span class="verdict ${a.verdict}">${{ match: "Match", close: "Close", nomatch: "No match" }[a.verdict]}</span>` : "";
          return `<div class="wager-row${isParty() ? " typed-row" : ""}" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
            <strong>${esc(t.name)} <span class="muted">bet ${w}</span>${isParty() ? `<em class="typed">${a ? `“${esc(a.text)}”` : "No answer sent"}</em>` : ""}</strong>${verdict}
            <button class="mark yes${r === 1 ? " on" : ""}${hint === "match" ? " suggest" : ""}" data-fres="1" aria-label="${esc(t.name)} correct">✓</button>
            <button class="mark no${r === -1 ? " on" : ""}${hint === "nomatch" ? " suggest" : ""}" data-fres="-1" aria-label="${esc(t.name)} wrong">✕</button>
            <span class="total">${score(t)}</span>
          </div>`;
        }), `<button class="btn" data-final="reset">Restart final</button><button class="btn primary big" data-final="finish">See winner</button>`);
    }
    fit($(".final-q"), $(".final-body"));
  }
  function finalStep(step) {
    const f = g().final;
    clearInterval(timer); ui.finalEnd = 0;
    if (step === "question") {
      let bad = null;
      $$("[data-wager]").forEach((inp) => {
        const id = inp.closest("[data-id]").dataset.id, t = state.teams.find((x) => x.id === id);
        const v = Math.floor(Number(inp.value) || 0), max = Math.max(preFinalScore(t), 0);
        if (v < 0 || v > max) bad = `${t.name} can bet between 0 and ${max}.`;
        f.wagers[id] = v;
      });
      if (bad) { $("#wagerMsg").textContent = bad; save(); return; }
    }
    if (step === "reset") { checkpoint(); f.wagers = {}; f.results = {}; step = "category"; renderScores(); if (isParty()) party.clearFinal(); }
    if (step === "finish") { go("end"); return; }
    f.step = step; renderFinal(); save();
  }
  function runFinalTimer() {
    clearInterval(timer);
    const out = $("#timerText");
    if (!ui.finalEnd || !out) return;
    const tick = () => {
      const s = Math.ceil(Math.max(0, ui.finalEnd - Date.now()) / 1000);
      if (out.isConnected) out.textContent = s > 0 ? s : "Time's up!";
      if (s <= 0) clearInterval(timer);
    };
    tick(); timer = setInterval(tick, 250);
  }

  /* ---------- End ---------- */
  function renderEnd() {
    const ranked = [...state.teams].sort((a, b) => score(b) - score(a));
    const top = ranked.length ? score(ranked[0]) : 0;
    const winners = ranked.filter((t) => score(t) === top);
    const solo = winners.length === 1 ? winners[0] : null;
    $("#winnerText").innerHTML = !ranked.length ? "No teams" : !solo ? "It's a tie!"
      : `<span class="winner-chip" style="--c:${esc(solo.color)};--ink-on:${TeamColors.textOn(solo.color)}">${esc(solo.name)} wins!</span>`;
    $("#standings").innerHTML = ranked.map((t) => `<li style="--c:${esc(t.color)}"><span>${esc(t.name)}</span><span>${score(t)}</span></li>`).join("");
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  /* ---------- TV window ---------- */
  function openTv() {
    const w = window.open(location.pathname + "?tv", "quiznight-tv", "popup,width=1280,height=720");
    if (!w) { ask("Your browser blocked the TV window. Allow pop-ups for this site, then try again."); return; }
    tvOpen = true; $("#tvBtn").textContent = "TV window is open";
    if (ui.open) showClue(); else if (state.screen === "final") renderFinal();
    setTimeout(sync, 400);
  }
  // TV side: mirror whatever the host sends.
  function applyRemote(msg) {
    state = msg.state; Object.assign(ui, msg.ui);
    const screen = ["lobby", "board", "final", "end"].includes(state.screen) && g() ? state.screen : "title";
    go(screen);
    showClue();
    showWheel();
    if (screen === "final") runFinalTimer();
  }
  if (chan) {
    chan.onmessage = ({ data }) => {
      if (IS_TV && data.state) applyRemote(data);
      if (IS_TV && data.ping) chan.postMessage({ hello: true }); // the host window was refreshed
      if (!IS_TV && data.hello) {
        tvOpen = true; $("#tvBtn").textContent = "TV window is open";
        if (ui.open) showClue(); else if (state.screen === "final") renderFinal();
        sync();
      }
      if (!IS_TV && data.bye) { tvOpen = false; $("#tvBtn").textContent = "Open TV window"; if (ui.open) showClue(); else if (state.screen === "final") renderFinal(); }
    };
  } else $("#tvBtn").hidden = true;

  /* ---------- Team color picker ---------- */
  // Colors another team already has are crossed out.
  function pickColor(current, used, onPick) {
    const modal = $("#colorModal");
    $("#colorGrid").innerHTML = TeamColors.all.map((c) => `<button class="color-chip${c.hex === current ? " on" : ""}" style="--c:${c.hex};--ink-on:${c.ink}" data-hex="${c.hex}" aria-label="${c.name}${used.includes(c.hex) ? ", taken" : ""}" ${used.includes(c.hex) ? "disabled" : ""}>${c.name}</button>`).join("");
    modal.hidden = false;
    modal.onclick = (e) => {
      const chip = e.target.closest("[data-hex]");
      if (!chip && e.target !== modal && !e.target.closest("#colorClose")) return;
      e.stopPropagation();
      modal.hidden = true;
      if (chip) onPick(chip.dataset.hex);
    };
  }

  /* ---------- Info panel ---------- */
  function openInfo() { $("#infoModal").hidden = false; $("#infoClose").focus(); }
  function closeInfo() { $("#infoModal").hidden = true; }

  /* ---------- Events ---------- */
  document.addEventListener("click", async (e) => {
    if (IS_TV) return;
    const t = e.target;
    if (t.closest("[data-info]")) { openInfo(); return; }
    if (t.id === "infoModal" || t.closest("#infoClose")) { closeInfo(); return; }

    const goBtn = t.closest("[data-go]");
    if (goBtn) { go(goBtn.dataset.go); return; }

    const modeBtn = t.closest("[data-mode]");
    if (modeBtn) { chooseMode(modeBtn.dataset.mode); return; }

    const game = t.closest("[data-game]");
    if (game) { startGame(GAMES[+game.dataset.game]); return; }

    const rnd = t.closest("[data-random]");
    if (rnd) {
      const game = randomGame(rnd.dataset.random);
      if (!game) ask("There aren't 5 different categories for that theme yet. Try another theme.");
      else startGame(game);
      return;
    }

    const bankTheme = t.closest("[data-bank-theme]");
    if (bankTheme) { build.theme = bankTheme.dataset.bankTheme; renderBuilder(); return; }
    const bankRow = t.closest("[data-bank]");
    if (bankRow) {
      const id = bankRow.dataset.bank;
      build.picks = build.picks.includes(id) ? build.picks.filter((x) => x !== id) : build.picks.length < 5 ? [...build.picks, id] : build.picks;
      renderBankList(); renderPicks(); return;
    }
    const unpick = t.closest("[data-unpick]");
    if (unpick) { build.picks = build.picks.filter((x) => x !== unpick.dataset.unpick); renderBankList(); renderPicks(); return; }

    const tile = t.closest(".tile");
    if (tile) { if (!ui.pick) openClue(+tile.dataset.c, +tile.dataset.i); return; }

    const mark = t.closest("[data-mark]");
    if (mark) { toggleMark(mark.closest("[data-id]").dataset.id, +mark.dataset.mark); return; }

    if (t.closest("[data-act=turn]")) { setTurn(t.closest("[data-id]").dataset.id); return; }
    if (t.closest("[data-act=setscore]")) {
      const team = state.teams.find((x) => x.id === t.closest("[data-id]").dataset.id);
      const v = await ask(`Set ${team.name}'s score to:`, { input: String(score(team)) });
      if (v === null || v.trim() === "" || !Number.isFinite(Number(v))) return;
      checkpoint(); team.adjust += Number(v) - score(team); save(); renderScores(team.id); return;
    }

    if (t.closest("[data-act=color]")) {
      const team = state.teams.find((x) => x.id === t.closest("[data-id]").dataset.id);
      pickColor(team.color, state.teams.filter((x) => x !== team).map((x) => x.color), (hex) => { checkpoint(); team.color = hex; save(); renderTeams(); renderScores(); });
      return;
    }

    if (t.closest("[data-act=remove]")) {
      if (state.teams.length <= 1) return;
      const id = t.closest("[data-id]").dataset.id;
      checkpoint(); state.teams = state.teams.filter((x) => x.id !== id);
      save(); renderTeams(); renderScores(); return;
    }

    const fin = t.closest("[data-final]");
    if (fin) { finalStep(fin.dataset.final); return; }
    const fres = t.closest("[data-fres]");
    if (fres) {
      checkpoint();
      const id = fres.closest("[data-id]").dataset.id, v = +fres.dataset.fres;
      g().final.results[id] = g().final.results[id] === v ? 0 : v;
      renderFinal(); renderScores(id); save(); return;
    }
    if (t.closest("#timerBtn")) { ui.finalEnd = Date.now() + 30000; runFinalTimer(); sync(); }
  });

  $("#playBtn").addEventListener("click", () => go("modes"));
  $("#resumeBtn").addEventListener("click", () => go("board"));
  $("#endGameBtn").addEventListener("click", async () => {
    if (!(await ask(`End "${g().title}"? Scores for this game will be cleared.`, { ok: "End game" }))) return;
    checkpoint(); state.game = null; state.teams.forEach((t) => (t.adjust = 0));
    save(); renderScores(); renderLibrary();
  });
  $("#search").addEventListener("input", renderLibrary);
  $("#bankSearch").addEventListener("input", renderBankList);
  $("#finalSelect").addEventListener("change", (e) => { build.final = e.target.value; });
  $("#buildStart").addEventListener("click", () => startGame(buildGame()));
  $("#startBtn").addEventListener("click", openWheel);
  $("#wheelSpin").addEventListener("click", spinWheel);
  $("#wheelSkip").addEventListener("click", () => { state.turn = state.teams[0]?.id; startPlaying(); });
  $("#wheelPlay").addEventListener("click", startPlaying);
  $("#undoBtn").addEventListener("click", undo);
  $("#randomBtn").addEventListener("click", randomPick);
  $("#fsBtn").addEventListener("click", toggleFullscreen);
  $("#tvBtn").addEventListener("click", openTv);
  $("#lobbyTv").addEventListener("click", openTv);
  $("#revealBtn").addEventListener("click", reveal);
  $("#closeClueBtn").addEventListener("click", closeClue);
  $("#doneBtn").addEventListener("click", closeClue);

  $("#addTeamForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#newTeamName").value.trim() || `Team ${state.teams.length + 1}`;
    checkpoint();
    state.teams.push({ id: uid(), name, color: TeamColors.firstFree(state.teams.map((t) => t.color)), adjust: 0 });
    $("#newTeamName").value = "";
    save(); renderTeams(); renderScores();
  });
  $("#teamList").addEventListener("input", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    state.teams.find((x) => x.id === li.dataset.id).name = e.target.value;
    save(); renderScores();
  });

  document.addEventListener("keydown", (e) => {
    const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
    if (e.key.toLowerCase() === "f" && !typing && !e.ctrlKey && !e.metaKey) { toggleFullscreen(); return; }
    if (IS_TV || !$("#dialog").hidden) return;
    if (!$("#infoModal").hidden) { if (e.key === "Escape") closeInfo(); return; }
    if (!$("#colorModal").hidden) { if (e.key === "Escape") $("#colorModal").hidden = true; return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); undo(); return; }
    // B or Enter: back to the board, once the clue or the final answer has been revealed or judged.
    const wantsBack = (e.key.toLowerCase() === "b" || e.key === "Enter") && !typing && !e.ctrlKey && !e.metaKey;
    if (wantsBack && (canBack() || (!ui.open && state.screen === "final" && g()?.final.step === "answer"))) {
      e.preventDefault();
      if (ui.open) closeClue(); else go("board");
      return;
    }
    if (!ui.open && e.key.toLowerCase() === "r" && !typing && !e.ctrlKey && !e.metaKey) { randomPick(); return; }
    if (!ui.open) return;
    if (e.key === "Escape") closeClue();
    else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); reveal(); }
    else {
      // 1-9 = that team got it right, Shift+1-9 = wrong
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
      const team = m && state.teams[Number(m[1]) - 1];
      if (team && !typing && !ui.open.race) toggleMark(team.id, e.shiftKey ? -1 : 1);
    }
  });

  const gamePaths = (window.GAME_FILES || []).map((f) => "games/" + f);
  loadScripts([...gamePaths, ...(window.BANK_FILES || [])]).then(() => {
    buildBank();
    if (IS_TV) {
      go("title");
      chan?.postMessage({ hello: true });
      addEventListener("beforeunload", () => chan?.postMessage({ bye: true }));
    } else {
      renderScores(); go("title"); // the site always opens on the title screen
      chan?.postMessage({ ping: true });
    }
  });
}
