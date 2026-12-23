/* =========================================================
   Navya Made · Portfolio v4 — the 3D world
   A scroll-driven night drive through a LiDAR point cloud.

   Three.js r170 comes from jsDelivr through the import map in index.html.
   This file stays a classic script and uses dynamic import(), so the site
   still works when index.html is opened straight from disk.
   ========================================================= */
(() => {
  "use strict";

  const NM = window.NM;
  if (!NM) return;
  const html = document.documentElement;
  const canvas = document.getElementById("world");
  const reduceMotion = NM.reduceMotion;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  // Budgets follow the device, not the current window size (a narrowed desktop window keeps full detail).
  const isMobile = coarse || Math.max(window.innerWidth, (window.screen && window.screen.width) || 0) < 900;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const damp = (dt, k) => 1 - Math.exp(-dt * k);

  function fail(err) {
    html.classList.add("no-webgl");
    html.classList.remove("world-on");
    NM.state.worldDriving = false;
    NM.emit("world-fail", {});
    if (err) console.warn("[world]", err);
  }
  function hasWebGL2() {
    try { return !!document.createElement("canvas").getContext("webgl2"); } catch { return false; }
  }
  if (!canvas || !hasWebGL2()) { fail(); return; }

  (async () => {
    let THREE;
    try { THREE = await import("three"); } catch (e) { fail(e); return; }
    NM.emit("world-progress", { msg: "load three.js", extra: "r" + THREE.REVISION });
    const A = {};
    const jobs = [import("three/addons/utils/BufferGeometryUtils.js").then((m) => { A.BGU = m; }).catch(() => {})];
    if (!isMobile && !reduceMotion) {
      jobs.push(
        Promise.all([
          import("three/addons/postprocessing/EffectComposer.js"),
          import("three/addons/postprocessing/RenderPass.js"),
          import("three/addons/postprocessing/UnrealBloomPass.js"),
          import("three/addons/postprocessing/OutputPass.js"),
        ]).then(([a, b, c, d]) => {
          A.EffectComposer = a.EffectComposer; A.RenderPass = b.RenderPass;
          A.UnrealBloomPass = c.UnrealBloomPass; A.OutputPass = d.OutputPass;
        }).catch((e) => console.warn("[world] bloom unavailable", e))
      );
    }
    await Promise.all(jobs);
    try { build(THREE, A); } catch (e) { fail(e); return; }
    try { initPortrait(THREE); } catch (e) { console.warn("[portrait]", e); }
  })();

  /* ---------- tiny helpers ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(ix, iy) {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function vnoise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function fbm(x, y) {
    let s = 0, a = 0.5, f = 1;
    for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
    return s / 0.9375;
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function fitFont(g, text, maxW, weight, size, family) {
    let s = size;
    g.font = `${weight} ${s}px ${family}`;
    while (g.measureText(text).width > maxW && s > 18) { s -= 2; g.font = `${weight} ${s}px ${family}`; }
    return s;
  }
  function wrap(g, text, maxW) {
    const words = text.split(" ");
    const lines = [];
    let line = "";
    words.forEach((w) => {
      const t = line ? line + " " + w : w;
      if (g.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    });
    if (line) lines.push(line);
    return lines;
  }

  const GLSL_TURBO = /* glsl */ `
    vec3 turbo(float x) {
      const vec4 kR4 = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
      const vec4 kG4 = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
      const vec4 kB4 = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
      const vec2 kR2 = vec2(-152.94239396, 59.28637943);
      const vec2 kG2 = vec2(4.27729857, 2.82956604);
      const vec2 kB2 = vec2(-89.90310912, 27.34824973);
      x = clamp(x, 0.0, 1.0);
      vec4 v4 = vec4(1.0, x, x * x, x * x * x);
      vec2 v2 = v4.zw * v4.z;
      vec3 c = vec3(dot(v4, kR4) + dot(v2, kR2), dot(v4, kG4) + dot(v2, kG2), dot(v4, kB4) + dot(v2, kB2));
      return pow(clamp(c, 0.0, 1.0), vec3(2.2));
    }`;

  /* =========================================================
     THE WORLD
     ========================================================= */
  function build(THREE, A) {
    const V3 = THREE.Vector3;
    const rng = mulberry32(20261111);
    const rand = () => rng();
    const rr = (a, b) => a + (b - a) * rng();
    const Q = isMobile ? 0.5 : 1;
    const tmp = new V3(), tmp2 = new V3(), tmp3 = new V3();
    const UP = new V3(0, 1, 0);

    /* ---------- renderer ---------- */
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, powerPreference: "high-performance", stencil: false });
    let dprCap = isMobile ? 1.5 : 1.75;
    let dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    renderer.setPixelRatio(dpr);
    renderer.toneMapping = THREE.NeutralToneMapping !== undefined ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 3200);
    scene.add(camera);

    let W = 1, H = 1;

    /* ---------- palettes ---------- */
    const PAL = {
      night: {
        bg: 0x04060a, skyTop: 0x010205, skyMid: 0x050c17, horizon: 0x0c1a2a, glow: 0x18405e, fog: 0x0a1726,
        moonDir: [-0.42, 0.34, -0.84], moon: 0xd7e6ff,
        asphalt: 0x0c0f15, edge: 0xc6ff3d, center: 0xffa51f, dash: 0xdfe7ee, lime: 0xc6ff3d, cyan: 0x3de0ff,
        fogDensity: 0.0026, edgeBoost: 1.3,
      },
      day: {
        bg: 0xe9e5da, skyTop: 0x9fbcd2, skyMid: 0xcfdbe3, horizon: 0xebe4d4, glow: 0xfff1d0, fog: 0xe4dfd2,
        moonDir: [0.45, 0.42, -0.78], moon: 0xfff4d8,
        asphalt: 0x3a3e45, edge: 0x5f9600, center: 0xc26400, dash: 0xffffff, lime: 0x4d7a00, cyan: 0x00739e,
        fogDensity: 0.0024, edgeBoost: 1.0,
      },
    };
    const col = (hex) => new THREE.Color(hex);

    /* ---------- the road path ---------- */
    const CTRL = [
      [0, 0, 220], [0, 0, 110], [0, 0, 0], [0, 0, -60], [12, 0, -130], [45, 1, -200], [70, 3, -270], [62, 5, -350],
      [25, 6, -420], [-25, 5, -490], [-60, 3, -560], [-62, 1, -640], [-30, 0, -710], [20, 0, -770],
      [55, 2, -840], [60, 6, -920], [30, 12, -1000], [-10, 18, -1070], [-30, 22, -1140], [-25, 24, -1210],
      [-10, 25, -1270], [0, 25, -1330],
    ];
    const curve = new THREE.CatmullRomCurve3(CTRL.map((p) => new V3(p[0], p[1], p[2])), false, "centripetal");
    curve.arcLengthDivisions = 3000;
    const L = curve.getLength();
    const NS = Math.ceil(L) + 2;
    const PX = new Float32Array(NS), PY = new Float32Array(NS), PZ = new Float32Array(NS);
    const TX = new Float32Array(NS), TY = new Float32Array(NS), TZ = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const u = Math.min(1, i / L);
      curve.getPointAt(u, tmp);
      curve.getTangentAt(u, tmp2);
      PX[i] = tmp.x; PY[i] = tmp.y; PZ[i] = tmp.z;
      TX[i] = tmp2.x; TY[i] = tmp2.y; TZ[i] = tmp2.z;
    }
    function pathAt(s, pos, fwd, right, fwd3) {
      const x = clamp(s, 0, NS - 1.001);
      const i = Math.floor(x), f = x - i;
      pos.set(lerp(PX[i], PX[i + 1], f), lerp(PY[i], PY[i + 1], f), lerp(PZ[i], PZ[i + 1], f));
      const tx = lerp(TX[i], TX[i + 1], f), ty = lerp(TY[i], TY[i + 1], f), tz = lerp(TZ[i], TZ[i + 1], f);
      if (fwd) fwd.set(tx, 0, tz).normalize();
      if (right && fwd) right.set(-fwd.z, 0, fwd.x);
      if (fwd3) fwd3.set(tx, ty, tz).normalize();
    }
    let s0 = 0;
    for (let i = 0; i < NS - 1; i++) if (PZ[i] >= 0 && PZ[i + 1] < 0) { s0 = i + PZ[i] / (PZ[i] - PZ[i + 1]); break; }
    const D = L - s0 - 46;                  // drivable distance from the start line
    const KD = D / 1360;                     // anchors were designed for ~1360 m
    const EGO = -1.95;                       // India drives on the left: inner left lane
    const LOOKAHEAD = 24;

    // z → s lookup (the road always heads toward -z)
    const zMax = PZ[0], zMin = PZ[NS - 1];
    const ZN = Math.ceil(zMax - zMin) + 2;
    const ZS = new Float32Array(ZN);
    for (let k = 0, j = 0; k < ZN; k++) {
      const z = zMax - k;
      while (j < NS - 2 && PZ[j + 1] > z) j++;
      const z0 = PZ[j], z1 = PZ[j + 1];
      ZS[k] = j + (z0 !== z1 ? clamp((z0 - z) / (z0 - z1), 0, 1) : 0);
    }
    function sAtZ(z) {
      const k = clamp(zMax - z, 0, ZN - 1.001);
      const i = Math.floor(k);
      return lerp(ZS[i], ZS[i + 1], k - i);
    }
    function roadInfo(x, z) {
      const s = sAtZ(z);
      const i = Math.min(NS - 2, Math.floor(s)), f = s - i;
      const rx = lerp(PX[i], PX[i + 1], f), ry = lerp(PY[i], PY[i + 1], f);
      const c = Math.abs(lerp(TZ[i], TZ[i + 1], f)) / Math.max(0.2, Math.hypot(lerp(TX[i], TX[i + 1], f), lerp(TZ[i], TZ[i + 1], f)));
      return { s, d: Math.abs(x - rx) * c, side: Math.sign(x - rx), ry };
    }
    function terrainH(x, z) {
      const r = roadInfo(x, z);
      const n = fbm(x * 0.0062 + 13.7, z * 0.0062 - 4.2);
      let hills = (n - 0.36) * 95 + Math.max(0, r.d - 35) * 0.17;
      // the destination plateau stays flat-ish
      const plateau = smooth(s0 + D - 140, s0 + D - 40, r.s);
      hills = Math.max(-6, hills) * (1 - plateau * 0.75);
      return r.ry - 0.7 + smooth(14, 80, r.d) * hills;
    }

    /* =========================================================
       POINT CLOUD
       ========================================================= */
    const P = [], CC = [], DD = [];
    function pt(x, y, z, r, g, b, size, kind) { P.push(x, y, z); CC.push(r, g, b); DD.push(size, kind); }
    const footprints = [];
    function free(x, z, rad) {
      for (const f of footprints) if ((f[0] - x) ** 2 + (f[1] - z) ** 2 < (f[2] + rad) ** 2) return false;
      return true;
    }

    // terrain
    (function terrain() {
      const sp = isMobile ? 8 : 5;
      let xMin = Infinity, xMax = -Infinity;
      for (let i = 0; i < NS; i += 10) { xMin = Math.min(xMin, PX[i]); xMax = Math.max(xMax, PX[i]); }
      for (let z = zMax + 220; z >= zMin - 320; z -= sp) {
        for (let x = xMin - 300; x <= xMax + 300; x += sp) {
          const jx = x + (rand() - 0.5) * sp * 0.5, jz = z + (rand() - 0.5) * sp * 0.5;
          const r = roadInfo(jx, jz);
          if (r.d < 10.5) continue;
          if (r.d > 170 && rand() < 0.45) continue;
          const h = terrainH(jx, jz);
          const k = clamp((h - r.ry) / 70, 0, 1);
          const near = 1 - smooth(10, 40, r.d);
          pt(jx, h, jz, lerp(0.1, 0.42, k) + near * 0.06, lerp(0.24, 0.7, k) + near * 0.16, lerp(0.44, 1.0, k), 0.16, 0);
        }
      }
      // a denser scan band hugging the road: this is where the LiDAR rings read best
      const p = new V3(), f = new V3(), r = new V3();
      const bandStep = isMobile ? 3.4 : 2.2;
      for (let s = 0; s < L; s += bandStep) {
        pathAt(s, p, f, r);
        for (const side of [-1, 1]) {
          for (let lat = 11; lat < 46; lat += bandStep * (1 + (lat - 11) / 30)) {
            const ll = lat + (rand() - 0.5) * bandStep * 0.6;
            const x = p.x + r.x * side * ll + (rand() - 0.5) * bandStep * 0.5, z = p.z + r.z * side * ll + (rand() - 0.5) * bandStep * 0.5;
            const h = terrainH(x, z);
            const k = clamp((h - p.y) / 40, 0, 1);
            pt(x, h, z, lerp(0.14, 0.4, k), lerp(0.36, 0.72, k), lerp(0.6, 1.0, k), 0.14, 0);
          }
        }
      }
      // curbs + guard rails: crisp continuous returns along both road edges
      const curbStep = isMobile ? 1.1 : 0.55;
      for (let s = 0; s < L; s += curbStep) {
        pathAt(s, p, f, r);
        for (const side of [-1, 1]) {
          pt(p.x + r.x * side * 8.3, p.y + 0.12, p.z + r.z * side * 8.3, 0.55, 0.85, 1.0, 0.12, 0);
          pt(p.x + r.x * side * 9.7, p.y + 0.75, p.z + r.z * side * 9.7, 0.42, 0.7, 0.95, 0.12, 0);
        }
      }
    })();

    // buildings: window-grid point clouds + a glowing wireframe outline
    const EDGES = [];
    function building(cx, cz, w, dep, h, rot, o) {
      const base = terrainH(cx, cz) + 0.2;
      const c = Math.cos(rot), s = Math.sin(rot);
      const hs = o.hs / Math.sqrt(Q), vs = o.vs;
      const add = (lx, ly, lz, r, g, b, size, kind) => pt(cx + lx * c - lz * s, base + ly, cz + lx * s + lz * c, r, g, b, size, kind);
      const Wp = (lx, ly, lz) => [cx + lx * c - lz * s, base + ly, cz + lx * s + lz * c];
      const corners = [[-w / 2, -dep / 2], [w / 2, -dep / 2], [w / 2, dep / 2], [-w / 2, dep / 2]];
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) % 4];
        EDGES.push(...Wp(x0, 0, z0), ...Wp(x1, 0, z1), ...Wp(x0, h, z0), ...Wp(x1, h, z1), ...Wp(x0, 0, z0), ...Wp(x0, h, z0));
      }
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = corners[k], [x1, z1] = corners[(k + 1) % 4];
        const len = Math.hypot(x1 - x0, z1 - z0);
        const n = Math.max(2, Math.round(len / hs));
        for (let i = 1; i < n; i++) {
          const t = i / n, lx = lerp(x0, x1, t), lz = lerp(z0, z1, t);
          for (let y = vs * 0.55; y < h - 0.6; y += vs) {
            if (rand() < o.lit) add(lx, y, lz, 1.0, 0.5 + rand() * 0.15, 0.16, 0.24, 1);
            else add(lx, y, lz, o.c[0], o.c[1], o.c[2], 0.19, 0);
          }
        }
        // crisp vertical edges
        for (let y = 0; y < h; y += 0.75 / Math.sqrt(Q)) add(x0, y, z0, o.c[0] * 1.2, o.c[1] * 1.2, o.c[2] * 1.2, 0.17, 0);
        // roof outline
        for (let i = 0; i < n * 2; i++) { const t = i / (n * 2); add(lerp(x0, x1, t), h, lerp(z0, z1, t), o.c[0] * 1.3, o.c[1] * 1.3, o.c[2] * 1.3, 0.18, 0); }
      }
      if (o.beacon) add(0, h + 1.2, 0, 1.0, 0.06, 0.04, 0.9, 2);
      footprints.push([cx, cz, Math.max(w, dep) * 0.62]);
    }
    function nearRoad(d, lateral) {
      pathAt(s0 + d, tmp, tmp2, tmp3);
      return { x: tmp.x + tmp3.x * lateral, z: tmp.z + tmp3.z * lateral, rot: Math.atan2(tmp2.z, tmp2.x) };
    }
    const COOL = [0.42, 0.62, 0.86];
    const WARM = [0.55, 0.6, 0.72];

    // campus at the origin (IIITDM Kurnool): wide, low academic blocks
    [[-30, -38, 54, 18, 14], [10, -44, 40, 20, 18], [55, -36, 46, 16, 12], [-20, 40, 60, 20, 16], [35, 46, 36, 24, 22],
     [70, 34, 30, 16, 12], [-60, 52, 34, 18, 10], [90, -60, 40, 20, 15], [-48, 26, 30, 14, 12], [-95, 34, 46, 18, 22],
     [-140, 30, 40, 16, 14], [-120, 70, 50, 22, 30], [-175, 48, 36, 18, 18], [-110, -40, 44, 18, 16], [-170, -36, 34, 16, 12]].forEach(([d, lat, w, dep, h]) => {
      const p = nearRoad(d, lat);
      if (!free(p.x, p.z, Math.max(w, dep) * 0.55)) return;
      building(p.x, p.z, w, dep, h, p.rot, { hs: 1.5, vs: 3.4, lit: 0.22, c: COOL });
    });
    { const p = nearRoad(8, 34); building(p.x, p.z, 16, 16, 34, p.rot, { hs: 1.4, vs: 3.4, lit: 0.25, c: COOL, beacon: true }); }

    // suburbs along the route
    for (let d = 110; d < 560 * KD; d += 17) {
      for (const side of [-1, 1]) {
        if (rand() > 0.55) continue;
        const lat = side * rr(20, 74);
        const p = nearRoad(d + rr(-5, 5), lat);
        const w = rr(8, 14), dep = rr(8, 12);
        if (!free(p.x, p.z, Math.max(w, dep) * 0.6)) continue;
        building(p.x, p.z, w, dep, rr(4, 9), p.rot, { hs: 1.3, vs: 3, lit: 0.3, c: WARM });
      }
    }

    // the city (where things get made)
    const cityA = 580 * KD, cityB = 905 * KD, cityPeak = 735 * KD;
    for (let d = cityA; d < cityB; d += 19) {
      const peak = 24 + 74 * Math.exp(-(((d - cityPeak) / 140) ** 2));
      for (const side of [-1, 1]) {
        const rows = isMobile ? [[22, 34], [50, 80]] : [[22, 34], [50, 80], [96, 140]];
        rows.forEach(([a, b], ri) => {
          if (rand() > 0.84 - ri * 0.08) return;
          const p = nearRoad(d + rr(-4, 4), side * rr(a, b));
          const w = rr(12, 22), dep = rr(12, 20);
          if (!free(p.x, p.z, Math.max(w, dep) * 0.58)) return;
          const h = Math.max(12, peak * rr(0.45, 1.08) * (1 - ri * 0.12));
          building(p.x, p.z, w, dep, h, p.rot, { hs: 2.2, vs: 3.6, lit: 0.2, c: COOL, beacon: h > 58 });
        });
      }
    }

    // ridge houses
    for (let d = 930 * KD; d < D - 160; d += 26) {
      for (const side of [-1, 1]) {
        if (rand() > 0.28) continue;
        const p = nearRoad(d, side * rr(24, 80));
        const w = rr(8, 13), dep = rr(8, 11);
        if (!free(p.x, p.z, w * 0.6)) continue;
        building(p.x, p.z, w, dep, rr(4, 8), p.rot, { hs: 1.3, vs: 3, lit: 0.3, c: WARM });
      }
    }

    // radio masts on the ridge (blinking tops)
    [[980, 70], [1060, -90], [1150, 110]].forEach(([d, lat]) => {
      const p = nearRoad(d * KD, lat);
      const b = terrainH(p.x, p.z);
      for (let y = 0; y < 42; y += 0.6) pt(p.x, b + y, p.z, 0.5, 0.55, 0.65, 0.18, 0);
      pt(p.x, b + 43, p.z, 1, 0.05, 0.04, 1.2, 2);
    });

    // trees
    for (let d = -s0 + 10; d < D + 20; d += 7) {
      const inCity = d > cityA + 30 && d < cityB - 30;
      for (const side of [-1, 1]) {
        if (rand() > (inCity ? 0.1 : 0.42)) continue;
        const p = nearRoad(d + rr(-3, 3), side * rr(11.5, 48));
        const rad = rr(1.5, 2.7);
        if (!free(p.x, p.z, rad)) continue;
        const b = terrainH(p.x, p.z);
        const cy = b + 2.6 + rad * 0.7;
        const n = Math.round((34 + rad * 8) * Q);
        for (let i = 0; i < n; i++) {
          const u = rand() * 2 - 1, a = rand() * Math.PI * 2, k = Math.sqrt(1 - u * u), r = rad * (0.82 + rand() * 0.18);
          pt(p.x + Math.cos(a) * k * r, cy + u * r * 1.15, p.z + Math.sin(a) * k * r, 0.08, 0.42 + rand() * 0.12, 0.3, 0.17, 0);
        }
        for (let y = 0; y < 2.8; y += 0.5) pt(p.x, b + y, p.z, 0.25, 0.3, 0.32, 0.15, 0);
      }
    }

    // street lamps
    const lampSpots = [];
    for (let d = -s0 + 8; d < D + 30; d += 32) {
      for (const side of [-1, 1]) {
        const p = nearRoad(d, side * 9.3);
        pathAt(s0 + d, tmp, tmp2, tmp3);
        const b = tmp.y;
        for (let y = 0; y < 7.2; y += 0.4) pt(p.x, b + y, p.z, 0.3, 0.38, 0.48, 0.14, 0);
        const hx = p.x - tmp3.x * side * 1.3, hz = p.z - tmp3.z * side * 1.3;
        for (let k = 1; k < 4; k++) pt(lerp(p.x, hx, k / 3), b + 7.2, lerp(p.z, hz, k / 3), 0.3, 0.38, 0.48, 0.14, 0);
        pt(hx, b + 7.0, hz, 1.0, 0.66, 0.3, 1.1, 1);
        lampSpots.push([hx, b, hz]);
      }
    }

    const pointCount = P.length / 3;
    NM.emit("world-progress", { msg: "build lidar point cloud", extra: pointCount.toLocaleString("en-US") + " pts" });
    const ptsHud = document.getElementById("ptsHud");
    if (ptsHud) ptsHud.textContent = pointCount >= 1000 ? Math.round(pointCount / 1000) + "k" : pointCount;

    const cloudGeo = new THREE.BufferGeometry();
    cloudGeo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    cloudGeo.setAttribute("color", new THREE.Float32BufferAttribute(CC, 3));
    cloudGeo.setAttribute("aData", new THREE.Float32BufferAttribute(DD, 2));
    cloudGeo.computeBoundingSphere();

    const U = {
      uTime: { value: 0 },
      uScale: { value: 600 },
      uCar: { value: new V3() },
      uCarDir: { value: new V3(0, 0, -1) },
      uPerc: { value: 0 },
      uDay: { value: 0 },
      uRevealR: { value: reduceMotion ? 99999 : 0 },
      uLidarSpeed: { value: 36 },
      uLidarSpacing: { value: 48 },
      uLidarAmp: { value: reduceMotion ? 0 : 1 },
      uFogDensity: { value: PAL.night.fogDensity },
      uFogColor: { value: col(PAL.night.fog) },
      uRingDay: { value: col(0x00739e) },
      uInkDay: { value: col(0x22303c) },
    };

    const cloudMat = new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uScale, uPerc, uRevealR, uLidarSpeed, uLidarSpacing, uLidarAmp, uFogDensity;
        uniform vec3 uCar;
        attribute vec3 color;
        attribute vec2 aData;
        varying vec3 vCol;
        varying float vA;
        varying float vRing;
        ${GLSL_TURBO}
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec4 mv = viewMatrix * w;
          float depth = max(0.1, -mv.z);
          float dist = length(w.xz - uCar.xz);
          float ph = mod(dist - uTime * uLidarSpeed, uLidarSpacing);
          float since = uLidarSpacing - ph;
          float ring = (exp(-since * 0.07) + smoothstep(2.0, 0.0, since) * 2.2) * exp(-dist * 0.0048) * uLidarAmp;
          float base = 0.42 + 0.95 * exp(-dist * 0.011) + (1.0 - uLidarAmp) * 0.35;
          float emis = step(0.5, aData.y);
          float blink = aData.y > 1.5 ? step(0.45, fract(uTime * 0.6 + position.x * 0.0131)) : 1.0;
          float b = mix(base + ring, 1.6 + ring * 0.3, emis) * blink;
          vec3 c = mix(color, turbo(1.0 - dist / 260.0), uPerc * (1.0 - emis * 0.6));
          float rv = 1.0 - smoothstep(uRevealR - 30.0, uRevealR, dist);
          b += smoothstep(uRevealR - 34.0, uRevealR - 2.0, dist) * rv * 2.4;
          float fog = 1.0 - exp(-pow(uFogDensity * depth, 2.0));
          float size = aData.x * uScale / depth;
          gl_PointSize = clamp(size, 1.0, 26.0 + emis * 40.0);
          vA = b * rv * (1.0 - fog) * clamp(size, 0.25, 1.0) * smoothstep(1.5, 7.0, depth);
          vRing = clamp(ring * 0.8, 0.0, 1.0);
          vCol = c;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uDay;
        uniform vec3 uRingDay, uInkDay;
        varying vec3 vCol;
        varying float vA;
        varying float vRing;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          float d = length(q);
          if (d > 0.5) discard;
          float soft = smoothstep(0.5, 0.0, d);
          float core = smoothstep(0.5, 0.18, d);
          vec3 night = vCol * vA * (core * 0.7 + soft * 0.55);
          vec3 dayCol = mix(uInkDay, vCol * 0.45, 0.25);
          dayCol = mix(dayCol, uRingDay, vRing);
          float dayA = clamp(vA * 0.7, 0.0, 0.85) * core;
          gl_FragColor = mix(vec4(night, 1.0), vec4(dayCol, dayA), uDay);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const cloud = new THREE.Points(cloudGeo, cloudMat);
    cloud.frustumCulled = false;
    cloud.renderOrder = 2;
    scene.add(cloud);

    // building outlines: thin lines that also flare when a LiDAR ring passes
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(EDGES, 3));
    const edgeMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: U.uTime, uCar: U.uCar, uLidarSpeed: U.uLidarSpeed, uLidarSpacing: U.uLidarSpacing, uLidarAmp: U.uLidarAmp,
        uFogDensity: U.uFogDensity, uPerc: U.uPerc, uDay: U.uDay, uRevealR: U.uRevealR, uInkDay: U.uInkDay,
        uColor: { value: new THREE.Color(0x5fb4ff) },
      },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime, uLidarSpeed, uLidarSpacing, uLidarAmp, uFogDensity, uRevealR;
        uniform vec3 uCar;
        varying float vA; varying float vDist;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec4 mv = viewMatrix * w;
          float dist = length(w.xz - uCar.xz);
          float ph = mod(dist - uTime * uLidarSpeed, uLidarSpacing);
          float since = uLidarSpacing - ph;
          float ring = (exp(-since * 0.07) + smoothstep(2.0, 0.0, since) * 2.0) * exp(-dist * 0.0045) * uLidarAmp;
          float fog = 1.0 - exp(-pow(uFogDensity * -mv.z, 2.0));
          float rv = 1.0 - smoothstep(uRevealR - 30.0, uRevealR, dist);
          vA = (0.3 + ring * 0.7 + (1.0 - uLidarAmp) * 0.2) * (1.0 - fog) * rv;
          vDist = dist;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor, uInkDay; uniform float uDay, uPerc;
        varying float vA; varying float vDist;
        ${GLSL_TURBO}
        void main() {
          vec3 c = mix(uColor, turbo(1.0 - vDist / 260.0), uPerc);
          gl_FragColor = mix(vec4(c * vA, 1.0), vec4(uInkDay, clamp(vA, 0.0, 1.0) * 0.55), uDay);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
    edgeLines.frustumCulled = false;
    edgeLines.renderOrder = 2;
    scene.add(edgeLines);

    /* ---------- far mountains (silhouette ring) ---------- */
    (function mountains() {
      const mp = [], mc = [], md = [];
      const cx = 0, cz = -620;
      const N = Math.round(9000 * Q);
      for (let i = 0; i < N; i++) {
        const a = rand() * Math.PI * 2;
        const r = 1050 + rand() * 160;
        const ridge = 70 + 150 * fbm(Math.cos(a) * 3 + 7, Math.sin(a) * 3 - 2) ** 1.6;
        const y = rand() ** 0.7 * ridge;
        mp.push(cx + Math.cos(a) * r, y - 10, cz + Math.sin(a) * r);
        const k = y / ridge;
        mc.push(0.1 + k * 0.2, 0.2 + k * 0.32, 0.34 + k * 0.4);
        md.push(1.6, 0);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(mp, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(mc, 3));
      g.setAttribute("aData", new THREE.Float32BufferAttribute(md, 2));
      const m = new THREE.ShaderMaterial({
        uniforms: { uScale: U.uScale, uDay: U.uDay, uInkDay: U.uInkDay, uPerc: U.uPerc },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform float uScale;
          attribute vec3 color; attribute vec2 aData;
          varying vec3 vCol; varying float vA;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            float depth = max(1.0, -mv.z);
            float size = aData.x * uScale / depth;
            gl_PointSize = clamp(size, 1.0, 6.0);
            vA = 0.5 * clamp(size, 0.3, 1.0);
            vCol = color;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uDay; uniform vec3 uInkDay;
          varying vec3 vCol; varying float vA;
          void main() {
            vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard;
            float a = smoothstep(0.5, 0.1, d);
            gl_FragColor = mix(vec4(vCol * vA * a, 1.0), vec4(mix(uInkDay, vec3(0.5, 0.58, 0.66), 0.55), vA * a * 0.5), uDay);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const pts = new THREE.Points(g, m);
      pts.frustumCulled = false;
      pts.renderOrder = 1;
      scene.add(pts);
      mountainsMat = m;
    })();
    var mountainsMat;

    /* ---------- sky ---------- */
    const skyU = {
      uTop: { value: col(PAL.night.skyTop) }, uMid: { value: col(PAL.night.skyMid) },
      uHorizon: { value: col(PAL.night.horizon) }, uGlow: { value: col(PAL.night.glow) },
      uMoonDir: { value: new V3(...PAL.night.moonDir).normalize() }, uMoon: { value: col(PAL.night.moon) },
      uDay: U.uDay,
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(2400, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
        vertexShader: /* glsl */ `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop, uMid, uHorizon, uGlow, uMoonDir, uMoon; uniform float uDay;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = d.y;
            vec3 c = mix(uHorizon, uMid, smoothstep(-0.02, 0.2, h));
            c = mix(c, uTop, smoothstep(0.18, 0.75, h));
            c += uGlow * exp(-abs(h - 0.01) * 16.0) * 0.55;
            c = mix(c, uHorizon * 0.7, smoothstep(0.0, -0.3, h));
            float m = max(dot(d, normalize(uMoonDir)), 0.0);
            float disc = smoothstep(0.99955, 0.99975, m);
            c += uMoon * (disc * mix(2.4, 1.6, uDay) + pow(m, 120.0) * 0.35 + pow(m, 8.0) * mix(0.05, 0.25, uDay));
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
    );
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    scene.add(sky);

    // stars
    const starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uDay: U.uDay },
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        uniform float uTime; attribute float aS; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aS; vA = 0.55 + 0.45 * sin(uTime * (1.0 + aS) + position.x); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `
        uniform float uDay; varying float vA;
        void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA * (1.0 - uDay); gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * a, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const stars = (() => {
      const n = Math.round(2400 * (isMobile ? 0.6 : 1));
      const sp = new Float32Array(n * 3), ss = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const u = 0.05 + rand() * 0.95, a = rand() * Math.PI * 2, k = Math.sqrt(1 - u * u);
        sp[i * 3] = Math.cos(a) * k * 2200; sp[i * 3 + 1] = u * 2200; sp[i * 3 + 2] = Math.sin(a) * k * 2200;
        ss[i] = (rand() ** 3) * 2.2 + 0.8;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(sp, 3));
      g.setAttribute("aS", new THREE.BufferAttribute(ss, 1));
      const p = new THREE.Points(g, starMat);
      p.renderOrder = -9;
      p.frustumCulled = false;
      scene.add(p);
      return p;
    })();

    /* =========================================================
       ROAD
       ========================================================= */
    const roadU = {
      uTime: U.uTime, uDay: U.uDay, uPerc: U.uPerc, uCar: U.uCar, uCarDir: U.uCarDir,
      uLidarSpeed: U.uLidarSpeed, uLidarSpacing: U.uLidarSpacing, uLidarAmp: U.uLidarAmp,
      uFogDensity: U.uFogDensity, uFogColor: U.uFogColor,
      uStartS: { value: s0 + 3.2 },
      uAsphalt: { value: col(PAL.night.asphalt) }, uEdge: { value: col(PAL.night.edge) },
      uCenter: { value: col(PAL.night.center) }, uDash: { value: col(PAL.night.dash) },
      uLime: { value: col(PAL.night.lime) }, uCyan: { value: col(PAL.night.cyan) },
      uEdgeBoost: { value: PAL.night.edgeBoost },
    };
    const road = (() => {
      const half = 8;
      const step = 2;
      const n = Math.ceil(L / step);
      const pos = new Float32Array((n + 1) * 2 * 3), uv = new Float32Array((n + 1) * 2 * 2), idx = [];
      const p = new V3(), f = new V3(), r = new V3();
      for (let i = 0; i <= n; i++) {
        const s = Math.min(L, i * step);
        pathAt(s, p, f, r);
        const y = p.y + 0.02;
        pos.set([p.x - r.x * half, y, p.z - r.z * half, p.x + r.x * half, y, p.z + r.z * half], i * 6);
        uv.set([s, 0, s, 1], i * 4);
        if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.ShaderMaterial({
        uniforms: roadU,
        vertexShader: /* glsl */ `
          varying vec2 vUv; varying vec3 vW; varying float vDepth;
          void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: /* glsl */ `
          uniform float uTime, uDay, uPerc, uStartS, uLidarSpeed, uLidarSpacing, uLidarAmp, uFogDensity, uEdgeBoost;
          uniform vec3 uCar, uCarDir, uAsphalt, uEdge, uCenter, uDash, uLime, uCyan, uFogColor;
          varying vec2 vUv; varying vec3 vW; varying float vDepth;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float band(float x, float c, float w){ float aa = fwidth(x) * 1.25 + 0.001; return 1.0 - smoothstep(w - aa, w + aa, abs(x - c)); }
          void main(){
            float s = vUv.x;
            float x = (vUv.y - 0.5) * 16.0;
            float ax = abs(x);
            vec3 c = uAsphalt * (0.82 + 0.36 * hash(floor(vW.xz * 5.0)));
            float edge = band(ax, 7.35, 0.1);
            float halo = exp(-abs(ax - 7.35) * 2.2) * (1.0 - uDay);
            float center = band(ax, 0.2, 0.065);
            float dash = band(ax, 3.68, 0.075) * step(mod(s, 9.0), 3.0);
            c = mix(c, uEdge * uEdgeBoost, edge);
            c += uEdge * halo * 0.16;
            c = mix(c, uCenter, center * 0.85);
            c = mix(c, uDash, dash * 0.7);
            // start line + chevrons on the ego side
            float startL = band(s, uStartS, 0.12) * step(x, -0.35) * step(-7.25, x);
            float chev = band(fract((s - uStartS + abs(x + 1.95) * 0.6) / 3.0), 0.5, 0.045) * step(s, uStartS - 1.0) * step(uStartS - 13.0, s) * step(abs(x + 1.95), 1.25);
            c = mix(c, uLime * 0.8, startL * 0.7 + chev * 0.3);
            vec2 rel = vW.xz - uCar.xz;
            vec2 fw = normalize(uCarDir.xz);
            float f = dot(rel, fw);
            float l = dot(rel, vec2(-fw.y, fw.x));
            float pool = smoothstep(1.5, 7.0, f) * exp(-pow(f / 32.0, 2.0)) * exp(-pow(l / (1.5 + f * 0.2), 2.0));
            c += vec3(1.0, 0.95, 0.84) * pool * 0.36 * (1.0 - uDay);
            float ug = exp(-(f * f * 0.16 + l * l * 0.8));
            c += uLime * ug * 0.12 * (1.0 - uDay);
            float dist = length(rel);
            float ph = mod(dist - uTime * uLidarSpeed, uLidarSpacing);
            float since = uLidarSpacing - ph;
            c += uCyan * smoothstep(1.2, 0.0, since) * exp(-dist * 0.011) * 0.6 * uLidarAmp;
            // perception: ego-lane detection
            float ahead = smoothstep(2.0, 7.0, f) * (1.0 - smoothstep(32.0, 62.0, f));
            float inLane = step(-3.6, x) * step(x, -0.3);
            c = mix(c, uLime, inLane * ahead * uPerc * (0.16 + 0.06 * sin(f * 0.8 - uTime * 6.0)));
            float laneEdges = (band(x, -3.68, 0.09) + band(x, -0.2, 0.09)) * ahead * uPerc;
            c = mix(c, uLime * uEdgeBoost, laneEdges);
            float fog = 1.0 - exp(-pow(uFogDensity * vDepth, 2.0));
            c = mix(c, uFogColor, fog);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.renderOrder = 0;
      scene.add(mesh);
      return mesh;
    })();
    NM.emit("world-progress", { msg: "lay road", extra: (L / 1000).toFixed(2) + " km" });

    /* =========================================================
       LIGHTING + ENVIRONMENT (neon studio reflections for the car)
       ========================================================= */
    const hemi = new THREE.HemisphereLight(0x6f8fb3, 0x0a0d12, 0.7);
    scene.add(hemi);
    const moon = new THREE.DirectionalLight(0xbcd4ff, 1.1);
    moon.position.set(-60, 80, 40);
    scene.add(moon);
    const pmrem = new THREE.PMREMGenerator(renderer);
    function envScene(day) {
      const es = new THREE.Scene();
      es.background = new THREE.Color(day ? 0xd9dfe4 : 0x020306);
      const panel = (hex, k, w, h, x, y, z) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide }));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        es.add(m);
      };
      if (day) {
        panel(0xffffff, 2.2, 30, 14, 0, 18, 0);
        panel(0xfff1d6, 1.6, 30, 6, 0, 3, -16);
        panel(0xbfd4e6, 1.2, 30, 8, 0, 4, 16);
        panel(0x9aa3ab, 0.6, 40, 40, 0, -12, 0);
      } else {
        panel(0xc6ff3d, 3.2, 22, 1.4, 0, 7, -12);
        panel(0x3de0ff, 3.0, 1.4, 16, -13, 4, 2);
        panel(0xffffff, 1.4, 16, 9, 0, 15, 2);
        panel(0xff9f1c, 2.2, 20, 1.1, 10, 1.5, 8);
        panel(0xff5c8a, 1.8, 1.2, 12, 13, 5, -6);
        panel(0x3de0ff, 1.2, 26, 1, 0, 2, 14);
      }
      return es;
    }
    const envNight = pmrem.fromScene(envScene(false), 0.04).texture;
    const envDay = pmrem.fromScene(envScene(true), 0.04).texture;
    scene.environment = envNight;

    /* =========================================================
       THE CAR (built from code: extruded profile + glass cabin)
       ========================================================= */
    const smoothGeo = (g) => (A.BGU && A.BGU.toCreasedNormals ? A.BGU.toCreasedNormals(g, Math.PI / 3.2) : g);
    const glow = (hex, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });

    const car = new THREE.Group();
    const body = new THREE.Group();
    car.add(body);
    // metallic pearl paint: metal flake base + glossy clearcoat + a faint iridescent sheen
    const paint = new THREE.MeshPhysicalMaterial({ color: 0xd9dee3, metalness: 0.62, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, sheen: 0.4, sheenColor: new THREE.Color(0x9fd8ff), sheenRoughness: 0.4, envMapIntensity: 1.45 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x05070a, metalness: 0.85, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.7 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x0b0d10, metalness: 0.3, roughness: 0.6 });
    {
      const s = new THREE.Shape();
      s.moveTo(-2.28, 0.36);
      s.lineTo(-1.9, 0.36);
      s.absarc(-1.42, 0.38, 0.47, Math.PI, 0, true);
      s.lineTo(0.94, 0.36);
      s.absarc(1.42, 0.38, 0.47, Math.PI, 0, true);
      s.lineTo(2.2, 0.36);
      s.quadraticCurveTo(2.37, 0.42, 2.35, 0.62);
      s.lineTo(2.24, 0.76);
      s.quadraticCurveTo(1.7, 0.93, 1.06, 0.98);
      s.lineTo(-1.9, 1.01);
      s.quadraticCurveTo(-2.25, 0.99, -2.31, 0.82);
      s.lineTo(-2.28, 0.36);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1.72, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 5, curveSegments: 28, steps: 1 });
      g.translate(0, 0, -0.86);
      body.add(new THREE.Mesh(smoothGeo(g), paint));

      const c = new THREE.Shape();
      c.moveTo(1.14, 0.95);
      c.quadraticCurveTo(0.62, 1.37, 0.16, 1.43);
      c.lineTo(-0.86, 1.44);
      c.quadraticCurveTo(-1.52, 1.38, -1.98, 0.99);
      c.lineTo(1.14, 0.95);
      const cg = new THREE.ExtrudeGeometry(c, { depth: 1.42, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 4, curveSegments: 24, steps: 1 });
      cg.translate(0, 0, -0.71);
      body.add(new THREE.Mesh(smoothGeo(cg), glass));

      // side skirts + diffuser
      const sk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.96), trim);
      sk.position.set(0, 0.36, 0);
      body.add(sk);
      // lights (the bevel pushes the skin ~8 cm past the profile, so lights sit just outside it)
      const dl = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.025, 1.5), glow(0xc6ff3d, 2.2));
      dl.position.set(2.43, 0.63, 0);
      body.add(dl);
      [-0.6, 0.6].forEach((z) => {
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.4), glow(0xffffff, 3.0));
        h.position.set(2.39, 0.69, z);
        h.rotation.z = -0.5;
        body.add(h);
      });
      // LiDAR puck + camera bar
      const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.13, 28), trim);
      puck.position.set(-0.22, 1.56, 0);
      body.add(puck);
      const camBar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.5), trim);
      camBar.position.set(0.55, 1.4, 0);
      body.add(camBar);

      // ---- realism details ----
      const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 1, roughness: 0.12, envMapIntensity: 1.6 });
      const seamM = new THREE.MeshBasicMaterial({ color: 0x050608 });
      const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); body.add(m); return m; };
      [-1, 1].forEach((sd) => {
        const zS = sd * 0.963;
        // chrome beltline trim under the side glass
        add(new THREE.BoxGeometry(3.0, 0.022, 0.02), chrome, -0.42, 0.985, sd * 0.8);
        // door seams + handles
        [0.28, -0.98, -1.86].forEach((x) => add(new THREE.BoxGeometry(0.012, 0.56, 0.01), seamM, x, 0.66, zS));
        [-0.15, -1.38].forEach((x) => add(new THREE.BoxGeometry(0.2, 0.035, 0.03), chrome, x, 0.86, zS + sd * 0.008));
        // side mirror on a stalk
        add(new THREE.BoxGeometry(0.08, 0.04, 0.12), trim, 0.95, 1.0, sd * 0.98);
        const mir = add(new THREE.SphereGeometry(0.1, 16, 12), paint, 0.92, 1.05, sd * 1.1);
        mir.scale.set(0.9, 0.62, 1.15);
        add(new THREE.BoxGeometry(0.02, 0.02, 0.1), glow(0xffa51f, 2.0), 0.97, 1.03, sd * 1.12);
        // lower body cladding
        add(new THREE.BoxGeometry(1.86, 0.1, 0.02), trim, 0, 0.42, zS + sd * 0.006);
      });
      // front grille / intake + rear diffuser
      add(new THREE.BoxGeometry(0.04, 0.16, 1.2), trim, 2.38, 0.47, 0);
      add(new THREE.BoxGeometry(0.03, 0.012, 1.1), chrome, 2.4, 0.56, 0);
      add(new THREE.BoxGeometry(0.06, 0.12, 1.5), trim, -2.37, 0.42, 0);
      [-0.3, 0, 0.3].forEach((z) => add(new THREE.BoxGeometry(0.1, 0.1, 0.02), trim, -2.33, 0.4, z));

      // number plates: PROJECT NAVYA
      const pc = document.createElement("canvas");
      pc.width = 512; pc.height = 128;
      const pg = pc.getContext("2d");
      const drawPlate = () => {
        pg.fillStyle = "#f4f4ee"; roundRect(pg, 0, 0, 512, 128, 14); pg.fill();
        pg.lineWidth = 6; pg.strokeStyle = "#111"; roundRect(pg, 5, 5, 502, 118, 11); pg.stroke();
        pg.fillStyle = "#1d3fa8"; pg.fillRect(10, 10, 54, 108);
        pg.fillStyle = "#fff"; pg.font = '700 22px "JetBrains Mono", monospace'; pg.textAlign = "center"; pg.fillText("IND", 37, 104);
        pg.fillStyle = "#c6ff3d"; pg.beginPath(); pg.arc(37, 46, 14, 0, Math.PI * 2); pg.fill();
        pg.fillStyle = "#0d0f12"; fitFont(pg, "PROJECT NAVYA", 420, 800, 58, '"Bricolage Grotesque", system-ui, sans-serif');
        pg.textAlign = "center"; pg.textBaseline = "middle"; pg.fillText("PROJECT NAVYA", 290, 68);
        pg.textAlign = "left"; pg.textBaseline = "alphabetic";
        plateTex.needsUpdate = true;
      };
      const plateTex = new THREE.CanvasTexture(pc);
      plateTex.colorSpace = THREE.SRGBColorSpace;
      plateTex.anisotropy = 8;
      drawPlate();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawPlate);
      const plateMat = new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: false, color: new THREE.Color(0.95, 0.95, 0.95) });
      const plateG = new THREE.PlaneGeometry(0.52, 0.13);
      add(plateG, plateMat, -2.42, 0.56, 0, 0, -Math.PI / 2, 0);
      add(plateG, plateMat, 2.43, 0.33, 0, 0, Math.PI / 2, -0.12);
      add(new THREE.BoxGeometry(0.02, 0.15, 0.56), trim, -2.398, 0.56, 0);
    }
    const tailMat = glow(0xff0a14, 1.2);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 1.8), tailMat);
    tail.position.set(-2.405, 0.8, 0);
    body.add(tail);
    [-0.78, 0.78].forEach((z) => {
      const t2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.14), tailMat);
      t2.position.set(-2.4, 0.78, z);
      body.add(t2);
    });
    const lidarRing = new THREE.Mesh(new THREE.TorusGeometry(0.175, 0.016, 8, 40), glow(0x3de0ff, 2.6));
    lidarRing.rotation.x = Math.PI / 2;
    lidarRing.position.set(-0.22, 1.6, 0);
    body.add(lidarRing);

    // wheels
    const wheels = [];
    {
      const tire = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.9, metalness: 0.05 });
      const rim = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.18, metalness: 1, envMapIntensity: 1.5 });
      const hub = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.5, metalness: 0.6 });
      // rounded tyre: a fat torus around a tread band
      const tg = new THREE.TorusGeometry(0.29, 0.075, 16, 40);
      const tread = new THREE.CylinderGeometry(0.36, 0.36, 0.17, 40, 1, true); tread.rotateX(Math.PI / 2);
      const dg = new THREE.CylinderGeometry(0.22, 0.22, 0.24, 28); dg.rotateX(Math.PI / 2);
      const sg = new THREE.BoxGeometry(0.24, 0.035, 0.03);
      const capG = new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16); capG.rotateX(Math.PI / 2);
      const calG = new THREE.BoxGeometry(0.14, 0.09, 0.05);
      const calM = new THREE.MeshStandardMaterial({ color: 0xc6ff3d, roughness: 0.35, metalness: 0.2, emissive: 0x2a3a00 });
      const ringG = new THREE.TorusGeometry(0.255, 0.008, 6, 48);
      const ringM = glow(0xc6ff3d, 0.9);
      [[1.42, 0.86], [1.42, -0.86], [-1.42, 0.86], [-1.42, -0.86]].forEach(([x, z]) => {
        const holder = new THREE.Group();
        holder.position.set(x, 0.36, z);
        const out = z > 0 ? 1 : -1;
        // brake disc + caliper stay still while the wheel spins
        holder.add(new THREE.Mesh(dg, hub));
        const cal = new THREE.Mesh(calG, calM); cal.position.set(0.12, 0.13, out * 0.07); holder.add(cal);
        const w = new THREE.Group();
        const t1 = new THREE.Mesh(tg, tire); w.add(t1);
        w.add(new THREE.Mesh(tread, tire));
        for (let k = 0; k < 10; k++) {
          const sp = new THREE.Mesh(sg, rim);
          const a = (k / 10) * Math.PI * 2;
          sp.position.set(Math.cos(a) * 0.13, Math.sin(a) * 0.13, out * 0.1);
          sp.rotation.z = a;
          w.add(sp);
        }
        const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.022, 10, 40), rim); rimRing.position.z = out * 0.1; w.add(rimRing);
        const cap = new THREE.Mesh(capG, rim); cap.position.z = out * 0.11; w.add(cap);
        const ring = new THREE.Mesh(ringG, ringM); ring.position.z = out * 0.125; w.add(ring);
        holder.add(w);
        car.add(holder);
        wheels.push(w);
      });
    }

    // light cones from the headlights
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uO: { value: 0.2 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform float uO; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 1.5); float a = pow(vY, 2.2) * uO * (0.35 + f); gl_FragColor = vec4(vec3(1.0, 0.96, 0.86) * a, 1.0); }`,
    });
    [-0.62, 0.62].forEach((z) => {
      const cg = new THREE.ConeGeometry(2.6, 18, 28, 1, true);
      cg.translate(0, -9, 0);
      const cone = new THREE.Mesh(cg, beamMat);
      cone.rotation.z = Math.PI / 2 - 0.06;
      cone.position.set(2.4, 0.69, z);
      body.add(cone);
    });

    // underglow + contact shadow
    function radialTex(stops) {
      const c = document.createElement("canvas"); c.width = c.height = 128;
      const g = c.getContext("2d");
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      stops.forEach(([o, s]) => gr.addColorStop(o, s));
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }
    const glowTex = radialTex([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,.45)"], [1, "rgba(255,255,255,0)"]]);
    const shadowTex = radialTex([[0, "rgba(0,0,0,.85)"], [0.55, "rgba(0,0,0,.45)"], [1, "rgba(0,0,0,0)"]]);
    const underMat = new THREE.MeshBasicMaterial({ map: glowTex, color: new THREE.Color(0xc6ff3d).multiplyScalar(1.1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const under = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.9), underMat);
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.03;
    car.add(under);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.8), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    car.add(shadow);
    scene.add(car);

    /* ---------- sensor visualisations (Sensor Fusion section) ---------- */
    const sensors = {};
    {
      const addMat = (hex, o = 0) => new THREE.LineBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(1.6), transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      // CAM frustum
      const cam = new THREE.Group();
      const apex = new V3(1.0, 1.4, 0);
      const fc = [[24, 4.6, 12], [24, 4.6, -12], [24, -1.2, -12], [24, -1.2, 12]].map(([x, y, z]) => new V3(x, y, z));
      const lp = [];
      fc.forEach((c, i) => { lp.push(apex.x, apex.y, apex.z, c.x, c.y, c.z); const n = fc[(i + 1) % 4]; lp.push(c.x, c.y, c.z, n.x, n.y, n.z); });
      const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
      const camLineMat = addMat(0xc6ff3d);
      cam.add(new THREE.LineSegments(lg, camLineMat));
      const scanG = new THREE.BufferGeometry();
      scanG.setAttribute("position", new THREE.Float32BufferAttribute([0, 1, 1, 0, 1, -1, 0, -1, -1, 0, -1, 1, 0, 1, 1], 3));
      const scanLine = new THREE.Line(scanG, addMat(0xc6ff3d));
      cam.add(scanLine);
      const fillG = new THREE.BufferGeometry();
      const fp = [];
      fc.forEach((c, i) => { const n = fc[(i + 1) % 4]; fp.push(apex.x, apex.y, apex.z, c.x, c.y, c.z, n.x, n.y, n.z); });
      fillG.setAttribute("position", new THREE.Float32BufferAttribute(fp, 3));
      const camFillMat = new THREE.MeshBasicMaterial({ color: 0xc6ff3d, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false });
      cam.add(new THREE.Mesh(fillG, camFillMat));
      car.add(cam);
      sensors.cam = { group: cam, mats: [camLineMat, scanLine.material], fill: camFillMat, scan: scanLine, apex, far: fc, k: 0 };

      // LiDAR: rotating rays with a bright leading sector
      const lid = new THREE.Group();
      const rays = [], ang = [];
      const NR = 120;
      [8.5, 13, 18.5].forEach((R, ch) => {
        for (let i = 0; i < NR; i++) {
          const a = (i / NR) * Math.PI * 2;
          rays.push(-0.22, 1.6, 0, -0.22 + Math.cos(a) * R, 0.05 + ch * 0.02, Math.sin(a) * R);
          ang.push(a, a);
        }
      });
      const rg2 = new THREE.BufferGeometry();
      rg2.setAttribute("position", new THREE.Float32BufferAttribute(rays, 3));
      rg2.setAttribute("aAng", new THREE.Float32BufferAttribute(ang, 1));
      const lidMat = new THREE.ShaderMaterial({
        uniforms: { uO: { value: 0 }, uC: { value: new THREE.Color(0x3de0ff).multiplyScalar(1.6) } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        vertexShader: /* glsl */ `attribute float aAng; varying float vA; varying float vT; void main(){ vA = aAng; vT = length(position.xz) > 1.0 ? 1.0 : 0.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform float uO; uniform vec3 uC; varying float vA; varying float vT; void main(){ float sweep = exp(-mod(6.2831 - vA, 6.2831) * 1.6); gl_FragColor = vec4(uC * uO * (0.08 + sweep) * (0.35 + vT * 0.65), 1.0); }`,
      });
      lid.add(new THREE.LineSegments(rg2, lidMat));
      const ringMats = [];
      [8.5, 13, 18.5].forEach((R) => {
        const pts = [];
        for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new V3(-0.22 + Math.cos(a) * R, 0.06, Math.sin(a) * R)); }
        const m = addMat(0x3de0ff);
        lid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m));
        ringMats.push(m);
      });
      car.add(lid);
      sensors.lidar = { group: lid, mats: ringMats, shader: lidMat, k: 0 };

      // RADAR: arcs expanding forward
      const radG = new THREE.RingGeometry(2.4, 34, 64, 1, -0.62, 1.24);
      const radMat = new THREE.ShaderMaterial({
        uniforms: { uO: { value: 0 }, uTime: U.uTime, uC: { value: new THREE.Color(0xff9f1c).multiplyScalar(1.6) } },
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
        vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `uniform float uO, uTime; uniform vec3 uC; varying vec2 vP; void main(){ float r = length(vP); float w = mod(r - uTime * 13.0, 5.5); float arc = smoothstep(0.0, 0.25, w) * (1.0 - smoothstep(0.25, 0.9, w)); float a = (arc * 0.9 + 0.05) * (1.0 - smoothstep(18.0, 34.0, r)); gl_FragColor = vec4(uC * a * uO, 1.0); }`,
      });
      const rad = new THREE.Mesh(radG, radMat);
      rad.rotation.x = -Math.PI / 2;
      rad.position.set(2.2, 0.08, 0);
      const radGroup = new THREE.Group();
      radGroup.add(rad);
      const rad2 = new THREE.Mesh(new THREE.RingGeometry(2.0, 14, 48, 1, Math.PI - 0.5, 1.0), radMat);
      rad2.rotation.x = -Math.PI / 2;
      rad2.position.set(-2.2, 0.08, 0);
      radGroup.add(rad2);
      car.add(radGroup);
      sensors.radar = { group: radGroup, shader: radMat, k: 0 };

      // IMU: gimbal rings + axes
      const imu = new THREE.Group();
      imu.position.set(-0.2, 2.75, 0);
      const imuMats = [];
      const gim = [];
      for (let i = 0; i < 3; i++) {
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5c8a).multiplyScalar(1.7), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const t = new THREE.Mesh(new THREE.TorusGeometry(0.75 + i * 0.16, 0.018, 8, 72), m);
        imu.add(t);
        gim.push(t);
        imuMats.push(m);
      }
      const axG = new THREE.BufferGeometry();
      axG.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1.6, 0, 0, 0, 0, 0, 0, 1.6, 0, 0, 0, 0, 0, 0, 1.6], 3));
      const axM = addMat(0xff5c8a);
      imu.add(new THREE.LineSegments(axG, axM));
      imuMats.push(axM);
      car.add(imu);
      sensors.imu = { group: imu, mats: imuMats, gim, k: 0 };
      Object.values(sensors).forEach((s) => { s.group.visible = false; });
    }

    /* ---------- the drone escort ---------- */
    const drone = new THREE.Group();
    const rotors = [];
    const droneLeds = [];
    {
      const dm = new THREE.MeshStandardMaterial({ color: 0x1a1f27, metalness: 0.6, roughness: 0.35 });
      drone.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.42), dm));
      const arm = new THREE.BoxGeometry(1.25, 0.05, 0.07);
      [Math.PI / 4, -Math.PI / 4].forEach((a) => { const m = new THREE.Mesh(arm, dm); m.rotation.y = a; drone.add(m); });
      const discM = new THREE.MeshBasicMaterial({ color: 0xbfd8ff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
      const discG = new THREE.CircleGeometry(0.27, 24); discG.rotateX(-Math.PI / 2);
      [[0.44, 0.44], [0.44, -0.44], [-0.44, 0.44], [-0.44, -0.44]].forEach(([x, z], i) => {
        const r = new THREE.Mesh(discG, discM);
        r.position.set(x, 0.08, z);
        drone.add(r);
        rotors.push(r);
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), glow(i < 2 ? 0x3dff8a : 0xff3030, 3));
        led.position.set(x, -0.03, z);
        drone.add(led);
        droneLeds.push(led);
      });
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 12), glow(0xa98bff, 2.5));
      eye.position.set(0.26, -0.03, 0);
      drone.add(eye);
    }
    scene.add(drone);

    /* =========================================================
       TRAFFIC (instanced) + 3D detection boxes
       ========================================================= */
    const NT = isMobile ? 5 : 8;
    const traffic = [];
    const tParts = {};
    {
      const ts = new THREE.Shape();
      ts.moveTo(-2.15, 0.3); ts.lineTo(2.1, 0.3); ts.quadraticCurveTo(2.25, 0.34, 2.24, 0.62); ts.lineTo(2.05, 0.78);
      ts.lineTo(1.1, 0.9); ts.quadraticCurveTo(0.7, 1.32, 0.3, 1.36); ts.lineTo(-0.9, 1.36); ts.quadraticCurveTo(-1.5, 1.3, -1.85, 0.95);
      ts.lineTo(-2.18, 0.86); ts.lineTo(-2.15, 0.3);
      const tg = new THREE.ExtrudeGeometry(ts, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.05, bevelSegments: 2, curveSegments: 10 });
      tg.translate(0, 0, -0.8);
      const bodyM = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.32, envMapIntensity: 1.1 });
      tParts.body = new THREE.InstancedMesh(smoothGeo(tg), bodyM, NT);
      const gl = new THREE.BoxGeometry(1.95, 0.34, 1.66);
      tParts.glass = new THREE.InstancedMesh(gl, glass, NT);
      const wg = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 14); wg.rotateX(Math.PI / 2);
      tParts.wheel = new THREE.InstancedMesh(wg, new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.9 }), NT * 4);
      tParts.tail = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.1, 0.46), glow(0xff0a14, 1.5), NT * 2);
      tParts.head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.08, 0.42), glow(0xfff6e0, 3.0), NT * 2);
      Object.values(tParts).forEach((m) => { m.frustumCulled = false; scene.add(m); });
      const paints = [0x1b2230, 0x2a2f38, 0x5a1424, 0x0f3550, 0xc9cfd6, 0x2b3a2a, 0x3b2a4a, 0x8a1f1f];
      for (let i = 0; i < NT; i++) {
        tParts.body.setColorAt(i, new THREE.Color(paints[i % paints.length]));
        const oncoming = i % 2 === 0;
        traffic.push({
          oncoming,
          lane: oncoming ? (i % 4 === 0 ? 1.95 : 5.5) : -5.5,
          s: s0 + (oncoming ? 60 + i * 45 : 70 + i * 40),
          v: oncoming ? -rr(14, 22) : rr(10, 16),
          truck: i === 3 || i === 6,
          conf: 0.86 + rand() * 0.13,
          on: true,
          m: new THREE.Matrix4(),
          pos: new V3(),
        });
      }
      tParts.body.instanceColor.needsUpdate = true;
    }
    const partLocal = {
      glass: [new THREE.Matrix4().makeTranslation(-0.32, 1.12, 0)],
      wheel: [[1.38, 0.34, 0.8], [1.38, 0.34, -0.8], [-1.38, 0.34, 0.8], [-1.38, 0.34, -0.8]].map(([x, y, z]) => new THREE.Matrix4().makeTranslation(x, y, z)),
      tail: [[-2.2, 0.76, 0.6], [-2.2, 0.76, -0.6]].map(([x, y, z]) => new THREE.Matrix4().makeTranslation(x, y, z)),
      head: [[2.24, 0.62, 0.62], [2.24, 0.62, -0.62]].map(([x, y, z]) => new THREE.Matrix4().makeTranslation(x, y, z)),
    };
    // detection boxes
    const NB = NT + 1;
    const boxPos = new Float32Array(NB * 24 * 3);
    const boxCol = new Float32Array(NB * 24 * 3);
    const boxGeo = new THREE.BufferGeometry();
    boxGeo.setAttribute("position", new THREE.BufferAttribute(boxPos, 3));
    boxGeo.setAttribute("color", new THREE.BufferAttribute(boxCol, 3));
    const boxMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const boxes = new THREE.LineSegments(boxGeo, boxMat);
    boxes.frustumCulled = false;
    boxes.renderOrder = 6;
    scene.add(boxes);
    const BOX_EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const boxCorners = Array.from({ length: 8 }, () => new V3());
    function writeBox(k, m, hx, hy, hz, cy, colr) {
      let n = 0;
      const loc = [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]];
      loc.forEach((c, i) => boxCorners[i].set(c[0], c[1] + cy, c[2]).applyMatrix4(m));
      const o = k * 72;
      BOX_EDGES.forEach(([a, b]) => {
        const A_ = boxCorners[a], B_ = boxCorners[b];
        boxPos[o + n] = A_.x; boxPos[o + n + 1] = A_.y; boxPos[o + n + 2] = A_.z;
        boxPos[o + n + 3] = B_.x; boxPos[o + n + 4] = B_.y; boxPos[o + n + 5] = B_.z;
        for (let j = 0; j < 6; j += 3) { boxCol[o + n + j] = colr.r; boxCol[o + n + j + 1] = colr.g; boxCol[o + n + j + 2] = colr.b; }
        n += 6;
      });
      return boxCorners;
    }
    function hideBox(k) { boxPos.fill(0, k * 72, k * 72 + 72); }
    NM.emit("world-progress", { msg: "spawn traffic", extra: NT + " agents" });

    /* =========================================================
       TIMELINE GANTRIES (one per stop on the route, synced with the cards)
       ========================================================= */
    const stopEls = [...document.querySelectorAll(".stop")];
    const NG = stopEls.length;
    const gantryD = stopEls.map((_, i) => lerp(122, 560, NG > 1 ? i / (NG - 1) : 0) * KD);
    const gantries = [];
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x1b2330, metalness: 0.7, roughness: 0.35, envMapIntensity: 1.2 });
    const beamColMat = (hex) => new THREE.ShaderMaterial({
      uniforms: { uC: { value: new THREE.Color(hex).multiplyScalar(1.5) }, uO: { value: 0.5 }, uDay: U.uDay },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: /* glsl */ `varying float vY; varying float vD; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform vec3 uC; uniform float uO, uDay; varying float vY; varying float vD; void main(){ float a = pow(1.0 - vY, 2.4) * uO * (1.0 - uDay * 0.7) * smoothstep(30.0, 140.0, vD); gl_FragColor = vec4(uC * a, 1.0); }`,
    });
    const signs = [];
    function drawSign(st) {
      const g = st.ctx, w = st.cv.width, h = st.cv.height;
      const accent = st.accent;
      g.clearRect(0, 0, w, h);
      g.fillStyle = "rgba(5,8,13,0.9)";
      roundRect(g, 6, 6, w - 12, h - 12, 22); g.fill();
      g.lineWidth = 6; g.strokeStyle = accent;
      roundRect(g, 6, 6, w - 12, h - 12, 22); g.stroke();
      g.fillStyle = accent;
      [[20, 20, 1, 1], [w - 20, 20, -1, 1], [20, h - 20, 1, -1], [w - 20, h - 20, -1, -1]].forEach(([x, y, sx, sy]) => { g.fillRect(x, y, 34 * sx, 6 * sy); g.fillRect(x, y, 6 * sx, 34 * sy); });
      const mono = '"JetBrains Mono", ui-monospace, monospace';
      const disp = '"Bricolage Grotesque", system-ui, sans-serif';
      if (st.arch) {
        g.font = `700 50px ${mono}`; g.fillStyle = accent; g.textBaseline = "alphabetic";
        g.fillText(st.date, 52, 92);
        g.font = `600 28px ${mono}`; g.fillStyle = "rgba(238,242,234,0.55)"; g.textAlign = "right";
        g.fillText(st.label, w - 52, 88); g.textAlign = "left";
        fitFont(g, st.title, w - 104, 800, 74, disp);
        g.fillStyle = "#eef2ea";
        g.fillText(st.title, 52, 196);
      } else {
        g.font = `700 32px ${mono}`; g.fillStyle = accent; g.fillText(st.label, 48, 84);
        g.font = `700 64px ${mono}`; g.fillStyle = "#eef2ea"; g.fillText(st.date, 48, 168);
        g.font = `800 52px ${disp}`; g.fillStyle = "#eef2ea";
        wrap(g, st.title, w - 96).slice(0, 4).forEach((ln, i) => g.fillText(ln, 48, 250 + i * 62));
      }
      st.tex.needsUpdate = true;
    }
    stopEls.forEach((el, i) => {
      const kind = el.dataset.kind || "role";
      const arch = kind !== "milestone";
      const isNow = el.classList.contains("stop--now");
      const accent = isNow ? "#f2b100" : kind === "milestone" ? "#ff9f1c" : "#c6ff3d";
      const cv = document.createElement("canvas");
      cv.width = arch ? 1024 : 512; cv.height = arch ? 256 : 512;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      const st = { cv, ctx: cv.getContext("2d"), tex, arch, accent, date: el.dataset.date || "", title: el.dataset.short || "", label: kind === "origin" ? "ORIGIN" : isNow ? "★ NOW" : kind === "milestone" ? "★ MILESTONE" : "ROLE" };
      drawSign(st);
      signs.push(st);

      const g = new THREE.Group();
      const sAbs = s0 + gantryD[i];
      const p = new V3(), f = new V3(), r = new V3();
      pathAt(sAbs, p, f, r);
      g.position.copy(p);
      g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, UP, f.clone().negate()));
      const signMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, side: THREE.FrontSide });
      let signMesh, beam = null;
      if (arch) {
        [-8.9, 8.9].forEach((x) => { const py = new THREE.Mesh(new THREE.BoxGeometry(0.42, 7.8, 0.42), pylonMat); py.position.set(x, 3.9, 0); g.add(py); });
        const bm = new THREE.Mesh(new THREE.BoxGeometry(18.2, 0.5, 0.42), pylonMat);
        bm.position.set(0, 7.75, 0);
        g.add(bm);
        const led = new THREE.Mesh(new THREE.BoxGeometry(17.6, 0.06, 0.06), glow(accent, 2.2));
        led.position.set(0, 7.47, 0.2);
        g.add(led);
        signMesh = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 2.3), signMat);
        signMesh.position.set(-3.7, 6.05, 0.24);
        g.add(signMesh);
      } else {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 5.4, 0.26), pylonMat);
        pole.position.set(-10.6, 2.7, 0);
        g.add(pole);
        signMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8), signMat);
        signMesh.position.set(-10.6, 7.1, 0.16);
        g.add(signMesh);
        const bg = new THREE.CylinderGeometry(0.25, 0.7, 170, 16, 1, true);
        bg.translate(0, 85, 0);
        beam = new THREE.Mesh(bg, beamColMat(accent));
        beam.position.set(-10.6, 0, 0);
        g.add(beam);
      }
      scene.add(g);
      gantries.push({ g, sAbs, signMat, beam, arch, sign: signMesh, kind, date: st.date, glow: 0 });
    });
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => signs.forEach(drawSign));
    }
    NM.emit("world-progress", { msg: "raise timeline gantries", extra: NG + " waypoints" });

    /* ---------- the destination portal ---------- */
    const portal = new THREE.Group();
    const portalS = s0 + D + 30;
    const portalMat = glow(0xc6ff3d, 2.6);
    const portalRing = new THREE.Mesh(new THREE.TorusGeometry(16, 0.32, 16, 200), portalMat);
    const portalRing2 = new THREE.Mesh(new THREE.TorusGeometry(17.6, 0.07, 8, 200), glow(0x3de0ff, 2.2));
    const portalRing3 = new THREE.Mesh(new THREE.TorusGeometry(14.2, 0.05, 8, 200), glow(0xf2b100, 2.0));
    portal.add(portalRing, portalRing2, portalRing3);
    const swirlU = { uTime: U.uTime, uScale: U.uScale, uDay: U.uDay };
    const swirl = (() => {
      const n = Math.round(4200 * Q);
      const sp = new Float32Array(n * 3), sd = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const r = 15.4 * Math.sqrt(rand()) ** 0.6;
        sd[i * 2] = r; sd[i * 2 + 1] = rand() * Math.PI * 2;
        sp[i * 3 + 2] = (rand() - 0.5) * 0.6;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(sp, 3));
      g.setAttribute("aRA", new THREE.BufferAttribute(sd, 2));
      const m = new THREE.ShaderMaterial({
        uniforms: swirlU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
        vertexShader: /* glsl */ `
          uniform float uTime, uScale; attribute vec2 aRA; varying float vA; varying float vR;
          void main(){
            float r = aRA.x; float a = aRA.y + uTime * (0.9 / (0.35 + r * 0.12)) ;
            vec3 p = vec3(cos(a) * r, sin(a) * r, position.z);
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = clamp(0.22 * uScale / -mv.z, 1.0, 12.0);
            vR = r / 15.4; vA = 0.4 + 0.6 * vR;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uDay; varying float vA; varying float vR;
          void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; vec3 c = mix(vec3(0.24, 0.88, 1.0), vec3(0.78, 1.0, 0.24), vR); gl_FragColor = vec4(c * vA * smoothstep(0.5, 0.0, d) * mix(1.4, 0.8, uDay), 1.0); }`,
      });
      const pts = new THREE.Points(g, m);
      pts.frustumCulled = false;
      return pts;
    })();
    portal.add(swirl);
    {
      const p = new V3(), f = new V3(), r = new V3();
      pathAt(portalS, p, f, r);
      portal.position.copy(p).addScaledVector(UP, 17.5);
      portal.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, UP, f.clone().negate()));
      [-1, 1].forEach((side) => {
        const bg = new THREE.CylinderGeometry(0.4, 0.9, 220, 16, 1, true);
        bg.translate(0, 110, 0);
        const b = new THREE.Mesh(bg, beamColMat(0xc6ff3d));
        b.position.copy(p).addScaledVector(r, side * 19);
        scene.add(b);
      });
    }
    scene.add(portal);
    const portalCenter = portal.position.clone();

    /* =========================================================
       FIREWORKS (Wins) — physics in the vertex shader
       ========================================================= */
    const FW_PER = 180;
    const FW_SLOTS = isMobile ? 6 : 12;
    const FWN = FW_PER * FW_SLOTS;
    const fwO = new Float32Array(FWN * 3), fwV = new Float32Array(FWN * 3), fwB = new Float32Array(FWN).fill(-100), fwC = new Float32Array(FWN * 3);
    const fwGeo = new THREE.BufferGeometry();
    fwGeo.setAttribute("position", new THREE.BufferAttribute(fwO, 3));
    fwGeo.setAttribute("aVel", new THREE.BufferAttribute(fwV, 3));
    fwGeo.setAttribute("aBirth", new THREE.BufferAttribute(fwB, 1));
    fwGeo.setAttribute("aCol", new THREE.BufferAttribute(fwC, 3));
    const fwMat = new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uScale: U.uScale, uDay: U.uDay },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */ `
        uniform float uTime, uScale; attribute vec3 aVel; attribute float aBirth; attribute vec3 aCol;
        varying vec3 vC; varying float vA;
        void main(){
          float t = uTime - aBirth;
          float life = 2.9;
          if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
          vec3 p = position + aVel * (1.0 - exp(-1.7 * t)) / 1.7 + vec3(0.0, -3.2, 0.0) * t * t * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float k = 1.0 - t / life;
          gl_PointSize = clamp(0.9 * uScale / -mv.z * (0.6 + k), 1.0, 22.0);
          vA = pow(k, 1.4) * (t < 0.06 ? t / 0.06 : 1.0) * (0.75 + 0.25 * sin(t * 30.0 + aVel.x));
          vC = aCol;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uDay; varying vec3 vC; varying float vA;
        void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vC * a * mix(2.0, 1.2, uDay), 1.0); }`,
    });
    const fireworks = new THREE.Points(fwGeo, fwMat);
    fireworks.frustumCulled = false;
    fireworks.renderOrder = 4;
    scene.add(fireworks);
    let fwSlot = 0;
    const FW_COLORS = { hackathon: 0xc6ff3d, opensource: 0x3de0ff, cloud: 0xff9f1c, leadership: 0xa98bff, research: 0xff5c8a, cert: 0xf2b100 };
    const FW_LIST = Object.values(FW_COLORS);
    const _c = new THREE.Color();
    function burst(center, hex) {
      const base = fwSlot * FW_PER;
      fwSlot = (fwSlot + 1) % FW_SLOTS;
      _c.set(hex);
      const now = U.uTime.value;
      const speed = rr(16, 24);
      for (let i = 0; i < FW_PER; i++) {
        const k = base + i;
        const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        const sp = speed * (0.75 + rand() * 0.25);
        fwO[k * 3] = center.x; fwO[k * 3 + 1] = center.y; fwO[k * 3 + 2] = center.z;
        fwV[k * 3] = Math.cos(a) * s * sp; fwV[k * 3 + 1] = u * sp; fwV[k * 3 + 2] = Math.sin(a) * s * sp;
        fwB[k] = now + rand() * 0.04;
        const w = rand() < 0.15 ? 1 : 0;
        fwC[k * 3] = lerp(_c.r, 1, w); fwC[k * 3 + 1] = lerp(_c.g, 1, w); fwC[k * 3 + 2] = lerp(_c.b, 1, w);
      }
      ["position", "aVel", "aBirth", "aCol"].forEach((n) => { fwGeo.attributes[n].needsUpdate = true; });
    }
    const camFwd = new V3(), camRight = new V3();
    function burstAhead(hex) {
      if (reduceMotion) return;
      camera.getWorldDirection(camFwd);
      camRight.crossVectors(camFwd, UP).normalize();
      const c = camera.position.clone().addScaledVector(camFwd.setY(0).normalize(), rr(110, 170)).addScaledVector(camRight, rr(-70, 70));
      c.y = camera.position.y + rr(38, 70);
      burst(c, hex != null ? hex : FW_LIST[Math.floor(rand() * FW_LIST.length)]);
    }

    /* ---------- speed lines (camera space) ---------- */
    const NSL = 150;
    const slPos = new Float32Array(NSL * 6);
    const slSeed = [];
    for (let i = 0; i < NSL; i++) {
      const a = rand() * Math.PI * 2, r = rr(1.6, 7.5);
      slSeed.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.65, z: -rr(4, 90) });
    }
    const slGeo = new THREE.BufferGeometry();
    slGeo.setAttribute("position", new THREE.BufferAttribute(slPos, 3));
    const slMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0xdff7ff).multiplyScalar(1.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const speedLines = new THREE.LineSegments(slGeo, slMat);
    speedLines.frustumCulled = false;
    speedLines.renderOrder = 8;
    camera.add(speedLines);

    /* ---------- rev smoke ---------- */
    const NSM = 140;
    const smP = new Float32Array(NSM * 3), smA = new Float32Array(NSM * 2);
    const smoke = [];
    for (let i = 0; i < NSM; i++) smoke.push({ p: new V3(), v: new V3(), age: 99, life: 1 });
    const smGeo = new THREE.BufferGeometry();
    smGeo.setAttribute("position", new THREE.BufferAttribute(smP, 3));
    smGeo.setAttribute("aAS", new THREE.BufferAttribute(smA, 2));
    const smMat = new THREE.ShaderMaterial({
      uniforms: { uScale: U.uScale, uDay: U.uDay },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `uniform float uScale; attribute vec2 aAS; varying float vA; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(aAS.y * uScale / -mv.z, 1.0, 180.0); vA = aAS.x; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform float uDay; varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(mix(vec3(0.62, 0.6, 0.66), vec3(0.5, 0.5, 0.52), uDay), a * 0.32); }`,
    });
    const smokePts = new THREE.Points(smGeo, smMat);
    smokePts.frustumCulled = false;
    smokePts.renderOrder = 5;
    scene.add(smokePts);
    let smokeIdx = 0;

    /* =========================================================
       BLOOM (desktop, night)
       ========================================================= */
    let composer = null, bloom = null, bloomOK = false;
    if (A.EffectComposer) {
      try {
        composer = new A.EffectComposer(renderer);
        composer.addPass(new A.RenderPass(scene, camera));
        bloom = new A.UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.42, 0.84);
        composer.addPass(bloom);
        composer.addPass(new A.OutputPass());
        bloomOK = true;
      } catch (e) { composer = null; console.warn("[world] composer", e); }
    }

    /* =========================================================
       LAYOUT ↔ SCROLL MAPPING
       ========================================================= */
    let anchors = [[0, 0], [1, D]];
    let secTops = [0, 1, 2, 3, 4, 5, 6];
    let vh = window.innerHeight;
    const secEls = [...document.querySelectorAll("main [data-scene]")];
    const SHOT_NAMES = secEls.map((s) => s.dataset.scene);
    function computeLayout() {
      vh = window.innerHeight;
      const sy = window.scrollY;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);
      secTops = secEls.map((el) => el.getBoundingClientRect().top + sy);
      const at = {};
      secEls.forEach((el, i) => { at[el.dataset.scene] = secTops[i]; });
      const a = [[0, 0]];
      if (at.about != null) a.push([at.about - vh * 0.5, 26 * KD]);
      if (at.route != null) a.push([at.route - vh * 0.1, 78 * KD]);
      stopEls.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        a.push([r.top + sy + Math.min(r.height, 240) * 0.5 - vh * 0.5, gantryD[i] - LOOKAHEAD]);
      });
      if (at.made != null) a.push([at.made - vh * 0.25, 600 * KD]);
      if (at.wins != null) a.push([at.wins - vh * 0.25, 890 * KD]);
      if (at.stack != null) a.push([at.stack - vh * 0.25, 1110 * KD]);
      if (at.contact != null) a.push([at.contact - vh * 0.6, 1245 * KD]);
      a.push([maxScroll, D]);
      anchors = [];
      let ly = -Infinity, ls = -Infinity;
      a.forEach(([y, s]) => {
        const yy = Math.max(y, ly + 1), ss = Math.max(s, ls + 0.05);
        if (yy > maxScroll + 1 && anchors.length) return;
        anchors.push([yy, ss]);
        ly = yy; ls = ss;
      });
      needsRender = true;
    }
    function mapScroll(y) {
      if (y <= anchors[0][0]) return anchors[0][1];
      for (let i = 1; i < anchors.length; i++) {
        const [y1, s1] = anchors[i];
        if (y <= y1) { const [ya, sa] = anchors[i - 1]; return lerp(sa, s1, (y - ya) / (y1 - ya)); }
      }
      return anchors[anchors.length - 1][1];
    }
    function sectionWeights(y) {
      const w = [1];
      for (let i = 1; i < secTops.length; i++) w.push(smooth(secTops[i] - vh * 0.92, secTops[i] - vh * 0.18, y));
      return w;
    }

    /* =========================================================
       CAMERA SHOTS
       ========================================================= */
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    window.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      mouse.tx = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.ty = (e.clientY / window.innerHeight) * 2 - 1;
    }, { passive: true });
    if (window.DeviceOrientationEvent && coarse) {
      window.addEventListener("deviceorientation", (e) => {
        if (e.gamma == null) return;
        mouse.tx = clamp(e.gamma / 30, -1, 1) * 0.6;
        mouse.ty = clamp((e.beta - 45) / 40, -1, 1) * 0.4;
      }, { passive: true });
    }

    const C = new V3(), F = new V3(), R = new V3(), F3 = new V3(), Croad = new V3();
    const mkShot = () => ({ pos: new V3(), tgt: new V3(), fov: 45, sx: 0, sy: 0 });
    const shots = SHOT_NAMES.map(mkShot);
    const cur = mkShot();
    const cam = { pos: new V3(), tgt: new V3(), fov: 40, sx: 0, sy: 0, init: false };
    function shot(name, t, out) {
      const asp = W / H;
      const narrow = asp < 0.9;
      const fit = asp < 1 ? 1 + (1 - asp) * 1.05 : 1;
      const desk = !narrow;
      switch (name) {
        case "hero": {
          const a = 0.7 + Math.sin(t * 0.09) * 0.17 + mouse.x * 0.3;
          const dist = (desk ? 10.6 : 9.6) * fit;
          out.pos.copy(C).addScaledVector(F, Math.cos(a) * dist).addScaledVector(R, -Math.sin(a) * dist);
          out.pos.y += 1.55 - mouse.y * 0.5 + (fit - 1) * 1.6;
          out.tgt.copy(C).addScaledVector(F, 0.2); out.tgt.y += 0.75;
          out.fov = desk ? 32 : 42;
          out.sx = desk ? 0.2 : 0; out.sy = desk ? 0.1 : -0.3;
          break;
        }
        case "about": {
          out.pos.copy(C).addScaledVector(F, -7.6 * fit).addScaledVector(R, -1.6); out.pos.y += 1.75 + (fit - 1) * 1.5;
          out.tgt.copy(C).addScaledVector(F, 20); out.tgt.y += 1.4;
          out.fov = desk ? 50 : 58; out.sx = desk ? 0.1 : 0; out.sy = desk ? 0.12 : 0.05;
          break;
        }
        case "route": {
          out.pos.copy(C).addScaledVector(F, -12.5 * fit).addScaledVector(R, -0.6); out.pos.y += 4.1 + (fit - 1) * 2;
          out.tgt.copy(C).addScaledVector(F, 24); out.tgt.y += 2.2;
          out.fov = desk ? 52 : 60; out.sx = desk ? 0.21 : 0; out.sy = desk ? 0.05 : 0.08;
          break;
        }
        case "made": {
          out.pos.copy(C).addScaledVector(F, -30).addScaledVector(R, 16); out.pos.y += 54;
          out.tgt.copy(C).addScaledVector(F, 58);
          out.fov = desk ? 54 : 64; out.sx = 0; out.sy = desk ? -0.04 : 0;
          break;
        }
        case "wins": {
          out.pos.copy(C).addScaledVector(F, -9).addScaledVector(R, 3.8); out.pos.y += 1.5;
          out.tgt.copy(C).addScaledVector(F, 44); out.tgt.y += 24;
          out.fov = desk ? 62 : 70; out.sx = 0; out.sy = 0.12;
          break;
        }
        case "stack": {
          const a = 1.25 + t * 0.07 + mouse.x * 0.25;
          const dist = 14 * fit;
          out.pos.copy(C).addScaledVector(F, -Math.cos(a) * dist).addScaledVector(R, Math.sin(a) * dist); out.pos.y += 7.5 - mouse.y * 0.8;
          out.tgt.copy(C).addScaledVector(F, 3.5); out.tgt.y += 0.9;
          out.fov = desk ? 46 : 56; out.sx = desk ? 0.24 : 0; out.sy = desk ? 0 : -0.12;
          break;
        }
        case "contact":
        default: {
          out.pos.copy(C).addScaledVector(F, -6 * fit).addScaledVector(R, -1.5); out.pos.y += 3.2;
          out.tgt.copy(portalCenter);
          out.fov = desk ? 58 : 72; out.sx = 0; out.sy = 0;
        }
      }
      return out;
    }
    function lerpShot(a, b, t) {
      a.pos.lerp(b.pos, t); a.tgt.lerp(b.tgt, t);
      a.fov = lerp(a.fov, b.fov, t); a.sx = lerp(a.sx, b.sx, t); a.sy = lerp(a.sy, b.sy, t);
    }

    /* =========================================================
       PERCEPTION LABELS (HTML, positioned from 3D boxes)
       ========================================================= */
    const tagLayer = document.getElementById("tags3d");
    const tags = [];
    function tagEl(i) {
      if (!tags[i]) { const d = document.createElement("div"); d.className = "tag3d"; tagLayer.appendChild(d); tags[i] = { el: d, txt: "", vis: false, cls: "" }; }
      return tags[i];
    }
    const objCountEl = document.getElementById("objCount");
    const latEl = document.getElementById("latHud");
    const proj = new V3();
    function screenRect(corners) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, behind = 0;
      for (const c of corners) {
        proj.copy(c).project(camera);
        if (proj.z > 1) behind++;
        const x = (proj.x * 0.5 + 0.5) * W, y = (-proj.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
      if (behind) return null;
      if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) return null;
      return [x0, y0, x1, y1];
    }
    function setTag(i, rect, txt, cls) {
      const t = tagEl(i);
      if (!rect) { if (t.vis) { t.el.style.display = "none"; t.vis = false; } return false; }
      if (!t.vis) { t.el.style.display = "block"; t.vis = true; }
      if (t.txt !== txt) { t.el.textContent = txt; t.txt = txt; }
      if (t.cls !== cls) { t.el.className = "tag3d " + cls; t.cls = cls; }
      t.el.style.transform = `translate3d(${Math.round(clamp(rect[0], 4, W - 120))}px, ${Math.round(clamp(rect[1], 70, H))}px, 0) translateY(-100%)`;
      return true;
    }
    function hideTagsFrom(i) { for (let k = i; k < tags.length; k++) if (tags[k] && tags[k].vis) { tags[k].el.style.display = "none"; tags[k].vis = false; } }

    /* =========================================================
       MINIMAP
       ========================================================= */
    const mm = document.getElementById("minimapCanvas");
    const mctx = mm ? mm.getContext("2d") : null;
    function drawMinimap(t) {
      if (!mctx) return;
      const size = mm.clientWidth;
      if (!size) return;
      const pr = Math.min(window.devicePixelRatio || 1, 2);
      if (mm.width !== Math.round(size * pr)) { mm.width = mm.height = Math.round(size * pr); }
      const day = dayAmt > 0.5;
      const ink = day ? "17,19,23" : "238,242,234";
      const lime = day ? "77,122,0" : "198,255,61";
      mctx.setTransform(pr, 0, 0, pr, 0, 0);
      mctx.clearRect(0, 0, size, size);
      const cx = size / 2, cy = size / 2 + 8;
      const sc = (size * 0.47) / 300;
      const fx = F.x, fz = F.z, rx = -fz, rz = fx;
      const toS = (x, z) => { const dx = x - C.x, dz = z - C.z; return [cx + (dx * rx + dz * rz) * sc, cy - (dx * fx + dz * fz) * sc]; };
      mctx.lineWidth = 1;
      mctx.strokeStyle = `rgba(${ink},0.08)`;
      [100, 200, 300].forEach((r) => { mctx.beginPath(); mctx.arc(cx, cy, r * sc, 0, Math.PI * 2); mctx.stroke(); });
      // sweep
      const sa = t * 1.6;
      const grd = mctx.createConicGradient ? mctx.createConicGradient(sa, cx, cy) : null;
      if (grd) {
        grd.addColorStop(0, `rgba(${lime},0.22)`); grd.addColorStop(0.12, `rgba(${lime},0)`); grd.addColorStop(1, `rgba(${lime},0)`);
        mctx.fillStyle = grd; mctx.beginPath(); mctx.arc(cx, cy, size, 0, Math.PI * 2); mctx.fill();
      }
      // route
      const carS = s0 + carD;
      mctx.lineCap = "round";
      const seg = (a, b, style, w) => {
        mctx.beginPath();
        let first = true;
        for (let s = a; s <= b; s += 6) {
          const i = Math.floor(clamp(s, 0, NS - 2));
          const [x, y] = toS(PX[i], PZ[i]);
          first ? mctx.moveTo(x, y) : mctx.lineTo(x, y);
          first = false;
        }
        mctx.strokeStyle = style; mctx.lineWidth = w; mctx.stroke();
      };
      seg(Math.max(0, carS - 320), carS, `rgba(${lime},0.9)`, 3);
      seg(carS, Math.min(L, carS + 420), `rgba(${ink},0.45)`, 3);
      // gantries
      gantries.forEach((g) => {
        if (Math.abs(g.sAbs - carS) > 330) return;
        const [x, y] = toS(g.g.position.x, g.g.position.z);
        mctx.fillStyle = g.kind === "milestone" ? "rgba(255,159,28,.95)" : `rgba(${lime},.95)`;
        mctx.save(); mctx.translate(x, y); mctx.rotate(Math.PI / 4); mctx.fillRect(-2.6, -2.6, 5.2, 5.2); mctx.restore();
      });
      if (Math.abs(portalS - carS) < 360) {
        const [x, y] = toS(portalCenter.x, portalCenter.z);
        mctx.strokeStyle = "rgba(242,177,0,.95)"; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc(x, y, 5, 0, Math.PI * 2); mctx.stroke();
      }
      // traffic
      mctx.fillStyle = day ? "rgba(0,115,158,.9)" : "rgba(61,224,255,.9)";
      traffic.forEach((tc) => { if (!tc.on) return; const [x, y] = toS(tc.pos.x, tc.pos.z); mctx.beginPath(); mctx.arc(x, y, 2, 0, Math.PI * 2); mctx.fill(); });
      // ego
      mctx.fillStyle = `rgb(${lime})`;
      mctx.beginPath(); mctx.moveTo(cx, cy - 7); mctx.lineTo(cx + 5, cy + 5); mctx.lineTo(cx, cy + 2.5); mctx.lineTo(cx - 5, cy + 5); mctx.closePath(); mctx.fill();
      // north marker
      const na = Math.atan2(-rz, -fz);
      const nx = cx + Math.sin(na) * (size * 0.4), ny = cy - Math.cos(na) * (size * 0.4);
      mctx.font = "700 9px 'JetBrains Mono', monospace"; mctx.fillStyle = `rgba(${ink},0.5)`; mctx.textAlign = "center"; mctx.textBaseline = "middle";
      mctx.fillText("N", nx, ny);
    }

    /* =========================================================
       STATE + EVENTS
       ========================================================= */
    let needsRender = true;
    let carD = 0, carVel = 0, smoothT = 0, prevVel = 0, wheelAng = 0, brake = 1, revAmt = 0, revOn = false;
    let percAmt = 0, percT = 0;
    let dayAmt = NM.state.theme === "day" ? 1 : 0, dayT = dayAmt;
    let sensorKey = null;
    const sensorVis = { cam: 0, lidar: 0, radar: 0, imu: 0 };
    let fwTimer = 0;
    let revealStart = -1;
    const droneState = { pos: new V3(), init: false };
    let rmSection = -1;

    NM.on("rev", (d) => { revOn = !!d.on; });
    NM.on("perception", (d) => { percT = d.on ? 1 : 0; needsRender = true; });
    NM.on("theme", (d) => { dayT = d.theme === "day" ? 1 : 0; if (reduceMotion) dayAmt = dayT; applyTheme(); needsRender = true; });
    NM.on("sensor", (d) => { sensorKey = d.key || null; needsRender = true; });
    NM.on("burst", (d) => {
      const n = d.count || 1;
      for (let i = 0; i < n; i++) setTimeout(() => burstAhead(FW_COLORS[d.cat] != null ? FW_COLORS[d.cat] : null), i * 180);
    });
    function startReveal() { if (revealStart < 0 && !reduceMotion) revealStart = performance.now(); }
    NM.on("ui-ready", startReveal);

    let appliedDay = -1;
    function applyTheme(force) {
      const day = dayAmt > 0.5 ? 1 : 0;
      if (day === appliedDay && !force) return;
      appliedDay = day;
      const p = day ? PAL.day : PAL.night;
      renderer.setClearColor(p.bg);
      roadU.uAsphalt.value.set(p.asphalt); roadU.uEdge.value.set(p.edge); roadU.uCenter.value.set(p.center);
      roadU.uDash.value.set(p.dash); roadU.uLime.value.set(p.lime); roadU.uCyan.value.set(p.cyan); roadU.uEdgeBoost.value = p.edgeBoost;
      const blend = day ? THREE.NormalBlending : THREE.AdditiveBlending;
      cloudMat.blending = blend;
      edgeMat.blending = blend;
      if (mountainsMat) mountainsMat.blending = blend;
      scene.environment = day ? envDay : envNight;
      hemi.color.set(day ? 0xdfe9f2 : 0x6f8fb3); hemi.groundColor.set(day ? 0x8a8170 : 0x0a0d12); hemi.intensity = day ? 1.1 : 0.7;
      moon.color.set(day ? 0xfff0d6 : 0xbcd4ff); moon.intensity = day ? 2.2 : 1.1;
      underMat.opacity = day ? 0 : 1;
      shadowMat.opacity = day ? 0.6 : 0.5;
      tailMat.color.set(0xff0a14).multiplyScalar(day ? 1.0 : 1.2);
      portalMat.color.set(day ? 0x5f9600 : 0xc6ff3d).multiplyScalar(day ? 1.1 : 2.6);
      stars.visible = !day;
    }
    function lerpPalette() {
      const n = PAL.night, d = PAL.day, t = dayAmt;
      const mix = (u, a, b) => u.value.set(a).lerp(_c.set(b), t);
      mix(skyU.uTop, n.skyTop, d.skyTop); mix(skyU.uMid, n.skyMid, d.skyMid); mix(skyU.uHorizon, n.horizon, d.horizon);
      mix(skyU.uGlow, n.glow, d.glow); mix(skyU.uMoon, n.moon, d.moon); mix(U.uFogColor, n.fog, d.fog);
      skyU.uMoonDir.value.set(...n.moonDir).lerp(tmp.set(...d.moonDir), t).normalize();
      U.uFogDensity.value = lerp(n.fogDensity, d.fogDensity, t);
      U.uDay.value = t;
    }
    applyTheme(true);
    lerpPalette();

    /* ---------- resize ---------- */
    function resize() {
      const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
      if (w === W && h === H) return;
      W = w; H = h;
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      if (composer) { composer.setPixelRatio(dpr); composer.setSize(W, H); }
      needsRender = true;
    }
    resize();
    computeLayout();
    let layoutT = 0;
    const relayout = () => { clearTimeout(layoutT); layoutT = setTimeout(() => { resize(); computeLayout(); }, 120); };
    window.addEventListener("resize", relayout);
    window.addEventListener("load", relayout);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
    if (window.ResizeObserver) new ResizeObserver(relayout).observe(document.querySelector("main"));
    window.addEventListener("scroll", () => { needsRender = true; }, { passive: true });

    /* ---------- adaptive quality ---------- */
    // Quality ladder: 0 = full (bloom on), 1 = no bloom, 2+ = lower resolution.
    // Frames slower than 250 ms are ignored: that's a throttled/background page, not GPU load.
    let perfAcc = 0, perfN = 0, perfStart = performance.now(), fpsAcc = 0, fpsN = 0, fpsT = 0;
    const fpsEl = document.getElementById("fps");
    const dprMax = dpr;
    let qLevel = 0;
    function setQuality(l) {
      qLevel = clamp(l, 0, 4);
      bloomOK = !!composer && qLevel === 0;
      const target = Math.max(1, dprMax - Math.max(0, qLevel - 1) * 0.25);
      if (target !== dpr) { dpr = target; renderer.setPixelRatio(dpr); W = 0; resize(); }
    }
    function perf(rawDt, now) {
      fpsAcc += rawDt; fpsN++;
      if (now - fpsT > 500) { if (fpsEl) fpsEl.textContent = Math.round(fpsN / Math.max(0.001, fpsAcc)); fpsAcc = 0; fpsN = 0; fpsT = now; }
      if (now - perfStart < 3000) return;
      if (rawDt > 0.25) { perfAcc = 0; perfN = 0; return; }
      perfAcc += rawDt; perfN++;
      if (perfN >= 75) {
        const avg = perfAcc / perfN;
        perfAcc = 0; perfN = 0;
        if (avg > 0.025 && qLevel < 4) setQuality(qLevel + 1);
      }
    }

    /* =========================================================
       UPDATE + RENDER
       ========================================================= */
    const carM = new THREE.Matrix4(), tM = new THREE.Matrix4(), partM = new THREE.Matrix4();
    const qa = new THREE.Quaternion(), sv = new V3(1, 1, 1);
    const tP = new V3(), tF = new V3(), tR = new V3(), tUp = new V3();
    const LIME = new THREE.Color(0xc6ff3d), CYAN = new THREE.Color(0x3de0ff), VIOLET = new THREE.Color(0xa98bff), SAFF = new THREE.Color(0xff9f1c);
    let time = 0, frame = 0;

    function update(dt) {
      frame++;
      const y = window.scrollY;
      // inputs
      mouse.x += (mouse.tx - mouse.x) * damp(dt, 2.6);
      mouse.y += (mouse.ty - mouse.y) * damp(dt, 2.6);
      revAmt += ((revOn ? 1 : 0) - revAmt) * damp(dt, revOn ? 2.4 : 3.4);
      NM.state.revAmt = revAmt;
      percAmt = reduceMotion ? percT : percAmt + (percT - percAmt) * damp(dt, 6);
      if (!reduceMotion) dayAmt += (dayT - dayAmt) * damp(dt, 4.5);
      if (Math.abs(dayAmt - dayT) < 0.002) dayAmt = dayT;
      applyTheme();
      lerpPalette();
      U.uPerc.value = percAmt;

      // reveal sweep after the boot overlay lifts
      if (!reduceMotion) {
        if (revealStart > 0) {
          const p = clamp((performance.now() - revealStart) / 2800, 0, 1);
          U.uRevealR.value = 8 + (1 - Math.pow(1 - p, 3)) * 1800;
        }
      }

      // scroll → drive
      const w = sectionWeights(y);
      let targetD;
      if (reduceMotion) {
        let idx = 0;
        w.forEach((v, i) => { if (v > 0.5) idx = i; });
        targetD = mapScroll(Math.max(0, secTops[idx] + (idx ? vh * 0.4 : 0)));
        for (let i = 0; i < w.length; i++) w[i] = i <= idx ? 1 : 0;
        carD = targetD;
        carVel = 0;
      } else {
        // The scroll position is only a *destination*. The car chases it like a real
        // vehicle: a critically damped spring with capped acceleration and braking, so
        // wheel notches and trackpad jitter turn into smooth throttle instead of jumps.
        targetD = mapScroll(y);
        smoothT += (targetD - smoothT) * damp(dt, 9); // filter scroll-step noise first
        const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
        const h = dt / steps;
        const far = Math.abs(smoothT - carD);
        const omega = far > 160 ? 3.4 : 2.1;          // long jumps (nav links) get a quicker drive
        const aMax = far > 160 ? 520 : 70;             // m/s² — gentle launch & braking
        for (let k = 0; k < steps; k++) {
          let acc = omega * omega * (smoothT - carD) - 2 * omega * carVel;
          acc = clamp(acc, -aMax, aMax);
          carVel += acc * h;
          carD += carVel * h;
        }
        if (Math.abs(smoothT - carD) < 0.002 && Math.abs(carVel) < 0.02) { carD = smoothT; carVel = 0; }
      }
      const accel = (carVel - prevVel) / Math.max(dt, 1e-4);
      prevVel = carVel;
      const kmh = Math.min(260, Math.abs(carVel) * 2.4);
      NM.state.speed = kmh;
      NM.state.gear = Math.abs(carVel) < 0.35 ? (carD < 0.6 ? "P" : "N") : carVel > 0 ? "D" : "R";
      brake += (((Math.abs(carVel) < 0.35 || accel < -4) ? 1 : 0) - brake) * damp(dt, 8);

      // place the car
      const sCar = s0 + carD;
      pathAt(sCar, Croad, F, R, F3);
      C.copy(Croad).addScaledVector(R, EGO);
      car.position.copy(C);
      tUp.copy(UP).addScaledVector(F3, -F3.y).normalize();
      tR.crossVectors(F3, tUp).normalize();
      tM.makeBasis(F3, tUp, tR);
      car.quaternion.setFromRotationMatrix(tM);
      // body roll / pitch / rev shake
      pathAt(sCar + 6, tP, tF);
      const yawRate = Math.atan2(F.x * tF.z - F.z * tF.x, F.x * tF.x + F.z * tF.z) / 6 * carVel;
      body.rotation.x = clamp(-yawRate * 0.012, -0.05, 0.05);
      body.rotation.z = clamp(-accel * 0.0009, -0.025, 0.025) + revAmt * 0.012 + Math.sin(time * 61) * 0.0035 * revAmt;
      body.position.y = Math.sin(time * 47) * 0.008 * revAmt + Math.sin(time * 2.1) * 0.003;
      wheelAng -= (carVel * dt + revAmt * dt * 26) / 0.36;
      wheels.forEach((wh) => { wh.rotation.z = wheelAng; });
      lidarRing.rotation.z += dt * (6 + revAmt * 10);
      tailMat.color.set(0xff0a14).multiplyScalar((dayAmt > 0.5 ? 0.9 : 1.0) + brake * (dayAmt > 0.5 ? 0.5 : 0.8) + revAmt * 0.7);
      underMat.color.set(0xc6ff3d).multiplyScalar((0.3 + Math.sin(time * 2.4) * 0.06 + revAmt * 0.45) * (1 - dayAmt));
      U.uCar.value.copy(C);
      U.uCarDir.value.copy(F);
      U.uLidarSpeed.value = 36 + revAmt * 40;

      // traffic
      if (!reduceMotion) {
        traffic.forEach((tc, i) => {
          tc.s += tc.v * dt;
          const rel = tc.s - sCar;
          // same-direction cars only ever appear far ahead and pull away (or get overtaken),
          // so nothing cuts between the hero camera and the parked car
          if (tc.oncoming) { if (rel < -70 || rel > 420) tc.s = sCar + rr(240, 360); }
          else if (rel > 340 || rel < -60) tc.s = sCar + rr(250, 330);
          tc.on = tc.s > 2 && tc.s < L - 2;
        });
      }
      let bi = 0;
      traffic.forEach((tc, i) => {
        if (!tc.on) { tParts.body.setMatrixAt(i, tM.makeScale(0, 0, 0)); }
        pathAt(tc.s, tP, tF, tR, tUp);
        tc.pos.copy(tP).addScaledVector(tR, tc.lane);
        const fwd = tc.oncoming ? tUp.clone().negate() : tUp.clone();
        const up2 = tmp.copy(UP).addScaledVector(fwd, -fwd.y).normalize();
        const rt = tmp2.crossVectors(fwd, up2).normalize();
        tM.makeBasis(fwd, up2, rt);
        qa.setFromRotationMatrix(tM);
        sv.set(tc.truck ? 1.45 : 1, tc.truck ? 1.55 : 1, tc.truck ? 1.12 : 1);
        if (!tc.on) sv.set(0.0001, 0.0001, 0.0001);
        tc.m.compose(tc.pos, qa, sv);
        tParts.body.setMatrixAt(i, tc.m);
        tParts.glass.setMatrixAt(i, partM.multiplyMatrices(tc.m, partLocal.glass[0]));
        partLocal.wheel.forEach((lm, k) => tParts.wheel.setMatrixAt(i * 4 + k, partM.multiplyMatrices(tc.m, lm)));
        partLocal.tail.forEach((lm, k) => tParts.tail.setMatrixAt(i * 2 + k, partM.multiplyMatrices(tc.m, lm)));
        partLocal.head.forEach((lm, k) => tParts.head.setMatrixAt(i * 2 + k, partM.multiplyMatrices(tc.m, lm)));
      });
      Object.values(tParts).forEach((m) => { m.instanceMatrix.needsUpdate = true; });

      // drone escort
      {
        const hover = Math.sin(time * 1.3) * 0.35;
        const wW = (w[4] || 0) * (1 - (w[5] || 0));
        tP.copy(C).addScaledVector(F, 4 + Math.sin(time * 0.45) * 1.6).addScaledVector(R, 3.6 + Math.sin(time * 0.31) * 0.8 + wW * 8);
        tP.y += 5.2 + hover + wW * 28;
        if (!droneState.init || reduceMotion) { droneState.pos.copy(tP); droneState.init = true; }
        droneState.pos.lerp(tP, damp(dt, 2.2));
        drone.position.copy(droneState.pos);
        drone.quaternion.setFromRotationMatrix(tM.makeBasis(F, UP, R));
        drone.rotateZ(clamp(-carVel * 0.004, -0.25, 0.25));
        rotors.forEach((r, i) => { r.rotation.y += dt * 60 * (i % 2 ? 1 : -1); });
        const blink = Math.sin(time * 6) > 0.6 ? 1 : 0.25;
        droneLeds.forEach((l) => { l.visible = blink > 0.5 || l === droneLeds[0] || l === droneLeds[1]; });
      }

      // camera
      const t = reduceMotion ? 0 : time;
      shot(SHOT_NAMES[0], t, cur);
      for (let i = 1; i < SHOT_NAMES.length; i++) if (w[i] > 0.0005) { shot(SHOT_NAMES[i], t, shots[i]); lerpShot(cur, shots[i], w[i]); }
      const k = reduceMotion || !cam.init ? 1 : damp(dt, 4.2);
      cam.pos.lerp(cur.pos, k); cam.tgt.lerp(cur.tgt, k);
      cam.fov = lerp(cam.fov, cur.fov, k); cam.sx = lerp(cam.sx, cur.sx, k); cam.sy = lerp(cam.sy, cur.sy, k);
      cam.init = true;
      camera.position.copy(cam.pos);
      const shake = reduceMotion ? 0 : (smooth(120, 260, kmh) * 0.06 + revAmt * 0.025);
      if (shake > 0) camera.position.add(tmp.set(Math.sin(time * 37) * shake, Math.sin(time * 43 + 1) * shake, 0));
      camera.lookAt(cam.tgt);
      camera.fov = cam.fov + (reduceMotion ? 0 : smooth(40, 240, kmh) * 9 + revAmt * 2.5);
      if (W > 0) camera.setViewOffset(W, H, -cam.sx * W, -cam.sy * H, W, H);
      camera.updateProjectionMatrix();
      sky.position.copy(camera.position);
      stars.position.copy(camera.position);
      U.uScale.value = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));
      U.uTime.value = time;

      // headlight beams: hide when looked at head-on
      camera.getWorldDirection(camFwd);
      beamMat.uniforms.uO.value = (1 - dayAmt) * 0.22 * (1 - Math.abs(camFwd.dot(F)) * 0.6) * (1 - smooth(0.6, 0.95, -camFwd.dot(F)));

      // gantries
      const wRoute = w[2] != null ? w[2] * (1 - (w[3] || 0)) : 0;
      gantries.forEach((g) => {
        const dist = g.sAbs - sCar;
        const target = dist < -10 ? 0.4 : clamp(1 - Math.abs(dist - 22) / 55, 0, 1) * 1.15 + 0.5;
        g.glow += (target - g.glow) * damp(dt, 4);
        g.signMat.color.setScalar(dayAmt > 0.5 ? 1 : 0.55 + g.glow * 0.95);
        if (g.beam) g.beam.material.uniforms.uO.value = 0.22 + g.glow * 0.45 + wRoute * 0.1;
      });

      // portal
      portalRing2.rotation.y = time * 0.35;
      portalRing3.rotation.x = time * 0.28;

      // sensors (Sensor Fusion section)
      const wStack = (w[5] || 0) * (1 - (w[6] || 0));
      ["cam", "lidar", "radar", "imu"].forEach((key) => {
        const focus = sensorKey ? (sensorKey === key ? 1.25 : 0.12) : 0.75;
        const target = wStack * focus;
        sensorVis[key] += (target - sensorVis[key]) * damp(dt, 5);
        const v = sensorVis[key];
        const s = sensors[key];
        s.group.visible = v > 0.01;
        if (!s.group.visible) return;
        if (key === "cam") {
          s.mats.forEach((m) => { m.opacity = v * 0.9; });
          s.fill.opacity = v * 0.05;
          const ph = (time * 0.45) % 1;
          const x = lerp(s.apex.x, s.far[0].x, ph);
          const yc = lerp(s.apex.y, (s.far[0].y + s.far[2].y) / 2, ph), hh = lerp(0, (s.far[0].y - s.far[2].y) / 2, ph), hw = lerp(0, s.far[0].z, ph);
          s.scan.position.set(x, yc, 0);
          s.scan.scale.set(1, Math.max(0.001, hh), Math.max(0.001, hw));
        } else if (key === "lidar") {
          s.shader.uniforms.uO.value = v;
          s.mats.forEach((m) => { m.opacity = v * 0.3; });
          s.group.rotation.y = -time * 2.4;
        } else if (key === "radar") {
          s.shader.uniforms.uO.value = v;
        } else if (key === "imu") {
          s.mats.forEach((m) => { m.opacity = v * 0.9; });
          s.gim[0].rotation.x = time * 0.9; s.gim[1].rotation.y = time * 1.2; s.gim[2].rotation.z = time * 0.7;
        }
      });

      // fireworks during the Wins section (+ a finale at the destination)
      const wWins = (w[4] || 0) * (1 - (w[5] || 0));
      if (!reduceMotion) {
        fwTimer -= dt;
        if (wWins > 0.5 && fwTimer <= 0) { burstAhead(); fwTimer = rr(0.7, 1.5); }
        const wContact = w[6] || 0;
        if (wContact > 0.8 && carD > D - 30 && fwTimer <= 0) { burst(portalCenter.clone().add(tmp.set(rr(-24, 24), rr(10, 30), rr(-10, 10))), FW_LIST[Math.floor(rand() * FW_LIST.length)]); fwTimer = rr(1.2, 2.4); }
      }

      // speed lines
      if (!reduceMotion) {
        const sl = smooth(70, 220, kmh);
        slMat.opacity = sl * 0.55;
        speedLines.visible = sl > 0.01;
        if (speedLines.visible) {
          const len = 2 + sl * 16;
          const adv = Math.abs(carVel) * dt * 1.4;
          slSeed.forEach((s, i) => {
            s.z += adv;
            if (s.z > -2) s.z -= 92;
            slPos[i * 6] = s.x; slPos[i * 6 + 1] = s.y; slPos[i * 6 + 2] = s.z;
            slPos[i * 6 + 3] = s.x; slPos[i * 6 + 4] = s.y; slPos[i * 6 + 5] = s.z - len;
          });
          slGeo.attributes.position.needsUpdate = true;
        }
      }

      // rev smoke
      if (!reduceMotion) {
        if (revAmt > 0.35) {
          for (let n = 0; n < 2; n++) {
            const sm = smoke[smokeIdx]; smokeIdx = (smokeIdx + 1) % NSM;
            const side = n ? 0.86 : -0.86;
            sm.p.copy(C).addScaledVector(F, -1.42).addScaledVector(R, side); sm.p.y += 0.12;
            sm.v.copy(F).multiplyScalar(-rr(2, 4.5)).addScaledVector(R, side * rr(0.4, 1.6)); sm.v.y = rr(0.4, 1.4);
            sm.age = 0; sm.life = rr(1.1, 1.9);
          }
        }
        for (let i = 0; i < NSM; i++) {
          const sm = smoke[i];
          if (sm.age < sm.life) {
            sm.age += dt;
            sm.p.addScaledVector(sm.v, dt);
            sm.v.multiplyScalar(1 - dt * 1.2);
            sm.v.y += dt * 0.6;
          }
          const k2 = clamp(sm.age / sm.life, 0, 1);
          smP[i * 3] = sm.p.x; smP[i * 3 + 1] = sm.p.y; smP[i * 3 + 2] = sm.p.z;
          smA[i * 2] = sm.age < sm.life ? (1 - k2) * smooth(0, 0.15, k2) : 0;
          smA[i * 2 + 1] = 0.5 + k2 * 2.6;
        }
        smGeo.attributes.position.needsUpdate = true;
        smGeo.attributes.aAS.needsUpdate = true;
      }

      // perception overlays
      boxMat.opacity = percAmt;
      boxes.visible = percAmt > 0.01;
      let nObj = 0;
      if (percAmt > 0.01) {
        traffic.forEach((tc, i) => {
          const dist = tc.pos.distanceTo(C);
          if (!tc.on || dist > 140) { hideBox(i); setTag(i, null); return; }
          const corners = writeBox(i, tc.m, 2.3, 0.72, 0.98, 0.74, tc.truck ? CYAN : LIME);
          const rect = screenRect(corners);
          if (setTag(i, rect, `${tc.truck ? "truck" : "car"} ${(tc.conf + Math.sin(time * 3 + i) * 0.012).toFixed(2)} · ${Math.round(dist)}m`, tc.truck ? "tag3d--truck" : "")) nObj++;
        });
        // drone
        {
          tM.compose(drone.position, drone.quaternion, sv.set(1, 1, 1));
          const corners = writeBox(NT, tM, 0.75, 0.16, 0.75, 0, VIOLET);
          const rect = screenRect(corners);
          if (setTag(NT, rect, `drone 0.97 · ${Math.round(drone.position.distanceTo(camera.position))}m`, "tag3d--drone")) nObj++;
        }
        // nearest sign ahead
        let best = null, bd = Infinity;
        gantries.forEach((g) => { const d = g.sAbs - sCar; if (d > 4 && d < 90 && d < bd) { bd = d; best = g; } });
        if (best) {
          best.sign.updateWorldMatrix(true, false);
          const pw = best.arch ? 4.6 : 1.9, ph = best.arch ? 1.15 : 1.9;
          const cs = [[-pw, ph], [pw, ph], [pw, -ph], [-pw, -ph]].map(([x, y2]) => new V3(x, y2, 0).applyMatrix4(best.sign.matrixWorld));
          if (setTag(NT + 1, screenRect(cs), `sign · ${best.date.replace(" · ", " ")} 0.98`, "tag3d--sign")) nObj++;
        } else setTag(NT + 1, null);
        boxGeo.attributes.position.needsUpdate = true;
        boxGeo.attributes.color.needsUpdate = true;
        if (frame % 10 === 0) {
          if (objCountEl) objCountEl.textContent = nObj;
          if (latEl) latEl.textContent = (10.5 + Math.sin(time * 0.7) * 1.4 + Math.random() * 0.6).toFixed(1);
        }
      } else if (tags.length && frame % 30 === 0) hideTagsFrom(0);

      // minimap
      if (frame % 2 === 0) drawMinimap(time);
    }

    function render() {
      if (composer && bloomOK && dayAmt < 0.5) {
        bloom.strength = 0.55 + revAmt * 0.25;
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    }

    /* ---------- go ---------- */
    try { renderer.compile(scene, camera); } catch { /* compile lazily */ }
    let last = performance.now();
    function loop(now) {
      requestAnimationFrame(loop);
      if (document.hidden) { last = now; return; }
      const rawDt = (now - last) / 1000;
      last = now;
      const dt = Math.min(rawDt, 0.1);
      if (reduceMotion) {
        // static frames, rendered only when something changes
        const w = sectionWeights(window.scrollY);
        let idx = 0;
        w.forEach((v, i) => { if (v > 0.5) idx = i; });
        if (idx !== rmSection) { rmSection = idx; needsRender = true; }
        if (!needsRender) return;
        needsRender = false;
        update(0.016);
        render();
        return;
      }
      time += dt;
      perf(rawDt, now);
      update(dt);
      render();
    }
    update(0.016);
    render();
    html.classList.add("world-on");
    NM.state.worldDriving = true;
    NM.emit("world-ready", { points: pointCount });
    if (NM.state.uiReady) startReveal();
    requestAnimationFrame(loop);

    // tiny debug handle (also lets you fast-forward the sim: NM.world.tick(90))
    window.NM.world = {
      renderer, scene, camera, D, L,
      get carD() { return carD; },
      get quality() { return { qLevel, dpr, bloom: bloomOK }; },
      anchors: () => anchors,
      tick(n = 60, step = 1 / 60) { for (let i = 0; i < n; i++) { time += step; update(step); } render(); return { carD, kmh: NM.state.speed }; },
    };
  }

  /* =========================================================
     PARTICLE PORTRAIT (About) — the subject resolved from a point cloud
     ========================================================= */
  function initPortrait(THREE) {
    const fig = document.getElementById("subject");
    const cv = document.getElementById("portraitCanvas");
    const imgEl = fig && fig.querySelector(".subject__img");
    if (!fig || !cv || !imgEl) return;
    const img = new Image();
    img.src = imgEl.currentSrc || imgEl.src;
    img.decode().then(() => {
      const IW = 720, IH = 900;
      const cols = isMobile ? 140 : 200;
      const rows = Math.round((cols * IH) / IW);
      const oc = document.createElement("canvas");
      oc.width = cols; oc.height = rows;
      const og = oc.getContext("2d", { willReadFrequently: true });
      og.drawImage(img, 0, 0, cols, rows);
      let data;
      try { data = og.getImageData(0, 0, cols, rows).data; } catch (e) { return; } // tainted (file://): keep the photo
      const ell = [[352, 305, 108, 130], [365, 450, 185, 75], [368, 610, 225, 175], [358, 800, 170, 130], [188, 770, 42, 140], [522, 740, 48, 110]];
      const n = cols * rows;
      const pos = new Float32Array(n * 3), colA = new Float32Array(n * 3), rnd = new Float32Array(n * 3), mask = new Float32Array(n);
      const rng = mulberry32(7);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const k = j * cols + i;
          const x = ((i + 0.5) / cols) * IW, yI = ((j + 0.5) / rows) * IH;
          let m = 0, e = 0;
          ell.forEach(([cx, cy, rx, ry]) => {
            const nd = Math.sqrt(((x - cx) / rx) ** 2 + ((yI - cy) / ry) ** 2);
            m = Math.max(m, 1 - smooth(0.82, 1.0, nd));
            e = Math.max(e, Math.max(0, 1 - nd * nd));
          });
          pos[k * 3] = x - IW / 2 + (rng() - 0.5) * 1.2;
          pos[k * 3 + 1] = IH / 2 - yI + (rng() - 0.5) * 1.2;
          pos[k * 3 + 2] = m * (18 + 46 * Math.sqrt(e)) + (1 - m) * (-80 - rng() * 30);
          const r = data[k * 4] / 255, g = data[k * 4 + 1] / 255, b = data[k * 4 + 2] / 255;
          colA[k * 3] = Math.pow(r, 2.2); colA[k * 3 + 1] = Math.pow(g, 2.2); colA[k * 3 + 2] = Math.pow(b, 2.2);
          rnd[k * 3] = rng(); rnd[k * 3 + 1] = rng(); rnd[k * 3 + 2] = rng();
          mask[k] = m;
        }
      }
      const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      const scene = new THREE.Scene();
      const camDist = 1805;
      const camera = new THREE.PerspectiveCamera(28, IW / IH, 10, 6000);
      camera.position.set(0, 0, camDist);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colA, 3));
      geo.setAttribute("aRand", new THREE.BufferAttribute(rnd, 3));
      geo.setAttribute("aMask", new THREE.BufferAttribute(mask, 1));
      const u = {
        uTime: { value: 0 }, uAssemble: { value: reduceMotion ? 1 : 0 }, uSize: { value: 4 }, uCamDist: { value: camDist },
        uMouse: { value: new THREE.Vector2(9999, 9999) }, uMouseK: { value: 0 }, uPerc: { value: 0 },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms: u, transparent: true, depthWrite: false,
        vertexShader: /* glsl */ `
          uniform float uTime, uAssemble, uSize, uCamDist, uMouseK, uPerc;
          uniform vec2 uMouse;
          attribute vec3 color; attribute vec3 aRand; attribute float aMask;
          varying vec3 vCol; varying float vA;
          ${GLSL_TURBO}
          void main() {
            vec3 target = position;
            vec3 start = (aRand - 0.5) * vec3(2600.0, 2600.0, 1800.0);
            float delay = (450.0 - position.y) / 900.0 * 0.55 + aRand.z * 0.18;
            float t = clamp((uAssemble * 1.75 - delay) / 0.9, 0.0, 1.0);
            t = 1.0 - pow(1.0 - t, 3.0);
            vec3 p = mix(start, target, t);
            p.z += sin(uTime * 1.3 + position.y * 0.025 + position.x * 0.012) * 5.0 * aMask;
            vec2 dm = p.xy - uMouse;
            float md = length(dm);
            float push = uMouseK * exp(-md * md / 9000.0);
            p.xy += dm / (md + 1.0) * push * 64.0;
            p.z += push * 150.0;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = uSize * (uCamDist / -mv.z) * (0.72 + aMask * 0.38);
            gl_Position = projectionMatrix * mv;
            vec3 dc = turbo(clamp(0.12 + (position.z + 110.0) / 190.0, 0.0, 1.0));
            vCol = mix(color, dc, uPerc);
            vA = mix(0.32, 1.0, aMask) * (0.2 + 0.8 * t);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vCol; varying float vA;
          void main() {
            vec2 q = gl_PointCoord - 0.5; float d = length(q); if (d > 0.5) discard;
            gl_FragColor = vec4(vCol, smoothstep(0.5, 0.3, d) * vA);
            #include <colorspace_fragment>
          }`,
      });
      const pts = new THREE.Points(geo, mat);
      pts.frustumCulled = false;
      const group = new THREE.Group();
      group.add(pts);
      scene.add(group);
      fig.classList.add("has-cloud");
      const ptsLbl = document.getElementById("subjectPts");
      if (ptsLbl) ptsLbl.textContent = (n / 1000).toFixed(1) + "k PTS";

      let visible = false, assembling = false, assembleT0 = 0, W2 = 0, H2 = 0;
      const mouse = { x: 0, y: 0, tx: 0, ty: 0, k: 0, tk: 0, ix: 9999, iy: 9999 };
      function size() {
        const w = cv.clientWidth, h = cv.clientHeight;
        if (!w || !h || (w === W2 && h === H2)) return;
        W2 = w; H2 = h;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        u.uSize.value = ((h * renderer.getPixelRatio()) / rows) * 1.32;
      }
      size();
      new ResizeObserver(size).observe(cv);
      fig.addEventListener("pointermove", (e) => {
        const r = cv.getBoundingClientRect();
        const nx = (e.clientX - r.left) / r.width, ny = (e.clientY - r.top) / r.height;
        mouse.tx = nx * 2 - 1; mouse.ty = ny * 2 - 1;
        mouse.ix = (nx - 0.5) * IW; mouse.iy = (0.5 - ny) * IH;
        mouse.tk = 1;
      });
      fig.addEventListener("pointerleave", () => { mouse.tk = 0; mouse.tx = 0; mouse.ty = 0; });
      NM.on("perception", (d) => { u.uPerc.value = d.on ? 1 : 0; });
      const io = new IntersectionObserver(([en]) => {
        visible = en.isIntersecting;
        if (visible && !assembling && !reduceMotion) { assembling = true; assembleT0 = performance.now(); }
      }, { threshold: 0.2 });
      io.observe(fig);
      let last = performance.now();
      function loop(now) {
        requestAnimationFrame(loop);
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        if (!visible || document.hidden) return;
        u.uTime.value += dt;
        if (assembling) u.uAssemble.value = clamp((now - assembleT0) / 2600, 0, 1);
        mouse.x += (mouse.tx - mouse.x) * damp(dt, 3);
        mouse.y += (mouse.ty - mouse.y) * damp(dt, 3);
        mouse.k += (mouse.tk - mouse.k) * damp(dt, 5);
        u.uMouse.value.set(mouse.ix, mouse.iy);
        u.uMouseK.value = reduceMotion ? 0 : mouse.k;
        group.rotation.y = mouse.x * 0.32 + (reduceMotion ? 0 : Math.sin(u.uTime.value * 0.35) * 0.06);
        group.rotation.x = mouse.y * 0.14;
        renderer.render(scene, camera);
      }
      requestAnimationFrame(loop);
    }).catch(() => {});
  }
})();
