/* Party mode, player's phone. Remembers the room so a refresh or lock screen rejoins the same team
 * (the anonymous sign-in keeps the same player id, and the team seat is stored in the room).
 * The phone is never sent a question or an answer, only the round's state. */
{
  const params = new URLSearchParams(location.search);
  const seat = params.get("seat") || ""; // lets one computer act as several test players
  const APP = "player" + seat, STORE = "quiznight.join" + seat;
  const TYPE = 15000;
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clean = (c) => String(c || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  const buzzMs = (p) => navigator.vibrate && navigator.userActivation?.hasBeenActive !== false && navigator.vibrate(p);
  let net = null, off = null, titleOff = null, titleFor = "", code = "", room = null, picking = false;
  let html = "", seenResult, sent = {}, finalSent = "", deadline = 0, resultTimer = null;
  let sendFor = "", bandHtml = "", guardTimer = null;
  const tried = new Set(); // one buzz per round, however many taps
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}

  const remember = (v) => { saved = v; try { localStorage.setItem(STORE, JSON.stringify(v)); } catch {} };
  const notice = (text) => { $("#notice").textContent = text; $("#notice").hidden = !text; };
  const path = (p = "") => `rooms/${code}${p}`;
  function stage(content) {
    $("#p-join").hidden = true; $("#stage").hidden = false;
    if (content === html) return false; // keeps inputs, focus and animations as they are
    html = content; $("#stage").innerHTML = content;
    return true;
  }

  /* ---------- Joining ---------- */
  function toJoin(message = "") {
    off?.(); off = null; room = null; html = "";
    $("#joinBtn").disabled = false;
    $("#band").hidden = true; $("#stage").hidden = true; $("#p-join").hidden = false;
    document.body.classList.remove("tinted");
    notice(message); showCode();
  }
  function showCode() {
    const c = $("#code").value;
    [...document.querySelectorAll(".code-boxes span")].forEach((box, i) => { box.textContent = c[i] || ""; box.classList.toggle("filled", !!c[i]); });
    showTitle(c);
  }
  // The game's name appears as soon as all four letters are in.
  async function showTitle(c) {
    if (c === titleFor) return;
    titleFor = c; titleOff?.(); titleOff = null; $("#gameName").hidden = true;
    if (c.length !== 4) return;
    try {
      const n = await PartyNet.connect(APP);
      if (titleFor !== c) return;
      titleOff = n.watch(`public/${c}/title`, (t) => { $("#gameName").hidden = !t; $("#gameName").textContent = t ? `Joining: ${t}` : ""; }, () => {});
    } catch {}
  }
  async function join(newCode, name) {
    $("#joinBtn").disabled = true; notice("Connecting…");
    try { net = await PartyNet.connect(APP); }
    catch (e) { return toJoin(PartyNet.explain(e)); }
    code = newCode;
    try { await net.update({ [path(`/players/${net.uid}/name`)]: name }); }
    catch (e) {
      console.warn("Join:", e?.message || e);
      return toJoin(/permission.?denied/i.test(String(e?.code || e?.message)) ? `No room called ${code}. Check the code on the big screen.` : PartyNet.explain(e));
    }
    remember({ code, name });
    watch();
  }
  async function rejoin() {
    notice("Reconnecting…"); $("#p-join").hidden = true;
    try { net = await PartyNet.connect(APP); }
    catch (e) { return toJoin(PartyNet.explain(e)); }
    code = saved.code;
    watch();
  }
  function watch() {
    off?.(); seenResult = undefined;
    const ended = () => { remember({ name: saved.name }); toJoin("That room has ended."); };
    off = net.watch(path(), (data) => {
      if (!data?.meta) return ended();
      room = data;
      if (!data.players?.[net.uid]) { remember({ name: saved.name }); return toJoin("You're no longer in that room. Join again if you like."); }
      render();
    }, ended);
  }

  /* ---------- Room helpers ---------- */
  const view = () => room.view || {};
  const me = () => room.players[net.uid];
  const mySlot = () => (me().slot && room.slots?.[me().slot] === net.uid ? me().slot : null);
  const myKey = () => mySlot()?.split("s")[0];
  const members = (key) => Object.entries(room.players || {}).filter(([uid, p]) => p.slot?.startsWith(key + "s") && room.slots?.[p.slot] === uid);
  const teamList = () => Object.entries(view().teams || {}).sort((a, b) => +a[0].slice(1) - +b[0].slice(1));
  const colorVars = (hex) => `--c:${esc(hex)};--ink-on:${TeamColors.textOn(hex)}`;
  const buzzes = (key) => Object.entries(room.buzz?.[key] || {}).sort((a, b) => a[1] - b[1]);

  /* ---------- Screens ---------- */
  function render() {
    if (!room || !net) return;
    notice("");
    const slot = mySlot(), v = view();
    if (!slot || picking) return teamScreen(slot);
    const key = myKey(), team = v.teams?.[key];
    if (!team) return;
    document.body.style.setProperty("--team", team.color);
    document.body.style.setProperty("--team-ink", TeamColors.textOn(team.color));
    document.body.classList.toggle("tinted", v.status === "lobby");
    document.querySelector('meta[name="theme-color"]').content = team.color;
    showResult(key);
    $("#band").hidden = v.status === "lobby";
    if (v.status === "lobby") return lobbyScreen(key, team);
    sendFor = "";
    drawPlay(slot, key, team, v);
    paintBand(key, team, v);
  }
  // While there's an answer to type, Send lives in the top band: nowhere near where the buzzer was.
  function paintBand(key, team, v) {
    const right = sendFor ? `<button class="send-top" id="sendTop" type="submit" form="${sendFor}" disabled>Send</button>` : `<span class="band-score">${Number(team.score) || 0}</span>`;
    const next = `<div><strong>${esc(team.name)}</strong><span>${esc(me().name)}</span>${v.turn === key ? '<span class="band-turn">Your turn</span>' : ""}</div>${right}`;
    if (next !== bandHtml) { bandHtml = next; $("#band").innerHTML = next; }
    syncSend();
  }
  // Send wakes up only once something real is typed.
  function syncSend() {
    const button = $("#sendTop");
    if (button) button.disabled = !$(`#${button.getAttribute("form")} input`)?.value.trim();
  }
  // Swallows leftover taps while a new answer box animates in.
  function guard() {
    clearTimeout(guardTimer); $("#shield").hidden = false;
    guardTimer = setTimeout(() => { $("#shield").hidden = true; }, 800);
  }

  function drawPlay(slot, key, team, v) {
    if (v.status === "ended") return endScreen(key, team);
    if (v.finalStep === "wager") return wagerScreen(key, team);
    if (v.finalStep === "question") return finalScreen(key);
    if (v.finalStep) return stage(`<div class="p-center"><h2 class="p-title">Look at the big screen</h2><p class="p-sub">Final round</p></div>`);
    if (v.clue) return clueScreen(slot, v.clue);
    stage(`<button class="buzzer locked" disabled><b>${v.mode === "race" ? "Race" : "Buzz"}</b><small>Waiting for the next question</small></button>`);
  }

  function teamScreen(slot) {
    $("#band").hidden = true; document.body.classList.remove("tinted");
    stage(`<h2 class="p-title">Pick your team</h2>${view().title ? `<p class="p-sub">${esc(view().title)}</p>` : ""}<div class="teams">${teamList().map(([key, t]) => {
      const people = members(key), mine = slot?.startsWith(key + "s"), open = t.size - people.length, full = !mine && open <= 0;
      return `<button class="team-card" style="${colorVars(t.color)}" data-pick="${esc(key)}" ${full ? "disabled" : ""}>
        <strong>${esc(t.name)}</strong>
        <span class="who">${people.length ? people.map(([, p]) => esc(p.name)).join(", ") : "No one yet"}</span>
        <span class="open">${mine ? "Your team" : full ? "Full" : `${open} ${open === 1 ? "spot" : "spots"} open`}</span>
      </button>`;
    }).join("")}</div>`);
  }

  function lobbyScreen(key, team) {
    const mates = members(key).map(([, p]) => p.name).filter((n) => n !== me().name);
    // Taken: picked by another team, or worn by a team that has players.
    const taken = new Set(teamList().filter(([k]) => k !== key && members(k).length).map(([, t]) => t.color));
    Object.entries(room.colors || {}).forEach(([k, id]) => { if (k !== key) taken.add(TeamColors.byId(id)?.hex); });
    stage(`<div class="stage lobby-p">
      <h2>${esc(me().name)}</h2>
      <p class="team-name">${esc(team.name)}</p>
      ${mates.length ? `<p class="mates">with ${mates.map(esc).join(", ")}</p>` : ""}
      <div class="panel-card"><p>Team color</p><div class="swatches">${TeamColors.all.map((c) => {
        const mine = c.hex === team.color;
        return `<button style="--c:${c.hex};--ink-on:${c.ink}" data-color="${c.id}" class="${mine ? "on" : ""}" aria-label="${c.name}${mine ? ", your color" : taken.has(c.hex) ? ", taken" : ""}" ${!mine && taken.has(c.hex) ? "disabled" : ""}></button>`;
      }).join("")}</div></div>
      <p class="waiting">Waiting for host to start <i></i><i></i><i></i></p>
      <button class="textlink" id="changeTeam">Change team</button>
    </div>`);
  }

  const ordinal = (n) => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
  // Race: everyone can buzz, then types. One guess per round, ranked by buzz time.
  function raceScreen(clue) {
    const label = `<p class="clue-label">${esc(clue.label)}</p>`;
    if (clue.phase === "read") {
      stage(`${label}<button class="buzzer locked" disabled><b id="count"></b><small>Read the question</small></button>`);
      return tick();
    }
    if (clue.phase === "closed") {
      const winners = Object.values(clue.winners || {}), colorOf = (w) => colorVars(view().teams[w.team]?.color || "#52607a");
      const mine = winners.find((w) => w.uid === net.uid), top = mine || winners[0];
      return stage(`${label}<div class="p-center">${top
        ? `<p class="winner-banner" style="${colorOf(top)}"><b>${mine ? `+${Number(mine.points)}` : esc(top.name)}</b>${mine ? "You got it" : "got it"}<small>${esc(view().teams[top.team]?.name || "")}${mine ? "" : ` +${Number(top.points)}`}</small></p>
          ${winners.length > 1 ? `<ol class="ranks">${winners.map((w) => `<li style="${colorOf(w)}"${w === mine ? ' class="mine"' : ""}><span>${esc(w.name)}</span><span>+${Number(w.points)}</span></li>`).join("")}</ol>` : ""}`
        : `<h2 class="p-title">${clue.over ? "Nobody got it" : "The host is checking"}</h2>`}<p class="p-sub">Watch the big screen.</p></div>`);
    }
    const id = `${clue.key}/${clue.roundKey}`, mine = sent[id];
    const tally = `<p class="tally" id="tally"></p>`;
    const head = `${label}<p class="guess-no">Guess ${Number(clue.round)} of 3</p><div class="timebar"><i id="timefill"></i></div><p class="seconds" id="seconds"></p>`;
    deadline = clue.endsAt;
    if (mine !== undefined || clue.answered?.[net.uid]) {
      stage(`${head}<div class="p-center"><h2 class="p-title">Answer sent</h2>${mine ? `<p class="said">${esc(mine)}</p>` : ""}<p class="p-sub">Waiting for others</p>${tally}</div>`);
    } else if (!room.rbuzz?.[clue.key]?.[clue.roundKey]?.[net.uid]) {
      stage(`${head}<button class="buzzer ready racer" id="buzzBtn" data-key="${esc(clue.key)}" data-round="${esc(clue.roundKey)}"><b>Buzz</b></button>${tally}`);
    } else {
      sendFor = "answerForm";
      const fresh = stage(`${head}<p class="place" id="place"></p><form id="answerForm" class="phone-form" data-key="${esc(clue.key)}" data-round="${esc(clue.roundKey)}">
        <input id="answer" class="big-input answer-input" maxlength="60" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="Your guess" aria-label="Your guess">
      </form>${tally}`);
      const times = room.rbuzz[clue.key][clue.roundKey];
      $("#place").textContent = `You buzzed ${ordinal(Object.values(times).filter((t) => t < times[net.uid]).length + 1)}`;
      if (fresh) { guard(); $("#answer").focus(); buzzMs(60); }
    }
    $("#tally").textContent = `${Object.keys(clue.answered || {}).length} of ${Number(clue.total)} answered`;
    tick();
  }
  async function sendGuess(key, round, text) {
    const id = `${key}/${round}`;
    if (sent[id] !== undefined || !text.trim()) return;
    sent[id] = text.trim().slice(0, 60);
    $("#answer")?.blur();
    render();
    try { await net.set(`answers/${code}/race/${key}/${round}/${net.uid}`, { text: sent[id], at: net.TIME }); }
    catch (e) { console.warn("Guess:", e?.message || e); notice("That guess didn't count. The round may have ended."); }
  }

  function clueScreen(slot, clue) {
    if (view().mode === "race") return raceScreen(clue);
    const label = `<p class="clue-label">${esc(clue.label)}</p>`;
    const out = view().outSlots?.[slot];
    const first = buzzes(clue.key)[0];
    const whoUid = clue.phase === "open" ? first?.[0] : clue.who;
    if (clue.phase === "read") {
      stage(`${label}<button class="buzzer locked" disabled><b id="count"></b><small>Read the question</small></button>`);
      return tick();
    }
    if (clue.phase !== "closed" && whoUid === net.uid) {
      deadline = clue.who === net.uid && clue.answerUntil ? clue.answerUntil : (first?.[1] || net.now()) + TYPE;
      if (clue.phase === "judging" || sent[clue.key] !== undefined) {
        return stage(`${label}<div class="p-center"><h2 class="p-title">Answer sent</h2><p class="said">${sent[clue.key] ? esc(sent[clue.key]) : "Nothing typed"}</p><p class="p-sub">The host is checking.</p></div>`);
      }
      sendFor = "answerForm";
      const fresh = stage(`<p class="first">You're first!</p><div class="burst" aria-hidden="true">${Array.from({ length: 14 }, (_, i) => `<i style="--c:${TeamColors.nth(i)};--x:${Math.round(Math.cos(i / 14 * 6.28) * 170)}px;--y:${Math.round(Math.sin(i / 14 * 6.28) * 90) - 20}px"></i>`).join("")}</div>
        <p class="seconds" id="seconds"></p><div class="timebar"><i id="timefill"></i></div>
        <form id="answerForm" class="phone-form" data-key="${esc(clue.key)}">
          <input id="answer" class="big-input answer-input" maxlength="60" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="Your answer" aria-label="Your answer">
        </form>`);
      if (fresh) { guard(); $("#answer").focus(); buzzMs([80, 60, 140]); }
      return tick();
    }
    if (clue.phase !== "closed" && whoUid) {
      const p = room.players[whoUid], t = view().teams[p?.slot?.split("s")[0]];
      return stage(`${label}<button class="buzzer locked" disabled><span class="who-dot" style="${colorVars(t?.color || "#52607a")}">${esc(clue.name || p?.name || "Someone")}</span><small>buzzed first and is answering</small></button>`);
    }
    if (clue.phase === "open" && !out) {
      return stage(`${label}<button class="buzzer ready" id="buzzBtn" data-key="${esc(clue.key)}"><b>Buzz</b></button>`);
    }
    const why = out ? "Your team already answered" : "Buzzers are closed";
    stage(`${label}<button class="buzzer locked" disabled><b>Buzz</b><small>${why}</small></button>`);
  }

  function wagerScreen(key, team) {
    const max = Number(team.max) || 0, mine = room.wagers?.[key]?.amount;
    stage(`<h2 class="p-title">Make your wager</h2><p class="p-sub">${esc(view().finalCategory)}</p>
      <form id="wagerForm" class="phone-form">
        <input id="wager" class="big-input wager-value" type="number" inputmode="numeric" min="0" max="${max}" step="1" value="${mine ?? 0}" aria-label="Wager, up to ${max}">
        <input id="slider" class="slider" type="range" min="0" max="${max}" step="1" value="${mine ?? 0}" aria-label="Wager slider" ${max ? "" : "disabled"}>
        <div class="quick3"><button class="btn" type="button" data-wager="0">0</button><button class="btn" type="button" data-wager="${Math.floor(max / 2)}">Half</button><button class="btn" type="button" data-wager="${max}">All in</button></div>
        <button class="btn primary big" type="submit">Lock wager</button>
      </form>
      <p class="p-sub" id="wagerNote"></p>`);
    $("#wagerNote").textContent = mine === undefined ? `Up to ${max}. Your team shares one wager.` : `Locked in: ${mine}. You can still change it.`;
  }

  function finalScreen(key) {
    const by = view().finalSent?.[key];
    sendFor = "finalForm";
    stage(`<h2 class="p-title">Your final answer</h2><p class="p-sub">The question is on the big screen.</p>
      <form id="finalForm" class="phone-form">
        <input id="final" class="big-input answer-input" maxlength="60" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" placeholder="Your answer" aria-label="Final answer">
      </form>
      <p class="p-sub" id="finalNote"></p>`);
    $("#finalNote").textContent = finalSent ? `Sent: ${finalSent}. You can still change it.` : by ? `Sent by ${by}. You can replace it.` : "One answer per team.";
  }

  function endScreen(key, team) {
    const ranked = teamList().sort((a, b) => b[1].score - a[1].score), won = team.score === ranked[0][1].score;
    stage(`<h2 class="p-title">${won ? "Your team wins!" : "Game over"}</h2><ol class="ranks">${ranked.map(([k, t]) =>
      `<li style="${colorVars(t.color)}"${k === key ? ' class="mine"' : ""}><span>${esc(t.name)}</span><span>${Number(t.score) || 0}</span></li>`).join("")}</ol>`);
  }

  // A full-screen flash when the host judges your team.
  function showResult(key) {
    const r = view().result, n = r?.n || "";
    if (seenResult === undefined) { seenResult = n; return; } // don't replay on rejoin
    if (n === seenResult) return;
    seenResult = n;
    // Race can award several teams at once (r.teams); Party judges one team (r.team).
    const mine = r?.teams ? (r.teams[key] ? { right: true, points: r.teams[key] } : null) : r?.team === key ? r : null;
    if (!mine) return;
    const el = $("#result");
    el.className = `result${mine.right ? "" : " wrong"}`;
    el.innerHTML = `<b>${mine.right ? "✓" : "✕"}</b><strong>${mine.right ? "Correct!" : "Not quite"}</strong><span>${mine.points > 0 ? "+" : "−"}${Math.abs(mine.points)}</span>`;
    el.hidden = false;
    buzzMs(mine.right ? [90, 50, 90, 50, 200] : [350]);
    clearTimeout(resultTimer); resultTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  /* ---------- Countdowns ---------- */
  function tick() {
    const clue = room && view().clue;
    if (!clue) return;
    if (clue.phase === "read" && $("#count")) $("#count").textContent = Math.max(1, Math.ceil((clue.readUntil - net.now()) / 1000));
    if ($("#timefill") && view().mode === "race") { // the shared 20s guess round: nothing is sent for you
      const left = Math.max(0, deadline - net.now());
      $("#timefill").style.transform = `scaleX(${Math.min(1, left / 20000)})`;
      $("#seconds").textContent = `${Math.ceil(left / 1000)} seconds`;
    } else if ($("#timefill")) {
      const left = Math.max(0, deadline - net.now());
      $("#timefill").style.transform = `scaleX(${Math.min(1, left / TYPE)})`;
      $("#seconds").textContent = `${Math.ceil(left / 1000)} seconds`;
      if (!left) send($("#answerForm").dataset.key, $("#answer").value); // time's up: send what's there
    }
  }
  setInterval(tick, 100);

  /* ---------- Actions ---------- */
  async function send(key, text) {
    if (sent[key] !== undefined) return;
    sent[key] = text.trim().slice(0, 60);
    render();
    try { await net.set(`answers/${code}/buzz/${key}/${net.uid}`, { text: sent[key] }); }
    catch (e) { console.warn("Answer:", e?.message || e); notice("Couldn't send your answer. Say it out loud."); }
  }
  async function pick(key) {
    const old = mySlot();
    if (old?.startsWith(key + "s")) { picking = false; return render(); }
    const t = view().teams[key], taken = new Set(members(key).map(([, p]) => p.slot));
    const slot = Array.from({ length: t.size }, (_, n) => `${key}s${n}`).find((s) => !taken.has(s));
    if (!slot) return;
    const update = { [path(`/players/${net.uid}/slot`)]: slot, [path(`/slots/${slot}`)]: net.uid };
    if (old) update[path(`/slots/${old}`)] = null;
    picking = false;
    try { await net.update(update); }
    catch (e) { console.warn("Team:", e?.message || e); notice("That team just filled up. Pick another."); }
  }
  async function pickColor(id) {
    const key = myKey(), old = room.colors?.[key];
    if (old === id) return;
    const update = { [path(`/colors/${key}`)]: id, [path(`/colorTaken/${id}`)]: key };
    if (old) update[path(`/colorTaken/${old}`)] = null;
    try { await net.update(update); }
    catch (e) { console.warn("Color:", e?.message || e); notice("That color isn't available. Pick another."); }
  }

  $("#joinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = clean($("#code").value), name = $("#name").value.trim();
    if (c.length !== 4) return notice("The room code is 4 letters.");
    if (name) join(c, name);
  });
  $("#code").addEventListener("input", (e) => { e.target.value = clean(e.target.value); showCode(); if (e.target.value.length === 4 && !$("#name").value) $("#name").focus(); });
  document.addEventListener("input", (e) => {
    if (e.target.id === "slider") $("#wager").value = e.target.value;
    if (e.target.id === "wager") $("#slider").value = e.target.value;
    syncSend();
  });
  // pointerdown, not click: the buzzer should fire the instant a thumb lands.
  async function buzz(button) {
    const { key, round } = button.dataset, id = round ? `${key}/${round}` : key; // Race: one buzz per guess round
    if (button.disabled || tried.has(id)) return;
    tried.add(id);
    button.disabled = true;
    buzzMs(60);
    try { await net.set(path(round ? `/rbuzz/${key}/${round}/${net.uid}` : `/buzz/${key}/${net.uid}`), net.TIME); }
    catch (e) { console.warn("Buzz:", e?.message || e); } // someone else was first, or buzzers closed
    render();
  }
  document.addEventListener("pointerdown", (e) => { const b = e.target.closest("#buzzBtn"); if (b) buzz(b); });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#buzzBtn");
    if (b) return buzz(b);
    const p = e.target.closest("[data-pick]");
    if (p) return pick(p.dataset.pick);
    const c = e.target.closest("[data-color]");
    if (c) return pickColor(c.dataset.color);
    const w = e.target.closest("[data-wager]");
    if (w) { $("#wager").value = $("#slider").value = w.dataset.wager; return; }
    if (e.target.id === "changeTeam") { picking = true; render(); }
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target.id;
    if (!["answerForm", "wagerForm", "finalForm"].includes(form)) return;
    e.preventDefault();
    const key = myKey();
    if (form === "answerForm" && e.target.dataset.round) return sendGuess(e.target.dataset.key, e.target.dataset.round, $("#answer").value);
    if (form === "answerForm") return $("#answer").value.trim() ? send(e.target.dataset.key, $("#answer").value) : undefined;
    if (form === "wagerForm") {
      const max = Number(view().teams[key].max) || 0, amount = Math.floor(Number($("#wager").value));
      if (!Number.isFinite(amount) || amount < 0 || amount > max) return ($("#wagerNote").textContent = `Choose from 0 to ${max}.`);
      try { await net.set(path(`/wagers/${key}`), { amount, by: net.uid }); buzzMs(50); }
      catch (err) { console.warn("Wager:", err?.message || err); $("#wagerNote").textContent = "Couldn't send. Wagers may be closed."; }
      return;
    }
    const text = $("#final").value.trim().slice(0, 60);
    if (!text) return;
    try { await net.set(`answers/${code}/final/${key}`, { text, by: net.uid }); finalSent = text; $("#final").blur(); buzzMs(50); render(); }
    catch (err) { console.warn("Final:", err?.message || err); $("#finalNote").textContent = "Couldn't send. Answers may be closed."; }
  });
  // Phones pause pages while locked; redraw on return.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && room?.players) render(); });

  const wanted = clean(params.get("r"));
  $("#code").value = wanted || saved.code || "";
  $("#name").value = saved.name || "";
  if (saved.code && (!wanted || wanted === saved.code)) rejoin();
  else toJoin();
}
