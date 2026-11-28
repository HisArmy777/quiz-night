/* Party (phones join) mode, host side: player split, room, lobby, buzzers and wagers.
 * Only active when state.mode === "party". The TV window reuses the render functions from ui.party / ui.buzz
 * and never talks to the server. */
window.PartyHost = (app) => {
  const COLORS = ["#ff5a5f", "#3ddc97", "#4ec9ff", "#c77dff", "#ff9f43", "#ff8fab", "#9be564", "#5b6dff",
    "#00b5a5", "#e03e8c", "#b7855a", "#f2b705", "#7a8499", "#a3d5ff", "#8f3d56"];
  const LIVE = "https://hisarmy777.github.io/quiz-night/";
  const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const $ = (s) => document.querySelector(s);
  const esc = app.esc;
  const st = () => app.state();
  const isParty = () => st().mode === "party";
  const path = (p = "") => `rooms/${st().party.code}${p}`;
  let net = null, off = null, room = null, watching = "", connecting = false, lastView = "", seenWagers = {}, count = 0, drawn = "";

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
        <span class="split-boxes" aria-hidden="true">${s.map((size, i) => `<span style="--c:${COLORS[i]}">${size}</span>`).join("")}</span>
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
    s.teams = sizes.map((size, i) => ({ id: app.uid(), key: "t" + i, size, auto: true, name: size === 1 ? `Player ${i + 1}` : `Team ${i + 1}`, color: COLORS[i], adjust: 0 }));
    s.party = { sizes, code: null };
    s.game = null; s.turn = null;
    app.ui.party = null;
    app.go("library");
  }
  // Leave the old room behind when new teams are chosen.
  function drop() {
    const code = st().party?.code;
    off?.(); off = null; room = null; watching = ""; lastView = ""; seenWagers = {}; drawn = "";
    if (net && code) net.remove(`rooms/${code}`).catch(() => {});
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
      else net.remove(`rooms/${r.code}`).catch(() => {}); // a refusal means it is already gone
    }
    keep.push({ code: newCode, at: Date.now() });
    try { localStorage.setItem(KEY, JSON.stringify(keep)); } catch {}
  }
  function listen(code) {
    off?.(); watching = code; lastView = "";
    const gone = () => { // room expired or was removed: make a fresh one
      if (st().party?.code !== code) return;
      off?.(); off = null; watching = ""; room = null; st().party.code = null; drawn = "";
      setTimeout(ensureRoom, 0);
    };
    off = net.watch(`rooms/${code}`, (data) => {
      if (!data?.meta) return gone();
      room = data;
      onRoom();
    }, gone);
  }
  function roster() {
    return Object.entries(room?.players || {}).map(([uid, p]) => {
      const ok = p.slot && room.slots?.[p.slot] === uid;
      return { uid, name: p.name, team: ok ? p.slot.split("s")[0] : null, slot: ok ? p.slot : null };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }
  function setStatus(status, error = "") {
    const code = st().party?.code || "";
    app.ui.party = { status, error, code, url: code ? joinUrl(code) : "", roster: roster(), sizes: st().party?.sizes || [] };
    if (st().screen === "lobby") renderLobby();
    app.sync();
  }
  function onRoom() {
    const people = roster(), s = st();
    let renamed = false;
    s.teams.forEach((t, i) => {
      if (!t.auto || t.size !== 1) return;
      const name = people.find((p) => p.team === t.key)?.name || `Player ${i + 1}`;
      if (t.name !== name) { t.name = name; renamed = true; }
    });
    setStatus("ready");
    if (renamed) { app.renderScores(); app.save(); }
    onBuzz(people);
    onWagers();
    publish();
  }

  /* ---------- Buzzers ---------- */
  function onBuzz(people) {
    const key = app.ui.open?.key;
    if (!key) return;
    const list = Object.entries(room.buzz?.[key] || {}).sort((a, b) => a[1] - b[1]).map(([uid]) => {
      const p = people.find((x) => x.uid === uid);
      const t = st().teams.find((x) => x.key === p?.team);
      return p && t ? { name: p.name, team: t.name, color: t.color, solo: t.size === 1 } : null;
    }).filter(Boolean);
    if (JSON.stringify(list) === JSON.stringify(app.ui.buzz)) return;
    app.ui.buzz = list; renderBuzz(); app.sync();
  }
  function renderBuzz() {
    const el = $("#buzzBox"), list = app.ui.buzz || [];
    el.hidden = !isParty() || !app.ui.open;
    if (el.hidden) return;
    const [first, ...rest] = list;
    $("#buzzLine").innerHTML = first
      ? `<span class="buzz-first" style="--c:${esc(first.color)}"><strong>${esc(first.name)}</strong> buzzed first${first.solo ? "" : ` for ${esc(first.team)}`}</span>` +
        (rest.length ? `<span class="buzz-rest">Then ${rest.map((r) => esc(r.name)).join(", ")}</span>` : "")
      : app.ui.revealed ? "" : "Buzzers are open";
    $("#buzzReset").hidden = !first || app.ui.revealed;
  }
  function resetBuzz() {
    if (!app.ui.open) return;
    app.ui.open.key = app.uid(); app.ui.buzz = [];
    renderBuzz(); app.sync();
  }

  /* ---------- Final wagers ---------- */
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
  function clearWagers() {
    seenWagers = {};
    if (net && st().party?.code) net.remove(path("/wagers")).catch(() => {});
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
    return {
      status, teams, title: g?.title || "",
      buzzKey: o && !app.ui.revealed && s.screen === "board" ? o.key || "" : "",
      clue: o && g ? `${g.categories[o.c].name} for ${g.values[o.i]}` : "",
      finalStep: inFinal ? g.final.step : "",
      finalCategory: inFinal ? g.final.category : "",
    };
  }
  function publish() {
    const s = st();
    if (app.IS_TV || !isParty() || !net || !room || s.party?.code !== watching) return;
    const status = s.screen === "end" ? "ended" : ["board", "final"].includes(s.screen) ? "game" : s.screen === "lobby" ? "lobby" : null;
    if (!status) return; // browsing the library mid-game: phones keep the last view
    const view = buildView(status), json = JSON.stringify(view);
    if (json === lastView) return;
    lastView = json;
    net.set(path("/view"), view).catch((e) => console.warn("Party mode:", e?.message || e));
  }

  /* ---------- Lobby (host and TV) ---------- */
  function renderLobby() {
    const p = app.ui.party, s = st();
    const ready = p?.status === "ready" && p.code;
    $("#lobbyStatus").textContent = p?.status === "error" ? p.error : ready ? "" : "Setting up your room…";
    $("#lobbyStatus").hidden = ready;
    $("#lobbyRetry").hidden = p?.status !== "error";
    $("#lobbyJoin").hidden = !ready;
    $("#lobbyGame").textContent = s.game?.title || "";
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
    const m = roster().find((x) => x.uid === uid), t = st().teams.find((x) => x.key === key);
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
      if (t.closest("#keepTeams")) app.go("library");
      else if (t.closest("#lobbyStart")) start();
      else if (t.closest("#lobbyRetry")) ensureRoom();
      else if (t.closest("#buzzReset")) resetBuzz();
    });
    document.addEventListener("change", (e) => { if (e.target.dataset.move && e.target.value) move(e.target.dataset.move, e.target.value); });
    document.addEventListener("input", (e) => {
      const key = e.target.dataset?.team;
      if (!key) return;
      const t = st().teams.find((x) => x.key === key);
      t.name = e.target.value; t.auto = false;
      app.save(); app.renderScores();
    });
  }

  return {
    renderSplit, renderLobby, renderBuzz, publish, clearWagers,
    onScreen(screen) { if (isParty() && ["lobby", "board", "final", "end"].includes(screen)) ensureRoom(); },
  };
};
