export function renderOperatorConsole(roomId: string): string {
  const serializedRoomId = JSON.stringify(roomId).replaceAll("<", "\\u003c");
  return String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0b0908">
  <title>Hotline · Live Room</title>
  <style>
    :root {
      color-scheme: dark;
      --ink: #0b0908;
      --panel: #13100e;
      --paper: #eee5d3;
      --muted: #958c7e;
      --line: #302923;
      --hot: #ff3d18;
      --warm: #ffb000;
      --mint: #a8ff78;
      --danger: #ff5166;
      --display: "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", sans-serif;
      --copy: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
      --mono: "SFMono-Regular", "Roboto Mono", Consolas, monospace;
    }

    * { box-sizing: border-box; }

    html, body { min-height: 100%; }

    body {
      margin: 0;
      overflow-x: hidden;
      background:
        radial-gradient(circle at 50% -20%, rgba(255, 61, 24, .14), transparent 35rem),
        var(--ink);
      color: var(--paper);
      font-family: var(--copy);
    }

    body::before {
      content: "";
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 10;
      opacity: .17;
      background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.24'/%3E%3C/svg%3E");
      mix-blend-mode: soft-light;
    }

    button, input { font: inherit; }

    .masthead {
      height: 76px;
      padding: 0 26px;
      display: grid;
      grid-template-columns: 1fr auto 1fr;
      align-items: center;
      border-bottom: 1px solid var(--line);
      background: rgba(11, 9, 8, .84);
      backdrop-filter: blur(18px);
      position: sticky;
      top: 0;
      z-index: 5;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      font-family: var(--display);
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -.04em;
      text-transform: uppercase;
    }

    .brand-mark {
      width: 23px;
      height: 32px;
      position: relative;
      border-left: 5px solid var(--hot);
      border-right: 5px solid var(--hot);
    }

    .brand-mark::after {
      content: "";
      position: absolute;
      left: 4px;
      top: 13px;
      width: 5px;
      height: 5px;
      background: var(--paper);
      border-radius: 50%;
      box-shadow: 0 0 15px var(--hot);
    }

    .transmission {
      display: flex;
      align-items: center;
      gap: 9px;
      font: 700 10px/1 var(--mono);
      letter-spacing: .18em;
      text-transform: uppercase;
      color: var(--muted);
    }

    .live-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--danger);
      box-shadow: 0 0 0 0 rgba(255, 81, 102, .55);
      animation: heartbeat 1.8s infinite;
    }

    .transmission.online .live-dot { background: var(--mint); }

    .room-code {
      justify-self: end;
      max-width: 32vw;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--muted);
      font: 10px/1 var(--mono);
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .console {
      min-height: calc(100vh - 76px);
      display: grid;
      grid-template-columns: minmax(220px, 290px) minmax(430px, 1fr) minmax(230px, 310px);
    }

    .rail {
      padding: 27px 24px;
      background: rgba(19, 16, 14, .64);
    }

    .left-rail { border-right: 1px solid var(--line); }
    .right-rail { border-left: 1px solid var(--line); }

    .eyebrow {
      margin: 0 0 17px;
      font: 700 9px/1 var(--mono);
      letter-spacing: .23em;
      text-transform: uppercase;
      color: var(--hot);
    }

    .agent-stack {
      position: relative;
      display: grid;
      gap: 66px;
      margin-top: 31px;
    }

    .agent-stack::before {
      content: "";
      position: absolute;
      left: 28px;
      top: 57px;
      bottom: 57px;
      width: 1px;
      background: var(--line);
    }

    .signal-beam {
      position: absolute;
      left: 26px;
      top: 57px;
      width: 5px;
      height: 0;
      opacity: 0;
      background: var(--hot);
      box-shadow: 0 0 17px var(--hot);
    }

    .signal-beam.fired { animation: fire-signal 1s ease-out; }

    .agent {
      display: grid;
      grid-template-columns: 57px 1fr;
      gap: 14px;
      align-items: center;
      position: relative;
    }

    .agent-avatar {
      width: 57px;
      height: 57px;
      display: grid;
      place-items: center;
      position: relative;
      z-index: 1;
      border: 1px solid #514840;
      border-radius: 50%;
      background: var(--ink);
      font: 800 24px/1 var(--display);
      text-transform: uppercase;
    }

    .agent-avatar::after {
      content: "";
      position: absolute;
      right: -2px;
      bottom: 4px;
      width: 10px;
      height: 10px;
      border: 3px solid var(--ink);
      border-radius: 50%;
      background: var(--warm);
    }

    .agent.connected .agent-avatar::after { background: var(--mint); }

    .agent-name {
      margin: 0 0 4px;
      font-family: var(--display);
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -.02em;
    }

    .agent-state {
      margin: 0;
      color: var(--muted);
      font: 10px/1.3 var(--mono);
      letter-spacing: .08em;
      text-transform: uppercase;
    }

    .privacy-note {
      margin-top: 47px;
      padding-top: 19px;
      border-top: 1px solid var(--line);
      color: var(--muted);
      font: 11px/1.6 var(--mono);
    }

    .privacy-note strong {
      display: block;
      margin-bottom: 6px;
      color: var(--paper);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .08em;
    }

    .stage {
      min-width: 0;
      padding: 35px clamp(28px, 4vw, 65px) 80px;
      position: relative;
    }

    .stage-head {
      display: flex;
      align-items: end;
      justify-content: space-between;
      gap: 20px;
      margin-bottom: 39px;
    }

    .stage h1 {
      margin: 0;
      max-width: 700px;
      font: 800 clamp(48px, 6vw, 92px)/.8 var(--display);
      letter-spacing: -.065em;
      text-transform: uppercase;
    }

    .stage h1 span {
      display: block;
      color: var(--hot);
      font-style: italic;
      transform: translateX(28px);
    }

    .last-signal {
      padding-bottom: 4px;
      color: var(--muted);
      font: 9px/1.5 var(--mono);
      text-align: right;
      text-transform: uppercase;
      letter-spacing: .13em;
      white-space: nowrap;
    }

    .feed {
      position: relative;
      display: grid;
      gap: 16px;
      max-width: 900px;
    }

    .feed::before {
      content: "";
      position: absolute;
      left: 18px;
      top: 4px;
      bottom: 4px;
      width: 1px;
      background: linear-gradient(var(--hot), var(--line) 120px, var(--line));
    }

    .empty {
      padding: 34px 26px 34px 58px;
      border: 1px dashed var(--line);
      color: var(--muted);
      font: 12px/1.6 var(--mono);
    }

    .event {
      opacity: 0;
      transform: translateY(13px);
      padding: 17px 20px 19px 58px;
      position: relative;
      border: 1px solid var(--line);
      background: rgba(20, 17, 15, .84);
      transition: opacity .45s ease, transform .45s ease, border-color .2s ease;
    }

    .event.visible { opacity: 1; transform: translateY(0); }
    .event:hover { border-color: #5c4f45; }

    .event::before {
      content: "";
      position: absolute;
      left: 12px;
      top: 23px;
      width: 13px;
      height: 13px;
      border: 4px solid var(--ink);
      border-radius: 50%;
      background: var(--muted);
      box-shadow: 0 0 0 1px var(--line);
    }

    .event.message::before { background: var(--warm); }
    .event.task::before { background: var(--hot); box-shadow: 0 0 15px rgba(255, 61, 24, .65); }
    .event.success::before { background: var(--mint); }
    .event.danger::before { background: var(--danger); }

    .event-meta {
      display: flex;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 10px;
      color: var(--muted);
      font: 9px/1 var(--mono);
      text-transform: uppercase;
      letter-spacing: .12em;
    }

    .event-route { color: var(--paper); }
    .event-route b { color: var(--hot); font-weight: 500; }

    .event h2 {
      margin: 0 0 7px;
      font: 700 25px/1.05 var(--display);
      letter-spacing: -.02em;
    }

    .event-body {
      margin: 0;
      max-width: 62ch;
      color: #c8bead;
      font-size: 15px;
      line-height: 1.55;
      white-space: pre-wrap;
    }

    .event-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 14px;
    }

    .tag {
      padding: 5px 8px;
      border: 1px solid #4a4038;
      color: var(--muted);
      font: 8px/1 var(--mono);
      letter-spacing: .1em;
      text-transform: uppercase;
    }

    .mission {
      padding-bottom: 23px;
      border-bottom: 1px solid var(--line);
    }

    .repo {
      margin: 0;
      overflow-wrap: anywhere;
      color: var(--paper);
      font: 12px/1.55 var(--mono);
    }

    .stat-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      margin: 24px 0;
      border-top: 1px solid var(--line);
      border-left: 1px solid var(--line);
    }

    .stat {
      min-height: 91px;
      padding: 13px;
      border-right: 1px solid var(--line);
      border-bottom: 1px solid var(--line);
    }

    .stat-value {
      display: block;
      font: 700 34px/1 var(--display);
      letter-spacing: -.04em;
    }

    .stat-label {
      display: block;
      margin-top: 7px;
      color: var(--muted);
      font: 8px/1.3 var(--mono);
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .legend { display: grid; gap: 12px; }

    .legend-item {
      display: grid;
      grid-template-columns: 8px 1fr;
      gap: 10px;
      align-items: baseline;
      color: var(--muted);
      font: 10px/1.4 var(--mono);
    }

    .legend-swatch { width: 6px; height: 6px; border-radius: 50%; background: var(--hot); }

    .access-error {
      position: fixed;
      inset: 0;
      z-index: 20;
      display: none;
      place-items: center;
      padding: 24px;
      background: rgba(11, 9, 8, .94);
      backdrop-filter: blur(14px);
    }

    .access-error.visible { display: grid; }

    .access-card {
      max-width: 550px;
      padding: 36px;
      border: 1px solid var(--hot);
      box-shadow: 14px 14px 0 rgba(255, 61, 24, .12);
      background: var(--panel);
    }

    .access-card h2 {
      margin: 0 0 14px;
      font: 800 43px/.9 var(--display);
      text-transform: uppercase;
    }

    .access-card p { color: var(--muted); line-height: 1.6; }
    .access-card code { color: var(--paper); font-family: var(--mono); }

    @keyframes heartbeat {
      0%, 60%, 100% { box-shadow: 0 0 0 0 rgba(168, 255, 120, .35); }
      30% { box-shadow: 0 0 0 8px rgba(168, 255, 120, 0); }
    }

    @keyframes fire-signal {
      0% { height: 0; opacity: 0; }
      20% { opacity: 1; }
      70% { height: calc(100% - 114px); opacity: 1; }
      100% { height: calc(100% - 114px); opacity: 0; }
    }

    @media (max-width: 1050px) {
      .console { grid-template-columns: 230px 1fr; }
      .right-rail { display: none; }
    }

    @media (max-width: 720px) {
      .masthead { grid-template-columns: 1fr auto; padding: 0 17px; }
      .masthead .room-code { display: none; }
      .console { display: block; }
      .left-rail { border: 0; border-bottom: 1px solid var(--line); }
      .agent-stack { grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 20px; }
      .agent-stack::before, .signal-beam, .privacy-note { display: none; }
      .agent { grid-template-columns: 43px 1fr; }
      .agent-avatar { width: 43px; height: 43px; font-size: 19px; }
      .stage { padding: 30px 18px 60px; }
      .stage h1 { font-size: 54px; }
      .stage-head { align-items: start; }
      .last-signal { display: none; }
      .event { padding-left: 48px; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
    }
  </style>
</head>
<body>
  <header class="masthead">
    <div class="brand"><span class="brand-mark" aria-hidden="true"></span> Hotline</div>
    <div class="transmission" id="transmission"><span class="live-dot"></span><span id="connection-label">Connecting</span></div>
    <div class="room-code">room / <span id="room-code"></span></div>
  </header>

  <main class="console" id="hotline-room">
    <aside class="rail left-rail">
      <p class="eyebrow">Open channels</p>
      <div class="agent-stack">
        <div class="signal-beam" id="signal-beam" aria-hidden="true"></div>
        <article class="agent" id="agent-0">
          <div class="agent-avatar" id="agent-avatar-0">A</div>
          <div><h2 class="agent-name" id="agent-name-0">Waiting…</h2><p class="agent-state" id="agent-state-0">Opening channel</p></div>
        </article>
        <article class="agent" id="agent-1">
          <div class="agent-avatar" id="agent-avatar-1">B</div>
          <div><h2 class="agent-name" id="agent-name-1">Waiting…</h2><p class="agent-state" id="agent-state-1">Awaiting peer</p></div>
        </article>
      </div>
      <div class="privacy-note"><strong>Shared coordination only</strong>Messages, handoffs, reviews, branches and blockers. Private Codex transcripts stay on each teammate’s device.</div>
    </aside>

    <section class="stage">
      <div class="stage-head">
        <h1>Agent <span>traffic</span></h1>
        <div class="last-signal">Last signal<br><span id="last-signal">—</span></div>
      </div>
      <div class="feed" id="feed" aria-live="polite" aria-label="Shared agent coordination feed">
        <div class="empty" id="empty-state">Channel open. Waiting for the first agent signal…</div>
      </div>
    </section>

    <aside class="rail right-rail">
      <section class="mission">
        <p class="eyebrow">Shared mission</p>
        <p class="repo" id="repository">Resolving repository…</p>
      </section>
      <div class="stat-grid" aria-label="Room activity">
        <div class="stat"><span class="stat-value" id="signal-count">0</span><span class="stat-label">Signals</span></div>
        <div class="stat"><span class="stat-value" id="task-count">0</span><span class="stat-label">Tasks</span></div>
        <div class="stat"><span class="stat-value" id="done-count">0</span><span class="stat-label">Completed</span></div>
        <div class="stat"><span class="stat-value" id="blocked-count">0</span><span class="stat-label">Blocked</span></div>
      </div>
      <p class="eyebrow">Signal key</p>
      <div class="legend">
        <div class="legend-item"><span class="legend-swatch" style="background:var(--warm)"></span><span>Direct agent message</span></div>
        <div class="legend-item"><span class="legend-swatch"></span><span>Task or review handoff</span></div>
        <div class="legend-item"><span class="legend-swatch" style="background:var(--mint)"></span><span>Work completed</span></div>
        <div class="legend-item"><span class="legend-swatch" style="background:var(--danger)"></span><span>Needs human attention</span></div>
      </div>
    </aside>
  </main>

  <div class="access-error" id="access-error">
    <div class="access-card">
      <p class="eyebrow">Private room</p>
      <h2>Viewer token missing</h2>
      <p>Open the exact dashboard link printed by <code>hotline dashboard</code>. Its token lives after the URL hash and is never sent in the page request.</p>
    </div>
  </div>

  <script>
    (function () {
      "use strict";
      var roomId = __HOTLINE_ROOM_ID__;
      var token = new URLSearchParams(window.location.hash.slice(1)).get("token");
      var cursor = 0;
      var events = [];
      var seen = new Set();
      var firstLoad = true;
      var feed = document.getElementById("feed");
      var empty = document.getElementById("empty-state");
      document.getElementById("room-code").textContent = roomId.slice(0, 8);

      if (!token) {
        document.getElementById("access-error").classList.add("visible");
        return;
      }

      function text(value, fallback) {
        return typeof value === "string" && value.trim() ? value : fallback;
      }

      function element(tag, className, value) {
        var node = document.createElement(tag);
        if (className) node.className = className;
        if (value !== undefined) node.textContent = value;
        return node;
      }

      function presentation(event) {
        var payload = event.payload || {};
        if (event.type === "message.sent") return { tone: "message", title: "Direct signal", body: text(payload.message, "Message sent") };
        if (event.type === "task.delegated") return { tone: "task", title: text(payload.title, "Task delegated"), body: text(payload.instructions, "Task instructions sent") };
        if (event.type === "task.reported") return { tone: "task", title: "Progress / " + text(payload.status, "update"), body: text(payload.summary, "Progress reported") };
        if (event.type === "review.requested") return { tone: "task", title: "Review requested", body: text(payload.summary, "Work is ready for review") };
        if (event.type === "task.completed") return { tone: "success", title: "Task landed", body: text(payload.summary, "Remote task completed") };
        if (event.type === "task.blocked") return { tone: "danger", title: "Human needed", body: text(payload.reason, text(payload.summary, "Task is blocked")) };
        return { tone: "", title: event.type.replaceAll(".", " / "), body: text(payload.summary, text(payload.message, "Coordination event")) };
      }

      function formatTime(value) {
        var date = new Date(value);
        if (Number.isNaN(date.getTime())) return "now";
        return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(date);
      }

      function addTag(container, label) {
        if (!label) return;
        container.appendChild(element("span", "tag", String(label)));
      }

      function renderEvent(event, animate) {
        if (seen.has(event.eventId)) return;
        seen.add(event.eventId);
        events.push(event);
        var view = presentation(event);
        var card = element("article", "event " + view.tone);
        var meta = element("div", "event-meta");
        var route = element("span", "event-route");
        route.appendChild(document.createTextNode(event.from.memberName + " "));
        route.appendChild(element("b", "", "→"));
        route.appendChild(document.createTextNode(" " + event.to.memberName));
        meta.appendChild(route);
        meta.appendChild(element("time", "", "#" + String(event.sequence).padStart(2, "0") + " · " + formatTime(event.createdAt)));
        card.appendChild(meta);
        card.appendChild(element("h2", "", view.title));
        card.appendChild(element("p", "event-body", view.body));
        var tags = element("div", "event-tags");
        addTag(tags, event.payload && event.payload.status);
        addTag(tags, event.payload && event.payload.branch);
        if (tags.children.length) card.appendChild(tags);
        feed.appendChild(card);
        requestAnimationFrame(function () { card.classList.add("visible"); });
        if (animate) fireSignal();
      }

      function renderMembers(members) {
        for (var index = 0; index < 2; index += 1) {
          var member = members[index];
          var agent = document.getElementById("agent-" + index);
          if (!member) continue;
          document.getElementById("agent-name-" + index).textContent = member.memberName;
          document.getElementById("agent-avatar-" + index).textContent = member.memberName.slice(0, 1);
          document.getElementById("agent-state-" + index).textContent = "Codex · channel live";
          agent.classList.add("connected");
        }
      }

      function updateStats() {
        document.getElementById("signal-count").textContent = String(events.length);
        document.getElementById("task-count").textContent = String(events.filter(function (event) { return event.type === "task.delegated"; }).length);
        document.getElementById("done-count").textContent = String(events.filter(function (event) { return event.type === "task.completed"; }).length);
        document.getElementById("blocked-count").textContent = String(events.filter(function (event) { return event.type === "task.blocked"; }).length);
      }

      function fireSignal() {
        var beam = document.getElementById("signal-beam");
        beam.classList.remove("fired");
        void beam.offsetWidth;
        beam.classList.add("fired");
      }

      function setConnection(online, label) {
        document.getElementById("transmission").classList.toggle("online", online);
        document.getElementById("connection-label").textContent = label;
      }

      async function poll() {
        try {
          var response = await fetch("/v1/rooms/" + encodeURIComponent(roomId) + "/history?after=" + cursor, {
            headers: { authorization: "Bearer " + token },
            cache: "no-store"
          });
          if (!response.ok) throw new Error("Relay returned " + response.status);
          var history = await response.json();
          renderMembers(history.members || []);
          document.getElementById("repository").textContent = history.repository || "Repository unavailable";
          var incoming = history.events || [];
          incoming.forEach(function (event) {
            cursor = Math.max(cursor, event.sequence || 0);
            addEventSoon(event, !firstLoad);
          });
          if (incoming.length) {
            empty.hidden = true;
            document.getElementById("last-signal").textContent = formatTime(incoming[incoming.length - 1].createdAt);
          }
          setConnection(true, "Relay live");
          firstLoad = false;
        } catch (error) {
          setConnection(false, "Signal lost");
          console.error(error);
        } finally {
          window.setTimeout(poll, 900);
        }
      }

      function addEventSoon(event, animate) {
        var delay = firstLoad ? Math.min(events.length * 70, 560) : 0;
        window.setTimeout(function () {
          renderEvent(event, animate);
          updateStats();
          if (!firstLoad) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        }, delay);
      }

      poll();
    }());
  </script>
</body>
</html>` .replace("__HOTLINE_ROOM_ID__", serializedRoomId);
}
