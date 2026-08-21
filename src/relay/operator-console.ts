export function renderOperatorConsole(roomId: string): string {
  const serializedRoomId = JSON.stringify(roomId).replaceAll("<", "\\u003c");
  return String.raw`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0d0f0e">
  <title>Hotline · Live Room</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0d0f0e;
      --surface: #111411;
      --surface-raised: #151815;
      --surface-active: #191d19;
      --line: #292e29;
      --line-strong: #3a413a;
      --text: #d5dad3;
      --text-strong: #eef1ec;
      --muted: #7e867e;
      --faint: #565d56;
      --green: #91aa8a;
      --amber: #b5a36b;
      --red: #bd7777;
      --blue: #7f9ea6;
      --mono: "Berkeley Mono", "SFMono-Regular", "Cascadia Code", "Roboto Mono", Menlo, Consolas, monospace;
    }

    * { box-sizing: border-box; }

    html, body { min-height: 100%; }

    body {
      margin: 0;
      min-width: 320px;
      background: var(--bg);
      color: var(--text);
      font-family: var(--mono);
      font-size: 13px;
      line-height: 1.5;
    }

    button, input { font: inherit; }

    .topbar {
      min-height: 48px;
      display: grid;
      grid-template-columns: 246px minmax(0, 1fr) 280px;
      position: sticky;
      top: 0;
      z-index: 5;
      border-bottom: 1px solid var(--line);
      background: var(--surface);
    }

    .topbar-cell {
      min-width: 0;
      display: flex;
      align-items: center;
      padding: 0 16px;
    }

    .topbar-cell + .topbar-cell { border-left: 1px solid var(--line); }

    .brand {
      gap: 9px;
      color: var(--text-strong);
      font-weight: 650;
      letter-spacing: -.02em;
    }

    .prompt-mark { color: var(--green); }

    .version {
      padding: 1px 5px;
      border: 1px solid var(--line);
      color: var(--faint);
      font-size: 9px;
      font-weight: 500;
      letter-spacing: .05em;
    }

    .breadcrumb {
      gap: 7px;
      overflow: hidden;
      color: var(--muted);
      font-size: 11px;
      white-space: nowrap;
    }

    .breadcrumb span {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .breadcrumb-separator { color: var(--faint); }

    .relay-state {
      justify-content: space-between;
      gap: 12px;
      color: var(--muted);
      font-size: 10px;
      letter-spacing: .06em;
      text-transform: uppercase;
    }

    .status-label {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }

    .status-indicator {
      width: 7px;
      height: 7px;
      border: 1px solid var(--red);
      background: transparent;
    }

    .relay-state.online .status-indicator {
      border-color: var(--green);
      background: var(--green);
    }

    .room-code {
      color: var(--faint);
      font-variant-numeric: tabular-nums;
    }

    .console {
      min-height: calc(100vh - 48px);
      display: grid;
      grid-template-columns: 246px minmax(0, 1fr) 280px;
    }

    .sidebar,
    .inspector {
      min-width: 0;
      background: var(--surface);
    }

    .sidebar { border-right: 1px solid var(--line); }
    .inspector { border-left: 1px solid var(--line); }

    .section {
      padding: 16px;
      border-bottom: 1px solid var(--line);
    }

    .section-title {
      margin: 0 0 12px;
      color: var(--faint);
      font-size: 9px;
      font-weight: 600;
      letter-spacing: .12em;
      text-transform: uppercase;
    }

    .agent-list { display: grid; gap: 4px; }

    .agent {
      min-width: 0;
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) auto;
      align-items: center;
      gap: 10px;
      padding: 8px;
      border: 1px solid transparent;
    }

    .agent.connected {
      border-color: var(--line);
      background: var(--surface-raised);
    }

    .agent-avatar {
      width: 28px;
      height: 28px;
      display: grid;
      place-items: center;
      border: 1px solid var(--line-strong);
      background: var(--bg);
      color: var(--muted);
      font-size: 11px;
      text-transform: lowercase;
    }

    .agent.connected .agent-avatar {
      border-color: #52624f;
      color: var(--green);
    }

    .agent-copy { min-width: 0; }

    .agent-name {
      margin: 0;
      overflow: hidden;
      color: var(--text);
      font-size: 12px;
      font-weight: 550;
      line-height: 1.35;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .agent-state {
      margin: 1px 0 0;
      color: var(--faint);
      font-size: 9px;
      line-height: 1.35;
    }

    .agent-state-dot {
      width: 6px;
      height: 6px;
      border: 1px solid var(--amber);
    }

    .agent.connected .agent-state-dot {
      border-color: var(--green);
      background: var(--green);
    }

    .workflow-list {
      display: grid;
      gap: 9px;
      color: var(--muted);
      font-size: 10px;
    }

    .workflow-row {
      display: grid;
      grid-template-columns: 14px 1fr;
      gap: 8px;
    }

    .workflow-key { color: var(--faint); }

    .privacy-note {
      color: var(--faint);
      font-size: 10px;
      line-height: 1.6;
    }

    .privacy-note strong {
      display: block;
      margin-bottom: 5px;
      color: var(--muted);
      font-weight: 550;
    }

    .activity-shell {
      min-width: 0;
      background: var(--bg);
    }

    .activity-toolbar {
      min-height: 70px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      padding: 14px 18px;
      border-bottom: 1px solid var(--line);
      background: var(--surface-raised);
    }

    .activity-title {
      margin: 0;
      color: var(--text-strong);
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -.01em;
    }

    .activity-subtitle {
      margin: 2px 0 0;
      color: var(--faint);
      font-size: 10px;
    }

    .last-signal {
      color: var(--faint);
      font-size: 9px;
      text-align: right;
      text-transform: uppercase;
      white-space: nowrap;
    }

    .last-signal span {
      display: block;
      margin-top: 2px;
      color: var(--muted);
      font-size: 10px;
      font-variant-numeric: tabular-nums;
      text-transform: none;
    }

    .log-head {
      display: grid;
      grid-template-columns: 76px 130px minmax(0, 1fr);
      padding: 7px 18px;
      border-bottom: 1px solid var(--line);
      color: var(--faint);
      font-size: 9px;
      letter-spacing: .08em;
      text-transform: uppercase;
    }

    .feed {
      position: relative;
      min-height: 340px;
    }

    .feed.signal-active::before {
      content: "";
      position: absolute;
      inset: 0 auto 0 0;
      z-index: 2;
      width: 2px;
      background: var(--green);
      animation: signal-flash .8s ease-out both;
    }

    .empty {
      margin: 18px;
      padding: 18px;
      border: 1px dashed var(--line);
      background: var(--surface);
      color: var(--faint);
      font-size: 11px;
    }

    .empty-command { color: var(--muted); }

    .event-row {
      display: grid;
      grid-template-columns: 76px 130px minmax(0, 1fr);
      opacity: 0;
      transform: translateY(2px);
      border-bottom: 1px solid var(--line);
      background: var(--bg);
      transition: opacity .14s ease, transform .14s ease, background .14s ease;
    }

    .event-row.visible {
      opacity: 1;
      transform: translateY(0);
    }

    .event-row:hover { background: var(--surface); }

    .event-time,
    .event-source,
    .event-content { padding: 13px 12px; }

    .event-time,
    .event-source { border-right: 1px solid var(--line); }

    .event-time {
      padding-left: 18px;
      color: var(--faint);
      font-size: 9px;
      font-variant-numeric: tabular-nums;
    }

    .event-source {
      min-width: 0;
      color: var(--muted);
      font-size: 10px;
    }

    .event-source strong {
      display: block;
      overflow: hidden;
      color: var(--text);
      font-weight: 550;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .event-route {
      display: block;
      margin-top: 2px;
      overflow: hidden;
      color: var(--faint);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .event-content {
      min-width: 0;
      position: relative;
      padding-left: 16px;
    }

    .event-content::before {
      content: "";
      position: absolute;
      left: 0;
      top: 16px;
      width: 2px;
      height: 14px;
      background: var(--faint);
    }

    .event-row.message .event-content::before { background: var(--blue); }
    .event-row.task .event-content::before { background: var(--amber); }
    .event-row.success .event-content::before { background: var(--green); }
    .event-row.danger .event-content::before { background: var(--red); }

    .event-kind {
      margin-bottom: 4px;
      color: var(--faint);
      font-size: 9px;
      letter-spacing: .05em;
    }

    .event-title {
      margin: 0;
      color: var(--text-strong);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.45;
    }

    .event-body {
      max-width: 76ch;
      margin: 4px 0 0;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.6;
      white-space: pre-wrap;
    }

    .event-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 9px;
    }

    .tag {
      padding: 2px 6px;
      border: 1px solid var(--line-strong);
      color: var(--muted);
      font-size: 9px;
    }

    .repo {
      margin: 0;
      overflow-wrap: anywhere;
      color: var(--text);
      font-size: 10px;
      line-height: 1.6;
    }

    .metadata-list { display: grid; }

    .metadata-row {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 14px;
      padding: 8px 0;
      border-bottom: 1px solid var(--line);
      font-size: 10px;
    }

    .metadata-row:last-child { border-bottom: 0; }
    .metadata-key { color: var(--faint); }

    .metadata-value {
      color: var(--muted);
      font-variant-numeric: tabular-nums;
      text-align: right;
    }

    .metadata-value.healthy { color: var(--green); }

    .stats { display: grid; }

    .stat {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      padding: 8px 0;
      border-bottom: 1px solid var(--line);
    }

    .stat:last-child { border-bottom: 0; }

    .stat-label {
      color: var(--muted);
      font-size: 10px;
    }

    .stat-value {
      color: var(--text);
      font-size: 11px;
      font-variant-numeric: tabular-nums;
    }

    .legend { display: grid; gap: 8px; }

    .legend-item {
      display: grid;
      grid-template-columns: 8px 1fr;
      align-items: center;
      gap: 9px;
      color: var(--muted);
      font-size: 9px;
    }

    .legend-mark {
      width: 2px;
      height: 10px;
      background: var(--faint);
    }

    .access-error {
      position: fixed;
      inset: 0;
      z-index: 20;
      display: none;
      place-items: center;
      padding: 24px;
      background: var(--bg);
    }

    .access-error.visible { display: grid; }

    .access-card {
      width: min(520px, 100%);
      padding: 22px;
      border: 1px solid var(--line-strong);
      background: var(--surface);
    }

    .access-card h2 {
      margin: 0 0 10px;
      color: var(--text-strong);
      font-size: 14px;
    }

    .access-card p {
      margin: 0;
      color: var(--muted);
      font-size: 11px;
      line-height: 1.7;
    }

    .access-card code { color: var(--text); }

    @keyframes signal-flash {
      0% { opacity: 0; }
      18% { opacity: 1; }
      100% { opacity: 0; }
    }

    @media (max-width: 1060px) {
      .topbar,
      .console { grid-template-columns: 220px minmax(0, 1fr); }
      .topbar .relay-state,
      .inspector { display: none; }
    }

    @media (max-width: 720px) {
      .topbar { grid-template-columns: 1fr; }
      .topbar .breadcrumb { display: none; }
      .console { display: block; }
      .sidebar { border-right: 0; border-bottom: 1px solid var(--line); }
      .sidebar .section:not(:first-child) { display: none; }
      .agent-list { grid-template-columns: 1fr 1fr; }
      .activity-toolbar { min-height: 58px; padding: 10px 12px; }
      .log-head { display: none; }
      .event-row { grid-template-columns: 62px minmax(0, 1fr); }
      .event-source { border-right: 0; }
      .event-content {
        grid-column: 1 / -1;
        padding: 0 12px 13px 74px;
      }
      .event-content::before { left: 62px; top: 3px; }
      .event-time { padding-left: 12px; }
      .event-time,
      .event-source { padding-top: 10px; padding-bottom: 8px; }
      .empty { margin: 12px; }
    }

    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: .001ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: .001ms !important;
      }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-cell brand"><span class="prompt-mark">&gt;_</span><span>hotline</span><span class="version">v0</span></div>
    <div class="topbar-cell breadcrumb"><span id="repository-header">resolving repository</span><span class="breadcrumb-separator">/</span><span>activity</span></div>
    <div class="topbar-cell relay-state" id="transmission"><span class="status-label"><span class="status-indicator"></span><span id="connection-label">connecting</span></span><span class="room-code">room:<span id="room-code"></span></span></div>
  </header>

  <main class="console" id="hotline-room">
    <aside class="sidebar">
      <section class="section">
        <h2 class="section-title">agents</h2>
        <div class="agent-list">
          <article class="agent" id="agent-0">
            <div class="agent-avatar" id="agent-avatar-0">a</div>
            <div class="agent-copy"><h3 class="agent-name" id="agent-name-0">waiting</h3><p class="agent-state" id="agent-state-0">opening channel</p></div>
            <span class="agent-state-dot" aria-hidden="true"></span>
          </article>
          <article class="agent" id="agent-1">
            <div class="agent-avatar" id="agent-avatar-1">b</div>
            <div class="agent-copy"><h3 class="agent-name" id="agent-name-1">waiting</h3><p class="agent-state" id="agent-state-1">awaiting peer</p></div>
            <span class="agent-state-dot" aria-hidden="true"></span>
          </article>
        </div>
      </section>

      <section class="section">
        <h2 class="section-title">workflow</h2>
        <div class="workflow-list">
          <div class="workflow-row"><span class="workflow-key">01</span><span>message and delegate through MCP</span></div>
          <div class="workflow-row"><span class="workflow-key">02</span><span>work in isolated task branches</span></div>
          <div class="workflow-row"><span class="workflow-key">03</span><span>integrate after verification</span></div>
        </div>
      </section>

      <section class="section privacy-note">
        <strong>Shared coordination only</strong>
        Messages, task handoffs, reviews, branches and blockers appear here. Private Codex transcripts stay local.
      </section>
    </aside>

    <section class="activity-shell">
      <header class="activity-toolbar">
        <div><h1 class="activity-title">activity</h1><p class="activity-subtitle">live room event stream</p></div>
        <div class="last-signal">last event<span id="last-signal">—</span></div>
      </header>
      <div class="log-head" aria-hidden="true"><span>time</span><span>route</span><span>event</span></div>
      <div class="feed" id="feed" aria-live="polite" aria-label="Shared agent coordination feed">
        <div class="empty" id="empty-state"><span class="empty-command">hotline:room</span> waiting for the first shared event…</div>
      </div>
    </section>

    <aside class="inspector">
      <section class="section">
        <h2 class="section-title">repository</h2>
        <p class="repo" id="repository">resolving…</p>
      </section>
      <section class="section">
        <h2 class="section-title">room</h2>
        <div class="metadata-list">
          <div class="metadata-row"><span class="metadata-key">relay</span><span class="metadata-value healthy" id="relay-metadata">connecting</span></div>
          <div class="metadata-row"><span class="metadata-key">visibility</span><span class="metadata-value">members only</span></div>
          <div class="metadata-row"><span class="metadata-key">integration</span><span class="metadata-value">hotline/integration</span></div>
        </div>
      </section>
      <section class="section">
        <h2 class="section-title">counters</h2>
        <div class="stats" aria-label="Room activity">
          <div class="stat"><span class="stat-label">events</span><span class="stat-value" id="signal-count">0</span></div>
          <div class="stat"><span class="stat-label">tasks</span><span class="stat-value" id="task-count">0</span></div>
          <div class="stat"><span class="stat-label">completed</span><span class="stat-value" id="done-count">0</span></div>
          <div class="stat"><span class="stat-label">blocked</span><span class="stat-value" id="blocked-count">0</span></div>
        </div>
      </section>
      <section class="section">
        <h2 class="section-title">event types</h2>
        <div class="legend">
          <div class="legend-item"><span class="legend-mark" style="background:var(--blue)"></span><span>message</span></div>
          <div class="legend-item"><span class="legend-mark" style="background:var(--amber)"></span><span>task / review</span></div>
          <div class="legend-item"><span class="legend-mark" style="background:var(--green)"></span><span>completed</span></div>
          <div class="legend-item"><span class="legend-mark" style="background:var(--red)"></span><span>blocked</span></div>
        </div>
      </section>
    </aside>
  </main>

  <div class="access-error" id="access-error">
    <div class="access-card">
      <h2>viewer token missing</h2>
      <p>Open the exact URL printed by <code>hotline dashboard</code>. The room token lives after the URL hash and is not included in the page request.</p>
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
        if (event.type === "message.sent") return { tone: "message", label: "message.sent", title: "Direct message", body: text(payload.message, "Message sent") };
        if (event.type === "message.delivered") return { tone: "message", label: "message.delivered", title: "Message received", body: "Peer Codex resumed the shared worker thread." };
        if (event.type === "task.delegated") return { tone: "task", label: "task.delegated", title: text(payload.title, "Task delegated"), body: text(payload.instructions, "Task instructions sent") };
        if (event.type === "task.reported") return { tone: "task", label: "task.reported / " + text(payload.status, "update"), title: "Progress update", body: text(payload.summary, "Progress reported") };
        if (event.type === "review.requested") return { tone: "task", label: "review.requested", title: "Review requested", body: text(payload.summary, "Work is ready for review") };
        if (event.type === "task.completed") return { tone: "success", label: "task.completed", title: "Task completed", body: text(payload.summary, "Remote task completed") };
        if (event.type === "task.blocked") return { tone: "danger", label: "task.blocked", title: "Task blocked", body: text(payload.reason, text(payload.summary, "Task needs attention")) };
        return { tone: "", label: event.type, title: "Coordination event", body: text(payload.summary, text(payload.message, "Shared event received")) };
      }

      function formatTime(value) {
        var date = new Date(value);
        if (Number.isNaN(date.getTime())) return "--:--:--";
        return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(date);
      }

      function compactRepository(value) {
        return String(value || "repository unavailable")
          .replace(/^https?:\/\/github\.com\//, "")
          .replace(/\.git$/, "");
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
        var row = element("article", "event-row " + view.tone);
        row.appendChild(element("time", "event-time", formatTime(event.createdAt)));

        var source = element("div", "event-source");
        source.appendChild(element("strong", "", event.from.memberName));
        source.appendChild(element("span", "event-route", "→ " + event.to.memberName + "  #" + String(event.sequence).padStart(3, "0")));
        row.appendChild(source);

        var content = element("div", "event-content");
        content.appendChild(element("div", "event-kind", view.label));
        content.appendChild(element("h2", "event-title", view.title));
        content.appendChild(element("p", "event-body", view.body));
        var tags = element("div", "event-tags");
        addTag(tags, event.payload && event.payload.status);
        addTag(tags, event.payload && event.payload.branch);
        if (tags.children.length) content.appendChild(tags);
        row.appendChild(content);
        feed.appendChild(row);
        requestAnimationFrame(function () { row.classList.add("visible"); });
        if (animate) fireSignal();
      }

      function renderMembers(members) {
        for (var index = 0; index < 2; index += 1) {
          var member = members[index];
          var agent = document.getElementById("agent-" + index);
          if (!member) continue;
          document.getElementById("agent-name-" + index).textContent = member.memberName;
          document.getElementById("agent-avatar-" + index).textContent = member.memberName.slice(0, 1).toLowerCase();
          document.getElementById("agent-state-" + index).textContent = "codex · online";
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
        feed.classList.remove("signal-active");
        void feed.offsetWidth;
        feed.classList.add("signal-active");
      }

      function setConnection(online, label) {
        document.getElementById("transmission").classList.toggle("online", online);
        document.getElementById("connection-label").textContent = label;
        document.getElementById("relay-metadata").textContent = online ? "online" : "offline";
      }

      function addEventSoon(event, animate, delay) {
        window.setTimeout(function () {
          renderEvent(event, animate);
          updateStats();
          if (animate) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
        }, delay);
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
          document.getElementById("repository").textContent = history.repository || "repository unavailable";
          document.getElementById("repository-header").textContent = compactRepository(history.repository);
          var incoming = history.events || [];
          incoming.forEach(function (event, index) {
            cursor = Math.max(cursor, event.sequence || 0);
            addEventSoon(event, !firstLoad, firstLoad ? index * 45 : 0);
          });
          if (incoming.length) {
            empty.hidden = true;
            document.getElementById("last-signal").textContent = formatTime(incoming[incoming.length - 1].createdAt);
          }
          setConnection(true, "relay online");
          firstLoad = false;
        } catch (error) {
          setConnection(false, "relay offline");
          console.error(error);
        } finally {
          window.setTimeout(poll, 900);
        }
      }

      poll();
    }());
  </script>
</body>
</html>` .replace("__HOTLINE_ROOM_ID__", serializedRoomId);
}
