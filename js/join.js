/* Party mode, player's phone. Remembers the room so a refresh or lock screen rejoins the same team
 * (the anonymous sign-in keeps the same player id, and the team seat is stored in the room). */
{
  const params = new URLSearchParams(location.search);
  const seat = params.get("seat") || ""; // lets one computer act as several test players
  const APP = "player" + seat, STORE = "quiznight.join" + seat;
  const $ = (s) => document.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clean = (c) => String(c || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
  let net = null, off = null, code = "", room = null, picking = false;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE)) || {}; } catch {}

  const remember = (v) => { saved = v; try { localStorage.setItem(STORE, JSON.stringify(v)); } catch {} };
  const show = (id) => ["p-join", "p-teams", "p-game"].forEach((s) => ($("#" + s).hidden = s !== id));
  const notice = (text) => { $("#notice").textContent = text; $("#notice").hidden = !text; };
  const path = (p = "") => `rooms/${code}${p}`;

  function toJoin(message = "") {
    off?.(); off = null; room = null;
    $("#joinBtn").disabled = false;
    notice(message); show("p-join");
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
    notice("Reconnecting…"); show(null);
    try { net = await PartyNet.connect(APP); }
    catch (e) { return toJoin(PartyNet.explain(e)); }
    code = saved.code;
    watch();
  }
  function watch() {
    off?.();
    const ended = () => { remember({ name: saved.name }); toJoin("That room has ended."); };
    off = net.watch(path(), (data) => {
      if (!data?.meta) return ended();
      room = data;
      if (!data.players?.[net.uid]) { remember({ name: saved.name }); return toJoin("You're no longer in that room. Join again if you like."); }
      render();
    }, ended);
  }

  const me = () => room.players[net.uid];
  const mySlot = () => (me().slot && room.slots?.[me().slot] === net.uid ? me().slot : null);
  const members = (key) => Object.entries(room.players || {}).filter(([uid, p]) => p.slot?.startsWith(key + "s") && room.slots?.[p.slot] === uid);
  const teamList = () => Object.entries(room.view?.teams || {}).sort((a, b) => +a[0].slice(1) - +b[0].slice(1));

  function render() {
    notice("");
    const slot = mySlot(), view = room.view || {};
    if (!slot || picking) return renderPicker(slot);
    const key = slot.split("s")[0], team = view.teams?.[key];
    if (!team) return;
    show("p-game");
    $("#myTeam").style.setProperty("--c", team.color);
    const mates = members(key).map(([, p]) => p.name).filter((n) => n !== me().name);
    $("#myTeam").innerHTML = `<strong>${esc(team.name)}</strong><span>${esc(me().name)}${mates.length ? `, with ${mates.map(esc).join(", ")}` : ""}</span>`;
    renderPlay(key, team, view);
    $("#phoneScores").innerHTML = teamList().map(([k, t]) =>
      `<li style="--c:${esc(t.color)}"${k === key ? ' class="mine"' : ""}><span>${esc(t.name)}</span><span>${Number(t.score) || 0}</span></li>`)
      .join("");
    $("#changeTeam").hidden = view.status !== "lobby";
  }

  function renderPlay(key, team, view) {
    const el = $("#play");
    if (view.status === "ended") {
      const top = Math.max(...teamList().map(([, t]) => t.score));
      el.innerHTML = `<p class="phone-msg">${team.score === top ? "Your team wins!" : "Game over"}</p>`;
    } else if (view.status === "lobby") {
      el.innerHTML = `<p class="phone-msg">You're in. Waiting for the host to start.</p>`;
    } else if (view.finalStep === "wager") {
      const sent = room.wagers?.[key]?.amount;
      const typed = $("#wager")?.value;
      el.innerHTML = `<form id="wagerForm" class="phone-form">
        <p class="phone-msg">Final round: ${esc(view.finalCategory)}</p>
        <label class="field-label" for="wager">Your team's wager (0 to ${Number(team.max) || 0})</label>
        <input id="wager" class="search code-input" type="number" inputmode="numeric" min="0" max="${Number(team.max) || 0}" step="1" value="${esc(typed ?? sent ?? "")}" required>
        <button class="btn primary big" type="submit">${sent === undefined ? "Lock wager" : "Change wager"}</button>
        <p class="phone-sub" id="wagerNote">${sent === undefined ? "Your team shares one wager." : `Your team's wager: ${Number(sent)}`}</p>
      </form>`;
    } else if (view.finalStep) {
      el.innerHTML = `<p class="phone-msg">${view.finalStep === "question" ? "Write down your answer!" : "Final round: watch the big screen."}</p>`;
    } else if (view.buzzKey) {
      const buzzes = Object.entries(room.buzz?.[view.buzzKey] || {}).sort((a, b) => a[1] - b[1]);
      const mine = buzzes.some(([uid]) => uid === net.uid);
      const first = buzzes[0] && room.players[buzzes[0][0]]?.name;
      const note = !buzzes.length ? "" : buzzes[0][0] === net.uid ? "You were first!" : `${first} buzzed first`;
      el.innerHTML = `<p class="phone-sub">${esc(view.clue)}</p>
        <button class="buzzer" id="buzzBtn" data-key="${esc(view.buzzKey)}" ${mine ? "disabled" : ""}>${mine ? "Buzzed" : "Buzz"}</button>
        <p class="phone-msg" aria-live="assertive">${esc(note)}</p>`;
    } else {
      el.innerHTML = `<p class="phone-msg">${view.clue ? "Buzzers are closed." : "Watch the big screen."}</p>`;
    }
  }

  function renderPicker(slot) {
    show("p-teams");
    $("#teamCards").innerHTML = teamList().map(([key, t]) => {
      const people = members(key), mine = slot?.startsWith(key + "s"), full = !mine && people.length >= t.size;
      return `<button class="phone-team" style="--c:${esc(t.color)}" data-pick="${esc(key)}" ${full ? "disabled" : ""}>
        <strong>${esc(t.name)}</strong>
        <span>${full ? "Full" : `${people.length} of ${t.size}`}${people.length ? `: ${people.map(([, p]) => esc(p.name)).join(", ")}` : ""}</span>
      </button>`;
    }).join("");
  }

  async function pick(key) {
    const old = mySlot();
    if (old?.startsWith(key + "s")) { picking = false; return render(); }
    const t = room.view.teams[key], taken = new Set(members(key).map(([, p]) => p.slot));
    const slot = Array.from({ length: t.size }, (_, n) => `${key}s${n}`).find((s) => !taken.has(s));
    if (!slot) return;
    const update = { [path(`/players/${net.uid}/slot`)]: slot, [path(`/slots/${slot}`)]: net.uid };
    if (old) update[path(`/slots/${old}`)] = null;
    picking = false;
    try { await net.update(update); }
    catch (e) { console.warn("Team:", e?.message || e); notice("That team just filled up. Pick another."); }
  }

  $("#joinForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const c = clean($("#code").value), name = $("#name").value.trim();
    if (c.length !== 4) return notice("The room code is 4 letters.");
    if (name) join(c, name);
  });
  $("#code").addEventListener("input", (e) => { e.target.value = clean(e.target.value); });
  document.addEventListener("click", async (e) => {
    const p = e.target.closest("[data-pick]");
    if (p) return pick(p.dataset.pick);
    if (e.target.id === "changeTeam") { picking = true; return render(); }
    const b = e.target.closest("#buzzBtn");
    if (b && !b.disabled) {
      b.disabled = true; b.textContent = "Buzzed"; navigator.vibrate?.(60);
      net.set(path(`/buzz/${b.dataset.key}/${net.uid}`), net.TIME).catch((err) => console.warn("Buzz:", err?.message || err));
    }
  });
  document.addEventListener("submit", async (e) => {
    if (e.target.id !== "wagerForm") return;
    e.preventDefault();
    const key = mySlot().split("s")[0], max = Number(room.view.teams[key].max) || 0;
    const amount = Math.floor(Number($("#wager").value));
    if (!Number.isFinite(amount) || amount < 0 || amount > max) return ($("#wagerNote").textContent = `Choose from 0 to ${max}.`);
    try { await net.set(path(`/wagers/${key}`), { amount, by: net.uid }); }
    catch (err) { console.warn("Wager:", err?.message || err); $("#wagerNote").textContent = "Couldn't send. Wagers may be closed."; }
  });
  // Phones pause pages while locked; redraw (or reconnect) on return.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && room?.players) render(); });

  const wanted = clean(params.get("r"));
  $("#code").value = wanted || saved.code || "";
  $("#name").value = saved.name || "";
  if (saved.code && (!wanted || wanted === saved.code)) rejoin();
  else show("p-join");
}
