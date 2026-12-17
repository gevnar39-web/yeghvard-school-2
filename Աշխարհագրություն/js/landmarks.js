/* Detailed 3D models for the map. Every model stands on a round plate with radius 1.
   window.Landmarks(THREE) -> { make(id), tower(clockTexture) }
   make(id) returns { group, top, setGrow(0..1), update(time, dt) } */
window.Landmarks = function (THREE) {
  'use strict';
  const PI = Math.PI, V3 = THREE.Vector3;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const rr = (a, b) => a + rnd() * (b - a);
  const any = a => a[Math.floor(rnd() * a.length)];
  const smooth = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

  /* ---------- materials: buildings rise one after another (uK goes 0 -> 1) ---------- */
  function growHook(mat, u) {
    mat.onBeforeCompile = sh => {
      sh.uniforms.uK = u;
      sh.vertexShader = 'attribute vec2 aG;\nuniform float uK;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        'float gk = clamp(uK * 2.0 - aG.y, 0.0, 1.0); gk = 1.0 - pow(1.0 - gk, 3.0);\nvec3 transformed = vec3(position.x, aG.x + (position.y - aG.x) * max(gk, 0.001), position.z);');
    };
    return mat;
  }

  /* ---------- builder: puts many simple shapes into one mesh ---------- */
  class Builder {
    constructor() { this.p = []; this.n = []; this.c = []; this.g = []; this.m = new THREE.Matrix4(); this.depth = 0; this.grow = [0, 0]; }
    add(geo, color, x, y, z, rx, ry, rz, sx, sy, sz) {
      const g = geo.index ? geo.toNonIndexed() : geo;
      const m = new THREE.Matrix4().compose(new V3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ')), new V3(sx || 1, sy || 1, sz || 1));
      m.premultiply(this.m); g.applyMatrix4(m);
      const P = g.attributes.position.array, N = g.attributes.normal.array, col = new THREE.Color(color);
      for (let i = 0; i < P.length; i += 3) {
        this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(N[i], N[i + 1], N[i + 2]);
        this.c.push(col.r, col.g, col.b); this.g.push(this.grow[0], this.grow[1]);
      }
      geo.dispose(); return this;
    }
    /* local coordinates for one object; the outermost object decides when it rises */
    at(x, y, z, ry, fn) {
      const old = this.m, og = this.grow;
      this.m = old.clone().multiply(new THREE.Matrix4().makeRotationY(ry || 0).setPosition(x, y, z));
      if (!this.depth) this.grow = [y, Math.min(0.95, 0.12 + Math.hypot(x, z) * 0.55 + rnd() * 0.2)];
      this.depth++; fn(this); this.depth--; this.m = old; this.grow = og; return this;
    }
    tris(list, color) {           // list of [a,b,c] points, flat shaded
      const pos = [], nor = [], a = new V3(), b = new V3();
      list.forEach(t => {
        a.set(t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]); b.set(t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]); a.cross(b).normalize();
        t.forEach(q => { pos.push(q[0], q[1], q[2]); nor.push(a.x, a.y, a.z); });
      });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      return this.add(g, color);
    }
    /* y is always the bottom */
    box(w, h, d, x, y, z, c, ry) { return this.add(new THREE.BoxGeometry(w, h, d), c, x, (y || 0) + h / 2, z, 0, ry); }
    cyl(rt, rb, h, x, y, z, c, seg, ry) { return this.add(new THREE.CylinderGeometry(rt, rb, h, seg || 16), c, x, (y || 0) + h / 2, z, 0, ry); }
    cone(r, h, x, y, z, c, seg, ry) { return this.cyl(0.0001, r, h, x, y, z, c, seg || 12, ry); }
    pyr(w, h, x, y, z, c) { return this.add(new THREE.CylinderGeometry(0.0001, w * Math.SQRT1_2, h, 4), c, x, y + h / 2, z, 0, PI / 4); }
    ball(r, x, y, z, c, sy) { return this.add(new THREE.SphereGeometry(r, 10, 8), c, x, y, z, 0, 0, 0, 1, sy || 1, 1); }
    gable(w, h, d, x, y, z, c) {  // ridge along x
      const a = w / 2, b = d / 2, o = this.m; this.m = o.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z));
      const A = [-a, 0, b], B = [a, 0, b], C = [a, 0, -b], D = [-a, 0, -b], E = [-a, h, 0], F = [a, h, 0];
      this.tris([[A, B, F], [A, F, E], [C, D, E], [C, E, F], [B, C, F], [D, A, E]], c); this.m = o; return this;
    }
    bar(p, q, r, c) {             // thin rod between two points
      const a = new V3(...p), b = new V3(...q), d = b.clone().sub(a), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, 6);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()));
      return this.add(g, c, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
    }
    pane(w, h, x, y, z, ry, c) { return this.add(new THREE.PlaneGeometry(w, h), c, x, y, z, 0, ry); }
    windows(w, h, d, y, rows, cf, cs, o) {
      o = o || {}; const ww = o.w || Math.min(0.022, w / cf * 0.5), wh = o.h || h / rows * 0.55, e = 0.0015;
      const col = () => o.c || (rnd() < 0.3 ? 0xffdc8c : 0x2d4558);
      for (let r = 0; r < rows; r++) {
        const yy = y + h * (r + 0.55) / rows;
        for (let i = 0; i < cf; i++) { const x = (i + 0.5) / cf * w - w / 2; this.pane(ww, wh, x, yy, d / 2 + e, 0, col()); this.pane(ww, wh, x, yy, -d / 2 - e, PI, col()); }
        for (let i = 0; i < cs; i++) { const z = (i + 0.5) / cs * d - d / 2; this.pane(ww, wh, w / 2 + e, yy, z, PI / 2, col()); this.pane(ww, wh, -w / 2 - e, yy, z, -PI / 2, col()); }
      }
      return this;
    }
    house(w, h, d, o) {
      o = o || {}; const wall = o.wall || 0xd8c9a8, roof = o.roof || 0x5a4a44, rh = o.rh || d * 0.5;
      this.box(w, h, d, 0, 0, 0, wall);
      this.windows(w, h, d, 0, o.rows || 2, o.cols || 3, o.sides || 1);
      this.box(w * 0.14, h / (o.rows || 2) * 0.62, 0.004, 0, 0, d / 2 + 0.001, o.door || 0x6b3a2a);
      this.gable(w * 1.04, rh, d * 1.14, 0, h, 0, roof);
      if (o.chim !== 0) { this.box(w * 0.13, rh * 0.95, d * 0.2, -w * 0.36, h + rh * 0.35, 0, o.chimney || 0x8a5a45); if (w > 0.09) this.box(w * 0.13, rh * 0.95, d * 0.2, w * 0.36, h + rh * 0.35, 0, o.chimney || 0x8a5a45); }
      return this;
    }
    merlons(x1, z1, x2, z2, y, s, c) {
      const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(2, Math.round(L / (s * 2)));
      for (let i = 0; i <= n; i++) this.box(s, s * 1.1, s, x1 + (x2 - x1) * i / n, y, z1 + (z2 - z1) * i / n, c); return this;
    }
    wall(x1, z1, x2, z2, h, t, c, y) {
      y = y || 0; const L = Math.hypot(x2 - x1, z2 - z1), a = -Math.atan2(z2 - z1, x2 - x1);
      this.box(L + t, h, t, (x1 + x2) / 2, y, (z1 + z2) / 2, c, a); return this.merlons(x1, z1, x2, z2, y + h, t * 0.62, c);
    }
    turret(r, h, x, y, z, c, roof) {
      this.cyl(r, r * 1.06, h, x, y, z, c, 14); this.cyl(r * 1.16, r * 1.16, r * 0.35, x, y + h, z, c, 14);
      for (let i = 0; i < 8; i++) { const a = i * PI / 4; this.box(r * 0.4, r * 0.4, r * 0.4, x + Math.cos(a) * r, y + h + r * 0.35, z + Math.sin(a) * r, c, -a); }
      for (let i = 0; i < 4; i++) { const a = i * PI / 2 + 0.5; this.pane(r * 0.22, r * 0.75, x + Math.sin(a) * r * 1.06, y + h * 0.6, z + Math.cos(a) * r * 1.06, a, 0x26323c); }
      if (roof) this.cone(r * 1.05, r * 1.9, x, y + h + r * 0.35, z, roof, 14); return this;
    }
    keep(w, h, x, y, z, c, rows) {  // square castle tower with battlements
      return this.in(x, y, z, 0, () => {
        this.box(w, h, w, 0, 0, 0, c); this.windows(w, h, w, 0, rows || 3, 2, 2, { w: w * 0.09, h: h / (rows || 3) * 0.4, c: 0x26323c });
        const a = w / 2 - w * 0.05; this.merlons(-a, a, a, a, h, w * 0.09, c); this.merlons(-a, -a, a, -a, h, w * 0.09, c); this.merlons(a, -a, a, a, h, w * 0.09, c); this.merlons(-a, -a, -a, a, h, w * 0.09, c);
        [[a, a], [a, -a], [-a, a], [-a, -a]].forEach(p => { this.box(w * 0.22, h * 1.13, w * 0.22, p[0], 0, p[1], c); });
      });
    }
    in(x, y, z, ry, fn) { const o = this.m; this.m = o.clone().multiply(new THREE.Matrix4().makeRotationY(ry || 0).setPosition(x, y, z)); fn(this); this.m = o; return this; }
    tree(x, y, z, s, pine) {
      return this.at(x, y, z, rr(0, 3), b => {
        if (pine) { b.cyl(0.006 * s, 0.008 * s, 0.03 * s, 0, 0, 0, 0x5b4130, 5); const c = any([0x28563a, 0x2f6344, 0x234c35]); b.cone(0.034 * s, 0.05 * s, 0, 0.022 * s, 0, c, 7); b.cone(0.027 * s, 0.045 * s, 0, 0.05 * s, 0, c, 7); b.cone(0.018 * s, 0.04 * s, 0, 0.077 * s, 0, c, 7); }
        else { b.cyl(0.005 * s, 0.008 * s, 0.045 * s, 0, 0, 0, 0x5b4130, 5); const c = any([0x4c8a48, 0x5b9a4f, 0x3f7a44]); b.add(new THREE.IcosahedronGeometry(0.034 * s, 0), c, 0, 0.065 * s, 0); b.add(new THREE.IcosahedronGeometry(0.024 * s, 0), c, 0.018 * s, 0.085 * s, 0.008 * s); }
      });
    }
    plate(ground) { this.grow = [0, -1]; this.cyl(1.04, 1.06, 0.035, 0, -0.04, 0, 0xc9a24a, 72); this.cyl(1, 1, 0.012, 0, -0.012, 0, ground, 72); return this; }
    band(z0, z1, c, y, R) {       // strip of the round plate between two lines
      R = R || 0.995; const t = [], n = 16, X = z => Math.sqrt(Math.max(0, R * R - z * z));
      for (let i = 0; i < n; i++) { const a = z0 + (z1 - z0) * i / n, b = z0 + (z1 - z0) * (i + 1) / n, A = [-X(a), y, a], B = [X(a), y, a], C = [X(b), y, b], D = [-X(b), y, b]; t.push([A, D, C], [A, C, B]); }
      return this.tris(t, c);
    }
    ribbon(pts, w, c, y) {        // road or river along points [x,z]
      const cv = new THREE.CatmullRomCurve3(pts.map(p => new V3(p[0], 0, p[1]))), n = pts.length * 8, t = []; let L = null;
      for (let i = 0; i <= n; i++) {
        const p = cv.getPoint(i / n), d = cv.getTangent(i / n), a = [p.x - d.z * w / 2, y, p.z + d.x * w / 2], b = [p.x + d.z * w / 2, y, p.z - d.x * w / 2];
        if (L) t.push([L[0], a, b], [L[0], b, L[1]]); L = [a, b];
      }
      return this.tris(t, c);
    }
    terrain(H, colour, n) {       // even grid stretched over the round plate
      const a = new V3(), b = new V3(), col = new THREE.Color(), P = (i, j) => { const u = i / n * 2 - 1, v = j / n * 2 - 1, x = u * Math.sqrt(1 - v * v / 2) * 0.99, z = v * Math.sqrt(1 - u * u / 2) * 0.99; return [x, H(x, z), z]; };
      const one = t => {
        a.set(t[1][0] - t[0][0], t[1][1] - t[0][1], t[1][2] - t[0][2]); b.set(t[2][0] - t[0][0], t[2][1] - t[0][1], t[2][2] - t[0][2]); a.cross(b).normalize();
        col.set(colour((t[0][0] + t[1][0] + t[2][0]) / 3, (t[0][1] + t[1][1] + t[2][1]) / 3, (t[0][2] + t[1][2] + t[2][2]) / 3, 1 - a.y));
        t.forEach(q => { this.p.push(q[0], q[1], q[2]); this.n.push(a.x, a.y, a.z); this.c.push(col.r, col.g, col.b); this.g.push(this.grow[0], this.grow[1]); });
      };
      let L = null;
      for (let i = 0; i <= n; i++) { const R = []; for (let j = 0; j <= n; j++) R.push(P(i, j)); if (L) for (let j = 0; j < n; j++) { const k = (i + j) % 2; if (k) { one([L[j], L[j + 1], R[j + 1]]); one([L[j], R[j + 1], R[j]]); } else { one([L[j], L[j + 1], R[j]]); one([L[j + 1], R[j + 1], R[j]]); } } L = R; }
      return this;
    }
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aG', new THREE.Float32BufferAttribute(this.g, 2)); return g;
    }
  }
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  function part(fn) { const b = new Builder(); fn(b); const m = new THREE.Mesh(b.geometry(), plain); m.castShadow = true; return m; }

  /* ---------- flags ---------- */
  const flagTex = {};
  function flagTexture(kind) {
    if (flagTex[kind]) return flagTex[kind];
    const c = document.createElement('canvas'); c.width = 120; c.height = 72; const x = c.getContext('2d');
    const line = (col, w, a) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); a.forEach(l => { x.moveTo(l[0], l[1]); x.lineTo(l[2], l[3]); }); x.stroke(); };
    const DI = [[0, 0, 120, 72], [120, 0, 0, 72]], CR = [[60, 0, 60, 72], [0, 36, 120, 36]];
    if (kind === 'scot') { x.fillStyle = '#005eb8'; x.fillRect(0, 0, 120, 72); line('#fff', 14, DI); }
    if (kind === 'uk') { x.fillStyle = '#012169'; x.fillRect(0, 0, 120, 72); line('#fff', 15, DI); line('#c8102e', 5, DI); line('#fff', 24, CR); line('#c8102e', 14, CR); }
    if (kind === 'eng') { x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 72); line('#ce1124', 14, CR); }
    if (kind === 'fr') { ['#0055a4', '#fff', '#ef4135'].forEach((k, i) => { x.fillStyle = k; x.fillRect(i * 40, 0, 40, 72); }); }
    if (kind === 'wales') {
      x.fillStyle = '#fff'; x.fillRect(0, 0, 120, 36); x.fillStyle = '#00ab39'; x.fillRect(0, 36, 120, 36);
      x.fillStyle = '#d30731'; x.beginPath();      // small red dragon
      [[18, 30], [26, 20], [36, 22], [40, 30], [50, 30], [56, 8], [66, 18], [78, 12], [76, 28], [88, 32], [98, 20], [104, 26], [98, 40], [86, 44], [90, 60], [80, 60], [74, 46], [58, 46], [56, 60], [46, 60], [46, 46], [36, 42], [28, 50], [24, 46], [30, 36]].forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.fill();
    }
    const t = new THREE.CanvasTexture(c); flagTex[kind] = t; return t;
  }

  /* ---------- one model = static mesh + moving parts ---------- */
  function model(top, build) {
    const group = new THREE.Group(), live = new THREE.Group(), u = { value: 1 }, ups = [], b = new Builder();
    const api = {
      b, live,
      on(fn) { ups.push(fn); },
      flag(kind, x, y, z, s) {
        const g = new THREE.PlaneGeometry(s, s * 0.6, 10, 1); g.translate(s / 2, 0, 0);
        const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: flagTexture(kind), side: THREE.DoubleSide })); m.position.set(x, y + s * 0.9, z); live.add(m);
        const pole = part(q => q.cyl(s * 0.025, s * 0.03, s * 1.3, x, y, z, 0xe8e8e8, 6)); live.add(pole);
        const base = g.attributes.position.array.slice();
        ups.push(t => { const a = g.attributes.position.array; for (let i = 0; i < a.length; i += 3) a[i + 2] = Math.sin(t * 6 - base[i] / s * 7) * 0.09 * base[i]; g.attributes.position.needsUpdate = true; });
      },
      smoke(getPos, n, size, rise, col) {
        const ps = []; for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6), new THREE.MeshBasicMaterial({ color: col || 0xf4f6f8, transparent: true, depthWrite: false })); m.userData.o = new V3(); m.userData.a = i / n; m.visible = false; live.add(m); ps.push(m); }
        ups.push((t, dt) => ps.forEach(m => { const d = m.userData; d.a += dt * 0.45; if (d.a >= 1 || !m.visible) { d.a %= 1; const p = getPos(); if (!p) { m.visible = false; return; } m.visible = true; d.o.copy(p); } m.position.set(d.o.x - d.a * rise * 0.6, d.o.y + d.a * rise, d.o.z); m.scale.setScalar(0.5 + d.a * 2); m.material.opacity = 0.6 * (1 - d.a); }));
      },
      clouds(list) {
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.82, roughness: 1 });
        list.forEach((c, i) => { const g = new THREE.Group(); [[0, 0, 0, 1], [0.9, -0.1, 0.1, 0.7], [-0.9, -0.12, 0, 0.75], [0.35, 0.32, -0.1, 0.7]].forEach(s => { const m = new THREE.Mesh(new THREE.SphereGeometry(c[3] * s[3], 12, 9), mat); m.position.set(s[0] * c[3], s[1] * c[3], s[2] * c[3]); m.scale.y = 0.62; g.add(m); }); live.add(g); ups.push(t => g.position.set(c[0] + Math.sin(t * 0.16 + i * 2) * 0.22, c[1] + Math.sin(t * 0.5 + i) * 0.012, c[2])); });
      },
      birds(n, r, y, cx, cz) {
        const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
        for (let i = 0; i < n; i++) {
          const g = new THREE.Group(), wing = s => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.008, 0, 0, 0.01, s * 0.032, 0, 0.004], 3)); const m = new THREE.Mesh(q, mat); g.add(m); return m; }, a = wing(1), c = wing(-1), ph = i * 1.7, R = r * (0.7 + rnd() * 0.5); live.add(g);
          ups.push(t => { const w = t * 0.5 + ph; g.position.set(cx + Math.cos(w) * R, y + Math.sin(t + ph) * 0.03, cz + Math.sin(w) * R * 0.7); g.rotation.y = -w; a.rotation.z = Math.sin(t * 9 + ph) * 0.6; c.rotation.z = -a.rotation.z; });
        }
      },
      /* objects one after another along path(u) -> V3; hidden outside 0..1 */
      convoy(objs, path, gap, speed, pingpong) {
        const p = new V3(), q = new V3(); objs.forEach(o => live.add(o)); const span = 1 + gap * objs.length;
        ups.push(t => {
          const back = pingpong && (t * speed % 2) > 1; let head = pingpong ? 1 - Math.abs(t * speed % 2 - 1) : t * speed % span;
          if (pingpong) head = gap * (objs.length - 1) + head * (1 - gap * (objs.length - 1));
          objs.forEach((o, i) => { const k = head - i * gap; o.visible = k >= 0 && k <= 1; if (!o.visible) return; path(k, p); path(Math.min(1, k + 0.01), q); if (k > 0.99) { q.copy(p); path(k - 0.01, p); const d = q.clone().sub(p); p.copy(q); q.add(d); } o.position.copy(p); const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z; o.rotation.set(0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), 'YXZ'); o.userData.back = back; });
        });
      }
    };
    build(api);
    const mesh = new THREE.Mesh(b.geometry(), growHook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide }), u));
    mesh.customDepthMaterial = growHook(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }), u);
    mesh.castShadow = mesh.receiveShadow = true; group.add(mesh, live);
    return {
      group, top,
      setGrow(k) { u.value = k; const s = smooth(0.75, 1, k); live.visible = s > 0.01; live.scale.setScalar(Math.max(0.01, s)); },
      update(t, dt) { if (live.visible) ups.forEach(f => f(t, dt)); }
    };
  }

  /* ---------- small moving things ---------- */
  const car = col => part(b => { b.box(0.034, 0.009, 0.017, 0, 0.004, 0, col); b.box(0.018, 0.008, 0.015, -0.002, 0.013, 0, 0x24333f); [[-0.01, 0.008], [0.01, 0.008], [-0.01, -0.008], [0.01, -0.008]].forEach(p => b.add(new THREE.CylinderGeometry(0.004, 0.004, 0.003, 8), 0x16191c, p[0], 0.004, p[1], PI / 2)); });
  const bus = () => part(b => { b.box(0.07, 0.044, 0.024, 0, 0.005, 0, 0xc8202a); b.windows(0.07, 0.04, 0.024, 0.007, 2, 5, 1, { c: 0x263844, w: 0.01, h: 0.011 }); b.box(0.066, 0.002, 0.022, 0, 0.049, 0, 0xf2f2f2); [[-0.022, 0.011], [0.022, 0.011], [-0.022, -0.011], [0.022, -0.011]].forEach(p => b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 8), 0x16191c, p[0], 0.006, p[1], PI / 2)); });
  const coach = (L, body, band, roof, nose) => part(b => {
    b.box(L, 0.034, 0.03, 0, 0.008, 0, body); b.box(L * 0.99, 0.004, 0.026, 0, 0.042, 0, roof); b.box(L * 0.9, 0.006, 0.02, 0, 0.002, 0, 0x2a2f33);
    b.box(L * 0.99, 0.006, 0.0312, 0, 0.013, 0, band); b.windows(L * 0.92, 0.02, 0.03, 0.02, 1, Math.round(L / 0.018), 1, { c: 0x1e2c36, w: 0.011, h: 0.01 });
    if (nose) b.add(new THREE.CylinderGeometry(0.004, 0.0185, 0.034, 4), nose, L / 2 + 0.015, 0.024, 0, PI / 4, 0, -PI / 2);
  });
  const steam = () => part(b => {
    b.box(0.085, 0.008, 0.024, 0, 0.008, 0, 0x1b1d1f); b.add(new THREE.CylinderGeometry(0.0135, 0.0135, 0.06, 14), 0x7d1f24, 0.012, 0.03, 0, 0, 0, PI / 2); b.add(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 14), 0x1b1d1f, 0.044, 0.03, 0, 0, 0, PI / 2);
    b.cyl(0.006, 0.0045, 0.018, 0.035, 0.041, 0, 0x1b1d1f, 10); b.ball(0.006, 0.012, 0.045, 0, 0xd4a72c); b.box(0.026, 0.034, 0.028, -0.029, 0.014, 0, 0x7d1f24); b.box(0.03, 0.003, 0.031, -0.029, 0.048, 0, 0x1b1d1f);
    [-0.02, 0, 0.02].forEach(x => [0.013, -0.013].forEach(z => b.add(new THREE.CylinderGeometry(0.009, 0.009, 0.003, 12), 0x9b2a2a, x, 0.009, z, PI / 2)));
  });
  const boat = (c, L) => part(b => {
    const w = L * 0.26; b.box(L * 0.8, L * 0.1, w, -L * 0.05, 0, 0, c); b.add(new THREE.CylinderGeometry(0.0001, w * 0.71, L * 0.24, 4), c, L * 0.44, L * 0.05, 0, PI / 4, 0, -PI / 2, 1, 1, 1);
    b.box(L * 0.82, L * 0.02, w * 1.04, -L * 0.05, L * 0.1, 0, 0xffffff); b.box(L * 0.6, L * 0.09, w * 0.82, -L * 0.08, L * 0.12, 0, 0xffffff); b.windows(L * 0.58, L * 0.09, w * 0.82, L * 0.12, 1, 8, 2, { c: 0x2b4558, w: L * 0.04, h: L * 0.035 }); b.box(L * 0.3, L * 0.07, w * 0.7, 0, L * 0.21, 0, 0xf3f5f7); b.cyl(L * 0.035, L * 0.045, L * 0.12, -L * 0.22, L * 0.2, 0, 0xd0342c, 10);
  });
  const street = (b, z, x0, x1, o) => {   // a terrace of different houses
    let x = x0; while (x < x1 - 0.04) { const w = rr(o.w[0], o.w[1]), h = rr(o.h[0], o.h[1]); b.at(x + w / 2, o.y ? o.y(x + w / 2) : 0, z, o.ry || 0, q => q.house(w * 0.96, h, o.d || 0.08, { wall: any(o.walls), roof: any(o.roofs), rows: o.rows || 2, cols: o.cols || 2, chimney: o.chimney, door: any([0x7a2e2a, 0x1f4a6b, 0x2c5a3c, 0x3a2a24]) })); x += w; }
  };

  /* ==================== EDINBURGH ==================== */
  function edinburgh() {
    return model(0.82, api => {
      const b = api.b; b.plate(0x79aa62);
      b.band(0.3, 0.41, 0x565b60, 0.003, 0.985); b.band(0.35, 0.356, 0xe9e6d8, 0.005, 0.97);           // Princes Street
      b.ribbon([[-0.95, 0.1], [-0.5, 0.2], [0, 0.17], [0.5, 0.16], [0.95, 0.12]], 0.05, 0x6f9d58, 0.003);
      // Castle Rock and the ridge of the Royal Mile
      const ridge = x => 0.3 * (1 - smooth(-0.2, 0.75, x));
      const H = (x, z) => {
        const d = Math.hypot((x + 0.42) / 1.15, (z + 0.2)), rock = 0.34 * (1 - smooth(0.2, 0.36, d)) + (d > 0.2 && d < 0.36 ? Math.sin(x * 60) * Math.cos(z * 55) * 0.02 : 0);
        const tail = x > -0.4 && x < 0.8 ? ridge(x) * (1 - smooth(0.11, 0.27, Math.abs(z + 0.2))) : 0;
        const seat = 0.36 * Math.pow(Math.max(0, 1 - Math.hypot(x - 0.6, z + 0.62) / 0.34), 1.1) + 0.2 * Math.max(0, 1 - Math.hypot(x - 0.38, z + 0.72) / 0.22);
        return Math.max(rock, tail, seat) * (1 - smooth(0.9, 0.99, Math.hypot(x, z))) + 0.001;
      };
      b.grow = [0, 0]; b.terrain(H, (x, y, z, s) => y < 0.01 ? 0x79aa62 : x < 0.0 && y < 0.328 && s > 0.2 ? any([0x5d5650, 0x6a625a, 0x4f4a46]) : s > 0.22 && y > 0.12 ? any([0x7d7a5e, 0x86805f]) : any([0x6d9c58, 0x78a660]), 72);
      // castle
      const st = 0xb3a58e, dk = 0x9c8f7b, sl = 0x4e565e;
      b.at(-0.42, 0.335, -0.2, 0, q => {
        const R = 0.19, n = 10, P = i => { const a = i / n * PI * 2 + 0.2; return [Math.cos(a) * R * 1.1, Math.sin(a) * R]; };
        for (let i = 0; i < n; i++) { const A = P(i), B = P(i + 1); q.wall(A[0], A[1], B[0], B[1], 0.05, 0.014, dk); }
        q.cyl(0.062, 0.068, 0.085, 0.135, 0, 0.055, st, 20); for (let i = 0; i < 14; i++) { const a = i / 14 * PI * 2; q.box(0.011, 0.012, 0.011, 0.135 + Math.cos(a) * 0.057, 0.085, 0.055 + Math.sin(a) * 0.057, st, -a); }   // Half Moon Battery
        q.in(0.06, 0.03, -0.02, 0.1, () => { q.house(0.15, 0.12, 0.06, { wall: st, roof: sl, rows: 3, cols: 5, chimney: dk }); });
        q.in(-0.06, 0.03, 0.06, 0.15, () => { q.house(0.14, 0.09, 0.055, { wall: 0xbcae95, roof: sl, rows: 2, cols: 5, chimney: dk }); });
        q.in(-0.09, 0.02, -0.07, -0.2, () => { q.house(0.13, 0.1, 0.06, { wall: st, roof: sl, rows: 3, cols: 4, chimney: dk }); });
        q.keep(0.062, 0.2, 0.0, 0.02, -0.03, st, 4); q.cyl(0.016, 0.018, 0.04, 0, 0.22, -0.03, dk, 8); q.cone(0.02, 0.035, 0, 0.26, -0.03, sl, 8);
        q.turret(0.022, 0.12, -0.16, 0, 0.07, dk); q.turret(0.022, 0.12, 0.02, 0, 0.16, dk); q.turret(0.02, 0.12, -0.13, 0, -0.13, dk);
        q.box(0.07, 0.085, 0.04, 0.2, -0.02, -0.02, dk); q.pane(0.022, 0.045, 0.2352, 0.012, -0.02, PI / 2, 0x2a211b); q.merlons(0.17, 0, 0.23, 0, 0.065, 0.009, dk);
      });
      api.flag('uk', -0.42, 0.65, -0.23, 0.1);
      // Old Town houses down the Royal Mile
      const wl = [0xbfae93, 0xa99a84, 0xc9b99b, 0x9d907e, 0xb79f84], rf = [0x4e565e, 0x5d5550, 0x46505a];
      [-0.115, -0.285].forEach(z => street(b, z, -0.1, 0.82, { w: [0.06, 0.09], h: [0.11, 0.18], d: 0.07, walls: wl, roofs: rf, rows: 4, cols: 3, chimney: 0x8d7f6c, y: x => H(x, z) - 0.01 }));
      // St Giles
      b.at(0.28, H(0.28, -0.2), -0.2, 0, q => { q.box(0.16, 0.08, 0.055, 0, 0, 0, 0x9a8d79); q.gable(0.16, 0.035, 0.06, 0, 0.08, 0, sl); q.box(0.05, 0.15, 0.05, 0, 0, 0, 0xa69883); q.windows(0.05, 0.15, 0.05, 0, 3, 1, 1, { c: 0x2a3640, w: 0.015, h: 0.03 }); for (let i = 0; i < 8; i++) { const a = i * PI / 4; q.bar([Math.cos(a) * 0.026, 0.15, Math.sin(a) * 0.026], [0, 0.2, 0], 0.004, 0x9a8d79); q.cone(0.005, 0.025, Math.cos(a) * 0.026, 0.15, Math.sin(a) * 0.026, 0x9a8d79, 5); } q.cone(0.01, 0.05, 0, 0.195, 0, 0x9a8d79, 8); });
      // New Town terrace in front, with gardens, Scott Monument and the Balmoral clock
      street(b, 0.53, -0.75, -0.02, { w: [0.1, 0.13], h: [0.1, 0.13], d: 0.1, walls: [0xcfc0a4, 0xc4b394, 0xd8cbb0], roofs: rf, rows: 3, cols: 4, chimney: 0xb29a7c });
      street(b, 0.53, 0.2, 0.76, { w: [0.1, 0.13], h: [0.1, 0.13], d: 0.1, walls: [0xcfc0a4, 0xc4b394, 0xd8cbb0], roofs: rf, rows: 3, cols: 4, chimney: 0xb29a7c });
      street(b, 0.76, -0.5, 0.55, { w: [0.09, 0.12], h: [0.07, 0.1], d: 0.09, walls: [0xd8cbb0, 0xc9b99b, 0xe0d6c0], roofs: rf, rows: 2, cols: 3, chimney: 0xb29a7c });
      b.at(0.08, 0, 0.24, 0, q => {
        const c = 0x5c544b; q.box(0.1, 0.012, 0.1, 0, 0, 0, 0x8a8175); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => { q.box(0.018, 0.1, 0.018, s[0] * 0.035, 0.012, s[1] * 0.035, c); q.cone(0.012, 0.06, s[0] * 0.035, 0.112, s[1] * 0.035, c, 4); q.bar([s[0] * 0.035, 0.07, s[1] * 0.035], [s[0] * 0.014, 0.15, s[1] * 0.014], 0.006, c); });
        q.box(0.05, 0.07, 0.05, 0, 0.1, 0, c); q.windows(0.05, 0.07, 0.05, 0.1, 1, 1, 1, { c: 0x23201d, w: 0.018, h: 0.045 }); q.box(0.034, 0.06, 0.034, 0, 0.17, 0, c); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => q.cone(0.007, 0.045, s[0] * 0.021, 0.17, s[1] * 0.021, c, 4)); q.cone(0.022, 0.14, 0, 0.23, 0, c, 8); q.box(0.018, 0.03, 0.014, 0, 0.014, 0, 0xf2efe8);
      });
      b.at(0.36, 0, 0.23, 0, q => { const c = 0xc2a97f; q.box(0.2, 0.12, 0.1, 0, 0, 0, c); q.windows(0.2, 0.12, 0.1, 0, 4, 8, 4); q.box(0.205, 0.008, 0.105, 0, 0.12, 0, 0xd6c096); q.gable(0.2, 0.03, 0.1, 0, 0.128, 0, sl); q.box(0.045, 0.21, 0.045, 0, 0, 0.03, c); q.box(0.05, 0.045, 0.05, 0, 0.21, 0.03, 0xd6c096); [0, 1, 2, 3].forEach(i => { const a = i * PI / 2; q.add(new THREE.CircleGeometry(0.017, 20), 0xfff8e0, Math.sin(a) * 0.0262, 0.233, 0.03 + Math.cos(a) * 0.0262, 0, a); q.pane(0.002, 0.013, Math.sin(a) * 0.0272, 0.238, 0.03 + Math.cos(a) * 0.0272, a, 0x222222); }); q.cyl(0.012, 0.024, 0.03, 0, 0.255, 0.03, sl, 12); q.cone(0.01, 0.035, 0, 0.285, 0.03, sl, 10); });
      for (let i = 0; i < 46; i++) { const x = rr(-0.85, 0.02), z = rr(0.17, 0.28); if (Math.hypot(x, z) < 0.93) b.tree(x, 0, z, rr(0.8, 1.15)); }
      for (let i = 0; i < 36; i++) { const a = rr(0, 6.28), r = rr(0.84, 0.94), x = Math.cos(a) * r, z = Math.sin(a) * r; if (Math.abs(z - 0.355) > 0.1 && H(x, z) < 0.05) b.tree(x, H(x, z), z, rr(0.8, 1.2)); }
      const tram = [0, 1, 2].map(i => coach(0.1, 0xf4f4f0, 0x8a1c2c, 0x3b4146, i ? 0 : 0x8a1c2c));
      api.convoy(tram, (k, o) => o.set(-0.9 + 1.8 * k, 0.006, 0.332), 0.058, 0.06);
      [[0xc0392b, 0], [0xf1c40f, 0.3], [0x2c6fa6, 0.6], [0xffffff, 0.8]].forEach(c => { const m = car(c[0]); api.live.add(m); api.on(t => { const k = (t * 0.08 + c[1]) % 1; m.position.set(0.9 - 1.8 * k, 0.005, 0.383); m.rotation.y = PI; }); });
      api.birds(6, 0.4, 0.78, -0.3, -0.15); api.clouds([[0.55, 0.72, -0.5, 0.07], [-0.75, 0.82, -0.45, 0.06]]);
    });
  }

  /* ==================== CARDIFF ==================== */
  function cardiff() {
    return model(0.66, api => {
      const b = api.b; b.plate(0x7fb266); b.grow = [0, -1];
      b.ribbon([[-0.5, -0.86], [-0.52, -0.5], [-0.3, -0.1], [-0.36, 0.3], [-0.2, 0.62], [-0.1, 0.96]], 0.13, 0x4f9fc4, 0.003);
      b.band(0.72, 0.99, 0x4f9fc4, 0.0035); b.band(0.7, 0.722, 0xb9ab92, 0.006, 0.99);
      b.ribbon([[-0.97, 0.12], [-0.4, 0.13], [0.2, 0.12], [0.96, 0.14]], 0.055, 0x565b60, 0.005);
      b.at(-0.33, 0, 0.125, 0, q => { q.box(0.24, 0.02, 0.07, 0, 0.004, 0, 0xc9bda4); q.box(0.24, 0.014, 0.005, 0, 0.024, 0.034, 0xb5a78c); q.box(0.24, 0.014, 0.005, 0, 0.024, -0.034, 0xb5a78c); });
      // castle: outer walls, moat, mound and the 12-sided keep
      const st = 0xb7a88d, w = [[0.0, -0.78], [0.62, -0.72], [0.66, -0.12], [-0.06, -0.12]];
      for (let i = 0; i < 4; i++) { const A = w[i], B = w[(i + 1) % 4], cx = (A[0] + B[0]) / 2, cz = (A[1] + B[1]) / 2; b.at(cx, 0, cz, 0, q => q.wall(A[0] - cx, A[1] - cz, B[0] - cx, B[1] - cz, 0.075, 0.02, st)); }
      [w[1], w[2], w[0]].forEach(p => b.at(p[0], 0, p[1], 0, q => q.turret(0.034, 0.11, 0, 0, 0, st)));
      b.grow = [0, 0]; b.cyl(0.215, 0.215, 0.004, 0.33, 0, -0.5, 0x4f9fc4, 40); b.cyl(0.075, 0.165, 0.13, 0.33, 0, -0.5, 0x6ea356, 32);
      b.at(0.33, 0.13, -0.5, 0, q => {
        const R = 0.068; for (let i = 0; i < 12; i++) { const a = i * PI / 6, c = (i + 1) * PI / 6; q.wall(Math.cos(a) * R, Math.sin(a) * R, Math.cos(c) * R, Math.sin(c) * R, 0.085, 0.01, 0xc4b699); q.pane(0.006, 0.026, Math.cos(a + PI / 12) * (R * 0.966 + 0.0062), 0.045, Math.sin(a + PI / 12) * (R * 0.966 + 0.0062), PI / 2 - a - PI / 12, 0x2a2a26); }
        q.box(0.045, 0.14, 0.035, 0, 0, 0.066, 0xc4b699); q.merlons(-0.018, 0.08, 0.018, 0.08, 0.14, 0.008, 0xc4b699); q.pane(0.016, 0.032, 0, 0.017, 0.0845, 0, 0x2a211b);
      });
      for (let i = 0; i < 12; i++) b.in(0.33, 0.011 * i, -0.335 - 0.0075 * i, 0, q => q.box(0.034, 0.011, 0.01, 0, 0, 0, 0xcfc5ae));
      // castle house with the coloured Clock Tower
      b.at(0.02, 0, -0.42, PI / 2, q => { q.house(0.3, 0.11, 0.07, { wall: 0xc9bb9d, roof: 0x58616a, rows: 3, cols: 8, chimney: 0xa99a80 }); q.keep(0.06, 0.19, 0.1, 0, -0.02, 0xbfb092, 3); q.turret(0.027, 0.17, -0.09, 0, -0.03, 0xbfb092, 0x58616a); });
      b.at(-0.06, 0, -0.12, 0, q => { q.box(0.07, 0.24, 0.07, 0, 0, 0, 0xc9bb9d); q.windows(0.07, 0.17, 0.07, 0, 3, 1, 1, { c: 0x2d3d49, w: 0.016, h: 0.03 }); q.box(0.078, 0.05, 0.078, 0, 0.19, 0, 0xa33b2f); [0, 1, 2, 3].forEach(i => { const a = i * PI / 2; q.add(new THREE.CircleGeometry(0.02, 22), 0xf7e7a8, Math.sin(a) * 0.0402, 0.215, Math.cos(a) * 0.0402, 0, a); q.pane(0.002, 0.016, Math.sin(a) * 0.0412, 0.221, Math.cos(a) * 0.0412, a, 0x1d2b50); }); q.box(0.07, 0.03, 0.07, 0, 0.24, 0, 0x2f5f9e); q.pyr(0.085, 0.07, 0, 0.27, 0, 0x58616a); q.pyr(0.03, 0.06, 0, 0.32, 0, 0xd4a72c); });
      // stadium
      b.at(-0.68, 0, -0.18, 0.15, q => {
        const prof = [[0.115, 0.012], [0.2, 0.1], [0.225, 0.105], [0.225, 0.0]].map(p => new THREE.Vector2(p[0], p[1]));
        q.add(new THREE.LatheGeometry(prof.slice(0, 2), 40), 0xb3202c, 0, 0, 0, 0, 0, 0, 1, 1, 1.15); q.add(new THREE.LatheGeometry(prof.slice(1), 40), 0xe3e7ea, 0, 0, 0, 0, 0, 0, 1, 1, 1.15);
        q.add(new THREE.RingGeometry(0.15, 0.232, 40), 0xf6f8fa, 0, 0.118, 0, -PI / 2, 0, 0, 1, 1.15, 1); for (let i = 0; i < 24; i++) { const a = i * PI / 12; q.box(0.006, 0.1, 0.006, Math.cos(a) * 0.229, 0, Math.sin(a) * 0.229 * 1.15, 0x8b979f, -a); }
        q.box(0.15, 0.005, 0.2, 0, 0.006, 0, 0x3f9a4a); for (let i = 0; i < 5; i++) q.box(0.15, 0.0055, 0.018, 0, 0.0062, -0.08 + i * 0.04, 0x55b05c); q.box(0.15, 0.006, 0.002, 0, 0.0065, 0, 0xffffff);
        [0.092, -0.092].forEach(z => { q.box(0.002, 0.045, 0.002, -0.012, 0.01, z, 0xffffff); q.box(0.002, 0.045, 0.002, 0.012, 0.01, z, 0xffffff); q.box(0.024, 0.002, 0.002, 0, 0.025, z, 0xffffff); });
        [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => { const B = [s[0] * 0.19, 0, s[1] * 0.23], T = [s[0] * 0.25, 0.3, s[1] * 0.29]; q.bar(B, T, 0.006, 0xffffff); q.bar(T, [s[0] * 0.07, 0.12, s[1] * 0.19], 0.002, 0xdfe5ea); q.bar(T, [s[0] * 0.16, 0.12, s[1] * 0.06], 0.002, 0xdfe5ea); q.bar(T, [s[0] * 0.24, 0.0, s[1] * 0.34], 0.002, 0xdfe5ea); });
      });
      // Wales Millennium Centre by the bay
      b.at(0.42, 0, 0.58, 0, q => {
        q.box(0.42, 0.05, 0.15, 0, 0, -0.01, 0x5f6670); for (let i = 0; i < 5; i++) q.box(0.424, 0.004, 0.154, 0, 0.006 + i * 0.01, -0.01, any([0x7b6c7c, 0x6a7a80, 0x566069]));
        const g = new THREE.SphereGeometry(0.15, 30, 12, 0, PI * 2, 0, PI / 2); q.add(g, 0xb98345, 0, 0.03, -0.01, 0, 0, 0, 1.15, 1.0, 0.62);
        for (let r = 0; r < 2; r++) for (let i = 0; i < 11 - r * 2; i++) { const a = (i - (10 - r * 2) / 2) * 0.16, y = 0.105 - r * 0.032, k = Math.sqrt(Math.max(0, 1 - Math.pow((y - 0.03) / 0.15, 2))); q.pane(0.016, 0.02, Math.sin(a) * 0.1725 * k, y, -0.01 + Math.cos(a) * 0.093 * k + 0.004, a * 0.6, 0xffe6a0); }
        q.box(0.14, 0.03, 0.02, 0, 0, 0.083, 0x9fc7d8);
      });
      // red Pierhead Building
      b.at(0.04, 0, 0.6, 0, q => { q.house(0.12, 0.09, 0.08, { wall: 0xa8402f, roof: 0x7a3026, rows: 3, cols: 5, chimney: 0x8a3427 }); q.box(0.034, 0.17, 0.034, 0.045, 0, 0.03, 0xa8402f); q.add(new THREE.CircleGeometry(0.012, 18), 0xfff6da, 0.045, 0.145, 0.0482); q.merlons(0.031, 0.045, 0.059, 0.045, 0.17, 0.006, 0xc25a45); q.pyr(0.034, 0.03, 0.045, 0.17, 0.03, 0x7a3026); });
      const W = [0xe8dcc4, 0xc98f7a, 0xd9c48f, 0xa9c3cf, 0xe4b9a6, 0xb86a55], R = [0x5b5f66, 0x6b5148, 0x4d545b];
      street(b, 0.25, -0.14, 0.9, { w: [0.07, 0.1], h: [0.07, 0.1], d: 0.08, walls: W, roofs: R, cols: 2 }); street(b, 0.4, -0.1, 0.84, { w: [0.07, 0.1], h: [0.07, 0.1], d: 0.08, walls: W, roofs: R, cols: 2 });
      street(b, 0.27, -0.88, -0.5, { w: [0.07, 0.1], h: [0.07, 0.09], d: 0.08, walls: W, roofs: R, cols: 2 }); street(b, 0.43, -0.82, -0.46, { w: [0.07, 0.1], h: [0.07, 0.09], d: 0.08, walls: W, roofs: R, cols: 2 });
      for (let i = 0; i < 80; i++) { const a = rr(0, 6.28), r = rr(0.1, 0.93), x = Math.cos(a) * r, z = Math.sin(a) * r; const river = x > -0.62 && x < -0.2, inC = x > 0.08 && x < 0.6 && z < -0.18 && z > -0.7 && Math.hypot(x - 0.33, z + 0.5) > 0.24; if (z < -0.16 && !river && (inC ? rnd() < 0.5 : (x > 0.72 || z < -0.82 || (x < -0.6 && z < -0.52)))) b.tree(x, 0, z, rr(0.8, 1.3)); }
      api.flag('wales', 0.33, 0.26, -0.5, 0.13); api.flag('wales', 0.75, 0.0, 0.64, 0.09);
      [boat(0x1f5f8b, 0.15), boat(0xffffff, 0.1)].forEach((m, i) => { api.live.add(m); api.on(t => { const k = Math.sin(t * (0.16 + i * 0.06) + i * 2); m.position.set(k * 0.42, 0.005 + Math.sin(t * 2 + i) * 0.002, 0.79 + i * 0.08); m.rotation.y = Math.cos(t * (0.16 + i * 0.06) + i * 2) > 0 ? 0 : PI; }); });
      [[0xd63031, 0, 1], [0xf5f5f5, 0.4, 1], [0x2c6fa6, 0.7, 1], [0x27ae60, 0.2, -1], [0xf39c12, 0.65, -1]].forEach(c => { const m = car(c[0]); api.live.add(m); api.on(t => { const k = (t * 0.07 + c[1]) % 1, x = c[2] * (-0.9 + 1.8 * k); m.position.set(x, x > -0.45 && x < -0.21 ? 0.025 : 0.006, 0.128 + c[2] * 0.013); m.rotation.y = c[2] > 0 ? 0 : PI; }); });
      api.birds(5, 0.35, 0.5, 0.2, 0.5); api.clouds([[0.6, 0.62, -0.55, 0.06], [-0.6, 0.6, -0.6, 0.07]]);
    });
  }

  /* ---------- mountains ---------- */
  const bump = (x, z, cx, cz, r, h, p) => h * Math.pow(Math.max(0, 1 - Math.hypot(x - cx, z - cz) / r), p || 1.15);
  const rough = (x, z) => Math.sin(x * 17 + z * 9) * Math.cos(z * 21 - x * 6) * 0.5 + Math.sin(x * 37 - z * 31) * 0.28 + Math.cos(x * 61 + z * 53) * 0.14;
  const rim = (x, z) => 1 - smooth(0.86, 0.98, Math.hypot(x, z));

  function nevis() {
    const H = (x, z) => { const h = Math.max(bump(x, z, -0.05, -0.28, 0.66, 0.78, 1.25), bump(x, z, 0.42, -0.4, 0.46, 0.46), bump(x, z, -0.52, -0.4, 0.42, 0.4), bump(x, z, 0.12, -0.62, 0.4, 0.48)); return Math.max(0.001, (h + rough(x, z) * Math.min(h, 0.22) * 0.32) * rim(x, z)); };
    return model(1.0, api => {
      const b = api.b; b.plate(0x7da35c); b.grow = [0, 0];
      b.terrain(H, (x, y, z, s) => y > 0.5 + rough(x * 2, z) * 0.06 ? any([0xffffff, 0xf2f6fa, 0xe6edf3]) : y > 0.3 ? any([0x8b8782, 0x7b7772, 0x96918a]) : y > 0.15 ? any([0x8d8358, 0x7f7c55, 0x98895f]) : y > 0.012 ? any([0x6f9550, 0x658c4b]) : 0x7da35c, 76);
      b.grow = [0, -1]; b.ribbon([[-0.72, 0.64], [-0.3, 0.8], [0.2, 0.78], [0.66, 0.68]], 0.17, 0x3f86ad, 0.004); b.ribbon([[0.1, 0.2], [0.02, 0.4], [0.06, 0.6], [0.0, 0.76]], 0.035, 0x5aa3c6, 0.0035);
      // cairn on the top
      b.at(-0.05, H(-0.05, -0.28) - 0.01, -0.28, 0, q => { q.cone(0.022, 0.045, 0, 0, 0, 0x6c6863, 7); q.box(0.03, 0.018, 0.022, 0.045, -0.012, 0.005, 0x7c776f); });
      // Glenfinnan Viaduct
      const R = 1.5, N = 15, A0 = 0.46, path = (k, o) => { const a = -A0 + 2 * A0 * k; return o.set(Math.sin(a) * R, 0.152, -0.92 + Math.cos(a) * R - 0.06); };
      for (let i = 0; i < N; i++) {
        const k0 = (i + 0.5) / N, p = path(k0, new V3()), a = -A0 + 2 * A0 * k0, sw = 2 * A0 * R / N, s = new THREE.Shape();
        s.moveTo(-sw / 2, 0); s.lineTo(-sw / 2, 0.15); s.lineTo(sw / 2, 0.15); s.lineTo(sw / 2, 0); s.lineTo(sw / 2 - 0.013, 0); s.lineTo(sw / 2 - 0.013, 0.095); s.absarc(0, 0.095, sw / 2 - 0.013, 0, PI, false); s.lineTo(-sw / 2 + 0.013, 0); s.closePath();
        b.at(p.x, 0, p.z, a, q => { q.add(new THREE.ExtrudeGeometry(s, { depth: 0.036, bevelEnabled: false, curveSegments: 8 }), i % 2 ? 0xb4aea3 : 0xaaa499, 0, 0, -0.018); q.box(sw * 1.02, 0.012, 0.004, 0, 0.15, 0.02, 0xc3bdb1); q.box(sw * 1.02, 0.012, 0.004, 0, 0.15, -0.02, 0xc3bdb1); });
      }
      [0, 1].forEach(k => { const p = path(k, new V3()); b.at(p.x * 1.08, 0, p.z - 0.02, k ? A0 : -A0, q => q.box(0.16, 0.15, 0.08, 0, 0, 0, 0x7a9a55)); });
      const tr = [steam(), coach(0.095, 0x7d1f24, 0xe0c27a, 0x3a3a3a), coach(0.095, 0x7d1f24, 0xe0c27a, 0x3a3a3a), coach(0.095, 0x7d1f24, 0xe0c27a, 0x3a3a3a)];
      api.convoy(tr, path, 0.078, 0.09);
      const sp = new V3(); api.smoke(() => { if (!tr[0].visible) return null; return sp.copy(tr[0].position).add(new V3(0.03, 0.06, 0)); }, 12, 0.014, 0.16);
      // Fort William cottages, forest, boat
      [[-0.52, 0.5, 0.3], [-0.64, 0.45, -0.2], [-0.42, 0.9, 0.1], [0.45, 0.83, -0.2], [0.32, 0.9, 0.2], [0.62, 0.5, 0.3], [0.74, 0.42, -0.3]].forEach(h => b.at(h[0], 0, h[1], h[2], q => q.house(0.085, 0.042, 0.052, { wall: any([0xf4f1ea, 0xe9e2d2]), roof: 0x4d545b, rows: 1, cols: 3, chimney: 0xd8d2c4 })));
      for (let i = 0; i < 230; i++) { const x = rr(-0.93, 0.93), z = rr(-0.2, 0.93), y = H(x, z); if (Math.hypot(x, z) < 0.94 && y < 0.2 && (z < 0.36 && z > 0.02 || z > 0.88 || Math.abs(x) > 0.72 && z < 0.56) && Math.abs(x - 0.07) > 0.05) b.tree(x, y - 0.004, z, rr(0.7, 1.25), true); }
      const bt = boat(0xffffff, 0.08); api.live.add(bt); api.on(t => { bt.position.set(Math.sin(t * 0.15) * 0.3, 0.005, 0.79 + Math.sin(t * 0.15) * -0.01); bt.rotation.y = Math.cos(t * 0.15) > 0 ? 0 : PI; });
      api.clouds([[-0.3, 0.6, 0.0, 0.07], [0.4, 0.66, -0.15, 0.08], [0.0, 0.9, -0.5, 0.06]]); api.birds(3, 0.3, 0.55, 0.1, 0.2);
    });
  }

  function snowdon() {
    const H = (x, z) => {
      const ridge = (ax, az, bx, bz, h0, h1, w) => { const dx = bx - ax, dz = bz - az, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), d = Math.hypot(x - ax - dx * k, z - az - dz * k); return (h0 + (h1 - h0) * k) * Math.pow(Math.max(0, 1 - d / w), 1.25); };
      const h = Math.max(bump(x, z, 0, -0.3, 0.6, 0.72, 1.2), ridge(0, -0.3, 0.62, -0.42, 0.62, 0.34, 0.34), ridge(0, -0.3, -0.62, 0.12, 0.66, 0.1, 0.36), ridge(0, -0.3, 0.42, 0.16, 0.6, 0.26, 0.3));
      const lake = smooth(0.05, 0.17, Math.hypot(x - 0.36, (z + 0.12) * 1.1)); return Math.max(0.001, (h * (0.35 + 0.65 * lake) + rough(x, z) * Math.min(h, 0.2) * 0.26) * rim(x, z));
    };
    return model(0.95, api => {
      const b = api.b; b.plate(0x86b064); b.grow = [0, 0];
      b.terrain(H, (x, y, z) => y > 0.6 ? any([0xdfe5ea, 0xb9bbb8, 0xa29f98]) : y > 0.34 ? any([0x8a8c84, 0x7a7d76, 0x94948a]) : y > 0.15 ? any([0x7f9257, 0x8a9a5e, 0x74884f]) : y > 0.012 ? any([0x76a257, 0x6c994f]) : 0x86b064, 76);
      const ly = H(0.36, -0.12) + 0.03; b.cyl(0.085, 0.085, 0.004, 0.36, ly, -0.12, 0x2f86a8, 24); b.grow = [0, -1]; b.ribbon([[0.3, 0.62], [0.5, 0.55], [0.72, 0.5]], 0.15, 0x3f86ad, 0.004);
      // summit station
      const ty = H(0, -0.3); b.at(0.0, ty - 0.02, -0.3, 0.3, q => { q.box(0.13, 0.035, 0.05, 0, 0, 0, 0x8d8a83); q.windows(0.13, 0.03, 0.05, 0.004, 1, 7, 2, { c: 0x2c4a5c, w: 0.014, h: 0.016 }); q.box(0.14, 0.006, 0.058, 0, 0.035, 0, 0x6d6a64); q.cone(0.02, 0.05, -0.085, 0.012, 0, 0x75716a, 7); });
      // rack railway up the long ridge
      const pts = [[-0.86, 0.36], [-0.74, 0.2], [-0.6, 0.1], [-0.46, 0.02], [-0.32, -0.08], [-0.2, -0.16], [-0.1, -0.23]].map(p => new V3(p[0], Math.max(0.006, H(p[0], p[1])) + 0.016, p[1])), cv = new THREE.CatmullRomCurve3(pts);
      for (let i = 0; i < 70; i++) { const p = cv.getPoint(i / 70), d = cv.getTangent(i / 70); b.at(p.x, p.y - 0.012, p.z, -Math.atan2(d.z, d.x), q => { q.box(0.02, 0.009, 0.04, 0, 0, 0, 0x8b8378); q.box(0.005, 0.012, 0.034, 0, 0, 0, 0x5b4636); }); }
      for (let i = 0; i < 60; i++) { const p = cv.getPoint(i / 60), q = cv.getPoint((i + 1) / 60); [0.01, -0.01].forEach(o => b.bar([p.x, p.y + 0.002, p.z + o], [q.x, q.y + 0.002, q.z + o], 0.0016, 0x4a4f54)); }
      const tr = [steam(), coach(0.09, 0xb3202c, 0xf1e3b4, 0xf4f4f0)]; tr[0].scale.setScalar(0.8); tr[1].scale.setScalar(0.8); api.convoy(tr, (k, o) => cv.getPoint(k, o), 0.085, 0.07, true);
      const sp = new V3(); api.smoke(() => sp.copy(tr[0].position).add(new V3(0.02, 0.05, 0)), 10, 0.012, 0.13);
      // village, walls, sheep
      const wl = [0xf1eee6, 0x9c9a94, 0xb5b0a6, 0xe7dcc6]; street(b, 0.5, -0.72, -0.12, { w: [0.08, 0.1], h: [0.055, 0.07], d: 0.065, walls: wl, roofs: [0x4b4f63, 0x565a6b], rows: 2, cols: 3, chimney: 0x8f8c86 }); street(b, 0.66, -0.6, 0.06, { w: [0.08, 0.1], h: [0.055, 0.07], d: 0.065, walls: wl, roofs: [0x4b4f63, 0x565a6b], rows: 2, cols: 3, chimney: 0x8f8c86 });
      b.grow = [0, -1]; b.ribbon([[-0.82, 0.55], [-0.4, 0.58], [0.1, 0.58], [0.22, 0.75]], 0.03, 0x8d8a80, 0.004);
      b.at(-0.2, 0, 0.8, 0, q => { q.box(0.1, 0.05, 0.055, 0, 0, 0, 0x9c9a94); q.gable(0.104, 0.035, 0.062, 0, 0.05, 0, 0x4b4f63); q.box(0.035, 0.1, 0.035, -0.06, 0, 0, 0xa8a59d); q.pyr(0.04, 0.06, -0.06, 0.1, 0, 0x4b4f63); q.windows(0.1, 0.045, 0.055, 0, 1, 4, 1, { c: 0x35506a, w: 0.01, h: 0.024 }); });
      for (let i = 0; i < 22; i++) { const x = rr(0.0, 0.75), z = rr(0.32, 0.45); b.at(x, H(x, z), z, rr(0, 6), q => { q.ball(0.011, 0, 0.013, 0, 0xfaf8f2, 0.8); q.ball(0.0055, 0.012, 0.017, 0, 0x2b2825); [[-0.005, 0.004], [0.005, 0.004], [-0.005, -0.004], [0.005, -0.004]].forEach(p => q.box(0.002, 0.008, 0.002, p[0], 0, p[1], 0x2b2825)); }); }
      [[0.0, 0.31, 0.78, 0.29], [0.0, 0.47, 0.5, 0.48]].forEach(w => { for (let i = 0; i < 30; i++) { const k = i / 30, x = w[0] + (w[2] - w[0]) * k, z = w[1] + (w[3] - w[1]) * k; b.box(0.026, 0.012, 0.007, x, H(x, z), z, any([0x8f8c86, 0x7d7a74])); } });
      for (let i = 0; i < 130; i++) { const x = rr(-0.92, 0.92), z = rr(0.1, 0.92), y = H(x, z); if (Math.hypot(x, z) < 0.94 && y < 0.12 && (z > 0.86 || x > 0.78 || x < -0.76 && z > 0.42 || x > 0.32 && z > 0.68)) b.tree(x, y - 0.003, z, rr(0.7, 1.2), rnd() < 0.5); }
      api.flag('wales', 0.07, ty + 0.0, -0.3, 0.1); api.clouds([[0.45, 0.62, -0.3, 0.08], [-0.45, 0.6, -0.35, 0.07], [0.1, 0.88, -0.55, 0.06]]); api.birds(4, 0.3, 0.5, 0.2, 0.1);
    });
  }

  /* ==================== DOVER ==================== */
  function dover() {
    return model(0.85, api => {
      const b = api.b; b.plate(0x3f8fb8); b.grow = [0, 0];
      const edge = x => 0.12 + Math.sin(x * 5) * 0.05 + Math.sin(x * 13 + 1) * 0.022, top = x => 0.26 + Math.sin(x * 4 + 1) * 0.025, n = 60, T = [], W = [], W2 = [], G = [];
      for (let i = 0; i < n; i++) {
        const x0 = -0.97 + 1.94 * i / n, x1 = -0.97 + 1.94 * (i + 1) / n, r = x => Math.sqrt(0.985 * 0.985 - x * x), f = (x, y) => { const e = Math.min(r(x), edge(x)) + (top(x) - y) * 0.12 + Math.sin(x * 60 + y * 40) * 0.008; return [x, y, e]; };
        const mid = top(x0) * 0.5, Q = (a, c, d, e, o) => o.push([a, c, d], [a, d, e]);
        Q(f(x0, 0), f(x1, 0), f(x1, mid), f(x0, mid), i % 2 ? W : W2); Q(f(x0, mid), f(x1, mid), f(x1, top(x1)), f(x0, top(x0)), i % 3 ? W : W2);
        const B0 = [x0, 0.25, -r(x0)], B1 = [x1, 0.25, -r(x1)]; Q(f(x0, top(x0)), f(x1, top(x1)), B1, B0, T); Q([x1, 0, -r(x1)], [x0, 0, -r(x0)], B0, B1, G);
      }
      b.tris(T, 0x78ac5c); b.tris(W, 0xf7f6ef); b.tris(W2, 0xe6e4d9); b.tris(G, 0xd9d6c8);
      b.grow = [0, -1]; b.band(0.2, 0.245, 0xe2d7b4, 0.004, 0.97);
      const gy = 0.252;
      // castle
      const st = 0xbcae92;
      b.at(-0.28, gy + 0.005, -0.34, 0, q => {
        const ring = (R, n, h, t, tw) => { for (let i = 0; i < n; i++) { const a = i / n * PI * 2, c = (i + 1) / n * PI * 2, A = [Math.cos(a) * R * 1.15, Math.sin(a) * R], B = [Math.cos(c) * R * 1.15, Math.sin(c) * R]; q.wall(A[0], A[1], B[0], B[1], h, t, st); if (tw) q.turret(tw, h * 1.4, A[0], 0, A[1], 0xb0a286); } };
        q.cyl(0.33, 0.36, 0.012, 0, 0, 0, 0x6ea356, 32); ring(0.29, 12, 0.055, 0.016, 0.022); q.cyl(0.18, 0.2, 0.03, 0, 0, 0, 0x7bb062, 24); q.in(0, 0.02, 0, 0, () => ring(0.155, 10, 0.07, 0.014, 0.018));
        q.keep(0.15, 0.2, 0, 0.03, 0, 0xc9bb9e, 4); q.keep(0.07, 0.12, 0.1, 0.03, 0.03, 0xbfb092, 2); q.in(-0.02, 0.012, 0.235, 0, () => { q.box(0.08, 0.1, 0.05, 0, 0, 0.04, st); q.pane(0.026, 0.05, 0, 0.026, 0.0655, 0, 0x2a211b); q.merlons(-0.034, 0.062, 0.034, 0.062, 0.1, 0.01, st); });
        q.in(0.19, 0.01, -0.03, 0.4, () => { q.box(0.1, 0.06, 0.045, 0, 0, 0, 0xa99d84); q.gable(0.104, 0.03, 0.05, 0, 0.06, 0, 0x6c4a3c); q.box(0.04, 0.11, 0.04, 0, 0, 0, 0xa99d84); });
      });
      api.flag('eng', -0.28, gy + 0.25, -0.34, 0.12);
      // lighthouse
      b.at(0.62, gy + 0.005, -0.12, 0, q => { q.box(0.1, 0.045, 0.07, -0.07, 0, 0, 0xffffff); q.gable(0.104, 0.03, 0.076, -0.07, 0.045, 0, 0x4d545b); q.cyl(0.032, 0.042, 0.19, 0, 0, 0, 0xffffff, 8); [0.05, 0.1, 0.15].forEach(y => q.pane(0.01, 0.018, 0, y, 0.0395 - y * 0.05, 0, 0x2d4558)); q.cyl(0.044, 0.04, 0.01, 0, 0.19, 0, 0xe9e9e9, 16); for (let i = 0; i < 12; i++) { const a = i * PI / 6; q.bar([Math.cos(a) * 0.042, 0.2, Math.sin(a) * 0.042], [Math.cos(a) * 0.042, 0.218, Math.sin(a) * 0.042], 0.001, 0x333333); } q.cyl(0.02, 0.02, 0.036, 0, 0.2, 0, 0xfff0a8, 12); q.cone(0.028, 0.026, 0, 0.236, 0, 0x2f3b45, 12); });
      const bm = new THREE.Group(); bm.position.set(0.62, gy + 0.222, -0.12); api.live.add(bm);
      [0, PI].forEach(r => { const c = new THREE.ConeGeometry(0.07, 0.5, 18, 1, true); c.translate(0, -0.25, 0); c.rotateZ(PI / 2); const m = new THREE.Mesh(c, new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide })); m.rotation.y = r; bm.add(m); }); api.on(t => { bm.rotation.y = t * 0.9; });
      // town on the cliff and below it, port with ferries
      const wl = [0xf0e8da, 0xd8a58d, 0xe9d7a8, 0xc7d6dc, 0xb5674f], rf = [0x7a4a3b, 0x5b5f66, 0x8a5544];
      [[-0.62, 0.1, 0.45], [-0.72, 0.08, 0.36], [-0.85, 0.15, 0.38]].forEach(r => street(b, r[0], r[1], r[2] + 0.2, { w: [0.07, 0.09], h: [0.055, 0.08], d: 0.07, walls: wl, roofs: rf, rows: 2, cols: 2, y: () => gy }));
      b.at(-0.35, 0, 0.36, 0, q => { const c = 0xb9bcbd; q.box(0.5, 0.022, 0.16, 0, 0, 0, c); q.box(0.06, 0.022, 0.36, 0.1, 0, 0.24, c); q.box(0.34, 0.022, 0.05, 0.24, 0, 0.41, c); q.box(0.2, 0.055, 0.07, -0.1, 0.022, -0.02, 0xe9edf0); q.windows(0.2, 0.05, 0.07, 0.024, 2, 9, 3, { c: 0x2c5f86, w: 0.014, h: 0.013 }); q.box(0.21, 0.006, 0.08, -0.1, 0.077, -0.02, 0x1f5f8b); for (let i = 0; i < 14; i++) q.box(0.03, 0.014, 0.014, -0.2 + (i % 7) * 0.05, 0.022, 0.035 + Math.floor(i / 7) * 0.024, any([0xc0392b, 0xf5f5f5, 0x2c6fa6, 0xf1c40f, 0x444444])); [[-0.22, 0.07], [0.02, 0.07], [0.1, 0.3]].forEach(p => { q.cyl(0.002, 0.003, 0.08, p[0], 0.022, p[1], 0x53606a, 6); q.ball(0.006, p[0], 0.104, p[1], 0xfff0b0); }); q.turret(0.016, 0.05, 0.4, 0.02, 0.41, 0xd0342c); });
      const docked = boat(0x1f5f8b, 0.26); docked.position.set(-0.43, 0.002, 0.56); api.live.add(docked);
      const fa = boat(0x17466b, 0.28); api.live.add(fa); const w1 = new V3(0.55, 0, 0.72), w0 = new V3(0.1, 0, 0.46); api.on(t => { const k = (Math.sin(t * 0.25) + 1) / 2; fa.position.lerpVectors(w0, w1, k); fa.position.y = 0.003 + Math.sin(t * 2) * 0.002; fa.rotation.y = -Math.atan2(w1.z - w0.z, w1.x - w0.x) + (Math.cos(t * 0.25) > 0 ? 0 : PI); fa.rotation.z = Math.sin(t * 1.7) * 0.02; });
      const sp = new V3(); api.smoke(() => sp.copy(fa.position).add(new V3(0, 0.1, 0)), 8, 0.012, 0.12, 0xdfe5ea);
      for (let i = 0; i < 70; i++) { const x = rr(-0.85, 0.85), z = rr(-0.9, 0.02); if (Math.hypot(x, z) < 0.93 && Math.hypot((x + 0.28) / 1.15, z + 0.34) > 0.4 && !(x > 0.02 && x < 0.75 && z < -0.55) && Math.hypot(x - 0.6, z + 0.1) > 0.13) b.tree(x, gy, z, rr(0.8, 1.2)); }
      api.birds(8, 0.4, 0.42, 0.1, 0.35); api.clouds([[0.5, 0.75, -0.5, 0.07], [-0.6, 0.72, -0.6, 0.06]]);
    });
  }

  /* ---------- Channel Tunnel terminals (x always points to the sea) ---------- */
  function terminal(api, hillColour, body, band) {
    const b = api.b;
    const H = (x, z) => { const front = smooth(0.46, 0.53, x), h = (0.26 + Math.sin(z * 7 + x * 3) * 0.03) * front * (1 - smooth(0.42, 0.72, Math.abs(z + 0.02))); return Math.max(0.001, h * rim(x, z)); };
    b.grow = [0, 0]; b.terrain(H, (x, y) => y < 0.01 ? hillColour[0] : any(hillColour), 64);
    // portal wall with two round tunnels
    b.at(0.47, 0, 0, 0, q => {
      const c = 0xc9c7c0; q.box(0.04, 0.23, 0.62, 0, 0, 0, c); q.box(0.056, 0.016, 0.66, 0, 0.23, 0, 0xdedcd5); [0.33, -0.33].forEach(z => q.in(-0.08, 0, z, 0, () => q.box(0.2, 0.15, 0.025, 0, 0, 0, 0xb8b6ae)));
      [-0.11, 0.11].forEach(z => { q.add(new THREE.CircleGeometry(0.085, 32), 0x14181c, -0.0212, 0.088, z, 0, -PI / 2); q.add(new THREE.TorusGeometry(0.086, 0.008, 8, 36), 0xf0eee6, -0.021, 0.088, z, 0, -PI / 2); }); q.add(new THREE.CircleGeometry(0.03, 24), 0x14181c, -0.0212, 0.05, 0, 0, -PI / 2); q.add(new THREE.TorusGeometry(0.03, 0.005, 8, 24), 0xf0eee6, -0.021, 0.05, 0, 0, -PI / 2);
    });
    // tracks with sleepers and overhead wires
    [-0.11, 0.11].forEach(z => {
      b.grow = [0, -1]; b.box(1.44, 0.005, 0.075, -0.255, 0, z, 0x9a9184); for (let x = -0.95; x < 0.45; x += 0.028) b.box(0.009, 0.004, 0.056, x, 0.005, z, 0x5f5549); [0.017, -0.017].forEach(o => b.box(1.42, 0.004, 0.003, -0.245, 0.008, z + o, 0x59626a)); b.box(1.4, 0.0015, 0.0015, -0.24, 0.086, z, 0x333a40);
      for (let x = -0.88; x < 0.4; x += 0.21) b.at(x, 0, z + (z > 0 ? 0.048 : -0.048), 0, q => { q.box(0.005, 0.1, 0.005, 0, 0, 0, 0x7d8a93); q.box(0.004, 0.004, 0.05, 0, 0.094, z > 0 ? -0.024 : 0.024, 0x7d8a93); });
    });
    const cars = d => [0, 1, 2, 3, 4].map(i => coach(0.15, i ? body : 0xf2f3f4, band, 0x59626a, i ? 0 : 0xe8eaec));
    api.convoy(cars(), (k, o) => o.set(-0.93 + 1.5 * k, 0.012, -0.11), 0.107, 0.16); api.convoy(cars(), (k, o) => o.set(0.57 - 1.5 * k, 0.012, 0.11), 0.107, 0.13);
    // road bridge over the tracks, platform, car queues
    b.at(-0.5, 0, 0, 0, q => { q.box(0.07, 0.012, 0.56, 0, 0.115, 0, 0xb9bcbd); [0.034, -0.034].forEach(x => q.box(0.003, 0.016, 0.56, x, 0.127, 0, 0xe9edf0)); [-0.26, -0.19, 0, 0.19, 0.26].forEach(z => q.box(0.05, 0.115, 0.018, 0, 0, z, 0xa5a9ab)); });
    b.grow = [0, -1]; b.box(0.9, 0.012, 0.09, -0.3, 0, 0, 0xc4c6c5); b.box(1.1, 0.004, 0.2, -0.18, 0, 0.36, 0x565b60); for (let i = 0; i < 20; i++) b.box(0.03, 0.005, 0.004, -0.7 + i * 0.055, 0, 0.36, 0xf3f1e4);
    b.at(-0.12, 0.012, 0, 0, q => { q.box(0.4, 0.006, 0.08, 0, 0.055, 0, 0xe9edf0); [-0.17, -0.06, 0.06, 0.17].forEach(x => q.box(0.006, 0.055, 0.006, x, 0, 0, 0x7d8a93)); });
    for (let i = 0; i < 4; i++) b.at(-0.64, 0, 0.29 + i * 0.047, 0, q => { q.box(0.03, 0.035, 0.016, 0, 0.004, 0, 0xf1c40f); q.pane(0.016, 0.014, -0.0155, 0.026, 0, -PI / 2, 0x263844); }); b.at(-0.64, 0, 0.36, 0, q => { q.box(0.09, 0.008, 0.24, 0, 0.05, 0, 0x1f5f8b); });
    [0.31, 0.335, 0.385, 0.41].forEach((z, l) => { for (let i = 0; i < 4; i++) { const m = car(any([0xc0392b, 0xf5f5f5, 0x2c6fa6, 0x30343a, 0x27ae60, 0xf39c12])); api.live.add(m); const s = l < 2 ? 1 : -1; api.on(t => { const k = (t * 0.06 + i / 4 + l * 0.11) % 1; m.position.set(s * (-0.5 + 0.9 * k) - (s < 0 ? 0.1 : 0), 0.006, z); m.rotation.y = s > 0 ? 0 : PI; }); } });
    b.at(-0.15, 0, -0.36, 0, q => { q.box(0.42, 0.075, 0.12, 0, 0, 0, 0xe4e9ec); q.windows(0.42, 0.07, 0.12, 0.003, 2, 14, 4, { c: 0x2c5f86, w: 0.02, h: 0.02 }); q.box(0.44, 0.008, 0.14, 0, 0.075, 0, 0x1f5f8b); q.box(0.06, 0.13, 0.06, 0.16, 0, 0, 0xf4f6f7); q.box(0.085, 0.035, 0.085, 0.16, 0.13, 0, 0x2c5f86); q.box(0.095, 0.007, 0.095, 0.16, 0.165, 0, 0xf4f6f7); q.cyl(0.0015, 0.003, 0.07, 0.16, 0.172, 0, 0xd0342c, 6); });
    return H;
  }
  function folkestone() {
    return model(0.6, api => {
      const b = api.b; b.plate(0x86b064); const H = terminal(api, [0x7aae5e, 0x72a657, 0x83b566], 0xd5d9dc, 0x1f8a5b);
      const wl = [0xf0e8da, 0xb5674f, 0xe9d7a8, 0xc7d6dc], rf = [0x7a4a3b, 0x5b5f66, 0x8a5544];
      [0.56, 0.7].forEach((z, i) => street(b, z, -0.62 + i * 0.1, 0.5 - i * 0.1, { w: [0.08, 0.1], h: [0.06, 0.08], d: 0.075, walls: wl, roofs: rf, cols: 3 })); street(b, -0.6, -0.6, 0.35, { w: [0.08, 0.1], h: [0.06, 0.08], d: 0.075, walls: wl, roofs: rf, cols: 3 });
      for (let i = 0; i < 110; i++) { const a = rr(0, 6.28), r = rr(0.5, 0.93), x = Math.cos(a) * r, z = Math.sin(a) * r, y = H(x, z); if (x > 0.52 && Math.abs(z) > 0.3 || Math.abs(z) > 0.78 || z < -0.7) b.tree(x, y - 0.003, z, rr(0.8, 1.2)); }
      api.flag('uk', 0.47, 0.246, 0, 0.12); api.birds(4, 0.35, 0.45, 0.2, 0.1); api.clouds([[0.5, 0.6, -0.4, 0.06], [-0.5, 0.62, -0.5, 0.07]]);
    });
  }
  function coquelles() {
    const M = model(0.72, api => {
      const b = api.b; b.plate(0x98b76a); const H = terminal(api, [0x98b76a, 0x8fae62, 0xa3bf73], 0xd5d9dc, 0x2a5fa8);
      // Calais town hall with its belfry
      b.at(-0.32, 0, 0.62, PI, q => {
        const r = 0xa8503c, c = 0xeadfc6; q.box(0.36, 0.09, 0.1, 0, 0, 0, r); q.windows(0.36, 0.09, 0.1, 0, 2, 10, 3); q.box(0.366, 0.006, 0.106, 0, 0.044, 0, c); q.box(0.366, 0.006, 0.106, 0, 0.088, 0, c); q.gable(0.37, 0.055, 0.112, 0, 0.094, 0, 0x4a525b); [-0.11, 0, 0.11].forEach(x => { q.box(0.045, 0.045, 0.112, x, 0.094, 0, r); q.pyr(0.05, 0.045, x, 0.139, 0, 0x4a525b); });
        q.in(0.22, 0, 0, 0, () => { q.box(0.065, 0.28, 0.065, 0, 0, 0, r); q.windows(0.065, 0.2, 0.065, 0, 4, 1, 1, { c: 0x2d3d49, w: 0.014, h: 0.03 }); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => { q.box(0.012, 0.3, 0.012, s[0] * 0.032, 0, s[1] * 0.032, c); q.cone(0.009, 0.03, s[0] * 0.032, 0.3, s[1] * 0.032, 0x4a525b, 6); }); [0, 1, 2, 3].forEach(i => { const a = i * PI / 2; q.add(new THREE.CircleGeometry(0.021, 22), 0xfff6da, Math.sin(a) * 0.0335, 0.25, Math.cos(a) * 0.0335, 0, a); q.pane(0.0025, 0.016, Math.sin(a) * 0.0345, 0.256, Math.cos(a) * 0.0345, a, 0x222222); }); q.box(0.075, 0.01, 0.075, 0, 0.28, 0, c); q.cyl(0.022, 0.03, 0.05, 0, 0.29, 0, c, 8); q.cyl(0.012, 0.028, 0.03, 0, 0.34, 0, 0x4a525b, 8); q.cone(0.012, 0.07, 0, 0.37, 0, 0xd4a72c, 8); });
      });
      // Calais lighthouse
      b.at(0.28, 0, 0.64, 0, q => { q.cyl(0.05, 0.056, 0.03, 0, 0, 0, 0xc9b99b, 8); q.cyl(0.026, 0.036, 0.25, 0, 0.03, 0, 0xffffff, 8); [0.08, 0.14, 0.2].forEach(y => q.pane(0.009, 0.02, 0, y, 0.034 - y * 0.033, 0, 0x2d4558)); q.cyl(0.036, 0.03, 0.012, 0, 0.28, 0, 0x22282d, 12); q.cyl(0.018, 0.018, 0.03, 0, 0.292, 0, 0xfff0a8, 10); q.cone(0.025, 0.028, 0, 0.322, 0, 0x22282d, 12); });
      const wl = [0xf3e9d6, 0xe4c9a4, 0xd9a68a, 0xeadfc6], rf = [0x56606b, 0x9c5238, 0x4a525b];
      street(b, 0.8, -0.42, 0.42, { w: [0.08, 0.1], h: [0.07, 0.09], d: 0.075, walls: wl, roofs: rf, cols: 3 }); [-0.56, -0.72].forEach((z, i) => street(b, z, -0.6 + i * 0.12, 0.4 - i * 0.1, { w: [0.08, 0.1], h: [0.07, 0.09], d: 0.075, walls: wl, roofs: rf, cols: 3 }));
      for (let i = 0; i < 90; i++) { const a = rr(0, 6.28), r = rr(0.5, 0.93), x = Math.cos(a) * r, z = Math.sin(a) * r; if (x > 0.52 && Math.abs(z) > 0.3 || Math.abs(z) > 0.85 || x > 0.36 && z > 0.5) b.tree(x, H(x, z) - 0.003, z, rr(0.8, 1.2)); }
      api.flag('fr', 0.47, 0.246, 0, 0.12); api.birds(4, 0.35, 0.5, 0.0, 0.3); api.clouds([[0.5, 0.62, -0.4, 0.06], [-0.5, 0.64, -0.5, 0.07]]);
    });
    M.group.rotation.y = PI; return M;      // France: the tunnel mouth looks the other way
  }

  /* ==================== LONDON (the Elizabeth Tower itself is tower()) ==================== */
  function london() {
    return model(1.2, api => {
      const b = api.b; b.plate(0x8bb36c); b.grow = [0, -1]; const st = 0xd9c590, sl = 0x55606a;
      b.band(0.26, 0.66, 0x4a8fb0, 0.003); b.band(0.235, 0.262, 0xb9ab92, 0.008, 0.985); b.band(0.655, 0.685, 0xb9ab92, 0.008, 0.985); b.band(-0.3, -0.2, 0x565b60, 0.004, 0.985); b.band(-0.253, -0.247, 0xf3f1e4, 0.006, 0.97); b.box(0.11, 0.004, 0.45, 0.24, 0.001, 0.0, 0x565b60);
      // Palace of Westminster
      b.at(-0.42, 0, 0.07, 0, q => {
        q.m.scale(new V3(1, 1.3, 1));
        q.box(0.6, 0.17, 0.2, 0, 0, 0, st); q.windows(0.6, 0.16, 0.2, 0.004, 3, 22, 7, { c: 0x4a4a3c, w: 0.011, h: 0.033 }); [0.055, 0.112, 0.17].forEach(y => q.box(0.606, 0.006, 0.206, 0, y, 0, 0xe7d6a6)); q.gable(0.59, 0.05, 0.12, 0, 0.17, 0, sl);
        for (let i = 0; i <= 14; i++) [0.102, -0.102].forEach(z => { const x = -0.3 + i * 0.6 / 14; q.box(0.012, 0.185, 0.01, x, 0, z, 0xe0cd9a); q.cone(0.009, 0.035, x, 0.185, z, st, 4); });
        [-0.2, 0.18].forEach(x => { q.box(0.06, 0.25, 0.06, x, 0, 0.06, st); q.windows(0.06, 0.08, 0.06, 0.165, 1, 2, 2, { c: 0x4a4a3c, w: 0.012, h: 0.04 }); q.pyr(0.065, 0.06, x, 0.25, 0.06, sl); });
        q.cyl(0.05, 0.055, 0.14, 0, 0.17, -0.02, st, 8); for (let i = 0; i < 8; i++) { const a = i * PI / 4 + PI / 8; q.cone(0.008, 0.04, Math.cos(a) * 0.05, 0.31, Math.sin(a) * 0.05 - 0.02, st, 4); q.pane(0.014, 0.07, Math.sin(a) * 0.0495, 0.25, Math.cos(a) * 0.0495 - 0.02, a, 0x4a4a3c); } q.cone(0.042, 0.2, 0, 0.31, -0.02, 0xc9b684, 8);
      });
      // Victoria Tower
      b.at(-0.79, 0, 0.06, 0, q => { q.m.scale(new V3(1, 1.45, 1)); q.box(0.16, 0.56, 0.16, 0, 0, 0, st); q.windows(0.16, 0.5, 0.16, 0.05, 4, 3, 3, { c: 0x4a4a3c, w: 0.026, h: 0.085 }); [0.17, 0.3, 0.43, 0.55].forEach(y => q.box(0.168, 0.008, 0.168, 0, y, 0, 0xe7d6a6)); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => { q.cyl(0.019, 0.021, 0.62, s[0] * 0.08, 0, s[1] * 0.08, 0xe0cd9a, 8); q.cone(0.02, 0.07, s[0] * 0.08, 0.62, s[1] * 0.08, sl, 8); }); q.pane(0.07, 0.1, 0, 0.05, 0.0816, 0, 0x2a211b); });
      api.flag('uk', -0.79, 0.81, 0.06, 0.17);
      // Westminster Abbey
      b.at(-0.5, 0, -0.5, 0, q => { const c = 0xe3dcc8; q.box(0.36, 0.13, 0.1, 0, 0, 0, c); q.gable(0.36, 0.05, 0.105, 0, 0.13, 0, sl); q.box(0.08, 0.13, 0.26, 0.06, 0, 0, c); q.in(0.06, 0.13, 0, PI / 2, () => q.gable(0.26, 0.05, 0.085, 0, 0, 0, sl)); q.windows(0.36, 0.12, 0.1, 0.005, 1, 12, 1, { c: 0x3b5570, w: 0.013, h: 0.075 }); q.add(new THREE.CircleGeometry(0.026, 20), 0x3b5570, 0.06, 0.1, 0.1316); for (let i = 0; i < 9; i++) q.bar([-0.16 + i * 0.04, 0.1, 0.05], [-0.16 + i * 0.04, 0, 0.08], 0.004, c); [0.035, -0.035].forEach(z => { q.box(0.055, 0.28, 0.055, -0.19, 0, z, c); q.windows(0.055, 0.26, 0.055, 0.01, 4, 1, 1, { c: 0x3b4650, w: 0.016, h: 0.034 }); [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => q.cone(0.007, 0.04, -0.19 + s[0] * 0.024, 0.28, z + s[1] * 0.024, c, 4)); }); });
      // Westminster Bridge: green, seven arches
      const L = 0.46, n = 6, sw = L / n; for (let i = 0; i < n; i++) { const s = new THREE.Shape(); s.moveTo(-sw / 2, 0); s.lineTo(-sw / 2, 0.056); s.lineTo(sw / 2, 0.056); s.lineTo(sw / 2, 0); s.lineTo(sw / 2 - 0.007, 0); s.absellipse(0, 0, sw / 2 - 0.007, 0.04, 0, PI, false); s.closePath(); b.at(0.24, 0.003, 0.24 + sw * (i + 0.5), PI / 2, q => { q.add(new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false, curveSegments: 8 }), 0x4f8a68, 0, 0, -0.05); q.box(sw, 0.012, 0.004, 0, 0.056, 0.05, 0x6aa683); q.box(sw, 0.012, 0.004, 0, 0.056, -0.05, 0x6aa683); q.box(sw, 0.002, 0.096, 0, 0.056, 0, 0x565b60); [0.05, -0.05].forEach(z => { q.cyl(0.0015, 0.002, 0.04, sw / 2, 0.06, z, 0x2c3b33, 5); q.ball(0.005, sw / 2, 0.104, z, 0xfff0b0); }); }); }
      b.box(0.11, 0.058, 0.03, 0.24, 0, 0.71, 0xb9ab92); b.box(0.11, 0.058, 0.03, 0.24, 0, 0.23, 0xb9ab92);
      // London Eye
      const eye = new THREE.Group(); eye.position.set(0.66, 0.36, 0.6); eye.rotation.y = 0.35; api.live.add(eye);
      const spin = new THREE.Group(); spin.add(part(q => { const R = 0.3; [0.008, -0.008].forEach(z => q.add(new THREE.TorusGeometry(R, 0.004, 6, 64), 0xffffff, 0, 0, z)); q.add(new THREE.TorusGeometry(R * 0.94, 0.0025, 6, 64), 0xeef2f5); for (let i = 0; i < 32; i++) { const a = i * PI / 16; q.bar([0, 0, 0], [Math.cos(a) * R, Math.sin(a) * R, 0], 0.0009, 0xe6ebef); } q.add(new THREE.CylinderGeometry(0.014, 0.014, 0.06, 12), 0xdfe5ea, 0, 0, 0, PI / 2); })); eye.add(spin);
      const caps = []; for (let i = 0; i < 24; i++) { const m = part(q => { q.add(new THREE.SphereGeometry(0.0145, 10, 8), 0xbfe3f2, 0, 0, 0, 0, 0, 0, 1, 0.8, 1.5); q.box(0.018, 0.003, 0.03, 0, -0.009, 0, 0xf7f9fa); }); eye.add(m); caps.push(m); }
      eye.add(part(q => { q.bar([0, 0, -0.02], [-0.13, -0.355, -0.11], 0.007, 0xffffff); q.bar([0, 0, -0.02], [0.13, -0.355, -0.11], 0.007, 0xffffff); q.box(0.34, 0.016, 0.07, 0, -0.357, 0, 0xd9dee2); }));
      api.on(t => { spin.rotation.z = t * 0.12; caps.forEach((m, i) => { const a = t * 0.12 + i * PI / 12; m.position.set(Math.cos(a) * 0.318, Math.sin(a) * 0.318, 0); }); });
      // city houses, red phone boxes, trees
      const wl = [0xf3efe4, 0xe6d9bd, 0xb5674f, 0xd8c2a0, 0xa65a45], rf = [0x4e565e, 0x5d5550]; street(b, -0.4, 0.0, 0.88, { w: [0.1, 0.14], h: [0.13, 0.19], d: 0.1, walls: wl, roofs: rf, rows: 4, cols: 4 }); street(b, -0.6, -0.22, 0.74, { w: [0.1, 0.14], h: [0.13, 0.19], d: 0.1, walls: wl, roofs: rf, rows: 4, cols: 4 }); street(b, -0.78, -0.5, 0.5, { w: [0.1, 0.14], h: [0.12, 0.17], d: 0.1, walls: wl, roofs: rf, rows: 4, cols: 4 }); street(b, -0.1, 0.38, 0.92, { w: [0.1, 0.13], h: [0.12, 0.16], d: 0.11, walls: wl, roofs: rf, rows: 4, cols: 4 }); street(b, 0.82, -0.42, 0.18, { w: [0.1, 0.13], h: [0.08, 0.12], d: 0.09, walls: wl, roofs: rf, rows: 3, cols: 4 });
      [[0.14, 0.19], [0.36, 0.12]].forEach(p => b.at(p[0], 0.008, p[1], 0, q => { q.box(0.018, 0.045, 0.018, 0, 0, 0, 0xc8202a); q.windows(0.018, 0.034, 0.018, 0.006, 3, 1, 1, { c: 0xdfeaf0, w: 0.011, h: 0.008 }); q.box(0.02, 0.005, 0.02, 0, 0.045, 0, 0xa51a22); }));
      for (let i = 0; i < 60; i++) { const x = rr(-0.95, 0.95), z = rr(-0.9, 0.95); if (Math.hypot(x, z) < 0.94 && (z > 0.71 && (x < -0.45 || x > 0.45) && x < 0.5 || z < -0.34 && z > -0.95 && x < -0.72 || z > 0.2 && z < 0.23 && x > 0.4 || z < -0.63 && x < -0.5 || x > 0.4 && z > 0.02 && z < 0.2)) b.tree(x, 0, z, rr(0.9, 1.4)); }
      const B1 = bus(), B2 = bus(), tx = part(q => { q.box(0.04, 0.012, 0.019, 0, 0.004, 0, 0x16191c); q.box(0.022, 0.011, 0.017, -0.002, 0.016, 0, 0x16191c); q.box(0.006, 0.003, 0.008, 0, 0.027, 0, 0xffb300); }); [B1, B2, tx].forEach(m => api.live.add(m));
      api.on(t => { const a = (t * 0.07) % 1, c = (t * 0.06 + 0.4) % 1, d = (t * 0.1 + 0.2) % 1; B1.position.set(0.263, 0.062, 0.2 + 0.5 * a); B1.rotation.y = -PI / 2; B2.position.set(0.9 - 1.8 * c, 0.006, -0.272); B2.rotation.y = PI; tx.position.set(-0.9 + 1.8 * d, 0.006, -0.226); });
      const bt = boat(0x1f3f66, 0.17), b2 = boat(0xffffff, 0.12); api.live.add(bt, b2); api.on(t => { const k = Math.sin(t * 0.18); bt.position.set(-0.42 + k * 0.3, 0.005, 0.41); bt.rotation.y = Math.cos(t * 0.18) > 0 ? 0 : PI; const j = Math.sin(t * 0.23 + 1); b2.position.set(-0.4 - j * 0.28, 0.005, 0.56); b2.rotation.y = Math.cos(t * 0.23 + 1) > 0 ? PI : 0; });
      api.birds(5, 0.35, 0.75, -0.3, 0.35); api.clouds([[-0.55, 1.0, -0.5, 0.08], [0.6, 1.05, -0.5, 0.07]]);
    });
  }

  /* Elizabeth Tower, total height about 0.72 */
  function tower(clockTex) {
    const g = new THREE.Group(), st = 0xd9c590, lt = 0xeadbae, dk = 0x46535f, go = 0xd4a72c;
    const m = part(b => {
      b.box(0.135, 0.02, 0.135, 0, 0, 0, lt); b.box(0.108, 0.31, 0.108, 0, 0.02, 0, st);
      for (let f = 0; f < 4; f++) b.in(0, 0, 0, f * PI / 2, () => {
        for (let i = 0; i < 6; i++) b.box(0.0055, 0.3, 0.006, -0.0475 + i * 0.019, 0.022, 0.055, lt);
        for (let r = 0; r < 6; r++) { for (let i = 0; i < 5; i++) b.pane(0.0065, 0.032, -0.038 + i * 0.019, 0.05 + r * 0.05, 0.0546, 0, 0x5a5140); b.box(0.11, 0.004, 0.004, 0, 0.071 + r * 0.05, 0.055, lt); }
        b.box(0.12, 0.012, 0.006, 0, 0.462, 0.067, go); b.box(0.12, 0.008, 0.006, 0, 0.332, 0.067, go);
        for (let i = 0; i < 7; i++) { b.box(0.006, 0.05, 0.006, -0.048 + i * 0.016, 0.475, 0.055, lt); if (i < 6) b.pane(0.009, 0.042, -0.04 + i * 0.016, 0.5, 0.0505, 0, 0x3a342a); }
        for (let i = 0; i < 3; i++) { b.in(-0.028 + i * 0.028, 0.556, 0.045, 0, () => { b.box(0.009, 0.012, 0.008, 0, 0, 0, go); b.pyr(0.011, 0.01, 0, 0.012, 0, go); }); }
      });
      b.box(0.138, 0.132, 0.138, 0, 0.33, 0, st); b.box(0.146, 0.008, 0.146, 0, 0.325, 0, lt); b.box(0.146, 0.008, 0.146, 0, 0.46, 0, lt); b.box(0.1, 0.06, 0.1, 0, 0.468, 0, st); b.box(0.126, 0.009, 0.126, 0, 0.526, 0, go);
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(s => { b.cyl(0.009, 0.01, 0.46, s[0] * 0.055, 0.02, s[1] * 0.055, lt, 8); b.cyl(0.0085, 0.0095, 0.17, s[0] * 0.069, 0.325, s[1] * 0.069, lt, 8); b.cone(0.0105, 0.04, s[0] * 0.069, 0.495, s[1] * 0.069, dk, 8); b.ball(0.003, s[0] * 0.069, 0.537, s[1] * 0.069, go); });
      b.cyl(0.032, 0.083, 0.075, 0, 0.535, 0, dk, 4, PI / 4); b.box(0.05, 0.004, 0.05, 0, 0.61, 0, go); b.box(0.034, 0.026, 0.034, 0, 0.614, 0, lt); b.windows(0.034, 0.026, 0.034, 0.614, 1, 3, 3, { c: 0xffe08a, w: 0.006, h: 0.017 }); b.box(0.046, 0.004, 0.046, 0, 0.64, 0, go); b.cone(0.032, 0.085, 0, 0.644, 0, dk, 4, PI / 4); b.cyl(0.0015, 0.002, 0.03, 0, 0.725, 0, go, 6); b.ball(0.005, 0, 0.735, 0, go);
    });
    m.receiveShadow = true; g.add(m);
    const mat = new THREE.MeshBasicMaterial({ map: clockTex, transparent: true });
    [0, 1, 2, 3].forEach(i => { const a = i * PI / 2, f = new THREE.Mesh(new THREE.CircleGeometry(0.051, 48), mat); f.position.set(Math.sin(a) * 0.0702, 0.397, Math.cos(a) * 0.0702); f.rotation.y = a; g.add(f); });
    return g;
  }

  const MAKE = { edinburgh, cardiff, nevis, snowdon, dover, folkestone, coquelles, bigben: london };
  return { tower, car, coach, boat, has: id => !!MAKE[id], make(id) { seed = 1000 + id.length * 77; const m = MAKE[id](); m.setGrow(1); return m; } };
};
