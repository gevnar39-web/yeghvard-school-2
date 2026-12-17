/* Human body & heart — 3D viewer (Three.js r150). Shapes come from js/anatomy.js. Exposes window.Viewer */
(function () {
  'use strict';
  const T = window.THREE, AN = window.ANATOMY;
  const wrap = document.getElementById('stageWrap');
  const canvas = document.getElementById('stage');
  const noGL = document.getElementById('noGL');
  if (!wrap || !canvas) { window.Viewer = null; return; }
  if (!T || !AN) { noGL.hidden = false; window.Viewer = null; return; }

  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch (e) { noGL.hidden = false; window.Viewer = null; return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.setClearColor(0x000000, 0);

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(32, 1, 0.1, 200);

  /* ----- studio light: soft boxes reflected in skin and wet organs ----- */
  (function () {
    const s = new T.Scene();
    s.add(new T.Mesh(new T.SphereGeometry(20, 24, 16), new T.MeshBasicMaterial({ color: new T.Color(0.10, 0.12, 0.19), side: T.BackSide })));
    const box = (c, i, p, w, h) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide }));
      m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); s.add(m);
    };
    box(0xfff3e6, 5.5, [6, 9, 9], 7, 7); box(0xdfe9ff, 4, [-11, 3, 5], 5, 10); box(0x8fb4ff, 6, [-4, 5, -12], 12, 5); box(0xffb9a8, 2.5, [10, -5, -5], 6, 6);
    const g = new T.PMREMGenerator(renderer); scene.environment = g.fromScene(s, 0.03).texture; g.dispose();
  })();
  const key = new T.DirectionalLight(0xfff1e2, 1.05); key.position.set(4, 7, 8); scene.add(key);
  const rim = new T.DirectionalLight(0x8db4ff, 1.5); rim.position.set(-6, 4, -7); scene.add(rim);

  const root = new T.Group(); scene.add(root);
  const bodyG = new T.Group(); root.add(bodyG);
  const heartG = new T.Group(); root.add(heartG);

  const HS = AN.HS, HP = AN.HP;
  const V = (a) => new T.Vector3(a[0], a[1], a[2]);
  const col = (h) => new T.Color(h).convertSRGBToLinear();

  const pickables = [];
  const registry = {};
  const flows = [];

  /* ----- uniforms shared by every living tissue ----- */
  const U = {
    uTime: { value: 0 }, uBreath: { value: 0 }, uVent: { value: 0 }, uAtr: { value: 0 }, uPhase: { value: 0 },
    uSkin: { value: 1 }, uFlow: { value: 1 }, uFlowT: { value: 0 },
  };
  // smooth noise comes from a small 3D texture: far cheaper than computing it for every pixel
  (function () {
    const n = 32, grid = new Float32Array(n * n * n), d = new Uint8Array(n * n * n * 2); let seed = 11;
    for (let i = 0; i < grid.length; i++) { seed = (seed * 16807) % 2147483647; grid[i] = seed / 2147483647; }
    const at = (x, y, z) => grid[((z & 31) * n + (y & 31)) * n + (x & 31)];
    const lerp = (a, b, t) => a + (b - a) * t;
    const val = (x, y, z) => { const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = t => t * t * (3 - 2 * t), u = s(x - i), v = s(y - j), w = s(z - k);
      return lerp(lerp(lerp(at(i, j, k), at(i + 1, j, k), u), lerp(at(i, j + 1, k), at(i + 1, j + 1, k), u), v), lerp(lerp(at(i, j, k + 1), at(i + 1, j, k + 1), u), lerp(at(i, j + 1, k + 1), at(i + 1, j + 1, k + 1), u), v), w); };
    // R: one value per cell; G: three octaves, the texture spans 8 cells
    let o = 0; for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      d[o++] = at(x, y, z) * 255;
      const p = (q, m) => { const per = 8 * m, f = (v) => v / n * per; const X = f(x), Y = f(y), Z = f(z), w = (a, b, c) => grid[((((c % per) + q) & 31) * n + (((b % per) + q) & 31)) * n + (((a % per) + q) & 31)];
        const i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z), s = t => t * t * (3 - 2 * t), u = s(X - i), v = s(Y - j), t = s(Z - k);
        return lerp(lerp(lerp(w(i, j, k), w(i + 1, j, k), u), lerp(w(i, j + 1, k), w(i + 1, j + 1, k), u), v), lerp(lerp(w(i, j, k + 1), w(i + 1, j, k + 1), u), lerp(w(i, j + 1, k + 1), w(i + 1, j + 1, k + 1), u), v), t); };
      d[o++] = (0.5 * p(0, 1) + 0.25 * p(9, 2) + 0.125 * p(17, 4)) * 255;
    }
    const t = new T.Data3DTexture(d, n, n, n); t.format = T.RGFormat; t.type = T.UnsignedByteType; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
    U.uNoise = { value: t };
  })();
  const NOISE = `uniform mediump sampler3D uNoise;
    float vnoise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return texture(uNoise,(i+f+.5)/32.).r;}
    float fbm(vec3 p){return texture(uNoise,p/8.).g;}`;
  // Adds code to a standard material: vert moves the surface; frag colours it
  // (in frag: c = colour, a = opacity, ndv = how much it faces the viewer, P = position, bump = fine relief)
  function living(m, vert, frag, o) {
    o = o || {};
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, o.uniforms || {});
      const uni = '\nfloat sq(float v){return v*v;}\nuniform float uTime,uBreath,uVent,uAtr,uPhase,uSkin,uFlow,uFlowT;' + (o.decl || '');
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + uni + (o.attr || '') + 'varying vec3 vP;varying float vG;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=position;vG=0.;\n' + vert);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>' + uni + 'varying vec3 vP;varying float vG;' + NOISE)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { vec3 P=vP; vec3 c=diffuseColor.rgb; float a=diffuseColor.a; float ndv=abs(dot(normalize(vViewPosition),normal)); float bump=0.;
          ${frag}
          vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition),r1=cross(dpy,normal),r2=cross(normal,dpx);float det=dot(dpx,r1);
          vec3 bg=sign(det)*(dFdx(bump)*r1+dFdy(bump)*r2);normal=normalize(abs(det)*normal-bg+normal*1e-9);
          diffuseColor=vec4(c,a); }`);
    };
    m.customProgramCacheKey = () => vert + frag + (o.key || '');
    return m;
  }
  function mk(geo, m) {
    const mesh = new T.Mesh(geo, m);
    mesh.userData.baseEI = m.emissiveIntensity;
    return mesh;
  }
  function mat(color, o) {
    o = o || {}; const op = o.opacity === undefined ? 1 : o.opacity;
    return new T.MeshStandardMaterial({
      color: col(color), roughness: (o.rough === undefined ? 0.42 : o.rough) * 0.8, metalness: 0,
      emissive: col(o.emis === undefined ? color : o.emis), emissiveIntensity: o.ei === undefined ? 0.04 : o.ei,
      transparent: op < 1, opacity: op, side: o.side || T.FrontSide, depthWrite: o.dw === undefined ? op >= 1 : o.dw, envMapIntensity: 0.8,
    });
  }
  function reg(parent, mesh, id, layer) {
    mesh.userData.part = id; mesh.userData.layer = layer;
    parent.add(mesh); pickables.push(mesh);
    (registry[id] = registry[id] || []).push(mesh);
    return mesh;
  }
  function proxy(parent, geo, id, layer) { // invisible, only makes thin parts easier to hit
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ visible: false }));
    m.userData.proxy = true;
    return reg(parent, m, id, layer);
  }

  /* ----- unpack the meshes ----- */
  function bytes(s) { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
  function geom(name, mirror) {
    const d = AN.meshes[name], p = new Int16Array(bytes(d.p)), n = new Int8Array(bytes(d.n)), idx = d.w === 2 ? new Uint16Array(bytes(d.i)) : new Uint32Array(bytes(d.i));
    const c = d.c, M = mirror ? 2 : 1, P = new Float32Array(c * 3 * M), N = new Float32Array(c * 3 * M), G = new Float32Array(c * M), I = new Uint32Array(idx.length * M);
    const g = d.g ? new Uint8Array(bytes(d.g)) : null;
    for (let i = 0; i < c * 3; i++) { P[i] = p[i] * d.s; N[i] = n[i] / 127; }
    for (let i = 0; i < c; i++) G[i] = g ? g[i] / 255 : 0;
    I.set(idx);
    if (mirror) {
      for (let i = 0; i < c; i++) { const a = i * 3, b = (c + i) * 3; P[b] = -P[a]; P[b + 1] = P[a + 1]; P[b + 2] = P[a + 2]; N[b] = -N[a]; N[b + 1] = N[a + 1]; N[b + 2] = N[a + 2]; }
      for (let i = 0; i < idx.length; i += 3) { const b = idx.length + i; I[b] = idx[i] + c; I[b + 1] = idx[i + 2] + c; I[b + 2] = idx[i + 1] + c; }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(P, 3)); geo.setAttribute('normal', new T.BufferAttribute(N, 3)); geo.setAttribute('aG', new T.BufferAttribute(G, 1));
    geo.setIndex(new T.BufferAttribute(I, 1));
    return geo;
  }
  // many tapered tubes in one geometry. list: [{p:[x,y,z,…], r:[r0,r1], n?}]; aL = length along the vessel
  function tubes(list, k, sides) {
    const P = [], N = [], L = [], CN = [], I = []; let base = 0;
    const a = new T.Vector3(), t = new T.Vector3(), nn = new T.Vector3(), b = new T.Vector3(), q = new T.Vector3();
    list.forEach(v => {
      const n = v.p.length / 3; if (n < 2) return;
      let len = Math.abs(v.p[0] * 7.3 + v.p[1] * 3.1) % 5; nn.set(0.31, 0.2, 0.93);
      const at = (j, o) => o.fromArray(v.p, Math.max(0, Math.min(n - 1, j)) * 3);
      for (let i = 0; i < n; i++) {
        at(i, a); at(i - 1, q); if (i) len += a.distanceTo(q);
        at(i + 1, t); t.sub(q).normalize();
        nn.addScaledVector(t, -nn.dot(t)); if (nn.lengthSq() < 1e-4) nn.set(t.y, -t.x, 0.01); nn.normalize(); b.crossVectors(t, nn);
        const r = Math.max((v.r[0] + (v.r[1] - v.r[0]) * i / (n - 1)) * (k || 1), v.min || 0);
        for (let s = 0; s <= sides; s++) {
          const w = s / sides * Math.PI * 2, c = Math.cos(w), d = Math.sin(w), x = nn.x * c + b.x * d, y = nn.y * c + b.y * d, z = nn.z * c + b.z * d;
          P.push(a.x + x * r, a.y + y * r, a.z + z * r); N.push(x, y, z); L.push(len);
          if (v.n) CN.push(v.n[i * 3], v.n[i * 3 + 1], v.n[i * 3 + 2]);
          if (i < n - 1 && s < sides) { const e = base + i * (sides + 1) + s, f = e + sides + 1; I.push(e, e + 1, f, f, e + 1, f + 1); }
        }
      }
      base += n * (sides + 1);
    });
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('aL', new T.Float32BufferAttribute(L, 1));
    if (CN.length) g.setAttribute('cn', new T.Float32BufferAttribute(CN, 3));
    g.setIndex(I); return g;
  }
  const line = (pts, r0, r1, n) => ({ p: [].concat(...new T.CatmullRomCurve3(pts.map(V), false, 'catmullrom', 0.5).getSpacedPoints(n || pts.length * 10).map(q => [q.x, q.y, q.z])), r: [r0, r1 === undefined ? r0 : r1] });

  /* ----- vessels ----- */
  const KIND = {
    a: { color: 0xc4182c, layer: 'arteries', hi: 'vec3(1.,.36,.30)', art: 1 },
    v: { color: 0x3f74e0, layer: 'veins', hi: 'vec3(.34,.56,1.)', art: 0 },
    pa: { color: 0x3f74e0, layer: 'arteries', hi: 'vec3(.40,.62,1.)', art: 1 },
    pv: { color: 0xcf2a3a, layer: 'veins', hi: 'vec3(1.,.42,.36)', art: 0 },
  };
  // arteries swell as the pulse wave runs away from the heart; brighter streaks show the moving blood
  function vesselMat(k, inHeart, op) {
    const K = KIND[k], H = inHeart ? 'vec3(0.)' : `vec3(${HP.map(x => x.toFixed(3)).join(',')})`;
    return living(mat(K.color, { opacity: op, rough: 0.34, clear: 0.7, ei: 0.1 }), `
      vG=aL; float w=fract(uPhase-length(position-${H})*${inHeart ? '.02' : '.045'}-.16); float pu=exp(-w*w*70.)+.35*exp(-sq((w-.3)*8.));
      transformed+=normal*pu*${K.art ? (inHeart ? '.018' : '.0085') : '.0015'};`, `
      float st=smoothstep(.45,.95,vnoise(vec3(vG*${inHeart ? '3.' : '5.5'}-uFlowT*${inHeart ? '4.5' : '7.'},P.x*9.,P.z*9.)));
      c=mix(c,${K.hi}*.75,st*uFlow*.6*smoothstep(.2,.9,ndv)); c*=.82+.3*vnoise(P*14.);
      ${op < 1 ? 'a=mix(.95,a*.6,smoothstep(.1,.85,ndv));' : ''}`, { attr: 'attribute float aL;', key: k + inHeart + op });
  }
  // red blood cells: biconcave discs
  const cellGeo = (function () {
    const up = []; for (let i = 0; i <= 6; i++) { const r = Math.sin(i / 12 * Math.PI); up.push([r, 0.5 * Math.sqrt(Math.max(0, 1 - r * r)) * (0.2 + 2 * r * r - 1.12 * Math.pow(r, 4))]); }
    return new T.LatheGeometry(up.map(p => new T.Vector2(p[0], -p[1])).concat(up.slice(0, -1).reverse().map(p => new T.Vector2(p[0], p[1]))), 12);
  })();
  function flowOnly(group, pts, k, r, speed, dens) {
    const curve = new T.CatmullRomCurve3(pts.map(V), false, 'catmullrom', 0.5), len = curve.getLength(), n = Math.round(len * (dens || 7));
    const im = new T.InstancedMesh(cellGeo, mat(k === 'pv' ? 0xe0182d : 0x3f63c9, { rough: 0.4, clear: 0.4, ei: 0.25 }), n);
    im.frustumCulled = false; group.add(im);
    const R = Math.random, off = [];
    for (let i = 0; i < n; i++) off.push({ a: R() * 6.28, d: Math.sqrt(R()) * 0.085, s: r * (0.85 + R() * 0.3), j: R() * 0.8, ex: R() * 6, ey: R() * 6, w: R() * 2 - 1 });
    const N = 240;
    flows.push({ tab: curve.getSpacedPoints(N), N, im, n, len, off, speed, phase: R(), layer: KIND[k].layer, group });
  }

  /* ================= HEART (heart coordinates) ================= */
  // muscle contraction: the ventricles squeeze after the atria. n = outward normal of the heart wall
  const SQUEEZE = (n) => `{ float wv=smoothstep(.45,-.25,position.y); float ap=smoothstep(.2,-1.5,position.y);
    transformed-=${n}*(.115*uVent*wv+.06*uAtr*(1.-wv)); transformed.y+=.13*uVent*ap;
    float tw=.16*uVent*ap; vec2 q=transformed.xz-vec2(.35,0.); transformed.xz=vec2(q.x*cos(tw)-q.y*sin(tw),q.x*sin(tw)+q.y*cos(tw))+vec2(.35,0.); }`;
  const wall = { value: 0.62 };
  const CH = { lv: 0xa8262c, rv: 0x93303f, ra: 0x8d3a4a, la: 0xb2393a };
  ['lv', 'rv', 'ra', 'la'].forEach(k => {
    const m = living(mat(CH[k], { opacity: 0.99, rough: 0.36, clear: 0.8, ei: 0.05, dw: true }), 'vG=aG;' + SQUEEZE('normal'), `
      float f=fbm(vec3(P.x*9.+P.y*7.,P.y*3.-P.x*2.,P.z*8.)); c*=.62+.95*f;
      float fat=smoothstep(.45,.95,vG+.55*(fbm(P*5.)-.45)); c=mix(c,vec3(.80,.52,.22),fat*.75);
      bump=.018*f+.02*fat*fbm(P*16.); a=mix(.97,uWall,smoothstep(.15,.95,ndv));`, { attr: 'attribute float aG;', decl: 'uniform float uWall;', uniforms: { uWall: wall }, key: 'ch' });
    reg(heartG, mk(geom(k), m), k, 'heart').renderOrder = 4;
  });
  // coronary vessels run on the surface
  [0, 1].forEach(v => {
    const list = AN.coronary.filter(c => c.v === v); if (!list.length) return;
    const m = living(mat(v ? 0x35509a : 0xd8202f, { rough: 0.3, ei: 0.1 }), SQUEEZE('cn'), 'c*=.85+.3*vnoise(P*20.);', { attr: 'attribute vec3 cn;', key: 'cor' });
    reg(heartG, mk(tubes(list, 1, 8), m), 'coronary', 'heart').renderOrder = 5;
    if (!v) proxy(heartG, tubes(list.filter(c => c.r[0] > 0.034), 2.4, 5), 'coronary', 'heart');
  });

  // valves with leaflets that really open and close
  const valves = [];
  function valve(id, p, r, dir, n, kind) {
    const g = new T.Group(); g.position.set(p[0], p[1], p[2]); g.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), V(dir).normalize()); heartG.add(g);
    reg(g, mk(new T.TorusGeometry(r, 0.032, 12, 40), mat(0xe9c58a, { ei: 0.12, rough: 0.35 })), id, 'heart');
    const leaves = [], m = mat(0xf3dcc0, { ei: 0.14, rough: 0.35, side: T.DoubleSide });
    for (let l = 0; l < n; l++) {
      const pv = new T.Group(); pv.rotation.z = l / n * Math.PI * 2 + 0.4; const hinge = new T.Group(); hinge.position.x = r; pv.add(hinge); g.add(pv);
      const P = [], I = [], A = Math.PI / n * 0.97, NU = 12, NV = 7;
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
        const u = (i / NU * 2 - 1) * A, w = 1 - j / NV, rr = r * w;
        P.push(rr * Math.cos(u) - r, rr * Math.sin(u), 0.1 * r * Math.sin((1 - w) * Math.PI));
        if (i < NU && j < NV) { const e = j * (NU + 1) + i; I.push(e, e + 1, e + NU + 1, e + 1, e + NU + 2, e + NU + 1); }
      }
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(P, 3)); geo.setIndex(I); geo.computeVertexNormals();
      reg(hinge, mk(geo, m), id, 'heart'); leaves.push(hinge);
    }
    proxy(g, new T.CylinderGeometry(r + 0.06, r + 0.06, 0.2, 16), id, 'heart').rotation.x = Math.PI / 2;
    valves.push({ leaves, kind, open: 0 });
  }
  valve('tricuspid', [-0.74, 0.14, 0.1], 0.29, [0.35, -0.9, 0.25], 3, 'av');
  valve('mitral', [0.55, 0.22, -0.28], 0.26, [0, -0.93, 0.3], 2, 'av');
  valve('aorticValve', [0.1, 0.6, 0.05], 0.18, [0, 1, 0], 3, 'sl');
  valve('pulmValve', [-0.25, 0.64, 0.45], 0.17, [0.05, 1, -0.05], 3, 'sl');

  // SA node
  const sa = mk(new T.SphereGeometry(0.075, 20, 16), mat(0xffe27a, { ei: 0.9, emis: 0xffd23f, rough: 0.2 }));
  sa.position.set(-1.02, 1.0, 0.2); sa.renderOrder = 6; reg(heartG, sa, 'sa', 'heart');
  proxy(heartG, new T.SphereGeometry(0.17, 8, 8), 'sa', 'heart').position.copy(sa.position);

  // great vessels
  const AORTA = [[0.10, 0.45, 0.05], [0.10, 1.25, 0.05], [0.30, 1.80, -0.05], [0.80, 1.80, -0.25], [1.05, 1.35, -0.45], [1.05, 0.70, -0.75]];
  const hv = (id, k, list) => { const m = vesselMat(k, 1, 0.8); m.depthWrite = true; reg(heartG, mk(tubes(list, 1, 22), m), id, KIND[k].layer).renderOrder = 3; };
  hv('aorta', 'a', [line(AORTA, 0.215, 0.18, 70), line([[0.28, 1.75, -0.04], [0.14, 2.1, 0], [-0.12, 2.5, 0.02]], 0.1, 0.085, 20),
    line([[0.54, 1.82, -0.14], [0.5, 2.2, -0.12], [0.42, 2.55, -0.1]], 0.075, 0.065, 20), line([[0.75, 1.8, -0.24], [0.85, 2.15, -0.22], [1.0, 2.5, -0.2]], 0.08, 0.07, 20)]);
  hv('pulmA', 'pa', [line([[-0.25, 0.5, 0.45], [-0.2, 0.9, 0.42], [-0.05, 1.3, 0.32]], 0.2, 0.18, 24),
    line([[-0.1, 1.15, 0.36], [0.2, 1.45, 0.3], [0.65, 1.56, 0.15], [1.3, 1.5, 0.0]], 0.16, 0.125, 34), line([[-0.05, 1.25, 0.34], [-0.1, 1.42, 0.2], [-0.5, 1.55, -0.2], [-1.3, 1.6, 0.1]], 0.15, 0.125, 34)]);
  hv('svc', 'v', [line([[-0.9, 2.0, -0.1], [-0.92, 1.4, -0.1], [-0.92, 0.75, -0.1]], 0.16, 0.18, 24),
    line([[-1.45, 2.4, -0.02], [-1.1, 2.25, -0.06], [-0.9, 1.95, -0.1]], 0.12, 0.14, 16), line([[0.1, 2.35, 0.2], [-0.5, 2.2, 0.08], [-0.9, 1.95, -0.1]], 0.12, 0.14, 20)]);
  hv('ivc', 'v', [line([[-1.3, -1.6, -0.2], [-1.32, -0.6, -0.2], [-1.15, 0.1, -0.17]], 0.195, 0.2, 30)]);
  hv('pulmV', 'pv', [line([[1.7, 1.0, -0.4], [1.1, 0.82, -0.45], [0.75, 0.72, -0.5]], 0.105, 0.12, 16), line([[1.7, 0.4, -0.5], [1.1, 0.5, -0.52], [0.75, 0.55, -0.5]], 0.105, 0.12, 16),
    line([[-1.5, 0.95, -0.55], [-0.8, 0.9, -0.72], [-0.1, 0.75, -0.62]], 0.1, 0.12, 22), line([[-1.5, 0.4, -0.6], [-0.8, 0.42, -0.74], [-0.1, 0.52, -0.62]], 0.1, 0.12, 22)]);

  // blood cells travelling through the chambers
  const mid = [[-0.7, 0.05, 0.15], [-0.4, -0.45, 0.3], [-0.2, -0.1, 0.5], [-0.25, 0.6, 0.45], [-0.2, 0.9, 0.42]];
  flowOnly(heartG, [[-0.9, 2.0, -0.1], [-0.92, 1.1, -0.1], [-0.85, 0.5, 0.0]].concat(mid, [[0.2, 1.45, 0.3], [0.65, 1.56, 0.15], [1.3, 1.5, 0.0]]), 'pa', 0.05, 1.5);
  flowOnly(heartG, [[-1.3, -1.6, -0.2], [-1.32, -0.5, -0.2], [-1.05, 0.25, -0.1]].concat(mid, [[-0.1, 1.42, 0.2], [-0.5, 1.55, -0.2], [-1.3, 1.6, 0.1]]), 'pa', 0.05, 1.5);
  const lvTail = [[0.55, 0.2, -0.26], [0.65, -0.6, 0.0], [0.4, -0.3, 0.1], [0.1, 0.5, 0.05]].concat(AORTA.slice(1));
  flowOnly(heartG, [[1.7, 1.0, -0.4], [1.1, 0.82, -0.45], [0.7, 0.65, -0.45]].concat(lvTail), 'pv', 0.05, 1.5);
  flowOnly(heartG, [[-1.5, 0.95, -0.55], [-0.8, 0.9, -0.72], [-0.1, 0.75, -0.62], [0.4, 0.6, -0.5]].concat(lvTail), 'pv', 0.05, 1.5);
  flowOnly(heartG, [[1.7, 0.4, -0.5], [1.1, 0.5, -0.52], [0.7, 0.55, -0.48]].concat(lvTail), 'pv', 0.05, 1.4);

  /* ================= BODY ================= */
  const BREATHE = `{ float ax=abs(position.x); float side=1.-smoothstep(1.02,1.16,ax);
    float ch=exp(-sq((position.y-2.45)/.75))*side; float be=exp(-sq((position.y-1.35)/.55))*side*smoothstep(-.2,.4,position.z);
    transformed+=normal*uBreath*(.045*ch+.05*be); }`;
  const skinGeo = geom('skin', true);
  // skin: a real person from outside; clears up towards the viewer like an X-ray
  const skinM = living(new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, transparent: true, envMapIntensity: 0.65 }), BREATHE, `
    float x=abs(P.x), fine=vnoise(P*95.), front=smoothstep(.1,.3,P.z);
    vec3 skin=mix(vec3(.50,.235,.135),vec3(.60,.31,.19),fbm(P*7.)*1.5)*(.94+.1*fine);
    float blush=exp(-(sq((x-.27)/.12)+sq((P.y-4.45)/.1)))*front+.9*exp(-(sq(x/.09)+sq((P.y-4.43)/.06)))*smoothstep(.5,.62,P.z);
    blush+=.9*smoothstep(.43,.5,x)*step(4.3,P.y)*step(P.y,4.8)*step(P.z,.12);
    blush+=.8*smoothstep(-1.05,-1.5,P.y)*step(1.5,x)+.7*smoothstep(-5.1,-5.35,P.y)+.5*exp(-sq(length(vec2(x-.47,P.y+2.36))/.16))*front+.5*exp(-sq(length(vec2(x-1.6,P.y-1.12))/.13))*step(P.z,-.2);
    skin=mix(skin,vec3(.66,.215,.155),clamp(blush,0.,1.)*.42);
    skin=mix(skin,vec3(.36,.13,.085),.7*smoothstep(.085,.07,length(vec2(x-.56,P.y-2.5)))*step(.3,P.z));
    // lips
    float lt=4.236+.048*sqrt(max(0.,1.-sq(x/.155)))-.012*exp(-sq(x/.022)), lb=4.234-.066*sqrt(max(0.,1.-sq(x/.145)));
    float lip=smoothstep(.0,.014,lt-P.y)*smoothstep(.0,.014,P.y-lb)*step(x,.155)*step(.42,P.z); skin=mix(skin,vec3(.50,.155,.125),lip*.8);
    skin*=1.-.65*exp(-sq((P.y-4.236)/.006))*step(x,.14)*step(.42,P.z);
    // brows and lash line
    float by=4.775+.035*sin((x-.05)*9.)-.10*max(0.,x-.24), bw=mix(.024,.009,smoothstep(.1,.33,x));
    float brow=smoothstep(bw+.008,bw-.006,abs(P.y-by))*smoothstep(.05,.08,x)*smoothstep(.35,.31,x)*step(.25,P.z);
    vec3 hairC=vec3(.018,.010,.007)*(.6+1.1*vnoise(vec3(P.x*60.,P.y*14.,P.z*60.)));
    skin=mix(skin,hairC*1.5,brow*(.62+.38*vnoise(vec3(P.x*120.,P.y*40.,1.))));
    float ex=(x-.185)/.098, ey=P.y-4.655, lu=.031*(1.-ex*ex)+.007*ex, ll=-.025*(1.-ex*ex)+.007*ex;
    float lash=(exp(-sq((ey-lu-.004)/.008))+.35*exp(-sq((ey-ll+.003)/.006)))*step(abs(ex),1.06)*step(.4,P.z); skin=mix(skin,vec3(.03,.015,.01),clamp(lash,0.,1.)*.85);
    float beard=smoothstep(4.36,4.22,P.y)*smoothstep(3.86,3.98,P.y)*step(.0,P.z)*(1.-lip); skin=mix(skin,vec3(.26,.17,.145),beard*.2*(.6+.8*fine));
    // hair
    float hl=P.z>.12?5.0-.9*max(0.,x-.27)+.03*sin(x*9.):(P.z>-.2?4.75:4.46+(P.z+.5)*.18);
    if(P.z>-.02&&P.z<=.12) hl=4.74+smoothstep(.02,.12,P.z)*.12;
    float hair=smoothstep(hl-.02,hl+.045,P.y+.05*(vnoise(vec3(P.x*45.,P.y*8.,P.z*45.))-.5));
    // shorts
    float cloth=smoothstep(-1.355,-1.345,P.y)*smoothstep(.635,.625,P.y)*step(x,P.y<.3?1.18:1.22);
    float hem=max(smoothstep(.53,.545,P.y),smoothstep(-1.28,-1.295,P.y));
    vec3 cl=mix(vec3(.020,.040,.105),vec3(.035,.065,.16),hem)*(.8+.4*vnoise(P*vec3(60.,90.,60.)))*(.75+.5*fbm(vec3(P.x*3.,P.y*9.,P.z*3.)));
    c=mix(mix(skin,hairC,hair),cl,cloth);
    bump=.0009*fine*(1.-hair)*(1.-cloth)+.012*hair*vnoise(vec3(P.x*55.,P.y*12.,P.z*55.))+cloth*.02*fbm(vec3(P.x*3.,P.y*7.,P.z*3.));
    roughnessFactor=mix(mix(roughnessFactor,.36,lip),.62,max(hair*.6,cloth)); roughnessFactor=mix(roughnessFactor,1.,hair);
    float s=uSkin, edge=pow(1.-min(ndv,1.),1.7);
    float face=smoothstep(.22,.42,P.z)*smoothstep(3.9,4.0,P.y)*(1.-smoothstep(4.82,4.98,P.y));
    a=edge*min(1.,s*2.)+s*.16+face*s*.75+cloth*s*.5; a=clamp(mix(a,1.,smoothstep(.5,1.,s)),0.,1.);`, { key: 'skin' });
  const skinPre = new T.Mesh(skinGeo, living(new T.MeshBasicMaterial({ colorWrite: false }), BREATHE, '', { key: 'pre' })); skinPre.renderOrder = 19;
  skinPre.material.transparent = true; // drawn after the organs, so they stay visible through the skin
  const skin = new T.Mesh(skinGeo, skinM); skin.renderOrder = 20;
  const shell = new T.Group(); shell.add(skinPre, skin); bodyG.add(shell);

  // eyes: follow the viewer a little and blink
  const eyes = [], lids = [];
  [1, -1].forEach(s => {
    const g = new T.Group(); g.position.set(AN.EYE[0] * s, AN.EYE[1], AN.EYE[2]); shell.add(g);
    const eye = new T.Mesh(new T.SphereGeometry(AN.EYER, 40, 28), living(new T.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }), '', `
      float r=length(P.xy)/${AN.EYER.toFixed(4)}; float an=atan(P.y,P.x); float ir=step(0.,P.z)*smoothstep(.47,.44,r);
      c=mix(vec3(.74,.70,.66),vec3(.55,.33,.28),smoothstep(.5,1.,r)*.6); vec3 I=mix(vec3(.20,.085,.03),vec3(.07,.026,.01),smoothstep(.2,.46,r))*(.6+.9*vnoise(vec3(an*9.,r*5.,1.)));
      I*=1.-.8*smoothstep(.38,.46,r); c=mix(c,I,ir); c=mix(c,vec3(.004),step(0.,P.z)*smoothstep(.2,.17,r));`, { key: 'eye' }));
    g.add(eye); eyes.push(eye);
    const lid = new T.Mesh(new T.SphereGeometry(AN.EYER + 0.007, 30, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), new T.MeshStandardMaterial({ color: new T.Color(0.50, 0.24, 0.15), roughness: 0.55, side: T.DoubleSide }));
    lid.rotation.x = -0.75; g.add(lid); lids.push(lid);
  });

  // soft contact shadow and stand
  (function () {
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), gr = x.createRadialGradient(128, 128, 8, 128, 128, 126);
    gr.addColorStop(0, 'rgba(0,4,24,.85)'); gr.addColorStop(0.45, 'rgba(0,6,34,.45)'); gr.addColorStop(1, 'rgba(0,8,40,0)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    const m = new T.Mesh(new T.PlaneGeometry(4.6, 3.6), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(0, -5.41, 0.15); bodyG.add(m);
    const r = new T.Mesh(new T.RingGeometry(2.3, 2.33, 96), new T.MeshBasicMaterial({ color: 0xbcd0ff, transparent: true, opacity: 0.35, side: T.DoubleSide, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.position.y = -5.42; bodyG.add(r);
  })();

  /* organs */
  const org = (name, color, o, vert, frag, id) => reg(bodyG, mk(geom(name), living(mat(color, o), vert, frag, { attr: 'attribute float aG;', key: id })), id, 'organs');
  const lungs = ['lungL', 'lungR'].map(k => org(k, 0xd98c8a, { opacity: 0.5, rough: 0.5, clear: 0.35 },
    'vG=aG; transformed.xz+=normal.xz*uBreath*.07; transformed.y+=min(0.,position.y-3.1)*uBreath*.09;', `
      float lob=abs(vnoise(P*7.)-.5)*2., f=fbm(P*12.); c*=.72+.6*f; c=mix(c*vec3(.72,.55,.6),c,smoothstep(.0,.16,lob)); c*=1.-.55*vG;
      bump=.012*f-.02*vG; a=mix(.92,a*.55,smoothstep(.1,.85,ndv))*(diffuseColor.a/.5); a=min(a,1.);`, 'lungs'));
  lungs.forEach(m => { m.renderOrder = 8; m.userData.tOp = 0.5; });
  const down = 'vG=aG; transformed.y-=uBreath*.045;';
  org('liver', 0x7c2a22, { rough: 0.3, clear: 0.9 }, down, 'float f=fbm(P*9.); c*=.75+.6*f; c*=1.-.5*vG; bump=.006*fbm(P*22.);', 'liver');
  ['kidL', 'kidR'].forEach(k => org(k, 0x8c332c, { rough: 0.3, clear: 0.9 }, down, 'float f=fbm(P*14.); c*=.75+.6*f; c=mix(c,vec3(.72,.46,.24),smoothstep(.3,.9,vG)*.7); bump=.005*f;', 'kidneys'));
  org('brain', 0xdba497, { rough: 0.4, clear: 0.6 }, 'vG=aG; transformed+=normal*.004*uVent;',
    'c=mix(c,vec3(.42,.13,.12),smoothstep(.15,.95,vG)*.85); c*=.85+.35*fbm(P*16.); c=mix(c,vec3(.5,.08,.09),smoothstep(.045,.0,abs(vnoise(P*9.)-.5))*.35);', 'brain');

  // heart placement
  heartG.position.set(HP[0], HP[1], HP[2]); heartG.scale.setScalar(HS);

  // vessel trees: one mesh per vessel group
  (function () {
    const by = {};
    AN.vessels.forEach(v => { const k = v.id + '|' + v.k; (by[k] = by[k] || []).push(v); });
    Object.keys(by).forEach(name => {
      const [id, k] = name.split('|'), list = by[name];
      if (k === 'c') { // capillaries: red turning into blue
        const g = tubes(list, 1, 5), L = g.attributes.aL; let o = 0;
        list.forEach(v => { const n = v.p.length / 3; for (let i = 0; i < n; i++) for (let s = 0; s <= 5; s++) L.setX(o++, i / (n - 1)); });
        const m = living(mat(0xffffff, { rough: 0.4, ei: 0, emis: 0xff8a9a }), 'vG=aL;', 'c=mix(vec3(.75,.05,.07),vec3(.08,.16,.62),vG); c*=.8+.6*uFlow*vnoise(vec3(vG*14.-uFlowT*5.,P.xy*9.));', { attr: 'attribute float aL;', key: 'cap' });
        reg(bodyG, mk(g, m), id, 'micro');
        [[1.98, -1.22, 0.14], [-1.98, -1.22, 0.14], [0.55, -5.28, 0.92], [-0.55, -5.28, 0.92]].forEach(p => { proxy(bodyG, new T.SphereGeometry(0.27, 10, 8), id, 'micro').position.set(p[0], p[1], p[2]); });
        return;
      }
      const big = list.filter(v => Math.max(v.r[0], v.r[1]) > 0.02), small = list.filter(v => big.indexOf(v) < 0), m = vesselMat(k, 0, 1), L = KIND[k].layer;
      small.forEach(v => { // thin twigs need few points
        v.min = 0.0042; const n = v.p.length / 3, p = []; for (let i = 0; i < n; i++) if (i % 2 === 0 || i === n - 1) p.push(v.p[i * 3], v.p[i * 3 + 1], v.p[i * 3 + 2]); v.p = p;
      });
      if (big.length) reg(bodyG, mk(tubes(big, 1, 8), m), id, L);
      if (small.length) reg(bodyG, mk(tubes(small, 1, 4), m), id, L);
      proxy(bodyG, tubes(list.filter(v => v.m), 1.5, 5), id, L);
    });
  })();

  // tag homes
  bodyG.traverse(o => { o.userData.home = 'body'; });
  heartG.traverse(o => { o.userData.home = 'heart'; });

  /* ================= State & controls ================= */
  let skinUser = 0.4, introT = 0;
  const layers = { arteries: true, veins: true, organs: true, outline: true, flow: true };
  let mode = 'body', auto = true, bpm = 72, running = true, selId = null, hoverId = null;
  const handlers = {};
  const emit = (k, a, b) => handlers[k] && handlers[k](a, b);

  const cam = { theta: 0.3, tTheta: null, phi: 1.5, tPhi: null, wall: 0.62, dist: 17, tDist: 17, target: new T.Vector3(), tTarget: new T.Vector3() };
  const heartTarget = { pos: new T.Vector3(HP[0], HP[1], HP[2]), scale: HS };
  let aspect = 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const limits = () => mode === 'body' ? [1.3, 34] : [2.2, 14 * Math.max(1, 1.1 / aspect)];
  const defaultView = () => mode === 'body'
    ? (aspect < 0.8 ? { dist: 26, target: [0, 1, 0] } /* phone: room for the buttons above the head */ : { dist: 20.5, target: [0, 0.1, 0] })
    : { dist: 8.6 * Math.max(1, 0.85 / aspect), target: [0.05, 0.36, 0] };

  function isVisibleDeep(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
  function applyLayers() {
    pickables.forEach(m => {
      const l = m.userData.layer;
      m.visible = layers[l] !== false;
    });
    shell.visible = layers.outline;
    U.uFlow.value = layers.flow ? 1 : 0;
    flows.forEach(f => { f.im.visible = layers.flow && layers[f.layer] !== false; });
  }
  function applyMode() {
    bodyG.visible = mode === 'body';
    if (mode === 'body') { heartTarget.pos.set(HP[0], HP[1], HP[2]); heartTarget.scale = HS; }
    else { heartTarget.pos.set(0, 0, 0); heartTarget.scale = 1; }
  }
  applyLayers(); applyMode();

  function resetView(instant) {
    const d = defaultView();
    cam.tDist = d.dist; cam.tTarget.set(d.target[0], d.target[1], d.target[2]);
    cam.tTheta = null; cam.tPhi = 1.5;
    if (instant) { cam.dist = cam.tDist; cam.target.copy(cam.tTarget); }
  }
  resetView(true);

  const INSIDE = ['tricuspid', 'mitral', 'aorticValve', 'pulmValve'];
  /* picking */
  const ray = new T.Raycaster(); const ndc = new T.Vector2();
  function pick(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const list = pickables.filter(isVisibleDeep);
    const hits = ray.intersectObjects(list, false);
    if (!hits.length) return null;
    // a solid organ wins over vessels far behind it; lungs are see-through, so anything inside them wins
    const score = (x) => { const u = x.object.userData; return x.distance + (u.part === 'lungs' ? 1.4 : u.layer === 'organs' ? 0.12 : u.proxy ? 0.03 : 0) - (mode === 'heart' && INSIDE.indexOf(u.part) >= 0 ? 0.55 : 0); };
    const h = hits.reduce((a, b) => (score(b) < score(a) ? b : a));
    let id = h.object.userData.part;
    if (mode === 'body' && HEART_IDS.indexOf(id) >= 0) id = 'heart';
    return id;
  }
  function setOf(id) { return id === 'heart' ? ['heart'].concat(HEART_IDS) : [id]; }

  /* glow */
  let glowT = 0, glowMeshes = [], hoverMeshes = [];
  function meshesFor(id) {
    if (!id) return [];
    const out = [];
    setOf(id).forEach(k => (registry[k] || []).forEach(m => { if (!m.userData.proxy) out.push(m); }));
    return out;
  }
  // the rest of the body steps back while one part is being studied
  function fade(id) {
    const isHeart = id && setOf('heart').indexOf(id) >= 0;
    lungs.forEach(m => { m.userData.tOp = !id || id === 'lungs' ? 0.5 : isHeart || /pulm|aorta|svc|ivc/.test(id) ? 0.1 : 0.3; });
    cam.wall = INSIDE.indexOf(id) >= 0 ? 0.16 : 0.62;
  }
  function resetGlow(list) { list.forEach(m => { if (m.material.emissiveIntensity !== undefined) m.material.emissiveIntensity = m.userData.baseEI; }); }

  /* camera focus */
  function centerOf(id) {
    const savePos = heartG.position.clone(), saveS = heartG.scale.x;
    heartG.position.copy(heartTarget.pos); heartG.scale.setScalar(heartTarget.scale);
    root.updateMatrixWorld(true);
    const box = new T.Box3(); let any = false;
    meshesFor(id).forEach(m => {
      const inMode = m.userData.home === 'heart' || mode === 'body';
      if (inMode && m.visible) { box.expandByObject(m); any = true; }
    });
    heartG.position.copy(savePos); heartG.scale.setScalar(saveS);
    root.updateMatrixWorld(true);
    if (!any) return null;
    const c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3());
    return { c, size: Math.max(s.x, s.y, s.z) };
  }
  function focusOn(id) {
    const r = centerOf(id); if (!r) return;
    const lim = limits();
    cam.tTarget.copy(r.c);
    cam.tDist = clamp((r.size * 2.4 + 0.9) * Math.max(1, 0.8 / aspect), lim[0] + 0.3, lim[1]);
    if (mode === 'body') {
      // go round, by the shortest way, to the side from which the part is seen best
      const want = { kidneys: Math.PI - 0.35, renalArtery: Math.PI - 0.35, liver: -0.35 }[id], w = want === undefined ? 0.25 : want;
      cam.tTheta = cam.theta + Math.atan2(Math.sin(w - cam.theta), Math.cos(w - cam.theta)); cam.tPhi = 1.5;
      if (id === 'capillaries') { cam.tTarget.set(1.98, -1.1, 0.12); cam.tDist = 3.6; }
    }
  }

  function select(id, opt) {
    opt = opt || {};
    if (id && PARTS[id]) {
      const pm = PARTS[id].modes;
      if (pm.indexOf(mode) < 0) setMode(pm[0], { keepSel: true, noReset: true });
    }
    resetGlow(glowMeshes);
    selId = id || null;
    glowMeshes = meshesFor(selId); fade(selId); glowT = 0;
    if (selId && opt.focus !== false) { auto = false; emit('auto', false); focusOn(selId); }
    emit('select', selId);
  }
  function setMode(m, o) {
    o = o || {};
    if (m === mode) return;
    mode = m; applyMode(); applyLayers();
    if (!o.noReset) resetView(false);
    if (!o.keepSel) { resetGlow(glowMeshes); glowMeshes = []; selId = null; emit('select', null); }
    fade(selId); emit('mode', mode);
  }

  /* pointer interaction */
  const ptrs = new Map(); let moved = 0, downPos = null, pinch0 = 0;
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) { moved = 0; downPos = { x: e.clientX, y: e.clientY }; }
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', e => {
    const p = ptrs.get(e.pointerId);
    if (p) {
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (ptrs.size === 1) {
        moved += Math.abs(dx) + Math.abs(dy);
        cam.tTheta = cam.tPhi = null; cam.theta -= dx * 0.0065; cam.phi = clamp(cam.phi - dy * 0.0065, 0.25, Math.PI - 0.25);
        if (moved > 6 && auto) { auto = false; emit('auto', false); }
      } else if (ptrs.size === 2) {
        p.x = e.clientX; p.y = e.clientY;
        const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch0) { const lim = limits(); cam.tDist = clamp(cam.tDist * (pinch0 / d), lim[0], lim[1]); }
        pinch0 = d; moved += 10; return;
      }
      p.x = e.clientX; p.y = e.clientY;
    } else {
      hoverReq = { x: e.clientX, y: e.clientY };
    }
  });
  function endPtr(e) {
    const had = ptrs.has(e.pointerId);
    ptrs.delete(e.pointerId);
    if (had && ptrs.size === 0 && moved < 7 && e.type === 'pointerup') {
      const id = pick(e.clientX, e.clientY);
      select(id, { focus: true });
    }
    if (ptrs.size < 2) pinch0 = 0;
  }
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('pointerleave', () => { hoverReq = null; setHover(null); });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const lim = limits(); cam.tDist = clamp(cam.tDist * Math.exp(e.deltaY * 0.0012), lim[0], lim[1]);
  }, { passive: false });

  let hoverReq = null;
  function setHover(id, x, y) {
    if (id !== hoverId) {
      resetGlow(hoverMeshes); hoverId = id; hoverMeshes = meshesFor(id);
      canvas.style.cursor = id ? 'pointer' : 'grab';
    }
    emit('hover', id, id ? { x, y } : null);
  }

  /* resize / visibility */
  const maxQ = Math.min(window.devicePixelRatio || 1, 2); let quality = Math.min(maxQ, 1.25);
  let sized = false;
  function resize() {
    renderer.setPixelRatio(quality);
    const w = wrap.clientWidth, h = wrap.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const was = aspect; aspect = w / h; camera.aspect = aspect; camera.updateProjectionMatrix();
    if (!sized || (was < 0.8) !== (aspect < 0.8)) { if (!selId) resetView(!sized); sized = true; }
  }
  new ResizeObserver(resize).observe(wrap); resize();
  if ('IntersectionObserver' in window) new IntersectionObserver(es => { running = es[es.length - 1].isIntersecting; }, { threshold: 0 }).observe(wrap);

  /* animation */
  const clock = new T.Clock(); let time = 0, phase = 0, flowT = 0, nextBlink = 2.5, blinkT = 9, hoverT = 0, slow = 0, fast = 0, qT = 0;
  const dummy = new T.Object3D(), tmp = new T.Vector3(), dir = new T.Vector3();
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function frame() {
    requestAnimationFrame(frame);
    if (!running || document.hidden) { clock.getDelta(); return; }
    const raw = clock.getDelta(), dt = Math.min(raw, 0.2); time += dt; introT += dt;
    phase = (phase + dt * bpm / 60) % 1;

    // one heartbeat: atria squeeze, then ventricles, then everything relaxes
    const atr = ss(0, 0.07, phase) * (1 - ss(0.1, 0.2, phase)), vent = ss(0.14, 0.27, phase) * (1 - ss(0.4, 0.58, phase));
    // breathing: quicker when the pulse is quicker; inhaling is shorter than exhaling
    const rate = 0.22 * Math.sqrt(bpm / 72); frame.br = ((frame.br || 0) + dt * rate) % 1;
    const b = frame.br, breath = b < 0.4 ? ss(0, 0.4, b) : 1 - ss(0.42, 0.92, b);
    U.uTime.value = time; U.uPhase.value = phase; U.uVent.value = vent; U.uAtr.value = atr; U.uBreath.value = breath;
    const push = 0.45 + 1.5 * vent; flowT += dt * (bpm / 72) * push * 0.35; U.uFlowT.value = flowT;
    valves.forEach(v => {
      const want = v.kind === 'sl' ? ss(0.17, 0.23, phase) * (1 - ss(0.42, 0.5, phase)) : 1 - ss(0.12, 0.17, phase) * (1 - ss(0.5, 0.6, phase));
      v.leaves.forEach(h => { h.rotation.y = 0.12 + 1.15 * want; });
    });
    sa.material.emissiveIntensity = 0.4 + 2.2 * Math.exp(-Math.pow((phase > 0.9 ? phase - 1 : phase) / 0.07, 2));

    // skin: first a real person, then it clears up and shows what is inside
    const base = introT < 5 ? 1 + (skinUser - 1) * ss(1.4, 4.4, introT) : skinUser, tSkin = selId && introT >= 5 ? Math.min(base, 0.3) : base;
    U.uSkin.value += (tSkin - U.uSkin.value) * (introT < 5 ? 1 : 1 - Math.exp(-dt * 5));
    shell.visible = layers.outline && U.uSkin.value > 0.02;

    // eyes
    blinkT += dt; if (time > nextBlink) { nextBlink = time + 2.2 + Math.random() * 3.5; blinkT = 0; }
    const bl = ss(0, 0.07, blinkT) * (1 - ss(0.1, 0.24, blinkT));
    lids.forEach(l => { l.rotation.x = -0.75 + 1.45 * bl; l.visible = U.uSkin.value > 0.36; });
    dir.copy(camera.position).sub(tmp.set(0, AN.EYE[1], AN.EYE[2])).normalize();
    const look = dir.z > 0.2 ? 1 : 0, es = 0.76 + 0.24 * ss(0.36, 0.6, U.uSkin.value);
    eyes.forEach(e => e.scale.setScalar(es));
    eyes.forEach(e => { e.rotation.y += (clamp(Math.atan2(dir.x, dir.z), -0.42, 0.42) * look - e.rotation.y) * 0.08; e.rotation.x += (clamp(-dir.y, -0.25, 0.25) * look - e.rotation.x) * 0.08; });

    // hover picking (a few times a second is enough)
    hoverT += dt;
    if (hoverReq && !ptrs.size && hoverT > 0.06) { hoverT = 0; const id = pick(hoverReq.x, hoverReq.y); const r = wrap.getBoundingClientRect(); setHover(id, hoverReq.x - r.left, hoverReq.y - r.top); hoverReq = null; }

    // heart placement
    const k = 1 - Math.exp(-dt * 4.5);
    heartG.position.lerp(heartTarget.pos, k);
    heartG.scale.setScalar(heartG.scale.x + (heartTarget.scale - heartG.scale.x) * k);
    wall.value += ((cam.wall || 0.62) - wall.value) * k;
    lungs.forEach(m => { m.material.opacity += (m.userData.tOp - m.material.opacity) * k; });

    // camera
    if (auto && !ptrs.size) cam.theta += dt * 0.22;
    else if (cam.tTheta !== null) cam.theta += (cam.tTheta - cam.theta) * k;
    if (cam.tPhi !== null) cam.phi += (cam.tPhi - cam.phi) * k;
    cam.dist += (cam.tDist - cam.dist) * k; cam.target.lerp(cam.tTarget, k);
    const sp = Math.sin(cam.phi);
    camera.position.set(cam.target.x + cam.dist * sp * Math.sin(cam.theta), cam.target.y + cam.dist * Math.cos(cam.phi), cam.target.z + cam.dist * sp * Math.cos(cam.theta));
    camera.lookAt(cam.target);

    // glow: a short flash on the chosen part, then only a faint light so its real colours stay visible
    glowT += dt;
    const g = 0.1 + 0.55 * Math.exp(-glowT * 1.6) * (0.6 + 0.4 * Math.sin(glowT * 9));
    hoverMeshes.forEach(m => { m.material.emissiveIntensity = m.userData.baseEI + 0.22; });
    glowMeshes.forEach(m => { m.material.emissiveIntensity = m.userData.baseEI + g; });

    // blood cells (inside the heart they are big enough to be seen only when the heart is close)
    const near = mode === 'heart' || (cam.dist < 6 && cam.target.distanceTo(heartG.position) < 1.5);
    flows.forEach(f => { f.im.visible = near && layers.flow && layers[f.layer] !== false; });
    if (layers.flow && near) {
      flows.forEach(f => {
        if (!f.im.visible) return;
        f.phase = (f.phase + dt * f.speed * (bpm / 72) * push / f.len) % 1;
        for (let i = 0; i < f.n; i++) {
          const o = f.off[i], u = (f.phase + (i + o.j) / f.n) % 1 * f.N, j = Math.min(Math.floor(u), f.N - 1), w = u - j, A = f.tab[j], B = f.tab[j + 1];
          dummy.position.set(A.x + (B.x - A.x) * w + Math.cos(o.a) * o.d, A.y + (B.y - A.y) * w + Math.sin(o.a) * o.d * 0.6, A.z + (B.z - A.z) * w + Math.sin(o.a + 1) * o.d);
          dummy.rotation.set(o.ex + time * o.w, o.ey + time * o.w * 0.7, 0); dummy.scale.setScalar(o.s * Math.min(1, u / 8, (f.N - u) / 8));
          dummy.updateMatrix(); f.im.setMatrixAt(i, dummy.matrix);
        }
        f.im.instanceMatrix.needsUpdate = true;
      });
    }
    renderer.render(scene, camera);

    // weak graphics cards: lower the sharpness until the movement is smooth
    slow = slow * 0.95 + (dt > 0.04 && raw < 0.4 ? 0.05 : 0); fast = fast * 0.99 + (dt < 0.02 ? 0.01 : 0);
    if (time - qT > 1.5) {
      if (slow > 0.6 && quality > 0.6) { quality = Math.max(0.6, quality * 0.8); qT = time; slow = 0; resize(); }
      else if (fast > 0.97 && quality < maxQ && time - qT > 8 && time < 60) { quality = Math.min(maxQ, quality * 1.15); qT = time; fast = 0; resize(); }
    }
  }
  frame();

  window.Viewer = {
    setMode: (m) => setMode(m),
    getMode: () => mode,
    select: (id, o) => select(id, o),
    clear: () => select(null),
    setLayer: (k, v) => { layers[k] = v; applyLayers(); },
    setAuto: (v) => { auto = v; },
    setSkin: (v) => { skinUser = clamp(+v, 0, 1); introT = 9; },
    setBpm: (v) => { bpm = clamp(+v || 72, 40, 180); },
    zoom: (f) => { const lim = limits(); cam.tDist = clamp(cam.tDist * f, lim[0], lim[1]); },
    reset: () => { resetView(false); select(null); },
    on: (k, fn) => { handlers[k] = fn; },
  };
})();
