/* "Race" mode, host side: everyone buzzes, then types; up to 3 guess rounds. Guesses are ranked by
 * the server timestamp on each buzz (not on the typing), so the first buzzer with a right answer wins.
 * Used by party-host.js.
 *
 * ui.open: phase "read" -> "guessing" (rounds 1..3) -> "closed", plus
 * race: { round, buzzed: [{uid, at}] (this round, in order), guesses: [{id, uid, name, key, round, text, at, buzz, verdict}],
 *         ruled: {id: "right"|"wrong"}, in: [uid], winner } */
window.PartyRace = ({ app, roster, buzzes, redraw, setResult }) => {
  const READ = 5000, ROUND = 20000, ROUNDS = 3, SETTLE = 700, LATE = 800;
  const $ = (s) => document.querySelector(s);
  const esc = app.esc;
  const st = () => app.state();
  const VERDICTS = { match: "Match", close: "Close", nomatch: "No match" };
  const clueNow = () => st().game.categories[app.ui.open.c].clues[app.ui.open.i];
  const teamOf = (key) => st().teams.find((t) => t.key === key);
  const eligible = () => roster().filter((p) => p.team);
  const isRight = (r, g) => r.ruled[g.id] === "right" || (r.ruled[g.id] !== "wrong" && g.verdict === "match");
  const pending = (r) => r.guesses.filter((g) => g.verdict === "close" && !r.ruled[g.id]);
  const winnerOf = (r) => r.guesses.filter((g) => isRight(r, g)).sort((a, b) => a.buzz - b.buzz)[0] || null;
  // People who buzzed before this guess's owner and are still typing: the win waits for them.
  const ahead = (r, g) => (g?.round === r.round ? r.buzzed.filter((b) => b.at < g.buzz && !r.in.includes(b.uid)) : []);
  function decide() {
    const o = app.ui.open, w = winnerOf(o.race);
    if (!w || ahead(o.race, w).length) o.settleAt = 0;
    else if (!o.settleAt) o.settleAt = Date.now() + SETTLE;
  }
  const worth = (round) => st().game.values[app.ui.open.i] * (st().raceFull ? 1 : [1, 0.5, 0.25][round - 1]);

  function start() {
    const o = app.ui.open, now = Date.now();
    const race = { round: 0, buzzed: [], guesses: [], ruled: {}, in: [], winner: null };
    if (o.wasUsed) Object.assign(o, { phase: "closed", race, out: [] });
    else Object.assign(o, { phase: "read", key: app.uid(), readUntil: now + READ, out: [], race });
  }
  function startRound(o, n) {
    o.phase = "guessing"; o.race.round = n; o.race.buzzed = []; o.race.in = []; o.roundEnd = Date.now() + ROUND; o.allIn = 0;
  }
  // Points follow from the guesses and the host's calls, so they can be worked out again at any time.
  function settle() {
    const o = app.ui.open, r = o.race, winner = winnerOf(r), points = {};
    const add = (key, n) => { const t = teamOf(key); if (t) points[t.id] = (points[t.id] || 0) + n; };
    if (winner) add(winner.key, worth(winner.round));
    if (st().raceMinus) {
      r.guesses.forEach((g) => {
        const wrong = r.ruled[g.id] === "wrong" || (!r.ruled[g.id] && g.verdict === "nomatch");
        if (wrong && (!winner || g.buzz < winner.buzz)) add(g.key, -worth(g.round));
      });
    }
    const changed = r.winner?.id !== winner?.id;
    r.winner = winner ? { id: winner.id, name: winner.name, key: winner.key, points: worth(winner.round) } : null;
    o.lastCorrect = winner ? teamOf(winner.key)?.id : null;
    if (changed && winner) setResult({ n: app.uid(), team: winner.key, right: true, points: r.winner.points });
    if (changed && !winner) setResult(null);
    app.setPoints(points);
  }
  // Ends the clue. The answer shows unless a Close guess could still decide it.
  function close() {
    const o = app.ui.open;
    if (o.phase !== "closed") { o.phase = "closed"; o.endedAt = Date.now(); }
    o.settleAt = 0;
    settle();
    if (o.race.winner || !pending(o.race).length) app.ui.revealed = true;
    redraw();
  }
  const nextRound = (o) => { if (!winnerOf(o.race) && o.race.round < ROUNDS) { startRound(o, o.race.round + 1); redraw(); } else close(); };

  function tick() {
    const o = app.ui.open, now = Date.now();
    if (!o?.race) return;
    if (o.settleAt && now >= o.settleAt) return close();
    if (o.phase === "read" && now >= o.readUntil) { startRound(o, 1); redraw(); }
    else if (o.phase === "guessing" && !o.settleAt) {
      const people = eligible();
      const everyone = people.length && people.every((p) => o.race.in.includes(p.uid));
      if (everyone && !o.allIn) o.allIn = now;
      if ((o.allIn && now - o.allIn >= SETTLE) || now >= o.roundEnd + LATE) nextRound(o);
    }
  }

  // New buzzes and guesses from the server (guesses are readable by the host only).
  function onData(answers) {
    const o = app.ui.open;
    if (!o?.race || o.phase === "read") return;
    const r = o.race, clue = clueNow(), people = roster(), list = [], times = buzzes()?.[o.key] || {};
    const buzzed = o.phase === "guessing"
      ? Object.entries(times[`r${r.round}`] || {}).map(([uid, at]) => ({ uid, at })).sort((a, b) => a.at - b.at)
      : r.buzzed;
    Object.entries(answers?.race?.[o.key] || {}).forEach(([roundKey, by]) => {
      Object.entries(by).forEach(([uid, guess]) => {
        const p = people.find((x) => x.uid === uid), round = Number(roundKey.slice(1));
        if (!p?.team || (o.endedAt && guess.at > o.endedAt + 1500)) return;
        const buzz = times[roundKey]?.[uid] || guess.at;
        list.push({ id: `${roundKey}/${uid}`, uid, name: p.name, key: p.team, round, text: guess.text, at: guess.at, buzz, verdict: AnswerCheck.check(guess.text, clue.a, { alt: clue.alt, question: clue.q }) });
      });
    });
    list.sort((a, b) => a.buzz - b.buzz);
    const came = list.filter((g) => g.round === r.round).map((g) => g.uid);
    if (JSON.stringify([list, buzzed]) === JSON.stringify([r.guesses, r.buzzed]) && came.length === r.in.length) return;
    r.guesses = list; r.in = came; r.buzzed = buzzed;
    if (o.phase === "guessing") decide();
    else { settle(); if (r.winner) app.ui.revealed = true; }
    redraw();
  }

  // The host's quick call. A "right" wins in its original buzz order.
  function rule(id, call) {
    const o = app.ui.open;
    if (!o?.race) return;
    o.race.ruled[id] = call;
    if (o.phase === "guessing") decide();
    else { settle(); if (o.race.winner || !pending(o.race).length) app.ui.revealed = true; }
    redraw();
  }
  function onReveal() {
    const o = app.ui.open;
    if (o.phase === "closed") return;
    o.phase = "closed"; o.endedAt = Date.now(); o.settleAt = 0;
    settle();
  }

  function render() {
    const o = app.ui.open, r = o.race, people = app.IS_TV ? app.ui.party?.roster?.filter((p) => p.team) || [] : eligible();
    const chip = (key, text, extra = "") => { const t = teamOf(key); return `<span class="race-chip ${extra}" style="--c:${esc(t?.color)};--ink-on:${TeamColors.textOn(t?.color || "#52607a")}">${text}</span>`; };
    const list = () => `<ul class="guess-list">${r.guesses.map((g) => {
      const waiting = g.verdict === "close" && !r.ruled[g.id], won = r.winner?.id === g.id;
      return `<li class="${won ? "won" : waiting ? "waiting" : ""}">
        ${chip(g.key, esc(g.name))}<span class="guess-text"><small>Round ${g.round}</small> “${esc(g.text)}”</span>
        ${won ? '<span class="verdict match">Winner</span>' : ""}
        <span class="host-only guess-calls"><span class="verdict ${g.verdict}">${VERDICTS[g.verdict]}</span>
          <button class="mark yes${isRight(r, g) ? " on" : ""}" data-rule="${esc(g.id)}|right" aria-label="${esc(g.name)} is right">✓</button>
          <button class="mark no${r.ruled[g.id] === "wrong" ? " on" : ""}" data-rule="${esc(g.id)}|wrong" aria-label="${esc(g.name)} is wrong">✕</button></span>
      </li>`;
    }).join("")}</ul>`;
    let html = "";
    if (o.phase === "read") html = "Read the question. Buzzers open in a moment.";
    else if (o.phase === "guessing") {
      // Buzzers first, numbered in buzz order; everyone still waiting is faded.
      const place = (p) => { const n = r.buzzed.findIndex((b) => b.uid === p.uid); return n < 0 ? Infinity : n; };
      const chips = [...people].sort((a, b) => place(a) - place(b)).map((p) => chip(p.team,
        `${place(p) < Infinity ? `${place(p) + 1}. ` : ""}${esc(p.name)}${r.in.includes(p.uid) ? " ✓" : ""}`, place(p) < Infinity ? "in" : "out"));
      const lead = winnerOf(r), waitFor = lead ? ahead(r, lead).map((b) => people.find((p) => p.uid === b.uid)?.name).filter(Boolean) : [];
      html = `<strong class="race-round">Guess ${r.round} of ${ROUNDS}</strong>
        <div class="race-chips">${chips.join("")}</div>
        ${app.IS_TV ? "" : `${waitFor.length ? `<span>A right answer is in. Waiting for ${waitFor.map(esc).join(", ")}, who buzzed earlier.</span>` : ""}${pending(r).length ? "<span>A Close guess is waiting for your call.</span>" : ""}${list()}`}`;
    } else if (!o.wasUsed) {
      const w = r.winner, t = w && teamOf(w.key);
      const earlier = w && pending(r).some((g) => g.buzz < r.guesses.find((x) => x.id === w.id)?.buzz);
      html = w ? `<span class="buzz-first" style="--c:${esc(t.color)};--ink-on:${TeamColors.textOn(t.color)}"><strong>${esc(w.name)}</strong> got it${t.size === 1 ? "" : ` for ${esc(t.name)}`} (+${w.points})</span>`
        : `<strong class="race-round">${app.ui.revealed ? "Nobody got it" : app.IS_TV ? "The host is checking" : "No winner yet"}</strong>`;
      if (!app.IS_TV && (earlier || (!w && pending(r).length))) html += `<span>${earlier ? "An earlier Close guess is waiting for your call." : "Call the Close guesses to decide it."}</span>`;
      if (!app.IS_TV || app.ui.revealed) html += list();
    }
    $("#buzzLine").innerHTML = html;
  }

  // What phones may know: never the question, the answer or anyone's guess.
  function view(offset) {
    const o = app.ui.open, r = o.race;
    const answered = {};
    r.in.forEach((uid) => (answered[uid] = true));
    const v = { phase: o.phase, key: o.key || "", round: r.round, roundKey: `r${r.round}`, readUntil: (o.readUntil || 0) + offset, endsAt: (o.roundEnd || 0) + offset, total: eligible().length, over: app.ui.revealed };
    if (r.in.length) v.answered = answered;
    if (o.phase === "closed" && r.winner) v.winner = { name: r.winner.name, team: r.winner.key, points: r.winner.points };
    return v;
  }

  return { start, tick, onData, rule, onReveal, render, view };
};
