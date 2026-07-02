/* Lirex Mix Radio — Meris LVX-style UI. Fully client-side (no server). */
(() => {
  "use strict";

  /* ---------- audio elements ---------- */
  const pGraph = document.getElementById("playerGraph");   // WebAudio effects chain (needs CORS)
  const pDirect = document.getElementById("playerDirect");  // direct playback (wider compatibility)

  const dispTitle = document.getElementById("dispTitle");
  const dispPreset = document.getElementById("dispPreset");
  const pitchLval = document.getElementById("pitchLval");
  const pitchRval = document.getElementById("pitchRval");
  const ledPlay = document.getElementById("ledPlay");
  const ledRec = document.getElementById("ledRec");

  const state = {
    stations: [],
    index: 0,
    playing: false,
    volume: 1, // no on-screen volume knob — the phone's hardware volume buttons control level
    usingGraph: true,
    favorites: new Set(JSON.parse(localStorage.getItem("lirex_fav") || "[]")),
  };

  function currentEl() { return state.usingGraph ? pGraph : pDirect; }

  /* ============================================================
     WebAudio graph: source -> boost -> bass -> mid -> treble
                     -> balance -> master -> analyser -> speakers
     ============================================================ */
  const audio = { ctx: null, ready: false };

  function buildAudioGraph() {
    if (audio.ready) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const src = ctx.createMediaElementSource(pGraph);

    const boost = ctx.createGain();                 // right
    const bass = ctx.createBiquadFilter();          // feedback
    bass.type = "lowshelf"; bass.frequency.value = 200;
    const mid = ctx.createBiquadFilter();           // time
    mid.type = "peaking"; mid.frequency.value = 1000; mid.Q.value = 1;
    const treble = ctx.createBiquadFilter();        // mod
    treble.type = "highshelf"; treble.frequency.value = 3500;
    const balance = ctx.createStereoPanner();       // left
    const master = ctx.createGain();                // mix
    master.gain.value = state.volume;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    src.connect(boost); boost.connect(bass); bass.connect(mid);
    mid.connect(treble); treble.connect(balance);
    balance.connect(master); master.connect(analyser);
    analyser.connect(ctx.destination);

    Object.assign(audio, { ctx, src, boost, bass, mid, treble, balance, master, analyser, ready: true });
    audio.freqData = new Uint8Array(analyser.frequencyBinCount);
  }

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const map = (v, inMin, inMax, outMin, outMax) =>
    outMin + ((v - inMin) / (inMax - inMin)) * (outMax - outMin);

  /* ---------- apply knob values to audio ---------- */
  function applyKnob(name, value) {
    switch (name) {
      case "mix":
        state.volume = value / 100;
        if (audio.ready) audio.master.gain.value = state.volume;
        pDirect.volume = state.volume;
        break;
      case "right": // Boost / input gain (0..2x)
        if (audio.ready) audio.boost.gain.value = map(value, 0, 100, 0, 2);
        break;
      case "feedback": // Bass (±18dB)
        if (audio.ready) audio.bass.gain.value = map(value, 0, 100, -18, 18);
        break;
      case "time": // Mid (±18dB)
        if (audio.ready) audio.mid.gain.value = map(value, 0, 100, -18, 18);
        break;
      case "mod": // Treble (±18dB)
        if (audio.ready) audio.treble.gain.value = map(value, 0, 100, -18, 18);
        break;
      case "left": // Balance (-1..+1)
        if (audio.ready) audio.balance.pan.value = map(value, 0, 100, -1, 1);
        break;
      case "preset":
        if (state.stations.length) {
          const idx = Math.round(map(value, 0, 100, 0, state.stations.length - 1));
          if (idx !== state.index) selectStation(idx, false);
        }
        break;
    }
  }

  /* ============================================================
     Knobs — angular drag that follows the pointer exactly
     ============================================================ */
  const MIN_ANGLE = -135, MAX_ANGLE = 135, SPAN = MAX_ANGLE - MIN_ANGLE;

  function setKnob(el, value) {
    const min = parseFloat(el.dataset.min), max = parseFloat(el.dataset.max);
    value = clamp(value, min, max);
    el.dataset.value = value;
    const angle = MIN_ANGLE + ((value - min) / (max - min)) * SPAN;
    el.querySelector(".knob-face").style.transform = `rotate(${angle}deg)`;
    return value;
  }

  // pointer angle relative to knob center: up = 0, clockwise positive
  function pointerAngle(el, clientX, clientY) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let deg = Math.atan2(clientX - cx, -(clientY - cy)) * 180 / Math.PI; // -180..180
    if (deg > MAX_ANGLE) deg = MAX_ANGLE;     // bottom dead-zone → nearest limit
    if (deg < MIN_ANGLE) deg = MIN_ANGLE;
    return deg;
  }

  let activeKnob = null;

  function updateFromPointer(el, x, y) {
    const min = parseFloat(el.dataset.min), max = parseFloat(el.dataset.max);
    const deg = pointerAngle(el, x, y);
    const value = min + ((deg - MIN_ANGLE) / SPAN) * (max - min);
    setKnob(el, value);
    applyKnob(el.dataset.knob, parseFloat(el.dataset.value));
  }

  function initKnob(el) {
    setKnob(el, parseFloat(el.dataset.value));

    el.addEventListener("pointerdown", (e) => {
      activeKnob = el;
      el.setPointerCapture && e.pointerId != null && el.setPointerCapture(e.pointerId);
      updateFromPointer(el, e.clientX, e.clientY);
      e.preventDefault();
    });

    // mouse wheel for fine adjustment (desktop / dev)
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const min = parseFloat(el.dataset.min), max = parseFloat(el.dataset.max);
      const step = (max - min) / 40;
      const v = setKnob(el, parseFloat(el.dataset.value) + (e.deltaY < 0 ? step : -step));
      applyKnob(el.dataset.knob, v);
    }, { passive: false });
  }

  window.addEventListener("pointermove", (e) => {
    if (activeKnob) updateFromPointer(activeKnob, e.clientX, e.clientY);
  });
  window.addEventListener("pointerup", () => { activeKnob = null; });

  /* ============================================================
     VU meters — real from analyser when CORS allows, else simulated
     ============================================================ */
  const VU_ROWS = 14;
  function buildVU(el) {
    el.innerHTML = "";
    for (let i = 0; i < VU_ROWS; i++) {
      const d = document.createElement("div");
      d.className = "dot";
      el.appendChild(d);
    }
    return Array.from(el.children);
  }
  const vuLeftDots = buildVU(document.getElementById("vuLeft"));
  const vuRightDots = buildVU(document.getElementById("vuRight"));

  function paintVU(dots, level) {
    dots.forEach((d, i) => {
      const rowFromBottom = dots.length - i;
      d.classList.toggle("lit", rowFromBottom <= level);
    });
  }

  let vuRAF = null, vuSimTimer = null;
  function startVU() {
    stopVU();
    if (state.usingGraph && audio.ready) {
      const loop = () => {
        audio.analyser.getByteFrequencyData(audio.freqData);
        let sum = 0;
        for (let i = 0; i < audio.freqData.length; i++) sum += audio.freqData[i];
        const avg = sum / audio.freqData.length;            // 0..255
        const level = Math.round(clamp(avg / 255 * VU_ROWS * 1.6, 0, VU_ROWS));
        paintVU(vuLeftDots, level);
        paintVU(vuRightDots, clamp(level + (Math.random() < 0.4 ? -1 : 0), 0, VU_ROWS));
        vuRAF = requestAnimationFrame(loop);
      };
      vuRAF = requestAnimationFrame(loop);
    } else {
      vuSimTimer = setInterval(() => {
        const base = 3 + Math.random() * 4;
        paintVU(vuLeftDots, Math.round(base + Math.random() * 6));
        paintVU(vuRightDots, Math.round(base + Math.random() * 6));
      }, 110);
    }
  }
  function stopVU() {
    if (vuRAF) cancelAnimationFrame(vuRAF), (vuRAF = null);
    if (vuSimTimer) clearInterval(vuSimTimer), (vuSimTimer = null);
    [...vuLeftDots, ...vuRightDots].forEach((d) => d.classList.remove("lit"));
  }

  /* ============================================================
     Stations & playback
     ============================================================ */
  const pad2 = (n) => String(n).padStart(2, "0");

  // set the display title and enable scrolling only on overflow (keeps UI size fixed)
  function setTitle(text) {
    const cont = dispTitle.parentElement; // .disp-title
    cont.classList.remove("scroll");
    dispTitle.textContent = text;
    requestAnimationFrame(() => {
      if (dispTitle.scrollWidth > cont.clientWidth + 2) {
        const dur = Math.max(9, Math.round(dispTitle.scrollWidth / 35));
        cont.style.setProperty("--marq", dur + "s");
        cont.classList.add("scroll");
      }
    });
  }

  function showStation(st) {
    setTitle(st.name);
    dispPreset.textContent = pad2(st.preset || state.index + 1);
    pitchLval.textContent = st.tag ? st.tag.split(" ")[0] : "--";
    updateFavLED();
  }

  function selectStation(idx, autoplay = true) {
    if (!state.stations.length) return;
    state.index = (idx + state.stations.length) % state.stations.length;
    const st = state.stations[state.index];
    showStation(st);
    pitchRval.textContent = state.playing || autoplay ? "LIVE" : "READY";

    // sync the preset knob with the index
    const presetKnob = document.querySelector('[data-knob="preset"]');
    if (presetKnob && state.stations.length > 1) {
      const min = parseFloat(presetKnob.dataset.min), max = parseFloat(presetKnob.dataset.max);
      setKnob(presetKnob, min + (state.index / (state.stations.length - 1)) * (max - min));
    }
    if (state.playing || autoplay) play(st);
  }

  function play(st) {
    // bundled stations support CORS; search results are played directly (no effects)
    state.usingGraph = st.cors !== false;

    if (state.usingGraph) {
      buildAudioGraph();
      if (audio.ctx && audio.ctx.state === "suspended") audio.ctx.resume();
    }
    const el = currentEl(), other = state.usingGraph ? pDirect : pGraph;
    try { other.pause(); } catch (_) {}

    el.src = st.url;
    el.volume = state.usingGraph ? 1 : state.volume; // graph controls volume via master
    pitchRval.textContent = "LIVE";
    el.play().then(() => {
      state.playing = true;
      ledPlay.classList.add("led-on");
      startVU();
    }).catch((err) => {
      console.warn("playback failed:", err);
      // if the effects chain refused the stream, retry direct
      if (state.usingGraph) {
        state.usingGraph = false;
        const d = pDirect;
        d.src = st.url; d.volume = state.volume;
        d.play().then(() => {
          state.playing = true; ledPlay.classList.add("led-on"); startVU();
        }).catch(() => playError());
      } else {
        playError();
      }
    });
  }

  function playError() {
    state.playing = false;
    ledPlay.classList.remove("led-on");
    stopVU();
    pitchRval.textContent = "ERR";
    setTitle("playback error");
  }

  function stop() {
    try { pGraph.pause(); } catch (_) {}
    try { pDirect.pause(); } catch (_) {}
    state.playing = false;
    ledPlay.classList.remove("led-on");
    pitchRval.textContent = "READY";
    stopVU();
  }

  function togglePlay() {
    if (state.playing) { stop(); return; }
    const st = state.stations[state.index];
    if (!st) return;
    const el = currentEl();
    if (el.src) {
      if (state.usingGraph && audio.ctx && audio.ctx.state === "suspended") audio.ctx.resume();
      el.play().then(() => {
        state.playing = true; ledPlay.classList.add("led-on");
        pitchRval.textContent = "LIVE"; startVU();
      }).catch(() => play(st));
    } else {
      play(st);
    }
  }

  /* ---------- favorites ---------- */
  function updateFavLED() {
    const st = state.stations[state.index];
    ledRec.classList.toggle("led-on", !!(st && state.favorites.has(st.url)));
  }
  function toggleFav() {
    const st = state.stations[state.index];
    if (!st) return;
    if (state.favorites.has(st.url)) state.favorites.delete(st.url);
    else state.favorites.add(st.url);
    localStorage.setItem("lirex_fav", JSON.stringify([...state.favorites]));
    updateFavLED();
  }

  /* ---------- footswitches ---------- */
  function bindSwitch(id, handler) {
    const btn = document.getElementById(id);
    btn.addEventListener("click", () => {
      btn.classList.add("pressed");
      setTimeout(() => btn.classList.remove("pressed"), 120);
      handler();
    });
  }
  bindSwitch("swPlay", togglePlay);
  bindSwitch("swRec", toggleFav);
  bindSwitch("swFx1", () => selectStation(state.index - 1));
  bindSwitch("swFx2", () => selectStation(state.index + 1));

  /* ============================================================
     Search (tuner) via Radio Browser API (called directly)
     ============================================================ */
  const RB_BASE = "https://de1.api.radio-browser.info/json/stations/byname/";
  const overlay = document.getElementById("searchOverlay");
  const searchForm = document.getElementById("searchForm");
  const searchInput = document.getElementById("searchInput");
  const searchResults = document.getElementById("searchResults");

  function openSearch() {
    overlay.hidden = false;
    setTimeout(() => searchInput.focus(), 30);
  }
  function closeSearch() { overlay.hidden = true; }

  const tunerLabel = document.getElementById("tunerLabel");
  if (tunerLabel) tunerLabel.addEventListener("click", openSearch);
  // the display passes clicks through to the knob; its centre opens the tuner
  const dispCore = document.querySelector(".display-core");
  if (dispCore) dispCore.addEventListener("click", openSearch);
  document.getElementById("searchClose").addEventListener("click", closeSearch);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeSearch(); });

  /* ---------- info / about overlay ---------- */
  const infoOverlay = document.getElementById("infoOverlay");
  const infoBtn = document.getElementById("infoBtn");
  function openInfo() { infoOverlay.hidden = false; }
  function closeInfo() { infoOverlay.hidden = true; }
  if (infoBtn) infoBtn.addEventListener("click", openInfo);
  document.getElementById("infoClose").addEventListener("click", closeInfo);
  infoOverlay.addEventListener("click", (e) => { if (e.target === infoOverlay) closeInfo(); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeSearch(); closeInfo(); }
  });

  searchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (!q) return;
    searchResults.innerHTML = '<div class="search-empty">Searching…</div>';
    const url = RB_BASE + encodeURIComponent(q) + "?limit=30&hidebroken=true";
    fetch(url, { headers: { "Accept": "application/json" } })
      .then((r) => r.json())
      .then((raw) => {
        const data = (Array.isArray(raw) ? raw : [])
          .map((s) => ({
            name: (s.name || "").trim(),
            tag: ((s.tags || "").split(",")[0] || s.country || "").trim(),
            url: s.url_resolved || s.url,
          }))
          .filter((s) => s.url);
        if (!data.length) {
          searchResults.innerHTML = '<div class="search-empty">No results</div>';
          return;
        }
        searchResults.innerHTML = "";
        data.slice(0, 30).forEach((s) => {
          const item = document.createElement("div");
          item.className = "search-item";
          item.innerHTML = `<span class="si-name"></span><span class="si-tag"></span>`;
          item.querySelector(".si-name").textContent = s.name || "Unknown";
          item.querySelector(".si-tag").textContent = s.tag || "";
          item.addEventListener("click", () => playSearchResult(s));
          searchResults.appendChild(item);
        });
      })
      .catch(() => {
        searchResults.innerHTML = '<div class="search-empty">Search service unavailable</div>';
      });
  });

  function playSearchResult(s) {
    closeSearch();
    setTitle("…");
    // search streams rarely allow CORS → play directly (no effects), with graph fallback in play()
    addAndPlay(s, false);
  }

  function addAndPlay(s, cors) {
    let idx = state.stations.findIndex((x) => x.url === s.url);
    if (idx === -1) {
      const st = { name: s.name, tag: s.tag, url: s.url, cors };
      st.preset = state.stations.length + 1;
      state.stations.push(st);
      idx = state.stations.length - 1;
    } else {
      state.stations[idx].cors = cors;
    }
    selectStation(idx, true);
  }

  /* ============================================================
     Boot
     ============================================================ */
  const knobDefaults = {};
  document.querySelectorAll(".knob").forEach((el) => {
    knobDefaults[el.dataset.knob] = parseFloat(el.dataset.value);
    initKnob(el);
  });

  // reset button: restore audio knobs to defaults (keeps the current station)
  function resetDefaults() {
    document.querySelectorAll(".knob").forEach((el) => {
      const name = el.dataset.knob;
      if (name === "preset") return;
      const v = setKnob(el, knobDefaults[name]);
      applyKnob(name, v);
    });
  }
  const resetBtn = document.getElementById("resetBtn");
  if (resetBtn) resetBtn.addEventListener("click", resetDefaults);

  fetch("stations.json")
    .then((r) => r.json())
    .then((data) => {
      // assign sequential preset numbers; bundled streams support CORS
      state.stations = data.map((s, i) => ({ ...s, preset: i + 1, cors: true }));
      if (state.stations.length) {
        state.index = 0;
        showStation(state.stations[0]);
        pitchRval.textContent = "READY";
      }
      const mixKnob = document.querySelector('[data-knob="mix"]');
      if (mixKnob) state.volume = parseFloat(mixKnob.dataset.value) / 100;
      pDirect.volume = state.volume;
    })
    .catch((err) => {
      console.error(err);
      setTitle("no stations");
    });
})();
