// One wordless picture: a reindeer asleep on the snow minutes before the
// biggest shift of the year, harness only half on, sleigh already loaded.
// Everything is painted into a supersampled buffer with plain geometry,
// then encoded as a PNG by hand. No assets, no network, no dependencies.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname } from "node:path";

const SIZE = 1024;
const SS = 2; // supersample factor; edges stay soft after downsampling
const W = SIZE * SS;
const buf = new Float32Array(W * W * 3);

type RGB = [number, number, number];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// Paint every supersampled pixel inside the box where `inside` holds.
// Coordinates are given in final-image space; alpha blends over what is
// already there, so painter's order gives us layering for free.
function paint(
  x0: number, y0: number, x1: number, y1: number,
  inside: (x: number, y: number) => boolean,
  color: RGB, alpha = 1,
) {
  const px0 = Math.max(0, Math.floor(x0 * SS));
  const py0 = Math.max(0, Math.floor(y0 * SS));
  const px1 = Math.min(W - 1, Math.ceil(x1 * SS));
  const py1 = Math.min(W - 1, Math.ceil(y1 * SS));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / SS;
    for (let px = px0; px <= px1; px++) {
      const x = (px + 0.5) / SS;
      if (!inside(x, y)) continue;
      const i = (py * W + px) * 3;
      buf[i] += (color[0] - buf[i]) * alpha;
      buf[i + 1] += (color[1] - buf[i + 1]) * alpha;
      buf[i + 2] += (color[2] - buf[i + 2]) * alpha;
    }
  }
}

const disc = (cx: number, cy: number, r: number, c: RGB, a = 1) =>
  paint(cx - r, cy - r, cx + r, cy + r,
    (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r, c, a);

function ell(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB, a = 1) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const reach = Math.max(rx, ry) + 2;
  paint(cx - reach, cy - reach, cx + reach, cy + reach, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    return u * u + v * v <= 1;
  }, c, a);
}

// Outline of a rotated ellipse, for silhouettes that need a firmer edge.
function ellRing(cx: number, cy: number, rx: number, ry: number, rot: number, thick: number, c: RGB, a = 1) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const reach = Math.max(rx, ry) + thick + 2;
  paint(cx - reach, cy - reach, cx + reach, cy + reach, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos + dy * sin) / rx;
    const v = (-dx * sin + dy * cos) / ry;
    const d = Math.sqrt(u * u + v * v);
    return Math.abs(d - 1) * Math.min(rx, ry) <= thick / 2;
  }, c, a);
}

// A thick line segment with round caps: limbs, straps, antlers, reins.
function limb(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  paint(Math.min(x1, x2) - w, Math.min(y1, y2) - w,
        Math.max(x1, x2) + w, Math.max(y1, y2) + w, (x, y) => {
    let t = ((x - x1) * dx + (y - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const qx = x1 + t * dx, qy = y1 + t * dy;
    return (x - qx) ** 2 + (y - qy) ** 2 <= (w / 2) ** 2;
  }, c, a);
}

const chain = (pts: [number, number][], w: number, c: RGB, a = 1) => {
  for (let i = 0; i + 1 < pts.length; i++)
    limb(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, a);
};

// Smooth curve through control points (quadratic segments), as a chain.
function curve(pts: [number, number][], w: number, c: RGB, a = 1) {
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i + 1 < pts.length; i++) {
    const [cx, cy] = pts[i];
    const mx = (cx + pts[i + 1][0]) / 2, my = (cy + pts[i + 1][1]) / 2;
    const [sx, sy] = out[out.length - 1];
    for (let s = 1; s <= 14; s++) {
      const t = s / 14, u = 1 - t;
      out.push([u * u * sx + 2 * u * t * cx + t * t * mx,
                u * u * sy + 2 * u * t * cy + t * t * my]);
    }
  }
  out.push(pts[pts.length - 1]);
  chain(out, w, c, a);
}

function poly(pts: [number, number][], c: RGB, a = 1) {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
        inside = !inside;
    }
    return inside;
  }, c, a);
}

// Rotated rounded rectangle: gift boxes, buckles, hooves, the saddle pad.
function rbox(cx: number, cy: number, w: number, h: number, r: number, rot: number, c: RGB, a = 1) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const reach = Math.hypot(w, h) / 2 + 2;
  paint(cx - reach, cy - reach, cx + reach, cy + reach, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = Math.abs(dx * cos + dy * sin) - (w / 2 - r);
    const v = Math.abs(-dx * sin + dy * cos) - (h / 2 - r);
    const ax = Math.max(u, 0), ay = Math.max(v, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(u, v), 0) <= r;
  }, c, a);
}

const D2R = Math.PI / 180;

// ---------- night sky ----------
const skyTop = hex("#101c42"), skyLow = hex("#2c4470");
for (let py = 0; py < W; py++) {
  const t = py / W;
  const r = skyTop[0] + (skyLow[0] - skyTop[0]) * t;
  const g = skyTop[1] + (skyLow[1] - skyTop[1]) * t;
  const b = skyTop[2] + (skyLow[2] - skyTop[2]) * t;
  for (let px = 0; px < W; px++) {
    const i = (py * W + px) * 3;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
  }
}
// Deterministic starfield (seeded LCG, same sky every run).
let seed = 20261224;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let i = 0; i < 150; i++) {
  const x = rnd() * SIZE, y = rnd() * 560, r = 1 + rnd() * 2.4;
  disc(x, y, r, hex("#fdf6d8"), 0.35 + rnd() * 0.6);
}
// Faint aurora ribbons so the upper sky feels festive, not empty.
// Each ribbon is one filled band, so the alpha never stacks into segments.
function ribbon(yBase: number, amp: number, thick: number, c: RGB, a: number) {
  const top: [number, number][] = [], bot: [number, number][] = [];
  for (let x = 360; x <= 1040; x += 32) {
    const y = yBase + amp * Math.sin((x - 360) / 190);
    // Taper both ends so the band fades in and out instead of starting hard.
    const taper = Math.sqrt(Math.max(0, Math.sin(Math.PI * (x - 360) / 680)));
    top.push([x, y]);
    bot.unshift([x, y + (thick + 10 * Math.sin((x - 360) / 130)) * taper]);
  }
  poly([...top, ...bot], c, a);
}
ribbon(64, 26, 42, hex("#2dd4bf"), 0.10);
ribbon(130, 20, 27, hex("#7dd3fc"), 0.08);
// Crescent moon, top left.
paint(60, 50, 240, 230, (x, y) =>
  (x - 148) ** 2 + (y - 138) ** 2 <= 68 ** 2 &&
  (x - 182) ** 2 + (y - 118) ** 2 > 60 ** 2, hex("#f9ecc0"));

// ---------- snowy ground and pines ----------
ell(180, 700, 520, 150, 0, hex("#33477a"));           // far hill
ell(880, 690, 460, 140, 0, hex("#2b3f6e"));
const horizon: [number, number][] = [];
for (let x = -20; x <= SIZE + 20; x += 40)
  horizon.push([x, 648 + 26 * Math.sin(x / 210) + 10 * Math.sin(x / 73)]);
poly([...horizon, [SIZE + 20, SIZE + 20], [-20, SIZE + 20]], hex("#e8f0fb"));
ell(300, 980, 560, 150, 0, hex("#d7e5f7"), 0.55);     // blue shadow drifts
ell(860, 900, 380, 120, 0, hex("#dbe8f9"), 0.5);

function pine(x: number, base: number, h: number, tone: string) {
  limb(x, base, x, base - h * 0.16, h * 0.07, hex("#4a3220"));
  for (let i = 0; i < 3; i++) {
    const wHalf = h * (0.30 - i * 0.07);
    const yBot = base - h * (0.10 + i * 0.24);
    const yTop = base - h * (0.46 + i * 0.24);
    poly([[x - wHalf, yBot], [x + wHalf, yBot], [x, yTop]], hex(tone));
    // snow resting on each tier
    ell(x, yBot - h * 0.015, wHalf * 0.44, h * 0.020, 0, hex("#eef4fd"), 0.7);
  }
  disc(x, base - h * 0.95, h * 0.035, hex("#ffffff"), 0.95);
}
pine(46, 700, 300, "#173d33");
pine(112, 682, 205, "#1c4a3c");
pine(972, 706, 320, "#173d33");
pine(908, 680, 190, "#1c4a3c");

// Footprints wandering from the sleigh over to the sleeper.
for (let i = 0; i < 6; i++) {
  const x = 858 - i * 36, y = 762 + (i % 2 ? 18 : 0) + i * 9;
  ell(x, y, 14, 7, -0.45, hex("#a9c2e4"), 0.85);
}

// ---------- the loaded sleigh (back right) ----------
ell(715, 706, 190, 26, 0, hex("#b9cdea"), 0.65);      // contact shadow
// Gift sack first, so the sleigh body overlaps its base.
ell(782, 528, 98, 92, 0.12, hex("#8a5a33"));
ell(782, 528, 98, 92, 0.12, hex("#000000"), 0);        // (keeps painter honest)
ell(748, 500, 52, 62, 0.3, hex("#9c6a3e"), 0.8);       // sack highlight
ellRing(782, 462, 62, 20, 0.05, 9, hex("#6e4525"), 0.9); // sack mouth rim
rbox(806, 556, 44, 38, 6, 0.18, hex("#a06a3c"));       // stitched patch
curve([[788, 540], [806, 536], [824, 542]], 4, hex("#5e3a1e"), 0.8);
poly([[742, 452], [822, 452], [798, 408], [766, 408]], hex("#7a4e2b")); // tied neck
limb(744, 452, 820, 452, 13, hex("#c22f2f"));          // rope tie
function gift(cx: number, cy: number, w: number, h: number, rot: number, body: string, ribbon: string) {
  rbox(cx, cy, w, h, 7, rot, hex(body));
  const cos = Math.cos(rot), sin = Math.sin(rot);
  limb(cx - (w / 2) * cos, cy - (w / 2) * sin, cx + (w / 2) * cos, cy + (w / 2) * sin, 9, hex(ribbon));
  limb(cx + (h / 2) * sin, cy - (h / 2) * cos, cx - (h / 2) * sin, cy + (h / 2) * cos, 9, hex(ribbon));
}
gift(716, 448, 74, 62, -0.28, "#1f8a70", "#ffd166");
gift(828, 440, 66, 76, 0.22, "#d94f70", "#fdf6d8");
gift(772, 404, 58, 52, 0.08, "#f2b134", "#c22f2f");
disc(700, 408, 17, hex("#e4572e"));                    // a bauble poking out
disc(694, 402, 5, hex("#ffffff"), 0.85);
// Runner with the classic front curl, then the red body over it.
curve([[884, 692], [740, 706], [616, 700], [578, 668], [584, 622], [622, 606]],
      13, hex("#d9a441"));
limb(648, 694, 656, 650, 11, hex("#b9832f"));
limb(806, 696, 800, 650, 11, hex("#b9832f"));
poly([[612, 596], [856, 582], [892, 618], [866, 668], [646, 674], [606, 640]],
     hex("#b3242c"));
poly([[612, 596], [856, 582], [874, 606], [628, 622]], hex("#c92f36"));
curve([[612, 596], [730, 584], [856, 582]], 12, hex("#f2c14e")); // gold top rail
curve([[856, 582], [898, 556], [900, 512], [866, 492]], 17, hex("#b3242c")); // backrest curl
disc(864, 490, 15, hex("#f2c14e"));
ellRing(724, 636, 34, 24, 0, 7, hex("#f2c14e"), 0.95); // side medallion
disc(724, 636, 8, hex("#f2c14e"));

// ---------- Santa, hands on hips, watching the sleeper ----------
const sx = 922;
ell(sx, 712, 62, 13, 0, hex("#b9cdea"), 0.7);
limb(sx - 18, 648, sx - 22, 700, 27, hex("#8f1f26"));  // legs
limb(sx + 20, 648, sx + 34, 694, 27, hex("#8f1f26"));
rbox(sx - 26, 706, 46, 19, 8, 0.05, hex("#2b2320"));   // planted boot
rbox(sx + 48, 690, 46, 19, 8, -0.5, hex("#2b2320"));   // tapping boot, toe up
ell(sx, 596, 58, 76, 0, hex("#c92f36"));               // coat / belly
ell(sx - 6, 606, 40, 58, 0, hex("#d93a41"), 0.7);
limb(sx, 532, sx, 664, 15, hex("#fdf6ec"));             // fur trim
rbox(sx, 622, 104, 24, 8, 0, hex("#2b2320"));          // belt
rbox(sx, 622, 30, 26, 5, 0, hex("#f2c14e"));
rbox(sx, 622, 17, 14, 3, 0, hex("#2b2320"));
// Arms akimbo: elbows kicked wide past the coat, fists back on the belt.
chain([[sx - 40, 544], [sx - 92, 584], [sx - 50, 624]], 28, hex("#b3242c"));
chain([[sx + 40, 544], [sx + 92, 584], [sx + 50, 624]], 28, hex("#b3242c"));
disc(sx - 62, 614, 13, hex("#fdf6ec"));                 // fur cuffs at the wrists
disc(sx + 62, 614, 13, hex("#fdf6ec"));
disc(sx - 50, 624, 16, hex("#f2c09a"));
disc(sx + 50, 624, 16, hex("#f2c09a"));
disc(sx, 492, 42, hex("#f6c79b"));                     // face
ell(sx, 532, 44, 52, 0, hex("#fdf6ec"));               // beard
ell(sx - 34, 512, 20, 34, 0.25, hex("#fdf6ec"));
ell(sx + 34, 512, 20, 34, -0.25, hex("#fdf6ec"));
disc(sx - 4, 500, 11, hex("#e88a7a"));                  // nose
disc(sx - 24, 486, 5.5, hex("#2b2320"));                // eyes, fixed on the sleeper
disc(sx + 6, 486, 5.5, hex("#2b2320"));
limb(sx - 32, 468, sx - 12, 478, 9, hex("#fdf6ec"));    // brows angled down, unimpressed
limb(sx + 20, 468, sx + 2, 478, 9, hex("#fdf6ec"));
ell(sx - 30, 502, 10, 7, 0, hex("#f0a08c"), 0.8);       // cheeks
ell(sx + 24, 502, 10, 7, 0, hex("#f0a08c"), 0.8);
poly([[sx - 44, 466], [sx + 44, 466], [sx + 58, 402], [sx + 6, 428]], hex("#c92f36")); // hat
rbox(sx, 464, 94, 22, 10, -0.04, hex("#fdf6ec"));      // hat brim
disc(sx + 62, 400, 16, hex("#fdf6ec"));                 // pompom

// ---------- loose reins: from the sleigh, ending in the snow ----------
// They sag into the open snow beside the rump and stop there, unclipped:
// the sleigh is ready, the reindeer very much is not.
curve([[620, 604], [692, 664], [726, 764], [716, 826]], 10, hex("#a03a24"));
curve([[636, 622], [716, 692], [762, 786], [766, 836]], 10, hex("#b0452a"));
disc(618, 600, 12, hex("#f2c14e"));                    // rings on the sleigh's nose
disc(618, 600, 5.5, hex("#b3242c"));
disc(640, 618, 11, hex("#f2c14e"));
disc(640, 618, 5, hex("#b3242c"));
ellRing(718, 842, 37, 15, -0.15, 9, hex("#7a2e22"));   // slack coils on the snow
ellRing(770, 850, 29, 12, 0.12, 9, hex("#8f3a28"));
disc(716, 824, 11, hex("#f2c14e"));                    // unclipped ring ends
disc(766, 834, 11, hex("#f2c14e"));
disc(716, 824, 4.5, hex("#e8f0fb"));
disc(766, 834, 4.5, hex("#e8f0fb"));

// ---------- the sleeper, big in the foreground ----------
ell(368, 892, 315, 46, 0, hex("#aec6e6"), 0.8);        // contact shadow
ell(150, 752, 138, 44, -0.05, hex("#f4f8fe"));         // snow pillow
ell(150, 768, 120, 30, -0.05, hex("#cfdff5"), 0.8);
gift(84, 806, 56, 48, 0.16, "#1f8a70", "#ffd166");     // a gift already used as furniture

const fur = hex("#9a5a34"), furDark = hex("#7e4525"), cream = hex("#f3ddba");
// Far hind leg first (darker), kicked up in blissful sleep, knee bent.
chain([[512, 716], [622, 632], [566, 522]], 54, furDark);
rbox(560, 504, 46, 35, 11, 0.55, hex("#3a2a20"));
// Body rolled onto its side, belly to the sky.
ell(560, 730, 122, 118, -0.15, fur);                   // rump
ell(372, 748, 258, 138, -8 * D2R, fur);                // barrel
ell(372, 748, 258, 138, -8 * D2R, hex("#000000"), 0);
ellRing(372, 748, 258, 138, -8 * D2R, 5, furDark, 0.45);
ell(388, 782, 188, 96, -6 * D2R, cream);               // pale belly
ell(388, 800, 150, 70, -6 * D2R, hex("#ecd2a8"), 0.7);
poly([[648, 676], [700, 706], [652, 742]], fur);       // tail
ell(664, 710, 26, 17, 0.5, cream);
// Near front leg flopped up over the chest, hoof dangling clear of the antlers.
chain([[302, 702], [272, 592], [356, 516]], 48, fur);
rbox(374, 506, 44, 34, 11, -0.7, hex("#3a2a20"));
// Near legs below: one crossed over the belly, one stretched in the snow.
// A soft shadow line under each keeps them from melting into the barrel.
chain([[490, 822], [396, 864], [312, 854]], 50, furDark, 0.55);
chain([[486, 806], [392, 848], [308, 838]], 48, fur);
rbox(288, 836, 46, 34, 11, 0.25, hex("#3a2a20"));
chain([[306, 878], [446, 904], [552, 900]], 48, hex("#aec6e6"), 0.7);
chain([[300, 862], [440, 890], [548, 886]], 48, fur);
rbox(574, 884, 48, 34, 11, -0.08, hex("#3a2a20"));

// Head resting sideways on the pillow.
const antler = hex("#6b4226");
chain([[196, 566], [158, 486], [128, 412]], 15, hex("#59351d")); // far antler
chain([[168, 500], [116, 468]], 11, hex("#59351d"));
chain([[146, 452], [104, 404]], 10, hex("#59351d"));
ell(252, 582, 52, 26, 0.65, fur);                      // flopped ear
ell(256, 588, 34, 15, 0.65, hex("#e8a0a0"));
ell(172, 648, 112, 92, -16 * D2R, fur);
ellRing(172, 648, 112, 92, -16 * D2R, 5, furDark, 0.4);
ell(108, 692, 66, 50, -14 * D2R, cream);               // muzzle
disc(58, 668, 26, hex("#d92b2b"));                     // the famous nose, dimmed
disc(50, 659, 8, hex("#ffffff"), 0.9);
ell(120, 728, 17, 12, -0.3, hex("#5e2f22"));           // mouth fallen open
ell(124, 734, 10, 6, -0.3, hex("#e87a8a"));            // tongue tip
ellRing(102, 762, 15, 18, 0, 5, hex("#9fd0f2"), 0.95); // drool bubble
disc(96, 754, 4, hex("#ffffff"), 0.9);
curve([[150, 632], [176, 648], [204, 632]], 9, hex("#3a2415")); // closed eye
limb(156, 640, 146, 652, 6, hex("#3a2415"));           // lashes
limb(198, 640, 208, 652, 6, hex("#3a2415"));
ell(196, 688, 24, 15, -0.2, hex("#f0a08c"), 0.75);     // sleepy cheek
chain([[222, 560], [272, 478], [330, 420]], 17, antler); // near antler
chain([[252, 512], [316, 492]], 12, antler);
chain([[292, 460], [356, 452]], 11, antler);
chain([[272, 478], [262, 416]], 11, antler);

// ---------- harness: half on, half in the snow ----------
// Saddle pad slipped sideways across the top of the barrel, gold-trimmed,
// with one girth strap dangling loose down the belly, ring unclipped.
rbox(402, 632, 202, 86, 30, -0.30, hex("#f2c14e"));
rbox(402, 632, 190, 74, 26, -0.30, hex("#1f6e4a"));
curve([[322, 676], [402, 640], [486, 600]], 9, hex("#f2c14e"));
for (const [bx, by] of [[352, 664], [402, 646], [452, 626]] as [number, number][]) {
  disc(bx, by, 12, hex("#f2c14e"));
  disc(bx - 4, by - 4, 3.5, hex("#fff3c4"));
}
curve([[448, 652], [470, 724], [462, 792]], 20, hex("#c22f2f"));
disc(462, 806, 13, hex("#f2c14e"));
disc(462, 806, 5.5, hex("#f3ddba"));
// Collar strap on the neck, bells and all, sitting crooked.
limb(252, 636, 338, 806, 46, hex("#c22f2f"));
limb(266, 632, 350, 798, 13, hex("#1f6e4a"));
for (const [bx, by] of [[272, 676], [292, 720], [312, 764]] as [number, number][]) {
  disc(bx, by, 17, hex("#f2c14e"));
  disc(bx - 5, by - 6, 5, hex("#fff3c4"));
  limb(bx - 9, by + 7, bx + 9, by + 7, 5, hex("#9a7414"));
}
// The second strap never made it: it trails off into the snow, buckle open.
curve([[330, 800], [392, 858], [468, 892], [540, 898]], 27, hex("#c22f2f"));
curve([[330, 800], [392, 858], [468, 892], [540, 898]], 9, hex("#1f6e4a"));
for (const [hx, hy] of [[420, 876], [458, 890], [494, 896]] as [number, number][])
  disc(hx, hy, 5, hex("#7e1d1d"));
rbox(578, 896, 52, 40, 9, -0.06, hex("#f2c14e"));      // open buckle
rbox(578, 896, 34, 23, 6, -0.06, hex("#e8f0fb"));
limb(560, 896, 596, 884, 7, hex("#9a7414"));           // buckle pin, unfastened

// ---------- Zzz, drifting up from the muzzle ----------
function zzz(cx: number, cy: number, s: number) {
  const pts: [number, number][] = [
    [cx - s, cy - s], [cx + s, cy - s], [cx - s, cy + s], [cx + s, cy + s],
  ];
  chain(pts, s * 0.52, hex("#27436e"));
  chain(pts, s * 0.36, hex("#cfe8ff"));
}
zzz(62, 532, 17);
zzz(98, 444, 25);
zzz(150, 330, 37);

// A few sparkles on the foreground snow.
for (let i = 0; i < 40; i++) {
  const x = rnd() * SIZE, y = 700 + rnd() * 310;
  disc(x, y, 1.6 + rnd() * 2, hex("#ffffff"), 0.5 + rnd() * 0.5);
}

// ---------- downsample and encode PNG ----------
const px = Buffer.alloc(SIZE * SIZE * 3);
for (let y = 0; y < SIZE; y++)
  for (let x = 0; x < SIZE; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++)
      for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * W + x * SS + dx) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    const o = (y * SIZE + x) * 3, n = SS * SS;
    px[o] = Math.round(r / n); px[o + 1] = Math.round(g / n); px[o + 2] = Math.round(b / n);
  }

const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 2; // truecolor RGB
const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
for (let y = 0; y < SIZE; y++)
  px.copy(raw, y * (1 + SIZE * 3) + 1, y * SIZE * 3, (y + 1) * SIZE * 3);
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outPath = process.env.ENTRY_PATH || "/output/entry.png";
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${SIZE}x${SIZE}, ${png.length} bytes)`);
