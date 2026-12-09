/* RASA NAIC – frontend logic
* Talks to the existing backend at POST /api/ask with { message, mode, image? }.
* No API keys or system prompts live in this file.
*/
(function () {
  "use strict";

  /* ---------- helpers ---------- */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function fileName(src) { return String(src).split("/").pop(); }

  // Grey box with the filename when an image file is missing (never swapped for another image).
  function placeholderFor(img) {
    const box = document.createElement("div");
    box.className = "ph " + (img.className || "");
    box.textContent = fileName(img.getAttribute("src") || "");
    box.setAttribute("role", "img");
    box.setAttribute("aria-label", img.alt || "Missing photo");
    return box;
  }
  function photo(src, alt) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = alt || "";
    img.loading = "lazy";
    img.decoding = "async";
    return img;
  }
  // Catch every broken <img> on the page (gallery, collage, info windows).
  window.addEventListener("error", (e) => {
    const t = e.target;
    if (t && t.tagName === "IMG" && t.src.indexOf("/images/") !== -1 && !t.dataset.phDone) {
      t.dataset.phDone = "1";
      t.replaceWith(placeholderFor(t));
    }
  }, true);

  /* ---------- modes ---------- */
  const MODES = {
    ask: { label: "Ask a Question", placeholder: "Ask about Naic destinations or itineraries…" },
    daytrip: { label: "Plan a Day Trip", placeholder: "e.g. Day trip for 4 friends, ₱1,500 budget each" },
    food: { label: "Find Local Food", placeholder: "e.g. Food stops near Naic Town Plaza or Timalan?" },
  };
  let mode = "ask";

  const input = $("#chat-input");
  const messages = $("#messages");
  const sendBtn = $("#send-btn");
  const modeLabel = $("#mode-label");

  function setMode(m) {
    if (!MODES[m]) return;
    mode = m;
    $$(".mode-btn").forEach((b) => {
      const on = b.dataset.mode === m;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    modeLabel.textContent = "Mode: " + MODES[m].label;
    input.placeholder = MODES[m].placeholder;
  }
  $$(".mode-btn").forEach((b) =>
    b.addEventListener("click", () => {
      setMode(b.dataset.mode);
      addMsg("bot", modeIntro(b.dataset.mode));
      $("#chat").scrollIntoView({ behavior: "smooth", block: "start" });
      setTimeout(() => input.focus({ preventScroll: true }), 350);
    })
  );
  function modeIntro(m) {
    if (m === "daytrip") return "🗺️ Day Trip mode! Tell me your interests (beaches, food, nature, or family-friendly spots) and how much time you have, and I'll create a simple Naic itinerary for you.";
    if (m === "food") return "🍲 Food mode! Ask me about local restaurants, food spots, and popular eats inside Naic, Cavite.";
    return "💬 Ask me about travel destinations, beaches, resorts, food spots, itineraries, or directions inside Naic, Cavite!";
  }

  /* ---------- chat ---------- */
  const WELCOME_HTML =
    'Kumusta! 👋 I\'m <b>RASA</b>, your guide to <b>Naic, Cavite</b>. Ask me about travel destinations, day-trip itineraries, beaches, resorts, local food spots, or directions within Naic!';
  let attachment = null; // { dataUrl }
  let busy = false;
  // Conversation history sent to the server so follow-ups work.
  // e.g. 'remove the beach' / 'what was the first place?' need this.
  let chatHistory = []; // [{role:'user'|'assistant', text:''}]

  function addMsg(who, text, opts) {
    const el = document.createElement("div");
    el.className = "msg " + who + (opts && opts.cls ? " " + opts.cls : "");
    if (opts && opts.image) {
      const im = document.createElement("img");
      im.src = opts.image;
      im.alt = "Attached photo";
      el.appendChild(im);
    }
    if (text) {
      const span = document.createElement("span");
      span.innerHTML = formatText(text);
      el.appendChild(span);
    }
    messages.appendChild(el);
    messages.scrollTop = messages.scrollHeight;
    return el;
  }
  function formatText(t) {
    return escapeHTML(t)
      .replace(/^###\s+(.+)$/gm, "<b>$1</b>")
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/^\s*[-*]\s+/gm, "• ");
  }
  function extractReply(data) {
    if (data == null) return "";
    if (typeof data === "string") return data;
    return data.reply || data.answer || data.response || data.message || data.text || data.output ||
      (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
  }

  function resetChat() {
    chatHistory = [];
    if (busy) return;
    if (listening && rec) {
      rec.stop();
    }
    clearAttachment();
    input.value = "";
    messages.innerHTML = "";
    const welcome = document.createElement("div");
    welcome.className = "msg bot";
    welcome.innerHTML = WELCOME_HTML;
    messages.appendChild(welcome);
    messages.scrollTop = 0;
    input.focus();
  }

  $("#new-chat-btn").addEventListener("click", resetChat);

  async function send(text) {
    if (busy) return;
    const message = (text != null ? text : input.value).trim() || (attachment ? "What is this place in Naic? Tell me about it." : "");
    if (!message) { input.focus(); return; }

    const img = attachment ? attachment.dataUrl : null;
    chatHistory.push({ role: "user", text: message });
    chatHistory = chatHistory.slice(-12);
    addMsg("user", message, { image: img });
    input.value = "";
    clearAttachment();

    busy = true;
    sendBtn.disabled = true;
    const thinking = addMsg("bot", "", { cls: "thinking" });
    thinking.innerHTML = 'RASA is thinking<span class="dots"></span>';

    try {
      const body = { message, mode: MODES[mode].label, history: chatHistory.slice(0, -1) }; // all prior turns, not the current one (sent separately)
      if (img) body.image = img;
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const ct = res.headers.get("content-type") || "";
      const data = ct.indexOf("application/json") !== -1 ? await res.json() : await res.text();
      thinking.remove();
      if (!res.ok) {
        const errText = (data && data.error) || extractReply(data) || "";
        addMsg("bot", "Sorry, RASA couldn't answer right now" + (errText ? ": " + errText : ".") + " Please try again.", { cls: "error" });
      } else {
        const replyText = extractReply(data) || "Sorry, I didn't get an answer. Please try asking again.";
        chatHistory.push({ role: "assistant", text: replyText });
        chatHistory = chatHistory.slice(-12);
        addMsg("bot", replyText);
      }
    } catch (_) {
      thinking.remove();
      addMsg("bot", "Sorry, RASA can't reach the server right now. Check your connection and try again.", { cls: "error" });
    } finally {
      busy = false;
      sendBtn.disabled = false;
    }
  }

  // Public helper used by the gallery, map, and quick chips.
  window.askAI = function (text) {
    $("#chat").scrollIntoView({ behavior: "smooth", block: "start" });
    send(text);
  };

  $("#composer").addEventListener("submit", (e) => { e.preventDefault(); send(); });

  /* ---------- camera / photo ---------- */
  const preview = $("#attach-preview");
  const previewImg = $("#preview-img");
  const camInput = $("#camera-input");
  const photoInput = $("#photo-input");

  $("#camera-btn").addEventListener("click", () => camInput.click());
  $("#photo-btn").addEventListener("click", () => photoInput.click());
  [camInput, photoInput].forEach((inp) =>
    inp.addEventListener("change", () => {
      const f = inp.files && inp.files[0];
      inp.value = "";
      if (!f) return;
      if (!/^image\//.test(f.type)) { addMsg("bot", "Please choose an image file.", { cls: "error" }); return; }
      shrinkImage(f, 1024).then((dataUrl) => {
        attachment = { dataUrl };
        previewImg.src = dataUrl;
        preview.hidden = false;
        input.placeholder = "Add a question about this photo (optional)…";
        input.focus();
      }).catch(() => addMsg("bot", "Sorry, that photo couldn't be read. Try another one.", { cls: "error" }));
    })
  );
  $("#remove-attach").addEventListener("click", clearAttachment);
  function clearAttachment() {
    attachment = null;
    preview.hidden = true;
    previewImg.removeAttribute("src");
    input.placeholder = MODES[mode].placeholder;
  }
  function shrinkImage(file, max) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const im = new Image();
      im.onload = () => {
        const s = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * s);
        c.height = Math.round(im.height * s);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.82));
      };
      im.onerror = () => { URL.revokeObjectURL(url); reject(); };
      im.src = url;
    });
  }

  /* ---------- mic (Web Speech API) ---------- */
  const micBtn = $("#mic-btn");
  const micLang = $("#mic-lang");
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let listening = false;

  micBtn.addEventListener("click", () => {
    if (!SR) {
      addMsg("bot", "🎤 Voice input isn't supported in this browser. Try Chrome on Android or desktop, or just type your question.");
      return;
    }
    if (listening && rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = micLang.value || "en-PH";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    const before = input.value ? input.value.trim() + " " : "";
    rec.onstart = () => { listening = true; micBtn.classList.add("listening"); micBtn.setAttribute("aria-pressed", "true"); micBtn.textContent = "⏹️ Stop"; };
    rec.onresult = (e) => {
      let txt = "";
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
      input.value = before + txt;
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") addMsg("bot", "🎤 Please allow microphone access to use voice input.", { cls: "error" });
      else if (e.error === "no-speech") addMsg("bot", "🎤 I didn't hear anything. Tap Mic and try again.");
    };
    rec.onend = () => { listening = false; micBtn.classList.remove("listening"); micBtn.setAttribute("aria-pressed", "false"); micBtn.textContent = "🎤 Mic"; input.focus(); };
    try { rec.start(); } catch (_) { /* already started */ }
  });

  /* ---------- quick questions ---------- */
  $$(".q-chip").forEach((c) => c.addEventListener("click", () => window.askAI(c.textContent.trim())));

  /* ---------- gallery ---------- */
  const GALLERY = [
    ["naic-church.jpg", "Naic Church", "Diocesan Shrine of the Immaculate Conception"],
    ["naic-church-fiesta.jpg", "Naic Church Fiesta", "Banderitas during the town fiesta"],
    ["casa-hacienda.jpg", "Casa Hacienda de Naic", "Estate landmark in Naic"],
    ["welcome-naic.jpg", "Welcome to Naic", "The town's welcome landmark"],
    ["naic-beach-aerial.jpg", "Naic Coastline", "Manila Bay shore from above"],
    ["torres-castle.jpg", "Torres Farm Castle", "Timalan, Naic"],
    ["torres-eiffel.jpg", "Torres Farm Eiffel Tower", "Replica landmark at Torres Farm"],
    ["torres-bigben.jpg", "Torres Farm Big Ben", "Replica clock tower"],
    ["torres-liberty.jpg", "Torres Farm Statue of Liberty", "Replica by the lagoon"],
    ["torres-sphinx.jpg", "Torres Farm Sphinx", "Replica Sphinx statue"],
    ["torres-airplane.jpg", "Torres Farm Airplane", "Walk-in airplane display"],
    ["torres-airport.jpg", "Torres Farm \"Airport\"", "Themed airport building"],
    ["torres-pool.jpg", "Torres Farm Pool", "Resort swimming pool"],
    ["torres-seating.jpg", "Torres Farm Seating", "Wagon-wheel picnic tables"],
    ["naic-church-interior.jpg", "Inside Naic Church", "Church interior"],
    ["casa-hacienda-marker.jpg", "Casa Hacienda Marker", "Landmark marker in Naic"],
    ["naic-plaza.jpg", "Naic Town Plaza", "Poblacion, Naic"],
    ["naic-market.jpg", "Naic Public Market", "Local food and goods"],
    ["naic-hall.jpg", "Naic Municipal Hall", "Town government center"],
    ["naic-terminal.jpg", "Naic Terminal", "Local transport hub in Naic"],
    ["sabang-naic.jpg", "Sabang, Naic", "Coastal barangay"],
  ];
  const gallery = $("#gallery");
  GALLERY.forEach(([file, title, sub]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "g-item";
    b.setAttribute("aria-label", "Ask RASA about " + title);
    b.appendChild(photo("/images/" + file, title));
    const cap = document.createElement("div");
    cap.className = "g-cap";
    cap.innerHTML = "<strong>" + escapeHTML(title) + "</strong><span>" + escapeHTML(sub) + "</span>";
    b.appendChild(cap);
    b.addEventListener("click", () => window.askAI("Tell me about " + title + " as a destination in Naic, Cavite."));
    gallery.appendChild(b);
  });

  /* ---------- footer collage (same 14 photos) ---------- */
  const fc = $("#footer-collage");
  $$("#hero-collage img").forEach((im) => fc.appendChild(photo(im.getAttribute("src"), "")));

  /* ================= MAP – locked to Naic ================= */
  const NAIC = {
    center: { lat: 14.3175, lng: 120.7683 },
    bounds: { north: 14.385, south: 14.26, west: 120.70, east: 120.83 },
    minZoom: 13,
    maxZoom: 18,
    startZoom: 14,
  };
  const CAT_COLOR = { history: "#B9771E", beach: "#1E88E5", food: "#E8590C", town: "#0F3D2E", safety: "#C62828" };
  const PLACES = [
    { name: "Naic Church – Diocesan Shrine of the Immaculate Conception", lat: 14.3180, lng: 120.7685, cats: ["history"], img: "naic-church.jpg" },
    { name: "Casa Hacienda de Naic", lat: 14.3225, lng: 120.7650, cats: ["history"], img: "casa-hacienda.jpg" },
    { name: "Naic Town Plaza", lat: 14.3178, lng: 120.7675, cats: ["town"], img: "naic-plaza.jpg" },
    { name: "Torres Farm and Hotel – Timalan", lat: 14.3020, lng: 120.7730, cats: ["town", "food"], img: "torres-castle.jpg" },
    { name: "Timalan Beach", lat: 14.3290, lng: 120.7800, cats: ["beach"], img: "naic-beach-aerial.jpg" },
    { name: "Bucana Coastal Area", lat: 14.3275, lng: 120.7615, cats: ["beach"], img: "naic-beach-aerial.jpg" },
    { name: "Sabang Coastal Area", lat: 14.3300, lng: 120.7700, cats: ["beach"], img: "sabang-naic.jpg" },
    { name: "Labac Coastal Area", lat: 14.3240, lng: 120.7470, cats: ["beach"], img: "naic-beach-aerial.jpg" },
    { name: "Munting Mapino Coastal Area", lat: 14.3330, lng: 120.7370, cats: ["beach"], img: "naic-beach-aerial.jpg" },
    { name: "Naic Public Market", lat: 14.3160, lng: 120.7660, cats: ["food"], img: "naic-market.jpg" },
    { name: "Naic Municipal Hall", lat: 14.3170, lng: 120.7692, cats: ["town"], img: "naic-hall.jpg" },
    { name: "Naic Public Library", lat: 14.3166, lng: 120.7698, cats: ["town"], img: "naic-hall.jpg" },
    { name: "Naic Central Elementary School", lat: 14.3192, lng: 120.7668, cats: ["town"], img: "welcome-naic.jpg" },
    { name: "Naic National High School", lat: 14.3135, lng: 120.7715, cats: ["town"], img: "welcome-naic.jpg" },
    { name: "CvSU Naic Campus", lat: 14.3255, lng: 120.7560, cats: ["town"], img: "welcome-naic.jpg" },
    { name: "Naic RHU Health Center", lat: 14.3163, lng: 120.7680, cats: ["safety"], img: "naic-hall.jpg" },
    { name: "Naic Police Station", lat: 14.3185, lng: 120.7700, cats: ["safety"], img: "naic-hall.jpg" },
  ];
  let currentFilter = "all";
  let mapApi = null;

  function infoContent(p, onAsk) {
    const wrap = document.createElement("div");
    wrap.className = "iw";
    wrap.appendChild(photo("/images/" + p.img, p.name));
    const h = document.createElement("h3");
    h.textContent = p.name;
    const c = document.createElement("p");
    c.className = "iw-cat";
    c.textContent = p.cats.join(" · ");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "iw-ask";
    btn.textContent = "Ask RASA about this";
    btn.addEventListener("click", () => { if (onAsk) onAsk(); window.askAI("Tell me about " + p.name + " as a destination in Naic, Cavite."); });
    wrap.append(h, c, btn);
    return wrap;
  }
  function pinSVG(color) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="' + color + '" stroke="#fff" stroke-width="1.5" d="M12 1.5c-4.1 0-7.5 3.3-7.5 7.4 0 5.5 7.5 13.6 7.5 13.6s7.5-8.1 7.5-13.6c0-4.1-3.4-7.4-7.5-7.4z"/><circle cx="12" cy="9" r="3" fill="#fff"/></svg>';
  }
  const matches = (p, f) => f === "all" || p.cats.indexOf(f) !== -1;

  $$("#map-filters .chip").forEach((chip) =>
    chip.addEventListener("click", () => {
      currentFilter = chip.dataset.filter;
      $$("#map-filters .chip").forEach((c) => c.classList.toggle("active", c === chip));
      if (mapApi) mapApi.applyFilter(currentFilter);
    })
  );

  const mapEl = $("#naic-map");
  const gKey = (document.querySelector('meta[name="google-maps-key"]') || {}).content || "";
  if (gKey.trim()) loadGoogle(gKey.trim()); else mapApi = builtInMap(mapEl);

  /* ----- Google Maps (used only when a browser key is set in the meta tag) ----- */
  function loadGoogle(key) {
    let done = false;
    const fallback = () => { if (done) return; done = true; mapEl.innerHTML = ""; mapApi = builtInMap(mapEl); mapApi.applyFilter(currentFilter); };
    window.gm_authFailure = fallback;
    window.__rasaInitGoogle = function () {
      if (done) return;
      done = true;
      const g = window.google.maps;
      const map = new g.Map(mapEl, {
        center: NAIC.center,
        zoom: NAIC.startZoom,
        minZoom: NAIC.minZoom,
        maxZoom: NAIC.maxZoom,
        restriction: { latLngBounds: NAIC.bounds, strictBounds: true },
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
        clickableIcons: false,
        gestureHandling: "greedy",
      });
      const iw = new g.InfoWindow();
      const markers = PLACES.map((p) => {
        const m = new g.Marker({
          position: { lat: p.lat, lng: p.lng },
          map,
          title: p.name,
          icon: {
            url: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(pinSVG(CAT_COLOR[p.cats[0]]).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" ')),
            scaledSize: new g.Size(34, 34),
            anchor: new g.Point(17, 33),
          },
        });
        m.addListener("click", () => { iw.setContent(infoContent(p, () => iw.close())); iw.open({ anchor: m, map }); });
        return { m, p };
      });
      mapApi = { applyFilter(f) { iw.close(); markers.forEach(({ m, p }) => m.setVisible(matches(p, f))); } };
      mapApi.applyFilter(currentFilter);
    };
    const s = document.createElement("script");
    s.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(key) + "&callback=__rasaInitGoogle&loading=async";
    s.async = true;
    s.onerror = fallback;
    document.head.appendChild(s);
    setTimeout(() => { if (!window.google || !window.google.maps) fallback(); }, 10000);
  }

  /* ----- Built-in map (OpenStreetMap tiles), hard-locked to the Naic bounds ----- */
  function builtInMap(el) {
    const T = 256;
    const lon2x = (lon, z) => ((lon + 180) / 360) * T * Math.pow(2, z);
    const lat2y = (lat, z) => {
      const r = (lat * Math.PI) / 180;
      return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * T * Math.pow(2, z);
    };
    const B = NAIC.bounds;

    el.innerHTML =
      '<div class="nm" tabindex="0" aria-label="Map of Naic, Cavite. Drag to move, use + and − to zoom.">' +
      '<div class="nm-tiles"></div><div class="nm-markers"></div>' +
      '<div class="nm-zoom"><button type="button" class="nm-in" aria-label="Zoom in">+</button><button type="button" class="nm-out" aria-label="Zoom out">−</button></div>' +
      '<div class="nm-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors</div>' +
      "</div>";
    const root = $(".nm", el);
    const tilesL = $(".nm-tiles", root);
    const markL = $(".nm-markers", root);
    const btnIn = $(".nm-in", root);
    const btnOut = $(".nm-out", root);

    let z = NAIC.startZoom, cx = 0, cy = 0, w = 0, h = 0, minZ = NAIC.minZoom;
    let ox = 0, oy = 0;
    const tileCache = new Map();
    let openPopup = null;

    const pins = PLACES.map((p) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "nm-pin";
      b.title = p.name;
      b.setAttribute("aria-label", p.name);
      b.innerHTML = pinSVG(CAT_COLOR[p.cats[0]]);
      b.addEventListener("click", (e) => { e.stopPropagation(); openInfo(p); });
      markL.appendChild(b);
      return { p, b };
    });

    function fits(zz) {
      return lon2x(B.east, zz) - lon2x(B.west, zz) >= w && lat2y(B.south, zz) - lat2y(B.north, zz) >= h;
    }
    function computeMinZoom() {
      minZ = NAIC.minZoom;
      while (minZ < NAIC.maxZoom && !fits(minZ)) minZ++;
    }
    function clamp() {
      const xW = lon2x(B.west, z), xE = lon2x(B.east, z), yN = lat2y(B.north, z), yS = lat2y(B.south, z);
      cx = xE - xW >= w ? Math.min(Math.max(cx, xW + w / 2), xE - w / 2) : (xW + xE) / 2;
      cy = yS - yN >= h ? Math.min(Math.max(cy, yN + h / 2), yS - h / 2) : (yN + yS) / 2;
    }
    function render() {
      clamp();
      ox = Math.floor(lon2x(B.west, z));
      oy = Math.floor(lat2y(B.north, z));
      const left = cx - w / 2, top = cy - h / 2;
      const tx = "translate(" + Math.round(ox - left) + "px," + Math.round(oy - top) + "px)";
      tilesL.style.transform = tx;
      markL.style.transform = tx;

      const n = Math.pow(2, z);
      const x0 = Math.floor(left / T), x1 = Math.floor((left + w) / T);
      const y0 = Math.floor(top / T), y1 = Math.floor((top + h) / T);
      const need = new Set();
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= n) continue;
        const k = z + "/" + (((x % n) + n) % n) + "/" + y;
        need.add(k);
        let im = tileCache.get(k);
        if (!im) {
          im = document.createElement("img");
          im.alt = "";
          im.draggable = false;
          im.src = "https://tile.openstreetmap.org/" + k + ".png";
          tileCache.set(k, im);
        }
        im.style.left = x * T - ox + "px";
        im.style.top = y * T - oy + "px";
        if (!im.parentNode) tilesL.appendChild(im);
      }
      tileCache.forEach((im, k) => { if (!need.has(k)) { im.remove(); if (k.split("/")[0] != z) tileCache.delete(k); } });

      pins.forEach(({ p, b }) => {
        b.style.left = lon2x(p.lng, z) - ox + "px";
        b.style.top = lat2y(p.lat, z) - oy + "px";
      });
      if (openPopup) placePopup();
      btnIn.disabled = z >= NAIC.maxZoom;
      btnOut.disabled = z <= minZ;
    }
    function setZoom(nz, ax, ay) {
      nz = Math.max(minZ, Math.min(NAIC.maxZoom, nz));
      if (nz === z) return;
      if (ax == null) { ax = w / 2; ay = h / 2; }
      const s = Math.pow(2, nz - z);
      const wx = (cx - w / 2 + ax) * s, wy = (cy - h / 2 + ay) * s;
      z = nz;
      cx = wx - ax + w / 2;
      cy = wy - ay + h / 2;
      render();
    }
    function openInfo(p) {
      closeInfo();
      const pop = document.createElement("div");
      pop.className = "nm-popup";
      const x = document.createElement("button");
      x.type = "button"; x.className = "nm-close"; x.setAttribute("aria-label", "Close"); x.textContent = "✕";
      x.addEventListener("click", (e) => { e.stopPropagation(); closeInfo(); });
      pop.append(x, infoContent(p, closeInfo));
      ["pointerdown", "wheel", "dblclick"].forEach((ev) => pop.addEventListener(ev, (e) => e.stopPropagation()));
      markL.appendChild(pop);
      openPopup = { p, el: pop };
      cx = lon2x(p.lng, z);
      cy = lat2y(p.lat, z) - h * 0.28;
      render();
    }
    function placePopup() {
      openPopup.el.style.left = lon2x(openPopup.p.lng, z) - ox + "px";
      openPopup.el.style.top = lat2y(openPopup.p.lat, z) - oy + "px";
    }
    function closeInfo() { if (openPopup) { openPopup.el.remove(); openPopup = null; } }

    function size() {
      const r = root.getBoundingClientRect();
      const first = !w;
      w = r.width; h = r.height;
      computeMinZoom();
      if (z < minZ) z = minZ;
      if (first) { cx = lon2x(NAIC.center.lng, z); cy = lat2y(NAIC.center.lat, z); }
      render();
    }

    const ptrs = new Map();
    let pinchStart = 0, dragged = false;
    root.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".nm-pin, .nm-zoom, .nm-attr, .nm-popup")) return;
      root.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged = false;
      if (ptrs.size === 2) pinchStart = pinchDist();
      root.classList.add("dragging");
    });
    root.addEventListener("pointermove", (e) => {
      const prev = ptrs.get(e.pointerId);
      if (!prev) return;
      const cur = { x: e.clientX, y: e.clientY };
      ptrs.set(e.pointerId, cur);
      if (ptrs.size === 1) {
        const dx = cur.x - prev.x, dy = cur.y - prev.y;
        if (Math.abs(dx) + Math.abs(dy) > 0) dragged = true;
        cx -= dx; cy -= dy;
        render();
      } else if (ptrs.size === 2 && pinchStart) {
        const d = pinchDist(), r = root.getBoundingClientRect();
        const pts = Array.from(ptrs.values());
        const mx = (pts[0].x + pts[1].x) / 2 - r.left, my = (pts[0].y + pts[1].y) / 2 - r.top;
        if (d / pinchStart > 1.5) { setZoom(z + 1, mx, my); pinchStart = d; }
        else if (d / pinchStart < 0.67) { setZoom(z - 1, mx, my); pinchStart = d; }
      }
    });
    const endPtr = (e) => {
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinchStart = 0;
      if (!ptrs.size) root.classList.remove("dragging");
    };
    root.addEventListener("pointerup", endPtr);
    root.addEventListener("pointercancel", endPtr);
    function pinchDist() {
      const p = Array.from(ptrs.values());
      return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
    }
    root.addEventListener("click", (e) => { if (!dragged && !e.target.closest(".nm-popup, .nm-pin, .nm-zoom")) closeInfo(); });
    root.addEventListener("dblclick", (e) => {
      if (e.target.closest(".nm-zoom, .nm-popup")) return;
      const r = root.getBoundingClientRect();
      setZoom(z + 1, e.clientX - r.left, e.clientY - r.top);
    });
    let wheelLock = 0;
    root.addEventListener("wheel", (e) => {
      e.preventDefault();
      const now = Date.now();
      if (now - wheelLock < 250) return;
      wheelLock = now;
      const r = root.getBoundingClientRect();
      setZoom(z + (e.deltaY < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    root.addEventListener("keydown", (e) => {
      const step = 80;
      const k = e.key;
      if (k === "ArrowLeft") cx -= step; else if (k === "ArrowRight") cx += step;
      else if (k === "ArrowUp") cy -= step; else if (k === "ArrowDown") cy += step;
      else if (k === "+" || k === "=") return setZoom(z + 1);
      else if (k === "-") return setZoom(z - 1);
      else if (k === "Escape") return closeInfo();
      else return;
      e.preventDefault();
      render();
    });
    btnIn.addEventListener("click", () => setZoom(z + 1));
    btnOut.addEventListener("click", () => setZoom(z - 1));

    if (window.ResizeObserver) new ResizeObserver(size).observe(root);
    else window.addEventListener("resize", size);
    size();

    return {
      applyFilter(f) {
        pins.forEach(({ p, b }) => b.classList.toggle("hidden", !matches(p, f)));
        if (openPopup && !matches(openPopup.p, f)) closeInfo();
      },
    };
  }
})();
