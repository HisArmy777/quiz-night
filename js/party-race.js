/* "Race" mode, host side: everyone buzzes, then types; up to 3 guess rounds. The clue ends after the
 * first round with a right answer, and every right answer scores: the earlier the buzz (server
 * timestamp, not typing speed), the bigger the share. Used by party-host.js.
 *
 * ui.open: phase "read" -> "guessing" (rounds 1..3) -> "closed", plus
 * race: { round, buzzed: [{uid, at}] (this round, in order), guesses: [{id, uid, name, key, round, text, at, buzz, verdict}],
 *         ruled: {id: "right"|"wrong"}, in: [uid], winners: [{id, uid, name, key, points}] (best first) } */
window.PartyRace = ({ app, roster, buzzes, redraw, setResult }) => {
  const READ = 5000, ROUND = 20000, ROUNDS = 3, SETTLE = 700, LATE = 800;
  const SHARES = [1, 0.8, 0.6, 0.4, 0.2]; // 1st, 2nd, 3rd… right buzzer in a round; 5th and later get the last
  const $ = (s) => document.querySelector(s);
  const esc = app.esc;
  const st = () => app.state();
  const VERDICTS = { match: "Match", close: "Close", nomatch: "No match" };
  const clueNow = () => st().game.categories[app.ui.open.c].clues[app.ui.open.i];
  const teamOf = (key) => st().teams.find((t) => t.key === key);
  const eligible = () => roster().filter((p) => p.team);
  const isRight = (r, g) => r.ruled[g.id] === "right" || (r.ruled[g.id] !== "wrong" && g.verdict === "match");
  const pending = (r) => r.guesses.filter((g) => g.verdict === "close" && !r.ruled[g.id]);
  const worth = (round) => st().game.values[app.ui.open.i] * (st().raceFull ? 1 : [1, 0.5, 0.25][round - 1]);
  const everyoneScores = () => st().raceAll !== false; // lobby setting, on unless switched off
  // Who scores, best first: every right guess (ranked by buzz within its round, one award per player),
  // or with the setting off only the earliest right buzzer.
  function winnersOf(r) {
    const place = {}, seen = new Set();
    const right = r.guesses.filter((g) => isRight(r, g)).sort((a, b) => a.round - b.round || a.buzz - b.buzz)
      .filter((g) => !seen.has(g.uid) && seen.add(g.uid));
    return (everyoneScores() ? right : right.slice(0, 1)).map((g) => {
      const n = (place[g.round] = (place[g.round] ?? -1) + 1);
      return { id: g.id, uid: g.uid, name: g.name, key: g.key, buzz: g.buzz, points: Math.round(worth(g.round) * SHARES[Math.min(n, SHARES.length - 1)]) };
    });
  }
  // First-only: people who buzzed before the winner and are still typing, so the win waits for them.
  const ahead = (r, w) => (w?.id.startsWith(`r${r.round}/`) ? r.buzzed.filter((b) => b.at < w.buzz && !r.in.includes(b.uid)) : []);
  function decide() {
    const o = app.ui.open, w = winnersOf(o.race)[0];
    if (everyoneScores() || !w || ahead(o.race, w).length) o.settleAt = 0;
    else if (!o.settleAt) o.settleAt = Date.now() + SETTLE;
  }

  function start() {
    const o = app.ui.open, now = Date.now();
    const race = { round: 0, buzzed: [], guesses: [], ruled: {}, in: [], winners: [] };
    if (o.wasUsed) Object.assign(o, { phase: "closed", race, out: [] });
    else Object.assign(o, { phase: "read", key: app.uid(), readUntil: now + READ, out: [], race });
  }
  function startRound(o, n) {
    o.phase = "guessing"; o.race.round = n; o.race.buzzed = []; o.race.in = []; o.roundEnd = Date.now() + ROUND; o.allIn = 0;
  }
  // Points follow from the guesses and the host's calls, so they can be worked out again at any time.
  function settle() {
    const o = app.ui.open, r = o.race, winners = winnersOf(r), points = {}, gains = {};
    const add = (to, key, n) => { const t = teamOf(key); if (t) to(t, n); };
    winners.forEach((w) => add((t, n) => { points[t.id] = (points[t.id] || 0) + n; gains[t.key] = (gains[t.key] || 0) + n; }, w.key, w.points));
    if (st().raceMinus) {
      r.guesses.forEach((g) => {
        const wrong = r.ruled[g.id] === "wrong" || (!r.ruled[g.id] && g.verdict === "nomatch");
        // First-only: guesses behind the winner were never needed, so they cost nothing.
        const moot = !everyoneScores() && winners[0] && g.buzz > winners[0].buzz;
        if (wrong && !moot) add((t, n) => { points[t.id] = (points[t.id] || 0) - n; }, g.key, worth(g.round));
      });
    }
    const changed = JSON.stringify(r.winners) !== JSON.stringify(winners);
    r.winners = winners;
    o.lastCorrect = winners[0] ? teamOf(winners[0].key)?.id : null; // the earliest right team picks next
    if (changed) setResult(winners.length ? { n: app.uid(), teams: gains } : null);
    app.setPoints(points);
  }
  // Ends the clue. The answer shows unless only a Close guess could still decide it.
  function close() {
    const o = app.ui.open;
    if (o.phase !== "closed") { o.phase = "closed"; o.endedAt = Date.now(); }
    o.settleAt = 0;
    settle();
    if (o.race.winners.length || !pending(o.race).length) app.ui.revealed = true;
    redraw();
  }
  const nextRound = (o) => { if (!winnersOf(o.race).length && o.race.round < ROUNDS) { startRound(o, o.race.round + 1); redraw(); } else close(); };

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
    if (o.phase === "closed") { settle(); if (r.winners.length) app.ui.revealed = true; }
    else decide();
    redraw();
  }

  // The host's quick call. A "right" scores in its original buzz order.
  function rule(id, call) {
    const o = app.ui.open;
    if (!o?.race) return;
    o.race.ruled[id] = call;
    if (o.phase === "guessing") {
      // Calling an earlier round's guess right means the clue is already won.
      if (winnersOf(o.race).some((w) => !w.id.startsWith(`r${o.race.round}/`))) return close();
      decide();
    } else { settle(); if (o.race.winners.length || !pending(o.race).length) app.ui.revealed = true; }
    redraw();
  }
  function onReveal() {
    const o = app.ui.open;
    if (o.phase === "closed") return;
    o.phase = "closed"; o.endedAt = Date.now();
    settle();
  }

  function render() {
    const o = app.ui.open, r = o.race, people = app.IS_TV ? app.ui.party?.roster?.filter((p) => p.team) || [] : eligible();
    const chip = (key, text, extra = "") => { const t = teamOf(key); return `<span class="race-chip ${extra}" style="--c:${esc(t?.color)};--ink-on:${TeamColors.textOn(t?.color || "#52607a")}">${text}</span>`; };
    const list = () => `<ul class="guess-list">${r.guesses.map((g) => {
      const waiting = g.verdict === "close" && !r.ruled[g.id], won = r.winners.find((w) => w.id === g.id);
      return `<li class="${won ? "won" : waiting ? "waiting" : ""}">
        ${chip(g.key, esc(g.name))}<span class="guess-text"><small>Round ${g.round}</small> “${esc(g.text)}”</span>
        ${won ? `<span class="verdict match">+${won.points}</span>` : ""}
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
      const lead = !everyoneScores() && winnersOf(r)[0], waitFor = lead ? ahead(r, lead).map((b) => people.find((p) => p.uid === b.uid)?.name).filter(Boolean) : [];
      html = `<strong class="race-round">Guess ${r.round} of ${ROUNDS}</strong>
        <div class="race-chips">${chips.join("")}</div>
        ${app.IS_TV ? "" : `${waitFor.length ? `<span>A right answer is in. Waiting for ${waitFor.map(esc).join(", ")}, who buzzed earlier.</span>` : ""}${pending(r).length ? "<span>A Close guess is waiting for your call.</span>" : ""}${list()}`}`;
    } else if (!o.wasUsed) {
      // Everyone who scored, best first.
      html = r.winners.length
        ? `<strong class="race-round">${r.winners.length === 1 ? "Got it" : `${r.winners.length} got it`}</strong>
          <div class="race-chips">${r.winners.map((w) => chip(w.key, `${esc(w.name)} +${w.points}`)).join("")}</div>`
        : `<strong class="race-round">${app.ui.revealed ? "Nobody got it" : app.IS_TV ? "The host is checking" : "No winner yet"}</strong>`;
      if (!app.IS_TV && pending(r).length) html += `<span>${r.winners.length ? "A Close guess is waiting for your call." : "Call the Close guesses to decide it."}</span>`;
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
    if (o.phase === "closed" && r.winners.length) v.winners = r.winners.map((w) => ({ uid: w.uid, name: w.name, team: w.key, points: w.points }));
    return v;
  }

  return { start, tick, onData, rule, onReveal, render, view };
};
