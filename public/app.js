(() => {
  const params = new URLSearchParams(location.search);
  const role = params.get("mode") === "controller" ? "controller" : "viewer";
  const stage = document.getElementById("stage");
  const canvas = document.getElementById("overlay");
  const ctx = canvas.getContext("2d");
  const radiusInput = document.getElementById("radius");
  const radiusValue = document.getElementById("radiusValue");
  const radiusReadout = document.getElementById("radiusReadout");
  const connection = document.getElementById("connection");
  const tokenModal = document.getElementById("tokenModal");
  const tokenForm = document.getElementById("tokenForm");
  const tokenInput = document.getElementById("tokenInput");
  const tokenError = document.getElementById("tokenError");
  const activePointers = new Map();
  let ws = null, connected = false, controllerConnected = false;
  let latest = { points: [], width: 1, height: 1, sentAt: 0 };
  let radius = Number(radiusInput.value);
  let lastSent = 0;
  let reconnectTimer = null;

  document.getElementById("modeName").textContent = role === "controller" ? "Raspberry Pi / Controller" : "Viewer / Laptop";
  document.getElementById("modeHelp").textContent = role === "controller"
    ? "Deze browser leest de fysieke touchscreencontacten."
    : "Alleen meekijken. Touchdata komt van de verbonden Raspberry Pi.";

  if (role === "controller") {
    tokenModal.classList.remove("hidden");
    document.getElementById("emptyHint").textContent =
      "Tik op dit grote vlak. Je moet direct een stip en een teller zien, ook als de serververbinding hapert.";
  }

  function setConnection(ok, text) {
    connection.className = "status-pill " + (ok ? "online" : "offline");
    connection.textContent = "● " + text;
  }

  function connect(token = "") {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    const protocol = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${protocol}//${location.host}/ws`);
    setConnection(false, "Verbinden…");
    ws.addEventListener("open", () => {
      ws.send(JSON.stringify({ type: "hello", role, token }));
    });
    ws.addEventListener("message", event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      if (msg.type === "ready") {
        connected = true;
        setConnection(true, role === "controller" ? "Controller online" : "Server verbonden");
        if (role === "controller") {
          tokenModal.classList.add("hidden");
          tokenError.textContent = "";
          document.getElementById("sourceState").textContent = "Lokale Raspberry Pi-controller actief";
          document.getElementById("footStatus").textContent = "Controller verbonden — raak het grote touchvlak aan";
          sendTouchFrame();
        }
      } else if (msg.type === "snapshot") {
        latest = msg;
        controllerConnected = !!msg.connected;
        render();
      } else if (msg.type === "controller-status") {
        controllerConnected = !!msg.connected;
        document.getElementById("sourceState").textContent = controllerConnected ? "Raspberry Pi online" : "Niet verbonden";
        if (!controllerConnected) {
          latest = { points: [], width: 1, height: 1, sentAt: Date.now() };
          render();
        }
      } else if (msg.type === "error") {
        tokenError.textContent = msg.message;
        setConnection(false, "Toegang geweigerd");
      }
    });
    ws.addEventListener("close", () => {
      connected = false;
      setConnection(false, "Offline");
      if (role === "controller") {
    tokenModal.classList.remove("hidden");
    document.getElementById("emptyHint").textContent =
      "Tik op dit grote vlak. Je moet direct een stip en een teller zien, ook als de serververbinding hapert.";
  }
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (role === "viewer") connect();
      }, 2500);
    });
    ws.addEventListener("error", () => setConnection(false, "Verbindingsfout"));
  }

  tokenForm.addEventListener("submit", e => {
    e.preventDefault();
    const token = tokenInput.value.trim();
    if (!token) return;
    connect(token);
  });

  function sendTouchFrame() {
    if (!connected || role !== "controller" || !ws || ws.readyState !== WebSocket.OPEN) return;
    const rect = stage.getBoundingClientRect();
    const points = [...activePointers.entries()].map(([id, p]) => ({
      id: String(id),
      x: Math.max(0, Math.min(1, (p.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (p.clientY - rect.top) / rect.height))
    }));
    ws.send(JSON.stringify({
      type: "touch", width: Math.round(rect.width), height: Math.round(rect.height), points
    }));
  }

  function updatePointer(e) {
    if (role !== "controller") return;
    const rect = stage.getBoundingClientRect();
    if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) return;
    activePointers.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    sendTouchFrame();
  }
  if (role === "controller") {
    stage.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      try { stage.setPointerCapture(e.pointerId); } catch {}
      updatePointer(e);
      render();
    });
    stage.addEventListener("pointermove", e => {
      if (activePointers.has(e.pointerId)) { e.preventDefault(); updatePointer(e); render(); }
    });
    const endPointer = e => {
      if (activePointers.delete(e.pointerId)) { sendTouchFrame(); render(); }
    };
    stage.addEventListener("pointerup", endPointer);
    stage.addEventListener("pointercancel", endPointer);
    stage.addEventListener("lostpointercapture", endPointer);
    window.addEventListener("blur", () => { activePointers.clear(); sendTouchFrame(); });
    // Controller connects only after the user enters the server token.
  } else {
    connect();
  }

  radiusInput.addEventListener("input", () => {
    radius = Number(radiusInput.value);
    radiusValue.textContent = `${radius} px`;
    radiusReadout.textContent = `${radius} px`;
    render();
  });
  document.getElementById("fullscreenBtn").addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {}
  });

  function clusters(points, threshold) {
    const remaining = new Set(points.map((_, i) => i));
    const groups = [];
    while (remaining.size) {
      const seed = remaining.values().next().value;
      remaining.delete(seed);
      const group = [seed], stack = [seed];
      while (stack.length) {
        const i = stack.pop();
        for (const j of [...remaining]) {
          const d = Math.hypot((points[i].x - points[j].x) * latest.width,
                               (points[i].y - points[j].y) * latest.height);
          if (d <= threshold) {
            remaining.delete(j); group.push(j); stack.push(j);
          }
        }
      }
      groups.push(group.map(i => points[i]));
    }
    return groups;
  }

  function drawText(text, x, y, color, size = 11, align = "center") {
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#14212b";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function render() {
    const rect = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    // Controller: render local pointer input immediately so touch can be
    // diagnosed even before/without a working WebSocket echo.
    const localPoints = role === "controller"
      ? [...activePointers.entries()].map(([id, p]) => ({
          id: String(id),
          x: Math.max(0, Math.min(1, (p.clientX - rect.left) / rect.width)),
          y: Math.max(0, Math.min(1, (p.clientY - rect.top) / rect.height))
        }))
      : null;
    const points = role === "controller" ? localPoints : (latest.points || []);
    const frame = { ...latest, points, width: rect.width, height: rect.height };
    latest = frame;
    const groups = clusters(points, radius);
    const objects = groups.filter(g => g.length >= 3);
    document.getElementById("contactCount").textContent = points.length;
    document.getElementById("objectCount").textContent = objects.length;
    document.getElementById("groupCount").textContent = groups.length;
    document.getElementById("radiusValue").textContent = `${radius} px`;
    document.getElementById("radiusReadout").textContent = `${radius} px`;
    document.getElementById("lastUpdate").textContent = latest.sentAt ? new Date(latest.sentAt).toLocaleTimeString() : "—";
    document.getElementById("screenSize").textContent = latest.width > 1 ? `${latest.width} × ${latest.height}` : "—";
    document.getElementById("sourceState").textContent = role === "controller"
      ? (connected ? "Lokale Raspberry Pi-controller actief" : "Controller verbinden met server")
      : (controllerConnected ? "Raspberry Pi online" : "Wachten op Raspberry Pi");
    document.getElementById("emptyState").classList.toggle("hidden", points.length > 0);
    document.getElementById("footStatus").textContent = points.length
      ? `${points.length} TOUCHPUNT${points.length === 1 ? "" : "EN"} GEDETECTEERD · ${objects.length} geschat object(en)`
      : (role === "controller"
          ? (connected ? "RAAK HET GROTE TOUCHOPPERVLAK AAN — 0 TOUCHPUNTEN" : "CONTROLLER NOG NIET VERBONDEN MET SERVER")
          : (controllerConnected ? "Touchscreen verbonden; geen contactpunten" : "Geen actieve touchdata"));

    const showDistances = document.getElementById("showDistances").checked;
    const showPartial = document.getElementById("showPartial").checked;
    const colors = ["#55e6a5", "#77baff", "#f2bd68", "#c5a0ff", "#ff8e9b", "#6edbd1", "#e4dc7b"];

    groups.forEach((group, index) => {
      if (group.length < 3 && !showPartial) return;
      const color = group.length >= 3 ? colors[index % colors.length] : "#f2bd68";
      const coords = group.map(p => ({ x: p.x * rect.width, y: p.y * rect.height }));
      const cx = coords.reduce((s,p)=>s+p.x,0) / coords.length;
      const cy = coords.reduce((s,p)=>s+p.y,0) / coords.length;
      const maxDist = Math.max(0, ...coords.map(p => Math.hypot(p.x-cx,p.y-cy)));
      const ring = Math.max(27, maxDist + 42);

      ctx.beginPath(); ctx.arc(cx, cy, ring, 0, Math.PI*2);
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI*2);
      ctx.fillStyle = color; ctx.fill();

      drawText(`${group.length >= 3 ? "OBJECT" : "PARTIAL"} ${index+1} · ${group.length} pts`,
        cx, cy-ring-15, color, 11);

      coords.forEach((p, i) => {
        ctx.beginPath(); ctx.arc(p.x,p.y,8,0,Math.PI*2);
        ctx.fillStyle = color; ctx.fill();
        ctx.strokeStyle = "#f4f8fa"; ctx.lineWidth = 1.5; ctx.stroke();
        drawText(String(i+1), p.x, p.y+19, "#ffffff", 9);
      });

      if (showDistances) {
        for (let i=0;i<coords.length;i++) {
          for (let j=i+1;j<coords.length;j++) {
            const a=coords[i], b=coords[j];
            const d=Math.hypot(a.x-b.x,a.y-b.y);
            ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
            ctx.strokeStyle=color+"aa";ctx.lineWidth=1;ctx.setLineDash([5,5]);ctx.stroke();ctx.setLineDash([]);
            drawText(`${Math.round(d)} px`,(a.x+b.x)/2,(a.y+b.y)/2-10,"#ffffff",9);
          }
        }
      }
    });
  }

  document.getElementById("showDistances").addEventListener("change", render);
  document.getElementById("showPartial").addEventListener("change", render);
  window.addEventListener("resize", render);
  setInterval(render, 100);
})();
