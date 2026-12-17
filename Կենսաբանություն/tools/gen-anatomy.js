/* Builds js/anatomy.js — human body and organ meshes for js/viewer.js.
   Shapes are signed-distance fields turned into meshes (surface nets).
   Run:  node tools/gen-anatomy.js
   Units: the figure is 10.7 high (floor y = -5.4). +x = the person's left, +z = front. */
'use strict';
const fs = require('fs'), path = require('path');
const { sqrt, abs, min, max, hypot, sin, cos, exp, PI } = Math;

/* ---------- field helpers ---------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = (d, s) => exp(-(d * d) / (s * s));
function ell(x, y, z, c, r) {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2];
  const k0 = hypot(a, b, d), k1 = hypot(a / r[0], b / r[1], d / r[2]);
  return k1 < 1e-9 ? -min(r[0], r[1], r[2]) : k0 * (k0 - 1) / k1;
}
// tapered capsule; fz flattens the section along z (fz < 1 = thinner)
function cone(x, y, z, a, b, ra, rb, fz) {
  const f = fz || 1;
  const bx = b[0] - a[0], by = b[1] - a[1], bz = (b[2] - a[2]) / f;
  const px = x - a[0], py = y - a[1], pz = (z - a[2]) / f;
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return (hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)) * min(1, f + 0.15);
}
function table(rows, y) { // smooth interpolation in a table sorted by descending y
  const n = rows.length;
  if (y >= rows[0][0]) return rows[0]; if (y <= rows[n - 1][0]) return rows[n - 1];
  let i = 0; while (rows[i + 1][0] > y) i++;
  const p1 = rows[i], p2 = rows[i + 1], p0 = rows[i - 1] || p1, p3 = rows[i + 2] || p2;
  const t = (p1[0] - y) / (p1[0] - p2[0]), t2 = t * t, t3 = t2 * t;
  return p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * t3));
}

/* ---------- skeleton landmarks (shared with the vessels) ---------- */
const SH = [1.2, 2.93, -0.08], EL = [1.6, 1.15, -0.12], WR = [1.93, -0.36, 0.08];
const HIP = [0.5, -0.05, -0.02], KN = [0.47, -2.4, 0.04], AN = [0.45, -4.92, -0.1];

/* ---------- torso ---------- */
const TORSO = [ // y, half width, half depth, centre z
  [3.5, 0.42, 0.3, -0.14], [3.25, 0.82, 0.42, -0.12], [2.95, 1.02, 0.54, -0.07], [2.5, 1.04, 0.64, -0.02],
  [2.05, 0.97, 0.63, 0], [1.6, 0.87, 0.57, 0.01], [1.15, 0.81, 0.52, 0.02], [0.75, 0.86, 0.53, 0.01],
  [0.3, 0.97, 0.58, -0.03], [-0.1, 1.0, 0.58, -0.06], [-0.45, 0.9, 0.46, -0.05]];
function torso(x, y, z) {
  const r = table(TORSO, y), w = r[1], d = r[2], zz = z - r[3];
  const p = 2.35, q = Math.pow(Math.pow(abs(x) / w, p) + Math.pow(abs(zz) / d, p), 1 / p);
  let f = (q - 1) * (w * d / hypot(w * zz / (d + 1e-6) * 0 + w, d)) * 1.25;
  return smax(smax(f, y - 3.42, 0.35), -0.5 - y, 0.4);
}

/* ---------- head ---------- */
const EYE = [0.185, 4.655, 0.455], EYER = 0.098;
function head(x, y, z) {
  let d = ell(x, y, z, [0, 4.83, -0.02], [0.475, 0.5, 0.585]);              // cranium
  d = smin(d, ell(x, y, z, [0, 4.5, 0.16], [0.4, 0.46, 0.4]), 0.18);        // face
  d = smin(d, cone(x, y, z, [0.275, 4.32, -0.02], [0.06, 4.04, 0.38], 0.11, 0.11), 0.18); // jaw line
  d = smin(d, ell(x, y, z, [0, 4.02, 0.46], [0.12, 0.09, 0.085]), 0.1);     // chin
  d = smin(d, ell(x, y, z, [0.25, 4.48, 0.35], [0.12, 0.09, 0.1]), 0.16);   // cheekbone
  d = smin(d, ell(x, y, z, [0.2, 4.32, 0.3], [0.16, 0.2, 0.18]), 0.16);     // cheek
  d = smin(d, cone(x, y, z, [0.07, 4.765, 0.545], [0.29, 4.79, 0.42], 0.045, 0.045), 0.1); // brow ridge
  d = smax(d, -ell(x, y, z, [0.19, 4.66, 0.6], [0.125, 0.07, 0.13]), 0.09); // orbit
  // nose
  d = smin(d, cone(x, y, z, [0, 4.72, 0.535], [0, 4.46, 0.665], 0.04, 0.055), 0.07);
  d = smin(d, ell(x, y, z, [0, 4.435, 0.67], [0.062, 0.055, 0.065]), 0.04);
  d = smin(d, ell(x, y, z, [0.066, 4.42, 0.605], [0.046, 0.042, 0.06]), 0.03);
  d = smax(d, -ell(x, y, z, [0.036, 4.385, 0.645], [0.022, 0.026, 0.034]), 0.02);
  // mouth
  d = smin(d, ell(x, y, z, [0, 4.235, 0.45], [0.17, 0.13, 0.115]), 0.08);
  d = smin(d, cone(x, y, z, [0.03, 4.272, 0.563], [0.135, 4.238, 0.495], 0.03, 0.013), 0.025);
  d = smin(d, cone(x, y, z, [0, 4.2, 0.555], [0.125, 4.232, 0.495], 0.036, 0.014), 0.025);
  d += 0.013 * gauss(y - (4.236 + 0.004 * cos(x * 30)), 0.012) * step(0.17, 0.13, x) * step(0.4, 0.5, z);
  d += 0.012 * gauss(x, 0.022) * gauss(y - 4.33, 0.04) * step(0.45, 0.5, z);  // philtrum
  // eyelids: a thin shell round the eyeball with an almond opening
  const ex = x - EYE[0], ey = y - EYE[1], ez = z - EYE[2];
  const shell = hypot(ex, ey, ez) - (EYER + 0.016);
  d = smin(d, shell, 0.035);
  const u = ex / 0.098, top = 0.031 * (1 - u * u) + 0.007 * u, bot = -0.025 * (1 - u * u) + 0.007 * u;
  if (abs(u) < 1.1) d = smax(d, -max(max(ey - top, bot - ey), 0.03 - ez), 0.012);
  // ear
  let e = ell(x, y, z, [0.475 + (z < -0.05 ? 0.035 : 0), 4.56, -0.06], [0.045, 0.155, 0.1]);
  e = smin(e, ell(x, y, z, [0.465, 4.42, -0.01], [0.035, 0.05, 0.045]), 0.04);
  e = smax(e, -ell(x, y, z, [0.535, 4.575, -0.045], [0.035, 0.1, 0.055]), 0.02);
  d = smin(d, e, 0.035);
  // hair: short cap with soft strands
  const h = hairMask(x, y, z);
  if (h > 0) d -= h * (0.055 + 0.009 * sin(x * 46 + 5 * sin(z * 7 + y * 3)) + 0.007 * sin(z * 41 + x * 13 + y * 9));
  return d;
}
function hairMask(x, y, z) {
  const line = z > 0.12 ? 5.0 - 0.9 * max(0, x - 0.27) + 0.1 * sin(x * 9) * 0.3 : 4.5 + (z + 0.5) * 0.18;
  const front = z > 0.12 ? line : (z > 0.0 ? 4.74 : (z > -0.2 ? 4.76 : line - 0.04));
  const blend = z > 0.12 ? front : z > -0.02 ? 4.74 + (line - 4.74) * 0 + step(0.02, 0.12, z) * 0.1 : front;
  return step(blend - 0.03, blend + 0.05, y);
}

/* ---------- whole skin surface (x is mirrored) ---------- */
function limb(x, y, z) { // arm + hand
  let d = cone(x, y, z, SH, EL, 0.285, 0.185);
  d = smin(d, ell(x, y, z, [1.24, 2.88, -0.06], [0.31, 0.44, 0.33]), 0.14);          // deltoid
  d = smin(d, ell(x, y, z, [1.42, 2.05, 0.07], [0.17, 0.46, 0.17]), 0.12);           // biceps
  d = smin(d, ell(x, y, z, [1.42, 2.1, -0.21], [0.18, 0.5, 0.15]), 0.12);            // triceps
  d = smin(d, cone(x, y, z, EL, WR, 0.19, 0.125, 0.9), 0.1);
  d = smin(d, ell(x, y, z, [1.7, 0.78, -0.02], [0.2, 0.46, 0.18]), 0.14);            // forearm
  d = smin(d, ell(x, y, z, [1.6, 1.12, -0.25], [0.08, 0.1, 0.06]), 0.1);             // elbow tip
  return d;
}
const ax = [0.21, -0.978], sd = [0.978, 0.21]; // hand axis (down) and side (away from the body)
const hpt = (s, l, z) => [WR[0] + ax[0] * l + sd[0] * s, WR[1] + ax[1] * l + sd[1] * s, WR[2] + z];
const FING = [[-0.175, 0.6, 0.43, 0.046], [-0.06, 0.65, 0.53, 0.052], [0.06, 0.66, 0.58, 0.054], [0.175, 0.62, 0.51, 0.052]]; // little..index
const FB = FING.map(([s, l, len, r]) => ({ r, p: [hpt(s * 0.9, l - 0.12, 0), hpt(s * 1.08, l + len * 0.45, 0.03), hpt(s * 1.17, l + len * 0.76, 0.085), hpt(s * 1.2, l + len, 0.15)] }));
const TH = [hpt(0.1, 0.14, 0.03), hpt(0.27, 0.42, 0.1), hpt(0.35, 0.66, 0.15), hpt(0.375, 0.86, 0.17)];
function hand(x, y, z) {
  if (y > 0.2 || x < 1.4) return 9;
  let d = cone(x, y, z, hpt(-0.085, 0.12, 0), hpt(-0.115, 0.54, 0), 0.12, 0.115, 0.72);
  d = smin(d, cone(x, y, z, hpt(0.07, 0.12, 0), hpt(0.12, 0.56, 0), 0.12, 0.12, 0.72), 0.08);
  d = smin(d, cone(x, y, z, hpt(0, -0.05, 0), hpt(0, 0.2, 0), 0.125, 0.14, 0.75), 0.1);
  let f = 9;
  for (const { p, r } of FB) {
    let g = cone(x, y, z, p[0], p[1], r * 1.12, r, 1);
    g = smin(g, cone(x, y, z, p[1], p[2], r, r * 0.92, 1), 0.02);
    g = smin(g, cone(x, y, z, p[2], p[3], r * 0.94, r * 0.76, 1), 0.02);
    f = min(f, g);
  }
  d = smin(d, f, 0.035);
  let t = cone(x, y, z, TH[0], TH[1], 0.115, 0.085, 1);
  t = smin(t, cone(x, y, z, TH[1], TH[2], 0.078, 0.063, 1), 0.04);
  t = smin(t, cone(x, y, z, TH[2], TH[3], 0.064, 0.046, 1), 0.03);
  return smin(d, t, 0.07);
}
const TOES = [[0.335, 1.0, 0.085], [0.475, 1.01, 0.06], [0.585, 0.95, 0.055], [0.685, 0.86, 0.051], [0.77, 0.75, 0.048]];
function leg(x, y, z) {
  if (y > 0.75) return 9;
  let d = cone(x, y, z, HIP, KN, 0.49, 0.25);
  d = smin(d, ell(x, y, z, [0.5, -1.15, 0.16], [0.34, 0.95, 0.3]), 0.2);             // quadriceps
  d = smin(d, ell(x, y, z, [0.47, -1.3, -0.2], [0.33, 0.85, 0.24]), 0.2);            // hamstrings
  d = smin(d, ell(x, y, z, [0.47, -2.36, 0.2], [0.15, 0.18, 0.11]), 0.14);           // kneecap
  d = smin(d, cone(x, y, z, KN, AN, 0.235, 0.135), 0.12);
  d = smin(d, ell(x, y, z, [0.54, -3.2, -0.16], [0.2, 0.66, 0.21]), 0.12);           // calf
  d = smin(d, ell(x, y, z, [0.37, -3.25, -0.17], [0.18, 0.6, 0.21]), 0.12);
  d = smin(d, ell(x, y, z, [0.585, -4.9, -0.08], [0.06, 0.08, 0.08]), 0.08);         // ankle bones
  d = smin(d, ell(x, y, z, [0.325, -4.85, -0.05], [0.06, 0.08, 0.08]), 0.08);
  if (y < -4.2) {
    let f = cone(x, y, z, [0.45, -4.85, -0.12], [0.45, -5.22, -0.3], 0.14, 0.165);     // heel
    f = smin(f, cone(x, y, z, [0.44, -4.95, 0.02], [0.5, -5.22, 0.65], 0.19, 0.12), 0.16);
    f = smin(f, cone(x, y, z, [0.5, -5.25, -0.2], [0.63, -5.27, 0.62], 0.13, 0.12), 0.12);
    f = smin(f, cone(x, y, z, [0.38, -5.24, 0.45], [0.39, -5.27, 0.72], 0.1, 0.12), 0.1);
    let t = 9;
    for (const [tx, tz, r] of TOES) t = min(t, smin(cone(x, y, z, [tx * 0.96 + 0.02, -5.27, tz - 0.32], [tx, -5.28, tz - 0.06], r, r * 0.9), ell(x, y, z, [tx, -5.305, tz], [r * 1.05, r * 0.95, r * 1.15]), 0.03));
    f = smin(f, t, 0.04);
    d = smax(smin(d, f, 0.14), -5.39 - y, 0.04);
  }
  return d;
}
function skin(x0, y, z) {
  const x = abs(x0);
  let d = torso(x, y, z);
  if (y > 1.2) {
    d = smin(d, cone(x, y, z, [0.1, 3.75, -0.24], [1.08, 3.2, -0.14], 0.17, 0.15), 0.22);  // trapezius
    d = smin(d, ell(x, y, z, [0.46, 2.62, 0.42], [0.47, 0.34, 0.22]), 0.12);               // pectoral
    d = smin(d, ell(x, y, z, [0.72, 2.3, -0.28], [0.36, 0.75, 0.3]), 0.2);                  // latissimus
    d = smin(d, cone(x, y, z, [0.1, 3.27, 0.28], [1.1, 3.27, 0.02], 0.035, 0.045), 0.09);  // collarbone
    d += 0.05 * gauss(x, 0.07) * gauss(y - 2.65, 0.5) * step(0.2, 0.5, z);                // sternum furrow
    d += 0.035 * gauss(x, 0.09) * step(3.4, 3, y) * step(-0.3, -0.5, z);                  // spine furrow
  } else d += 0.035 * gauss(x, 0.09) * step(-0.3, -0.45, z) * step(0, 0.4, y);
  if (y > 0 && y < 2.4 && z > 0.2) {                                                      // abdomen
    d += 0.016 * gauss(x, 0.05) * step(0.6, 1, y) * step(2.2, 1.9, y);
    d += 0.012 * (gauss(y - 1.95, 0.05) + gauss(y - 1.62, 0.05) + gauss(y - 1.28, 0.05)) * step(0.42, 0.25, x);
    d += 0.07 * gauss(hypot(x, (y - 1.0) * 0.8), 0.04);                                   // navel
    d += 0.02 * gauss(x - 0.44, 0.07) * step(0.5, 1, y) * step(2.1, 1.8, y);
  }
  if (y < 0.9) {
    d = smin(d, ell(x, y, z, [0.45, -0.12, -0.4], [0.45, 0.46, 0.36]), 0.16);              // glutes
    d = smin(d, leg(x, y, z), 0.1);
    d = smin(d, ell(x, y, z, [0, -0.32, 0.22], [0.28, 0.34, 0.3]), 0.15);                  // smooth shorts front
  }
  if (x > 0.7) { let a = limb(x, y, z); a = smin(a, hand(x, y, z), 0.06); d = smin(d, a, y > 2.2 ? 0.13 : 0.03); }
  if (y > 3) {
    let n = cone(x, y, z, [0, 3.3, -0.14], [0, 4.4, -0.06], 0.335, 0.3);
    n = smin(n, cone(x, y, z, [0.06, 3.32, 0.22], [0.33, 4.25, -0.14], 0.05, 0.075), 0.1);  // neck muscles
    n = smin(n, ell(x, y, z, [0, 3.82, 0.2], [0.07, 0.1, 0.07]), 0.1);                      // larynx
    d = smin(d, n, 0.16); d = smin(d, head(x, y, z), y < 4.3 ? 0.09 : 0.03);
  }
  // cloth of the shorts: slightly thicker than the skin
  d -= 0.02 * step(-1.36, -1.34, y) * step(0.64, 0.62, y) * step(1.25, 1.2, x);
  return d;
}

/* ---------- heart (own coordinates, scale ~ 1 = 2.4 units high) ---------- */
const HS = 0.37, HP = [0.16, 2.32, 0.08];
const h2b = (p) => [HP[0] + HS * p[0], HP[1] + HS * p[1], HP[2] + HS * p[2]];
const chambers = {
  lv: (x, y, z) => { let d = cone(x, y, z, [0.42, -0.12, -0.12], [0.98, -1.42, 0.12], 0.72, 0.27); return smin(d, ell(x, y, z, [0.62, -0.62, -0.02], [0.66, 0.82, 0.66]), 0.3); },
  rv: (x, y, z) => { let d = cone(x, y, z, [-0.52, -0.12, 0.2], [0.68, -1.28, 0.28], 0.56, 0.24); d = smin(d, ell(x, y, z, [-0.2, -0.45, 0.36], [0.68, 0.66, 0.5]), 0.3); return smin(d, cone(x, y, z, [-0.15, 0, 0.5], [-0.25, 0.6, 0.45], 0.38, 0.25), 0.25); },
  ra: (x, y, z) => { let d = ell(x, y, z, [-0.98, 0.5, -0.14], [0.5, 0.66, 0.5]); return smin(d, cone(x, y, z, [-0.85, 0.75, 0.22], [-0.42, 0.95, 0.38], 0.22, 0.11) + 0.02 * sin(x * 22) * sin(y * 19), 0.15); },
  la: (x, y, z) => { let d = ell(x, y, z, [0.5, 0.62, -0.5], [0.72, 0.46, 0.42]); return smin(d, cone(x, y, z, [0.95, 0.6, -0.2], [0.82, 0.62, 0.36], 0.22, 0.1) + 0.02 * sin(x * 23) * sin(z * 21), 0.15); },
};
const CK = ['lv', 'rv', 'ra', 'la'];
function heartAll(x, y, z) {
  const v = CK.map(k => chambers[k](x, y, z)), s = [...v].sort((a, b) => a - b);
  let d = smin(smin(v[0], v[1], 0.16), smin(v[2], v[3], 0.12), 0.14);
  d += 0.055 * gauss(s[1] - s[0], 0.1);                                              // grooves between chambers
  d += 0.008 * sin((x * 0.8 + y) * 26 + 3 * sin(z * 4)) * step(0.4, 0.1, y);         // muscle bundles
  return { d, id: v.indexOf(s[0]), g: gauss(s[1] - s[0], 0.2) };
}

/* ---------- organs (body coordinates) ---------- */
const inT = (x, y, z) => skinCore(x, y, z);
function skinCore(x, y, z) { let d = torso(x, y, z); return smin(d, ell(abs(x), y, z, [0.3, 3.3, -0.1], [0.36, 0.3, 0.28]), 0.15); }
const diaph = (x, y, z) => x < 0 ? ell(x, y, z, [-0.42, 1.2, -0.02], [0.8, 0.98, 0.78]) : ell(x, y, z, [0.45, 1.15, -0.02], [0.78, 0.93, 0.78]);
const heartInBody = (x, y, z) => heartAll((x - HP[0]) / HS, (y - HP[1]) / HS, (z - HP[2]) / HS).d * HS;
function lung(side) {
  return (x, y, z) => {
    let d = skinCore(x, y, z) + 0.19;
    d = smax(d, ell(x, y, z, [side * 0.52, 2.5, -0.1], [0.5, 1.08, 0.6]), 0.1);
    d = smax(d, -diaph(x, y, z), 0.06);
    d = smax(d, -(heartInBody(x, y, z) - 0.06), 0.1);
    d = smax(d, -(x * side - 0.17), 0.1);
    const ob = y - (2.5 + (-z) * 0.95 - 0.05);                                        // oblique fissure
    let g = gauss(ob, 0.028);
    if (side < 0 && z > -0.1) g = max(g, gauss(y - 2.62, 0.025) * step(0, 0.1, -ob + 0.15 + (y - 2.5 > 0 ? 0.2 : 0)) * step(-0.1, 0.05, z));
    return { d: d + 0.05 * g + 0.004 * sin(x * 31) * sin(y * 27) * sin(z * 29), g };
  };
}
function liver(x, y, z) {
  let d = ell(x, y, z, [-0.42, 1.68, 0.06], [0.66, 0.5, 0.52]);
  d = smin(d, cone(x, y, z, [-0.3, 1.82, 0.18], [0.42, 1.94, 0.22], 0.28, 0.1), 0.2);
  d = smax(d, skinCore(x, y, z) + 0.16, 0.08);
  d = smax(d, diaph(x, y, z) + 0.05, 0.08);
  d = smax(d, (y - 1.4) * -0.9 + (x + 0.75) * 0.42 - 0.02 - z * 0.1, 0.1);
  const g = gauss(x + 0.06 + (y - 1.8) * 0.1, 0.03) * step(0.1, 0.3, z);
  return { d: d + 0.04 * g, g };
}
const kidney = (side) => (x, y, z) => {
  const cy = side > 0 ? 1.42 : 1.32, px = (x - side * 0.46), py = y - cy, a = side * 0.2;
  const u = px * cos(a) + py * sin(a), v = -px * sin(a) + py * cos(a), w = z + 0.27;
  let d = ell(u, v, w, [0, 0, 0], [0.17, 0.33, 0.14]);
  d = smax(d, -ell(u, v, w, [-side * 0.2, 0, 0.02], [0.1, 0.13, 0.12]), 0.08);
  return { d, g: gauss(hypot(u + side * 0.12, v), 0.12) };
};
function brain(x0, y, z) {
  const x = abs(x0);
  let d = ell(x, y, z, [0.145, 4.9, 0.0], [0.23, 0.31, 0.46]);
  d = smin(d, ell(x, y, z, [0.24, 4.76, 0.06], [0.13, 0.15, 0.27]), 0.08);
  d = smax(d, 0.008 - x, 0.03);
  const wx = x * 19 + 2.2 * sin(y * 11 + z * 5) + (x0 < 0 ? 1.3 : 0), wy = y * 19 + 2.2 * sin(z * 10 + x * 7), wz = z * 18 + 2.2 * sin(x * 12 + y * 6);
  const n = sin(wx) * cos(wy) + sin(wy) * cos(wz) + sin(wz) * cos(wx), g = exp(-n * n * 5);
  d += 0.042 * g - 0.01;
  const cb = ell(x, y, z, [0.11, 4.6, -0.27], [0.17, 0.12, 0.17]) + 0.008 * sin(y * 120);
  const st = cone(x, y, z, [0, 4.72, -0.08], [0, 4.4, -0.16], 0.08, 0.045);
  const e = min(cb, st);
  return { d: smin(d, e, 0.02), g: cb < d ? 0.35 : g };
}

/* ---------- surface nets on a non-uniform grid ---------- */
function axis(parts) { const out = [parts[0][0]]; for (const [a, b, h] of parts) { const n = Math.ceil((b - a) / h); for (let i = 1; i <= n; i++) out.push(a + (b - a) * i / n); } return out; }
function mesh(fn, X, Y, Z, half) {
  const nx = X.length, ny = Y.length, nz = Z.length, F = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => (k * ny + j) * nx + i;
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F[id(i, j, k)] = fn(X[i], Y[j], Z[k]);
  const vid = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [];
  const C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = C.map(c => F[id(i + c[0], j + c[1], k + c[2])]);
    let m = 0; v.forEach(a => { if (a < 0) m++; }); if (!m || m === 8) continue;
    let p = [0, 0, 0], n = 0;
    for (const [a, b] of E) if ((v[a] < 0) !== (v[b] < 0)) {
      const t = v[a] / (v[a] - v[b]); n++;
      for (let c = 0; c < 3; c++) { const G = [X, Y, Z][c], o = [i, j, k][c], q = C[a][c] + (C[b][c] - C[a][c]) * t; p[c] += G[o] + (G[o + 1] - G[o]) * q; }
    }
    p = p.map(q => q / n);
    for (let it = 0; it < 2; it++) { // pull onto the true surface
      const g = grad(fn, p, 0.004), d = fn(p[0], p[1], p[2]), s = clamp(d, -0.02, 0.02); p = [p[0] - g[0] * s, p[1] - g[1] * s, p[2] - g[2] * s];
    }
    if (half && i === 0) p[0] = 0;
    vid[id(i, j, k)] = P.length / 3; P.push(p[0], p[1], p[2]);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = half ? 0 : 1; i < nx - 1; i++) {
    const a = F[id(i, j, k)] < 0;
    const quad = (b, q) => { if (a === b) return; const r = q.map(o => vid[id(i - o[0], j - o[1], k - o[2])]); if (r.some(e => e < 0)) return; if (a) I.push(r[0], r[1], r[2], r[0], r[2], r[3]); else I.push(r[0], r[2], r[1], r[0], r[3], r[2]); };
    quad(F[id(i + 1, j, k)] < 0, [[0, 1, 1], [0, 0, 1], [0, 0, 0], [0, 1, 0]]);
    if (i > 0) { quad(F[id(i, j + 1, k)] < 0, [[1, 0, 1], [1, 0, 0], [0, 0, 0], [0, 0, 1]]); quad(F[id(i, j, k + 1)] < 0, [[1, 1, 0], [0, 1, 0], [0, 0, 0], [1, 0, 0]]); }
  }
  return { P, I };
}
function grad(fn, p, e) {
  const g = [fn(p[0] + e, p[1], p[2]) - fn(p[0] - e, p[1], p[2]), fn(p[0], p[1] + e, p[2]) - fn(p[0], p[1] - e, p[2]), fn(p[0], p[1], p[2] + e) - fn(p[0], p[1], p[2] - e)];
  const l = hypot(g[0], g[1], g[2]) || 1; return [g[0] / l, g[1] / l, g[2] / l];
}
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
function pack(m, fn, extra, ne) {
  const n = m.P.length / 3, pos = new Int16Array(n * 3), nor = new Int8Array(n * 3), g = new Uint8Array(n);
  let M = 0; for (const v of m.P) M = max(M, abs(v)); const s = M / 32767;
  for (let i = 0; i < n; i++) {
    const p = [m.P[i * 3], m.P[i * 3 + 1], m.P[i * 3 + 2]], q = grad(fn, p, ne || 0.008);
    for (let c = 0; c < 3; c++) { pos[i * 3 + c] = Math.round(p[c] / s); nor[i * 3 + c] = Math.round(q[c] * 127); }
    g[i] = extra ? clamp(Math.round(extra(p[0], p[1], p[2]) * 255), 0, 255) : 0;
  }
  return { s, p: b64(pos), n: b64(nor), g: extra ? b64(g) : '', i: b64(n < 65536 ? new Uint16Array(m.I) : new Uint32Array(m.I)), w: n < 65536 ? 2 : 4, c: n };
}
const uni = (a, b, h) => axis([[a, b, h]]);

/* ---------- vessels: polylines inside the body, point order = direction of blood flow ---------- */
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const add3 = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const norm = (a) => { const l = hypot(...a) || 1; return a.map(v => v / l); };
function resample(pts, h) { // Catmull-Rom, roughly every h units
  const o = []; const g = (i) => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i < pts.length - 1; i++) {
    const n = max(1, Math.round(hypot(g(i + 1)[0] - g(i)[0], g(i + 1)[1] - g(i)[1], g(i + 1)[2] - g(i)[2]) / h));
    for (let j = 0; j < n; j++) { const t = j / n, a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2); o.push([0, 1, 2].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); }
  }
  o.push(pts[pts.length - 1]); return o;
}
const vessels = [];
// field: stay where field < -margin. Branches wander away from the trunk and taper.
function grow(p, dir, len, field, margin, wob) {
  const o = [p]; let d = norm(dir); const h = 0.055;
  for (let i = 0; i < len / h; i++) {
    d = norm(add3(d, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], wob));
    let q = add3(p, d, h); const f = field(...q);
    if (f > -margin) { const g = grad(field, q, 0.01); d = norm(add3(d, g, -0.9)); q = add3(p, d, h); if (field(...q) > -margin * 0.4) q = add3(q, g, -(field(...q) + margin * 0.6)); }
    p = q; o.push(p);
  }
  return o;
}
function vessel(id, k, pts, r0, r1, o) {
  o = o || {};
  const line = resample(pts, 0.09), vein = k === 'v' || k === 'pv';
  vessels.push({ id, k, r: [r0, r1], p: line, main: 1 });
  const n = o.n || 0, field = o.field || skin, margin = o.margin || 0.06;
  for (let i = 0; i < n; i++) {
    const t = (o.from || 0.1) + ((o.to || 0.96) - (o.from || 0.1)) * (i + rnd() * 0.7) / n, j = clamp(Math.floor(t * (line.length - 1)), 0, line.length - 2);
    const p = line[j], tan = norm(add3(line[j + 1], p, -1)), s = vein ? -1 : 1;
    let side = [rnd() - 0.5, (rnd() - 0.5) * 0.6, rnd() - 0.5]; const dot = side[0] * tan[0] + side[1] * tan[1] + side[2] * tan[2]; side = norm(add3(side, tan, -dot));
    const rr = (vein ? r1 + (r0 - r1) * (1 - t) : r0 + (r1 - r0) * t), len = (o.len || 0.5) * (0.6 + 0.7 * rnd());
    const b = grow(p, add3(tan.map(v => v * s * 1.1), side, 0.9), len, field, margin, o.wob || 0.3);
    const put = (q, a) => vessels.push({ id, k, r: vein ? [a * 0.3, a] : [a, a * 0.3], p: vein ? q.slice().reverse() : q });
    put(b, rr * 0.5);
    for (let m = 0; m < (o.sub === undefined ? 2 : o.sub); m++) {
      const c = Math.floor(b.length * (0.3 + 0.4 * rnd())); if (!b[c + 1]) continue;
      const dd = norm(add3(b[c + 1], b[c], -1));
      put(grow(b[c], add3(dd, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], 1.4), len * 0.55, field, margin, 0.3), rr * 0.3);
    }
  }
}
const mir = (pts) => pts.map(p => [-p[0], p[1], p[2]]);
const both = (f) => { f(p => p, 1); f(mir, -1); };
const overBrain = (x, y, z) => max(skin(x, y, z), -ell(abs(x), y, z, [0.1, 4.88, 0], [0.28, 0.33, 0.48]));
function buildVessels() {
  // trunk
  vessel('aorta', 'a', [h2b([1.05, 0.7, -0.75]), [0.42, 2.15, -0.3], [0.22, 1.7, -0.32], [0.08, 1.35, -0.27], [0.03, 1.0, -0.2]], 0.075, 0.06);
  for (let i = 0; i < 7; i++) both((m) => { const y = 2.95 - i * 0.2, w = table(TORSO, y); // intercostal arteries
    vessel('aorta', 'a', m([[0.12, y - 0.1, -0.36], [w[1] * 0.55, y - 0.02, -w[2] * 0.82 + w[3]], [w[1] * 0.86, y - 0.12, -0.12], [w[1] * 0.8, y - 0.25, 0.28]]), 0.016, 0.007); });
  vessel('aorta', 'a', [[0.12, 1.5, -0.28], [0.02, 1.58, -0.05], [-0.2, 1.68, 0.02], [-0.45, 1.75, 0.02]], 0.03, 0.015);       // to the liver
  vessel('aorta', 'a', [[0.07, 1.3, -0.25], [0.04, 1.15, 0.05], [-0.05, 0.75, 0.18], [-0.2, 0.4, 0.2]], 0.032, 0.014, { n: 9, len: 0.5, margin: 0.14, from: 0.35 }); // mesenteric
  vessel('ivc', 'v', [[-0.08, 0.98, -0.22], [-0.12, 1.3, -0.24], [-0.24, 1.58, -0.14], h2b([-1.3, -1.6, -0.2])], 0.075, 0.072);
  vessel('renalArtery', 'a', [[0.09, 1.4, -0.28], [0.22, 1.42, -0.3], [0.4, 1.42, -0.27]], 0.032, 0.022, { n: 4, len: 0.22, field: (x, y, z) => kidney(1)(x, y, z).d - 0.05, margin: 0.02, from: 0.8, to: 1 });
  vessel('renalArtery', 'a', [[0.08, 1.36, -0.28], [-0.12, 1.34, -0.34], [-0.4, 1.32, -0.28]], 0.032, 0.022, { n: 4, len: 0.22, field: (x, y, z) => kidney(-1)(x, y, z).d - 0.05, margin: 0.02, from: 0.8, to: 1 });
  vessel('renalVein', 'v', [[0.4, 1.36, -0.22], [0.15, 1.3, -0.17], [-0.1, 1.28, -0.2]], 0.03, 0.036);
  vessel('renalVein', 'v', [[-0.4, 1.26, -0.22], [-0.28, 1.24, -0.22], [-0.13, 1.24, -0.23]], 0.03, 0.036);
  // neck and head
  const heads = (m, start, s) => {
    vessel('carotid', 'a', start.concat(m([[0.17, 3.5, 0.0], [0.19, 3.92, 0.06], [0.18, 4.3, -0.02], [0.1, 4.55, 0.02]])), 0.042, 0.03);
    vessel('carotid', 'a', m([[0.1, 4.55, 0.02], [0.2, 4.62, 0.12], [0.33, 4.75, 0.12], [0.36, 4.95, -0.02]]), 0.022, 0.01, { n: 5, len: 0.5, margin: 0.03, field: overBrain, from: 0.35 });
    vessel('carotid', 'a', m([[0.1, 4.55, 0.02], [0.05, 4.72, 0.34], [0.05, 5.0, 0.34], [0.05, 5.17, 0.1]]), 0.02, 0.009, { n: 4, len: 0.4, margin: 0.03, field: overBrain, from: 0.45 });
    vessel('carotid', 'a', m([[0.19, 3.92, 0.06], [0.31, 4.15, 0.05], [0.4, 4.45, 0.07], [0.41, 4.75, 0.12], [0.36, 5.0, 0.18]]), 0.024, 0.01, { n: 6, len: 0.4, margin: 0.03, from: 0.5 });
    vessel('carotid', 'a', m([[0.2, 3.95, 0.07], [0.28, 4.08, 0.23], [0.2, 4.25, 0.43], [0.1, 4.45, 0.52], [0.07, 4.62, 0.48]]), 0.018, 0.008, { n: 4, len: 0.25, margin: 0.03, from: 0.4 });
  };
  heads(mir, [h2b([0.3, 1.8, -0.05]), [0.02, 3.18, 0.05]]); heads(p => p, [h2b([0.56, 1.84, -0.15]), [0.27, 3.22, 0.02]]);
  const svc = h2b([-0.9, 2.0, -0.1]);
  both((m, s) => {
    const end = s < 0 ? [[-0.24, 3.25, 0.06], svc] : [[0.25, 3.22, 0.08], [0.02, 3.13, 0.09], svc];
    vessel('jugular', 'v', m([[0.22, 4.5, -0.1], [0.29, 4.2, 0.0], [0.28, 3.85, 0.05], [0.25, 3.5, 0.07]]).concat(end), 0.03, 0.046);
    vessel('jugular', 'v', m([[0.43, 4.85, 0.0], [0.4, 4.4, -0.04], [0.33, 3.95, 0.0], [0.36, 3.5, 0.04], [0.4, 3.26, 0.06]]), 0.012, 0.026, { n: 6, len: 0.4, margin: 0.025, to: 0.6 });
  });
  // arms and hands
  both((m, s) => {
    const a0 = s < 0 ? [0.02, 3.18, 0.05] : h2b([0.75, 1.82, -0.24]);
    vessel('armArtery', 'a', [a0].concat(m([[0.45, 3.22, 0.0], [0.8, 3.16, -0.03], [1.08, 2.85, -0.06], [1.24, 2.3, -0.06], [1.42, 1.6, -0.03], [1.56, 1.14, 0.02]])), 0.044, 0.034, { n: 11, len: 0.6, from: 0.3 });
    const rad = m([[1.56, 1.14, 0.02], [1.72, 0.7, 0.07], [1.9, 0.1, 0.13], hpt(0.085, 0, 0.06), hpt(0.14, 0.2, 0.05), hpt(0.06, 0.42, 0.045), hpt(-0.06, 0.42, 0.045)]);
    const uln = m([[1.56, 1.14, 0.02], [1.6, 0.75, 0.0], [1.76, 0.15, 0.06], hpt(-0.085, 0, 0.05), hpt(-0.11, 0.25, 0.045), hpt(-0.06, 0.42, 0.045)]);
    vessel('armArtery', 'a', rad, 0.026, 0.016, { n: 6, len: 0.4, to: 0.5, margin: 0.04 }); vessel('armArtery', 'a', uln, 0.026, 0.016, { n: 6, len: 0.4, to: 0.5, margin: 0.04 });
    const cap = (A, B, spread) => { for (let i = 0; i < 11; i++) { const c = [0, 1, 2].map(k => (A[k] + B[k]) / 2 + (rnd() - 0.5) * spread); vessels.push({ id: 'capillaries', k: 'c', r: [0.0075, 0.0075], p: resample([A, add3(A, add3(c, A, -1), 0.6), c, add3(B, add3(c, B, -1), 0.6), B], 0.025) }); } };
    const dig = (p, base, vb) => {
      const A = p.map(q => add3(q, [0.012, 0, 0.016], 1)), B = p.map(q => add3(q, [-0.012, 0, -0.026], 1));
      vessel('armArtery', 'a', m([base].concat(A)), 0.012, 0.007); vessel('armVein', 'v', m([vb].concat(B)).reverse(), 0.007, 0.012);
      cap(m([A[A.length - 1]])[0], m([B[B.length - 1]])[0], 0.13);
      cap(m([A[A.length - 2]])[0], m([B[B.length - 2]])[0], 0.08);
    };
    FB.forEach((f, i) => dig(f.p.slice(1), hpt([-0.1, -0.05, 0.04, 0.1][i], 0.42, 0.045), hpt([-0.1, -0.05, 0.05, 0.1][i], 0.3, -0.06)));
    dig(TH.slice(1), hpt(0.13, 0.2, 0.05), hpt(0.1, 0.12, -0.05));
    const ve = s < 0 ? [[-0.4, 3.28, 0.07], svc] : [[0.4, 3.27, 0.08], [0.05, 3.16, 0.1], svc];
    vessel('armVein', 'v', m([hpt(0.1, 0.3, -0.07), hpt(0.1, 0.0, -0.05), [1.86, 0.2, 0.17], [1.74, 0.8, 0.13], [1.66, 1.2, 0.07], [1.55, 1.9, 0.18], [1.42, 2.6, 0.2], [1.1, 3.05, 0.14], [0.8, 3.22, 0.06]]).concat(ve), 0.02, 0.046, { n: 14, len: 0.5, to: 0.7, margin: 0.025 });
    vessel('armVein', 'v', m([hpt(-0.1, 0.3, -0.07), hpt(-0.09, 0.0, -0.04), [1.68, 0.2, 0.06], [1.52, 0.8, 0.0], [1.46, 1.25, 0.02], [1.28, 1.95, -0.02], [1.17, 2.6, -0.08], [0.98, 3.06, 0.02], [0.8, 3.22, 0.06]]), 0.02, 0.034, { n: 12, len: 0.5, to: 0.8, margin: 0.025 });
    vessel('armVein', 'v', m([[1.8, 0.45, 0.15], [1.68, 0.95, 0.12], [1.5, 1.35, 0.06]]), 0.014, 0.018);
  // legs and feet
    vessel('femoralA', 'a', [[0.03, 1.0, -0.2]].concat(m([[0.2, 0.72, -0.2], [0.4, 0.3, 0.05], [0.49, -0.05, 0.24], [0.48, -0.7, 0.22], [0.4, -1.5, 0.08], [0.42, -2.1, -0.12], [0.45, -2.5, -0.14]])), 0.05, 0.036, { n: 18, len: 0.75, from: 0.2 });
    vessel('femoralA', 'a', m([[0.45, -2.5, -0.14], [0.46, -3.2, -0.08], [0.4, -4.2, -0.12], [0.35, -4.85, -0.14], [0.42, -5.2, 0.05], [0.5, -5.28, 0.45]]), 0.028, 0.014, { n: 12, len: 0.5, margin: 0.04 });
    vessel('femoralA', 'a', m([[0.45, -2.5, -0.14], [0.55, -2.75, 0.0], [0.56, -3.7, 0.07], [0.5, -4.8, 0.04], [0.48, -5.0, 0.25], [0.55, -5.17, 0.55]]), 0.026, 0.014, { n: 12, len: 0.45, margin: 0.04 });
    TOES.forEach(([x, z]) => {
      const A = [x + 0.01, -5.3, z], B = [x - 0.012, -5.265, z];
      vessel('femoralA', 'a', m([[0.53, -5.2, 0.5], [x * 0.97, -5.27, z - 0.22], A]), 0.012, 0.006); vessel('femoralV', 'v', m([B, [x * 0.97, -5.21, z - 0.2], [0.5, -5.08, 0.4]]), 0.006, 0.012); cap(m([A])[0], m([B])[0], 0.14);
    });
    vessel('femoralV', 'v', m([[0.36, -4.85, -0.18], [0.42, -4.2, -0.16], [0.49, -3.2, -0.12], [0.5, -2.5, -0.19], [0.47, -2.1, -0.17], [0.46, -1.5, 0.04], [0.41, -0.7, 0.17], [0.41, -0.05, 0.22], [0.32, 0.3, 0.02], [0.14, 0.72, -0.24]]).concat([[-0.08, 0.98, -0.22]]), 0.024, 0.056, { n: 16, len: 0.6, to: 0.8 });
    vessel('femoralV', 'v', m([[0.5, -5.08, 0.4], [0.36, -5.0, 0.12], [0.31, -4.6, -0.02], [0.24, -3.5, -0.02], [0.26, -2.4, -0.06], [0.2, -1.5, 0.1], [0.28, -0.7, 0.28], [0.41, -0.1, 0.25]]), 0.014, 0.028, { n: 18, len: 0.6, margin: 0.025, to: 0.85 });
  });
  // lungs: arteries carry oxygen-poor (blue), veins oxygen-rich (red) blood
  [1, -1].forEach(s => {
    const f = (x, y, z) => lung(s)(x, y, z).d, g = { n: 12, len: 0.8, field: f, margin: 0.03, from: 0.25, sub: 3, wob: 0.28 };
    const root = s > 0 ? [h2b([1.3, 1.5, 0]), [0.72, 2.76, -0.08]] : [h2b([-1.3, 1.6, 0.1]), [-0.45, 2.78, -0.05]], c = s > 0 ? 0.1 : -0.08;
    vessel('pulmA', 'pa', root.concat([[s * 0.68, 3.02, -0.14], [s * 0.56, 3.25, -0.14]]), 0.045, 0.016, g);
    vessel('pulmA', 'pa', root.concat([[s * 0.78, 2.45, -0.24], [s * 0.78, 2.1, -0.3]]), 0.045, 0.016, g);
    const v1 = s > 0 ? h2b([1.7, 1.0, -0.4]) : h2b([-1.5, 0.95, -0.55]), v2 = s > 0 ? h2b([1.7, 0.4, -0.5]) : h2b([-1.5, 0.4, -0.6]);
    const gv = Object.assign({}, g, { from: 0.02, to: 0.7 });
    vessel('pulmV', 'pv', [[s * 0.7, 3.1, 0.02], [s * 0.74, 2.8, -0.02], v1], 0.014, 0.036, gv);
    vessel('pulmV', 'pv', [[s * 0.82, 2.0, -0.2], [s * 0.82, 2.3, -0.2], v2], 0.014, 0.036, gv);
  });
}
// coronary arteries: polylines pressed onto the heart surface, with the surface normal of every point
const coronary = [];
function buildCoronary() {
  const f = (x, y, z) => heartAll(x, y, z).d;
  const proj = (p) => { for (let i = 0; i < 8; i++) p = add3(p, grad(f, p, 0.03), -(f(...p) - 0.012) * 0.8); return p; };
  const put = (line, r0, r1, kind) => coronary.push({ r: [r0, r1], p: line, n: line.map(p => grad(f, p, 0.05)), v: kind });
  const run = (pts, r0, r1, n, v) => {
    const line = resample(pts, 0.07).map(proj); put(line, r0, r1, v);
    for (let i = 0; i < n; i++) {
      const j = Math.floor((0.15 + 0.75 * (i + rnd() * 0.5) / n) * (line.length - 2)), tan = norm(add3(line[j + 1], line[j], -1)), g = grad(f, line[j], 0.05), s = i % 2 ? 1 : -1;
      const side = [tan[1] * g[2] - tan[2] * g[1], tan[2] * g[0] - tan[0] * g[2], tan[0] * g[1] - tan[1] * g[0]];
      let d = norm(add3(tan, side, 0.9 * s)), p = line[j]; const b = [p], len = 0.45 + 0.4 * rnd();
      for (let q = 0; q < len / 0.06; q++) { d = norm(add3(d, [rnd() - 0.5, rnd() - 0.7, rnd() - 0.5], 0.35)); p = proj(add3(p, d, 0.06)); b.push(p); }
      put(b, r0 * 0.6, 0.008, v);
      const c = Math.floor(b.length * 0.45); let p2 = b[c], d2 = norm(add3(norm(add3(b[c + 1], p2, -1)), side, -0.9 * s)); const e = [p2];
      for (let q = 0; q < len * 0.5 / 0.06; q++) { d2 = norm(add3(d2, [rnd() - 0.5, rnd() - 0.6, rnd() - 0.5], 0.35)); p2 = proj(add3(p2, d2, 0.06)); e.push(p2); }
      put(e, r0 * 0.35, 0.006, v);
    }
  };
  run([[0.1, 0.6, 0.3], [0.12, 0.3, 0.75], [0.35, -0.3, 0.75], [0.65, -0.95, 0.55], [0.95, -1.5, 0.3]], 0.042, 0.016, 7);
  run([[0.1, 0.6, 0.3], [0.65, 0.35, 0.45], [1.1, 0.2, 0.0], [1.0, 0.05, -0.5], [0.5, -0.1, -0.85]], 0.036, 0.016, 6);
  run([[-0.05, 0.6, 0.3], [-0.55, 0.4, 0.6], [-1.0, -0.05, 0.3], [-0.9, -0.45, -0.1], [-0.3, -0.75, -0.45], [0.4, -1.2, -0.4]], 0.04, 0.018, 7);
  run([[1.0, -1.45, 0.2], [0.72, -0.9, 0.6], [0.45, -0.3, 0.75], [0.3, 0.25, 0.7]], 0.02, 0.034, 3, 1);
}

module.exports = { skin, torso, heartAll, grad, chambers, HP, HS, h2b, SH, EL, WR, HIP, KN, AN, FB, TH, TOES, EYE, EYER, hpt, smin, kidney, liver };
if (require.main !== module) return;

/* ---------- build ---------- */
const out = {}; const t0 = Date.now();
const log = (k) => console.log(k.padEnd(8), out[k].c, 'vertices', ((Date.now() - t0) / 1000).toFixed(1) + 's');
{
  const X = axis([[0, 0.64, 0.027], [0.64, 1.55, 0.055], [1.55, 2.55, 0.032]]); X[0] = -0.0135; // first cell straddles the midline
  const Y = axis([[-5.5, -4.75, 0.032], [-4.75, -1.75, 0.07], [-1.75, -0.3, 0.032], [-0.3, 3.9, 0.06], [3.9, 5.45, 0.023]]);
  const Z = axis([[-1.0, -0.25, 0.05], [-0.25, 0.35, 0.036], [0.35, 0.8, 0.023], [0.8, 1.2, 0.034]]);
  out.skin = pack(mesh(skin, X, Y, Z, true), skin, null, 0.006); log('skin');
}
{
  const f = (x, y, z) => heartAll(x, y, z).d, m = mesh(f, uni(-1.7, 1.6, 0.045), uni(-1.9, 1.4, 0.045), uni(-1.2, 1.15, 0.045));
  const tri = CK.map(() => []);
  for (let i = 0; i < m.I.length; i += 3) {
    let c = [0, 0, 0]; for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) c[k] += m.P[m.I[i + j] * 3 + k] / 3;
    tri[heartAll(c[0], c[1], c[2]).id].push(m.I[i], m.I[i + 1], m.I[i + 2]);
  }
  CK.forEach((k, c) => {
    const map = new Map(), P = [], I = tri[c].map(v => { if (!map.has(v)) { map.set(v, P.length / 3); P.push(m.P[v * 3], m.P[v * 3 + 1], m.P[v * 3 + 2]); } return map.get(v); });
    out[k] = pack({ P, I }, f, (x, y, z) => heartAll(x, y, z).g, 0.012); log(k);
  });
}
const org = (k, fn, X, Y, Z, ne) => { const f = (x, y, z) => fn(x, y, z).d; out[k] = pack(mesh(f, X, Y, Z), f, (x, y, z) => fn(x, y, z).g, ne); log(k); };
org('lungL', lung(1), uni(0, 1.2, 0.036), uni(1.2, 3.7, 0.04), uni(-0.8, 0.8, 0.036));
org('lungR', lung(-1), uni(-1.2, 0, 0.036), uni(1.2, 3.7, 0.04), uni(-0.8, 0.8, 0.036));
org('liver', liver, uni(-1.2, 0.7, 0.04), uni(1.0, 2.4, 0.04), uni(-0.7, 0.8, 0.04));
org('kidL', kidney(1), uni(0.1, 0.85, 0.028), uni(0.95, 1.9, 0.03), uni(-0.55, 0, 0.028));
org('kidR', kidney(-1), uni(-0.85, -0.1, 0.028), uni(0.85, 1.8, 0.03), uni(-0.55, 0, 0.028));
org('brain', brain, uni(-0.46, 0.46, 0.019), uni(4.1, 5.3, 0.02), uni(-0.55, 0.55, 0.02), 0.005);

buildVessels(); buildCoronary();
// real vessels have no corners; then make sure nothing sticks out of the skin
const smooth = (p, n) => { for (let k = 0; k < n; k++) p = p.map((q, i) => i === 0 || i === p.length - 1 || q[1] < -5 || (abs(q[0]) > 1.75 && q[1] < -0.5) ? q : [0, 1, 2].map(c => p[i - 1][c] * 0.25 + q[c] * 0.5 + p[i + 1][c] * 0.25)); return p; };
for (const v of vessels) if (v.k !== 'c') v.p = smooth(v.p, v.main ? 3 : 5);
for (const v of vessels) if (v.id[0] !== 'p') v.p = v.p.map((p, i) => {
  const r = v.r[0] + (v.r[1] - v.r[0]) * i / (v.p.length - 1), lim = -(r + (r > 0.015 ? 0.03 : 0.012));
  for (let n = 0; n < 6; n++) { const d = skin(...p); if (d <= lim) break; p = add3(p, grad(skin, p, 0.015), -(d - lim) * 0.9); }
  if (p[1] > 4.5 && v.id === 'carotid') for (let n = 0; n < 8; n++) { // run over the brain, not through it
    const d = brain(...p).d - r - 0.006; if (d >= 0) break; const g = grad((x, y, z) => ell(abs(x), y, z, [0.1, 4.88, 0], [0.26, 0.31, 0.46]), p, 0.02); p = add3(p, g, 0.02); }
  return p;
});
for (const v of vessels) if (v.main) v.p = smooth(v.p, 4);
const flat = (a) => [].concat(...a).map(v => Math.round(v * 1000) / 1000);
const V = vessels.map(v => ({ id: v.id, k: v.k, r: v.r.map(x => +x.toFixed(4)), p: flat(v.p), m: v.main || 0 }));
const K = coronary.map(v => ({ r: v.r.map(x => +x.toFixed(4)), p: flat(v.p), n: flat(v.n), v: v.v || 0 }));
console.log(V.length, 'vessels', K.length, 'coronary');
const js = '/* Generated by tools/gen-anatomy.js — do not edit by hand */\nwindow.ANATOMY = ' + JSON.stringify({ HS, HP, EYE, EYER, meshes: out, vessels: V, coronary: K }) + ';\n';
fs.writeFileSync(path.join(__dirname, '..', 'js', 'anatomy.js'), js);
console.log('js/anatomy.js', (js.length / 1e6).toFixed(2), 'MB');
