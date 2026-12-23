/* =========================================================
   Navya Made · Portfolio v4 — UI layer
   Vanilla JS. Talks to the 3D world (js/world.js) through window.NM.
   ========================================================= */
(() => {
  "use strict";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const root = document.documentElement;
  const body = document.body;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
    sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    sset(k, v) { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } },
  };

  /* ---------------- Shared bus for the 3D world ---------------- */
  const bus = new EventTarget();
  const NM = (window.NM = {
    bus,
    emit(type, detail) { bus.dispatchEvent(new CustomEvent(type, { detail })); },
    on(type, fn) { bus.addEventListener(type, (e) => fn(e.detail || {})); },
    reduceMotion,
    finePointer,
    state: {
      theme: root.dataset.theme || "night",
      perception: false,
      section: "hero",
      sectionIndex: 0,
      progress: 0,
      speed: 0,
      gear: "P",
      worldDriving: false,
      rev: false,
      revAmt: 0,
      sensor: null,
    },
  });

  /* ---------------- Toast ---------------- */
  const toastEl = $("#toast");
  let toastT;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("is-on");
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove("is-on"), 2400);
  }

  /* ---------------- Theme ---------------- */
  const THEME_KEY = "nm-theme-v3";
  function setTheme(t, announce) {
    root.dataset.theme = t;
    NM.state.theme = t;
    store.set(THEME_KEY, t);
    $('meta[name="theme-color"]').setAttribute("content", t === "day" ? "#efece3" : "#05070b");
    NM.emit("theme", { theme: t });
    if (announce) toast(t === "day" ? "☀ Day drive" : "☾ Night drive");
  }
  function toggleTheme() { setTheme(root.dataset.theme === "day" ? "night" : "day", true); }
  $("#themeBtn").addEventListener("click", toggleTheme);

  /* ---------------- Perception mode ---------------- */
  const percBtn = $("#perceptionBtn");
  function togglePerception(force) {
    const on = typeof force === "boolean" ? force : !NM.state.perception;
    NM.state.perception = on;
    body.classList.toggle("perception", on);
    percBtn.setAttribute("aria-pressed", String(on));
    NM.emit("perception", { on });
    toast(on ? "◉ Perception mode on: see what the car sees" : "Perception mode off");
  }
  percBtn.addEventListener("click", () => togglePerception());

  /* ---------------- Engine sound (procedural, no files) ---------------- */
  const audio = (() => {
    let ctx = null, master, osc1, osc2, sub, filt, nGain, on = false;
    function init() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      filt = ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 380; filt.Q.value = 5;
      const eg = ctx.createGain(); eg.gain.value = 0.42;
      osc1 = ctx.createOscillator(); osc1.type = "sawtooth"; osc1.frequency.value = 40;
      osc2 = ctx.createOscillator(); osc2.type = "sawtooth"; osc2.frequency.value = 60;
      const o2 = ctx.createGain(); o2.gain.value = 0.45;
      osc1.connect(filt); osc2.connect(o2); o2.connect(filt); filt.connect(eg); eg.connect(master);
      sub = ctx.createOscillator(); sub.type = "sine"; sub.frequency.value = 20;
      const sg = ctx.createGain(); sg.gain.value = 0.55; sub.connect(sg); sg.connect(master);
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 900; bp.Q.value = 0.5;
      nGain = ctx.createGain(); nGain.gain.value = 0;
      noise.connect(bp); bp.connect(nGain); nGain.connect(master);
      osc1.start(); osc2.start(); sub.start(); noise.start();
      return true;
    }
    function set(v) {
      if (v && !ctx && !init()) { toast("Sound isn't supported in this browser"); return false; }
      on = v;
      if (!ctx) return false;
      if (on && ctx.state === "suspended") ctx.resume();
      master.gain.setTargetAtTime(on ? 0.11 : 0, ctx.currentTime, 0.15);
      return on;
    }
    function update(speed, rev) {
      if (!on || !ctx) return;
      const k = clamp(speed / 220, 0, 1);
      const f = 38 + k * 92 + rev * 64;
      const t = ctx.currentTime;
      osc1.frequency.setTargetAtTime(f, t, 0.09);
      osc2.frequency.setTargetAtTime(f * 1.505, t, 0.09);
      sub.frequency.setTargetAtTime(f * 0.5, t, 0.09);
      filt.frequency.setTargetAtTime(260 + k * 1500 + rev * 1600, t, 0.1);
      nGain.gain.setTargetAtTime(k * 0.22, t, 0.2);
    }
    return { set, update, get on() { return on; } };
  })();
  const soundBtn = $("#soundBtn");
  function toggleSound() {
    const on = audio.set(!audio.on);
    NM.state.sound = on;
    soundBtn.setAttribute("aria-pressed", String(on));
    toast(on ? "♪ Engine sound on · scroll to rev it" : "Sound off");
  }
  soundBtn.addEventListener("click", toggleSound);

  /* ---------------- Boot sequence ---------------- */
  const bootCtl = (() => {
    const el = $("#boot");
    const log = $("#bootLog");
    const bar = $("#bootBar");
    let done = false;
    let steps = 0;
    const total = 6;
    const finish = () => {
      if (done) return;
      done = true;
      el.classList.add("is-done");
      body.classList.remove("is-booting");
      body.classList.add("is-ready");
      NM.state.uiReady = true;
      NM.emit("ui-ready", {});
      setTimeout(() => el.remove(), 1200);
    };
    const line = (msg, extra) => {
      if (done) return;
      const li = document.createElement("li");
      li.innerHTML = `&gt; ${msg}${extra ? ` <span class="num">${extra}</span>` : ""} … <span class="ok">ok</span>`;
      log.appendChild(li);
      while (log.children.length > 7) log.firstElementChild.remove();
      steps++;
      bar.style.width = `${Math.min(100, (steps / total) * 100)}%`;
    };
    const quick = reduceMotion || store.sget("nm-booted-v4");
    if (quick) {
      // Returning visitor in this tab: skip the show, keep the world's reveal.
      el.style.transition = "none";
      requestAnimationFrame(finish);
      return { line() {}, finish, quick: true };
    }
    store.sset("nm-booted-v4", "1");
    body.classList.add("is-booting");
    setTimeout(() => line("init camera_front"), 120);
    setTimeout(() => line("calibrate lane model"), 360);
    el.addEventListener("click", finish);
    // Never hold the visitor hostage: the world keeps loading in the background.
    setTimeout(finish, 5200);
    NM.on("world-progress", (d) => line(d.msg, d.extra));
    NM.on("world-ready", () => { line("engage autonomous mode"); setTimeout(finish, 420); });
    NM.on("world-fail", () => { line("webgl unavailable · switching to 2D"); setTimeout(finish, 300); });
    return { line, finish, quick: false };
  })();

  /* ---------------- Clock (IST) ---------------- */
  const clockEl = $("#clock");
  const clock2El = $("#clock2");
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const fmt2 = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  function tickClock() {
    const now = new Date();
    clockEl.textContent = fmt.format(now);
    clock2El.textContent = fmt2.format(now);
  }
  tickClock();
  setInterval(tickClock, 1000);
  $("#year").textContent = new Date().getFullYear();

  /* ---------------- Numbers ---------------- */
  const eduStart = new Date("2024-08-01").getTime();
  const eduEnd = new Date("2028-07-31").getTime();
  const eduPct = Math.round(clamp((Date.now() - eduStart) / (eduEnd - eduStart), 0, 1) * 100);
  function animateNumber(el, to, dur = 1500) {
    if (reduceMotion) { el.textContent = to; return; }
    const t0 = performance.now();
    const tick = (t) => {
      const p = clamp((t - t0) / dur, 0, 1);
      el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /* ---------------- Split text ---------------- */
  function splitChars(el) {
    const text = el.textContent;
    el.textContent = "";
    let i = 0;
    text.split(/(\s+)/).forEach((part) => {
      if (!part) return;
      if (/^\s+$/.test(part)) { el.append(" "); return; }
      const w = document.createElement("span");
      w.style.display = "inline-block";
      w.style.whiteSpace = "nowrap";
      for (const c of part) {
        const s = document.createElement("span");
        s.className = "ch";
        s.textContent = c;
        s.style.setProperty("--i", i++);
        w.append(s);
      }
      el.append(w);
    });
  }
  $$(".interlude__title").forEach((h) => h.setAttribute("aria-label", h.textContent.replace(/\s+/g, " ").trim()));
  $$("[data-split]").forEach((el) => { splitChars(el); if (el.closest(".interlude__title")) el.setAttribute("aria-hidden", "true"); });

  function splitWords(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((n) => {
      const frag = document.createDocumentFragment();
      n.textContent.split(/(\s+)/).forEach((p) => {
        if (!p) return;
        if (/^\s+$/.test(p)) { frag.append(" "); return; }
        const s = document.createElement("span");
        s.className = "w";
        s.textContent = p;
        frag.append(s);
      });
      n.replaceWith(frag);
    });
    return $$(".w", el);
  }
  const aboutBig = $("#aboutBig");
  const aboutWords = reduceMotion ? [] : splitWords(aboutBig);

  /* ---------------- Reveal + counters ---------------- */
  const revealIO = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (!en.isIntersecting) return;
        const el = en.target;
        el.classList.add("is-in");
        $$("[data-count]", el).forEach((n) => animateNumber(n, +n.dataset.count));
        if (el.querySelector("#eduBar")) {
          $("#eduBar").style.width = eduPct + "%";
          animateNumber($("#eduPct"), eduPct);
        }
        revealIO.unobserve(el);
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -6% 0px" }
  );
  $$("[data-reveal]").forEach((el, i) => {
    el.style.transitionDelay = `${(i % 3) * 70}ms`;
    revealIO.observe(el);
  });
  $$("[data-interlude]").forEach((el) => revealIO.observe(el));

  /* ---------------- Sections, nav, scroll-linked UI ---------------- */
  const nav = $("#nav");
  const navLinks = $$("[data-nav]");
  const sections = $$("main [data-scene]");
  const wpNames = ["ORIGIN", "TELEMETRY", "THE ROUTE", "MADE", "WINS", "SENSOR FUSION", "DESTINATION"];
  const wpEl = $("#wp");
  const tripEl = $("#tripBar");
  const stops = $$(".stop");
  const stopsEl = $("#stops");
  const heroCta = $(".hero__cta");
  const footerEl = $(".footer");
  let lastY = window.scrollY;
  let scrollQueued = false;

  function onScroll() {
    scrollQueued = false;
    const y = window.scrollY;
    const vh = window.innerHeight;
    const docH = document.documentElement.scrollHeight - vh;

    // nav hide on scroll down
    if (!body.classList.contains("menu-open")) nav.classList.toggle("is-hidden", y > lastY + 2 && y > 500);
    if (y < lastY - 2) nav.classList.remove("is-hidden");
    lastY = y;
    // the drive HUD stays out of the way until the hero buttons have scrolled clear of it
    body.classList.toggle("hud-quiet", y < vh * 0.35 && heroCta.getBoundingClientRect().bottom > vh - 96);
    // ...and steps aside again once the footer arrives
    body.classList.toggle("hud-end", footerEl.getBoundingClientRect().top < vh - 30);

    // current section
    let idx = 0;
    sections.forEach((s, i) => { if (s.getBoundingClientRect().top <= vh * 0.5) idx = i; });
    const sec = sections[idx];
    if (NM.state.sectionIndex !== idx || NM.state.section !== sec.dataset.scene) {
      NM.state.sectionIndex = idx;
      NM.state.section = sec.dataset.scene;
      NM.emit("section", { name: sec.dataset.scene, index: idx });
      navLinks.forEach((a) => a.classList.toggle("is-active", a.getAttribute("href") === "#" + sec.id));
      wpEl.textContent = `WP ${String(idx).padStart(2, "0")} · ${wpNames[idx] || ""}`;
    }
    const p = docH > 0 ? clamp(y / docH, 0, 1) : 0;
    NM.state.progress = p;
    tripEl.style.width = (p * 100).toFixed(2) + "%";

    // about statement words light up as you read
    if (aboutWords.length) {
      const r = aboutBig.getBoundingClientRect();
      const ap = clamp((vh * 0.82 - r.top) / (r.height + vh * 0.3), 0, 1);
      const n = Math.round(ap * aboutWords.length * 1.12);
      aboutWords.forEach((w, i) => w.classList.toggle("on", i < n));
    }

    // route: active stop + progress line
    const mid = vh * 0.5;
    let active = -1, best = Infinity;
    stops.forEach((s, i) => {
      const r = s.getBoundingClientRect();
      if (r.bottom < vh * 0.12 || r.top > vh * 0.88) return;
      const d = Math.abs(r.top + Math.min(r.height, 240) * 0.5 - mid);
      if (d < best) { best = d; active = i; }
    });
    stops.forEach((s, i) => {
      const r = s.getBoundingClientRect();
      s.classList.toggle("is-active", i === active);
      s.classList.toggle("is-past", i !== active && r.top + 30 < mid);
    });
    if (stopsEl) {
      const rr = stopsEl.getBoundingClientRect();
      stopsEl.style.setProperty("--rp", clamp((mid - rr.top) / rr.height, 0, 1).toFixed(4));
    }
  }
  window.addEventListener("scroll", () => { if (!scrollQueued) { scrollQueued = true; requestAnimationFrame(onScroll); } }, { passive: true });
  window.addEventListener("resize", () => requestAnimationFrame(onScroll));
  onScroll();

  /* ---------------- Mobile menu ---------------- */
  (function mobileMenu() {
    const btn = $("#menuBtn");
    const sheet = $("#mnav");
    const open = () => {
      sheet.hidden = false;
      btn.setAttribute("aria-expanded", "true");
      btn.setAttribute("aria-label", "Close menu");
      body.classList.add("menu-open");
      nav.classList.remove("is-hidden");
      const first = $("a", sheet); first && first.focus();
    };
    const close = () => {
      sheet.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", "Open menu");
      body.classList.remove("menu-open");
    };
    window.__closeMenu = () => { close(); btn.focus(); };
    btn.addEventListener("click", () => (sheet.hidden ? open() : close()));
    $$("a", sheet).forEach((a) => a.addEventListener("click", close));
    window.addEventListener("resize", () => { if (window.innerWidth > 1180 && !sheet.hidden) close(); });
  })();

  /* ---------------- Cursor ---------------- */
  if (finePointer && !reduceMotion) {
    const cur = $("#cursor");
    const ring = $(".cursor__ring", cur);
    const dot = $(".cursor__dot", cur);
    const xy = $("#cursorXY");
    body.classList.add("has-cursor");
    let mx = -200, my = -200, rx = -200, ry = -200, frame = 0;
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX; my = e.clientY;
      cur.classList.remove("is-hidden");
      const t = e.target;
      cur.classList.toggle("is-hover", !!(t.closest && t.closest("a, button, label, input, select, .tilt, .lab__screen")));
    }, { passive: true });
    document.addEventListener("mouseout", (e) => { if (!e.relatedTarget) cur.classList.add("is-hidden"); });
    window.addEventListener("pointerdown", () => cur.classList.add("is-down"));
    window.addEventListener("pointerup", () => cur.classList.remove("is-down"));
    const loop = () => {
      rx += (mx - rx) * 0.2;
      ry += (my - ry) * 0.2;
      ring.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
      if (NM.state.perception && (frame++ & 3) === 0) {
        xy.style.transform = `translate3d(${mx + 24}px, ${my + 20}px, 0)`;
        xy.textContent = `x:${Math.round(mx)} y:${Math.round(my)}`;
      }
      requestAnimationFrame(loop);
    };
    loop();
  }

  /* ---------------- Tilt cards & magnetic buttons ---------------- */
  if (finePointer && !reduceMotion) {
    $$(".tilt").forEach((el) => {
      const glare = document.createElement("span");
      glare.className = "glare";
      glare.setAttribute("aria-hidden", "true");
      ($(".subject__frame", el) || el).appendChild(glare);
      const max = el.classList.contains("win") ? 5 : el.classList.contains("nexara") ? 4 : 7;
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width;
        const py = (e.clientY - r.top) / r.height;
        el.classList.add("is-tilting");
        el.style.transform = `perspective(1100px) rotateX(${((0.5 - py) * max).toFixed(2)}deg) rotateY(${((px - 0.5) * max).toFixed(2)}deg)`;
        glare.style.setProperty("--gx", (px * 100).toFixed(1) + "%");
        glare.style.setProperty("--gy", (py * 100).toFixed(1) + "%");
      });
      el.addEventListener("pointerleave", () => {
        el.classList.remove("is-tilting");
        el.style.transform = "";
      });
    });
    $$(".magnetic").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect();
        const x = e.clientX - (r.left + r.width / 2);
        const y = e.clientY - (r.top + r.height / 2);
        el.style.transform = `translate(${(x * 0.16).toFixed(1)}px, ${(y * 0.26).toFixed(1)}px)`;
      });
      el.addEventListener("pointerleave", () => { el.style.transform = ""; });
    });
  }

  /* ---------------- Portrait: hover / tap to resolve the point cloud ---------------- */
  (function subject() {
    const fig = $("#subject");
    const modeEl = $("#subjectMode");
    const set = (on) => {
      fig.classList.toggle("is-resolved", on);
      modeEl.textContent = on ? "RESOLVED" : "POINT CLOUD";
      NM.emit("portrait", { resolved: on });
    };
    // hover scatters the cloud (world.js); a click or tap resolves it into the photo
    fig.addEventListener("click", () => fig.classList.contains("has-cloud") && set(!fig.classList.contains("is-resolved")));
    fig.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && fig.classList.contains("is-resolved")) set(false); });
  })();

  /* ---------------- Rev the engine (hold on the hero) ---------------- */
  (function rev() {
    const hero = $(".hero");
    let on = false;
    const start = (e) => {
      if (reduceMotion || (e.button !== undefined && e.button !== 0)) return;
      if (e.target.closest("a, button, input, label, .hero__eyebrow")) return;
      if (e.pointerType === "mouse") e.preventDefault();
      on = true;
      NM.state.rev = true;
      body.classList.add("is-revving");
      NM.emit("rev", { on: true });
    };
    const stop = () => {
      if (!on) return;
      on = false;
      NM.state.rev = false;
      body.classList.remove("is-revving");
      NM.emit("rev", { on: false });
    };
    hero.addEventListener("pointerdown", start);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
    window.addEventListener("scroll", () => { if (on && window.scrollY > window.innerHeight * 0.6) stop(); }, { passive: true });
  })();

  /* ---------------- Autopilot (auto-scroll the whole drive) ---------------- */
  const autopilot = (() => {
    // Autonomous mode: the page drives itself. Speed eases in like a real car,
    // and any manual scroll / key / touch hands control straight back to you.
    let active = false, raf = 0, last = 0, acc = 0, v = 0;
    const btns = $$("[data-autopilot]");
    const stopEvents = ["wheel", "touchstart", "keydown", "pointerdown"];
    function sync() {
      body.classList.toggle("autopilot", active);
      btns.forEach((b) => {
        b.setAttribute("aria-pressed", String(active));
        const l = $(".ap-label", b);
        if (l) l.textContent = active ? l.dataset.on : l.dataset.off;
      });
    }
    function step(now) {
      if (!active) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const vh = window.innerHeight;
      const sec = NM.state.section;
      const target = vh * (sec === "route" ? 0.2 : sec === "hero" ? 0.32 : 0.25);
      v += (target - v) * (1 - Math.exp(-dt * 1.6)); // gentle throttle
      acc += v * dt;
      const px = Math.floor(acc);
      if (px >= 1) { window.scrollBy(0, px); acc -= px; }
      const max = document.documentElement.scrollHeight - vh - 2;
      if (window.scrollY >= max) { stop(); toast("◉ Destination reached · autopilot parked"); return; }
      raf = requestAnimationFrame(step);
    }
    function stop() {
      if (!active) return;
      active = false;
      cancelAnimationFrame(raf);
      stopEvents.forEach((ev) => window.removeEventListener(ev, onUser, true));
      sync();
    }
    function onUser(e) {
      if (e.type === "keydown" && /^[an]$/i.test(e.key)) return;
      if (e.type === "keydown" && /^(Shift|Control|Alt|Meta|Tab)$/.test(e.key)) return;
      if (e.target && e.target.closest && e.target.closest("[data-autopilot]")) return;
      stop();
      toast("Autopilot off · you have control");
    }
    function start() {
      if (active) { stop(); toast("Autopilot off · you have control"); return; }
      if (window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 4) window.scrollTo(0, 0);
      active = true;
      last = performance.now();
      acc = 0; v = 0;
      setTimeout(() => { if (active) stopEvents.forEach((ev) => window.addEventListener(ev, onUser, { capture: true, passive: true })); }, 300);
      raf = requestAnimationFrame(step);
      sync();
      toast("◉ Autonomous mode engaged · scroll or press any key to take the wheel");
    }
    btns.forEach((b) => b.addEventListener("click", start));
    return { start, stop, get active() { return active; } };
  })();

  /* ---------------- HUD cluster loop ---------------- */
  (function hud() {
    const spdEl = $("#spd");
    const gearEls = $$("#gear span");
    let lastSpd = -1, lastGear = "", fb = 0, lastScroll = window.scrollY, lastT = performance.now();
    function loop(now) {
      const dt = Math.max(0.001, (now - lastT) / 1000);
      lastT = now;
      const y = window.scrollY;
      const v = (y - lastScroll) / dt;
      lastScroll = y;
      let speed, gear;
      if (NM.state.worldDriving) {
        speed = NM.state.speed;
        gear = NM.state.gear;
      } else {
        fb += (Math.min(240, Math.abs(v) * 0.09) - fb) * (1 - Math.exp(-dt * 5));
        speed = fb;
        gear = speed < 1 ? (y < 8 ? "P" : "N") : v < 0 ? "R" : "D";
      }
      const s = Math.round(speed);
      if (s !== lastSpd) { spdEl.textContent = s; lastSpd = s; }
      if (gear !== lastGear) { gearEls.forEach((g) => g.classList.toggle("is-on", g.dataset.g === gear)); lastGear = gear; }
      audio.update(speed, NM.state.revAmt || 0);
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  })();

  /* =========================================================
     PERCEPTION LAB: interactive detection demo (illustrative)
     ========================================================= */
  function makeProjector(W, H, hor, vx, curve, roadHalf) {
    return (L, d) => {
      const inv = 1 / d;
      const y = hor + (H * 1.04 - hor) * inv;
      const far = 1 - inv;
      const cx = vx + (W * 0.5 - vx) * inv + curve * W * 0.22 * far * far;
      return [cx + L * roadHalf * inv, y, roadHalf * inv];
    };
  }
  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawLabel(ctx, text, x, y, bg, fg, size) {
    ctx.font = `600 ${size}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(text).width;
    const ph = size + 8;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y - ph, tw + 10, ph);
    ctx.fillStyle = fg;
    ctx.fillText(text, x + 5, y - 5);
  }
  function hexA(color, a) {
    const c = color.trim();
    if (c.startsWith("#")) {
      let h = c.slice(1);
      if (h.length === 3) h = h.split("").map((x) => x + x).join("");
      const n = parseInt(h, 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    return c;
  }

  const lab = (function perceptionLab() {
    const cv = $("#labCanvas");
    const ctx = cv.getContext("2d");
    const W = 1280;
    let H = 800, hor = 400, P;
    function size() {
      const r = cv.parentElement.getBoundingClientRect();
      const ratio = r.width ? clamp(r.height / r.width, 0.56, 0.9) : 0.625;
      H = Math.round(W * ratio);
      cv.width = W; cv.height = H;
      hor = H * 0.5;
      P = makeProjector(W, H, hor, W * 0.5, 0.18, W * 0.7);
    }
    size();
    const scan = $("#labScan");
    const logEl = $("#labLog");
    const latEl = $("#labLatency");
    const laneToggle = $("#laneToggle");
    const confRange = $("#confRange");
    const confOut = $("#confOut");
    let objects = [];
    let revealedY = -1;
    let ran = false, busy = false;

    function bgScene() {
      const sky = ctx.createLinearGradient(0, 0, 0, hor);
      sky.addColorStop(0, "#0d1622");
      sky.addColorStop(0.6, "#3d3550");
      sky.addColorStop(1, "#e8925a");
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      const sg = ctx.createRadialGradient(W * 0.62, hor - 10, 0, W * 0.62, hor - 10, 260);
      sg.addColorStop(0, "rgba(255,210,140,.9)"); sg.addColorStop(1, "rgba(255,210,140,0)");
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#23212c";
      const blds = [[40, 120, 90], [140, 80, 150], [240, 150, 70], [860, 110, 120], [990, 180, 90], [1090, 90, 140], [1190, 130, 100]];
      blds.forEach(([x, w, h]) => ctx.fillRect(x, hor - h, w, h));
      ctx.fillStyle = "rgba(255,200,120,.35)";
      blds.forEach(([x, w, h]) => { for (let yy = hor - h + 12; yy < hor - 10; yy += 18) for (let xx = x + 10; xx < x + w - 10; xx += 20) if ((xx * yy) % 7 < 3) ctx.fillRect(xx, yy, 8, 8); });
      ctx.fillStyle = "#34333a"; ctx.fillRect(0, hor, W, H - hor);
      const N = 40;
      const strip = (L1, L2, col) => {
        ctx.beginPath();
        for (let i = 0; i <= N; i++) { const d = 1 / (1 - (i / N) * 0.99); const [x, y] = P(L1, d); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        for (let i = N; i >= 0; i--) { const d = 1 / (1 - (i / N) * 0.99); const [x, y] = P(L2, d); ctx.lineTo(x, y); }
        ctx.closePath(); ctx.fillStyle = col; ctx.fill();
      };
      strip(-1.7, -1.05, "#67635f");
      strip(1.05, 1.7, "#67635f");
      strip(-1.05, 1.05, "#202228");
      ctx.fillStyle = "rgba(255,255,255,.85)";
      [-1 / 3, 1 / 3].forEach((L) => {
        for (let z = 1; z < 120; z += 5) {
          const a = P(L - 0.015, z), b = P(L + 0.015, z), c = P(L + 0.015, z + 2.2), d = P(L - 0.015, z + 2.2);
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.lineTo(d[0], d[1]); ctx.fill();
        }
      });
      ctx.strokeStyle = "rgba(255,220,120,.9)"; ctx.lineWidth = 3;
      [-1, 1].forEach((L) => { ctx.beginPath(); for (let i = 0; i <= N; i++) { const d = 1 / (1 - (i / N) * 0.99); const [x, y] = P(L, d); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); });
    }
    function carShape(L, d, col, big) {
      const [x, y, s] = P(L, d);
      const cw = s * (big ? 0.52 : 0.42), ch = cw * (big ? 1.0 : 0.72);
      ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.beginPath(); ctx.ellipse(x, y, cw * 0.6, ch * 0.07, 0, 0, 6.28); ctx.fill();
      ctx.fillStyle = col; roundRect(ctx, x - cw / 2, y - ch, cw, ch * 0.92, cw * 0.08); ctx.fill();
      ctx.fillStyle = "rgba(10,14,20,.8)"; roundRect(ctx, x - cw * 0.36, y - ch * 0.94, cw * 0.72, ch * (big ? 0.2 : 0.3), 4); ctx.fill();
      ctx.fillStyle = "#ff4a4a"; ctx.fillRect(x - cw * 0.46, y - ch * 0.48, cw * 0.16, ch * 0.08); ctx.fillRect(x + cw * 0.3, y - ch * 0.48, cw * 0.16, ch * 0.08);
      ctx.fillStyle = "#0a0b0d"; ctx.fillRect(x - cw * 0.44, y - ch * 0.1, cw * 0.16, ch * 0.12); ctx.fillRect(x + cw * 0.28, y - ch * 0.1, cw * 0.16, ch * 0.12);
      return [x - cw / 2, y - ch, cw, ch];
    }
    function personShape(L, d) {
      const [x, y, s] = P(L, d);
      const h = s * 0.42, w = h * 0.34;
      ctx.fillStyle = "#1c1d22"; ctx.fillRect(x - w * 0.32, y - h * 0.46, w * 0.26, h * 0.46); ctx.fillRect(x + w * 0.06, y - h * 0.46, w * 0.26, h * 0.46);
      ctx.fillStyle = "#c95b3c"; roundRect(ctx, x - w / 2, y - h * 0.85, w, h * 0.42, w * 0.2); ctx.fill();
      ctx.fillStyle = "#e0b08a"; ctx.beginPath(); ctx.arc(x, y - h * 0.92, w * 0.26, 0, 6.28); ctx.fill();
      ctx.fillStyle = "#1a1210"; ctx.beginPath(); ctx.arc(x, y - h * 0.96, w * 0.27, Math.PI, 0); ctx.fill();
      return [x - w / 2, y - h * 1.0, w, h];
    }
    function bikeShape(L, d) {
      const [x, y, s] = P(L, d);
      const w = s * 0.3, r = w * 0.22;
      ctx.strokeStyle = "#d8d8d8"; ctx.lineWidth = Math.max(2, w * 0.03);
      ctx.beginPath(); ctx.arc(x - w * 0.3, y - r, r, 0, 6.28); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + w * 0.3, y - r, r, 0, 6.28); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - w * 0.3, y - r); ctx.lineTo(x - w * 0.02, y - r * 2.4); ctx.lineTo(x + w * 0.3, y - r); ctx.lineTo(x, y - r); ctx.closePath(); ctx.stroke();
      return [x - w * 0.3 - r, y - r * 2.6, w * 0.6 + r * 2, r * 2.6];
    }
    function lightShape(L, d) {
      const [x, y, s] = P(L, d);
      const h = s * 0.9, bw = s * 0.06, bh = bw * 2.6;
      ctx.fillStyle = "#2b2c31"; ctx.fillRect(x - 3, y - h, 6, h);
      ctx.fillStyle = "#16171b"; roundRect(ctx, x - bw / 2, y - h - bh, bw, bh, 4); ctx.fill();
      ["#3a1212", "#3a3212", "#39ff7a"].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y - h - bh + bh * (0.2 + i * 0.3), bw * 0.3, 0, 6.28); ctx.fill(); });
      return [x - bw / 2, y - h - bh, bw, bh];
    }
    function signShape(L, d) {
      const [x, y, s] = P(L, d);
      const h = s * 0.55, r = s * 0.06;
      ctx.fillStyle = "#55565c"; ctx.fillRect(x - 2, y - h, 4, h);
      ctx.fillStyle = "#c8202a"; ctx.beginPath();
      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; ctx.lineTo(x + Math.cos(a) * r, y - h + Math.sin(a) * r); }
      ctx.closePath(); ctx.fill();
      return [x - r, y - h - r, r * 2, r * 2];
    }
    function drawScene() {
      bgScene();
      const sceneObjs = [
        { cls: "car", conf: 0.33, draw: () => carShape(0.02, 26, "#4a5566") },
        { cls: "car", conf: 0.78, draw: () => carShape(-0.68, 9.5, "#7a2f45") },
        { cls: "stop sign", conf: 0.63, draw: () => signShape(1.5, 8.5) },
        { cls: "traffic light", conf: 0.72, draw: () => lightShape(-1.32, 7.5) },
        { cls: "truck", conf: 0.91, draw: () => carShape(0.64, 7.2, "#2d5d70", true) },
        { cls: "bicycle", conf: 0.41, draw: () => bikeShape(-1.36, 4.2) },
        { cls: "car", conf: 0.94, draw: () => carShape(0.02, 3.7, "#2f3846") },
        { cls: "person", conf: 0.88, draw: () => personShape(1.36, 3.4) },
      ];
      objects = sceneObjs.map((o) => ({ ...o, box: o.draw() }));
      if (laneToggle.checked && ran) drawLanes();
      if (ran) drawBoxes();
    }
    function drawLanes() {
      const pts = (L) => { const a = []; for (let d = 1.1; d < 40; d *= 1.1) a.push(P(L, d)); return a; };
      const lp = pts(-1 / 3), rp = pts(1 / 3);
      ctx.beginPath();
      lp.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      for (let i = rp.length - 1; i >= 0; i--) ctx.lineTo(rp[i][0], rp[i][1]);
      ctx.closePath();
      ctx.fillStyle = "rgba(198,255,61,.18)"; ctx.fill();
      ctx.save(); ctx.shadowColor = "#c6ff3d"; ctx.shadowBlur = 16; ctx.strokeStyle = "#c6ff3d"; ctx.lineWidth = 4;
      [lp, rp].forEach((p) => { ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); });
      ctx.restore();
      ctx.strokeStyle = "rgba(61,224,255,.8)"; ctx.lineWidth = 2.5; ctx.setLineDash([10, 8]);
      [pts(-1), pts(1)].forEach((p) => { ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); });
      ctx.setLineDash([]);
    }
    const clsColor = { car: "#c6ff3d", truck: "#3de0ff", person: "#ff9f1c", bicycle: "#ff5c8a", "traffic light": "#b48cff", "stop sign": "#ff5c5c" };
    function drawBoxes() {
      const th = +confRange.value;
      objects.forEach((o) => {
        if (o.conf < th) return;
        const [x, y, w, h] = o.box;
        if (y > revealedY) return;
        const pad = 6, col = clsColor[o.cls] || "#c6ff3d";
        ctx.strokeStyle = col; ctx.lineWidth = 3;
        ctx.strokeRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
        ctx.fillStyle = hexA(col, 0.1); ctx.fillRect(x - pad, y - pad, w + pad * 2, h + pad * 2);
        drawLabel(ctx, `${o.cls} ${o.conf.toFixed(2)}`, x - pad - 1.5, y - pad, col, "#0b0d10", 20);
      });
    }
    const render = () => drawScene();
    function log(lines) { logEl.innerHTML = lines.join("\n"); logEl.scrollTop = logEl.scrollHeight; }
    function writeLog(latency) {
      const th = +confRange.value;
      const kept = objects.filter((o) => o.conf >= th);
      log([
        `<span class="dim">&gt; model: yolov8 (illustrative) · conf ≥ ${th.toFixed(2)}</span>`,
        ...kept.map((o) => `<span class="ok">✓</span> ${o.cls.padEnd(13)} ${o.conf.toFixed(2)}  [${o.box.map((v) => Math.round(v)).join(",")}]`),
        `<span class="dim">&gt; ${kept.length}/${objects.length} objects · lanes: ${laneToggle.checked ? "3 detected" : "off"} · ${latency} ms</span>`,
      ]);
    }
    let lastLatency = "12.4";
    function run() {
      if (busy) return;
      busy = true; ran = true; revealedY = -1;
      lastLatency = (9 + Math.random() * 6).toFixed(1);
      latEl.textContent = "inferring…";
      log([`<span class="dim">&gt; frame captured · running inference…</span>`]);
      const dur = reduceMotion ? 1 : 1000;
      const t0 = performance.now();
      scan.style.opacity = reduceMotion ? "0" : "1";
      const step = (now) => {
        const p = clamp((now - t0) / dur, 0, 1);
        revealedY = p * H + 40;
        scan.style.top = p * 100 + "%";
        render();
        if (p < 1) requestAnimationFrame(step);
        else {
          scan.style.opacity = "0";
          revealedY = Infinity;
          render();
          latEl.textContent = `${lastLatency} ms · ${Math.round(1000 / +lastLatency)} fps`;
          writeLog(lastLatency);
          busy = false;
        }
      };
      requestAnimationFrame(step);
    }
    $("#runInference").addEventListener("click", run);
    laneToggle.addEventListener("change", () => { render(); if (ran && !busy) writeLog(lastLatency); });
    confRange.addEventListener("input", () => {
      confOut.textContent = (+confRange.value).toFixed(2);
      render();
      if (ran && !busy) writeLog(lastLatency);
    });
    render();
    let rT;
    window.addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { size(); render(); }, 120); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(render);
    return { run };
  })();

  /* ---------------- Wins filter (+ fireworks in the sky) ---------------- */
  (function winsFilter() {
    const btns = $$(".filter");
    const items = $$(".win");
    btns.forEach((b) => {
      const f = b.dataset.filter;
      const n = f === "all" ? items.length : items.filter((it) => it.dataset.cat.split(" ").includes(f)).length;
      const c = document.createElement("span");
      c.className = "mono";
      c.textContent = n;
      b.append(" ", c);
    });
    btns.forEach((b) =>
      b.addEventListener("click", () => {
        const f = b.dataset.filter;
        btns.forEach((x) => { x.classList.toggle("is-active", x === b); x.setAttribute("aria-pressed", String(x === b)); });
        items.forEach((it) => it.classList.toggle("is-dim", f !== "all" && !it.dataset.cat.split(" ").includes(f)));
        NM.emit("burst", { cat: f, count: 2 });
      })
    );
  })();

  /* ---------------- Sensor fusion: light up the sensor on the car ---------------- */
  (function sensors() {
    const btns = $$(".sensor");
    let pinned = null;
    const show = (key) => {
      NM.state.sensor = key;
      btns.forEach((b) => b.classList.toggle("is-focus", b.dataset.sensor === key));
      NM.emit("sensor", { key });
    };
    btns.forEach((b) => {
      b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") show(b.dataset.sensor); });
      b.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") show(pinned); });
      b.addEventListener("focus", () => show(b.dataset.sensor));
      b.addEventListener("blur", () => show(pinned));
      b.addEventListener("click", () => {
        pinned = pinned === b.dataset.sensor ? null : b.dataset.sensor;
        btns.forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.sensor === pinned)));
        show(pinned || b.dataset.sensor);
      });
    });
  })();

  /* ---------------- Copy email ---------------- */
  const emailBtn = $("#copyEmail");
  async function copyEmail() {
    const email = emailBtn.dataset.email;
    try {
      await navigator.clipboard.writeText(email);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = email; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* ignore */ }
      ta.remove();
    }
    emailBtn.classList.add("is-copied");
    $("#copyHint").textContent = "copied ✓";
    toast("Email copied: " + email);
    NM.emit("burst", { cat: "all", count: 1 });
    setTimeout(() => { emailBtn.classList.remove("is-copied"); $("#copyHint").textContent = "click to copy"; }, 2400);
  }
  emailBtn.addEventListener("click", copyEmail);

  /* ---------------- Command palette ---------------- */
  (function palette() {
    const dlg = $("#cmd");
    const input = $("#cmdInput");
    const list = $("#cmdList");
    const go = (id) => () => document.getElementById(id).scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
    const cmds = [
      { t: "Go to top", k: "nav", run: go("top") },
      { t: "About / Telemetry", k: "nav", run: go("about") },
      { t: "The Route / Experience", k: "nav", run: go("route") },
      { t: "Things I’ve Made / Projects", k: "nav", run: go("made") },
      { t: "Detected Wins / Certifications", k: "nav", run: go("wins") },
      { t: "Sensor Fusion / Skills", k: "nav", run: go("stack") },
      { t: "Contact", k: "nav", run: go("contact") },
      { t: "Autonomous mode: auto-drive the whole route", k: "A / N", run: () => autopilot.start() },
      { t: "Run perception demo", k: "action", run: () => { document.getElementById("lab").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" }); setTimeout(lab.run, 700); } },
      { t: "Toggle perception mode", k: "P", run: () => togglePerception() },
      { t: "Toggle night / day drive", k: "T", run: toggleTheme },
      { t: "Toggle engine sound", k: "M", run: toggleSound },
      { t: "Copy email address", k: "action", run: copyEmail },
      { t: "Download résumé (PDF)", k: "file", run: () => { const a = document.createElement("a"); a.href = "assets/Navya_Made_Resume.pdf"; a.download = ""; a.click(); } },
      { t: "Visit Nexara9 (nexara9.me)", k: "link", run: () => window.open("https://nexara9.me/", "_blank", "noopener") },
      { t: "Open LinkedIn", k: "link", run: () => window.open("https://www.linkedin.com/in/navya-made-7236b633a/", "_blank", "noopener") },
    ];
    let filtered = cmds, sel = 0, lastFocus = null;
    function draw() {
      list.innerHTML = "";
      filtered.forEach((c, i) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(i === sel));
        li.innerHTML = `<span>${c.t}</span><small>${c.k}</small>`;
        li.addEventListener("mouseenter", () => { sel = i; mark(); });
        li.addEventListener("click", () => exec(i));
        list.appendChild(li);
      });
      if (!filtered.length) list.innerHTML = `<li aria-disabled="true"><span class="muted">No route found</span></li>`;
    }
    function mark() {
      $$("li", list).forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
      const cur = list.children[sel];
      cur && cur.scrollIntoView({ block: "nearest" });
    }
    function open() { lastFocus = document.activeElement; dlg.hidden = false; input.value = ""; filtered = cmds; sel = 0; draw(); input.focus(); }
    function close() { dlg.hidden = true; lastFocus && lastFocus.focus && lastFocus.focus(); }
    function exec(i) { const c = filtered[i]; if (!c) return; close(); c.run(); }
    input.addEventListener("input", () => {
      const q = input.value.toLowerCase().trim();
      filtered = cmds.filter((c) => c.t.toLowerCase().includes(q));
      sel = 0; draw();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, filtered.length); mark(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + filtered.length) % Math.max(1, filtered.length); mark(); }
      else if (e.key === "Enter") { e.preventDefault(); exec(sel); }
      else if (e.key === "Tab") { e.preventDefault(); }
    });
    dlg.addEventListener("click", (e) => { if (e.target.hasAttribute("data-close")) close(); });
    $("#cmdBtn").addEventListener("click", open);

    document.addEventListener("keydown", (e) => {
      const typing = /input|textarea|select/i.test(document.activeElement.tagName);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); dlg.hidden ? open() : close(); return; }
      if (e.key === "Escape" && !dlg.hidden) { close(); return; }
      if (e.key === "Escape" && body.classList.contains("menu-open")) { window.__closeMenu && window.__closeMenu(); return; }
      if (typing || e.metaKey || e.ctrlKey || e.altKey || !dlg.hidden) return;
      const k = e.key.toLowerCase();
      if (k === "p") togglePerception();
      else if (k === "t") toggleTheme();
      else if (k === "m") toggleSound();
      else if (k === "a" || k === "n") autopilot.start();
    });
  })();

  /* ---------------- Links: GitHub + certificates (edit js/links.js) ---------------- */
  (function wireLinks() {
    const cfg = window.PORTFOLIO_LINKS || {};
    const gh = cfg.github || {};
    const certs = cfg.certificates || {};
    const isUrl = (u) => /^https?:\/\//i.test(u);
    $$("[data-gh]").forEach((el) => {
      const url = (gh[el.dataset.gh] || "").trim();
      if (url) { el.href = url; el.hidden = false; }
      else el.hidden = true;
    });
    const exts = [".pdf", ".png", ".jpg", ".jpeg", ".webp"];
    const hasExt = (u) => /\.[a-z0-9]{2,5}$/i.test(u.split("?")[0]);
    const canProbe = location.protocol === "http:" || location.protocol === "https:";
    const cache = {};
    async function exists(url) {
      try {
        const r = await fetch(url, { method: "HEAD", cache: "no-store" });
        return r.ok && !/text\/html/i.test(r.headers.get("content-type") || "");
      } catch { return false; }
    }
    function resolve(val) {
      if (cache[val]) return cache[val];
      cache[val] = (async () => {
        if (!val) return null;
        if (isUrl(val)) return val;
        if (hasExt(val)) return !canProbe || (await exists(val)) ? val : null;
        if (!canProbe) return val + ".pdf";
        for (const e of exts) if (await exists(val + e)) return val + e;
        return null;
      })();
      return cache[val];
    }
    $$("[data-cert]").forEach(async (el) => {
      const url = await resolve((certs[el.dataset.cert] || "").trim());
      if (!url) { el.removeAttribute("href"); return; }
      el.href = url;
      el.classList.add("is-link");
      if (el.dataset.on) el.textContent = el.dataset.on;
      el.setAttribute("aria-label", "Open certificate: " + el.closest(".win").querySelector("h3").textContent.trim());
    });
  })();

  /* ---------------- Console easter egg ---------------- */
  try {
    console.log(
      "%c[ NM ] %cNavya Made: autonomous mode engaged.\n%cKeys: P perception · T day/night · M sound · A autopilot · ⌘K palette\nSay hi → navyamade152@gmail.com",
      "color:#c6ff3d;font-weight:700;font-size:14px", "color:inherit;font-size:12px", "color:#8a93a0"
    );
  } catch { /* ignore */ }
})();
