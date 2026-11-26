/* Quiz Night: main app.
 * Plain JS, no build step. Games live in games/*.js and are listed in games/library.js.
 * Scores are COMPUTED (never stored) from:
 *   team.adjust (manual fix)  +  clue marks (+1 / -1 x clue value)  +  final result (+/- wager)
 */
{
  const STORE_KEY = "quizboard.v2";
  const COLORS = ["#ff5a5f", "#3ddc97", "#4ec9ff", "#c77dff", "#ff9f43", "#ff8fab", "#9be564", "#f4f6ff"];
  const DEFAULT_VALUES = [100, 200, 300, 400, 500];
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 9);

  /* ---------- Game library ---------- */
  // Each games/*.js file calls QuizGames.add({...}). Files are listed in games/library.js.
  const GAMES = [];
  window.QuizGames = { add: (g) => GAMES.push(g) };
  function loadGameFiles() {
    const files = window.GAME_FILES || [];
    return Promise.all(files.map((f) => new Promise((res) => {
      const s = document.createElement("script");
      s.src = "games/" + f; s.onload = s.onerror = res;
      document.head.appendChild(s);
    })));
  }

  /* ---------- State ---------- */
  function boardFromGame(g) {
    const values = (g.values && g.values.length ? g.values : DEFAULT_VALUES).map(Number);
    return {
      title: g.title, values,
      categories: (g.categories || []).map((c) => ({
        name: c.name || "",
        clues: values.map((_, i) => ({ q: c.clues?.[i]?.q || "", a: c.clues?.[i]?.a || "", used: false, marks: {} })),
      })),
      final: { category: g.final?.category || "", q: g.final?.q || "", a: g.final?.a || "", step: "category", wagers: {}, results: {} },
    };
  }
  const defaultTeams = () => ["Team 1", "Team 2"].map((name, i) => ({ id: uid(), name, color: COLORS[i], adjust: 0 }));

  let state;
  try { state = JSON.parse(localStorage.getItem(STORE_KEY)); } catch {}
  if (!state || !Array.isArray(state.teams)) state = { screen: "library", teams: defaultTeams(), game: null };
  const undoStack = [];

  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {} }
  function checkpoint() { undoStack.push(JSON.stringify(state)); if (undoStack.length > 60) undoStack.shift(); }
  function undo() {
    const prev = undoStack.pop();
    if (!prev) return;
    const screen = state.screen;
    state = JSON.parse(prev); state.screen = screen;
    save(); renderScores(); go(screen);
  }
  const g = () => state.game;
  const playedCount = () => g() ? g().categories.reduce((n, c) => n + c.clues.filter((x) => x.used).length, 0) : 0;

  /* ---------- Scoring ---------- */
  function score(team) {
    let total = team.adjust || 0;
    if (!g()) return total;
    g().categories.forEach((c) => c.clues.forEach((cl, i) => { total += (cl.marks?.[team.id] || 0) * g().values[i]; }));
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
  function go(screen) {
    if (!g() && screen !== "library") screen = "library";
    state.screen = screen; save();
    $$(".screen").forEach((s) => s.classList.toggle("on", s.id === "screen-" + screen));
    $("#topbar").hidden = screen === "library" || screen === "teams";
    $("#scoreboard").hidden = !["board", "final"].includes(screen);
    $("#gameTitle").textContent = g()?.title || "";
    $("#navBoard").hidden = screen === "board";
    $("#navFinal").hidden = screen === "final" || screen === "end";
    $("#boardLeft").textContent = "";
    document.title = g() && screen !== "library" ? g().title + " · Quiz Night" : "Quiz Night";
    ({ library: renderLibrary, teams: renderTeams, board: renderBoard, final: renderFinal, end: renderEnd })[screen]?.();
  }

  /* ---------- Library ---------- */
  function renderLibrary() {
    const resume = $("#resumeBtn");
    const inProgress = g() && playedCount() > 0;
    resume.hidden = !inProgress;
    $("#endGameBtn").hidden = !inProgress;
    if (inProgress) resume.innerHTML = `<span><strong>Continue</strong> ${esc(g().title)}</span><span class="muted">${playedCount()} of ${g().categories.length * g().values.length} played</span>`;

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
  async function pickGame(i) {
    const game = GAMES[i];
    if (g() && playedCount() > 0 && !(await ask(`Start "${game.title}"? This ends the game in progress.`, { ok: "Start" }))) return;
    checkpoint();
    state.game = boardFromGame(game);
    state.teams.forEach((t) => (t.adjust = 0));
    save(); renderScores(); go("teams");
  }

  /* ---------- Teams ---------- */
  function renderTeams() {
    $("#teamsGame").textContent = g().title;
    $("#teamList").innerHTML = state.teams.map((t) => `
      <li data-id="${esc(t.id)}" style="--c:${esc(t.color)}">
        <input type="text" value="${esc(t.name)}" maxlength="20" aria-label="Team name">
        <button class="link" data-act="remove" aria-label="Remove ${esc(t.name)}">✕</button>
      </li>`).join("");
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
    const total = g().categories.length * g().values.length, left = total - playedCount();
    $("#cleared").hidden = left > 0;
    $("#boardLeft").textContent = left ? `${left} question${left === 1 ? "" : "s"} left` : "Board cleared";
  }

  /* ---------- Scoreboard ---------- */
  function renderScores(bumpId) {
    $("#scoreboard").innerHTML = state.teams.map((t) => {
      const s = score(t);
      return `<div class="score${t.id === bumpId ? " bump" : ""}" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
        <div class="name">${esc(t.name)}</div>
        <button class="pts${s < 0 ? " neg" : ""}" data-act="setscore" title="Click to fix score">${s}</button>
      </div>`;
    }).join("");
  }

  /* ---------- Clue ---------- */
  let open = null;
  function openClue(c, i) {
    open = { c, i };
    const cat = g().categories[c], clue = cat.clues[i];
    $("#clueMeta").textContent = `${cat.name} for ${g().values[i]}`;
    $("#clueQuestion").textContent = clue.q || "(No question)";
    $("#clueAnswer").textContent = clue.a || "(No answer)";
    $("#clueAnswer").hidden = true;
    $("#revealBtn").hidden = false;
    $("#awardRows").hidden = !clue.used;
    $("#doneBtn").hidden = !clue.used;
    $("#keysHint").textContent = "Press Space to reveal the answer";
    renderAward();
    $("#clueModal").hidden = false;
    $("#revealBtn").focus();
    startClueTimer();
  }
  // 30s countdown, visual only: nothing happens when it hits 0.
  let clueTimer = null;
  function startClueTimer() {
    clearInterval(clueTimer);
    const bar = $("#clueBar"), out = $("#clueTime"), end = Date.now() + 30000;
    const tick = () => {
      const left = Math.max(0, end - Date.now());
      bar.style.transform = `scaleX(${left / 30000})`;
      out.textContent = Math.ceil(left / 1000);
      out.classList.toggle("low", left <= 5000);
      if (!left) clearInterval(clueTimer);
    };
    tick(); clueTimer = setInterval(tick, 100);
  }
  function renderAward() {
    const clue = g().categories[open.c].clues[open.i];
    $("#awardRows").innerHTML = state.teams.map((t) => {
      const m = clue.marks?.[t.id] || 0;
      return `<div class="award" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
        <span class="who">${esc(t.name)}</span>
        <button class="mark yes${m === 1 ? " on" : ""}" data-mark="1" aria-label="${esc(t.name)} correct">✓</button>
        <button class="mark no${m === -1 ? " on" : ""}" data-mark="-1" aria-label="${esc(t.name)} wrong">✕</button>
      </div>`;
    }).join("");
  }
  function toggleMark(teamId, val) {
    checkpoint();
    const clue = g().categories[open.c].clues[open.i];
    clue.marks = clue.marks || {};
    clue.marks[teamId] = clue.marks[teamId] === val ? 0 : val;
    clue.used = true;
    $("#awardRows").hidden = false;
    save(); renderAward(); renderScores(teamId);
  }
  function reveal() {
    $("#clueAnswer").hidden = false; $("#revealBtn").hidden = true; $("#awardRows").hidden = false; $("#doneBtn").hidden = false;
    $("#keysHint").textContent = "Tap a check or a cross for each team, or press 1 to 9 (Shift for wrong)";
    $("#doneBtn").focus();
  }
  function closeClue() {
    if (!open) return;
    clearInterval(clueTimer);
    const clue = g().categories[open.c].clues[open.i];
    if (!clue.used) { checkpoint(); clue.used = true; }
    open = null; $("#clueModal").hidden = true;
    save(); renderBoard();
  }

  /* ---------- Final round ---------- */
  let timer = null;
  function renderFinal() {
    const f = g().final;
    $("#finalCategory").textContent = f.category || "Final round";
    const st = $("#finalStage");
    const rows = (body) => `<div class="wager-list">${state.teams.map(body).join("")}</div>`;

    if (f.step === "category") {
      st.innerHTML = `<p class="muted">Each team secretly writes down a wager, up to their current score.</p>
        <div class="row center"><button class="btn" data-go="board">Back to board</button><button class="btn primary big" data-final="wager">Enter wagers</button></div>`;
    } else if (f.step === "wager") {
      st.innerHTML = rows((t) => {
        const max = Math.max(preFinalScore(t), 0);
        return `<div class="wager-row" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
          <strong>${esc(t.name)}</strong>
          <input type="number" min="0" max="${max}" step="1" value="${esc(f.wagers[t.id] ?? "")}" placeholder="0" aria-label="${esc(t.name)} wager" data-wager>
          <span class="hint">max ${max}</span>
        </div>`;
      }) + `<p id="wagerMsg" class="muted"></p>
        <div class="row center"><button class="btn" data-final="category">Back</button><button class="btn primary big" data-final="question">Show question</button></div>`;
    } else if (f.step === "question") {
      st.innerHTML = `<p class="final-q">${esc(f.q) || "(No final question)"}</p>
        <p id="timerText" class="timer" aria-live="polite"></p>
        <div class="row center"><button class="btn" id="timerBtn">Start 30s timer</button><button class="btn primary big" data-final="answer">Reveal answer</button></div>`;
    } else if (f.step === "answer") {
      st.innerHTML = `<p class="final-q">${esc(f.q)}</p>
        <p class="clue-answer">${esc(f.a) || "(No answer)"}</p>` +
        rows((t) => {
          const r = f.results[t.id] || 0, w = Number(f.wagers[t.id]) || 0;
          return `<div class="wager-row" style="--c:${esc(t.color)}" data-id="${esc(t.id)}">
            <strong>${esc(t.name)} <span class="muted">· bet ${w}</span></strong>
            <button class="mark yes${r === 1 ? " on" : ""}" data-fres="1" aria-label="${esc(t.name)} correct">✓</button>
            <button class="mark no${r === -1 ? " on" : ""}" data-fres="-1" aria-label="${esc(t.name)} wrong">✕</button>
            <span class="total">${score(t)}</span>
          </div>`;
        }) + `<div class="row center"><button class="btn" data-final="reset">Restart final</button><button class="btn primary big" data-final="finish">See winner</button></div>`;
    }
  }
  function finalStep(step) {
    const f = g().final;
    clearInterval(timer);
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
    if (step === "reset") { checkpoint(); f.wagers = {}; f.results = {}; step = "category"; renderScores(); }
    if (step === "finish") { go("end"); return; }
    f.step = step; save(); renderFinal();
  }
  function startTimer() {
    let s = 30; clearInterval(timer);
    const out = $("#timerText"); out.textContent = s;
    timer = setInterval(() => { s--; if (out.isConnected) out.textContent = s > 0 ? s : "Time's up!"; if (s <= 0) clearInterval(timer); }, 1000);
  }

  /* ---------- End ---------- */
  function renderEnd() {
    const ranked = [...state.teams].sort((a, b) => score(b) - score(a));
    const top = ranked.length ? score(ranked[0]) : 0;
    const winners = ranked.filter((t) => score(t) === top);
    $("#winnerText").textContent = !ranked.length ? "No teams" : winners.length > 1 ? "It's a tie!" : `${winners[0].name} wins!`;
    $("#standings").innerHTML = ranked.map((t) => `<li style="--c:${esc(t.color)}"><span>${esc(t.name)}</span><span>${score(t)}</span></li>`).join("");
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  }

  /* ---------- Events ---------- */
  document.addEventListener("click", async (e) => {
    const t = e.target;
    const goBtn = t.closest("[data-go]");
    if (goBtn) { go(goBtn.dataset.go); return; }

    const game = t.closest("[data-game]");
    if (game) { pickGame(+game.dataset.game); return; }

    const tile = t.closest(".tile");
    if (tile) { openClue(+tile.dataset.c, +tile.dataset.i); return; }

    const mark = t.closest("[data-mark]");
    if (mark) { toggleMark(mark.closest("[data-id]").dataset.id, +mark.dataset.mark); return; }

    if (t.closest("[data-act=setscore]")) {
      const team = state.teams.find((x) => x.id === t.closest("[data-id]").dataset.id);
      const v = await ask(`Set ${team.name}'s score to:`, { input: String(score(team)) });
      if (v === null || v.trim() === "" || !Number.isFinite(Number(v))) return;
      checkpoint(); team.adjust += Number(v) - score(team); save(); renderScores(team.id); return;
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
      save(); renderFinal(); renderScores(id); return;
    }
    if (t.closest("#timerBtn")) startTimer();
  });

  $("#resumeBtn").addEventListener("click", () => go("board"));
  $("#endGameBtn").addEventListener("click", async () => {
    if (!(await ask(`End "${g().title}"? Scores for this game will be cleared.`, { ok: "End game" }))) return;
    checkpoint(); state.game = null; state.teams.forEach((t) => (t.adjust = 0));
    save(); renderScores(); renderLibrary();
  });
  $("#search").addEventListener("input", renderLibrary);
  $("#startBtn").addEventListener("click", () => go("board"));
  $("#undoBtn").addEventListener("click", undo);
  $("#fsBtn").addEventListener("click", toggleFullscreen);
  $("#revealBtn").addEventListener("click", reveal);
  $("#closeClueBtn").addEventListener("click", closeClue);
  $("#doneBtn").addEventListener("click", closeClue);

  $("#addTeamForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#newTeamName").value.trim() || `Team ${state.teams.length + 1}`;
    checkpoint();
    state.teams.push({ id: uid(), name, color: COLORS[state.teams.length % COLORS.length], adjust: 0 });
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
    if (!$("#dialog").hidden) return;
    const typing = ["INPUT", "TEXTAREA"].includes(e.target.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); undo(); return; }
    if (e.key.toLowerCase() === "f" && !typing && !e.ctrlKey && !e.metaKey) { toggleFullscreen(); return; }
    if (!open) return;
    if (e.key === "Escape") closeClue();
    else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); reveal(); }
    else {
      // 1-9 = that team got it right, Shift+1-9 = wrong
      const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || "");
      const team = m && state.teams[Number(m[1]) - 1];
      if (team && !typing) toggleMark(team.id, e.shiftKey ? -1 : 1);
    }
  });

  loadGameFiles().then(() => { renderScores(); go(state.screen || "library"); });
}
