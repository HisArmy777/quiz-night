/* Party (phones join) mode, host side: player split, room, lobby, team colors, the clue round
 * (read time, buzzers, typed answers, verdicts, steals) and the final round.
 * Only active when state.mode === "party". The TV window reuses the render functions from ui.party /
 * ui.open / ui.finalAnswers and never talks to the server.
 *
 * Clue round, in ui.open: phase "read" -> "open" -> "answering" -> "judging" -> "closed".
 * A wrong answer reopens ("open") for the other teams with the time that was left. */
window.PartyHost = (app) => {
  const READ = 5000, CLUE = 30000, TYPE = 15000, GRACE = 2500;
  const LIVE = "https://hisarmy777.github.io/quiz-night/";
  const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const VERDICTS = { match: "Match", close: "Close", nomatch: "No match" };
  const $ = (s) => document.querySelector(s);
  const esc = app.esc;
  const st = () => app.state();
  const isParty = () => app.isPhones(); // Party and Race share the room, lobby and final round
  const path = (p = "") => `rooms/${st().party.code}${p}`;
  let net = null, offs = [], room = null, answers = null, watching = "", connecting = false;
  let lastView = "", lastTitle = "", seenWagers = {}, count = 0, drawn = "", rulesOld = false, result = null;

  const joinUrl = (code) => {
    const base = location.protocol === "file:" ? LIVE : location.href;
    const u = new URL("join.html", base);
    u.searchParams.set("r", code);
    if (new URLSearchParams(location.search).has("mock")) u.searchParams.set("mock", "1");
    return u.href;
  };

  /* ---------- How many players, how to split ---------- */
  function splits(n) {
    const all = [];
    for (let k = n; k >= 2; k--) {
      const base = Math.floor(n / k), extra = n % k;
      all.push(Array.from({ length: k }, (_, i) => base + (i < extra ? 1 : 0)));
    }
    const even = all.filter((s) => s[0] === s.at(-1));
    return [...even, ...all.filter((s) => s[0] !== s.at(-1)).reverse()];
  }
  function label(s) {
    if (s.every((x) => x === 1)) return `${s.length} solo players`;
    if (s.every((x) => x === s[0])) return `${s.length} teams of ${s[0]}`;
    if (s.length === 2) return `Teams of ${s[0]} and ${s[1]}`;
    return `${s.length} teams: ${s.join(", ")}`;
  }
  function renderSplit() {
    const p = st().party;
    if (!count && p?.sizes) count = p.sizes.reduce((a, b) => a + b, 0);
    $("#countChips").innerHTML = Array.from({ length: 14 }, (_, i) => i + 2)
      .map((n) => `<button class="chip count${n === count ? " on" : ""}" data-count="${n}">${n}</button>`).join("");
    $("#splitTitle").hidden = !count;
    $("#splitList").innerHTML = count ? splits(count).map((s) => `
      <button class="split-card" data-split="${s.join("-")}">
        <span class="split-name">${esc(label(s))}</span>
        <span class="split-boxes" aria-hidden="true">${s.map((size, i) => `<span style="--c:${TeamColors.nth(i)}">${size}</span>`).join("")}</span>
      </button>`).join("") : "";
    const keep = $("#keepTeams");
    keep.hidden = !p?.sizes;
    if (p?.sizes) keep.textContent = `Keep current teams (${label(p.sizes)}${p.code ? `, room ${p.code}` : ""})`;
  }
  async function choose(sizes) {
    if (st().game && app.playedCount() > 0 && !(await app.ask("New teams end the game in progress. Continue?", { ok: "Continue" }))) return;
    app.checkpoint();
    const s = st();
    if (!s.teamsBackup) s.teamsBackup = s.teams;
    drop();
    s.teams = sizes.map((size, i) => ({ id: app.uid(), key: "t" + i, size, auto: true, name: size === 1 ? `Player ${i + 1}` : `Team ${i + 1}`, color: TeamColors.nth(i), adjust: 0 }));
    s.party = { sizes, code: null };
    s.game = null; s.turn = null;
    app.ui.party = null;
    app.go("library");
  }
  const unwatch = () => { offs.forEach((f) => f()); offs = []; };
  // Answers and the public title go first: the rules only let the host delete them while the room exists.
  async function removeRoom(code) {
    for (const p of [`answers/${code}`, `public/${code}`, `rooms/${code}`]) await net.remove(p).catch(() => {});
  }
  // Leave the old room behind when new teams are chosen.
  function drop() {
    const code = st().party?.code;
    unwatch(); room = answers = result = null; watching = ""; lastView = lastTitle = ""; seenWagers = {}; drawn = "";
    if (net && code) removeRoom(code);
  }

  /* ---------- Room ---------- */
  async function ensureRoom() {
    const p = st().party;
    if (app.IS_TV || !p || connecting || (watching && watching === p.code)) return;
    connecting = true;
    setStatus("connecting");
    try {
      net = await PartyNet.connect("host");
      if (!p.code) await createRoom(p);
      listen(p.code);
    } catch (e) {
      console.warn("Party mode:", e?.message || e);
      setStatus("error", PartyNet.explain(e));
    }
    connecting = false;
  }
  async function createRoom(p) {
    const slots = {};
    p.sizes.forEach((size, i) => { for (let n = 0; n < size; n++) slots[`t${i}s${n}`] = true; });
    let error;
    for (let tries = 0; tries < 5; tries++) {
      const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
      try {
        const view = buildView("lobby");
        await net.set(`rooms/${code}`, { meta: { host: net.uid, created: net.TIME, slots }, view });
        p.code = code; lastView = JSON.stringify(view);
        app.save(); cleanOld(code);
        return;
      } catch (e) { error = e; }
    }
    throw error;
  }
  // This laptop remembers the rooms it made and deletes any that are a day old.
  async function cleanOld(newCode) {
    const KEY = "quiznight.rooms", keep = [];
    let made = [];
    try { made = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
    for (const r of made) {
      if (Date.now() - r.at < 24 * 3600 * 1000) keep.push(r);
      else removeRoom(r.code);
    }
    keep.push({ code: newCode, at: Date.now() });
    try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch {}
  }
  function listen(code) {
    unwatch(); watching = code; lastView = lastTitle = ""; answers = null; rulesOld = false;
    const gone = () => { // room expired or was removed: make a fresh one
      if (st().party?.code !== code) return;
      unwatch(); watching = ""; room = null; st().party.code = null; drawn = "";
      setTimeout(ensureRoom, 0);
    };
    offs.push(net.watch(`rooms/${code}`, (data) => {
      if (!data?.meta) return gone();
      room = data;
      onRoom();
    }, gone));
    offs.push(net.watch(`answers/${code}`, (data) => { answers = data; if (room) onRoom(); }, () => { rulesOld = true; if (room) onRoom(); }));
  }
  function roster() {
    return Object.entries(room?.players || {}).map(([uid, p]) => {
      const ok = p.slot && room.slots?.[p.slot] === uid;
      return { uid, name: p.name, team: ok ? p.slot.split("s")[0] : null, slot: ok ? p.slot : null };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  function setStatus(status, error = "") {
    const code = st().party?.code || "";
    const warn = rulesOld ? "Typed answers and colors need the new database rules published in Firebase." : "";
    app.ui.party = { status, error, warn, code, url: code ? joinUrl(code) : "", roster: roster(), sizes: st().party?.sizes || [] };
    if (st().screen === "lobby") renderLobby();
    app.sync();
  }
  function onRoom() {
    const people = roster(), s = st();
    let changed = false;
    s.teams.forEach((t, i) => {
      if (!t.auto || t.size !== 1) return;
      const name = people.find((p) => p.team === t.key)?.name || `Player ${i + 1}`;
      if (t.name !== name) { t.name = name; changed = true; }
    });
    if (applyColors(people)) changed = true;
    setStatus("ready");
    if (changed) { app.renderScores(); app.save(); }
    if (app.ui.open?.race) race.onData(answers);
    else { onBuzz(people); onAnswer(); }
    onWagers();
    onFinalAnswers(people);
    publish();
  }

  /* ---------- Team colors ---------- */
  // Picked colors win, then teams with players, then empty teams; no two teams share one.
  function applyColors(people) {
    const claims = room.colors || {}, used = [];
    let changed = false;
    const rank = (t) => (claims[t.key] ? 0 : people.some((p) => p.team === t.key) ? 1 : 2);
    [...st().teams].sort((a, b) => rank(a) - rank(b)).forEach((t) => {
      let hex = TeamColors.byId(claims[t.key])?.hex || t.color;
      if (used.includes(hex)) hex = TeamColors.firstFree([...used, ...Object.values(claims).map((c) => TeamColors.byId(c)?.hex)]);
      used.push(hex);
      if (t.color !== hex) { t.color = hex; changed = true; }
    });
    return changed;
  }
  function pickColor(key) {
    const t = st().teams.find((x) => x.key === key);
    const used = st().teams.filter((x) => x.key !== key).map((x) => x.color);
    app.pickColor(t.color, used, (hex) => {
      const id = TeamColors.byHex(hex).id, old = room?.colors?.[key];
      t.color = hex; app.save(); app.renderScores(); renderLobby();
      if (!net || !room) return;
      const update = { [path(`/colors/${key}`)]: id, [path(`/colorTaken/${id}`)]: key };
      if (old && old !== id) update[path(`/colorTaken/${old}`)] = null;
      net.update(update).catch((e) => { console.warn("Color:", e?.message || e); rulesOld = true; setStatus("ready"); });
    });
  }

  /* ---------- The clue round ---------- */
  const teamOf = (key) => st().teams.find((t) => t.key === key);
  const clueNow = () => app.ui.open && st().game?.categories[app.ui.open.c].clues[app.ui.open.i];
  function redraw() { app.refreshClue(); app.sync(); }
  function openRound(o, ms) {
    Object.assign(o, { key: app.uid(), phase: "open", clueEnd: Date.now() + ms, left: null, who: null, text: null, verdict: null });
  }
  const isRace = () => st().mode === "race";
  const race = PartyRace({ app, roster: () => roster(), buzzes: () => room?.rbuzz, redraw, setResult: (r) => { result = r; } });
  function startClue() {
    const o = app.ui.open;
    result = null;
    if (isRace()) return race.start();
    if (o.wasUsed) { Object.assign(o, { phase: "closed", left: 0, out: [] }); return; }
    const now = Date.now();
    Object.assign(o, { phase: "read", key: app.uid(), readUntil: now + READ, clueEnd: now + READ + CLUE, out: [], who: null, judged: null, last: null });
  }
  // Teams that could still answer: they have a player, haven't missed and haven't scored.
  function stillIn() {
    const o = app.ui.open, marks = clueNow()?.marks || {}, people = roster();
    return st().teams.filter((t) => !o.out.includes(t.key) && !marks[t.id] && people.some((p) => p.team === t.key));
  }
  function tick() {
    const o = app.ui.open;
    if (app.IS_TV || !isParty() || !o?.phase) return;
    if (o.race) return race.tick();
    const now = Date.now();
    if (o.phase === "read" && now >= o.readUntil) { o.phase = "open"; redraw(); }
    else if (o.phase === "open" && now >= o.clueEnd) { o.phase = "closed"; o.left = 0; redraw(); }
    else if (o.phase === "answering") {
      if (now >= o.answerUntil + GRACE) judge("");
      else if (Math.ceil((o.answerUntil - now) / 1000) !== o.shown) renderBuzz();
    }
  }
  setInterval(tick, 100);
  function onBuzz(people) {
    const o = app.ui.open;
    if (!o || o.phase !== "open") return;
    for (const [uid] of Object.entries(room.buzz?.[o.key] || {}).sort((a, b) => a[1] - b[1])) {
      const p = people.find((x) => x.uid === uid), t = p?.team && teamOf(p.team);
      if (!t || o.out.includes(t.key)) continue;
      Object.assign(o, { phase: "answering", left: Math.max(0, o.clueEnd - Date.now()), answerUntil: Date.now() + TYPE, who: { uid, name: p.name, key: t.key, teamId: t.id } });
      redraw();
      return;
    }
  }
  function onAnswer() {
    const o = app.ui.open;
    if (!o || o.phase !== "answering") return;
    const sent = answers?.buzz?.[o.key]?.[o.who.uid];
    if (sent) judge(sent.text || "");
  }
  function judge(text) {
    const o = app.ui.open, clue = clueNow();
    o.phase = "judging"; o.text = text;
    o.verdict = AnswerCheck.check(text, clue.a, { alt: clue.alt, question: clue.q });
    redraw();
    if (o.verdict === "match" && st().autoAward !== false) { o.autoNext = true; app.mark(o.who.teamId, 1); }
  }
  // Called by the app after the host (or auto-award) marks a team on the open clue.
  function onMark(teamId, val) {
    const o = app.ui.open, t = st().teams.find((x) => x.id === teamId);
    if (!o?.phase || !t) return;
    const auto = !!o.autoNext;
    o.autoNext = false;
    const answering = o.who?.teamId === teamId && (o.phase === "answering" || o.phase === "judging");
    if (val === 0) { // undo
      result = null;
      o.out = o.out.filter((k) => k !== t.key);
      if (o.judged?.teamId === teamId) { Object.assign(o, o.judged.before); o.judged = null; o.last = null; }
      return;
    }
    const points = val * st().game.values[o.i];
    result = { n: app.uid(), team: t.key, right: val === 1, points };
    if (answering) o.judged = { teamId, right: val === 1, auto, before: { phase: "judging", who: o.who, text: o.text || "", verdict: o.verdict || "nomatch", left: o.left, key: o.key } };
    if (val === 1) { o.phase = "closed"; return; }
    if (!o.out.includes(t.key)) o.out.push(t.key);
    if (!answering) return;
    o.last = { name: o.who.name, text: o.text || "" };
    if (o.left > 500 && stillIn().length) openRound(o, o.left);
    else o.phase = "closed";
  }
  function onReveal() {
    const o = app.ui.open;
    if (!o?.phase) return;
    if (o.race) return race.onReveal();
    if (o.phase === "open") o.left = Math.max(0, o.clueEnd - Date.now());
    if (o.phase === "read") o.left = CLUE;
    o.phase = "closed";
  }
  function resetBuzz() {
    const o = app.ui.open;
    if (!o) return;
    result = null; o.out = []; o.judged = null; o.last = null;
    openRound(o, CLUE);
    redraw();
  }
  // The strip under the question. The TV only shows what was typed once the answer is revealed.
  function renderBuzz() {
    const box = $("#buzzBox"), o = app.ui.open;
    box.hidden = !isParty() || !o?.phase;
    $("#autoToggle").hidden = !!o?.race;
    box.classList.toggle("racing", !!o?.race);
    if (box.hidden) return;
    if (o.race) { $("#buzzReset").hidden = true; return race.render(); }
    const t = o.who && teamOf(o.who.key), solo = t?.size === 1;
    const banner = (words) => `<span class="buzz-first" style="--c:${esc(t.color)};--ink-on:${TeamColors.textOn(t.color)}"><strong>${esc(o.who.name)}</strong> ${words}${solo ? "" : ` for ${esc(t.name)}`}</span>`;
    const typed = (text) => (!app.IS_TV || app.ui.revealed ? `<p class="typed">${text ? `“${esc(text)}”` : "No answer typed"}</p>` : "");
    let html = "";
    if (o.phase === "read") html = "Read the question. Buzzers open in a moment.";
    else if (o.phase === "open") {
      html = o.last ? `<span>${esc(o.last.name)} missed it. Buzzers are open for the others.</span>${typed(o.last.text)}` : "Buzzers are open";
    } else if (o.phase === "answering") {
      o.shown = Math.max(0, Math.ceil((o.answerUntil - Date.now()) / 1000));
      html = banner("is answering") + `<span>${o.shown} seconds to type</span>`;
    } else if (o.who && o.phase === "judging") {
      html = banner("answered") + typed(o.text) + `<span class="verdict ${o.verdict} host-only">${VERDICTS[o.verdict]}</span>
        <span class="row center host-only"><button class="btn judge yes" data-judge="1">Right</button><button class="btn judge no" data-judge="-1">Wrong</button></span>`;
    } else if (o.judged && t) {
      html = banner(o.judged.right ? "got it" : "missed it") + typed(o.text) +
        `<span class="host-only">${o.judged.auto ? `Points added automatically. ` : ""}<button class="btn small" data-undo>Undo</button></span>`;
    } else html = o.wasUsed ? "" : o.left === 0 ? "Time's up" : "Buzzers are closed";
    $("#buzzLine").innerHTML = html;
    $("#buzzReset").hidden = o.phase !== "closed" || app.ui.revealed;
    $("#autoToggle").textContent = `Auto-award: ${st().autoAward !== false ? "on" : "off"}`;
  }

  /* ---------- Final round ---------- */
  function onWagers() {
    const g = st().game;
    if (!g || g.final.step !== "wager" || st().screen !== "final") return;
    let changed = false;
    st().teams.forEach((t) => {
      const w = room.wagers?.[t.key];
      if (!w || seenWagers[t.key] === w.amount) return;
      seenWagers[t.key] = w.amount; g.final.wagers[t.id] = w.amount; changed = true;
      const input = document.querySelector(`.wager-row[data-id="${t.id}"] input`);
      if (input) { input.value = w.amount; input.closest(".wager-row").classList.add("in"); }
    });
    if (changed) app.save();
  }
  function onFinalAnswers(people) {
    const g = st().game;
    if (!g || st().screen !== "final") return;
    const list = {};
    st().teams.forEach((t) => {
      const a = answers?.final?.[t.key];
      if (!a) return;
      list[t.id] = { text: a.text, by: people.find((p) => p.uid === a.by)?.name || "", verdict: AnswerCheck.check(a.text, g.final.a, { alt: g.final.alt, question: g.final.q }) };
    });
    if (JSON.stringify(list) === JSON.stringify(app.ui.finalAnswers || {})) return;
    app.ui.finalAnswers = list;
    app.refreshFinal(); app.sync();
  }
  function clearFinal() {
    seenWagers = {}; app.ui.finalAnswers = {};
    if (!net || !st().party?.code) return;
    net.remove(path("/wagers")).catch(() => {});
    net.remove(`answers/${st().party.code}/final`).catch(() => {});
  }

  /* ---------- What phones see ---------- */
  function buildView(status) {
    const s = st(), g = s.game, o = app.ui.open;
    const teams = {};
    s.teams.forEach((t) => {
      const sc = g ? app.score(t) : 0;
      teams[t.key] = { name: t.name, color: t.color, size: t.size, score: sc, max: g ? Math.max(app.preFinalScore(t), 0) : 0 };
    });
    const inFinal = s.screen === "final" && g;
    const onClue = o?.phase && g && s.screen === "board";
    const view = {
      status, mode: s.mode, teams, title: g?.title || "", turn: (s.turn && s.teams.find((t) => t.id === s.turn)?.key) || "",
      buzzKey: onClue && !o.race && ["open", "answering", "judging"].includes(o.phase) ? o.key : "",
      finalStep: inFinal ? g.final.step : "",
      finalCategory: inFinal ? g.final.category : "",
    };
    if (onClue && o.race) {
      view.clue = { label: `${g.categories[o.c].name} for ${g.values[o.i]}`, ...race.view(net ? Math.round((net.now() - Date.now()) / 250) * 250 : 0) };
    } else if (onClue) {
      const offset = net ? Math.round((net.now() - Date.now()) / 250) * 250 : 0;
      view.clue = { label: `${g.categories[o.c].name} for ${g.values[o.i]}`, phase: o.phase, key: o.key, readUntil: o.readUntil || 0, endsAt: (o.clueEnd || 0) + offset, answerUntil: (o.answerUntil || 0) + offset };
      view.clue.readUntil += offset;
      if (o.who && o.phase !== "open") Object.assign(view.clue, { who: o.who.uid, name: o.who.name, team: o.who.key });
      const out = {};
      roster().forEach((p) => { if (p.slot && o.out.includes(p.team)) out[p.slot] = true; });
      if (Object.keys(out).length) view.outSlots = out;
    }
    if (result) view.result = result;
    if (inFinal && app.ui.finalAnswers) {
      const sent = {};
      s.teams.forEach((t) => { const a = app.ui.finalAnswers[t.id]; if (a) sent[t.key] = a.by || "your team"; });
      if (Object.keys(sent).length) view.finalSent = sent;
    }
    return view;
  }
  function publish() {
    const s = st();
    if (app.IS_TV || !isParty() || !net || !room || s.party?.code !== watching) return;
    const status = s.screen === "end" ? "ended" : ["board", "final"].includes(s.screen) ? "game" : s.screen === "lobby" ? "lobby" : null;
    if (!status) return; // browsing the library mid-game: phones keep the last view
    const title = s.game?.title || "";
    if (title && title !== lastTitle) { lastTitle = title; net.set(`public/${watching}/title`, title).catch(() => {}); }
    const view = buildView(status), json = JSON.stringify(view);
    if (json === lastView) return;
    lastView = json;
    net.set(path("/view"), view).catch((e) => console.warn("Party mode:", e?.message || e));
  }

  /* ---------- Lobby (host and TV) ---------- */
  function renderLobby() {
    const p = app.ui.party, s = st();
    const ready = p?.status === "ready" && p.code;
    $("#lobbyStatus").textContent = p?.status === "error" ? p.error : ready ? p.warn : "Setting up your room…";
    $("#lobbyStatus").hidden = ready && !p.warn;
    $("#lobbyRetry").hidden = p?.status !== "error";
    $("#lobbyJoin").hidden = !ready;
    $("#lobbyGame").textContent = s.game?.title || "";
    $("#autoAward").checked = s.autoAward !== false;
    $("#raceFull").checked = !!s.raceFull;
    $("#raceMinus").checked = !!s.raceMinus;
    $("#autoAward").parentElement.hidden = isRace();
    $("#raceAll").checked = s.raceAll !== false;
    ["#raceAll", "#raceFull", "#raceMinus"].forEach((id) => { $(id).parentElement.hidden = !isRace(); });
    if (ready && drawn !== p.url) {
      const qr = qrcode(0, "M"); qr.addData(p.url); qr.make();
      $("#lobbyQr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
      $("#lobbyCode").textContent = p.code;
      $("#lobbyUrl").textContent = p.url.replace(/^https?:\/\//, "");
      $("#lobbyUrl").href = p.url;
      drawn = p.url;
    }
    const people = p?.roster || [];
    const total = (p?.sizes || s.party?.sizes || []).reduce((a, b) => a + b, 0);
    $("#lobbyCount").textContent = `${people.filter((x) => x.team).length} of ${total} players in`;
    const waiting = people.filter((x) => !x.team);
    $("#lobbyWaiting").textContent = waiting.length ? `Choosing a team: ${waiting.map((x) => x.name).join(", ")}` : "";

    const focused = document.activeElement?.dataset?.team, caret = document.activeElement?.selectionStart;
    $("#lobbyTeams").innerHTML = s.teams.map((t) => {
      const members = people.filter((x) => x.team === t.key);
      const moves = (m) => s.teams.filter((o) => o.key !== t.key && people.filter((x) => x.team === o.key).length < o.size)
        .map((o) => `<option value="${esc(o.key)}">${esc(o.name)}</option>`).join("");
      return `<div class="lobby-team" style="--c:${esc(t.color)}">
        <div class="lobby-team-head">
          <button class="swatch host-only" data-color-team="${esc(t.key)}" aria-label="Change color for ${esc(t.name)}" title="Change color"></button>
          ${app.IS_TV ? `<strong>${esc(t.name)}</strong>` : `<input type="text" maxlength="20" value="${esc(t.name)}" data-team="${esc(t.key)}" aria-label="Team name">`}
          <span class="muted">${members.length}/${t.size}</span>
        </div>
        <ul>${members.map((m) => `<li><span>${esc(m.name)}</span>
          <select class="host-only" data-move="${esc(m.uid)}" aria-label="Move ${esc(m.name)}"><option value="">Move</option>${moves(m)}</select>
          <button class="link host-only" data-kick="${esc(m.uid)}" aria-label="Remove ${esc(m.name)}">✕</button></li>`).join("") || `<li class="muted">Waiting…</li>`}</ul>
      </div>`;
    }).join("");
    if (focused) { const i = document.querySelector(`[data-team="${focused}"]`); i?.focus(); i?.setSelectionRange(caret, caret); }
    $("#lobbyStart").disabled = !ready;
  }
  function move(uid, key) {
    const m = roster().find((x) => x.uid === uid), t = teamOf(key);
    if (!m || !t) return;
    const people = roster();
    const slot = Array.from({ length: t.size }, (_, n) => `${key}s${n}`).find((s) => !people.some((p) => p.slot === s));
    if (!slot) return;
    const update = { [path(`/players/${uid}/slot`)]: slot, [path(`/slots/${slot}`)]: uid };
    if (m.slot) update[path(`/slots/${m.slot}`)] = null;
    net.update(update).catch((e) => app.ask(PartyNet.explain(e)));
  }
  function kick(uid) {
    const m = roster().find((x) => x.uid === uid);
    const update = { [path(`/players/${uid}`)]: null };
    if (m?.slot) update[path(`/slots/${m.slot}`)] = null;
    net.update(update).catch((e) => app.ask(PartyNet.explain(e)));
  }
  async function start() {
    const people = roster();
    const empty = st().teams.filter((t) => !people.some((p) => p.team === t.key)).length;
    if (empty && !(await app.ask(empty === st().teams.length ? "No one has joined yet. Start anyway?" : "Some teams have no players yet. Start anyway?", { ok: "Start" }))) return;
    app.openWheel();
  }

  if (!app.IS_TV) {
    document.addEventListener("click", (e) => {
      const t = e.target;
      const c = t.closest("[data-count]");
      if (c) { count = +c.dataset.count; renderSplit(); return; }
      const split = t.closest("[data-split]");
      if (split) { choose(split.dataset.split.split("-").map(Number)); return; }
      const k = t.closest("[data-kick]");
      if (k) { kick(k.dataset.kick); return; }
      const col = t.closest("[data-color-team]");
      if (col) { pickColor(col.dataset.colorTeam); return; }
      const call = t.closest("[data-rule]");
      if (call && app.ui.open?.race) { const [id, how] = call.dataset.rule.split("|"); race.rule(id, how); return; }
      const j = t.closest("[data-judge]");
      if (j && app.ui.open?.who) { app.mark(app.ui.open.who.teamId, +j.dataset.judge); return; }
      if (t.closest("[data-undo]") && app.ui.open?.judged) { const { teamId, right } = app.ui.open.judged; app.mark(teamId, right ? 1 : -1); return; }
      if (t.closest("#keepTeams")) app.go("library");
      else if (t.closest("#lobbyStart")) start();
      else if (t.closest("#lobbyRetry")) ensureRoom();
      else if (t.closest("#buzzReset")) resetBuzz();
      else if (t.closest("#autoToggle")) { st().autoAward = st().autoAward === false; app.save(); renderBuzz(); }
    });
    document.addEventListener("change", (e) => {
      if (e.target.dataset.move && e.target.value) move(e.target.dataset.move, e.target.value);
      if (e.target.id === "autoAward") { st().autoAward = e.target.checked; app.save(); }
      if (["raceAll", "raceFull", "raceMinus"].includes(e.target.id)) { st()[e.target.id] = e.target.checked; app.save(); }
    });
    document.addEventListener("input", (e) => {
      const key = e.target.dataset?.team;
      if (!key) return;
      const t = teamOf(key);
      t.name = e.target.value; t.auto = false;
      app.save(); app.renderScores();
    });
  }

  return {
    renderSplit, renderLobby, renderBuzz, publish, clearFinal, startClue, onMark, onReveal,
    onScreen(screen) {
      if (!isParty() || !["lobby", "board", "final", "end"].includes(screen)) return;
      ensureRoom();
      if (screen === "final" && room) onFinalAnswers(roster());
    },
  };
};
