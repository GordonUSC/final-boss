// FINAL BOSS: Boss Rush. A 2.5D No-Sting dodgeball module inspired by the Super Dodge Ball family.
// Original art and code. Three.js orthographic camera at 32 degrees, procedural toon athletes.
// API: window.FBGame = { mount(el, opts), setLook(look), setMode('fb'|'vc'), setSquad(names, control), start(), pause(), resume(), state() }
// Test hook: window.__bossrush = { state(), start() }
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.159.0/build/three.module.min.js';

const BASE = new URL('.', import.meta.url).href;
const EMBED = {};        // classic bundle fills this with data URIs so file:// works (no tainted WebGL textures)
const EMBED_CSS = null;  // classic bundle inlines game.css here
function assetURL(base, name) { return EMBED[name] || (base + 'assets/' + name); }
const DEG = Math.PI / 180;
const PITCH = 27 * DEG;            // spec said 32; lowered to match Gordon's approved mockups
const SINP = Math.sin(PITCH), COSP = Math.cos(PITCH);
const DT = 1 / 60;
const TRAIL_N = 14;               // ball ribbon trail length in ticks
// court half extents: 18 m long; COURT_W is the one tunable width (Gordon 2026-10-26: "feel a little bit wider"; was 9 m)
const COURT_W = 10.4;
// HX is the back line; World Champions Women's Foam moves it 1 m in (WDBF Foam Rules 2026, 1.2.2.1) and restores HX_FULL on leaving
const HX_FULL = 9, HZ_FULL = COURT_W / 2;
let HX = HX_FULL;
// World Champions plays on the real 9 m width (WDBF 2026, 18 x 9 m); Sin City keeps COURT_W. The camera frames HZ_FULL either way.
let HZ = HZ_FULL;
const WC_COURT_W = 9;
// World Champions AI pacing (TUNE LOOP 2026-12-05, footage/tune/ITERATIONS.md): hold, build up, then fire a volley; one deep line plus a stepper
const WC_AI = {
  holdMin: { foam: 600, cloth: 600 }, holdRand: 300,   // frames a team holds before it fires (Foam 10 to 15 s, Cloth 12 to 17 s; Cloth's Advantage call forces it sooner)
  firstMin: 30, firstRand: 360,           // the first attack of a set: 0.5 to 6.5 s after the rush, so the first out is never scripted
  foamFirst: [0, 60],                     // Foam: the first attack goes 0 to 1 s after the rushed balls are back behind the line (Euros 2025: first throw about 4 s)
  foamCoach: 120,                         // Foam: the coach takes over 2 s into the rush, once the 2 sprinters are back
  playNRand: 170, playN: [36, 60],        // Cloth (CLOTH-STUDY.md #5, Euros 2025 6:35.5 to 6:42.0): the n called balls go 0.6 to 1.6 s after the call
  clothFirst: [120, 90],                  // Cloth (#8, 4:08.0, 12:43.0): the first attack 2.0 to 3.5 s after the rush whistle
  clothRel: [-1.4, 2.0],                  // Cloth (#2, 13:03 to 13:05.75): each pusher releases between 1.4 m past center and 0.6 m short of it
  clothFront: 3, clothGap: [21, 21],      // Cloth (#3, #4, 7:47, 13:03): at most 3 go forward, the others cover at 6 to 7 m; releases about 0.35 to 0.7 s apart
  clothHold: [6.0, 1.0],                  // Cloth (#12, 7:38, 12:47): holders wait at 6 to 7 m, just behind their attack line (no stepper spot)
  nzLook: [90, 90],                       // Cloth (#11, 8:51.5 to 8:54.5): a ball at rest in the neutral zone is fetched by the nearer side after a 1.5 to 3 s look                         // Cloth: the n called balls go in the first 3 s of the 5 s Play-N window, not on the whistle, unless the Burden or Advantage clock forces it
  loadedMin: { foam: 1e9, cloth: 1e9 },   // a loaded team waits for its own call: Foam's Burden and Cloth's Advantage do this job (Euros 2025: Italy held 4 to 5 balls 6 to 7 s)
  burdenWin: [2.0, 4.0],                  // Foam (Gordon 12/6; Euros 2025: 7 of 8 releases at 2 to 4 s left, none inside 1.5 s): a random release moment 4.0 to 2.0 s before Burden expires, new each possession
  quickP: 0.2,                            // Foam: a team that just gained the majority fires a quick counter 1 to 2 s in, 20% of possessions
  burdenLast: 0.5,                        // Foam: if that attack has not gone by 0.5 s left, any AI holder throws at once (the Burden never expires on the AI)
  volleyP: { foam: 0.45, cloth: 0.55 },    // chance an attack is a volley of every holder (else the stepper throws alone); Foam: 2 to 3 balls 0.25 to 0.5 s apart (Euros 2025: 55% of attacks)
  counterP: { foam: 0.35, cloth: 0.2 },   // a loaded team answers the other side's attack within about 1 s (Foam counters are a main mechanic)
  foamSpeed: 0.9,                         // Foam AI throw speed between AI players (slower keeps sets at 60 s+ with the big throwers walking up close)
  foamSpeedYou: 1.3,                      // Foam AI throws at the player come in 20% faster (playability: the bot check sat at 0.64 to 0.71 without it)
  catchMul: 0.3,                          // World Champions catch chance (catches stay the signature, but earned)
  depth: 7.5, depthRand: 1.0,             // non-holders wait deep: 7.5 to 8.5 m (TARGETING.md 5.3: median 8.1 m)
  holdDepth: [4.5, 3.0],                  // holders live about 2 m in front of them: 4.5 to 7.5 m (median 6.0)
  push: { foam: 1.5, cloth: 0.5 },        // a group push walks up to release 1.5 m (Foam) or 0.5 m (Cloth) from the center line (5.4); Foam: the lead releases 1 to 2 m off center, the others from 3 to 4.4 m
  wing: [5.5, 1.0],                       // Foam: 2 wingers hold at 5.5 to 6.5 m, ready to push; the other holders stay deep with blocking balls
  pushSpeed: 1.6,                         // m/s on the walk-up (measured 1.44 average, 2.1 to 3.3 peak)
  retrieve: 0.6,                          // a free ball is walked to, not sprinted (1.8 m/s peak; 5.6)
  step: { foam: 4.6, cloth: 5.2 },        // the stepper's spot while the team holds
  rushStep: 7.0,                          // players who do not rush crouch-step up to 7 m (Cloth)
  foamRush: { n: 2, walk: [3.0, 1.0] },   // Foam (Euros 2025): 2 sprint, the other 4 walk up to 3 to 4 m and stop
  width: [0, 0, 6.7, 4.4, 6.1, 7.0, 7.4], // line width (m, of 9) by players alive: narrower as players go out, a wide split at 2
};
// TWO BALLS (Gordon 12/6: "if there are more balls than players on that side of the court a player may pick up more than one ball and throw them
// 1 at a time or use both to block, when blocking is allowed"; WDBF Foam 19.1 "one (1) or more balls to block", Cloth 20.1 "one or more balls to block").
// One ball per hand, two at most; the extra pickup only while the side's balls (held + loose on its half) outnumber its live players.
const TWO = {
  blockWin: 3,                    // frames added to the timed (catch-button) block window when both hands hold a ball (12 -> 15 at catchBobble 12)
  blockP: 0.08,                   // added to the untimed block chance with two balls (human 0.60 -> 0.68; AI capped at 0.98)
  followP: { foam: 0.25, cloth: 0.45, sin: 0.6 },   // AI: chance the second ball goes right back out at a different target after the recovery (else kept as a shield)
  followGap: 4, followRand: 10,   // frames after the normal release + recovery before the follow-up throw
  claimPen: 2.5,                  // m: an empty-handed teammate is always preferred for a loose ball over a holder taking a second
};
const TWO_SWAP = new Set(['release', 'prel', 'recover', 'prec']);   // the kept ball stays in the off hand through the throw's follow-through
const OUTX = 10.25;                // back outfield lane x
const SIDEZ = HZ_FULL + 0.85;           // side outfield lane z
const GRAV = 22;
// True to scale (Gordon 12/5; measured from the Worlds footage; PC reference d3374d1): 1 world unit = 1 m, court 18 m long.
// CHAR 0.816 puts the average standing athlete at 1.85 m (was 1.14, about 2.56 m).
const CHAR = 0.816;
// Gameplay footprint stays tuned at the old 1.14 (hit radius and the player ring); everything vertical is body-relative and follows the body.
const CHAR_GS = 1.14;
// Throw arcs scale with the body (gravity on normal and moon throws, the hook's lift, the zig's aim height, passes), so hit and headshot rates hold.
const VK = CHAR / CHAR_GS;
// Regulation ball (WDBF Foam and Cloth, about 0.18 to 0.21 m across): radius and resting centre height.
const BALL_R = 0.1;
// Ball feel per format (Gordon 12/6: "assess if the cloth bounce and foam bounce should be the same or different"). Measured on the
// 60 fps Euros 2025 men's finals (footage/BALL-FEEL.md): e = floor restitution, cut = slowest floor impact (m/s) that still bounces,
// roll = ground speed kept per frame while the ball is on the floor, drag = air speed kept per frame in loose flight (no measurable
// difference in the footage, so 1 for both).
// Sin City keeps the 12/6 feel (e 0.625, Gordon's +25%). World Champions scales the measured ratio between Foam and Cloth onto that baseline.
const BALLF = {
  sin: { e: 0.625, cut: 1.5, roll: 0.94, drag: 1 },
  foam: { e: 0.625, cut: 1.5, roll: 0.94, drag: 1 },     // real Foam e 0.70 (19 sequences): Foam stays on Gordon's baseline
  cloth: { e: 0.70, cut: 1.2, roll: 0.955, drag: 1 },     // real Cloth e 0.78 (33 sequences), 11% livelier than Foam: 0.625 x 0.78 / 0.70; bounces longer, rolls a little farther
};
function ballF() { return (WC.on && BALLF[WC.fmt]) || BALLF.sin; }
const TUNE = {
  walk: 3.2, run: 6.5, stepF: 7, powMin: 4, powMax: 7, feverMin: 3, feverMax: 8,
  airF: 40, airPowA: 14, airPowB: 24,
  wind: 6, rel: 2, rec: 10, pWind: 9, pRel: 3, pRec: 14,
  vNormal: 14, vDash: 17, vJump: 15, vPass: 12,
  catchClean: 10, catchBobble: 16, catchLate: 3, catchCool: 24,
  hsNormal: 5, hsPower: 8, hsKO: 12, koSlowS: 0.4,   // hit stop: plain out 5, power out 8, game-winning out 12 plus 0.4 s at half speed (MOVES.md impact stack)
  clock: 90, fever: 30, shot: 8,
  turnF: 10, duckAfter: 8, duckAfterUser: 16, duckMax: 30,   // a held catch becomes a duck after 8 ticks (MOVES.md); the human keeps 16 so a slow tap stays a catch
};
// MOVE TIMING from WDBF Worlds 2024 footage (worlds-boss-rush-20261205/footage/MOVES.md), in 60 Hz ticks.
// duckRise and the hit fold apply in every mode. The rest is World Champions only, and only for AI athletes where it would lock the human's controls.
const MV = {
  duckRise: 20,                                       // ease back up out of a duck (every mode)
  ai: { wind: 14, rec: 18, pWind: 14, pRec: 28 },     // World Champions AI throws telegraph and follow through (the human keeps TUNE)
  cloth: { rel: 4, rec: 24, pRec: 32 },               // cloth AI: one-handed palm grip, longer arm action and deeper finish
  pump: 24, pumpCock: 10, pumpPush: 16,               // pump fake: cock, forward push with the ball kept (the sell), back to hold
  hitstun: 30, admitAt: 22, walkOff: 2.2,             // hit: fold, arm up to admit the out, walk off
  block: 30, catch: 20, land: 14, scoop: 12,          // AI athletes; the human keeps 12 / 14 / 6 so nothing they press waits on a tail
};
const AI_LEVEL = { easy: { c: 0.15, p: 0.10, r: 20 }, normal: { c: 0.40, p: 0.35, r: 12 }, hard: { c: 0.65, p: 0.70, r: 8 } };

// ---------------------------------------------------------------- roster
const ROSTER = [
  { key: 'FIORE', num: '1', skin: '#e3ad88', hair: '#3b2418', style: 'pixie', build: 0.96 },   // Nina's real hair: a short dark-brown pixie (Gordon)
  { key: 'YOU', num: '?', label: 'YOU', skin: '#c68a62', hair: '#1b1210', style: 'cap', build: 1.0, open: true },
  { key: 'HAWKINS', num: '3', skin: '#c58c66', hair: '#2a1b12', style: 'short', build: 1.0 },
  { key: 'BELLAMY', num: '4', skin: '#6a4029', hair: '#1b1210', style: 'crop', build: 1.12, shots: ['comet', 'moon'] },
  { key: 'BELLAMY III', num: '5', skin: '#8a5a3c', hair: '#17100c', style: 'short', build: 1.04 },
  { key: 'REED', num: '6', skin: '#e9b997', hair: '#5a3a22', style: 'short', build: 0.98 },
  { key: 'KRAMER', num: '36', skin: '#eec3a0', hair: '#6b4a2a', style: 'short', build: 1.03 },
  { key: 'KETCHUM', num: '83', skin: '#d6a07a', hair: '#24170f', style: 'short', build: 1.02 },
  { key: 'BENEDETTO', num: '67', skin: '#a8714c', hair: '#4a2c1a', style: 'bun', build: 1.08 },   // David Benedetto (Gordon 12/5; #67 per ~/work/final-boss-jerseys, confirmed by David 11/3)
];
// Sin City is 8 on 8: with 9 on the roster, one sits each match (the bench). Gordon 12/6: "sit the unnamed player in Sin City": the open YOU slot
// sits; if you control YOU, BENEDETTO sits instead. The player you control always plays; the coed rule holds; see setupGame.
const ON_COURT = 8;
const SHOTS_BY = { FIORE: ['hook', 'hop'], YOU: ['comet', 'hop'], HAWKINS: ['comet', 'hop'], 'BELLAMY III': ['hook', 'hop'], REED: ['comet', 'moon'], KRAMER: ['comet', 'hop'], KETCHUM: ['hook', 'moon'], BENEDETTO: ['comet', 'hop'] };
const BOSS_TEAM = {
  name: 'THE GLITCHES', short: 'GLITCHES',
  colors: ['#17131f', '#a6f23a', '#a6f23a', '#ff3fa1'],
  players: [
    { key: 'NERF', num: '0', skin: '#b98a6a', build: 1.0, shots: ['hook', 'hop'] },
    { key: 'LAG', num: '404', skin: '#e2b08c', build: 1.05, shots: ['comet', 'moon'] },
    { key: 'PATCH', num: '99', skin: '#8f5f40', build: 0.98, shots: ['hook', 'moon'] },
    { key: 'PING', num: '8', skin: '#d9a481', build: 0.97, shots: ['comet', 'hop'] },
    { key: 'BUG', num: '13', skin: '#c99272', build: 0.99, shots: ['hook', 'hop'] },
    { key: 'CRASH', num: '7', skin: '#7d5236', build: 1.06, shots: ['comet', 'moon'] },
    { key: 'SPAM', num: '21', skin: '#e8b996', build: 0.97, shots: ['hook', 'moon'] },
  ],
  boss: { key: 'GLITCH KING', num: '00', skin: '#6f4a8a', build: 1.0, shots: ['hook', 'zig'] },
};
// ---------------------------------------------------------------- P0d: player rating profiles (0..1) and team styles
// FINAL BOSS players are real people: strength-forward profiles only, from receipts in the Kramer camp docs
// (~/work/dodgeball-kramer-20261004/season/index.html); nobody on FINAL BOSS gets an invented weakness, and ratings are never shown
const FB_BASE = { aware: 0.7, catch: 0.68, acc: 0.68, power: 0.64, foot: 0.68, comp: 0.68 };
const FB_STRENGTH = {
  KETCHUM: { power: 0.94, acc: 0.74, arch: 'power arm' },          // "the most feared arm in dodgeball, even in foam"; Team USA gold 2015
  FIORE: { catch: 0.93, comp: 0.92, aware: 0.8, arch: 'clutch catcher' }, // US Women's National Team; "among the tournament's best clutch catchers"
  REED: { power: 0.85, aware: 0.78, comp: 0.75, arch: 'strong arm' },  // "Strong arms... combined with the smarts and experience"
  KRAMER: { acc: 0.93, arch: 'command' },                             // former pro pitcher: accuracy and command
  // game variations Gordon asked for (12/6 "just try some variations for final boss"): play styles only, not claims about anyone
  BELLAMY: { aware: 0.88, comp: 0.88, catch: 0.74, arch: 'captain' },     // calls the plays, reads the floor
  HAWKINS: { foot: 0.9, aware: 0.8, arch: 'dodger' },                    // slippery: the last one you can hit
  'BELLAMY III': { foot: 0.88, power: 0.8, arch: 'rusher' },             // first to the line at the rush
  BENEDETTO: { catch: 0.82, comp: 0.84, aware: 0.76, arch: 'blocker' },  // steady hands, shields teammates
  YOU: { aware: 0.74, catch: 0.72, acc: 0.72, power: 0.7, foot: 0.72, comp: 0.72, arch: 'all-rounder' },
};
// opponents are fictional, so their profiles can vary freely; the GLITCH KING stays the strongest player on the floor
const OPP_STYLES = {
  glitches: { scout: 'Scrappy and chaotic: big arms, wandering eyes, a few slippery dodgers.', base: { aware: 0.6, catch: 0.6, acc: 0.56, power: 0.74, foot: 0.62, comp: 0.54 }, spread: 0.13, spreadK: { foot: 0.3, aware: 0.2 }, sync: 0.16 },
  catchfirst: { scout: 'Catch-first: patient hands, soft throws.', base: { aware: 0.72, catch: 0.76, acc: 0.6, power: 0.5, foot: 0.62, comp: 0.68 }, spread: 0.07, sync: 0.1 },
  powerarm: { scout: 'Power arms: heat from the back line, and they love a double.', base: { aware: 0.56, catch: 0.5, acc: 0.62, power: 0.86, foot: 0.56, comp: 0.6 }, spread: 0.09, sync: 0.3 },
};
// Opponent schema (teams.json). Teams differ by style, strategy weights, ratings and signature abilities, NEVER by rules (every match uses the same real rules):
//   { name, short, colors[4], emblem, style, intro, tactic: { patience, push, fake, flank, calls, lastBall },
//     players: [{ key, num, skin, build, shots, rt: { aware, catch, acc, power, foot, comp } }] (7), boss: {...},
//     abilities: [{ id, kind, amount, tell: { text, sfx } }] }
// ability kinds act only through existing systems, each with a visible and audible tell so it is readable and counterable:
//   throwSpeed (faster throws), throwCurve (chance a throw curves), catchWindow (better catch timing and choice), dodgeBias (better footwork),
//   fakeBait (stronger pump fakes), moveSpeed (quicker feet)
const ABILITY_KINDS = new Set(['throwSpeed', 'throwCurve', 'catchWindow', 'dodgeBias', 'fakeBait', 'moveSpeed']);
function oppFrom(o) {
  // a new opponent can come straight from teams.json; THE GLITCHES stay the default and the final boss
  if (o && o.built) return o;   // Phase 2: a weekend team already in engine shape
  if (!o || !Array.isArray(o.players) || !o.players.length) return BOSS_TEAM;
  return { name: String(o.name || 'OPPONENT').toUpperCase(), short: String(o.short || o.name || 'OPPONENT').toUpperCase(), colors: o.colors || BOSS_TEAM.colors, emblem: o.emblem || 'pixel', style: o.style || null, intro: o.intro || null, tactic: o.tactic || null,
    abilities: (Array.isArray(o.abilities) ? o.abilities : []).filter(x => x && ABILITY_KINDS.has(x.kind)).map(x => ({ id: String(x.id || x.kind), kind: x.kind, amount: Math.max(0, Math.min(0.5, +x.amount || 0)), tell: x.tell || { text: String(x.id || x.kind).toUpperCase() } })),
    players: o.players.slice(0, 7).map((p, i) => Object.assign({ num: String(i + 1), skin: '#c99272', build: 1, shots: ['hook', 'hop'] }, p, { key: String(p.key || p.name || 'P' + i).toUpperCase() })),
    boss: Object.assign({ num: '00', skin: '#6f4a8a', build: 1, shots: ['hook', 'zig'] }, o.boss || BOSS_TEAM.boss, { key: String((o.boss && (o.boss.key || o.boss.name)) || BOSS_TEAM.boss.key).toUpperCase() }) };
}
// P0i: team tactics (Gordon's strategy points 13 to 17): how often a team waits for control, pushes together, fakes, flanks, calls, and keeps its last ball
const TACTICS = {
  finalboss: { patience: 0.35, push: 0.7, fake: 0.5, flank: 0.6, calls: 0.5, lastBall: 0.85 },
  glitches: { patience: 0.12, push: 0.45, fake: 0.35, flank: 0.3, calls: 0.25, lastBall: 0.5 },    // aggressive and scrappy
  catchfirst: { patience: 0.8, push: 0.55, fake: 0.65, flank: 0.4, calls: 0.4, lastBall: 0.95 },  // patient
  powerarm: { patience: 0.3, push: 0.85, fake: 0.2, flank: 0.7, calls: 0.3, lastBall: 0.7 },      // pushers and flankers
};
const BOSS_RT = { aware: 0.9, catch: 0.88, acc: 0.86, power: 0.96, foot: 0.84, comp: 0.92 };
const DIFF_OFF = { easy: -0.14, normal: 0, hard: 0.1 };
function hash01(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; }
function clampR(v) { return Math.max(0.05, Math.min(0.97, v)); }

// the team's final jersey (Gordon 10/31, "reintegrate the final jersey"): Day One is the pool at sunset; on Sunday (double elimination) the lights go out
const LIGHTS_OUT = { id: 'lo01', name: 'Lights Out', mode: 'fb', colors: ['#38D6F5', '#14254F', '#F9B4D6', '#F2B23A'], special: 'lightsout' };
const DEFAULT_LOOK = LIGHTS_OUT;
let ATK = 3;                       // attack lines, 3 m from center (World Champions Cloth sets 5.5 m)
const CLOTH_LINE = '#38c8ff', CLOTH_NZ_TINT = 'rgba(56,200,255,.13)';   // WDBF Cloth 2026, 1.3.1: the Cloth attack and neutral zone lines in one color, not the boundary color
// control: 15 s, per the WeHo/Sin City rulebook: "Once a team gains ball control, that team has 15 seconds to relinquish majority possession"
// (https://www.wehododgeball.com/rules); Gordon 2026-10-26: "oh i am wrong clearly on the 15 second rule"
// saveOnTeammateCatch: a teammate catching a body-hit pop-up before the floor saves the hit player (league convention; NEEDS GORDON'S CONFIRMATION, the rulebook text states it only for dropped blocks)
const RULES = { saveOnTeammateCatch: true, match: 180, ot: 60, mercy: 8, control: 15, oob: 10, back: 5, timeout: 30, balls: 5, rushF: 300 };
// TAC2 (11/23): the throw clock and ball count are settings (Sin City 2027 Mixed No-Sting does not publish them); read once at load
const TAC2_RULESET = (() => { let v = null; try { v = JSON.parse(localStorage.getItem('fbg-rules') || 'null'); } catch (e) { } v = v && typeof v === 'object' ? v : {};
  const clock = [10, 15, 20].includes(+v.clock) ? +v.clock : 15, balls = [5, 6].includes(+v.balls) ? +v.balls : 5; RULES.control = clock; RULES.balls = balls; return { preset: v.preset === 'sincity' ? 'sincity' : 'arcade', clock, balls }; })();
const TAC2_MAJ = () => (RULES.balls >> 1) + 1;   // ball control starts at a majority of the balls (3 of 5, 4 of 6)
const TAC2_CALLS = [{ id: 'go', label: '3, 2, 1, GO!' }, { id: 'ball', label: 'BALL ME!' }, { id: 'cover', label: 'COVER!' }, { id: 'trade', label: 'TRADE!' }, { id: 'counter', label: 'COUNTER!' }];
// Quick Play draws its opponent from every team in the game; each must meet the coed rule (2+ non-male players)
function tac2NonMale(t) { const ps = (t.players || []).concat(t.boss ? [t.boss] : []); return ps.filter(p => { const g = (p.look && p.look.g) || (APPEAR[String(p.key || '').toUpperCase()] || {}).g; return g && g !== 'm'; }).length; }
// ---------------------------------------------------------------- WORLD CHAMPIONS (Bangkok 2026)
// Gordon 2026-12-05 (iMessage 18:22 PT): a World Champions Boss Rush with the real national teams and the World Championships rules.
// Its OWN rules object (WC_RULES). The Sin City defaults Gordon ruled on (RULES.control 15 s, RULES.saveOnTeammateCatch true) are never
// edited: entering World Champions snapshots RULES, and leaving restores the snapshot (wcEnter / wcExit).
// Sources: ~/work/worlds-dodgeball-20261205/RESEARCH.md, US-ROSTERS.md sections 6 to 8, WDBF Foam Rules 2026 and WDBF Cloth Rules 2026.
// Public game: nations by name and flag colors only. No federation logos or marks, no athlete names (numbers only).
const WC = { on: false, fmt: null, div: null, home: null, saved: null, nat: null };   // nat: the nation the player plays as (USA by default)
function HOMEN() { return WC.on && WC.home ? WC.home.name : (typeof SC !== 'undefined' && SC.team !== 'finalboss' ? scName(SC.team) : 'FINAL BOSS'); }   // the home team's name (Sin City: the picked team)
const WC_RULES = {
  // Foam (WDBF Foam Rules 2026): 6 balls, 3 designated per team on its right (11.1.1), activation line 3 m (1.2.4), Burden 10 s with the
  // last 5 counted out loud (15.3, 15.3.3), forfeit of held balls on a Burden violation (15.4.2), a set win = 1 point (8.1), sets up to
  // 3 minutes then No-Blocking (7.5, 18), a teammate catching a deflection saves the deflected player (22.8), Tie-Breaking Set (29).
  foam: { fmt: 'foam', label: 'FOAM', balls: 6, burden: 10, burdenCall: 5, atk: 3, atkName: 'ACTIVATION', setClock: 180, setWin: 1, setDraw: 0, match: 240, designated: 3,
    engine: { balls: 6, control: 10, saveOnTeammateCatch: true, match: 240, mercy: 99, headshot: false } },
  // Cloth (WDBF Cloth Rules 2026): 5 balls, the two leftmost designated to each team and the center ball open to both (13.5, 13.6),
  // attack line 5.5 m (1.3.4, 13.11.1), neutral zone (1.3.5), Advantage 5 s then "play n balls" 5 s (18.3 to 18.7), set win 2 / draw 1 (10.2, 10.3),
  // a set is won by elimination or more live players when the 3 minutes run out (10.2.1), final set 90 s when a set ends with under 120 s left (9.6),
  // tie-breaking set 3 minutes then sudden death (9.7), a hit player is out once the ball touches another live player (15.4): no teammate save.
  cloth: { fmt: 'cloth', label: 'CLOTH', balls: 5, advantage: 5, playN: 5, atk: 5.5, atkName: 'ATTACK', neutral: 2, setClock: 180, setWin: 2, setDraw: 1, finalBelow: 120, finalSet: 90, tiebreak: 180, match: 240, designated: 2,
    engine: { balls: 5, control: 10, saveOnTeammateCatch: false, match: 240, mercy: 99, headshot: false } },
};
// nations in the 2026 field (US-ROSTERS.md section 8). Kit colors are each flag's colors, drawn as illustrated kits (no flags, no crests of any federation).
const WC_NAT = {
  usa: { name: 'UNITED STATES', short: 'USA', code: 'USA', colors: ['#0A3161', '#FFFFFF', '#B31942', '#FFFFFF'], sig: '#ff4a6a', dark: '#0A3161' },
  can: { name: 'CANADA', short: 'CANADA', code: 'CAN', colors: ['#D80621', '#FFFFFF', '#FFFFFF', '#7a0010'], sig: '#F1E9D2', dark: '#161616' },   // HUD in Canada's real 2026 black and cream (JERSEYS.md s1), not red
  aut: { name: 'AUSTRIA', short: 'AUSTRIA', code: 'AUT', colors: ['#ED2939', '#FFFFFF', '#FFFFFF', '#7a0a14'], sig: '#ff6270', dark: '#5a0a12' },
  mex: { name: 'MEXICO', short: 'MEXICO', code: 'MEX', colors: ['#006847', '#FFFFFF', '#CE1126', '#003d29'], sig: '#35d487', dark: '#00341f' },
  civ: { name: 'CÔTE D\'IVOIRE', short: 'CÔTE D\'IVOIRE', code: 'CIV', colors: ['#F77F00', '#FFFFFF', '#009E60', '#7a3e00'], sig: '#ff9d33', dark: '#5a2e00' },
  eng: { name: 'ENGLAND', short: 'ENGLAND', code: 'ENG', colors: ['#FFFFFF', '#CE1124', '#CE1124', '#1a1a2e'], sig: '#ff5566', dark: '#2a0a10' },
  ger: { name: 'GERMANY', short: 'GERMANY', code: 'GER', colors: ['#141414', '#FFCE00', '#DD0000', '#FFCE00'], sig: '#ffce00', dark: '#141414' },
  wal: { name: 'WALES', short: 'WALES', code: 'WAL', colors: ['#C8102E', '#FFFFFF', '#00AD36', '#4a0010'], sig: '#45e07a', dark: '#4a0010' },
  arg: { name: 'ARGENTINA', short: 'ARGENTINA', code: 'ARG', colors: ['#74ACDF', '#FFFFFF', '#F6B40E', '#1d4f80'], sig: '#8fcbff', dark: '#1d3f66' },
  sco: { name: 'SCOTLAND', short: 'SCOTLAND', code: 'SCO', colors: ['#005EB8', '#FFFFFF', '#FFFFFF', '#00264d'], sig: '#58aeff', dark: '#00264d' },
  tpe: { name: 'CHINESE TAIPEI', short: 'CH. TAIPEI', code: 'TPE', colors: ['#FFFFFF', '#0B3D91', '#E30A17', '#0B3D91'], sig: '#6e9bff', dark: '#0B2A66' },
  irl: { name: 'IRELAND', short: 'IRELAND', code: 'IRL', colors: ['#169B62', '#FFFFFF', '#FF883E', '#0a4a2e'], sig: '#38d993', dark: '#073a24' },
  aus: { name: 'AUSTRALIA', short: 'AUSTRALIA', code: 'AUS', colors: ['#012169', '#FFFFFF', '#E4002B', '#FFFFFF'], sig: '#ff5a72', dark: '#012169' },
  nzl: { name: 'NEW ZEALAND', short: 'NEW ZEALAND', code: 'NZL', colors: ['#00247D', '#FFFFFF', '#CC142B', '#FFFFFF'], sig: '#ff5a6e', dark: '#00247D' },
  jpn: { name: 'JAPAN', short: 'JAPAN', code: 'JPN', colors: ['#FFFFFF', '#BC002D', '#BC002D', '#1a1a1a'], sig: '#ff4d6d', dark: '#3a0010' },
  tha: { name: 'THAILAND', short: 'THAILAND', code: 'THA', colors: ['#2D2A4A', '#FFFFFF', '#A51931', '#FFFFFF'], sig: '#ff5a72', dark: '#2D2A4A' },
  fra: { name: 'FRANCE', short: 'FRANCE', code: 'FRA', colors: ['#0055A4', '#FFFFFF', '#EF4135', '#FFFFFF'], sig: '#5aa8ff', dark: '#00336a' },
  ned: { name: 'NETHERLANDS', short: 'NETHERLANDS', code: 'NED', colors: ['#21468B', '#FFFFFF', '#AE1C28', '#FFFFFF'], sig: '#6a95ff', dark: '#142c5a' },
  swe: { name: 'SWEDEN', short: 'SWEDEN', code: 'SWE', colors: ['#006AA7', '#FECC00', '#FECC00', '#003a5c'], sig: '#fecc00', dark: '#003a5c' },
  esp: { name: 'SPAIN', short: 'SPAIN', code: 'ESP', colors: ['#AA151B', '#F1BF00', '#F1BF00', '#5a0a0e'], sig: '#f1bf00', dark: '#5a0a0e' },
  ita: { name: 'ITALY', short: 'ITALY', code: 'ITA', colors: ['#009246', '#FFFFFF', '#CE2B37', '#004a24'], sig: '#3ad980', dark: '#004a24' },
  hun: { name: 'HUNGARY', short: 'HUNGARY', code: 'HUN', colors: ['#CE2939', '#FFFFFF', '#477050', '#5a0f18'], sig: '#ff5a68', dark: '#5a0f18' },
  cze: { name: 'CZECHIA', short: 'CZECHIA', code: 'CZE', colors: ['#FFFFFF', '#D7141A', '#11457E', '#11457E'], sig: '#5a9bff', dark: '#0b2c55' },
  sui: { name: 'SWITZERLAND', short: 'SWITZERLAND', code: 'SUI', colors: ['#DA291C', '#FFFFFF', '#FFFFFF', '#6a0e08'], sig: '#ff5a4d', dark: '#5a0a06' },
  ven: { name: 'VENEZUELA', short: 'VENEZUELA', code: 'VEN', colors: ['#FFCC00', '#00247D', '#CF142B', '#00247D'], sig: '#ffd84a', dark: '#001a5a' },
  ksa: { name: 'SAUDI ARABIA', short: 'SAUDI ARABIA', code: 'KSA', colors: ['#006C35', '#FFFFFF', '#FFFFFF', '#00401f'], sig: '#2fd27a', dark: '#00401f' },
  rsa: { name: 'SOUTH AFRICA', short: 'S. AFRICA', code: 'RSA', colors: ['#007749', '#FFB81C', '#E03C31', '#001489'], sig: '#ffb81c', dark: '#003d26' },
  lux: { name: 'LUXEMBOURG', short: 'LUXEMBOURG', code: 'LUX', colors: ['#EF3340', '#FFFFFF', '#00A1DE', '#00445f'], sig: '#4cc6ff', dark: '#00445f' },
};
// the crowd's sign atlas has a flag card for each nation above, in this order (crowd-signs-atlas rows 6 to 9); nations added below have none
const WC_ATLAS = Object.keys(WC_NAT);
// the rest of the 2026 field (all-pools-2026.json missing_nations, Dodgeball Hub names; Gordon 12/6 "play as any nation").
// derived: true marks colors DERIVED from each flag (a design choice, not a fact). Hong Kong, China as Hub and WDBF write it;
// Northern Ireland is its own team, in its sporting green and white.
Object.assign(WC_NAT, {
  npl: { name: 'NEPAL', short: 'NEPAL', code: 'NEP', colors: ['#DC143C', '#FFFFFF', '#003893', '#5a0818'], sig: '#ff5a72', dark: '#5a0818', derived: true },
  hkg: { name: 'HONG KONG, CHINA', short: 'HONG KONG, CHINA', code: 'HKG', colors: ['#DE2910', '#FFFFFF', '#FFFFFF', '#6a1005'], sig: '#ff6a52', dark: '#5a0e04', derived: true },
  sgp: { name: 'SINGAPORE', short: 'SINGAPORE', code: 'SGP', colors: ['#EF3340', '#FFFFFF', '#FFFFFF', '#6a0a12'], sig: '#ff5a66', dark: '#5a0a12', derived: true },
  mas: { name: 'MALAYSIA', short: 'MALAYSIA', code: 'MAS', colors: ['#010066', '#FFFFFF', '#CC0001', '#FFCC00'], sig: '#ffcc00', dark: '#010066', derived: true },
  bru: { name: 'BRUNEI', short: 'BRUNEI', code: 'BRU', colors: ['#F7E017', '#FFFFFF', '#141414', '#5a5000'], sig: '#f7e017', dark: '#3a3400', derived: true },
  egy: { name: 'EGYPT', short: 'EGYPT', code: 'EGY', colors: ['#CE1126', '#FFFFFF', '#141414', '#5a0810'], sig: '#ff5a66', dark: '#141414', derived: true },
  pur: { name: 'PUERTO RICO', short: 'PUERTO RICO', code: 'PUR', colors: ['#ED0000', '#FFFFFF', '#0050F0', '#00287a'], sig: '#5a9bff', dark: '#00287a', derived: true },
  ind: { name: 'INDIA', short: 'INDIA', code: 'IND', colors: ['#FF9933', '#FFFFFF', '#138808', '#000080'], sig: '#ffa64d', dark: '#000060', derived: true },
  col: { name: 'COLOMBIA', short: 'COLOMBIA', code: 'COL', colors: ['#FCD116', '#003893', '#CE1126', '#001f52'], sig: '#fcd116', dark: '#001f52', derived: true },
  pak: { name: 'PAKISTAN', short: 'PAKISTAN', code: 'PAK', colors: ['#01411C', '#FFFFFF', '#FFFFFF', '#01290f'], sig: '#3fd07a', dark: '#01290f', derived: true },
  bfa: { name: 'BURKINA FASO', short: 'BURKINA FASO', code: 'BUR', colors: ['#EF2B2D', '#009E49', '#FCD116', '#5a0a0b'], sig: '#fcd116', dark: '#4a0a0b', derived: true },
  pol: { name: 'POLAND', short: 'POLAND', code: 'POL', colors: ['#FFFFFF', '#DC143C', '#DC143C', '#5a0818'], sig: '#ff5a72', dark: '#5a0818', derived: true },
  bel: { name: 'BELGIUM', short: 'BELGIUM', code: 'BEL', colors: ['#141414', '#FDDA24', '#EF3340', '#141414'], sig: '#fdda24', dark: '#141414', derived: true },
  nir: { name: 'NORTHERN IRELAND', short: 'N. IRELAND', code: 'NIR', colors: ['#00843D', '#FFFFFF', '#00843D', '#00401e'], sig: '#3fd07a', dark: '#00401e', derived: true },
  por: { name: 'PORTUGAL', short: 'PORTUGAL', code: 'POR', colors: ['#006600', '#FF0000', '#FFE000', '#003a00'], sig: '#ff5a4d', dark: '#3a0000', derived: true },
});
// how a nation is named in running copy: 'Team USA' keeps its name; the rest in title case (Côte d'Ivoire, Hong Kong, China)
const WC_NICE = { usa: 'Team USA', civ: 'Côte d\'Ivoire', hkg: 'Hong Kong, China', tpe: 'Chinese Taipei' };
function wcNice(id) { if (WC_NICE[id]) return WC_NICE[id]; const N = WC_NAT[id]; return N ? N.name.toLowerCase().replace(/(^|[\s-])(\S)/g, (m, a, b) => a + b.toUpperCase()) : String(id); }
function wcTeamName(id) { return id === 'usa' ? 'TEAM USA' : (WC_NAT[id] ? WC_NAT[id].short : String(id).toUpperCase()); }
function ME() { return WC.nat || 'usa'; }
// Team USA's real 2026 pools (US-ROSTERS.md section 8, each row sourced there; Men's Cloth from section 9, the USA Dodgeball schedule graphic, in match order).
// backIn: Women's Foam back lines sit 1 m in, a 17 m court (WDBF Foam Rules 2026, 1.2.2.1; not in the Cloth rules).
// holder: the 2024 champion when it is Team USA (Men's Foam). Then the gold match is a WDBF historical favorite in Foam that is in the 2026 field
// (Canada; RESEARCH.md: WDBF's historical favorites in Foam are the US, Malaysia and Canada; Malaysia is not confirmed for 2026), and the copy says Team USA defends the title.
// the real event's live standings (Dodgeball Hub runs Bangkok 2026 for WDBF; RESEARCH.md s9). A link only, credited; we never call its API.
const WC_HUB = 'https://www.dodgeballhub.com/events/worlds-2026';
// every real pool and pool match in Bangkok, all six divisions (Dodgeball Hub schedule, copied from the public pages 12/6; all-pools-2026.json).
// Court streams (Dodgeball Hub event data, 12/5): Court 1, 2, 3, 5, 6 only. Results are not included. Refresh: tools/import_pools.py
// WC_ALL:BEGIN (generated by tools/import_pools.py from all-pools-2026.json; do not edit by hand)
// m rows: [start PT, division, pool, court, team a, team b, PT label, stream index (1-based, optional)]. Pool play only, no results.
const WC_ALL = {"credit":"Data: Dodgeball Hub","copied":"2026-12-06, no API calls","pools":{"xf":{"A":["npl","hkg","irl","nzl","ger","jpn"],"B":["sgp","ita","wal","mas","bru","egy"],"C":["eng","civ","aus","swe","fra","pur"],"D":["aut","ven","usa","ksa","tpe","mex"],"E":["esp","can","ind","arg","col","pak"]},"wf":{"A":["aut","irl","usa","tpe","mex","arg"],"B":["sgp","eng","ita","aus","swe","jpn"],"C":["can","hkg","nzl","ind","mas","ger"]},"mf":{"A":["irl","ita","aus","nzl","col"],"B":["esp","sgp","aut","can","arg","bfa"],"C":["eng","usa","civ","mex","wal","ger"],"D":["hkg","tpe","swe","ind","mas","jpn"]},"xc":{"A":["esp","ned","eng","aus","nzl","mas"],"B":["lux","sui","cze","usa","ger","hun"],"C":["fra","rsa","wal","swe","arg","ven"],"D":["ksa","egy","can","ita","mex"],"E":["aut","jpn","civ","sco","ind","pur"],"F":["bel","irl","pol","nir","por","bfa"]},"wcl":{"A":["ned","ksa","aus","fra","egy","hun"],"B":["esp","rsa","ita","usa","mex","arg"],"C":["eng","can","irl","sco","ger"],"D":["bel","aut","cze","jpn","nir"]},"mc":{"A":["ned","rsa","jpn","civ","fra","swe"],"B":["ita","egy","mex","wal","nir","mas"],"C":["esp","bel","aut","aus","col"],"D":["can","usa","sco","ger","arg"],"E":["sui","eng","cze","irl","hun"]}},"streams":["https://youtu.be/3ZoEvX4Ujkk","https://youtu.be/NEOrGrU1mzI","https://youtu.be/cMngJx2o4J0","https://youtu.be/e9WfUoyuNtU","https://youtu.be/h0ZQ7HMQ2PI"],"m":[["2026-12-06T20:30-08:00","xc","A",1,"ned","aus","Sun Dec 6, 8:30 PM PT",1],["2026-12-06T20:30-08:00","xf","C",2,"swe","eng","Sun Dec 6, 8:30 PM PT",5],["2026-12-06T20:30-08:00","xf","A",3,"irl","nzl","Sun Dec 6, 8:30 PM PT",3],["2026-12-06T20:30-08:00","wf","A",4,"arg","mex","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xf","B",5,"wal","ita","Sun Dec 6, 8:30 PM PT",4],["2026-12-06T20:30-08:00","xf","B",6,"sgp","mas","Sun Dec 6, 8:30 PM PT",2],["2026-12-06T20:30-08:00","xf","C",7,"aus","civ","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xc","B",8,"sui","cze","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xc","B",9,"hun","usa","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","wcl","C",10,"ger","sco","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xc","A",11,"esp","eng","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xc","D",12,"mex","can","Sun Dec 6, 8:30 PM PT"],["2026-12-06T20:30-08:00","xc","C",13,"arg","fra","Sun Dec 6, 8:30 PM PT"],["2026-12-06T21:40-08:00","xf","E",1,"col","arg","Sun Dec 6, 9:40 PM PT",1],["2026-12-06T21:40-08:00","wf","C",2,"nzl","hkg","Sun Dec 6, 9:40 PM PT",5],["2026-12-06T21:40-08:00","xf","D",3,"mex","aut","Sun Dec 6, 9:40 PM PT",3],["2026-12-06T21:40-08:00","xf","D",4,"tpe","usa","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xf","E",5,"esp","can","Sun Dec 6, 9:40 PM PT",4],["2026-12-06T21:40-08:00","wf","A",6,"aut","usa","Sun Dec 6, 9:40 PM PT",2],["2026-12-06T21:40-08:00","xf","A",7,"ger","hkg","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","E",8,"aut","civ","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","E",9,"pur","sco","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","F",10,"por","nir","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","F",11,"irl","bel","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","D",12,"egy","ita","Sun Dec 6, 9:40 PM PT"],["2026-12-06T21:40-08:00","xc","C",13,"wal","swe","Sun Dec 6, 9:40 PM PT"],["2026-12-06T22:50-08:00","wcl","B",1,"esp","ita","Sun Dec 6, 10:50 PM PT",1],["2026-12-06T22:50-08:00","wcl","D",2,"jpn","nir","Sun Dec 6, 10:50 PM PT",5],["2026-12-06T22:50-08:00","wf","B",3,"swe","aus","Sun Dec 6, 10:50 PM PT",3],["2026-12-06T22:50-08:00","wf","B",4,"eng","ita","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","xf","D",5,"ven","ksa","Sun Dec 6, 10:50 PM PT",4],["2026-12-06T22:50-08:00","xf","A",7,"jpn","nzl","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","wcl","A",8,"hun","fra","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","wcl","C",9,"eng","ger","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","xc","C",10,"fra","rsa","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","wcl","C",11,"can","irl","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","wcl","A",12,"ned","aus","Sun Dec 6, 10:50 PM PT"],["2026-12-06T22:50-08:00","wcl","B",13,"mex","usa","Sun Dec 6, 10:50 PM PT"],["2026-12-07T00:00-08:00","wf","C",1,"mas","can","Mon Dec 7, 12:00 AM PT",1],["2026-12-07T00:00-08:00","mc","C",2,"esp","aus","Mon Dec 7, 12:00 AM PT",5],["2026-12-07T00:00-08:00","mf","C",3,"eng","mex","Mon Dec 7, 12:00 AM PT",3],["2026-12-07T00:00-08:00","mf","A",4,"col","aus","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mf","B",5,"arg","aut","Mon Dec 7, 12:00 AM PT",4],["2026-12-07T00:00-08:00","mf","A",6,"nzl","ita","Mon Dec 7, 12:00 AM PT",2],["2026-12-07T00:00-08:00","mf","D",7,"jpn","hkg","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","B",8,"wal","ita","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","A",9,"civ","swe","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","C",10,"bel","aut","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","E",11,"irl","cze","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","A",12,"ned","fra","Mon Dec 7, 12:00 AM PT"],["2026-12-07T00:00-08:00","mc","B",13,"mex","nir","Mon Dec 7, 12:00 AM PT"],["2026-12-07T01:10-08:00","xc","C",1,"rsa","ven","Mon Dec 7, 1:10 AM PT",1],["2026-12-07T01:10-08:00","xf","B",2,"sgp","wal","Mon Dec 7, 1:10 AM PT",5],["2026-12-07T01:10-08:00","xf","D",3,"ksa","mex","Mon Dec 7, 1:10 AM PT",3],["2026-12-07T01:10-08:00","xf","A",4,"npl","jpn","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xf","B",5,"ita","mas","Mon Dec 7, 1:10 AM PT",4],["2026-12-07T01:10-08:00","xf","B",6,"egy","bru","Mon Dec 7, 1:10 AM PT",2],["2026-12-07T01:10-08:00","xf","C",7,"eng","aus","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","B",8,"cze","usa","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","F",9,"por","bel","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","B",10,"lux","ger","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","D",11,"can","ita","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","B",12,"hun","sui","Mon Dec 7, 1:10 AM PT"],["2026-12-07T01:10-08:00","xc","E",13,"jpn","ind","Mon Dec 7, 1:10 AM PT"],["2026-12-07T02:20-08:00","xc","F",1,"bfa","pol","Mon Dec 7, 2:20 AM PT",1],["2026-12-07T02:20-08:00","wf","C",2,"hkg","ger","Mon Dec 7, 2:20 AM PT",5],["2026-12-07T02:20-08:00","xf","C",3,"fra","pur","Mon Dec 7, 2:20 AM PT",3],["2026-12-07T02:20-08:00","xf","D",4,"usa","ven","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","xf","C",5,"civ","swe","Mon Dec 7, 2:20 AM PT",4],["2026-12-07T02:20-08:00","wf","C",6,"ind","can","Mon Dec 7, 2:20 AM PT",2],["2026-12-07T02:20-08:00","xf","D",7,"tpe","aut","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","xc","A",8,"nzl","mas","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","wcl","B",9,"rsa","ita","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","xc","C",10,"arg","wal","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","xc","D",11,"egy","mex","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","wcl","B",12,"usa","arg","Mon Dec 7, 2:20 AM PT"],["2026-12-07T02:20-08:00","xc","A",13,"esp","ned","Mon Dec 7, 2:20 AM PT"],["2026-12-07T03:30-08:00","mc","E",1,"hun","sui","Mon Dec 7, 3:30 AM PT",1],["2026-12-07T03:30-08:00","mf","A",2,"col","nzl","Mon Dec 7, 3:30 AM PT",5],["2026-12-07T03:30-08:00","mf","D",3,"ind","tpe","Mon Dec 7, 3:30 AM PT",3],["2026-12-07T03:30-08:00","mf","D",4,"swe","mas","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mf","A",5,"ita","aus","Mon Dec 7, 3:30 AM PT",4],["2026-12-07T03:30-08:00","mf","B",6,"can","esp","Mon Dec 7, 3:30 AM PT",2],["2026-12-07T03:30-08:00","mf","C",7,"usa","civ","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mc","A",8,"rsa","jpn","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mc","E",9,"eng","cze","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mc","D",10,"can","sco","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mc","B",11,"mas","wal","Mon Dec 7, 3:30 AM PT"],["2026-12-07T03:30-08:00","mc","D",13,"ger","arg","Mon Dec 7, 3:30 AM PT"],["2026-12-07T04:40-08:00","xf","E",1,"pak","ind","Mon Dec 7, 4:40 AM PT",1],["2026-12-07T04:40-08:00","xf","A",2,"hkg","npl","Mon Dec 7, 4:40 AM PT",5],["2026-12-07T04:40-08:00","wf","C",3,"ind","ger","Mon Dec 7, 4:40 AM PT",3],["2026-12-07T04:40-08:00","wf","A",4,"aut","arg","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","xf","E",5,"arg","can","Mon Dec 7, 4:40 AM PT",4],["2026-12-07T04:40-08:00","wf","A",6,"mex","usa","Mon Dec 7, 4:40 AM PT",2],["2026-12-07T04:40-08:00","wf","A",7,"irl","tpe","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","xc","E",8,"civ","pur","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","wcl","A",9,"ksa","egy","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","xc","C",10,"ven","swe","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","wcl","A",11,"aus","fra","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","xc","E",12,"aut","sco","Mon Dec 7, 4:40 AM PT"],["2026-12-07T04:40-08:00","wcl","B",13,"esp","mex","Mon Dec 7, 4:40 AM PT"],["2026-12-07T05:50-08:00","wf","B",1,"swe","eng","Mon Dec 7, 5:50 AM PT",1],["2026-12-07T05:50-08:00","xc","F",2,"bfa","irl","Mon Dec 7, 5:50 AM PT",5],["2026-12-07T05:50-08:00","wf","B",3,"ita","aus","Mon Dec 7, 5:50 AM PT",3],["2026-12-07T05:50-08:00","wf","C",4,"nzl","mas","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","wf","B",5,"jpn","sgp","Mon Dec 7, 5:50 AM PT",4],["2026-12-07T05:50-08:00","xf","E",6,"col","esp","Mon Dec 7, 5:50 AM PT",2],["2026-12-07T05:50-08:00","xf","A",7,"ger","irl","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","xc","A",8,"aus","eng","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","wcl","D",10,"cze","nir","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","wcl","D",11,"jpn","bel","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","wcl","B",12,"rsa","arg","Mon Dec 7, 5:50 AM PT"],["2026-12-07T05:50-08:00","wcl","A",13,"hun","ned","Mon Dec 7, 5:50 AM PT"],["2026-12-07T07:00-08:00","mc","A",1,"fra","swe","Mon Dec 7, 7:00 AM PT",1],["2026-12-07T07:00-08:00","mf","B",2,"aut","can","Mon Dec 7, 7:00 AM PT",5],["2026-12-07T07:00-08:00","mf","C",3,"wal","ger","Mon Dec 7, 7:00 AM PT",3],["2026-12-07T07:00-08:00","mf","C",4,"civ","eng","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mf","B",5,"sgp","bfa","Mon Dec 7, 7:00 AM PT",4],["2026-12-07T07:00-08:00","mf","C",6,"mex","usa","Mon Dec 7, 7:00 AM PT",2],["2026-12-07T07:00-08:00","mf","D",7,"jpn","mas","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mc","C",8,"bel","esp","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mc","B",9,"ita","nir","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mc","A",11,"jpn","ned","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mc","B",12,"egy","mas","Mon Dec 7, 7:00 AM PT"],["2026-12-07T07:00-08:00","mc","C",13,"col","aus","Mon Dec 7, 7:00 AM PT"],["2026-12-07T20:30-08:00","wf","C",1,"can","hkg","Mon Dec 7, 8:30 PM PT",1],["2026-12-07T20:30-08:00","xf","C",2,"fra","swe","Mon Dec 7, 8:30 PM PT",5],["2026-12-07T20:30-08:00","xf","A",3,"jpn","irl","Mon Dec 7, 8:30 PM PT",3],["2026-12-07T20:30-08:00","xf","C",4,"pur","civ","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xf","B",5,"egy","sgp","Mon Dec 7, 8:30 PM PT",4],["2026-12-07T20:30-08:00","xf","B",6,"bru","wal","Mon Dec 7, 8:30 PM PT",2],["2026-12-07T20:30-08:00","wf","A",7,"tpe","arg","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xc","B",8,"ger","sui","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xc","B",9,"lux","hun","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xc","C",10,"rsa","arg","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","wcl","B",11,"usa","ita","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xc","A",12,"mas","ned","Mon Dec 7, 8:30 PM PT"],["2026-12-07T20:30-08:00","xc","A",13,"nzl","esp","Mon Dec 7, 8:30 PM PT"],["2026-12-07T21:40-08:00","wcl","B",1,"arg","mex","Mon Dec 7, 9:40 PM PT",1],["2026-12-07T21:40-08:00","wf","A",2,"irl","aut","Mon Dec 7, 9:40 PM PT",5],["2026-12-07T21:40-08:00","wf","C",3,"ger","nzl","Mon Dec 7, 9:40 PM PT",3],["2026-12-07T21:40-08:00","xf","D",4,"ven","tpe","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","xf","E",5,"col","ind","Mon Dec 7, 9:40 PM PT",4],["2026-12-07T21:40-08:00","xf","E",6,"pak","esp","Mon Dec 7, 9:40 PM PT",2],["2026-12-07T21:40-08:00","xf","A",7,"nzl","hkg","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","xc","E",8,"ind","civ","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","xc","E",9,"jpn","pur","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","xc","F",10,"pol","por","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","wcl","A",11,"egy","ned","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","xc","F",12,"bel","bfa","Mon Dec 7, 9:40 PM PT"],["2026-12-07T21:40-08:00","wcl","A",13,"hun","aus","Mon Dec 7, 9:40 PM PT"],["2026-12-07T22:50-08:00","mc","A",1,"rsa","civ","Mon Dec 7, 10:50 PM PT",1],["2026-12-07T22:50-08:00","mf","D",2,"swe","hkg","Mon Dec 7, 10:50 PM PT",5],["2026-12-07T22:50-08:00","mf","A",3,"irl","nzl","Mon Dec 7, 10:50 PM PT",3],["2026-12-07T22:50-08:00","mf","B",4,"sgp","arg","Mon Dec 7, 10:50 PM PT"],["2026-12-07T22:50-08:00","mf","B",5,"esp","bfa","Mon Dec 7, 10:50 PM PT",4],["2026-12-07T22:50-08:00","mf","C",6,"wal","eng","Mon Dec 7, 10:50 PM PT",2],["2026-12-07T22:50-08:00","mf","C",7,"ger","usa","Mon Dec 7, 10:50 PM PT"],["2026-12-07T22:50-08:00","mc","B",8,"mas","ita","Mon Dec 7, 10:50 PM PT"],["2026-12-07T22:50-08:00","mc","B",9,"egy","mex","Mon Dec 7, 10:50 PM PT"],["2026-12-07T22:50-08:00","mc","A",11,"jpn","fra","Mon Dec 7, 10:50 PM PT"],["2026-12-08T00:00-08:00","wcl","D",1,"bel","cze","Tue Dec 8, 12:00 AM PT",1],["2026-12-08T00:00-08:00","wcl","C",2,"sco","can","Tue Dec 8, 12:00 AM PT",5],["2026-12-08T00:00-08:00","wf","B",3,"eng","sgp","Tue Dec 8, 12:00 AM PT",3],["2026-12-08T00:00-08:00","wf","B",4,"jpn","swe","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","wf","C",5,"ind","mas","Tue Dec 8, 12:00 AM PT",4],["2026-12-08T00:00-08:00","xf","D",6,"ksa","aut","Tue Dec 8, 12:00 AM PT",2],["2026-12-08T00:00-08:00","xf","A",7,"npl","ger","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","xc","F",9,"irl","nir","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","xc","C",10,"ven","wal","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","wcl","D",11,"aut","jpn","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","wcl","A",12,"ksa","hun","Tue Dec 8, 12:00 AM PT"],["2026-12-08T00:00-08:00","wcl","B",13,"rsa","esp","Tue Dec 8, 12:00 AM PT"],["2026-12-08T01:10-08:00","mc","B",1,"wal","nir","Tue Dec 8, 1:10 AM PT",1],["2026-12-08T01:10-08:00","mc","A",2,"ned","swe","Tue Dec 8, 1:10 AM PT",5],["2026-12-08T01:10-08:00","mf","D",3,"tpe","mas","Tue Dec 8, 1:10 AM PT",3],["2026-12-08T01:10-08:00","mf","A",4,"aus","nzl","Tue Dec 8, 1:10 AM PT"],["2026-12-08T01:10-08:00","mf","C",5,"civ","mex","Tue Dec 8, 1:10 AM PT",4],["2026-12-08T01:10-08:00","mf","D",6,"jpn","ind","Tue Dec 8, 1:10 AM PT",2],["2026-12-08T01:10-08:00","mc","D",8,"arg","sco","Tue Dec 8, 1:10 AM PT"],["2026-12-08T01:10-08:00","mc","E",9,"eng","hun","Tue Dec 8, 1:10 AM PT"],["2026-12-08T01:10-08:00","mc","E",10,"cze","sui","Tue Dec 8, 1:10 AM PT"],["2026-12-08T01:10-08:00","mc","D",12,"ger","usa","Tue Dec 8, 1:10 AM PT"],["2026-12-08T01:10-08:00","mc","C",13,"col","esp","Tue Dec 8, 1:10 AM PT"],["2026-12-08T02:20-08:00","xf","C",1,"pur","eng","Tue Dec 8, 2:20 AM PT",1],["2026-12-08T02:20-08:00","xf","A",2,"hkg","jpn","Tue Dec 8, 2:20 AM PT",5],["2026-12-08T02:20-08:00","xf","B",3,"egy","ita","Tue Dec 8, 2:20 AM PT",3],["2026-12-08T02:20-08:00","xf","D",4,"mex","usa","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xf","B",5,"mas","bru","Tue Dec 8, 2:20 AM PT",4],["2026-12-08T02:20-08:00","xf","C",6,"fra","aus","Tue Dec 8, 2:20 AM PT",2],["2026-12-08T02:20-08:00","xf","E",7,"ind","can","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","B",8,"usa","ger","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","B",9,"cze","lux","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","C",10,"rsa","swe","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","A",11,"mas","eng","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","D",12,"ita","ksa","Tue Dec 8, 2:20 AM PT"],["2026-12-08T02:20-08:00","xc","A",13,"aus","nzl","Tue Dec 8, 2:20 AM PT"],["2026-12-08T03:30-08:00","mc","B",1,"mas","nir","Tue Dec 8, 3:30 AM PT",1],["2026-12-08T03:30-08:00","mf","B",2,"sgp","can","Tue Dec 8, 3:30 AM PT",5],["2026-12-08T03:30-08:00","mf","A",3,"col","ita","Tue Dec 8, 3:30 AM PT",3],["2026-12-08T03:30-08:00","mf","B",4,"bfa","aut","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mf","A",5,"aus","irl","Tue Dec 8, 3:30 AM PT",4],["2026-12-08T03:30-08:00","mf","C",6,"mex","wal","Tue Dec 8, 3:30 AM PT",2],["2026-12-08T03:30-08:00","mf","C",7,"civ","ger","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mc","A",8,"jpn","swe","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mc","C",9,"esp","aut","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mc","E",10,"sui","irl","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mc","D",11,"can","arg","Tue Dec 8, 3:30 AM PT"],["2026-12-08T03:30-08:00","mc","A",13,"fra","rsa","Tue Dec 8, 3:30 AM PT"],["2026-12-08T04:40-08:00","xc","D",1,"egy","ksa","Tue Dec 8, 4:40 AM PT",1],["2026-12-08T04:40-08:00","wcl","A",2,"aus","ksa","Tue Dec 8, 4:40 AM PT",5],["2026-12-08T04:40-08:00","xf","E",3,"pak","arg","Tue Dec 8, 4:40 AM PT",3],["2026-12-08T04:40-08:00","wf","B",4,"sgp","aus","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","wf","A",5,"mex","irl","Tue Dec 8, 4:40 AM PT",4],["2026-12-08T04:40-08:00","xf","D",6,"mex","ven","Tue Dec 8, 4:40 AM PT",2],["2026-12-08T04:40-08:00","xf","B",7,"wal","mas","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","xc","E",8,"jpn","aut","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","xc","E",9,"ind","sco","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","wcl","B",10,"usa","rsa","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","wcl","D",11,"nir","aut","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","wcl","C",12,"ger","can","Tue Dec 8, 4:40 AM PT"],["2026-12-08T04:40-08:00","wcl","B",13,"arg","ita","Tue Dec 8, 4:40 AM PT"],["2026-12-08T05:50-08:00","wcl","D",1,"jpn","cze","Tue Dec 8, 5:50 AM PT",1],["2026-12-08T05:50-08:00","xc","D",2,"mex","ita","Tue Dec 8, 5:50 AM PT",5],["2026-12-08T05:50-08:00","xf","D",3,"usa","ksa","Tue Dec 8, 5:50 AM PT",3],["2026-12-08T05:50-08:00","wf","C",4,"ger","can","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","wf","B",5,"jpn","ita","Tue Dec 8, 5:50 AM PT",4],["2026-12-08T05:50-08:00","wf","C",6,"ind","hkg","Tue Dec 8, 5:50 AM PT",2],["2026-12-08T05:50-08:00","wf","A",7,"usa","tpe","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","wcl","C",9,"eng","irl","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","xc","F",10,"pol","nir","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","xc","C",11,"wal","fra","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","xc","C",12,"arg","swe","Tue Dec 8, 5:50 AM PT"],["2026-12-08T05:50-08:00","wcl","A",13,"fra","egy","Tue Dec 8, 5:50 AM PT"],["2026-12-08T07:00-08:00","mc","D",1,"can","usa","Tue Dec 8, 7:00 AM PT",1],["2026-12-08T07:00-08:00","mc","D",2,"sco","ger","Tue Dec 8, 7:00 AM PT",5],["2026-12-08T07:00-08:00","mf","D",3,"swe","ind","Tue Dec 8, 7:00 AM PT",3],["2026-12-08T07:00-08:00","mf","D",4,"hkg","tpe","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mf","B",5,"arg","esp","Tue Dec 8, 7:00 AM PT",4],["2026-12-08T07:00-08:00","mc","B",8,"ita","egy","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mc","A",9,"civ","ned","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mc","E",10,"eng","irl","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mc","E",11,"hun","cze","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mc","B",12,"mex","wal","Tue Dec 8, 7:00 AM PT"],["2026-12-08T07:00-08:00","mc","C",13,"col","aut","Tue Dec 8, 7:00 AM PT"],["2026-12-08T20:30-08:00","xf","A",1,"ger","nzl","Tue Dec 8, 8:30 PM PT",1],["2026-12-08T20:30-08:00","xf","D",2,"aut","usa","Tue Dec 8, 8:30 PM PT",5],["2026-12-08T20:30-08:00","xf","A",3,"hkg","irl","Tue Dec 8, 8:30 PM PT",3],["2026-12-08T20:30-08:00","xf","C",4,"eng","civ","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","wf","B",5,"eng","aus","Tue Dec 8, 8:30 PM PT",4],["2026-12-08T20:30-08:00","xf","B",6,"sgp","ita","Tue Dec 8, 8:30 PM PT",2],["2026-12-08T20:30-08:00","xf","C",7,"swe","aus","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","xc","B",8,"hun","cze","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","xc","B",9,"sui","usa","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","wcl","A",11,"aus","egy","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","xc","A",12,"ned","eng","Tue Dec 8, 8:30 PM PT"],["2026-12-08T20:30-08:00","xc","A",13,"mas","esp","Tue Dec 8, 8:30 PM PT"],["2026-12-08T21:40-08:00","xc","F",1,"irl","por","Tue Dec 8, 9:40 PM PT",1],["2026-12-08T21:40-08:00","wf","A",2,"aut","mex","Tue Dec 8, 9:40 PM PT",5],["2026-12-08T21:40-08:00","xf","D",3,"tpe","mex","Tue Dec 8, 9:40 PM PT",3],["2026-12-08T21:40-08:00","xf","E",4,"col","can","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","wf","C",5,"ger","mas","Tue Dec 8, 9:40 PM PT",4],["2026-12-08T21:40-08:00","wf","A",6,"usa","arg","Tue Dec 8, 9:40 PM PT",2],["2026-12-08T21:40-08:00","wf","C",7,"nzl","can","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","xc","E",8,"sco","civ","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","xc","E",9,"pur","aut","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","xc","C",10,"swe","fra","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","wcl","B",11,"esp","usa","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","xc","F",12,"bel","nir","Tue Dec 8, 9:40 PM PT"],["2026-12-08T21:40-08:00","xc","D",13,"can","egy","Tue Dec 8, 9:40 PM PT"],["2026-12-08T22:50-08:00","xc","B",1,"usa","lux","Tue Dec 8, 10:50 PM PT",1],["2026-12-08T22:50-08:00","wcl","A",2,"ned","fra","Tue Dec 8, 10:50 PM PT",5],["2026-12-08T22:50-08:00","wf","B",3,"ita","swe","Tue Dec 8, 10:50 PM PT",3],["2026-12-08T22:50-08:00","xf","E",4,"arg","esp","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","xf","B",5,"egy","mas","Tue Dec 8, 10:50 PM PT",4],["2026-12-08T22:50-08:00","xf","A",6,"jpn","ger","Tue Dec 8, 10:50 PM PT",2],["2026-12-08T22:50-08:00","xf","B",7,"ita","bru","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","wcl","B",8,"mex","ita","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","xc","A",9,"eng","nzl","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","xc","A",10,"mas","aus","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","xc","D",11,"ksa","mex","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","wcl","C",12,"sco","irl","Tue Dec 8, 10:50 PM PT"],["2026-12-08T22:50-08:00","wcl","D",13,"bel","aut","Tue Dec 8, 10:50 PM PT"],["2026-12-09T00:00-08:00","mf","D",1,"mas","hkg","Wed Dec 9, 12:00 AM PT",1],["2026-12-09T00:00-08:00","mf","C",2,"ger","eng","Wed Dec 9, 12:00 AM PT",5],["2026-12-09T00:00-08:00","mf","D",3,"jpn","swe","Wed Dec 9, 12:00 AM PT",3],["2026-12-09T00:00-08:00","mf","B",4,"arg","can","Wed Dec 9, 12:00 AM PT"],["2026-12-09T00:00-08:00","mf","C",5,"usa","wal","Wed Dec 9, 12:00 AM PT",4],["2026-12-09T00:00-08:00","mf","B",6,"esp","aut","Wed Dec 9, 12:00 AM PT",2],["2026-12-09T00:00-08:00","mc","C",8,"bel","aus","Wed Dec 9, 12:00 AM PT"],["2026-12-09T00:00-08:00","mc","B",9,"nir","egy","Wed Dec 9, 12:00 AM PT"],["2026-12-09T00:00-08:00","mc","B",11,"mex","ita","Wed Dec 9, 12:00 AM PT"],["2026-12-09T00:00-08:00","mc","D",12,"usa","sco","Wed Dec 9, 12:00 AM PT"],["2026-12-09T00:00-08:00","mc","A",13,"civ","fra","Wed Dec 9, 12:00 AM PT"],["2026-12-09T01:10-08:00","xf","A",1,"npl","irl","Wed Dec 9, 1:10 AM PT",1],["2026-12-09T01:10-08:00","wcl","C",2,"eng","can","Wed Dec 9, 1:10 AM PT",5],["2026-12-09T01:10-08:00","xf","E",3,"pak","can","Wed Dec 9, 1:10 AM PT",3],["2026-12-09T01:10-08:00","xf","D",4,"ven","aut","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","wf","A",5,"tpe","mex","Wed Dec 9, 1:10 AM PT",4],["2026-12-09T01:10-08:00","wf","B",6,"sgp","ita","Wed Dec 9, 1:10 AM PT",2],["2026-12-09T01:10-08:00","xf","B",7,"egy","wal","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","wcl","A",8,"ksa","ned","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","xc","E",9,"ind","pur","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","xc","E",10,"civ","jpn","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","xc","F",11,"pol","irl","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","wcl","D",12,"bel","nir","Wed Dec 9, 1:10 AM PT"],["2026-12-09T01:10-08:00","wcl","D",13,"cze","aut","Wed Dec 9, 1:10 AM PT"],["2026-12-09T02:20-08:00","xf","B",1,"bru","sgp","Wed Dec 9, 2:20 AM PT",1],["2026-12-09T02:20-08:00","xc","B",2,"lux","sui","Wed Dec 9, 2:20 AM PT",5],["2026-12-09T02:20-08:00","xf","C",3,"swe","pur","Wed Dec 9, 2:20 AM PT",3],["2026-12-09T02:20-08:00","wf","B",4,"jpn","aus","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","wf","A",5,"irl","arg","Wed Dec 9, 2:20 AM PT",4],["2026-12-09T02:20-08:00","xf","C",6,"civ","fra","Wed Dec 9, 2:20 AM PT",2],["2026-12-09T02:20-08:00","xf","E",7,"esp","ind","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","xc","F",8,"bfa","nir","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","xc","B",9,"ger","hun","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","xc","A",10,"nzl","ned","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","xc","C",11,"wal","rsa","Wed Dec 9, 2:20 AM PT"],["2026-12-09T02:20-08:00","xc","C",12,"ven","fra","Wed Dec 9, 2:20 AM PT"],["2026-12-09T03:30-08:00","mf","C",1,"eng","usa","Wed Dec 9, 3:30 AM PT",1],["2026-12-09T03:30-08:00","mf","D",2,"jpn","tpe","Wed Dec 9, 3:30 AM PT",5],["2026-12-09T03:30-08:00","mf","B",3,"esp","sgp","Wed Dec 9, 3:30 AM PT",3],["2026-12-09T03:30-08:00","mf","A",4,"irl","col","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mf","D",6,"mas","ind","Wed Dec 9, 3:30 AM PT",2],["2026-12-09T03:30-08:00","mf","B",7,"bfa","arg","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","A",8,"swe","rsa","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","D",9,"can","ger","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","B",10,"egy","wal","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","C",11,"aus","aut","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","A",12,"jpn","civ","Wed Dec 9, 3:30 AM PT"],["2026-12-09T03:30-08:00","mc","B",13,"mas","mex","Wed Dec 9, 3:30 AM PT"],["2026-12-09T04:40-08:00","wf","A",1,"tpe","aut","Wed Dec 9, 4:40 AM PT",1],["2026-12-09T04:40-08:00","xf","C",2,"aus","pur","Wed Dec 9, 4:40 AM PT",5],["2026-12-09T04:40-08:00","xf","D",3,"ksa","tpe","Wed Dec 9, 4:40 AM PT",3],["2026-12-09T04:40-08:00","xf","E",4,"pak","col","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","xf","C",5,"fra","eng","Wed Dec 9, 4:40 AM PT",4],["2026-12-09T04:40-08:00","wf","B",6,"jpn","eng","Wed Dec 9, 4:40 AM PT",2],["2026-12-09T04:40-08:00","wf","B",7,"swe","sgp","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","xc","E",8,"ind","aut","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","xc","F",9,"bfa","por","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","wcl","C",10,"eng","sco","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","wcl","C",11,"ger","irl","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","xc","C",12,"ven","arg","Wed Dec 9, 4:40 AM PT"],["2026-12-09T04:40-08:00","xc","A",13,"esp","aus","Wed Dec 9, 4:40 AM PT"],["2026-12-09T05:50-08:00","xc","E",1,"jpn","sco","Wed Dec 9, 5:50 AM PT",1],["2026-12-09T05:50-08:00","wcl","A",2,"fra","ksa","Wed Dec 9, 5:50 AM PT",5],["2026-12-09T05:50-08:00","wf","C",3,"hkg","mas","Wed Dec 9, 5:50 AM PT",3],["2026-12-09T05:50-08:00","wf","C",4,"ind","nzl","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","xf","E",5,"arg","ind","Wed Dec 9, 5:50 AM PT",4],["2026-12-09T05:50-08:00","wf","A",6,"usa","irl","Wed Dec 9, 5:50 AM PT",2],["2026-12-09T05:50-08:00","xf","A",7,"nzl","npl","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","wcl","B",8,"rsa","mex","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","wcl","B",9,"arg","esp","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","xc","F",10,"bel","pol","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","xc","D",11,"ksa","can","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","xc","B",12,"ger","cze","Wed Dec 9, 5:50 AM PT"],["2026-12-09T05:50-08:00","wcl","A",13,"egy","hun","Wed Dec 9, 5:50 AM PT"],["2026-12-09T07:00-08:00","mf","B",1,"sgp","aut","Wed Dec 9, 7:00 AM PT",1],["2026-12-09T07:00-08:00","mf","C",2,"ger","mex","Wed Dec 9, 7:00 AM PT",5],["2026-12-09T07:00-08:00","mf","A",3,"irl","ita","Wed Dec 9, 7:00 AM PT",3],["2026-12-09T07:00-08:00","mf","D",4,"tpe","swe","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mf","C",5,"wal","civ","Wed Dec 9, 7:00 AM PT",4],["2026-12-09T07:00-08:00","mf","B",6,"bfa","can","Wed Dec 9, 7:00 AM PT",2],["2026-12-09T07:00-08:00","mf","D",7,"ind","hkg","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mc","C",8,"col","bel","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mc","A",9,"rsa","ned","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mc","E",10,"irl","hun","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mc","E",11,"eng","sui","Wed Dec 9, 7:00 AM PT"],["2026-12-09T07:00-08:00","mc","D",13,"usa","arg","Wed Dec 9, 7:00 AM PT"]],"missing":[{"id":"npl","name":"Nepal"},{"id":"hkg","name":"Hong Kong, China"},{"id":"sgp","name":"Singapore"},{"id":"mas","name":"Malaysia"},{"id":"bru","name":"Brunei"},{"id":"egy","name":"Egypt"},{"id":"pur","name":"Puerto Rico"},{"id":"ind","name":"India"},{"id":"col","name":"Colombia"},{"id":"pak","name":"Pakistan"},{"id":"bfa","name":"Burkina Faso"},{"id":"pol","name":"Poland"},{"id":"bel","name":"Belgium"},{"id":"nir","name":"Northern Ireland"},{"id":"por","name":"Portugal"}]};
// WC_ALL:END
function wcMatches(nat, div) {
  // a nation's real pool matches, in time order: { t, div, opp, court, label, stream }
  if (!WC_ALL) return [];
  return WC_ALL.m.filter(m => (m[4] === nat || m[5] === nat) && (!div || m[1] === div)).map(m => ({ t: +new Date(m[0]), div: m[1], opp: m[4] === nat ? m[5] : m[4], court: m[3], label: m[6], stream: m[7] ? WC_ALL.streams[m[7] - 1] : null }));
}
function wcNow() { return (typeof window !== 'undefined' && window.FBG_NOW) ? +new Date(window.FBG_NOW) : Date.now(); }   // QA can set window.FBG_NOW
function wcRealNext(div, nat) {
  // the match on now (inside its 70 min slot), else the next one; null after the last pool match
  const now = wcNow(), L = wcMatches(nat || ME(), div);
  const live = L.find(m => now >= m.t && now < m.t + 70 * 60000); if (live) return Object.assign({ live: true }, live);
  return L.find(m => m.t > now) || null;
}
function wcRealSlot(nat) {
  // every match the nation plays in the slot on now (or the next slot): Bangkok has double slots, e.g. Sun 9:40 PM PT Men's Foam and Women's Foam
  const f = wcRealNext(null, nat); if (!f) return null;
  return wcMatches(nat || ME()).filter(m => m.t === f.t).map(m => Object.assign({ live: f.live }, m));
}
// PAST CHAMPIONS (WDBF World Championships history page, cross-checked with Wikipedia; RESEARCH.md s8). Golds only; before 2022 Men's and Women's (Foam).
const WC_HIST = [
  [2012, 'Kuala Lumpur, Malaysia', [['Men', 'Hong Kong'], ['Women', 'Canada-USA hybrid team']]],
  [2013, 'Queenstown, New Zealand', [['Men', 'Canada'], ['Women', 'Canada']]],
  [2014, 'Hong Kong', [['Men', 'Canada'], ['Women', 'USA']]],
  [2015, 'Las Vegas, USA', [['Men', 'USA'], ['Women', 'USA']]],
  [2016, 'Melbourne, Australia', [['Men', 'Canada'], ['Women', 'Malaysia']]],
  [2017, 'Toronto, Canada', [['Men', 'Malaysia'], ['Women', 'Malaysia']]],
  [2018, 'Los Angeles, USA', [['Men', 'Malaysia'], ['Women', 'USA']]],
  [2019, 'Cancun, Mexico', [['Men', 'USA'], ['Women', 'USA']]],
  [2022, 'Edmonton, Canada', [['Men\'s Foam', 'Malaysia'], ['Women\'s Foam', 'Canada'], ['Mixed Foam', 'Canada'], ['Men\'s Cloth', 'Great Britain'], ['Women\'s Cloth', 'Austria'], ['Mixed Cloth', 'Austria']]],
  [2024, 'Graz, Austria', [['Men\'s Foam', 'USA'], ['Women\'s Foam', 'Canada'], ['Mixed Foam', 'Canada'], ['Men\'s Cloth', 'Austria'], ['Women\'s Cloth', 'Austria'], ['Mixed Cloth', 'Austria']]],
  [2026, 'Bangkok, Thailand', null],
];
const WC_HIST_CARDS = [
  ['FIRST WORLDS', 'Kuala Lumpur 2012. Hong Kong won the first men\'s title.'],
  ['FIRST DOUBLE GOLD', 'Canada, Queenstown 2013.'],
  ['TWO SWEEPS', 'Team USA won both golds twice: Las Vegas 2015 and Cancun 2019.'],
  ['CLOTH IS AUSTRIA\'S', 'Austria has won 5 of the 6 Cloth golds ever played. Great Britain took 2022 Men\'s Cloth.'],
  ['MIXED FOAM', 'Canada has won both Mixed Foam titles (2022, 2024).'],
  ['GRAZ 2024', '123 teams from 35 countries. Team USA reached four finals and won Men\'s Foam.'],
  ['BANGKOK 2026', 'Union Hall, December 7 to 12: 155 teams in the six divisions (Dodgeball Hub). Worlds returns to Southeast Asia for the first time since Kuala Lumpur 2012.'],
];
// WC_FUN BEGIN (generated by tools/sync_wc_facts.py from FUN-FACTS.json; every fact has a primary-source URL there)
const WC_FUN = [
  {"id": "his-01", "cat": "history", "art": "map", "text": "It all started in Kuala Lumpur in 2012: the very first World Dodgeball Championships.", "source_label": "WDBF"},
  {"id": "his-02", "cat": "history", "art": "trophy", "text": "Hong Kong won the very first men's world title, at Kuala Lumpur 2012.", "source_label": "WDBF", "nations": ["hkg"]},
  {"id": "his-03", "cat": "history", "art": "trophy", "text": "The first women's world title in 2012 went to a combined Canada-USA team.", "source_label": "WDBF", "nations": ["can", "usa"]},
  {"id": "his-04", "cat": "history", "art": "map", "text": "Worlds #2 was in picturesque Queenstown, New Zealand, in 2013.", "source_label": "WDBF", "nations": ["nzl"]},
  {"id": "his-05", "cat": "history", "art": "map", "text": "Hong Kong 2014 played at Queen Elizabeth Stadium, with an elaborate opening ceremony.", "source_label": "WDBF", "nations": ["hkg"]},
  {"id": "his-06", "cat": "history", "art": "map", "text": "Las Vegas 2015 featured a dodgeball exhibition on the famous Vegas Strip.", "source_label": "WDBF", "nations": ["usa"]},
  {"id": "his-07", "cat": "history", "art": "map", "text": "Melbourne 2016 welcomed a team from the Pacific Islands for the very first time.", "source_label": "WDBF", "nations": ["aus"]},
  {"id": "his-08", "cat": "history", "art": "map", "text": "Los Angeles 2018 welcomed Argentina to the court and debuted an expanded playoff format.", "source_label": "WDBF", "nations": ["arg"]},
  {"id": "his-09", "cat": "history", "art": "map", "text": "Cancun 2019 was the first Worlds with nations from the European Dodgeball Federation.", "source_label": "WDBF", "nations": ["mex"]},
  {"id": "his-10", "cat": "history", "art": "map", "text": "After a COVID-19 pause, Worlds returned in Edmonton in 2022. The original host was Glasgow.", "source_label": "WDBF", "nations": ["can"]},
  {"id": "his-11", "cat": "history", "art": "trophy", "text": "Edmonton 2022 added Cloth and a brand-new Mixed division: six world titles instead of two.", "source_label": "WDBF"},
  {"id": "his-12", "cat": "history", "art": "map", "text": "Graz 2024 drew over 1,300 athletes, coaches and officials: 123 teams from 35 countries.", "source_label": "WDBF", "nations": ["aut"]},
  {"id": "his-13", "cat": "history", "art": "trophy", "text": "Bangkok 2026 is the 11th WDBF World Championships.", "source_label": "WDBF"},
  {"id": "his-14", "cat": "history", "art": "map", "text": "Worlds has been played on four continents: Asia, Oceania, North America and Europe.", "source_label": "WDBF"},
  {"id": "his-15", "cat": "history", "art": "map", "text": "Two nations have hosted Worlds twice: the USA (2015, 2018) and Canada (2017, 2022).", "source_label": "WDBF", "nations": ["usa", "can"]},
  {"id": "leg-01", "cat": "legends", "art": "flag", "text": "Canada made history in 2013: the first nation to win both the men's and women's world titles.", "source_label": "WDBF", "nations": ["can"]},
  {"id": "leg-02", "cat": "legends", "art": "flag", "text": "Team USA swept both golds twice, Las Vegas 2015 and Cancun 2019: the only nation to do it.", "source_label": "USA Dodgeball", "nations": ["usa"]},
  {"id": "leg-03", "cat": "legends", "art": "flag", "text": "Austria has won 5 of the 6 Cloth golds ever played.", "source_label": "WDBF", "nations": ["aut"]},
  {"id": "leg-04", "cat": "legends", "art": "flag", "text": "Graz 2024: Austria swept all three Cloth golds, Men's, Women's and Mixed, on home soil.", "source_label": "WDBF", "nations": ["aut"]},
  {"id": "leg-05", "cat": "legends", "art": "flag", "text": "Great Britain won the first Men's Cloth world title, Edmonton 2022.", "source_label": "WDBF", "nations": ["gbr"]},
  {"id": "leg-06", "cat": "legends", "art": "flag", "text": "Austria's Cloth men went from silver in 2022 to gold in 2024.", "source_label": "WDBF", "nations": ["aut"]},
  {"id": "leg-07", "cat": "legends", "art": "flag", "text": "Canada has won every Mixed Foam world title so far: 2022 and 2024.", "source_label": "WDBF", "nations": ["can"]},
  {"id": "leg-08", "cat": "legends", "art": "flag", "text": "Canada's women won Foam gold in 2022 and 2024. Bangkok is their shot at a three-peat.", "source_label": "WDBF", "nations": ["can"]},
  {"id": "leg-09", "cat": "legends", "art": "flag", "text": "Malaysia's women won back-to-back Foam golds in 2016 and 2017.", "source_label": "WDBF", "nations": ["mas"]},
  {"id": "leg-10", "cat": "legends", "art": "flag", "text": "Malaysia's men won back-to-back world titles in 2017 and 2018, then again in 2022.", "source_label": "WDBF", "nations": ["mas"]},
  {"id": "leg-11", "cat": "legends", "art": "flag", "text": "Canada's men won three world titles in four years: 2013, 2014 and 2016.", "source_label": "WDBF", "nations": ["can"]},
  {"id": "leg-12", "cat": "legends", "art": "flag", "text": "Toronto 2017: Canada beat the USA in a game for the ages, then Malaysia's men took gold.", "source_label": "WDBF", "nations": ["can", "usa", "mas"]},
  {"id": "leg-13", "cat": "legends", "art": "flag", "text": "Team USA's women have four outright Foam world titles: 2014, 2015, 2018 and 2019.", "source_label": "WDBF", "nations": ["usa"]},
  {"id": "leg-14", "cat": "legends", "art": "flag", "text": "Team USA reached four finals at Graz 2024 and won Men's Foam gold.", "source_label": "WDBF", "nations": ["usa"]},
  {"id": "leg-15", "cat": "legends", "art": "flag", "text": "Hong Kong medaled in both divisions at the first Worlds: men's gold and women's silver.", "source_label": "WDBF", "nations": ["hkg"]},
  {"id": "gam-01", "cat": "game", "art": "ball", "text": "A Foam ball is 17.8 cm (7 in) across and weighs just 134 to 146 grams.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-02", "cat": "game", "art": "ball", "text": "A Cloth ball is textured no-sting cloth over a thin foam layer, with a butyl bladder inside.", "source_label": "WDBF Cloth Rules 2026"},
  {"id": "gam-03", "cat": "game", "art": "ball", "text": "A Cloth ball is pumped to just 1.6 to 1.8 psi.", "source_label": "WDBF Cloth Rules 2026"},
  {"id": "gam-04", "cat": "game", "art": "rule", "text": "Every Foam set starts with 6 balls on the center line, 3 on each side.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-05", "cat": "game", "art": "rule", "text": "Opening Rush: on the start signal, each team races for its 3 balls on its right side of the center line.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-06", "cat": "game", "art": "rule", "text": "A rushed ball must fully cross your Activation Line, 3 m from center, before it can count.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-07", "cat": "game", "art": "rule", "text": "Burden: the team that has it gets 10 seconds to make a valid throw.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-08", "cat": "game", "art": "rule", "text": "Hold Burden for 5 seconds and the officials count the last 5 out loud.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-09", "cat": "game", "art": "ball", "text": "Catch a live ball: the thrower is out, and one of your teammates comes back in.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-10", "cat": "game", "art": "rule", "text": "Teammates come back in the order they went out. First out, first back in.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-11", "cat": "game", "art": "rule", "text": "No-Blocking: when a set's time runs out undecided, blocking with a ball is switched off.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-12", "cat": "game", "art": "rule", "text": "The court is 18 meters long and 9 meters wide.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-13", "cat": "game", "art": "ball", "text": "You can grab a catch in midair, but it only counts once you touch down in bounds.", "source_label": "WDBF Foam Rules 2026"},
  {"id": "gam-14", "cat": "game", "art": "rule", "text": "In Cloth, winning a set is worth 2 points, and the final set is a 90-second sprint.", "source_label": "WDBF Cloth Rules 2026"},
  {"id": "gam-15", "cat": "game", "art": "rule", "text": "In Cloth, the attack line sits 5.5 meters back from the center line.", "source_label": "WDBF Cloth Rules 2026"},
  {"id": "ban-01", "cat": "bangkok", "art": "skyline", "text": "In Thai, Bangkok is Krung Thep Maha Nakhon, or simply Krung Thep.", "source_label": "Wikipedia", "nations": ["tha"]},
  {"id": "ban-02", "cat": "bangkok", "art": "skyline", "text": "Krung Thep is often translated as City of Angels, a nickname Bangkok shares with Los Angeles.", "source_label": "Wikipedia"},
  {"id": "ban-03", "cat": "bangkok", "art": "skyline", "text": "Bangkok's full ceremonial name has 168 letters: Guinness lists it as the world's longest place name.", "source_label": "Wikipedia"},
  {"id": "ban-04", "cat": "bangkok", "art": "skyline", "text": "Say hello in Thai: sawasdee (sa-wat-dee), often with a polite khrap or kha at the end.", "source_label": "Wikipedia"},
  {"id": "ban-05", "cat": "bangkok", "art": "skyline", "text": "The wai is a warm Thai greeting: a slight bow with the palms pressed together.", "source_label": "Wikipedia"},
  {"id": "ban-06", "cat": "bangkok", "art": "skyline", "text": "The Chao Phraya River flows right through Bangkok on its way to the Gulf of Thailand.", "source_label": "Wikipedia"},
  {"id": "ban-07", "cat": "bangkok", "art": "skyline", "text": "In the 1800s, so many people lived on the water that Bangkok was called the Venice of the East.", "source_label": "Wikipedia"},
  {"id": "ban-08", "cat": "bangkok", "art": "skyline", "text": "Bangkok has been Thailand's capital since 1782.", "source_label": "Wikipedia"},
  {"id": "ban-09", "cat": "bangkok", "art": "skyline", "text": "Worlds 2026 is at Union Hall, by the Lat Phrao junction, near the famous Chatuchak Weekend Market.", "source_label": "WDBF"},
  {"id": "ban-10", "cat": "bangkok", "art": "skyline", "text": "Fans can ride the BTS Skytrain or the MRT straight to Union Hall.", "source_label": "WDBF"},
  {"id": "ban-11", "cat": "bangkok", "art": "skyline", "text": "Chatuchak Weekend Market, near the venue, has more than 15,000 stalls.", "source_label": "Wikipedia"},
  {"id": "ban-12", "cat": "bangkok", "art": "skyline", "text": "Bangkok's BTS Skytrain opened on December 5, 1999.", "source_label": "Wikipedia"},
  {"id": "ban-13", "cat": "bangkok", "art": "skyline", "text": "Pad thai, stir-fried rice noodles from the wok, is a classic Thai street food.", "source_label": "Wikipedia"},
  {"id": "ban-14", "cat": "bangkok", "art": "skyline", "text": "Tom yum is a family of hot and sour Thai soups. Tom means boiling; yam means mixed.", "source_label": "Wikipedia"},
  {"id": "ban-15", "cat": "bangkok", "art": "skyline", "text": "Mango sticky rice: glutinous rice, fresh mango and coconut milk. Dessert, sorted.", "source_label": "Wikipedia"},
];
// WC_FUN END
// story: the division's storyline, nation-level only, each from US-ROSTERS.md s6 / RESEARCH.md (no athletes, no invented stats).
// gender: 'm' or 'f' for a single-gender division (every player that gender); mixed: true is coed (WC_COED). Knockout opponents are a game draw from nations confirmed in the
// 2026 field: the real Bangkok bracket is decided in Bangkok. The gold medal match is the 2024 champion of that division (Wikipedia, Graz 2024).
// American English (Gordon 12/6): a nation or team name takes a singular verb (ENGLAND IS, CÔTE D'IVOIRE HAS), never the British plural.
// Only a Sin City team name that is plural in form ("THE GLITCHES") keeps ARE, as American usage does; every nation (WALES, NETHERLANDS too) is singular.
function teamIs(name) { return !WC.on && /^THE .*S$/.test(String(name || '').trim()) ? 'ARE' : 'IS'; }
const WC_DIVS = {
  xf: { id: 'xf', name: 'MEN\'S FOAM', fmt: 'foam', mixed: false, gender: 'm', holder: 'usa', pool: ['usa', 'mex', 'aut', 'tpe', 'ven', 'ksa'], poolName: 'POOL D', gold: 'can', ko: ['aus', 'nzl', 'jpn', 'tha', 'fra', 'ned', 'swe', 'esp'], story: 'Defend the title: Team USA won Men\'s Foam gold in 2024, and the men\'s title in 2015 and 2019.' },
  wf: { id: 'wf', name: 'WOMEN\'S FOAM', fmt: 'foam', mixed: false, gender: 'f', backIn: 1, pool: ['usa', 'arg', 'mex', 'aut', 'tpe', 'irl'], poolName: 'POOL A', gold: 'can', ko: ['aus', 'nzl', 'jpn', 'tha', 'fra', 'ned', 'swe', 'esp'], story: 'Canada is going for a Women\'s Foam three-peat. Team USA took silver in 2024.' },
  mf: { id: 'mf', name: 'MIXED FOAM', fmt: 'foam', mixed: true, pool: ['usa', 'civ', 'mex', 'eng', 'ger', 'wal'], poolName: 'POOL C', gold: 'can', ko: ['aus', 'nzl', 'jpn', 'tha', 'fra', 'ned', 'swe', 'esp'], story: 'Canada has won every Mixed Foam title (2022, 2024). Team USA: bronze, then silver. Gold is next.' },
  xc: { id: 'xc', name: 'MEN\'S CLOTH', fmt: 'cloth', mixed: false, gender: 'm', pool: ['usa', 'hun', 'cze', 'ger', 'sui', 'lux'], poolName: 'POOL B', gold: 'aut', ko: ['aus', 'fra', 'ned', 'swe', 'esp', 'ita', 'jpn', 'tha'], story: 'Rematch: Austria beat Team USA in the 2024 Men\'s Cloth final.' },
  wcl: { id: 'wcl', name: 'WOMEN\'S CLOTH', fmt: 'cloth', mixed: false, gender: 'f', pool: ['usa', 'arg', 'ita', 'mex', 'esp', 'rsa'], poolName: 'POOL B', gold: 'aut', ko: ['aus', 'fra', 'ned', 'swe', 'esp', 'ita', 'jpn', 'tha'], story: 'Austria swept all three 2024 Cloth golds, Women\'s Cloth included.' },
  mc: { id: 'mc', name: 'MIXED CLOTH', fmt: 'cloth', mixed: true, pool: ['usa', 'arg', 'can', 'sco', 'ger'], poolName: 'POOL D', gold: 'aut', ko: ['aus', 'fra', 'ned', 'swe', 'esp', 'ita', 'jpn', 'tha'], story: 'Austria has won every Mixed Cloth title (2022, 2024). Team USA took bronze in 2022.' },
};
// strength-only lines, each from the research (no invented weaknesses, ever). Nations with no sourced result get a true, neutral line.
const WC_FACT = {
  usa: { mf: '2024 silver medalists in Mixed Foam.', wf: '2024 silver medalists in Women\'s Foam. Four all-time Women\'s Foam titles.', mc: '2022 bronze medalists in Mixed Cloth.', xc: '2024 silver medalists in Men\'s Cloth, beaten by Austria in the final. 2022 bronze.', xf: 'Defending world champions: Men\'s Foam gold in 2024.' },
  can: { mf: 'Defending world champions: 2024 Mixed Foam gold.', wf: 'Defending world champions: 2024 Women\'s Foam gold, and going for a three-peat.', mc: 'In Team USA\'s Mixed Cloth pool. Canada won 2024 Mixed Foam and Women\'s Foam gold.', xf: 'A WDBF historical favorite in Foam. Canada won 2024 Mixed Foam and Women\'s Foam gold.' },
  aut: { mc: 'Defending world champions: Austria won all three Cloth golds at Graz 2024.', xc: 'Defending world champions: Austria beat Team USA in the 2024 Men\'s Cloth final.', wcl: 'Defending world champions: Austria won all three Cloth golds at Graz 2024.', xf: 'In Team USA\'s Men\'s Foam pool. Austria swept the 2024 Cloth golds.', wf: 'In Team USA\'s Women\'s Foam pool. Austria swept the 2024 Cloth golds.' },
  aus: { mc: 'A WDBF historical favorite in Cloth.', all: 'Hosted Worlds in Melbourne, 2016.' },
  // WDBF history page and news (RESEARCH.md s8, s10), for nations that had only the generic line
  eng: { all: '2024 Worlds: Mixed Cloth silver, Women\'s Cloth bronze. Topped the 2025 European Championships medal table.' },
  mex: { all: 'Three golds at the Panamerican Championships; hosted Worlds in 2019.' },
  arg: { all: 'Three golds at the Panamerican Championships; Worlds debut in LA, 2018.' },
  cze: { xc: '5th in Men\'s Cloth at Graz 2024.' },
  civ: { all: 'Swept all six golds at the 4th African Championships.' },
  ita: { all: 'First European title: 2025 Mixed Foam.' },
  esp: { all: 'Hosts the 2027 European Championships.' },
  lux: { all: 'Made its European Championships debut in 2025.' },
  tha: { all: 'The host nation. Bangkok, December 7 to 12.' },
};
// a line written from Team USA's side ("In Team USA's ... pool.") is dropped when the player plays another nation; the rest is nation-level fact
function wcFact(id, div) { const f = WC_FACT[id]; let s = f ? (f[div] || f.all || null) : null; if (s && ME() !== 'usa') s = s.replace(/In Team USA's [^.]*\.\s*/g, '').trim() || null; return s; }
function wcLine(id, div, inPool) { return wcFact(id, div) || (id === ME() ? 'In the 2026 field: 155 teams across six divisions (Dodgeball Hub).' : (inPool ? `In ${wcNice(ME())}'s pool in Bangkok.` : 'In the 2026 field: 155 teams across six divisions (Dodgeball Hub).')); }
// ---- play as any nation (Gordon 12/6: a "Playing as" chip, 2 taps, USA by default; the choice is saved per division on this device)
// the 2024 champion of each division (WC_HIST, Graz 2024): the gold medal match is against them, or, when the player IS the champion, a title defense
const WC_DIVNICE = { xf: 'Men\'s Foam', wf: 'Women\'s Foam', mf: 'Mixed Foam', xc: 'Men\'s Cloth', wcl: 'Women\'s Cloth', mc: 'Mixed Cloth' };
const WC_CHAMP24 = { xf: 'usa', wf: 'can', mf: 'can', xc: 'aut', wcl: 'aut', mc: 'aut' };
// the division storyline for a nation other than Team USA: champion-level facts only (WC_HIST), never an invented stat
const WC_STORY = {
  xf: 'The United States is the defending Men\'s Foam champion (Graz 2024).', wf: 'Canada is going for a Women\'s Foam three-peat.',
  mf: 'Canada has won every Mixed Foam title (2022, 2024).', xc: 'Austria is the defending Men\'s Cloth champion (Graz 2024).',
  wcl: 'Austria swept all three 2024 Cloth golds, Women\'s Cloth included.', mc: 'Austria has won every Mixed Cloth title (2022, 2024).' };
function wcField(div) { const P = WC_ALL && WC_ALL.pools[div]; if (!P) return WC_DIVS[div].pool.slice(); const o = []; for (const k of Object.keys(P).sort()) for (const id of P[k]) if (WC_NAT[id] && !o.includes(id)) o.push(id); return o; }
function wcPoolOf(div, nat) {
  // the nation's real pool: { name: 'POOL B', ids: [nat, then its opponents in real match order] }
  const P = WC_ALL && WC_ALL.pools[div]; if (!P) return nat === 'usa' ? { name: WC_DIVS[div].poolName, ids: WC_DIVS[div].pool.slice() } : null;
  const k = Object.keys(P).find(k => P[k].includes(nat)); if (!k) return null;
  const order = wcMatches(nat, div).map(m => m.opp), rest = P[k].filter(id => id !== nat && WC_NAT[id]);
  rest.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  return { name: 'POOL ' + k, ids: [nat].concat(rest) };
}
function wcDiv(div, nat) {
  // the division as the player sees it: their nation's pool, the gold match opponent, the storyline
  const B = WC_DIVS[div]; nat = nat || 'usa'; if (!B) return null;
  const P = wcPoolOf(div, nat) || wcPoolOf(div, 'usa'), champ = WC_CHAMP24[div], holder = nat === champ;
  let gold = champ;
  if (holder) { const R = WC_RANK[div] || {}, f = wcField(div); gold = nat === 'usa' ? B.gold : (Object.keys(R).filter(id => id !== nat && f.includes(id)).sort((a, b) => R[a] - R[b])[0] || f.find(id => id !== nat)); }
  const story = nat === 'usa' ? B.story : (holder ? `Defend the title: ${wcNice(nat)} won ${WC_DIVNICE[div]} gold at Graz 2024.` : WC_STORY[div]);
  return Object.assign({}, B, { nat, pool: P.ids, poolName: P.name, gold, holder: holder ? nat : null, story });
}
const WC_NAT_KEY = 'fbg-wc-nation-v1';
function wcNatAll() { try { const v = JSON.parse(localStorage.getItem(WC_NAT_KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } }
function wcNatFor(div) { const id = wcNatAll()[div]; return id && WC_NAT[id] && wcField(div).includes(id) ? id : 'usa'; }
function wcNatSet(div, id) { try { const v = wcNatAll(); v[div] = id; localStorage.setItem(WC_NAT_KEY, JSON.stringify(v)); } catch (e) { } }
// a painted flag (wcFlagPaint) as an SVG <image> filling x, y, w, h; cached per nation and size. '' when no canvas (bands fall back).
const WC_FLAG_URL = {};
function wcFlagImg(id, x, y, w, h) {
  const key = id + ':' + w + 'x' + h; let u = WC_FLAG_URL[key];
  if (u === undefined) { u = ''; try { if (typeof document !== 'undefined' && (WC_NAT[id] || WCF_FULL[id])) { const c = document.createElement('canvas'); c.width = Math.round(w * 4); c.height = Math.round(h * 4); const g = c.getContext('2d'); if (g) { wcFlagPaint(g, id, c.width, c.height); u = c.toDataURL('image/png'); } } } catch (e) { u = ''; } WC_FLAG_URL[key] = u; }
  return u ? `<image href="${u}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none"/>` : '';
}
// a small flag tile (the crowd's stripes-only shapes, WCC.flags; kit-color bands for a nation with none). No emblems, no text.
function wcFlagSVG(id) {
  const F = typeof WCC !== 'undefined' && WCC.flags[id], k = (WC_NAT[id] || WC_NAT.usa).colors, r = (c, x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  let b = wcFlagImg(id, 0, 0, 30, 20);
  if (b) { /* the shared canvas painter (wcFlagPaint), same as the arena banners */ }
  else if (!F) b = r(k[0], 0, 0, 30, 20) + r(k[1], 0, 0, 13, 9);   // no stripes-only flag (AUS, NZL, RSA, N. Ireland): a field and a plain canton, never bands that read as another nation
  else { const [m, a, c, d] = F;
    if (m === 0) b = r(a, 0, 0, 10, 20) + r(c, 10, 0, 10, 20) + r(d, 20, 0, 10, 20);
    else if (m === 1) b = r(a, 0, 0, 30, 7) + r(c, 0, 7, 30, 6) + r(d, 0, 13, 30, 7);
    else if (m === 2) b = r(a, 0, 0, 30, 20) + r(c, 0, 5, 30, 10);
    else if (m === 3) b = r(a, 0, 0, 30, 20) + r(c, 0, 3.33, 30, 13.33) + r(d, 0, 6.67, 30, 6.67);
    else if (m === 4) b = r(a, 0, 0, 30, 10) + r(c, 0, 10, 30, 10);
    else if (m === 5) b = r(a, 0, 0, 30, 20);
    else if (m === 6) b = r(a, 0, 0, 30, 20) + `<circle cx="15" cy="10" r="6" fill="${c}"/>`;
    else if (m === 7) b = r(a, 0, 0, 30, 20) + r(c, 12, 0, 6, 20) + r(c, 0, 7.2, 30, 5.6);
    else if (m === 8) b = r(a, 0, 0, 30, 20) + r(c, 8.4, 0, 4.8, 20) + r(c, 0, 7.6, 30, 4.8);
    else if (m === 9) b = r(a, 0, 0, 30, 20) + `<path d="M0 0L30 20M30 0L0 20" stroke="${c}" stroke-width="4"/>`;
    else if (m === 10) { for (let i = 0; i < 7; i++) b += r(i % 2 ? c : a, 0, i * 20 / 7, 30, 20 / 7 + 0.1); b += r(d, 0, 0, 12, 80 / 7); }
    else if (m === 11) b = r(a, 0, 0, 30, 20) + r(c, 0, 0, 15, 10);
    else b = r(a, 0, 0, 30, 10) + r(c, 0, 10, 30, 10) + `<path d="M0 0L13.5 10L0 20z" fill="${d}"/>`; }
  return `<svg class="fbg-wc-flag" viewBox="0 0 30 20" aria-hidden="true" preserveAspectRatio="none">${b}<rect x=".5" y=".5" width="29" height="19" fill="none" stroke="rgba(0,0,0,.35)"/></svg>`;
}
// game roles come from the WDBF rules themselves (US-ROSTERS.md section 6), never from any real athlete
const WC_ROLES = [
  { role: 'CAPTAIN', s: { catch: 0.84, comp: 0.86, aware: 0.8 } },
  { role: 'POWER ARM', s: { power: 0.9, acc: 0.74 } },
  { role: 'CATCHER', s: { catch: 0.88, aware: 0.78 } },
  { role: 'RUSHER', s: { foot: 0.9 } },
  { role: 'BLOCKER', s: { comp: 0.86, aware: 0.8 } },
  { role: 'CLOSER', s: { acc: 0.88, comp: 0.82 } },
];
// Team mixes (Gordon 12/6): each nation's game side is one seeded mix of roles plus a small rating tilt, so sides play differently.
// These are game characterizations only: no text anywhere says a real national team plays this way. Slot 0 is always the CAPTAIN;
// slots 1 and 5 are always throwing roles, so the Mixed rule below (2+ non-male players in throwing roles) still holds.
const WC_MIXES = [
  { id: 'balanced', roles: ['POWER ARM', 'CATCHER', 'RUSHER', 'BLOCKER', 'CLOSER'], tilt: {}, rush: 3, hold: 1, catch: 1, volley: 1, focus: 0.5 },
  { id: 'blitz', roles: ['POWER ARM', 'RUSHER', 'RUSHER', 'POWER ARM', 'CLOSER'], tilt: { foot: 0.03, power: 0.03, catch: -0.04 }, rush: 4, hold: 0.6, catch: 0.6, volley: 1.4, focus: 0.8 },
  { id: 'wall', roles: ['POWER ARM', 'CATCHER', 'CATCHER', 'BLOCKER', 'CLOSER'], tilt: { catch: 0.04, comp: 0.02, power: -0.04 }, rush: 2, hold: 1.4, catch: 1.45, volley: 0.7, focus: 0.3 },
  { id: 'arms', roles: ['POWER ARM', 'POWER ARM', 'RUSHER', 'CATCHER', 'CLOSER'], tilt: { power: 0.04, acc: 0.02, aware: -0.04 }, rush: 3, hold: 0.8, catch: 0.8, volley: 1.3, focus: 0.9 },
  { id: 'hands', roles: ['CLOSER', 'CATCHER', 'CATCHER', 'RUSHER', 'POWER ARM'], tilt: { catch: 0.03, aware: 0.03, foot: -0.04 }, rush: 2, hold: 1.45, catch: 1.6, volley: 0.6, focus: 0.2 },
  { id: 'speed', roles: ['POWER ARM', 'RUSHER', 'RUSHER', 'RUSHER', 'CLOSER'], tilt: { foot: 0.05, acc: -0.03, comp: -0.02 }, rush: 4, hold: 0.75, catch: 0.7, volley: 1.2, focus: 0.6 },
];
function wcRole(a) { return WC.on && a && a.def ? a.def.role || null : null; }
function wcMix(id) { return id === 'usa' ? WC_MIXES[0] : WC_MIXES[Math.floor(hash01(id + ':mix') * WC_MIXES.length) % WC_MIXES.length]; }
// coed (feedback_dodgeball_is_coed; USA Dodgeball Worlds FAQ: Mixed is a 3/3 male/female-identifying split on court): every Mixed team is 3 and 3, at least 2 of the non-male players in power roles (captain, power arm, closer). The game has no injury subs, so the 3/3 holds every set.
const WC_COED = [[0, 1, 2], [1, 5, 3], [0, 5, 4], [0, 1, 3]];
const WC_SKIN = ['#f3d2b8', '#e9b997', '#e3ad88', '#d6a07a', '#c68a62', '#b07a52', '#8a5a3c', '#6a4029', '#5a3826', '#43291b'];
const WC_HAIR = ['#141010', '#1b1210', '#2a1a10', '#3b2418', '#5a3a22', '#7a4a24', '#a8742f', '#d9b06a', '#8c8c8c', '#b5442a'];
const WC_HS = ['pony', 'short', 'crop', 'curly', 'fade', 'spiky', 'long', 'locs', 'afro', 'bun', 'cap', 'mohawk'];   // legacy (unweighted) list
// Gordon 12/6: hair weighted by the g field so a women's team and a men's team read apart at phone size. Overlap on purpose, no strict rule.
const WC_HS_W = {
  f: [['pony', 6], ['highbun', 3], ['braids', 3], ['curly', 2.5], ['long', 3], ['bun', 2.5], ['afro', 1], ['locs', 0.8], ['pixie', 0.5]],   // wc31: no caps, and every style carries volume
  m: [['crop', 5], ['fade', 5], ['short', 2], ['spiky', 1], ['curly', 1], ['afro', 0.5], ['locs', 0.4], ['mohawk', 0.5], ['long', 0.25], ['bun', 0.25]],   // wc31: short silhouettes, caps and headbands varied
};
function wcPickHS(g, u) { const L = WC_HS_W[g === 'f' ? 'f' : 'm'], tot = L.reduce((t, x) => t + x[1], 0); let r = u * tot; for (const [hs, w] of L) { if ((r -= w) < 0) return hs; } return L[0][0]; }
const FEM_SHOW = new Set(['pony', 'highbun', 'braids', 'curly', 'long', 'bun', 'afro', 'locs']);   // women's styles that show without a headband
function wcTeam(id, div) {
  // a nation in the engine's weekend-team shape: 5 players plus a captain (6 on court, WDBF), a flag-color kit, a crest of color bands
  const N = WC_NAT[id], D = WC_DIVS[div], H = (k) => hash01(id + ':' + div + ':' + k);
  const coed = WC_COED[Math.floor(H('coed') * WC_COED.length) % WC_COED.length];
  const nums = []; for (let k = 0; nums.length < 6 && k < 200; k++) { const n = String(1 + Math.floor(H('n' + k) * 33)); if (!nums.includes(n)) nums.push(n); }
  const mix = wcMix(id), slots = ['CAPTAIN'].concat(mix.roles);
  const ppl = slots.map((role, i) => { const R = WC_ROLES.find(r => r.role === role);
    const g = D.mixed ? (coed.includes(i) ? 'f' : 'm') : (D.gender || 'f');
    const look = { g, hs: wcPickHS(g, H('hs' + i)), band: g === 'f' ? H('bd' + i) < 0.07 : H('bd' + i) < 0.7, vol: g === 'f' ? 1.4 : 1, gx: 1,   // wc31: women's hair volume up, headbands rare; gx strengthens the shoulder-to-hip cut (World Champions only; Sin City looks stay as they are)
      hc: WC_HAIR[Math.floor(H('hc' + i) * WC_HAIR.length)], skin: WC_SKIN[Math.floor(H('sk' + i) * WC_SKIN.length)],   // wc-faces: these two had slipped into the comment above, so every World Champions player rendered one skin tone
      ht: +(0.93 + H('ht' + i) * 0.14).toFixed(2), bw: +((g === 'f' ? 0.88 : 0.96) + H('bw' + i) * 0.26).toFixed(2) };   // eye color: eyeFor() at build, seeded by the player key
    return { key: N.code + ' ' + nums[i], num: nums[i], skin: look.skin, build: look.bw, shots: [['hook', 'hop'], ['comet', 'moon'], ['hook', 'moon'], ['comet', 'hop'], ['hook', 'hop'], ['comet', 'moon']][i], look, role: R.role };
  });
  const band = N.colors.slice(0, 3);
  const crest = `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><clipPath id="wcc-${id}"><path d="M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z"/></clipPath></defs><g clip-path="url(#wcc-${id})">${wcFlagImg(id, 6, 6, 36, 38) || `<rect x="0" y="0" width="48" height="16" fill="${band[0]}"/><rect x="0" y="16" width="48" height="14" fill="${band[1]}"/><rect x="0" y="30" width="48" height="18" fill="${band[2]}"/>`}</g><path d="M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z" fill="none" stroke="${N.dark}" stroke-width="3"/></svg>`;
  return { id, nat: true, name: N.name, short: N.short, code: N.code, colors: N.colors, sig: N.sig, dark: N.dark, shape: 'ball', crest,
    emblem: '<circle cx="24" cy="25" r="13" fill="#fff"/>', who: '', scout: '', weak: { stat: 'none', text: '' }, ab: [], signs: ['GO ' + N.short + '!', N.code, 'CATCH = BACK IN'], taunt: '',
    w: { patience: 0.35 + H('pa') * 0.4, push: 0.35 + H('pu') * 0.4, fake: 0.2 + H('fk') * 0.4, flank: 0.3 + H('fl') * 0.4, calls: 0.3 + H('ca') * 0.4, lastBall: 0.8, multi: 0.2 + H('mu') * 0.4, catchFirst: 0.3 + H('cf') * 0.5, aimLow: 0.4 + H('al') * 0.3 },
    boss: Object.assign({}, ppl[0], { stage: 'CAPTAIN ' + ppl[0].num }), players: ppl.slice(1), mix: mix.id, tilt: mix.tilt };
}
// the home side: the player's nation (Team USA by default), numbers only, roles from the rules; coed in Mixed, one gender in Men's or Women's
function wcHomeDefs(div, nat) { const t = wcTeam(nat || 'usa', div); return [t.boss].concat(t.players).map(p => Object.assign({}, p, { label: p.key })); }
const WC_KEY = 'fbg-worlds-v1';
function wcLoad() {
  // a saved run; runs from before play-as-any-nation are Team USA's (their results were kept under .usa)
  try { const v = JSON.parse(localStorage.getItem(WC_KEY) || 'null'); if (!(v && v.v === 1 && WC_DIVS[v.div])) return null;
    if (!v.nat || !WC_NAT[v.nat]) v.nat = 'usa'; if (!v.me) v.me = v.usa || []; delete v.usa; return v; } catch (e) { return null; } }
function wcSave(t) { try { if (t) localStorage.setItem(WC_KEY, JSON.stringify(t)); else localStorage.removeItem(WC_KEY); } catch (e) { } }
// tier ratings: the defending champions sit at the top; a WDBF historical favorite next; the rest of the field together. Hidden, like every rating.
const WC_TIER = { field: 0.56, fav: 0.62, champ: 0.68 };
function wcTier(id, div) { if (WC_DIVS[div].gold === id) return 'champ'; return (id === 'aus' && WC_DIVS[div].fmt === 'cloth') ? 'fav' : 'field'; }
// WDBF world rankings by division, December 2025 (worlddodgeballfederation.com/global-rankings; RESEARCH.md s10). Only the places on record;
// nations not listed play at the field level. Rank 1 maps to the champion tier (0.68), rank 20 to the field (0.56), lower ranks a little under.
const WC_RANK = {
  xf: { aus: 2, can: 5, mex: 6, ita: 7, nzl: 8, eng: 9, arg: 10 },
  wf: { aus: 2, can: 4, mex: 5 },
  mf: { can: 1, aus: 3, ita: 5, aut: 7 },
  xc: { aut: 1, eng: 3, ita: 5, cze: 10, sui: 14, hun: 19, lux: 44 },
  wcl: { aut: 1, ita: 2, eng: 3, fra: 4 },
  mc: { aut: 1, eng: 2, swe: 3 },
};
function wcRankPower(id, div) { const r = (WC_RANK[div] || {})[id]; if (!r) return null; return r <= 20 ? 0.56 + 0.12 * (20 - r) / 19 : 0.56 - 0.03 * Math.min(1, (r - 20) / 30); }
// the AI level of an opponent, relative to the player's nation by WDBF rank: Team USA (0.66) sees each opponent at its own power, as before;
// a lower-ranked nation finds the same opponent harder, a higher-ranked one easier (clamped, so no match is out of reach)
function wcOppLevel(opp, div, me) { return 0.66 + Math.max(-0.14, Math.min(0.14, wcPower(opp, div) - wcPower(me || 'usa', div))); }
function wcPower(id, div) {
  if (id === 'usa') return 0.66;
  const tier = WC_TIER[wcTier(id, div)], rk = wcRankPower(id, div);
  return (rk == null ? tier : (WC_DIVS[div].gold === id ? Math.max(tier, rk) : rk)) + (hash01(id + div + 'p') - 0.5) * (rk == null ? 0.06 : 0.02);
}
// World Champions 3D medal and podium (assets-v2, Blender GLBs, about 145 KB each), fetched only when a medal ceremony starts.
// three.js r159 core has no GLTFLoader, and these files are simple (no textures, packed buffers, one node), so a 40-line reader does it.
const WC_GLB = {};
function wcGLB(url) {
  if (!WC_GLB[url]) WC_GLB[url] = fetch(url).then(r => { if (!r.ok) throw new Error('glb ' + r.status); return r.arrayBuffer(); }).then(wcParseGLB);
  return WC_GLB[url];
}
function wcParseGLB(ab) {
  const dv = new DataView(ab); if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('not a glb');
  let off = 12, json = null, bin = null;
  while (off + 8 <= ab.byteLength) { const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), chunk = ab.slice(off + 8, off + 8 + len);
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(chunk)); else if (type === 0x004E4942) bin = chunk; off += 8 + len; }
  const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const acc = (i) => { const a = json.accessors[i], bv = json.bufferViews[a.bufferView]; return new T[a.componentType](bin, (bv.byteOffset || 0) + (a.byteOffset || 0), a.count * N[a.type]); };
  const mats = (json.materials || []).map(m => { const pb = m.pbrMetallicRoughness || {}, c = pb.baseColorFactor || [1, 1, 1, 1];
    return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(c[0], c[1], c[2]), metalness: pb.metallicFactor == null ? 1 : pb.metallicFactor, roughness: pb.roughnessFactor == null ? 1 : pb.roughnessFactor, side: THREE.DoubleSide }); });
  const root = new THREE.Group();
  for (const nd of json.nodes || []) {
    const g = new THREE.Group(); if (nd.translation) g.position.fromArray(nd.translation); if (nd.rotation) g.quaternion.fromArray(nd.rotation); if (nd.scale) g.scale.fromArray(nd.scale);
    if (nd.mesh != null) for (const pr of json.meshes[nd.mesh].primitives) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(acc(pr.attributes.POSITION), 3));
      if (pr.attributes.NORMAL != null) geo.setAttribute('normal', new THREE.BufferAttribute(acc(pr.attributes.NORMAL), 3)); else geo.computeVertexNormals();
      if (pr.indices != null) geo.setIndex(new THREE.BufferAttribute(acc(pr.indices), 1));
      g.add(new THREE.Mesh(geo, mats[pr.material] || new THREE.MeshStandardMaterial()));
    }
    root.add(g);
  }
  return root;
}
function wcStage(canvas) {
  // a small renderer for one ceremony piece, with a warm studio environment so the metals read (built once per stage, disposed with it)
  const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true }); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
  const env = new THREE.Scene(), sg = new THREE.SphereGeometry(10, 32, 16), col = [], P = sg.attributes.position;
  for (let i = 0; i < P.count; i++) { const y = P.getY(i) / 10, c = new THREE.Color().setHSL(0.1, 0.35, 0.08 + 0.5 * Math.max(0, y)); col.push(c.r, c.g, c.b); }
  sg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); env.add(new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const panel = (x, y, z, w, h, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
  panel(0, 6, 7, 8, 3, 5); panel(-7, 3, 3, 3, 5, 3); panel(7, 2, -1, 3, 5, 2.2);
  const pm = new THREE.PMREMGenerator(r), envTex = pm.fromScene(env, 0.02).texture; pm.dispose(); env.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  const scene = new THREE.Scene(); scene.environment = envTex;
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 5, 6); scene.add(key, new THREE.AmbientLight(0xffffff, 0.25));
  return { r, scene, envTex, dispose() { scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); envTex.dispose(); r.dispose(); } };
}
// World Champions kits (~/work/worlds-dodgeball-20261205/JERSEYS.md s2). USA (IMG_5565 via main) and Canada (VC Dodgeball 2026 Dark/Light) are SOURCED;
// every other nation is DERIVED from its flag and long-standing sporting colors (a design choice, not a fact). Numbers only, no logos, no stars.
// Fields: base | sleeve | trim | accent | num | outline | shorts | pattern | away base | away num | away shorts
const WC_KITS = {
  usa: '#FFFFFF|#7A1F2B|#0A2240|#B31942|#0A2240|#FFFFFF|#7A1F2B|plain|#0A2240|#FFFFFF|#0A2240',
  can: '#161616|#161616|#F1E9D2|#B3202A|#F1E9D2|#161616|#161616|band|#F1E9D2|#161616|#F1E9D2',
  aut: '#E4002B|#E4002B|#FFFFFF|#FFFFFF|#FFFFFF|#8A0018|#141414|plain|#FFFFFF|#E4002B|#E4002B',   // source: 'photo 2024' (JERSEYS.md s8): red, black shorts, white numbers, no hoop; away white
  mex: '#006847|#006847|#FFFFFF|#CE1126|#FFFFFF|#003D29|#CE1126|sash|#FFFFFF|#141414|#141414',   // source: 'photo 2024' (JERSEYS.md s8): green, red shorts; away white, black numbers and shorts
  civ: '#F77F00|#F77F00|#009E60|#FFFFFF|#FFFFFF|#7A3E00|#FFFFFF|chevron|#FFFFFF|#F77F00|#009E60',
  eng: '#FFFFFF|#CE1124|#CE1124|#CE1124|#0B1F4B|#FFFFFF|#0B1F4B|plain|#CE1124|#FFFFFF|#141414',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): Foam home white with red sleeves and trim (Cloth home in WC_KITS_FMT); away red with black shorts
  ger: '#FFFFFF|#FFFFFF|#141414|#DD0000|#141414|#FFFFFF|#141414|band|#141414|#FFCE00|#141414',
  wal: '#C8102E|#C8102E|#FFFFFF|#00AD36|#FFFFFF|#6A0018|#FFFFFF|plain|#FFFFFF|#C8102E|#00AD36',
  arg: '#FFFFFF|#FFFFFF|#75AADB|#75AADB|#0A2240|#75AADB|#0A2240|plain|#75AADB|#0A2240|#0A2240',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): home white with light-blue trim; sky blue away (worn vs USA white)
  sco: '#0B1F4B|#0B1F4B|#FFFFFF|#005EB8|#FFFFFF|#050E26|#FFFFFF|sash|#FFFFFF|#0B1F4B|#0B1F4B',
  tpe: '#0B3D91|#0B3D91|#FFFFFF|#E30A17|#FFFFFF|#06204D|#FFFFFF|plain|#FFFFFF|#0B3D91|#0B3D91',
  irl: '#169B62|#169B62|#FFFFFF|#FF883E|#FFFFFF|#0A4A2E|#FFFFFF|plain|#FFFFFF|#169B62|#169B62|#FF883E',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): green home; away white with green numbers and shorts, orange accents
  aus: '#F2A900|#F2A900|#00843D|#00843D|#141414|#FFFFFF|#141414|plain|#00843D|#F2A900|#00843D',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): gold with black shorts; green is the away
  nzl: '#111111|#111111|#CC142B|#CC142B|#FFFFFF|#000000|#111111|plain|#FFFFFF|#111111|#111111',   // source: 'photo 2024' (JERSEYS.md s8): black with red trim
  jpn: '#1B3F8B|#1B3F8B|#FFFFFF|#BC002D|#FFFFFF|#0D2050|#FFFFFF|plain|#FFFFFF|#1B3F8B|#1B3F8B',
  tha: '#1E3A8A|#1E3A8A|#A51931|#FFFFFF|#FFFFFF|#0F1D45|#1E3A8A|band|#FFFFFF|#A51931|#1E3A8A',
  fra: '#002395|#002395|#ED2939|#ED2939|#FFFFFF|#001150|#002395|panels|#FFFFFF|#002395|#002395',   // source: 'photo 2024' (JERSEYS.md s8): navy with red side panels, white numbers
  ned: '#FF7F00|#FF7F00|#21468B|#FFFFFF|#21468B|#FFFFFF|#21468B|plain|#21468B|#FF7F00|#21468B',
  swe: '#141414|#141414|#FECC00|#FECC00|#FECC00|#000000|#FECC00|plain|#FECC00|#006AA7|#006AA7',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): black with yellow numbers and shorts; the yellow kit is the away
  esp: '#F1BF00|#C60B1E|#C60B1E|#C60B1E|#C60B1E|#FFFFFF|#C60B1E|plain|#C60B1E|#F1BF00|#C60B1E',   // source: 'photo 2024' (JERSEYS.md s8): yellow, red sleeves and shorts; away red
  ita: '#2F86D6|#2F86D6|#FFFFFF|#009246|#FFFFFF|#003A66|#FFFFFF|band|#FFFFFF|#2F86D6|#2F86D6',   // source: 'photo 2024' (JERSEYS.md s8 pass 2): azzurri, a touch lighter
  hun: '#CE2939|#CE2939|#FFFFFF|#477050|#FFFFFF|#5A0F18|#FFFFFF|hoop|#FFFFFF|#CE2939|#477050',
  cze: '#D7141A|#D7141A|#FFFFFF|#11457E|#FFFFFF|#6A0A0D|#11457E|chevron|#FFFFFF|#11457E|#11457E',
  sui: '#DA291C|#DA291C|#FFFFFF|#FFFFFF|#FFFFFF|#6A0E08|#FFFFFF|plain|#FFFFFF|#DA291C|#DA291C',
  ven: '#7A1F2B|#7A1F2B|#FFCC00|#00247D|#FFFFFF|#3A0A12|#7A1F2B|plain|#FFFFFF|#7A1F2B|#7A1F2B',
  ksa: '#FFFFFF|#FFFFFF|#006C35|#006C35|#006C35|#FFFFFF|#006C35|plain|#006C35|#FFFFFF|#006C35',
  rsa: '#007749|#FFB81C|#FFB81C|#FFFFFF|#FFB81C|#003D26|#007749|plain|#FFB81C|#007749|#007749',
  lux: '#00A1DE|#00A1DE|#EF3340|#FFFFFF|#FFFFFF|#00445F|#FFFFFF|plain|#FFFFFF|#EF3340|#00A1DE',
  // the rest of the 2026 field, DERIVED from each flag (12/6, play as any nation)
  npl: '#DC143C|#DC143C|#003893|#FFFFFF|#FFFFFF|#5A0818|#003893|plain|#FFFFFF|#DC143C|#003893',
  hkg: '#1E5BC6|#1E5BC6|#FFFFFF|#FFFFFF|#FFFFFF|#0E2E66|#1E5BC6|plain|#FFFFFF|#1E5BC6|#1E5BC6',   // source: 'photo 2024' (JERSEYS.md s8): royal blue, white numbers; away white
  sgp: '#EF3340|#EF3340|#FFFFFF|#FFFFFF|#FFFFFF|#6A0A12|#FFFFFF|band|#FFFFFF|#EF3340|#EF3340',
  mas: '#010066|#010066|#FFCC00|#CC0001|#FFCC00|#000033|#010066|stripes|#FFCC00|#010066|#010066',
  bru: '#F7E017|#F7E017|#141414|#FFFFFF|#141414|#FFFFFF|#141414|sash|#141414|#F7E017|#141414',
  egy: '#CE1126|#CE1126|#FFFFFF|#141414|#FFFFFF|#5A0810|#141414|band|#FFFFFF|#CE1126|#141414',
  pur: '#0050F0|#0050F0|#FFFFFF|#ED0000|#FFFFFF|#00287A|#FFFFFF|stripes|#FFFFFF|#ED0000|#ED0000',
  ind: '#000080|#000080|#FF9933|#138808|#FFFFFF|#000040|#000080|band|#FF9933|#000080|#FFFFFF',
  col: '#FCD116|#FCD116|#003893|#CE1126|#003893|#FFFFFF|#003893|plain|#003893|#FCD116|#CE1126',
  pak: '#01411C|#01411C|#FFFFFF|#FFFFFF|#FFFFFF|#01290F|#FFFFFF|plain|#FFFFFF|#01411C|#01411C',
  bfa: '#009E49|#009E49|#EF2B2D|#FCD116|#FFFFFF|#004a22|#EF2B2D|band|#EF2B2D|#FFFFFF|#009E49',
  pol: '#FFFFFF|#FFFFFF|#DC143C|#DC143C|#DC143C|#FFFFFF|#DC143C|band|#DC143C|#FFFFFF|#FFFFFF',
  bel: '#C8102E|#C8102E|#FDDA24|#141414|#FDDA24|#5A0812|#141414|band|#141414|#FDDA24|#141414',
  nir: '#141414|#141414|#0B6B3A|#0B6B3A|#FFFFFF|#000000|#141414|plain|#FFFFFF|#0B6B3A|#141414',   // source: 'photo 2024' (JERSEYS.md s8): black with dark green
  por: '#C8102E|#C8102E|#006600|#FFE000|#FFFFFF|#5A0812|#006600|band|#FFFFFF|#C8102E|#006600',
};
// a home kit that differs by format (photo 2024): England plays Cloth in red with black shorts (away white)
const WC_KITS_FMT = { eng: { cloth: '#CE1124|#CE1124|#FFFFFF|#FFFFFF|#FFFFFF|#6A0010|#141414|plain|#FFFFFF|#CE1124|#141414' } };   // source: 'photo 2024' (JERSEYS.md s8 pass 2)
// pattern color: the band/hoop/stripes/sash/chevron paint (JERSEYS.md s2 notes): Germany and Italy and Thailand get a thin flag band, the rest use trim
const WC_PAT = { egy: ['#FFFFFF', '#141414'], ind: ['#FF9933', '#FFFFFF', '#138808'], bel: ['#141414', '#FDDA24', '#C8102E'], bfa: ['#EF2B2D', '#FCD116'], ger: ['#141414', '#DD0000', '#FFCE00'], ita: ['#009246', '#FFFFFF', '#CE2B37'], tha: ['#A51931', '#FFFFFF', '#A51931'], hun: ['#FFFFFF', '#477050'], mex: ['#CE1126', '#FFFFFF'], sco: ['#FFFFFF'], cze: ['#11457E'], civ: ['#009E60'], arg: ['#FFFFFF'], can: ['#F1E9D2', '#B3202A'], aut: ['#FFFFFF'] };
function wcKit(id, which) {
  // which: 'home' (default), 'away', or 'playoff' (Team USA's navy knockout kit, his Primary / Playoff system)
  const N = WC_NAT[id] || WC_NAT.usa, fc = N.colors, r = ((WC.fmt && WC_KITS_FMT[id] && WC_KITS_FMT[id][WC.fmt]) || WC_KITS[id] || (WC_NAT[id] ? [fc[0], fc[0], fc[1], fc[2], fc[1], fc[3], fc[1], 'plain', fc[1], fc[0], fc[0]].join('|') : WC_KITS.usa)).split('|');   // a nation with no kit row: flag-derived
  let k;
  if (which === 'away' || which === 'playoff') { const b = r[7] ? r[8] : r[0], n = r[9], sh = r[10]; k = { base: b, sleeve: b, trim: n, accent: r[11] || (id === 'usa' ? '#B31942' : n), num: n, outline: lum(b) > 0.5 ? shade(n, -0.35) : '#120818', shorts: sh, pattern: 'plain' }; }
  else k = { base: r[0], sleeve: r[1], trim: r[2], accent: r[3], num: r[4], outline: r[5], shorts: r[6], pattern: r[7] };
  k.extra = k.trim; k.all = [k.base, k.trim, k.accent, k.num];
  k.wc = { id, code: N.code, flag: N.colors.slice(0, 3), pc: (which === 'away' || which === 'playoff') ? [k.num] : (WC_PAT[id] || [k.trim]), bkk: id === 'usa', which: which || 'home', derived: id !== 'usa' && id !== 'can' };   // "BKK 26" over the heart: Team USA only
  return k;
}
function wcClash(a, b) { return contrast(a.base, b.base) < 1.6; }   // JERSEYS.md s3: the opponent changes on a clash (WDBF has no clash rule; the game's choice)
// medal art: a gold, silver or bronze disc on a ribbon in the home kit colors (drawn here, no marks)
function wcMedalSVG(kind, nat) {
  const F = (WC_NAT[nat] || WC_NAT.usa).colors, rb = nat && nat !== 'usa' ? [F[0], F[2].toUpperCase() === '#FFFFFF' ? F[3] : F[2], F[1]] : ['#B31942', '#0A3161', '#fff'];
  const c = { gold: ['#ffe27a', '#f2b23a', '#a86a10'], silver: ['#f4f6fa', '#c3c9d4', '#7d8594'], bronze: ['#f0b27a', '#c47a3a', '#7a4418'] }[kind] || ['#fff', '#ccc', '#888'];
  return `<svg class="fbg-wc-medal" viewBox="0 0 120 170" aria-hidden="true"><path d="M30 0h22l14 62H44z" fill="${rb[0]}"/><path d="M68 0h22L76 62H54z" fill="${rb[1]}"/><path d="M52 0h16l-4 62h-8z" fill="${rb[2]}"/>
    <circle cx="60" cy="112" r="50" fill="${c[2]}"/><circle cx="60" cy="110" r="46" fill="${c[1]}"/><circle cx="60" cy="110" r="36" fill="${c[0]}" stroke="${c[2]}" stroke-width="3"/>
    <circle cx="60" cy="110" r="20" fill="none" stroke="${c[2]}" stroke-width="3"/><path d="M42 102c12 6 24 6 36 0M42 118c12-6 24-6 36 0" fill="none" stroke="${c[2]}" stroke-width="3"/><path d="M28 80 q10 -14 22 -18" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".55"/></svg>`;
}

// the open slot: a recruit puts their own name, number and skin tone on the back (saved on their device only)
const YOU_SKINS = ['#f3d2b8', '#e3ad88', '#c68a62', '#8a5a3c', '#5a3826'];
const TAKEN_NUMS = new Set(['1', '3', '4', '5', '6', '36', '83']);
function youDef() { return ROSTER.find(r => r.key === 'YOU'); }
function cleanYouName(v) { return String(v || '').toUpperCase().replace(/[^A-Z .'-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 11); }
function loadYou() {
  const d = youDef(); if (!d) return;
  let v = null; try { v = JSON.parse(localStorage.getItem('fbg-you') || 'null'); } catch (e) { }
  if (!v) return;
  const nm = cleanYouName(v.name); if (nm) d.label = nm;
  const n = String(v.num || '').replace(/\D/g, '').slice(0, 2); if (n && !TAKEN_NUMS.has(String(+n))) d.num = String(+n);
  if (YOU_SKINS.includes(v.skin)) d.skin = v.skin;
}
function saveYou() { const d = youDef(); if (!d) return; try { localStorage.setItem('fbg-you', JSON.stringify({ name: d.label === 'YOU' ? '' : d.label, num: d.num === '?' ? '' : d.num, skin: d.skin })); } catch (e) { } }
loadYou();
function rosterKey(v) { if (!v) return null; const pk = String(v).toUpperCase().trim().replace('#', ''); const hit = ROSTER.find(r => r.key === pk) || ROSTER.find(r => r.num === pk) || ROSTER.find(r => r.key.startsWith(pk)); return hit ? hit.key : null; }
function rpsIcon(i) {
  const s = ['<circle cx="24" cy="26" r="14"/><path d="M14 22h20M15 29h18" stroke="#120818" stroke-width="2.5" fill="none"/>',
    '<rect x="11" y="8" width="26" height="32" rx="2"/><path d="M16 16h16M16 22h16M16 28h12" stroke="#120818" stroke-width="2.5" fill="none"/>',
    '<circle cx="15" cy="34" r="6"/><circle cx="33" cy="34" r="6"/><path d="M18 29L34 8M30 29L14 8" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'][i];
  return `<svg viewBox="0 0 48 48" width="40" height="40" aria-hidden="true" fill="currentColor">${s}</svg>`;
}
function ruleIcon(k) {
  const p = {
    rush: '<path d="M6 24h28M26 14l10 10-10 10" stroke-width="5"/><circle cx="42" cy="24" r="4" fill="currentColor"/>',
    line: '<path d="M24 4v40" stroke-dasharray="0" stroke-width="4"/><circle cx="12" cy="24" r="6" fill="currentColor"/><path d="M30 24h12M36 18l6 6-6 6" stroke-width="4"/>',
    catch: '<path d="M10 30c0-10 6-16 14-16s14 6 14 16" stroke-width="5"/><circle cx="24" cy="12" r="6" fill="currentColor"/><path d="M8 40h32" stroke-width="4"/>',
    head: '<circle cx="24" cy="18" r="10" stroke-width="4"/><path d="M8 42l32-32" stroke-width="5"/>',
    clock: '<circle cx="24" cy="26" r="16" stroke-width="4"/><path d="M24 26V16M24 26l7 5" stroke-width="4"/><path d="M18 4h12" stroke-width="4"/>',
    back: '<path d="M8 8v32" stroke-width="5"/><path d="M40 24H18M26 16l-8 8 8 8" stroke-width="4"/>',
  }[k];
  return `<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
}
const SIGNS = [
  { t: ['COACH NINA', '#1'], who: 'FIORE' }, { t: ['NEW CHALLENGER', 'THAT\'S YOU!'], who: 'YOU' }, { t: ['HAWKINS 3', 'HYPE'], who: 'HAWKINS' },
  { t: ['BELLAMY 4', 'FINAL BOSS'], who: 'BELLAMY' }, { t: ['BELLAMY III', '#5'], who: 'BELLAMY III' }, { t: ['REED 6', 'ALL DAY'], who: 'REED' },
  { t: ['KRAMER 36', 'ARM CANNON'], who: 'KRAMER' }, { t: ['KETCHUM 83', 'GOLDEN BOY'], who: 'KETCHUM' }, { t: ['ALL HEART', 'no sting'], who: '*go' }, { t: ['PHASE TWO!'], who: '*p2' },
  { t: ['CATCH =', 'BACK IN'], who: '*a0', style: 'bb' }, { t: ['FINAL', 'BOSS'], who: '*a1', style: 'gold' }, { t: ['COMEBACK'], who: '*a2', style: 'bb' }, { t: [''], who: '*opp0', style: 'opp' }, { t: [''], who: '*opp1', style: 'opp' },
];
const CREST_FB = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z" fill="var(--fbg-tb)" stroke="#ffc83d" stroke-width="3"/><path d="M13 30V17l6 6 5-9 5 9 6-6v13z" fill="#ffc83d" stroke="#3a1a00" stroke-width="1.5"/></svg>';
const CREST_GL = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z" fill="#17131f" stroke="#a6f23a" stroke-width="3"/><g fill="#a6f23a"><rect x="16" y="13" width="16" height="4"/><rect x="13" y="17" width="22" height="8"/><rect x="16" y="25" width="16" height="4"/><rect x="18" y="29" width="3" height="4"/><rect x="27" y="29" width="3" height="4"/></g><g fill="#17131f"><rect x="16" y="19" width="5" height="4"/><rect x="27" y="19" width="5" height="4"/></g></svg>';
const SHOT_NAME = { comet: 'COMET!', hook: 'HOOK!', hop: 'HOP-SCOTCH!', moon: 'MOONBALL!', zig: 'GLITCH CURVE!' };

// @@P2-DATA-BEGIN generated by gen_weekend.py from teams.json 2026-10-26b and cards.json; do not edit by hand
const WK_TEAMS = [{"id":"shellebrities","name":"THE SHELLEBRITIES","short":"SHELLEBRITIES","lvl":"easy","rank":1,"pool":"A","who":"Mermaid royalty of the deep end who would rather sing than sting.","colors":["#00A6A6","#D6FBF4","#FF7A59","#04363A"],"sig":"#00A6A6","dark":"#04363A","shape":"fin","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#04363A\" stroke=\"#00A6A6\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M24 35 L22 22 C16 22 12 18 11 12 C16 14 20 14 24 17 C28 14 32 14 37 12 C36 18 32 22 26 22 Z\" fill=\"#00A6A6\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M24 35 L22 22 C16 22 12 18 11 12 C16 14 20 14 24 17 C28 14 32 14 37 12 C36 18 32 22 26 22 Z\" fill=\"#00A6A6\"/></g>","boss":{"key":"SEAFOAM","stage":"LADY SEAFOAM","num":"8","skin":"#c99272","build":0.97,"shots":["moon","hop"],"look":{"g":"f","hs":"long","hc":"#bff5ec","skin":"#c99272","ht":0.97,"bw":0.92}},"players":[{"key":"SCALES","num":"2","skin":"#e3ad88","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"long","hc":"#bff5ec","skin":"#e3ad88","ht":0.95,"bw":0.9}},{"key":"CORAL","num":"11","skin":"#8a5a3c","build":1.0,"shots":["moon","hook"],"look":{"g":"f","hs":"afro","hc":"#ff8fa3","skin":"#8a5a3c","ht":0.96,"bw":0.92}},{"key":"PEARL","num":"7","skin":"#f1c7a5","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"bun","hc":"#f4f0ff","skin":"#f1c7a5","ht":0.94,"bw":0.88}},{"key":"KELP","num":"4","skin":"#6a4029","build":1.0,"shots":["moon","hook"],"look":{"g":"m","hs":"locs","hc":"#2a1a10","skin":"#6a4029","ht":1.04,"bw":1.06}},{"key":"TIDE","num":"14","skin":"#d6a07a","build":1.0,"shots":["moon","hop"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#d6a07a","ht":1.0,"bw":1.0}},{"key":"SHIMMER","num":"22","skin":"#c68a62","build":1.0,"shots":["moon","hook"],"look":{"g":"m","hs":"mohawk","hc":"#a88bff","skin":"#c68a62","ht":1.02,"bw":1.0}},{"key":"GUPPY","num":"1","skin":"#eec3a0","build":1.0,"shots":["moon","hop"],"look":{"g":"m","hs":"short","hc":"#6b4a2a","skin":"#eec3a0","ht":0.98,"bw":0.96}}],"w":{"patience":0.9,"push":0.15,"fake":0.1,"flank":0.15,"calls":0.1,"lastBall":0.95,"multi":0.0,"catchFirst":0.8,"aimLow":0.4},"sync":0.05,"ab":[{"name":"RIPTIDE","hook":"shot","k":{"base":"moon","speed":0.8,"curve":0.6},"sfx":"tell_riptide","say":"RIPTIDE!","tell":"Teal water swirl around the ball on the windup and a rising whoosh.","counter":"Step in and catch it at chest height before it curves. It is slow, so a clean catch is easy.","effect":"A slow lob that curves late toward the target's back foot (moon arc plus a sideways curve, 0.8x speed)."},{"name":"SCHOOL OF FISH","hook":"school","k":{"n":2,"lag":9},"sfx":"tell_school","say":"SCHOOL OF FISH!","tell":"Short bubble trail under the players who drift.","counter":"Throw at the end of the wave: the last player in the drift moves late.","effect":"When one Shellebrity dodges, the nearest two drift the same way. The line keeps spacing, so one ball rarely threatens two."}],"rt":{"aware":0.52,"catch":0.62,"acc":0.5,"power":0.34,"foot":0.52,"comp":0.48},"brt":{"aware":0.66,"catch":0.74,"acc":0.6,"power":0.44,"foot":0.6,"comp":0.66},"weak":{"stat":"power","text":"Soft arms: every throw is catchable.","teaches":"STRATEGY 2 and 3: catch, then answer right away."},"scout":"Patient lobbers with soft arms: catch the Riptide before it curves and throw at the end of the wave.","signs":["SHELL YES","FIN-TASTIC","SPLASH ZONE"],"intro":["From the deep end of the pool, make some waves for... the Shellebrities!","Lady Seafoam has entered the arena, and she brought the whole tide!"],"taunt":"Sink or swim, sweetie!","style":"Glide in waves: the line drifts side to side together like a school of fish, hair flips on every windup."},{"id":"rolling-pins","name":"THE ROLLING PINS","short":"ROLLING PINS","lvl":"easy","rank":2,"pool":"A","who":"A bakery crew that is sweet on the court and patient as rising dough.","colors":["#8D6E63","#FFF4E0","#A8E6CF","#3E2723"],"sig":"#8D6E63","dark":"#3E2723","shape":"cupcake","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#3E2723\" stroke=\"#8D6E63\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M15 24 H33 L30 37 H18 Z\" fill=\"#8D6E63\"/><path d=\"M20 24 L21 37M24 24V37M28 24L27 37\" stroke=\"#3E2723\" stroke-width=\"1.4\"/><path d=\"M13 24 C13 17 18 14 24 14 C30 14 35 17 35 24 Z\" fill=\"#8D6E63\"/><circle cx=\"24\" cy=\"11\" r=\"2.6\" fill=\"#8D6E63\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M15 24 H33 L30 37 H18 Z\" fill=\"#8D6E63\"/><path d=\"M20 24 L21 37M24 24V37M28 24L27 37\" stroke=\"#3E2723\" stroke-width=\"1.4\"/><path d=\"M13 24 C13 17 18 14 24 14 C30 14 35 17 35 24 Z\" fill=\"#8D6E63\"/><circle cx=\"24\" cy=\"11\" r=\"2.6\" fill=\"#8D6E63\"/></g>","boss":{"key":"BUNDT","stage":"BARON VON BUNDT","num":"24","skin":"#c58c66","build":1.06,"shots":["moon","comet"],"look":{"g":"m","hs":"cap","hc":"#fff4e0","skin":"#c58c66","ht":1.0,"bw":1.12}},"players":[{"key":"CRUMB","num":"3","skin":"#f1c7a5","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"bun","hc":"#3b2418","skin":"#f1c7a5","ht":0.94,"bw":0.9}},{"key":"BRIOCHE","num":"8","skin":"#6a4029","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#6a4029","ht":1.03,"bw":1.12}},{"key":"MACARON","num":"11","skin":"#d9a481","build":1.0,"shots":["moon","hook"],"look":{"g":"f","hs":"curly","hc":"#5a3a22","skin":"#d9a481","ht":0.95,"bw":0.92}},{"key":"SCONE","num":"5","skin":"#eec3a0","build":1.0,"shots":["moon","hop"],"look":{"g":"m","hs":"short","hc":"#8a5a2a","skin":"#eec3a0","ht":1.0,"bw":1.06}},{"key":"ECLAIR","num":"14","skin":"#8a5a3c","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#8a5a3c","ht":0.97,"bw":0.94}},{"key":"STRUDEL","num":"19","skin":"#c99272","build":1.0,"shots":["moon","comet"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#c99272","ht":1.02,"bw":1.1}},{"key":"SPRINKLES","num":"1","skin":"#e3ad88","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"pony","hc":"#ff8fb1","skin":"#e3ad88","ht":0.95,"bw":0.9}}],"w":{"patience":0.85,"push":0.2,"fake":0.1,"flank":0.2,"calls":0.3,"lastBall":0.9,"multi":0.05,"catchFirst":0.6,"aimLow":0.85},"sync":0.06,"ab":[{"name":"ROLLING PIN","hook":"shot","k":{"base":"normal","aim":0.32,"speed":0.85,"flat":1},"sfx":"tell_rollpin","say":"ROLLING PIN!","tell":"A flour puff on release and a rolling rumble.","counter":"Hop it: it never rises above the knees.","effect":"A low, skimming throw along the floor at feet. Legal, and hard to catch."},{"name":"PROOFING","hook":"proof","k":{"sec":4,"max":1.3},"sfx":"tell_proof","say":"PROOFING!","tell":"The ball glows warm and puffs up as it proofs.","counter":"Pressure the holder early, or dodge late once the glow peaks.","effect":"A held ball rises like dough: throw power grows over 4 s, up to 1.3x. They still have to spend balls inside the 15 s control clock."}],"rt":{"aware":0.5,"catch":0.56,"acc":0.52,"power":0.52,"foot":0.36,"comp":0.54},"brt":{"aware":0.62,"catch":0.68,"acc":0.62,"power":0.66,"foot":0.46,"comp":0.66},"weak":{"stat":"foot","text":"Heavy on their feet: slow dodgers, especially after a throw.","teaches":"STRATEGY 3: catch, then answer right away while they are slow."},"scout":"Slow but patient bakers: hop the Rolling Pin, then answer fast before they can move.","signs":["BREAD WINNERS","WHISK IT ALL","RISE UP"],"intro":["Fresh out of the oven... the Rolling Pins!","Baron Von Bundt has been proofing all morning, and that ball is ready to rise!"],"taunt":"You just got served, with sprinkles!","style":"A bustling kitchen shuffle: apron twirls, flour puffs, and a little bow when they catch."},{"id":"cosmic-cowpokes","name":"THE COSMIC COWPOKES","short":"COSMIC COWPOKES","lvl":"easy","rank":3,"pool":"A","who":"Space cowfolk who ride in from three galaxies over and never land a jump the same way twice.","colors":["#E0601F","#1B1F4A","#FFE8C2","#7FB2FF"],"sig":"#E0601F","dark":"#1B1F4A","shape":"crescent","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#1B1F4A\" stroke=\"#E0601F\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M29 12.5 A11 11 0 1 0 29 33.5 A8.5 8.5 0 0 1 29 12.5 Z\" fill=\"#E0601F\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M29 12.5 A11 11 0 1 0 29 33.5 A8.5 8.5 0 0 1 29 12.5 Z\" fill=\"#E0601F\"/></g>","boss":{"key":"NEBULA","stage":"SHERIFF NEBULA","num":"77","skin":"#5e3b26","build":1.06,"shots":["moon","hook"],"look":{"g":"m","hs":"cap","hc":"#1b1f4a","skin":"#5e3b26","ht":1.05,"bw":1.1}},"players":[{"key":"LASSO","num":"3","skin":"#c58c66","build":1.0,"shots":["moon","hook"],"look":{"g":"m","hs":"cap","hc":"#2a1b12","skin":"#c58c66","ht":1.02,"bw":1.04}},{"key":"DUSTY","num":"12","skin":"#e9b997","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"pony","hc":"#7a4a24","skin":"#e9b997","ht":0.95,"bw":0.9}},{"key":"ORBIT","num":"5","skin":"#7d5236","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#7d5236","ht":0.97,"bw":0.92}},{"key":"YEEHAW","num":"10","skin":"#d9a481","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"spiky","hc":"#8a5a2a","skin":"#d9a481","ht":1.0,"bw":1.0}},{"key":"RODEO","num":"18","skin":"#9a6a48","build":1.0,"shots":["hook","moon"],"look":{"g":"m","hs":"fade","hc":"#1a1210","skin":"#9a6a48","ht":1.04,"bw":1.12}},{"key":"STARDUST","num":"6","skin":"#f3d2b8","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"long","hc":"#e8c070","skin":"#f3d2b8","ht":0.96,"bw":0.9}},{"key":"TUMBLEWEED","num":"21","skin":"#b98a6a","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#b98a6a","ht":1.0,"bw":1.0}}],"w":{"patience":0.4,"push":0.45,"fake":0.15,"flank":0.85,"calls":0.6,"lastBall":0.7,"multi":0.1,"catchFirst":0.4,"aimLow":0.5},"sync":0.08,"ab":[{"name":"LASSO REACH","hook":"reach","k":{"mul":1.3},"sfx":"tell_lasso","say":"LASSO REACH!","tell":"A glowing ring flickers around the catcher's hands and a rope swish.","counter":"Throw at feet and hips. The lasso cannot reach low balls.","effect":"Catch window 30% wider for balls at arm's length and above the waist."},{"name":"MOON HOP","hook":"moonhop","k":{"p":0.5,"land":21},"sfx":"tell_moonhop","say":"MOON HOP!","tell":"Boots puff a little stardust on takeoff.","counter":"Aim at the landing spot: they cannot move again for a beat.","effect":"A high, floaty jump dodge that clears almost any low throw, followed by a slow landing."}],"rt":{"aware":0.44,"catch":0.6,"acc":0.52,"power":0.5,"foot":0.72,"comp":0.5},"brt":{"aware":0.6,"catch":0.72,"acc":0.64,"power":0.6,"foot":0.8,"comp":0.62},"weak":{"stat":"aware","text":"Eyes on the wings: they lose track of the middle of the court.","teaches":"STRATEGY 1: dodge on the load. Attack from center while they watch the flanks."},"scout":"Wing flankers with a long lasso: throw low and from the middle, and hit the Moon Hop on the landing.","signs":["GIDDY UP","HOWDY, GALAXY","LASSO THE MOON"],"intro":["Saddle up, Sin City! Riding in from three galaxies over... the Cosmic Cowpokes!","Sheriff Nebula is in town, and that lasso catches everything!"],"taunt":"This court ain't big enough for the both of us!","style":"Bow-legged swagger, big floaty hop dodges, and a lasso twirl on every windup."},{"id":"plus-ones","name":"THE PLUS ONES","short":"PLUS ONES","lvl":"easy","rank":4,"pool":"B","who":"A whole wedding party, two grooms, two brides and every best person, who came for the cake and stayed for the dodgeball.","colors":["#DDE3E8","#37474F","#90A4AE","#F8BBD0"],"sig":"#90A4AE","dark":"#37474F","shape":"rings","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#37474F\" stroke=\"#90A4AE\" stroke-width=\"3\"/><g fill=\"none\" stroke=\"#90A4AE\" stroke-width=\"3.6\"><circle cx=\"19.5\" cy=\"24\" r=\"8\"/><circle cx=\"28.5\" cy=\"24\" r=\"8\"/></g></svg>","emblem":"<g fill=\"none\" stroke=\"#90A4AE\" stroke-width=\"3.6\"><circle cx=\"19.5\" cy=\"24\" r=\"8\"/><circle cx=\"28.5\" cy=\"24\" r=\"8\"/></g>","boss":{"key":"BESTPERSON","stage":"THE BEST PERSON","num":"2","skin":"#e9b997","build":1.0,"shots":["moon","comet"],"look":{"g":"m","hs":"fade","hc":"#5a3a22","skin":"#e9b997","ht":1.02,"bw":1.0}},"players":[{"key":"GROOM","num":"1","skin":"#c68a62","build":1.0,"shots":["moon","comet"],"look":{"g":"m","hs":"short","hc":"#2a1b12","skin":"#c68a62","ht":1.02,"bw":1.04}},{"key":"BRIDE","num":"3","skin":"#f1c7a5","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"long","hc":"#3b2418","skin":"#f1c7a5","ht":0.95,"bw":0.9}},{"key":"GROOM II","num":"4","skin":"#6a4029","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#6a4029","ht":1.04,"bw":1.06}},{"key":"BRIDE II","num":"5","skin":"#8a5a3c","build":1.0,"shots":["moon","hook"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#8a5a3c","ht":0.96,"bw":0.92}},{"key":"FLOWER","num":"8","skin":"#eec3a0","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"bun","hc":"#f8bbd0","skin":"#eec3a0","ht":0.94,"bw":0.88}},{"key":"RINGBEARER","num":"9","skin":"#d9a481","build":1.0,"shots":["moon","hop"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#d9a481","ht":0.98,"bw":0.98}},{"key":"OFFICIANT","num":"12","skin":"#9a6a48","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"fade","hc":"#1a1210","skin":"#9a6a48","ht":1.0,"bw":1.02}}],"w":{"patience":0.7,"push":0.3,"fake":0.2,"flank":0.45,"calls":0.95,"lastBall":0.8,"multi":0.1,"catchFirst":0.4,"aimLow":0.4},"sync":0.1,"ab":[{"name":"BOUQUET TOSS","hook":"shot","k":{"base":"moon","back":1},"sfx":"tell_bouquet","say":"BOUQUET TOSS!","tell":"Petals swirl and wedding bells chime.","counter":"Back-row players step up and catch it: it is slow.","effect":"A high lob over your front line that drops on the back row."},{"name":"PLUS ONE PASS","hook":"passthrow","k":{"wind":0.9},"sfx":"tell_plusone","say":"PLUS ONE PASS!","tell":"A glass clink as the pass leaves.","counter":"Watch the receiver, not the passer.","effect":"A quick pass to a teammate who throws on arrival."}],"rt":{"aware":0.56,"catch":0.54,"acc":0.52,"power":0.36,"foot":0.54,"comp":0.6},"brt":{"aware":0.7,"catch":0.66,"acc":0.64,"power":0.5,"foot":0.66,"comp":0.76},"weak":{"stat":"power","text":"Gentle tossers: every throw is soft and catchable.","teaches":"STRATEGY 2: catching is the superpower."},"scout":"A pass-happy wedding party with soft arms: watch the receiver and catch the Bouquet Toss.","signs":["I DO DODGE","SAVE THE DATE","JUST MARRIED"],"intro":["Dearly beloved, we are gathered here for... the Plus Ones!","The Best Person just caught the bouquet, and the whole party is on the court!"],"taunt":"You are not on the guest list!","style":"A processional: arm in arm, a slow-dance sway between plays, confetti on every catch."},{"id":"sidekicks","name":"THE SIDEKICKS","short":"SIDEKICKS","lvl":"normal","rank":5,"pool":"B","who":"Superhero camp graduates who would rather save a teammate than save themselves.","colors":["#1A2350","#FF6D00","#FFF3D6","#FF9E40"],"sig":"#FF6D00","dark":"#1A2350","shape":"burst","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#1A2350\" stroke=\"#FF6D00\" stroke-width=\"3\"/><path d=\"M24.0 9.0 L26.3 14.3 L31.0 10.9 L30.4 16.6 L36.1 16.0 L32.7 20.7 L38.0 23.0 L32.7 25.3 L36.1 30.0 L30.4 29.4 L31.0 35.1 L26.3 31.7 L24.0 37.0 L21.7 31.7 L17.0 35.1 L17.6 29.4 L11.9 30.0 L15.3 25.3 L10.0 23.0 L15.3 20.7 L11.9 16.0 L17.6 16.6 L17.0 10.9 L21.7 14.3 Z\" fill=\"#FF6D00\"/></svg>","emblem":"<path d=\"M24.0 9.0 L26.3 14.3 L31.0 10.9 L30.4 16.6 L36.1 16.0 L32.7 20.7 L38.0 23.0 L32.7 25.3 L36.1 30.0 L30.4 29.4 L31.0 35.1 L26.3 31.7 L24.0 37.0 L21.7 31.7 L17.0 35.1 L17.6 29.4 L11.9 30.0 L15.3 25.3 L10.0 23.0 L15.3 20.7 L11.9 16.0 L17.6 16.6 L17.0 10.9 L21.7 14.3 Z\" fill=\"#FF6D00\"/>","boss":{"key":"ALLY","stage":"THE AMAZING ALLY","num":"5","skin":"#7d5236","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#7d5236","ht":1.0,"bw":0.96}},"players":[{"key":"CAPE","num":"1","skin":"#c68a62","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"short","hc":"#2a1b12","skin":"#c68a62","ht":1.02,"bw":1.04}},{"key":"GADGET","num":"10","skin":"#f3d2b8","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"pony","hc":"#e8c070","skin":"#f3d2b8","ht":0.95,"bw":0.9}},{"key":"ROOKIE","num":"3","skin":"#8a5a3c","build":1.0,"shots":["comet","hop"],"look":{"g":"m","hs":"mohawk","hc":"#ff6d00","skin":"#8a5a3c","ht":1.0,"bw":0.98}},{"key":"BEACON","num":"7","skin":"#e9b997","build":1.0,"shots":["comet","moon"],"look":{"g":"f","hs":"long","hc":"#7a4a24","skin":"#e9b997","ht":0.96,"bw":0.9}},{"key":"SHIELD","num":"22","skin":"#5a3826","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#5a3826","ht":1.06,"bw":1.14}},{"key":"ZOOM","num":"9","skin":"#d6a07a","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"curly","hc":"#3a2414","skin":"#d6a07a","ht":0.97,"bw":0.92}},{"key":"BUDDY","num":"13","skin":"#eec3a0","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"curly","hc":"#6b4a2a","skin":"#eec3a0","ht":1.0,"bw":1.0}}],"w":{"patience":0.25,"push":0.75,"fake":0.15,"flank":0.3,"calls":0.3,"lastBall":0.6,"multi":0.2,"catchFirst":0.85,"aimLow":0.5},"sync":0.15,"ab":[{"name":"TO THE RESCUE","hook":"rescue","k":{"r":1.6},"sfx":"tell_side_got","say":"I GOT IT!","tell":"A cape whoosh and an \"I got it!\" shout.","counter":"Throw at an isolated player, or send two balls at once.","effect":"Dives across to catch a ball aimed at a nearby teammate."},{"name":"HERO ANSWER","hook":"answer","k":{"power":1.15,"wind":0.85},"sfx":"tell_hero","say":"HERO ANSWER!","tell":"A quick hero pose with a glow.","counter":"Expect the answer the moment they catch: be set to dodge or catch.","effect":"After any catch, their next throw is quicker and 15% stronger."}],"rt":{"aware":0.42,"catch":0.64,"acc":0.54,"power":0.62,"foot":0.62,"comp":0.56},"brt":{"aware":0.58,"catch":0.82,"acc":0.7,"power":0.78,"foot":0.74,"comp":0.72},"weak":{"stat":"aware","text":"They chase every rescue and leave gaps behind them.","teaches":"STRATEGY 6: throw at the player who is busy or out of position."},"scout":"Rescue-diving catchers: throw at loners and into the gaps they leave, and expect a fast answer after every catch.","signs":["NOT ALL HEROES","CAPES ON","SIDEKICK SQUAD"],"intro":["Capes on, Sin City! Here come... the Sidekicks!","The Amazing Ally never leaves a teammate behind!"],"taunt":"Never fear, the sidekicks are here!","style":"Hero poses between plays, capes flapping, and sprints across the court to \"save\" a teammate."},{"id":"jazz-handlers","name":"THE JAZZ HANDLERS","short":"JAZZ HANDLERS","lvl":"normal","rank":6,"pool":"B","who":"Theater kids in stage blacks and white gloves who rehearse every throw on a count of eight.","colors":["#3B3550","#FFFFFF","#D4C6FF","#FFFFFF"],"sig":"#FFFFFF","dark":"#26222E","shape":"hand","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#26222E\" stroke=\"#FFFFFF\" stroke-width=\"3\"/><g fill=\"#FFFFFF\"><rect x=\"16\" y=\"21\" width=\"15\" height=\"13\" rx=\"5\"/><rect x=\"16\" y=\"11\" width=\"3.4\" height=\"13\" rx=\"1.7\"/><rect x=\"20.2\" y=\"9\" width=\"3.4\" height=\"14\" rx=\"1.7\"/><rect x=\"24.4\" y=\"9.5\" width=\"3.4\" height=\"14\" rx=\"1.7\"/><rect x=\"28.4\" y=\"12\" width=\"3.2\" height=\"12\" rx=\"1.6\"/><rect x=\"9\" y=\"20\" width=\"10\" height=\"3.4\" rx=\"1.7\" transform=\"rotate(-30 14 22)\"/></g></svg>","emblem":"<g fill=\"#FFFFFF\"><rect x=\"16\" y=\"21\" width=\"15\" height=\"13\" rx=\"5\"/><rect x=\"16\" y=\"11\" width=\"3.4\" height=\"13\" rx=\"1.7\"/><rect x=\"20.2\" y=\"9\" width=\"3.4\" height=\"14\" rx=\"1.7\"/><rect x=\"24.4\" y=\"9.5\" width=\"3.4\" height=\"14\" rx=\"1.7\"/><rect x=\"28.4\" y=\"12\" width=\"3.2\" height=\"12\" rx=\"1.6\"/><rect x=\"9\" y=\"20\" width=\"10\" height=\"3.4\" rx=\"1.7\" transform=\"rotate(-30 14 22)\"/></g>","boss":{"key":"CRESCENDO","stage":"MAESTRO CRESCENDO","num":"42","skin":"#e3ad88","build":1.0,"shots":["comet","hop"],"look":{"g":"m","hs":"cap","hc":"#111111","skin":"#e3ad88","ht":1.0,"bw":1.0}},"players":[{"key":"UNDERSTUDY","num":"2","skin":"#f1c7a5","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"bun","hc":"#1a1210","skin":"#f1c7a5","ht":0.95,"bw":0.88}},{"key":"CUE","num":"8","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#8a5a3c","ht":1.03,"bw":1.04}},{"key":"SPOTLIGHT","num":"16","skin":"#d6a07a","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"long","hc":"#5a3a22","skin":"#d6a07a","ht":0.96,"bw":0.9}},{"key":"MATINEE","num":"5","skin":"#c68a62","build":1.0,"shots":["comet","moon"],"look":{"g":"f","hs":"curly","hc":"#2a1b12","skin":"#c68a62","ht":0.97,"bw":0.92}},{"key":"BRAVO","num":"13","skin":"#6a4029","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#6a4029","ht":1.04,"bw":1.1}},{"key":"CHORUS","num":"24","skin":"#e9b997","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"spiky","hc":"#b9a6ff","skin":"#e9b997","ht":1.0,"bw":0.98}},{"key":"DOWNSTAGE","num":"9","skin":"#5a3826","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#5a3826","ht":0.98,"bw":0.94}}],"w":{"patience":0.75,"push":0.45,"fake":0.75,"flank":0.3,"calls":0.35,"lastBall":0.85,"multi":0.6,"catchFirst":0.3,"aimLow":0.5},"sync":0.35,"ab":[{"name":"JAZZ HANDS FAKE","hook":"fake","k":{"bait":0.3},"sfx":"tell_jazzhands","say":"JAZZ HANDS FAKE!","tell":"Only the real thrower's glove sparkles a beat before release.","counter":"Ignore the fakes and watch for the sparkling glove. Dodge that one.","effect":"All ball holders pump-fake in sync to pull your dodge early, then one real throw follows."},{"name":"FIVE, SIX, SEVEN, EIGHT","hook":"multi","k":{"n":2,"count":54},"sfx":"tell_jazz_count","say":"5, 6, 7, 8!","tell":"You hear the count out loud before the release.","counter":"On \"five, six\" get small or set to catch one. Both throwers are empty-handed after.","effect":"Two throwers release together at one target on their count."}],"rt":{"aware":0.62,"catch":0.52,"acc":0.64,"power":0.58,"foot":0.58,"comp":0.4},"brt":{"aware":0.72,"catch":0.64,"acc":0.76,"power":0.68,"foot":0.66,"comp":0.6},"weak":{"stat":"comp","text":"Off-script panic: if their push misses, the whole line is empty-handed and slow to reset.","teaches":"STRATEGY 3 and 11: survive the push, then punish right away."},"scout":"A pump-fake chorus: watch the sparkling glove, survive the push, then hit them while every hand is empty.","signs":["JAZZ HANDS!","FROM THE TOP","BRAVO, BRAVO"],"intro":["Five, six, seven, eight! Give it up for... the Jazz Handlers!","Maestro Crescendo takes center stage, and every throw is choreographed!"],"taunt":"You missed your cue!","style":"A chorus line: they move in step, step-ball-change into position, and flash jazz hands on every catch."},{"id":"key-changes","name":"THE KEY CHANGES","short":"KEY CHANGES","lvl":"normal","rank":7,"pool":"B","who":"A karaoke diva choir who save their best for the last chorus, one step higher.","colors":["#FF4081","#FFFFFF","#1A1A1A","#FFC1D9"],"sig":"#FF4081","dark":"#5A0F2E","shape":"mic","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#5A0F2E\" stroke=\"#FF4081\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><circle cx=\"24\" cy=\"16\" r=\"7.5\" fill=\"#FF4081\"/><path d=\"M18 14.5H30M18 17.5H30\" stroke=\"#5A0F2E\" stroke-width=\"1.4\"/><rect x=\"21.5\" y=\"22\" width=\"5\" height=\"14\" rx=\"2.2\" fill=\"#FF4081\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><circle cx=\"24\" cy=\"16\" r=\"7.5\" fill=\"#FF4081\"/><path d=\"M18 14.5H30M18 17.5H30\" stroke=\"#5A0F2E\" stroke-width=\"1.4\"/><rect x=\"21.5\" y=\"22\" width=\"5\" height=\"14\" rx=\"2.2\" fill=\"#FF4081\"/></g>","boss":{"key":"HIGHC","stage":"DIVA HIGH C","num":"44","skin":"#6a4029","build":1.04,"shots":["comet","moon"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#6a4029","ht":1.0,"bw":0.98}},"players":[{"key":"ALTO","num":"2","skin":"#c68a62","build":1.0,"shots":["comet","moon"],"look":{"g":"f","hs":"curly","hc":"#2a1b12","skin":"#c68a62","ht":0.96,"bw":0.92}},{"key":"TENOR","num":"7","skin":"#f1c7a5","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"short","hc":"#5a3a22","skin":"#f1c7a5","ht":1.02,"bw":1.04}},{"key":"SOPRANO","num":"1","skin":"#8a5a3c","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"long","hc":"#1a1210","skin":"#8a5a3c","ht":0.95,"bw":0.88}},{"key":"BARITONE","num":"22","skin":"#5e3b26","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#5e3b26","ht":1.06,"bw":1.14}},{"key":"ENCORE","num":"9","skin":"#e9b997","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#ff4081","skin":"#e9b997","ht":0.94,"bw":0.88}},{"key":"FALSETTO","num":"11","skin":"#d6a07a","build":1.0,"shots":["hook","comet"],"look":{"g":"m","hs":"spiky","hc":"#3a2414","skin":"#d6a07a","ht":1.0,"bw":0.98}},{"key":"HARMONY","num":"5","skin":"#eec3a0","build":1.0,"shots":["moon","comet"],"look":{"g":"f","hs":"pony","hc":"#6b4a2a","skin":"#eec3a0","ht":0.96,"bw":0.9}}],"w":{"patience":0.55,"push":0.55,"fake":0.3,"flank":0.3,"calls":0.4,"lastBall":0.7,"multi":0.7,"catchFirst":0.3,"aimLow":0.45},"sync":0.3,"ab":[{"name":"THREE-PART HARMONY","hook":"multi","k":{"n":3,"stagger":15,"count":30},"sfx":"tell_harmony","say":"HARMONY!","tell":"An ascending three-note chord.","counter":"Dodge the first two, and set to catch the third.","effect":"Three throwers release one after another, 0.25 s apart, at one target."},{"name":"KEY CHANGE","hook":"keychange","k":{"comp":0.15,"power":1.1},"sfx":"tell_keychange","say":"KEY CHANGE!","tell":"The music modulates up a step and a spotlight sweeps their side.","counter":"Close it out fast and keep throwing low at feet.","effect":"When they fall 2 or more players behind, the team gains composure and 10% power until the score is level."}],"rt":{"aware":0.58,"catch":0.58,"acc":0.44,"power":0.66,"foot":0.56,"comp":0.64},"brt":{"aware":0.7,"catch":0.7,"acc":0.58,"power":0.86,"foot":0.66,"comp":0.84},"weak":{"stat":"acc","text":"Pitchy: their throws drift wide.","teaches":"STRATEGY 10: stay in bounds and let wide throws go."},"scout":"Pitchy but powerful harmonizers: dodge two, catch the third, and finish before the key change.","signs":["HIT THAT NOTE","ONE MORE CHORUS","MIC DROP"],"intro":["Take it up a key... the Key Changes!","Diva High C is holding the high note, and the whole choir is coming in!"],"taunt":"That was the warm-up!","style":"Choir-riser sway and step-touch, a hand on the heart for every catch, and a mic drop when they win a point."},{"id":"feather-weights","name":"THE FEATHER WEIGHTS","short":"FEATHER WEIGHTS","lvl":"normal","rank":8,"pool":"C","who":"A Vegas showgirl homage in plumes and rhinestones, too light to hit and too bright to miss.","colors":["#FF8CC0","#4A0F38","#FFFFFF","#FFD6E8"],"sig":"#FF8CC0","dark":"#4A0F38","shape":"feather","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#4A0F38\" stroke=\"#FF8CC0\" stroke-width=\"3\"/><path d=\"M31 9 C20 13 15 23 17 33 C27 32 34 22 31 9 Z\" fill=\"#FF8CC0\"/><path d=\"M29 13 L15 38\" stroke=\"#4A0F38\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>","emblem":"<path d=\"M31 9 C20 13 15 23 17 33 C27 32 34 22 31 9 Z\" fill=\"#FF8CC0\"/><path d=\"M29 13 L15 38\" stroke=\"#4A0F38\" stroke-width=\"2\" stroke-linecap=\"round\"/>","boss":{"key":"PLUMAGE","stage":"MADAME PLUMAGE","num":"10","skin":"#8a5a3c","build":0.96,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#ffd6e8","skin":"#8a5a3c","ht":1.02,"bw":0.88}},"players":[{"key":"BOA","num":"4","skin":"#f1c7a5","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"long","hc":"#ff8cc0","skin":"#f1c7a5","ht":0.96,"bw":0.88}},{"key":"MARABOU","num":"11","skin":"#6a4029","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#6a4029","ht":0.97,"bw":0.9}},{"key":"RHINESTONE","num":"2","skin":"#c68a62","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#c68a62","ht":1.02,"bw":1.0}},{"key":"SEQUIN","num":"19","skin":"#e9b997","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"pony","hc":"#ffd6e8","skin":"#e9b997","ht":0.95,"bw":0.88}},{"key":"KICKLINE","num":"8","skin":"#d6a07a","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#5a3a22","skin":"#d6a07a","ht":1.0,"bw":0.9}},{"key":"OSTRICH","num":"15","skin":"#9a6a48","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#1a1210","skin":"#9a6a48","ht":1.05,"bw":1.02}},{"key":"CANCAN","num":"7","skin":"#e3ad88","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"spiky","hc":"#ff8cc0","skin":"#e3ad88","ht":1.0,"bw":0.98}}],"w":{"patience":0.6,"push":0.4,"fake":0.8,"flank":0.35,"calls":0.3,"lastBall":0.8,"multi":0.15,"catchFirst":0.2,"aimLow":0.6},"sync":0.12,"ab":[{"name":"FEATHER-LIGHT DODGE","hook":"evade","k":{"p":0.5,"cd":180,"state":"spin"},"sfx":"tell_twirl","say":"TWIRL!","tell":"Plumes flare and a twirl chime.","counter":"Two balls beat any dodger: throw a second ball right after the twirl, or double them.","effect":"A twirl dodge with a smaller hitbox for 0.3 s. The best single dodge in the bracket, with a 3 s cooldown."},{"name":"BOA FAKE","hook":"boa","k":{"p":0.3},"sfx":"tell_boa","say":"BOA FAKE!","tell":"The boa swings wide before the fake.","counter":"Do not jump on the boa swing. The real throw is soft and low, so step and catch.","effect":"A big showy pump fake that makes defenders flinch, then a quick soft throw at feet."}],"rt":{"aware":0.66,"catch":0.5,"acc":0.58,"power":0.36,"foot":0.86,"comp":0.58},"brt":{"aware":0.78,"catch":0.62,"acc":0.72,"power":0.48,"foot":0.84,"comp":0.72},"weak":{"stat":"power","text":"Feather arms: their throws are soft and easy to catch.","teaches":"STRATEGY 7: two balls beat any dodger."},"scout":"Feather-light dodgers who fake a lot: throw two balls at once, and catch their soft returns.","signs":["FEATHERS UP","ALL PLUME","KICKLINE QUEENS"],"intro":["Feathers up, sequins on! Welcome... the Feather Weights!","Madame Plumage is here, light as air and twice as fabulous!"],"taunt":"Too light to hit, too bright to miss!","style":"A kickline: high steps, twirls and plumes that flutter on every dodge."},{"id":"pyramid-schemers","name":"THE PYRAMID SCHEMERS","short":"PYRAMID SCHEMERS","lvl":"normal","rank":9,"pool":"C","who":"A cheer squad with a plan for everything, and the plan is always a pyramid.","colors":["#FF7A59","#FFFFFF","#1B2A49","#FFD3C4"],"sig":"#FF7A59","dark":"#5A1E0E","shape":"pyramid","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#5A1E0E\" stroke=\"#FF7A59\" stroke-width=\"3\"/><path d=\"M24 9 L39 36 H9 Z\" fill=\"#FF7A59\"/><path d=\"M15.7 24 H32.3 M19.8 24 L24 36 L28.2 24\" fill=\"none\" stroke=\"#5A1E0E\" stroke-width=\"1.6\"/></svg>","emblem":"<path d=\"M24 9 L39 36 H9 Z\" fill=\"#FF7A59\"/><path d=\"M15.7 24 H32.3 M19.8 24 L24 36 L28.2 24\" fill=\"none\" stroke=\"#5A1E0E\" stroke-width=\"1.6\"/>","boss":{"key":"SPIRIT","stage":"CAPTAIN SPIRIT","num":"15","skin":"#8a5a3c","build":1.0,"shots":["moon","comet"],"look":{"g":"f","hs":"pony","hc":"#1a1210","skin":"#8a5a3c","ht":0.97,"bw":0.9}},"players":[{"key":"POMPOM","num":"1","skin":"#e3ad88","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"pony","hc":"#3b2418","skin":"#e3ad88","ht":0.95,"bw":0.88}},{"key":"HERKIE","num":"7","skin":"#5e3b26","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#1a1210","skin":"#5e3b26","ht":1.05,"bw":1.08}},{"key":"TOETOUCH","num":"4","skin":"#f3d2b8","build":1.0,"shots":["moon","hop"],"look":{"g":"f","hs":"bun","hc":"#e8c070","skin":"#f3d2b8","ht":0.94,"bw":0.88}},{"key":"FLYER","num":"2","skin":"#c68a62","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"long","hc":"#2a1b12","skin":"#c68a62","ht":0.93,"bw":0.86}},{"key":"BASE","num":"30","skin":"#7d5236","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#7d5236","ht":1.06,"bw":1.16}},{"key":"SPOTTER","num":"12","skin":"#d9a481","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#d9a481","ht":1.02,"bw":1.04}},{"key":"HYPE","num":"9","skin":"#9a6a48","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#9a6a48","ht":0.97,"bw":0.92}}],"w":{"patience":0.6,"push":0.5,"fake":0.3,"flank":0.4,"calls":0.9,"lastBall":0.8,"multi":0.6,"catchFirst":0.8,"aimLow":0.5},"sync":0.25,"ab":[{"name":"PYRAMID CATCH","hook":"highcatch","k":{"p":0.6},"sfx":"tell_pyr_ready","say":"READY? OK!","tell":"A \"Ready? OK!\" call and the bases crouch.","counter":"Throw low at the bases: they cannot dodge while stunting.","effect":"Two bases boost a flyer who can catch high lobs and over-the-top throws."},{"name":"BASKET TOSS THROW","hook":"shot","k":{"base":"normal","release":2.4,"hard":1},"sfx":"tell_pyr_hit","say":"HIT IT!","tell":"\"Hit it!\" and the bases dip before the toss.","counter":"The setup is slow: step back from the line, or throw at the bases first.","effect":"A boosted thrower releases from height at a steep downward angle that is hard to catch."}],"rt":{"aware":0.48,"catch":0.72,"acc":0.56,"power":0.56,"foot":0.5,"comp":0.66},"brt":{"aware":0.62,"catch":0.86,"acc":0.7,"power":0.7,"foot":0.66,"comp":0.8},"weak":{"stat":"aware","text":"All eyes on the flyer: throws from the side catch them looking up.","teaches":"STRATEGY 6: throw at the player who is busy."},"scout":"Catchers who stunt for high balls: throw low at the bases and hit them from the side while they look up.","signs":["READY? OK!","GO, FIGHT, CATCH","SPIRIT FINGERS"],"intro":["Ready? OK! Give it up for... the Pyramid Schemers!","Captain Spirit is on the floor, and that pyramid catches everything up high!"],"taunt":"Two, four, six, eight, who do we eliminate?","style":"Bouncy and loud: they hit formations, wave spirit fingers, and stunt up to catch high balls."},{"id":"skate-expectations","name":"SKATE EXPECTATIONS","short":"SKATE EXPECTATIONS","lvl":"normal","rank":10,"pool":"C","who":"A roller derby crew that wins the opening rush before the whistle finishes.","colors":["#1F5BFF","#FFFFFF","#0A1440","#2F5BFF"],"sig":"#2F5BFF","dark":"#0A1440","shape":"bolt","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#0A1440\" stroke=\"#2F5BFF\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M28 9 L15 26 H23 L19 38 L33 20 H25 L30 9 Z\" fill=\"#2F5BFF\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M28 9 L15 26 H23 L19 38 L33 20 H25 L30 9 Z\" fill=\"#2F5BFF\"/></g>","boss":{"key":"JUSTICE","stage":"JAMMER JUSTICE","num":"88","skin":"#7d5236","build":1.02,"shots":["comet","hop"],"look":{"g":"f","hs":"pony","hc":"#1a1210","skin":"#7d5236","ht":0.98,"bw":0.94}},"players":[{"key":"PIVOT","num":"1","skin":"#e3ad88","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"pony","hc":"#3b2418","skin":"#e3ad88","ht":0.95,"bw":0.9}},{"key":"WHIP","num":"17","skin":"#c58c66","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"short","hc":"#2a1b12","skin":"#c58c66","ht":1.0,"bw":1.02}},{"key":"BLOCKADE","num":"30","skin":"#5e3b26","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"locs","hc":"#1a1210","skin":"#5e3b26","ht":1.06,"bw":1.16}},{"key":"KICKFLIP","num":"6","skin":"#eec3a0","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"mohawk","hc":"#9fe8ff","skin":"#eec3a0","ht":1.0,"bw":0.98}},{"key":"TOESTOP","num":"25","skin":"#d9a481","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"bun","hc":"#24170f","skin":"#d9a481","ht":0.96,"bw":0.9}},{"key":"APEX","num":"3","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"fade","hc":"#120c0a","skin":"#8a5a3c","ht":0.98,"bw":0.94}},{"key":"SKIDS","num":"12","skin":"#f3d2b8","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"curly","hc":"#6b4a2a","skin":"#f3d2b8","ht":1.02,"bw":1.0}}],"w":{"patience":0.1,"push":0.85,"fake":0.1,"flank":0.4,"calls":0.2,"lastBall":0.45,"multi":0.2,"catchFirst":0.2,"aimLow":0.5},"sync":0.15,"ab":[{"name":"JAMMER BURST","hook":"burst","k":{"mul":1.3,"frames":60},"sfx":"tell_jammer","say":"JAMMER BURST!","tell":"Sparks off the wheels and a skate screech.","counter":"Let the burst finish. They coast right after, and that is the moment to throw.","effect":"A 1 second speed burst (1.3x) on the opening rush and once per rally for a dodge."},{"name":"WHIP ASSIST","hook":"passthrow","k":{"wind":0.8},"sfx":"tell_whip","say":"WHIP ASSIST!","tell":"Two players link arms and swing.","counter":"The whipped player is out of position after the throw. Target them next.","effect":"A teammate whips the receiver forward: the receiver gets a quicker release (0.8x windup)."}],"rt":{"aware":0.58,"catch":0.4,"acc":0.58,"power":0.66,"foot":0.84,"comp":0.56},"brt":{"aware":0.7,"catch":0.5,"acc":0.72,"power":0.8,"foot":0.84,"comp":0.66},"weak":{"stat":"catch","text":"All speed, no hands: they rarely catch, and momentum carries them toward the lines.","teaches":"STRATEGY 6 and 10: throw where they are going, and make them dodge toward the sideline."},"scout":"Speed rushers with no hands: let the Jammer Burst finish, then throw where they are skating.","signs":["ROLL WITH IT","JAM ON","WHEELS UP"],"intro":["Clear the track! Rolling in hot, it's... Skate Expectations!","Jammer Justice is on the floor, so keep your head up and your feet moving!"],"taunt":"Catch us if you can!","style":"They weave in figure eights, low and fast, with whips and hip checks off each other."},{"id":"triple-axels","name":"THE TRIPLE AXELS","short":"TRIPLE AXELS","lvl":"normal","rank":11,"pool":"C","who":"Figure skaters who treat the court like a rink and every dodge like a free skate.","colors":["#E8F7FF","#0D2A4A","#3FA9F5","#BFE6FF"],"sig":"#3FA9F5","dark":"#0D2A4A","shape":"snowflake","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#0D2A4A\" stroke=\"#3FA9F5\" stroke-width=\"3\"/><g stroke=\"#3FA9F5\" stroke-width=\"3.2\" stroke-linecap=\"round\" fill=\"none\"><path d=\"M24 10V36M12.7 16.5L35.3 29.5M12.7 29.5L35.3 16.5\"/><path d=\"M20 12l4 4 4-4M20 34l4-4 4 4M13 21l5-1-2-5M35 25l-5 1 2 5M13 25l5 1-2 5M35 21l-5-1 2-5\"/></g></svg>","emblem":"<g stroke=\"#3FA9F5\" stroke-width=\"3.2\" stroke-linecap=\"round\" fill=\"none\"><path d=\"M24 10V36M12.7 16.5L35.3 29.5M12.7 29.5L35.3 16.5\"/><path d=\"M20 12l4 4 4-4M20 34l4-4 4 4M13 21l5-1-2-5M35 25l-5 1 2 5M13 25l5 1-2 5M35 21l-5-1 2-5\"/></g>","boss":{"key":"LAMOUR","stage":"LUTZ LAMOUR","num":"6","skin":"#e3ad88","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#3b2418","skin":"#e3ad88","ht":0.98,"bw":0.9}},"players":[{"key":"SALCHOW","num":"2","skin":"#f1c7a5","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"pony","hc":"#3b2418","skin":"#f1c7a5","ht":0.95,"bw":0.88}},{"key":"CAMEL","num":"8","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#8a5a3c","ht":1.03,"bw":1.0}},{"key":"SPIRAL","num":"11","skin":"#d6a07a","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"bun","hc":"#24170f","skin":"#d6a07a","ht":0.96,"bw":0.88}},{"key":"TWIZZLE","num":"4","skin":"#eec3a0","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"short","hc":"#6b4a2a","skin":"#eec3a0","ht":1.0,"bw":0.98}},{"key":"FLIP","num":"17","skin":"#6a4029","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#6a4029","ht":0.97,"bw":0.9}},{"key":"LOOP","num":"9","skin":"#c58c66","build":1.0,"shots":["hook","moon"],"look":{"g":"m","hs":"curly","hc":"#2a1b12","skin":"#c58c66","ht":1.02,"bw":1.0}},{"key":"AXEL","num":"3","skin":"#e9b997","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"spiky","hc":"#bfe6ff","skin":"#e9b997","ht":1.0,"bw":0.96}}],"w":{"patience":0.5,"push":0.45,"fake":0.2,"flank":0.55,"calls":0.3,"lastBall":0.75,"multi":0.15,"catchFirst":0.3,"aimLow":0.7},"sync":0.12,"ab":[{"name":"TOE PICK STOP","hook":"evade","k":{"p":0.4,"cd":150,"state":"lean"},"sfx":"tell_toepick","say":"TOE PICK STOP!","tell":"A spray of ice and a blade scrape.","counter":"Throw a second ball right after the stop: it is on cooldown.","effect":"An instant stop and reverse with no momentum, once every 2.5 s."},{"name":"SPIRAL THROW","hook":"shot","k":{"base":"hook","acc":1.15},"sfx":"tell_spiral","say":"SPIRAL THROW!","tell":"A frost trail and a blade hiss on the windup.","counter":"It is medium speed: square up and catch it.","effect":"An accurate throw released while gliding backward, from a wide angle."}],"rt":{"aware":0.64,"catch":0.56,"acc":0.62,"power":0.5,"foot":0.8,"comp":0.4},"brt":{"aware":0.74,"catch":0.66,"acc":0.74,"power":0.62,"foot":0.84,"comp":0.52},"weak":{"stat":"comp","text":"Big-stage nerves: when they fall 2 or more behind, their throws wobble.","teaches":"STRATEGY 9: use your control clock to keep the pressure on."},"scout":"Graceful dodgers who stop on a dime: double them after the toe pick and keep the pressure on their nerves.","signs":["STICK THE LANDING","PERFECT TENS","ICE ICE MAYBE"],"intro":["Lace up, Sin City! Gliding onto the court... the Triple Axels!","Lutz Lamour just spun three times before the whistle. Show-off!"],"taunt":"Try to keep up, we are on ice!","style":"Long gliding curves, a spin between plays, and a pairs lift on every celebration."},{"id":"mirror-ballers","name":"THE MIRROR BALLERS","short":"MIRROR BALLERS","lvl":"hard","rank":12,"pool":"D","who":"A disco squad that turns every game into a dance floor, and brings its own extra ball.","colors":["#C3C9D6","#2B1B5E","#D500F9","#FFFFFF"],"sig":"#D500F9","dark":"#2B1B5E","shape":"sphere","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#2B1B5E\" stroke=\"#D500F9\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><circle cx=\"24\" cy=\"23\" r=\"12\" fill=\"#D500F9\"/><g stroke=\"#2B1B5E\" stroke-width=\"1.6\" fill=\"none\"><path d=\"M12.6 19h22.8M12 23h24M12.6 27h22.8\"/><path d=\"M24 11v24M18 12.5c-2 6-2 15 0 21M30 12.5c2 6 2 15 0 21\"/></g></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><circle cx=\"24\" cy=\"23\" r=\"12\" fill=\"#D500F9\"/><g stroke=\"#2B1B5E\" stroke-width=\"1.6\" fill=\"none\"><path d=\"M12.6 19h22.8M12 23h24M12.6 27h22.8\"/><path d=\"M24 11v24M18 12.5c-2 6-2 15 0 21M30 12.5c2 6 2 15 0 21\"/></g></g>","boss":{"key":"DYNAMO","stage":"DISCO DYNAMO","num":"70","skin":"#c58c66","build":1.08,"shots":["hook","comet"],"look":{"g":"m","hs":"afro","hc":"#1a1210","skin":"#c58c66","ht":1.04,"bw":1.12}},"players":[{"key":"GROOVE","num":"1","skin":"#eec3a0","build":1.0,"shots":["hook","comet"],"look":{"g":"f","hs":"long","hc":"#e8c070","skin":"#eec3a0","ht":0.96,"bw":0.9}},{"key":"HUSTLE","num":"7","skin":"#7d5236","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"afro","hc":"#1a1210","skin":"#7d5236","ht":1.04,"bw":1.1}},{"key":"BOOGIE","num":"12","skin":"#d9a481","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"curly","hc":"#3a2414","skin":"#d9a481","ht":0.97,"bw":0.92}},{"key":"FUNKY","num":"33","skin":"#5a3826","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"locs","hc":"#1a1210","skin":"#5a3826","ht":1.06,"bw":1.14}},{"key":"STROBE","num":"9","skin":"#f3d2b8","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"spiky","hc":"#ff3fd0","skin":"#f3d2b8","ht":1.0,"bw":0.98}},{"key":"SPARKLE","num":"22","skin":"#c99272","build":1.0,"shots":["comet","hop"],"look":{"g":"f","hs":"bun","hc":"#c3c9d6","skin":"#c99272","ht":0.95,"bw":0.9}},{"key":"BASSLINE","num":"4","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#8a5a3c","ht":1.05,"bw":1.08}}],"w":{"patience":0.15,"push":0.85,"fake":0.25,"flank":0.2,"calls":0.15,"lastBall":0.25,"multi":0.2,"catchFirst":0.2,"aimLow":0.3},"sync":0.18,"ab":[{"name":"GLITTER SPIN","hook":"shot","k":{"base":"comet","wobble":0.25,"acc":0.85},"sfx":"tell_glitter","say":"GLITTER SPIN!","tell":"A sparkle burst and a record scratch on the spin.","counter":"Stay set and square up to catch. The wobble makes it drift toward your chest.","effect":"A spinning power throw that hides the release point and wobbles in flight. Hard to read, hard to dodge, but not very accurate."},{"name":"STROBE STEP","hook":"strobe","k":{"p":0.35,"cd":240},"sfx":"tell_strobe","say":"STROBE STEP!","tell":"A strobe flash on their outline.","counter":"Aim at the player, not the flash. The afterimage fades in 0.2 s.","effect":"A quick side step that leaves a short afterimage, which can pull a throw to where they were."}],"rt":{"aware":0.54,"catch":0.58,"acc":0.5,"power":0.8,"foot":0.62,"comp":0.38},"brt":{"aware":0.66,"catch":0.7,"acc":0.62,"power":0.92,"foot":0.72,"comp":0.5},"weak":{"stat":"comp","text":"No last-ball discipline: they throw their last ball and hand you every ball.","teaches":"STRATEGY 17 and 11: bait the last ball, dodge it, punish with all of them."},"scout":"Wild power with no discipline: catch the Glitter Spin, bait their last ball, then answer with everything.","signs":["DISCO FOREVER","SPIN IT","MIRROR, MIRROR"],"intro":["Dim the lights and drop the beat! It's... the Mirror Ballers!","Disco Dynamo is spinning, and nobody can read that glitter throw!"],"taunt":"Everybody out on the dance floor!","style":"They groove in place, point at the ceiling, and spin into every throw."},{"id":"house-of-catch","name":"THE HOUSE OF CATCH","short":"HOUSE OF CATCH","lvl":"hard","rank":13,"pool":"D","who":"A ballroom house that walks every category, and the category is always catch.","colors":["#9BE7BE","#0B3D2A","#2ECC71","#F4FFF8"],"sig":"#2ECC71","dark":"#0B3D2A","shape":"trophy","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#0B3D2A\" stroke=\"#2ECC71\" stroke-width=\"3\"/><g fill=\"#2ECC71\"><path d=\"M16 11 H32 V17 C32 23 28 26 24 26 C20 26 16 23 16 17 Z\"/><rect x=\"22\" y=\"25\" width=\"4\" height=\"6\"/><rect x=\"17\" y=\"31\" width=\"14\" height=\"5\" rx=\"1\"/></g><g fill=\"none\" stroke=\"#2ECC71\" stroke-width=\"2.4\"><path d=\"M16 13 H11.5 V16 C11.5 19 13.5 21 16.5 21\"/><path d=\"M32 13 H36.5 V16 C36.5 19 34.5 21 31.5 21\"/></g></svg>","emblem":"<g fill=\"#2ECC71\"><path d=\"M16 11 H32 V17 C32 23 28 26 24 26 C20 26 16 23 16 17 Z\"/><rect x=\"22\" y=\"25\" width=\"4\" height=\"6\"/><rect x=\"17\" y=\"31\" width=\"14\" height=\"5\" rx=\"1\"/></g><g fill=\"none\" stroke=\"#2ECC71\" stroke-width=\"2.4\"><path d=\"M16 13 H11.5 V16 C11.5 19 13.5 21 16.5 21\"/><path d=\"M32 13 H36.5 V16 C36.5 19 34.5 21 31.5 21\"/></g>","boss":{"key":"CATCHERINE","stage":"MOTHER CATCHERINE","num":"9","skin":"#6a4029","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"long","hc":"#141010","skin":"#6a4029","ht":1.03,"bw":0.94}},"players":[{"key":"LEGENDARY","num":"1","skin":"#c68a62","build":1.0,"shots":["hook","moon"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#c68a62","ht":1.04,"bw":1.02}},{"key":"DIP","num":"2","skin":"#f1c7a5","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"pony","hc":"#3b2418","skin":"#f1c7a5","ht":0.96,"bw":0.9}},{"key":"HANDS","num":"3","skin":"#5e3b26","build":1.0,"shots":["moon","hook"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#5e3b26","ht":0.97,"bw":0.92}},{"key":"DUCKWALK","num":"5","skin":"#e3ad88","build":1.0,"shots":["hook","hop"],"look":{"g":"m","hs":"crop","hc":"#2a1b12","skin":"#e3ad88","ht":1.0,"bw":1.0}},{"key":"FIERCE","num":"13","skin":"#9a6a48","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"long","hc":"#c2187a","skin":"#9a6a48","ht":0.98,"bw":0.9}},{"key":"RUNWAY","num":"16","skin":"#d6a07a","build":1.0,"shots":["hook","moon"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#d6a07a","ht":1.06,"bw":1.0}},{"key":"CHOP","num":"8","skin":"#7d5236","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"short","hc":"#1a1210","skin":"#7d5236","ht":1.02,"bw":1.04}}],"w":{"patience":0.85,"push":0.25,"fake":0.6,"flank":0.3,"calls":0.6,"lastBall":0.95,"multi":0.1,"catchFirst":0.95,"aimLow":0.6},"sync":0.1,"ab":[{"name":"DIP AND PARTNER CATCH","hook":"rescue","k":{"r":1.6,"partner":1},"sfx":"tell_house_dip","say":"DIP!","tell":"A glowing link between the pair and a \"Dip!\" call.","counter":"Throw at feet (no low catches), target the back partner, or split the pair with two balls.","effect":"The front partner dips under a throw and the partner behind gets a free catch try on the same ball."},{"name":"TENS ACROSS THE BOARD","hook":"tens","k":{},"sfx":"tell_tens","say":"10, 10, 10!","tell":"Tiny \"10\" scorecards pop when they set to catch.","counter":"Accuracy beats heat: aim hips and legs, and never throw chest-high at a set catcher.","effect":"Clean catches at chest height almost never bobble (best hands in the bracket)."}],"rt":{"aware":0.68,"catch":0.8,"acc":0.58,"power":0.36,"foot":0.62,"comp":0.6},"brt":{"aware":0.82,"catch":0.88,"acc":0.7,"power":0.5,"foot":0.72,"comp":0.8},"weak":{"stat":"power","text":"Gloves, not cannons: their throws are slow, and a lone partner loses composure.","teaches":"STRATEGY 5 and 6: aim low, accuracy beats heat."},"scout":"Best hands in the building, moving in pairs: aim at feet, split the pairs, and never feed their chests.","signs":["CATEGORY IS CATCH","TENS ACROSS","MOTHER IS MOTHERING"],"intro":["Category is... catch! Walking for... the House of Catch!","Mother Catcherine is in the building, and the judges are already holding up tens!"],"taunt":"Ten, ten, ten... and you are out!","style":"They move in partnered pairs, dip on the dodge, and vogue between plays."},{"id":"count-downs","name":"THE COUNT-DOWNS","short":"COUNT-DOWNS","lvl":"hard","rank":14,"pool":"D","who":"A goth vampire cabaret, spooky-cute and all-ages, who strike as the clock runs down.","colors":["#2A2233","#B39DDB","#1A1320","#E6DDF7"],"sig":"#B39DDB","dark":"#1A1320","shape":"bat","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#1A1320\" stroke=\"#B39DDB\" stroke-width=\"3\"/><path d=\"M24 17 L22.6 12.5 L21.2 16.8 C17.5 14.6 12.5 13.8 6.5 15.5 C8.6 18.6 9.4 22 8.6 26 C11.2 24.4 14 24.8 15.6 27.4 C17.2 25.2 19.7 25.2 21.2 27.8 C22.2 26.6 23.1 26.4 24 27.2 C24.9 26.4 25.8 26.6 26.8 27.8 C28.3 25.2 30.8 25.2 32.4 27.4 C34 24.8 36.8 24.4 39.4 26 C38.6 22 39.4 18.6 41.5 15.5 C35.5 13.8 30.5 14.6 26.8 16.8 L25.4 12.5 Z\" fill=\"#B39DDB\"/><circle cx=\"24\" cy=\"21.5\" r=\"3.4\" fill=\"#B39DDB\"/></svg>","emblem":"<path d=\"M24 17 L22.6 12.5 L21.2 16.8 C17.5 14.6 12.5 13.8 6.5 15.5 C8.6 18.6 9.4 22 8.6 26 C11.2 24.4 14 24.8 15.6 27.4 C17.2 25.2 19.7 25.2 21.2 27.8 C22.2 26.6 23.1 26.4 24 27.2 C24.9 26.4 25.8 26.6 26.8 27.8 C28.3 25.2 30.8 25.2 32.4 27.4 C34 24.8 36.8 24.4 39.4 26 C38.6 22 39.4 18.6 41.5 15.5 C35.5 13.8 30.5 14.6 26.8 16.8 L25.4 12.5 Z\" fill=\"#B39DDB\"/><circle cx=\"24\" cy=\"21.5\" r=\"3.4\" fill=\"#B39DDB\"/>","boss":{"key":"NOCTURNE","stage":"COUNTESS NOCTURNE","num":"13","skin":"#f3d2b8","build":1.0,"shots":["hook","comet"],"look":{"g":"f","hs":"long","hc":"#141010","skin":"#f3d2b8","ht":1.02,"bw":0.92}},"players":[{"key":"BELFRY","num":"3","skin":"#e9b997","build":1.0,"shots":["hook","comet"],"look":{"g":"m","hs":"spiky","hc":"#141010","skin":"#e9b997","ht":1.02,"bw":0.98}},{"key":"VELVETINE","num":"6","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"long","hc":"#1a1210","skin":"#8a5a3c","ht":0.96,"bw":0.9}},{"key":"MIDNIGHT","num":"12","skin":"#f1c7a5","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#f1c7a5","ht":1.04,"bw":1.06}},{"key":"CANDELABRA","num":"9","skin":"#c68a62","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#b39ddb","skin":"#c68a62","ht":0.95,"bw":0.88}},{"key":"ECHO","num":"1","skin":"#5e3b26","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"locs","hc":"#1a1210","skin":"#5e3b26","ht":1.04,"bw":1.1}},{"key":"GLOOM","num":"7","skin":"#d6a07a","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"pony","hc":"#141010","skin":"#d6a07a","ht":0.96,"bw":0.9}},{"key":"NIGHTSHADE","num":"4","skin":"#eec3a0","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"fade","hc":"#120c0a","skin":"#eec3a0","ht":1.0,"bw":1.0}}],"w":{"patience":0.85,"push":0.6,"fake":0.5,"flank":0.35,"calls":0.3,"lastBall":0.85,"multi":0.75,"catchFirst":0.2,"aimLow":0.5},"sync":0.35,"ab":[{"name":"CAPE SWIRL","hook":"cape","k":{"p":0.6,"cd":180},"sfx":"tell_cape","say":"CAPE SWIRL!","tell":"A cape flap and an organ chord.","counter":"Aim at the legs: the cape only covers the top.","effect":"The cape covers the upper body for 0.3 s, so high throws whiff."},{"name":"MIDNIGHT STRIKE","hook":"midnight","k":{},"sfx":"tell_midnight","say":"MIDNIGHT STRIKE!","tell":"A clock chime that grows louder, and their eyes glow lavender.","counter":"When the chime starts, face the throwers and set to catch one ball.","effect":"Near the end of their 15 s ball control, every holder throws together at a player who is not facing them."}],"rt":{"aware":0.7,"catch":0.4,"acc":0.66,"power":0.7,"foot":0.66,"comp":0.52},"brt":{"aware":0.84,"catch":0.52,"acc":0.8,"power":0.86,"foot":0.8,"comp":0.78},"weak":{"stat":"catch","text":"Capes tangle: they rarely catch, so every ball they face is a dodge.","teaches":"STRATEGY 11: bait the strike, dodge it, then punish while their hands are empty."},"scout":"Midnight strikers who cannot catch: face them when the chime starts, aim at legs, and throw freely.","signs":["FANGS FOR COMING","FANG-TASTIC","GO BATTY"],"intro":["Lights down, capes up... the Count-Downs!","Countess Nocturne is counting down, and when the clock chimes, watch out!"],"taunt":"Three, two, one... you are out!","style":"Cape swirls, gliding out of the shadows, and a cabaret pose before every throw."},{"id":"prickly-pears","name":"THE PRICKLY PEARS","short":"PRICKLY PEARS","lvl":"hard","rank":15,"pool":"D","who":"A desert crew from just outside the Strip: rooted, patient, and sharp when it counts.","colors":["#E7B98F","#2F4F1A","#558B2F","#FF8FB1"],"sig":"#558B2F","dark":"#1F3A12","shape":"cactus","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#1F3A12\" stroke=\"#558B2F\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><g fill=\"#558B2F\"><rect x=\"20\" y=\"9\" width=\"8\" height=\"28\" rx=\"4\"/><rect x=\"11\" y=\"15\" width=\"5\" height=\"12\" rx=\"2.5\"/><rect x=\"11\" y=\"23\" width=\"11\" height=\"4.5\" rx=\"2.2\"/><rect x=\"32\" y=\"13\" width=\"5\" height=\"12\" rx=\"2.5\"/><rect x=\"26\" y=\"21\" width=\"11\" height=\"4.5\" rx=\"2.2\"/></g></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><g fill=\"#558B2F\"><rect x=\"20\" y=\"9\" width=\"8\" height=\"28\" rx=\"4\"/><rect x=\"11\" y=\"15\" width=\"5\" height=\"12\" rx=\"2.5\"/><rect x=\"11\" y=\"23\" width=\"11\" height=\"4.5\" rx=\"2.2\"/><rect x=\"32\" y=\"13\" width=\"5\" height=\"12\" rx=\"2.5\"/><rect x=\"26\" y=\"21\" width=\"11\" height=\"4.5\" rx=\"2.2\"/></g></g>","boss":{"key":"AGAVE","stage":"AUNTIE AGAVE","num":"7","skin":"#9a6a48","build":1.04,"shots":["comet","moon"],"look":{"g":"f","hs":"bun","hc":"#ff8fb1","skin":"#9a6a48","ht":1.0,"bw":1.0}},"players":[{"key":"SAGUARO","num":"1","skin":"#c58c66","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"crop","hc":"#141010","skin":"#c58c66","ht":1.06,"bw":1.1}},{"key":"YUCCA","num":"4","skin":"#f1c7a5","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"long","hc":"#3b2418","skin":"#f1c7a5","ht":0.96,"bw":0.9}},{"key":"JOSHUA","num":"8","skin":"#8a5a3c","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"locs","hc":"#1a1210","skin":"#8a5a3c","ht":1.04,"bw":1.06}},{"key":"OCOTILLO","num":"11","skin":"#d9a481","build":1.0,"shots":["comet","moon"],"look":{"g":"f","hs":"bun","hc":"#ff8fb1","skin":"#d9a481","ht":0.95,"bw":0.9}},{"key":"CHOLLA","num":"13","skin":"#6a4029","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#6a4029","ht":0.97,"bw":0.94}},{"key":"MESQUITE","num":"21","skin":"#e3ad88","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"curly","hc":"#5a3a22","skin":"#e3ad88","ht":1.02,"bw":1.04}},{"key":"SUCCULENT","num":"2","skin":"#eec3a0","build":1.0,"shots":["hook","moon"],"look":{"g":"f","hs":"pony","hc":"#6b4a2a","skin":"#eec3a0","ht":0.95,"bw":0.9}}],"w":{"patience":0.95,"push":0.3,"fake":0.2,"flank":0.3,"calls":0.3,"lastBall":0.98,"multi":0.3,"catchFirst":0.7,"aimLow":0.9},"sync":0.15,"ab":[{"name":"NEEDLE SHOT","hook":"shot","k":{"base":"comet","aim":0.35,"acc":1.2,"speed":1.05},"sfx":"tell_needle","say":"NEEDLE SHOT!","tell":"Spines bristle and a short \"tsst\".","counter":"Jump it, then answer at once: they are rooted and cannot move to dodge.","effect":"A fast, flat, precise throw at the feet."},{"name":"DESERT BLOOM","hook":"bloom","k":{"uses":2,"acc":1.2},"sfx":"tell_bloom","say":"DESERT BLOOM!","tell":"A pink flower opens on their head.","counter":"Do not feed them catchable balls; dodge the bloomed player's next two throws.","effect":"A catcher blooms: their next 2 throws are more accurate."}],"rt":{"aware":0.66,"catch":0.76,"acc":0.7,"power":0.56,"foot":0.3,"comp":0.66},"brt":{"aware":0.8,"catch":0.88,"acc":0.84,"power":0.7,"foot":0.44,"comp":0.86},"weak":{"stat":"foot","text":"Rooted: the slowest dodgers in the bracket.","teaches":"STRATEGY 6: accuracy beats heat, a well-placed throw is enough."},"scout":"Rooted, patient snipers: jump the Needle Shot and punish right away, because they cannot dodge.","signs":["DESERT ROSE","LOOK SHARP","STAY PRICKLY"],"intro":["Straight from the desert, looking sharp... the Prickly Pears!","Auntie Agave has not moved an inch, and she does not need to!"],"taunt":"Hug a cactus, why don't you!","style":"Rooted in place, swaying like cacti in a desert wind; a flower blooms on every catch."},{"id":"duchesses-of-dodge","name":"THE DUCHESSES OF DODGE","short":"DUCHESSES OF DODGE","lvl":"hard","rank":16,"pool":"seed","who":"Drag royalty who rule the court by decree, with big arms and bigger hair.","colors":["#3A1478","#E3D6FF","#9B5CFF","#FF8CC0"],"sig":"#9B5CFF","dark":"#1E0A42","shape":"gem","crest":"<svg viewBox=\"0 0 48 48\" aria-hidden=\"true\"><path d=\"M6 6h36v20c0 9-8 15-18 18C14 41 6 35 6 26z\" fill=\"#1E0A42\" stroke=\"#9B5CFF\" stroke-width=\"3\"/><g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M24 10 L36 21 L24 38 L12 21 Z\" fill=\"#9B5CFF\"/><path d=\"M12 21 H36 M19 21 L24 10 L29 21 L24 38 L19 21\" fill=\"none\" stroke=\"#1E0A42\" stroke-width=\"1.4\"/></g></svg>","emblem":"<g stroke=\"#F4EFE6\" stroke-width=\"1.6\" stroke-linejoin=\"round\" paint-order=\"stroke\"><path d=\"M24 10 L36 21 L24 38 L12 21 Z\" fill=\"#9B5CFF\"/><path d=\"M12 21 H36 M19 21 L24 10 L29 21 L24 38 L19 21\" fill=\"none\" stroke=\"#1E0A42\" stroke-width=\"1.4\"/></g>","boss":{"key":"DODGEWORTH","stage":"HER GRACE, DUCHESS DODGEWORTH","num":"1","skin":"#8f5f40","build":1.1,"shots":["comet","hook"],"look":{"g":"f","hs":"bun","hc":"#c9b6ff","skin":"#8f5f40","ht":1.08,"bw":1.06}},"players":[{"key":"TIARA","num":"2","skin":"#e9b997","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"long","hc":"#c9b6ff","skin":"#e9b997","ht":0.96,"bw":0.9}},{"key":"VELVET","num":"3","skin":"#6a4029","build":1.0,"shots":["comet","moon"],"look":{"g":"m","hs":"fade","hc":"#141010","skin":"#6a4029","ht":1.06,"bw":1.14}},{"key":"ERMINE","num":"5","skin":"#f3d2b8","build":1.0,"shots":["hook","hop"],"look":{"g":"f","hs":"bun","hc":"#e3d6ff","skin":"#f3d2b8","ht":0.95,"bw":0.9}},{"key":"SCEPTER","num":"7","skin":"#c58c66","build":1.0,"shots":["comet","hook"],"look":{"g":"m","hs":"crop","hc":"#2a1b12","skin":"#c58c66","ht":1.05,"bw":1.12}},{"key":"CONTESSA","num":"11","skin":"#5a3826","build":1.0,"shots":["comet","hook"],"look":{"g":"f","hs":"afro","hc":"#1a1210","skin":"#5a3826","ht":0.98,"bw":0.94}},{"key":"MONARCH","num":"12","skin":"#d9a481","build":1.0,"shots":["comet","hop"],"look":{"g":"m","hs":"spiky","hc":"#7a3cff","skin":"#d9a481","ht":1.02,"bw":1.04}},{"key":"VISCOUNT","num":"8","skin":"#b98a6a","build":1.0,"shots":["hook","moon"],"look":{"g":"m","hs":"curly","hc":"#3a2414","skin":"#b98a6a","ht":1.0,"bw":1.02}}],"w":{"patience":0.6,"push":0.65,"fake":0.4,"flank":0.6,"calls":0.5,"lastBall":0.85,"multi":0.6,"catchFirst":0.3,"aimLow":0.5},"sync":0.3,"ab":[{"name":"ROYAL BLOCK-AND-HOLD","hook":"royal","k":{},"sfx":"tell_gem","say":"ROYAL BLOCK!","tell":"A gem glint flashes across the held ball.","counter":"Throw at the Duchess who is NOT holding a ball, or at her feet.","effect":"A Duchess holding a ball blocks incoming throws with it and almost never drops it (two-hand grip, deflect down)."},{"name":"DECREE DOUBLE","hook":"multi","k":{"n":2,"count":24},"sfx":"tell_fan","say":"DECREE DOUBLE!","tell":"A sharp fan snap right before the release.","counter":"On the fan snap, block with a held ball or set to catch one of the two.","effect":"Two big-arm throws at one target together."}],"rt":{"aware":0.6,"catch":0.62,"acc":0.64,"power":0.8,"foot":0.4,"comp":0.58},"brt":{"aware":0.8,"catch":0.8,"acc":0.8,"power":0.94,"foot":0.56,"comp":0.84},"weak":{"stat":"foot","text":"Too regal to run: slow dodgers once their hands are empty.","teaches":"STRATEGY 4 and 7: do not throw into a held ball, wait until they are empty-handed."},"scout":"Big arms and a block that never drops: flank-then-push on the fan snap. Hit them when their hands are empty; they are slow.","signs":["ALL HAIL","CURTSY, DARLING","LONG LIVE DODGE"],"intro":["All rise for royalty! Her Grace... and the Duchesses of Dodge!","Duchess Dodgeworth has arrived, and she never, ever drops the ball, darling!"],"taunt":"Curtsy, then sit down!","style":"A slow, regal glide with gown sweeps and fan flicks. They do not run; they arrive."}];
const WK_BRACKET = {"pools":{"A":["shellebrities","rolling-pins","cosmic-cowpokes"],"B":["plus-ones","sidekicks","jazz-handlers","key-changes"],"C":["feather-weights","skate-expectations","pyramid-schemers","triple-axels"],"D":["mirror-ballers","count-downs","house-of-catch","prickly-pears"]},"seeded":"duchesses-of-dodge"};
const FACT_CARDS = [{"id":"A01","deck":"A","layout":"big","num":"20","count":20,"text":"The 2027 festival celebrates its twentieth anniversary with a weekend of sport in Las Vegas.","spot":"family-hug","vo":"A01","status":"SAFE","voSecs":4.96},{"id":"A02","deck":"A","layout":"big","num":"15","count":15,"text":"2027 marks 15 years of Sin City dodgeball, and the catches keep getting better.","spot":"catch-marquee","vo":"A02","status":"SAFE","voSecs":4.95},{"id":"A03","deck":"A","layout":"big","num":"10,000+","count":10000,"text":"The festival advertises more than 10,000 athletes and 24 sports for one fabulous weekend.","spot":"costume-parade","vo":"A03","status":"SAFE","voSecs":5.46},{"id":"A04","deck":"A","layout":"big","num":"100+","count":100,"text":"Organizers describe over a hundred teams, with past appearances from Canada, England, Australia and Denmark.","spot":"family-hug","vo":"A04","status":"SAFE","voSecs":5.95},{"id":"A05","deck":"A","layout":"big","num":"70","count":70,"text":"It all began in 2008 as a softball weekend with 70 teams.","spot":"dodge-neon","vo":"A05","status":"SAFE","voSecs":3.52},{"id":"A06","deck":"A","layout":"dyk","head":"MLK weekend","text":"Sin City dodgeball lands on MLK weekend every January. Plan your whole winter around it.","spot":"family-hug","vo":"A06","status":"SAFE","voSecs":4.13},{"id":"A07","deck":"A","layout":"quote","quote":"Your integrity is not worth a point.","text":"Hit? Hand up, walk it off.","by":"The league rulebook","spot":"honor-walk","vo":"A07","status":"SAFE","voSecs":3.65},{"id":"A08","deck":"A","layout":"dyk","head":"Catch = back in","text":"A valid catch eliminates the thrower and lets an eligible queued teammate return.","spot":"catch-marquee","vo":"A08","status":"SAFE","voSecs":4.28},{"id":"A09","deck":"A","layout":"dyk","head":"No sting","text":"The rulebook calls for soft rubber balls. Bring your best catching hands.","spot":"dodge-neon","vo":"A09","status":"SAFE","voSecs":4.54},{"id":"A10","deck":"A","layout":"quote","quote":"Put on a statement outfit and take aim.","text":"Costumes are part of the game.","by":"The festival's dodgeball page","spot":"costume-parade","vo":"A10","status":"SAFE","voSecs":3.72},{"id":"A11","deck":"A","layout":"dyk","head":"Three divisions","text":"Three divisions share the courts: Women's, Mixed No Sting, and the all-queer Remix.","spot":"family-hug","vo":"A11","status":"SAFE","voSecs":3.91},{"id":"A12","deck":"A","layout":"quote","quote":"Disco karaoke welcome party","text":"The 2026 welcome-party listing advertised disco karaoke, bringing a musical warmup to the festival weekend.","by":"From the festival's 2026 events list","spot":"disco-karaoke","vo":"A12","exp":true,"status":"SAFE","voSecs":6.27},{"id":"B02","deck":"B","layout":"dyk","head":"BEAREA 51","text":"Co-captained with Robert Rea, 2016 to 2018: bears plus Area 51 aliens.","spot":"family-hug","vo":"B02","status":"GORDON-OK","voSecs":6.0},{"id":"B05","deck":"B","layout":"quote","quote":"For one moment, my universe slowed down","text":"2017, last man on the court, 3 v 1.","by":"Gordon, January 14, 2017","spot":"dodge-neon","vo":"B05","status":"GORDON-OK","voSecs":7.87},{"id":"B07","deck":"B","layout":"quote","quote":"1 minute to spare. I can do anything.","text":"2020: an airport sprint to make the Vegas flight.","by":"Gordon, January 18, 2020","spot":"catch-marquee","vo":"B07","status":"GORDON-OK","voSecs":5.69},{"id":"B10","deck":"B","layout":"big","num":"5th","count":5,"suffix":"th","text":"Smurfin finished 5th out of 72 teams in 2023, after a #2 seed on Day 1.","spot":"costume-parade","vo":"B10","status":"GORDON-OK","voSecs":3.85},{"id":"B13","deck":"B","layout":"quote","quote":"I'm Gordon and I'm trying my best.","text":"2024, age 53. Then they won the match.","by":"Gordon, January 14, 2024","spot":"honor-walk","vo":"B13","status":"GORDON-OK","voSecs":5.54},{"id":"B14","deck":"B","layout":"big","num":"#1","count":1,"prefix":"#","text":"2025: the #1 seed after an undefeated Day 1, then a top 8 run.","spot":"catch-marquee","vo":"B14","status":"GORDON-OK","voSecs":4.04},{"id":"S01","deck":"A","layout":"dyk","head":"Thank you, Staff!","text":"Thank you, Alexandra Bustamante, Jamell Dorton, Casey Flammond, Val Horton, Jake Mason, Anh Phan, Brendan Tickner, Chris Yeh and the whole Sin City Dodgeball staff. They plan the brackets, run the courts and welcome everyone in.","spot":"staff-thanks","vo":"S01","status":"GORDON-OK","voSecs":12.17}];
// @@P2-DATA-END
// ---------------------------------------------------------------- color utils
function hex2rgb(h) { h = String(h || '#888').replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function lum(h) { const c = hex2rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
function contrast(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function shade(h, f) { const c = hex2rgb(h).map(v => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)))); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); }
function kitFrom(colors) {
  const c = (colors && colors.length ? colors : DEFAULT_LOOK.colors).slice();
  while (c.length < 4) c.push(c[c.length - 1]);
  const base = c[0];
  const others = [c[1], c[2], c[3]];
  let num = c[1];
  if (contrast(num, base) < 2.6) num = others.slice().sort((a, b) => contrast(b, base) - contrast(a, base))[0];
  let trim = c[1]; if (contrast(trim, base) < 1.4) trim = c[3];
  let shorts = c[1]; if (contrast(shorts, base) < 1.3) shorts = c[3];
  let accent = c[2]; if (contrast(accent, base) < 1.3) accent = c[3];
  const outline = lum(base) > 0.5 ? shade(trim, -0.35) : '#120818';
  return { base, trim, num, shorts, accent, extra: c[3], outline, all: c };
}

// Lights Out: spec from the KBS guide. Day One: Sunset Pink 0 to 22% into Pool Aqua by 55%, white pool light, navy numbers with a white outline.
// Playoff: Final Black with Pinstripe Purple lines, fading into Deep Water navy from 45% to 75%, solid Boss Gold numbers (black and gold lead).
function lightsOutKit(colors, playoff) {
  const k = kitFrom(colors); k.special = 'lightsout';
  if (playoff) return Object.assign(k, { variant: 'playoff', base: '#111111', num: '#F2B23A', trim: '#7A3FC2', shorts: '#111111', accent: '#F2B23A', outline: '#120818', sleeve: '#111111', deep: '#0A2F72', all: ['#111111', '#7A3FC2', '#0A2F72', '#F2B23A'] });
  return Object.assign(k, { variant: 'dayone', base: '#38D6F5', num: '#14254F', trim: '#F9B4D6', shorts: '#14254F', accent: '#F2B23A', outline: '#ffffff', sleeve: '#F9B4D6' });
}
const LO_BG = {};
function poolLight(ctx, w, y0, y1, alpha, seed) {
  // a soft white water-caustic network: a jittered lattice joined by curved strands, drawn twice (glow, then core)
  const R = seeded(seed), cols = 11, rows = Math.max(3, Math.round((y1 - y0) / (w / cols))), dx = w / cols, dy = (y1 - y0) / rows, P = [];
  for (let j = 0; j <= rows; j++) { P[j] = []; for (let i = 0; i <= cols; i++) P[j][i] = [i * dx + (j % 2 ? dx * 0.5 : 0) + (R() - 0.5) * dx * 0.7, y0 + j * dy + (R() - 0.5) * dy * 0.7]; }
  const strand = (a, b) => { const mx = (a[0] + b[0]) / 2 + (R() - 0.5) * dx * 0.5, my = (a[1] + b[1]) / 2 + (R() - 0.5) * dy * 0.5; ctx.moveTo(a[0], a[1]); ctx.quadraticCurveTo(mx, my, b[0], b[1]); };
  ctx.beginPath();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { if (i < cols) strand(P[j][i], P[j][i + 1]); if (j < rows) strand(P[j][i], P[j + 1][i]); if (j < rows && i < cols && R() < 0.5) strand(P[j][i], P[j + 1][i + 1]); }
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#ffffff';
  ctx.globalAlpha = alpha * 0.35; ctx.lineWidth = 7; ctx.stroke();
  ctx.globalAlpha = alpha; ctx.lineWidth = 2.2; ctx.stroke(); ctx.restore();
}
function lightsOutBody(w, h, variant) {
  const key = variant + w + 'x' + h; if (LO_BG[key]) return LO_BG[key];
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const ctx = cv.getContext('2d');
  if (variant === 'playoff') {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#111111'); g.addColorStop(0.45, '#111111'); g.addColorStop(0.75, '#0A2F72'); g.addColorStop(1, '#0A2F72');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // purple pinstripes from the collar, fading out with the black between 45% and 75%
    const s = ctx.createLinearGradient(0, 0, 0, h); s.addColorStop(0, 'rgba(122,63,194,0.8)'); s.addColorStop(0.45, 'rgba(122,63,194,0.7)'); s.addColorStop(0.75, 'rgba(122,63,194,0)');
    ctx.fillStyle = s; for (let x = 6; x < w; x += 22) ctx.fillRect(x, 0, 2, h);
    // pool light under the lights-out fade
    ctx.save(); const m = ctx.createLinearGradient(0, h * 0.4, 0, h); m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.45, 'rgba(0,0,0,1)'); ctx.globalCompositeOperation = 'source-over';
    const lc = document.createElement('canvas'); lc.width = w; lc.height = h; const l = lc.getContext('2d'); poolLight(l, w, h * 0.35, h + 20, 0.5, 2027);
    l.globalCompositeOperation = 'destination-in'; l.fillStyle = m; l.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.55; ctx.drawImage(lc, 0, 0); ctx.restore();
    ctx.fillStyle = '#111111'; ctx.fillRect(0, 0, w, 12);   // black collar
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#F9B4D6'); g.addColorStop(0.22, '#F9B4D6'); g.addColorStop(0.55, '#38D6F5'); g.addColorStop(1, '#38D6F5');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    poolLight(ctx, w, -10, h + 10, 0.5, 627);
    ctx.fillStyle = '#F9B4D6'; ctx.fillRect(0, 0, w, 12);   // pink collar
  }
  LO_BG[key] = cv; return cv;
}

// ---------------------------------------------------------------- canvas textures
function canvasTex(w, h, draw, q = 1) {
  // q > 1 backs the texture with a denser canvas (PC native: crowd signs and banners stay sharp at 1440p and 4K); draw code keeps logical w x h
  const cv = document.createElement('canvas'); cv.width = Math.round(w * q); cv.height = Math.round(h * q);
  const ctx = cv.getContext('2d'); if (q !== 1) ctx.scale(q, q); draw(ctx, w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = q > 1 ? 8 : 4;
  t.userData.redraw = (fn) => { fn(ctx, w, h); t.needsUpdate = true; };
  return t;
}
const DISP = "700 {s}px Teko, 'Arial Narrow', Impact, sans-serif";
function font(s) { return DISP.replace('{s}', s); }
function drawJersey(ctx, w, h, kit, name, num, boss) {
  ctx.clearRect(0, 0, w, h);
  if (kit.special === 'lightsout') {
    // Lights Out: the sublimated body is the whole design (no side panels or hem bands); numbers and nameplate below keep the shared code
    ctx.drawImage(lightsOutBody(w, h, kit.variant), 0, 0);
  } else {
  ctx.fillStyle = kit.base; ctx.fillRect(0, 0, w, h);
  // subtle sublimated texture: diagonal pinstripes
  ctx.save(); ctx.globalAlpha = 0.07; ctx.strokeStyle = lum(kit.base) > 0.5 ? '#000' : '#fff'; ctx.lineWidth = 3;
  for (let x = -h; x < w; x += 14) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + h, h); ctx.stroke(); }
  ctx.restore();
  // side panels at u=0.25 and 0.75
  ctx.fillStyle = kit.trim;
  for (const cx of [w * 0.25, w * 0.75]) { ctx.fillRect(cx - 22, 0, 44, h); }
  ctx.fillStyle = kit.accent;
  for (const cx of [w * 0.25, w * 0.75]) { ctx.fillRect(cx - 4, 0, 8, h); }
  // collar and hem
  ctx.fillStyle = kit.trim; ctx.fillRect(0, 0, w, 14); ctx.fillRect(0, h - 16, w, 16);
  ctx.fillStyle = kit.accent; ctx.fillRect(0, 14, w, 4); ctx.fillRect(0, h - 20, w, 4);
  if (kit.wc) wcPattern(ctx, w, h, kit);
  }
  // back: nameplate (arched, auto-fit) and big number, centered at u = 0.5
  const cx = w * 0.5;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const nm = kit.wc ? '' : name.toUpperCase();   // World Champions: numbers only (WDBF 2026 Foam 2.3.2 / Cloth 6.2 ask for a number, not a name)
  let fs = 46; ctx.font = font(fs);
  const maxW = w * 0.34;
  let tw = ctx.measureText(nm).width;
  const sx = tw > maxW ? maxW / tw : 1;
  // arc the letters
  const arc = Math.min(0.5, nm.length * 0.035);
  ctx.save(); ctx.translate(cx, 64);
  const letters = nm.split('');
  const widths = letters.map(l => ctx.measureText(l).width * sx);
  const total = widths.reduce((a, b) => a + b, 0);
  let acc = -total / 2;
  letters.forEach((l, i) => {
    const mid = acc + widths[i] / 2; acc += widths[i];
    const t = total ? mid / (total / 2) : 0;
    ctx.save(); ctx.translate(mid, -Math.cos(t * arc * 2) * 10 + 10); ctx.rotate(t * arc * 0.35); ctx.scale(sx, 1);
    ctx.lineWidth = 5; ctx.strokeStyle = kit.outline; ctx.strokeText(l, 0, 0);
    ctx.fillStyle = kit.num; ctx.fillText(l, 0, 0); ctx.restore();
  });
  ctx.restore();
  fs = num.length > 2 ? 120 : 150; ctx.font = font(fs);
  let nw = ctx.measureText(num).width; const nsx = nw > w * 0.3 ? (w * 0.3) / nw : 1;
  ctx.save(); ctx.translate(cx, h - 34); ctx.scale(nsx, 1);
  ctx.lineWidth = 12; ctx.strokeStyle = kit.outline; ctx.strokeText(num, 0, 0);
  ctx.lineWidth = 5; ctx.strokeStyle = kit.accent; ctx.strokeText(num, 0, 0);
  ctx.fillStyle = kit.num; ctx.fillText(num, 0, 0);
  ctx.restore();
  // front (u = 0 and 1): small number plus crown mark
  ctx.font = font(72);
  for (const fx of [0, w]) {
    ctx.lineWidth = 7; ctx.strokeStyle = kit.outline; ctx.strokeText(num, fx, h - 46);
    ctx.fillStyle = kit.num; ctx.fillText(num, fx, h - 46);
    if (!kit.wc) crown(ctx, fx, 64, 22, kit.accent, kit.outline);   // the crown is FINAL BOSS's mark
  }
  if (kit.wc) {
    // over the heart: the 3-letter code, small; Team USA adds a tiny "BKK 26" under it (Gordon's hidden touch). No stars.
    ctx.textAlign = 'center';
    for (const fx of [36, w + 36]) {
      ctx.font = font(30); ctx.lineWidth = 4; ctx.strokeStyle = kit.outline; ctx.strokeText(kit.wc.code, fx, 72); ctx.fillStyle = kit.num; ctx.fillText(kit.wc.code, fx, 72);
      if (kit.wc.bkk) { ctx.font = font(15); ctx.fillStyle = kit.trim === kit.base ? kit.num : kit.trim; ctx.fillText('BKK 26', fx, 88); }
    }
  }
  if (boss) { ctx.fillStyle = '#ff3fa1'; ctx.globalAlpha = 0.85; for (let i = 0; i < 9; i++) ctx.fillRect(Math.random() * w, Math.random() * h, 18 + Math.random() * 40, 4); ctx.globalAlpha = 1; }
}
function wcPattern(ctx, w, h, kit) {
  // JERSEYS.md s4: band, hoop, stripes, sash, chevron on the same 512 x 256 canvas (front at u = 0 and 1, back at u = 0.5). tartanCuff (M) is skipped.
  const P = kit.wc.pc, c0 = P[0], seg = (y, hh) => { const n = P.length, s = hh / n; P.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, y + i * s, w, s + 0.5); }); };
  ctx.save();
  switch (kit.pattern) {
    case 'band': seg(h * 0.30, h * 0.20); break;
    case 'hoop': seg(h * 0.42, 12); break;
    case 'stripes': ctx.fillStyle = c0; for (let k = 0; k < 14; k++) ctx.fillRect(k * w / 14 + w / 56, 18, w / 28, h - 38); break;
    case 'sash': for (const o of [0, -w]) { ctx.beginPath(); ctx.moveTo(o + w * 0.82, 18); ctx.lineTo(o + w * 0.90, 18); ctx.lineTo(o + w * 1.16, h - 20); ctx.lineTo(o + w * 1.08, h - 20); ctx.closePath(); ctx.fillStyle = c0; ctx.fill(); if (P[1]) { ctx.strokeStyle = P[1]; ctx.lineWidth = 3; ctx.stroke(); } } break;
    case 'panels': ctx.fillStyle = c0; for (const u of [0.25, 0.75]) ctx.fillRect(w * (u - 0.045), 18, w * 0.09, h - 38); break;   // side panels (France, photo 2024)
    case 'chevron': ctx.strokeStyle = c0; ctx.lineWidth = 14; ctx.lineJoin = 'miter'; for (const fx of [0, w]) { ctx.beginPath(); ctx.moveTo(fx - 70, 16); ctx.lineTo(fx, 86); ctx.lineTo(fx + 70, 16); ctx.stroke(); } break;
    default: break;
  }
  // the hidden flag stripe inside the collar (Gordon's jersey taste): a 3 px band of the nation's flag colors along the neckline
  const F = kit.wc.flag, sw = 18; for (let x = 0, i = 0; x < w; x += sw, i++) { ctx.fillStyle = F[i % F.length]; ctx.fillRect(x, 0, sw, 3); }
  ctx.restore();
}
function crown(ctx, x, y, s, fill, stroke) {
  ctx.save(); ctx.translate(x, y); ctx.beginPath();
  ctx.moveTo(-s, s * 0.6); ctx.lineTo(-s, -s * 0.3); ctx.lineTo(-s * 0.5, s * 0.1); ctx.lineTo(0, -s * 0.6); ctx.lineTo(s * 0.5, s * 0.1); ctx.lineTo(s, -s * 0.3); ctx.lineTo(s, s * 0.6); ctx.closePath();
  ctx.lineWidth = Math.max(3, s * 0.18); ctx.strokeStyle = stroke; ctx.stroke(); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
}
function drawSock(ctx, w, h, kit) {
  ctx.fillStyle = kit.base === '#ffffff' || lum(kit.base) > 0.8 ? '#ffffff' : kit.base; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = kit.trim; ctx.fillRect(0, h * 0.18, w, h * 0.16);
  ctx.fillStyle = kit.accent; ctx.fillRect(0, h * 0.42, w, h * 0.1);
  ctx.fillStyle = kit.trim; ctx.fillRect(0, h * 0.6, w, h * 0.08);
}
function radialTex(stops, size = 128) {
  return canvasTex(size, size, (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    stops.forEach(([o, col]) => g.addColorStop(o, col)); c.fillStyle = g; c.fillRect(0, 0, w, h);
  });
}
function starTex() {
  return canvasTex(256, 256, (c, w, h) => {
    c.translate(w / 2, h / 2);
    const spikes = 12;
    const path = (R, r, jit) => { c.beginPath(); for (let i = 0; i < spikes * 2; i++) { const a = i / (spikes * 2) * Math.PI * 2; const rr = (i % 2 ? r : R * (1 - jit * ((i * 37) % 7) / 7)); c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } c.closePath(); };
    path(124, 52, 0.35); c.fillStyle = '#ffc83d'; c.fill();
    path(96, 40, 0.3); c.fillStyle = '#ffffff'; c.fill();
    c.lineWidth = 6; c.strokeStyle = '#ff3b2f'; path(124, 52, 0.35); c.stroke();
  });
}
function sparkleTex() {
  return canvasTex(64, 64, (c, w, h) => {
    c.translate(32, 32); c.fillStyle = '#fff';
    c.beginPath(); c.moveTo(0, -30); c.quadraticCurveTo(4, -4, 30, 0); c.quadraticCurveTo(4, 4, 0, 30); c.quadraticCurveTo(-4, 4, -30, 0); c.quadraticCurveTo(-4, -4, 0, -30); c.fill();
  });
}
function crownTex() { return canvasTex(64, 64, (c) => { crown(c, 32, 40, 30, '#ffffff', '#ffffff'); }); }
function pixelTex() { return canvasTex(64, 64, (c) => { c.fillStyle = '#fff'; for (const [x, y] of [[8, 8], [28, 8], [48, 8], [18, 28], [38, 28], [8, 48], [28, 48], [48, 48]]) c.fillRect(x, y, 12, 12); }); }
function teamFootTex(team) {
  // the ground marker carries the team shape: a crown-notched ring for FINAL BOSS, a stepped pixel ring for the Glitches
  return canvasTex(128, 128, (c) => {
    c.strokeStyle = '#fff'; c.fillStyle = '#fff';
    if (team === 0) { c.lineWidth = 9; c.beginPath(); c.arc(64, 64, 46, 0, Math.PI * 2); c.stroke(); for (const a of [-0.55, 0, 0.55]) { const x = 64 + Math.sin(a) * 46, y = 64 - Math.cos(a) * 46; c.beginPath(); c.moveTo(x - 9, y + 4); c.lineTo(x, y - 14); c.lineTo(x + 9, y + 4); c.closePath(); c.fill(); } }
    else { const st = [[44, 14], [30, 22], [22, 30], [14, 44]]; c.lineWidth = 0; for (let k = 0; k < 4; k++) { const sx = k % 2 ? 1 : -1, sy = k < 2 ? 1 : -1; for (const [dx, dy] of st) { c.fillRect(64 + sx * dx - 5, 64 + sy * dy - 5, 10, 10); } c.fillRect(64 - 5 + sx * 48, 59, 10, 10); c.fillRect(59, 64 - 5 + sy * 48, 10, 10); } }
  });
}
function ringTex() {
  return canvasTex(128, 128, (c, w, h) => { c.strokeStyle = '#fff'; c.lineWidth = 10; c.beginPath(); c.arc(64, 64, 52, 0, Math.PI * 2); c.stroke(); });
}
function ballTex() {
  return canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#e0262b'; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) { const x = Math.random() * w, y = Math.random() * h, r = 1 + Math.random() * 2.2; c.fillStyle = Math.random() < 0.5 ? 'rgba(120,0,10,.35)' : 'rgba(255,140,140,.25)'; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(80,0,20,.55)'; c.fillRect(0, h / 2 - 3, w, 6);
    // Broad ivory seams make the red ball readable in motion and against the maple.
    c.fillStyle = '#fff6dc'; c.fillRect(0, h * .23, w, 6); c.fillRect(0, h * .72, w, 6);
    c.fillRect(w * .18, h / 2 - 16, 36, 8);
  });
}

// ---------------------------------------------------------------- shaders: toon rim + outline
const RIM = { color: { value: new THREE.Color('#8f5cff') }, strength: { value: 0.9 } };
const GRAD = (() => { const d = new Uint8Array([70, 70, 70, 255, 160, 160, 160, 255, 255, 255, 255, 255]); const t = new THREE.DataTexture(d, 3, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
function toon(color, map) {
  const m = new THREE.MeshToonMaterial({ color, gradientMap: GRAD, map: map || null });
  m.onBeforeCompile = (s) => {
    s.uniforms.rimColor = RIM.color; s.uniforms.rimStrength = RIM.strength;
    s.fragmentShader = 'uniform vec3 rimColor; uniform float rimStrength;\n' + s.fragmentShader.replace('#include <opaque_fragment>',
      'float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.6);\n outgoingLight += rimColor * rimF * rimStrength * smoothstep(0.0, 1.0, normal.y * 0.5 + 0.6);\n#include <opaque_fragment>');
  };
  return m;
}
const OUTLINE_W = { value: 0.022 };
const OUTLINE_MATS = {};
function outlineMat(col) {
  if (OUTLINE_MATS[col]) return OUTLINE_MATS[col];
  const m = new THREE.MeshBasicMaterial({ color: col, side: THREE.BackSide });
  m.onBeforeCompile = (s) => { s.uniforms.uOut = OUTLINE_W; s.vertexShader = 'uniform float uOut;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = vec3(position) + normal * uOut;'); };
  OUTLINE_MATS[col] = m; return m;
}
function part(geo, mat, parent, pos, outline = '#120818') {
  const m = new THREE.Mesh(geo, mat); if (pos) m.position.set(pos[0], pos[1], pos[2]);
  parent.add(m);
  if (outline) { const o = new THREE.Mesh(geo, outlineMat(outline)); m.add(o); }
  return m;
}

// ---------------------------------------------------------------- shared geometry
const GEO = {};
function geos() {
  if (GEO.ok) return GEO;
  GEO.torso = new THREE.CylinderGeometry(0.31, 0.25, 0.64, 16, 1); GEO.torso.translate(0, 0.32, 0);
  GEO.shorts = new THREE.CylinderGeometry(0.27, 0.29, 0.28, 14, 1); GEO.shorts.translate(0, -0.08, 0);
  GEO.head = new THREE.SphereGeometry(0.25, 18, 14);
  GEO.hair = new THREE.SphereGeometry(0.262, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  GEO.crop = new THREE.SphereGeometry(0.256, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.42);
  GEO.band = new THREE.CylinderGeometry(0.258, 0.258, 0.07, 18, 1, true);
  GEO.pony = new THREE.CapsuleGeometry(0.07, 0.22, 4, 8);
  GEO.visor = new THREE.BoxGeometry(0.42, 0.11, 0.2);
  GEO.neck = new THREE.CylinderGeometry(0.09, 0.1, 0.12, 10);
  GEO.shoulder = new THREE.SphereGeometry(0.135, 12, 10);
  GEO.upper = new THREE.CapsuleGeometry(0.085, 0.2, 4, 10); GEO.upper.translate(0, -0.15, 0);
  GEO.sleeve = new THREE.CylinderGeometry(0.11, 0.1, 0.14, 12); GEO.sleeve.translate(0, -0.06, 0);
  GEO.fore = new THREE.CapsuleGeometry(0.075, 0.18, 4, 10); GEO.fore.translate(0, -0.13, 0);
  GEO.hand = new THREE.SphereGeometry(0.09, 10, 8);
  GEO.thigh = new THREE.CapsuleGeometry(0.11, 0.2, 4, 10); GEO.thigh.translate(0, -0.18, 0);
  GEO.shin = new THREE.CapsuleGeometry(0.085, 0.22, 4, 10); GEO.shin.translate(0, -0.17, 0);
  GEO.sock = new THREE.CylinderGeometry(0.093, 0.088, 0.2, 12, 1, true); GEO.sock.translate(0, -0.25, 0);
  GEO.shoe = new THREE.BoxGeometry(0.16, 0.1, 0.3); GEO.shoe.translate(0, -0.37, 0.05);
  GEO.crown = (() => { const g = new THREE.CylinderGeometry(0.2, 0.17, 0.16, 5, 1, true); return g; })();
  GEO.cape = (() => { const g = new THREE.PlaneGeometry(0.62, 0.95, 4, 6); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 + (0.475 - y) * 0.45; p.setX(i, p.getX(i) * k); p.setZ(i, -Math.pow(p.getX(i) * 1.4, 2) * 0.25 - (0.475 - y) * 0.05); } g.translate(0, -0.47, 0); g.computeVertexNormals(); return g; })();
  GEO.ball = new THREE.SphereGeometry(BALL_R, 24, 16);
  GEO.plane = new THREE.PlaneGeometry(1, 1);
  GEO.ok = true; return GEO;
}

// ---------------------------------------------------------------- character

function drawWater(c, w, h) {
  const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#2fd0e8'); g.addColorStop(1, '#1aa8d8'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 2; const ts = w / 8;
  for (let x = 0; x <= w; x += ts) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
  for (let y = 0; y <= h; y += ts) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
}
function causticTexture() {
  // tileable cellular (F2 - F1) web: bright caustic lines
  const n = 256, cells = 7, pts = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) pts.push([(i + Math.random()) / cells, (j + Math.random()) / cells]);
  const cv = document.createElement('canvas'); cv.width = cv.height = n; const c = cv.getContext('2d'); const img = c.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n, v = y / n; let f1 = 9, f2 = 9;
    for (const p of pts) for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const dx = p[0] + ox - u, dy = p[1] + oy - v; const d = dx * dx + dy * dy; if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
    const e = Math.sqrt(f2) - Math.sqrt(f1); const k = Math.max(0, 1 - e * 22); const a = Math.pow(k, 2.2) * 255; const i = (y * n + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a;
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function speedTex() {
  return canvasTex(256, 256, (c, w, h) => {
    c.translate(w / 2, h / 2);
    for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2 + (i % 3) * 0.05; const r0 = 40 + (i % 4) * 8, r1 = 124 - (i % 5) * 6; const wd = 3 + (i % 3) * 2;
      c.save(); c.rotate(a); const g = c.createLinearGradient(r0, 0, r1, 0); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.4, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.beginPath(); c.moveTo(r0, 0); c.lineTo(r1, -wd); c.lineTo(r1, wd); c.closePath(); c.fill(); c.restore(); }
  });
}
function glitchGlyph(c, x, y, s, col) {
  // a pixel skull-ish glitch mark (fictional team emblem)
  const px = s / 4, rows = ['.####.', '######', '#.##.#', '######', '.#..#.', '.####.'];
  c.save(); c.translate(x - px * 3, y - px * 3); c.fillStyle = col;
  rows.forEach((r, j) => r.split('').forEach((ch, i) => { if (ch === '#') c.fillRect(i * px, j * px, px - 0.5, px - 0.5); }));
  c.restore();
}

// ---------------------------------------------------------------- hi-fi athletes (merged per-bone meshes, faces, expressions)
const APPEAR = {
  FIORE: { g: 'f', hs: 'pixie', hc: '#3b2418', skin: '#e3ad88', ht: 0.95, bw: 0.9, eye: '#5a3a1a' },
  YOU: { g: 'f', hs: 'cap', hc: '#1b1210', skin: '#c68a62', ht: 0.99, bw: 0.97, eye: '#3a2412' },
  HAWKINS: { g: 'm', hs: 'curly', hc: '#3a2414', skin: '#c58c66', ht: 1.0, bw: 1.0, eye: '#4a2a12' },
  BELLAMY: { g: 'm', hs: 'crop', hc: '#141010', skin: '#6a4029', ht: 1.03, bw: 1.14, eye: '#2a1608' },
  'BELLAMY III': { g: 'm', hs: 'fade', hc: '#120c0a', skin: '#8a5a3c', ht: 1.05, bw: 1.04, eye: '#2a1608' },
  REED: { g: 'f', hs: 'long', hc: '#7a4a24', skin: '#e9b997', ht: 0.96, bw: 0.9, eye: '#4a6a3a' },
  KRAMER: { g: 'm', hs: 'spiky', hc: '#8a5a2a', skin: '#eec3a0', ht: 1.02, bw: 1.06, eye: '#3d5a7a' },
  KETCHUM: { g: 'm', hs: 'cap', hc: '#2a1a10', skin: '#d6a07a', ht: 1.01, bw: 1.02, eye: '#3a2412' },
  BENEDETTO: { g: 'm', hs: 'bun', hc: '#4a2c1a', skin: '#a8714c', ht: 1.04, bw: 1.08, eye: '#3a2412' },   // a neutral look, no likeness; a silhouette no teammate has (bun)
  NERF: { g: 'm', hs: 'mohawk', hc: '#a6f23a', skin: '#b98a6a', ht: 1.0, bw: 1.02 },
  LAG: { g: 'm', hs: 'locs', hc: '#1a1210', skin: '#5e3b26', ht: 1.06, bw: 1.12 },
  PATCH: { g: 'f', hs: 'pony', hc: '#5fd3e0', skin: '#e8b996', ht: 0.95, bw: 0.9 },
  'GLITCH KING': { g: 'm', hs: 'spiky', hc: '#e8e8f0', skin: '#7a5a9a', ht: 1.0, bw: 1.18 },
  PING: { g: 'f', hs: 'afro', hc: '#1a1210', skin: '#7d5236', ht: 0.97, bw: 0.92 },
  BUG: { g: 'm', hs: 'cap', hc: '#2a1a10', skin: '#c99272', ht: 1.0, bw: 1.0 },
  CRASH: { g: 'm', hs: 'fade', hc: '#1a1210', skin: '#9a6a48', ht: 1.04, bw: 1.16 },
  SPAM: { g: 'f', hs: 'bun', hc: '#ff3fa1', skin: '#f1c7a5', ht: 0.94, bw: 0.88 },
};
const FACE_W = 512, FACE_H = 256, JERSEY_H = 272;
const WHITE_UV = [0.5, 6 / JERSEY_H];
const FACE_WHITE_UV = [3 / FACE_W, 1 - 3 / FACE_H];
const RIM_U = { color: { value: new THREE.Color('#9a6bff') }, strength: { value: 0.75 }, warm: { value: new THREE.Color('#ffb070') } };
// per-team rim light: the home side keeps the arena's warm rim, the Glitches get a cool lime edge, so the two teams separate at a glance
const RIM_T1 = { color: { value: new THREE.Color('#b6ff5a') }, strength: { value: 0.8 } };
// soft shoulder tone curve (soft-look 12/6): linear through the mid-tones, so faces, kits and court keep their color and saturation
// (ACES in r159 greyed the maple and the kits, and there is no AgX yet), then a smooth exponential roll-off above 0.8 on the brightest channel,
// hue-preserving, easing very hot values toward white. Faces stay in the mid-tones; nothing clips to white plastic.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
  'vec3 CustomToneMapping( vec3 color ) { color *= toneMappingExposure; float m = max( color.r, max( color.g, color.b ) ); const float k = 0.8;\n' +
  ' if ( m > k ) { float n = k + ( 1.0 - k ) * ( 1.0 - exp( -( m - k ) / ( 1.0 - k ) ) ); color *= n / m; color = mix( color, vec3( n ), 0.35 * smoothstep( 1.2, 3.5, m ) ); }\n' +
  ' return color; }');
function rimify(m, U = RIM_U) {
  m.onBeforeCompile = (s) => {
    s.uniforms.rimColor = U.color; s.uniforms.rimStrength = U.strength;
    s.fragmentShader = 'uniform vec3 rimColor; uniform float rimStrength;\n' + s.fragmentShader.replace('#include <opaque_fragment>',
      'float rimF = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);\noutgoingLight += rimColor * rimF * rimStrength;\noutgoingLight += diffuseColor.rgb * vec3(1.0, 0.62, 0.46) * 0.15;\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'rim2';
  return m;
}
let FABRIC = null;
function fabricNormal() {
  if (FABRIC) return FABRIC;
  // athletic mesh: a grid of tiny dimples encoded as a tangent-space normal map
  const n = 64, cv = document.createElement('canvas'); cv.width = cv.height = n; const c = cv.getContext('2d'); const img = c.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const cx = (x % 8) - 3.5, cy = (y % 8) - 3.5, r = Math.hypot(cx, cy); const k = r < 2.6 ? (2.6 - r) / 2.6 : 0;
    const nx = -cx / 3.5 * k * 0.8, ny = cy / 3.5 * k * 0.8; const i = (y * n + x) * 4;
    img.data[i] = 128 + nx * 127; img.data[i + 1] = 128 + ny * 127; img.data[i + 2] = 255; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  FABRIC = new THREE.CanvasTexture(cv); FABRIC.wrapS = FABRIC.wrapT = THREE.RepeatWrapping; FABRIC.repeat.set(10, 5);
  return FABRIC;
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _n3 = new THREE.Matrix3();
function P(list, geo, o) {
  _e.set(...(o.rot || [0, 0, 0])); _q.setFromEuler(_e);
  _m4.compose(_v.set(...(o.pos || [0, 0, 0])), _q, _s.set(...(o.scl || [1, 1, 1])));
  list.push({ geo, m: _m4.clone(), key: o.key, uv: o.uv || 'white', uvMap: o.uvMap });
}
function mergeParts(list, whiteUV) {
  let nv = 0, ni = 0;
  for (const p of list) { nv += p.geo.attributes.position.count; ni += p.geo.index ? p.geo.index.count : p.geo.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), col = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  const ranges = []; let vo = 0, io = 0;
  for (const p of list) {
    const g = p.geo, pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv; const cnt = pa.count;
    _n3.getNormalMatrix(p.m);
    for (let i = 0; i < cnt; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(p.m); pos.set([_v.x, _v.y, _v.z], (vo + i) * 3);
      _v.fromBufferAttribute(na, i).applyMatrix3(_n3).normalize(); nor.set([_v.x, _v.y, _v.z], (vo + i) * 3);
      if (p.uv === 'own' && ua) { let u = ua.getX(i), w = ua.getY(i); if (p.uvMap) [u, w] = p.uvMap(u, w); uv[(vo + i) * 2] = u; uv[(vo + i) * 2 + 1] = w; }
      else { uv[(vo + i) * 2] = whiteUV[0]; uv[(vo + i) * 2 + 1] = whiteUV[1]; }
    }
    if (g.index) { const ia = g.index.array; for (let k = 0; k < ia.length; k++) idx[io + k] = ia[k] + vo; io += ia.length; }
    else { for (let k = 0; k < cnt; k++) idx[io + k] = vo + k; io += cnt; }
    ranges.push({ key: p.key, start: vo, count: cnt }); vo += cnt;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere(); out.userData.ranges = ranges;
  return out;
}
const _c = new THREE.Color();
function paintGeo(geo, pal) {
  const col = geo.attributes.color;
  for (const r of geo.userData.ranges) { _c.set(pal[r.key] || '#ff00ff'); for (let i = r.start; i < r.start + r.count; i++) col.setXYZ(i, _c.r, _c.g, _c.b); }
  col.needsUpdate = true;
}
const HG = {};
function hifiGeos() {
  if (HG.ok) return HG;
  const lathe = (pts, seg = 22) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  HG.torsoM = lathe([[0.001, -0.03], [0.262, -0.02], [0.272, 0.1], [0.292, 0.24], [0.338, 0.4], [0.368, 0.52], [0.345, 0.6], [0.23, 0.67], [0.11, 0.705], [0.001, 0.71]]);   // men's cut: straight from the hem, broad through the chest
  HG.torsoF = lathe([[0.001, -0.03], [0.285, -0.02], [0.262, 0.08], [0.228, 0.22], [0.258, 0.36], [0.298, 0.47], [0.29, 0.58], [0.19, 0.66], [0.085, 0.695], [0.001, 0.70]]);   // women's cut: fitted at the waist, a little fuller at the hip and chest
  HG.shorts = lathe([[0.001, 0.12], [0.27, 0.12], [0.3, 0.0], [0.315, -0.12], [0.001, -0.12]], 20);
  HG.sph = new THREE.SphereGeometry(1, 20, 14);
  HG.sphLo = new THREE.SphereGeometry(1, 12, 9);
  HG.head = new THREE.SphereGeometry(0.27, 28, 20);
  HG.cap = (t) => new THREE.SphereGeometry(1, 24, 10, 0, Math.PI * 2, 0, Math.PI * t);
  HG.cyl = new THREE.CylinderGeometry(1, 1, 1, 18, 1);
  HG.cylT = new THREE.CylinderGeometry(1, 0.86, 1, 18, 1);
  HG.cap1 = new THREE.CapsuleGeometry(1, 1, 6, 14);
  HG.cone = new THREE.ConeGeometry(1, 1, 8);
  HG.box = new THREE.BoxGeometry(1, 1, 1);
  HG.crown = new THREE.CylinderGeometry(1, 0.86, 1, 5, 1);
  HG.ok = true; return HG;
}
// face drawing: expression keys neutral, focus, happy, ouch, ko, shout
// Two painters (Gordon 12/6, face-styles/face-3.jpg and face-5.jpg): style 3 "sports-anime-inspired 3D" for the World Champions Cloth
// divisions (sharp almond eyes, bold upper lash line, determined angled brows, competitive grins), style 5 "stylized athletic realism"
// for Foam, Sin City and FINAL BOSS (closer-to-real almond eyes, heavy low brows, sculpted nose and lips, painted cheekbone and jaw planes).
// Expression is carried by eye shape, brows and mouth; iris color is close-up detail with a crisp catchlight dot.
function faceStyle() { return WC.on && WC.fmt === 'cloth' ? 3 : 5; }
// eye color: a realistic mix seeded by the player's key, mostly brown and dark brown, light eyes more often on lighter skin, never one color per team or nation
const EYE_COL = { dbrown: '#2e1b10', brown: '#5b351a', hazel: '#77683a', amber: '#a2681f', green: '#4c7a44', blue: '#4f7fae', gray: '#7f8c96' };
const EYE_W = {
  deep: [['dbrown', 60], ['brown', 31], ['amber', 4], ['hazel', 3.5], ['green', 0.6], ['gray', 0.5], ['blue', 0.4]],
  mid: [['dbrown', 38], ['brown', 35], ['hazel', 11], ['amber', 7], ['green', 4.5], ['blue', 3], ['gray', 1.5]],
  light: [['dbrown', 14], ['brown', 27], ['hazel', 16], ['amber', 5], ['green', 13], ['blue', 18], ['gray', 7]],
};
function eyeFor(key, L) {
  const y = lum(L.skin || '#d6a07a'), band = y < 0.14 ? 'deep' : y < 0.45 ? 'mid' : 'light';
  const W8 = EYE_W[band].map(([k, w]) => [k, w * (L.hc && /^#[89a-f][0-9a-f][3-6]/i.test(L.hc) && /green|hazel|blue/.test(k) ? 1.6 : 1)]);   // copper and red hair lean a little lighter
  const tot = W8.reduce((t, x) => t + x[1], 0); let r = hash01('eye:' + key) * tot;
  for (const [k, w] of W8) { if ((r -= w) < 0) return EYE_COL[k]; } return EYE_COL.brown;
}
// custom gear (Gordon 12/6: "Arm sleeves and finger tape are sometimes used as custom features by players"), seeded by the player key so a player
// always wears the same thing, in both modes, for any gender. A plausible assignment for FINAL BOSS players too, not a claim about what they wear.
function gearFor(key) {
  const h = (k) => hash01('gear:' + key + ':' + k), G = { sl: [false, false], slc: 'sec', stripe: false, tape: null, tapeC: 'white', brace: [false, false] };
  if (h('sl') < 0.25) { const r = h('slw'); if (r < 0.4) G.sl = [true, true]; else if (r < 0.8) G.sl[1] = true; else G.sl[0] = true;   // the throwing arm (index 1) most often
    const c = h('slc'); G.slc = c < 0.45 ? 'sec' : c < 0.75 ? 'black' : 'white'; G.stripe = h('sls') < 0.35; }
  if (h('tp') < 0.3) { const r = h('tpw'); G.tape = r < 0.4 ? 2 : r < 0.7 ? 3 : 'thumb'; G.tapeC = h('tpc') < 0.7 ? 'white' : 'skin'; }
  { const c = h('kpc'); G.kpc = c < 0.5 ? 'black' : c < 0.75 ? 'white' : 'kit'; G.kp = h('kps') < 0.55 ? 'cap' : 'sleeve'; }   // knee pads: every player (Gordon 12/6), color and cut vary
  if (h('br') < 0.08) { if (h('brw') < 0.4) G.brace = [true, true]; else G.brace[h('brs') < 0.5 ? 0 : 1] = true; }
  return G;
}
function hexMix(a, b, t) { const x = hex2rgb(a), y = hex2rgb(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
function rgba(h, a) { const [r, g, b] = hex2rgb(h); return `rgba(${r},${g},${b},${a})`; }
function softBlob(c, x, y, rx, ry, rot, col, a) {
  c.save(); c.translate(x, y); c.rotate(rot); c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, rgba(col, a)); g.addColorStop(0.55, rgba(col, a * 0.55)); g.addColorStop(1, rgba(col, 0));
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill(); c.restore();
}
// the expression table: eye opening, lower-lid lift (squint), brow inner/outer offsets (+ is lower), eye mode, mouth shape
const FX = {
  3: {
    neutral: { open: 1, sq: 0.08, bi: 2.6, bo: -1.4, eyes: 'open', mouth: 'smirk' },
    focus: { open: 0.62, sq: 0.3, bi: 4.6, bo: -1.8, eyes: 'open', mouth: 'grit' },
    happy: { open: 0.78, sq: 0.5, bi: 0.4, bo: -2.6, eyes: 'open', mouth: 'grin' },
    ouch: { open: 0, sq: 0, bi: -3.2, bo: 1.6, eyes: 'squeeze', mouth: 'grimace' },
    ko: { open: 0, sq: 0, bi: -2.2, bo: 0.6, eyes: 'closed', mouth: 'slack' },
    shout: { open: 1.12, sq: 0, bi: 6.4, bo: -3, eyes: 'open', mouth: 'shout' },
  },
  5: {
    neutral: { open: 0.9, sq: 0.12, bi: 1.2, bo: -0.6, eyes: 'open', mouth: 'calm' },
    focus: { open: 0.66, sq: 0.28, bi: 4.4, bo: -1.4, eyes: 'open', mouth: 'set' },
    happy: { open: 0.74, sq: 0.45, bi: -0.2, bo: -1.6, eyes: 'open', mouth: 'smile' },
    ouch: { open: 0, sq: 0, bi: -2.6, bo: 1.2, eyes: 'squeeze', mouth: 'grimace' },
    ko: { open: 0, sq: 0, bi: -1.6, bo: 0.4, eyes: 'closed', mouth: 'slack' },
    shout: { open: 1.05, sq: 0, bi: 5.2, bo: -2.4, eyes: 'open', mouth: 'shout' },
  },
};
const FACE_K = 2.0, FACE_O = [FACE_W * 0.25, 124];   // face space: origin between the eyes and the mouth, 1 unit = 1.62 texture px
function drawFace(c, a, expr) {
  const W = FACE_W, H = FACE_H, A = a.look, st = a.fst || faceStyle();
  c.fillStyle = A.skin; c.fillRect(0, 0, W, H);
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, 6, 6);
  c.save(); c.translate(FACE_O[0], FACE_O[1]); c.scale(FACE_K, FACE_K);
  (st === 3 ? paintFace3 : paintFace5)(c, A, FX[st][expr] || FX[st].neutral, a);
  c.restore();
}
// shared pieces ----------------------------------------------------------
function faceInk(A) { return lum(A.skin) < 0.08 ? '#120a08' : '#1c120e'; }
function browCol(A) { const h = A.hc || '#2a1a10', b = lum(h) > 0.25 ? hexMix(h, '#3a2416', 0.55) : lum(h) > 0.08 ? shade(h, -0.35) : shade(h, -0.15); return lum(A.skin) < 0.1 ? hexMix(b, '#0a0605', 0.6) : b; }
function lipCols(A) {
  const y = lum(A.skin), base = hexMix(A.skin, y < 0.14 ? '#5a2422' : '#b4524a', y < 0.14 ? 0.3 : 0.34);
  return { up: shade(base, A.g === 'f' ? -0.16 : -0.2), lo: shade(base, A.g === 'f' ? 0.02 : -0.06), line: shade(A.skin, -0.62) };
}
function almond(c, x, y, s, w, hu, hl, tilt) {
  // s +1: the viewer's right eye; the inner corner points to the nose. tilt > 0 lifts the outer corner.
  const ix = x - s * w, ox = x + s * w, iy = y + tilt * 0.5, oy = y - tilt * 0.5;
  c.beginPath(); c.moveTo(ix, iy);
  c.bezierCurveTo(ix + s * w * 0.42, y - hu * 1.3, ox - s * w * 0.4, y - hu * 1.25, ox, oy);
  c.bezierCurveTo(ox - s * w * 0.38, y + hl * 1.25, ix + s * w * 0.42, y + hl * 1.3, ix, iy);
  c.closePath();
  return { ix, iy, ox, oy };
}
function upperLid(c, x, y, s, w, hu, tilt) {
  const ix = x - s * w, ox = x + s * w, iy = y + tilt * 0.5, oy = y - tilt * 0.5;
  c.beginPath(); c.moveTo(ix, iy); c.bezierCurveTo(ix + s * w * 0.42, y - hu * 1.3, ox - s * w * 0.4, y - hu * 1.25, ox, oy);
}
function iris(c, x, y, r, col, st) {
  const g = c.createRadialGradient(x, y + r * 0.15, r * 0.1, x, y, r);
  g.addColorStop(0, shade(col, 0.28)); g.addColorStop(0.55, col); g.addColorStop(1, shade(col, -0.45));
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  c.strokeStyle = shade(col, -0.65); c.lineWidth = r * 0.16; c.beginPath(); c.arc(x, y, r * 0.93, 0, 7); c.stroke();   // limbal ring
  c.fillStyle = '#0b0606'; c.beginPath(); c.arc(x, y + r * 0.04, r * (st === 3 ? 0.42 : 0.38), 0, 7); c.fill();
  if (st === 3) { c.fillStyle = rgba(shade(col, 0.55), 0.55); c.beginPath(); c.arc(x, y, r * 0.78, 0.15 * Math.PI, 0.85 * Math.PI); c.arc(x, y, r * 0.5, 0.85 * Math.PI, 0.15 * Math.PI, true); c.fill(); }   // anime under-glow
  c.fillStyle = '#ffffff'; c.beginPath(); c.arc(x - r * 0.36, y - r * 0.4, r * 0.3, 0, 7); c.fill();   // the crisp catchlight dot
  c.beginPath(); c.arc(x + r * 0.38, y + r * 0.34, r * 0.12, 0, 7); c.fill();
}
function paintEye(c, A, x, y, s, P, E) {
  // P: style geometry; E: expression
  const ink = faceInk(A), fem = A.g === 'f';
  if (E.eyes === 'closed') {
    c.strokeStyle = ink; c.lineCap = 'round'; c.lineWidth = P.lash * 0.75;
    c.beginPath(); c.moveTo(x - s * P.w, y + 0.5); c.quadraticCurveTo(x, y + 3.6, x + s * P.w, y - 0.6); c.stroke();
    if (fem) { c.lineWidth = P.lash * 0.45; c.beginPath(); c.moveTo(x + s * P.w, y - 0.6); c.lineTo(x + s * (P.w + 2.2), y - 1.6); c.stroke(); }
    return;
  }
  if (E.eyes === 'squeeze') {
    c.strokeStyle = ink; c.lineCap = 'round'; c.lineWidth = P.lash * 0.8;
    c.beginPath(); c.moveTo(x - s * P.w, y + 1.2); c.quadraticCurveTo(x - s * 1, y - 2.2, x + s * P.w, y + 0.2); c.stroke();
    c.lineWidth = P.lash * 0.35; c.strokeStyle = rgba(ink, 0.55);
    c.beginPath(); c.moveTo(x + s * (P.w - 1), y + 3); c.quadraticCurveTo(x + s * 2, y + 4.4, x - s * 3, y + 3.6); c.stroke();   // the pressed lower lid
    return;
  }
  const hu = P.hu * E.open, hl = P.hl * (1 - E.sq);
  c.save(); almond(c, x, y, s, P.w, hu, hl, P.tilt); c.clip();
  c.fillStyle = lum(A.skin) < 0.1 ? '#ece4da' : '#f5efe8'; c.fillRect(x - P.w - 2, y - 12, P.w * 2 + 4, 24);
  iris(c, x + s * 0.3, y + P.iy, P.ir, A.eye || '#3a2412', P.st);
  c.fillStyle = 'rgba(40,20,14,.28)'; c.beginPath(); c.ellipse(x, y - hu * 1.05, P.w * 1.2, 2.6, 0, 0, 7); c.fill();   // upper-lid shadow on the eyeball
  c.restore();
  // upper lash line: bold, thickest at the outer third
  c.strokeStyle = ink; c.lineCap = 'round'; c.lineJoin = 'round';
  c.lineWidth = P.lash; upperLid(c, x, y, s, P.w, hu, P.tilt); c.stroke();
  const oy = y - P.tilt * 0.5, ox = x + s * P.w;
  if (P.flick || fem) { c.lineWidth = P.lash * (fem ? 0.8 : 0.6); c.beginPath(); c.moveTo(ox - s * 1.2, oy - 0.3); c.lineTo(ox + s * (fem ? 2.8 : 1.6), oy - (fem ? 2.2 : 1)); c.stroke(); }
  // lower lid: a short thin line at the outer half; a lifted squint curves it up
  c.lineWidth = P.lash * 0.34; c.strokeStyle = rgba(ink, P.st === 3 ? 0.85 : 0.5);
  c.beginPath(); c.moveTo(x + s * P.w * 0.95, oy + 0.4); c.quadraticCurveTo(x + s * P.w * 0.2, y + hl * 1.05 + 0.3, x - s * P.w * 0.3, y + hl * 0.9); c.stroke();
  if (P.crease) { c.lineWidth = 0.9; c.strokeStyle = rgba(shade(A.skin, -0.5), 0.55); c.beginPath(); c.moveTo(x - s * P.w * 0.55, y - hu * 1.1 - 2.4); c.quadraticCurveTo(x, y - hu * 1.35 - 3, x + s * P.w * 0.8, y - hu * 0.7 - 2.6); c.stroke(); }
}
function paintBrow(c, A, x, y, s, B, E) {
  // a tapered filled brow: heavy head at the inner end, tail at the outer end
  const ix = x - s * B.w * 0.95, ox = x + s * B.w * 1.12, iy = y + E.bi, oy = y + B.out + E.bo, my = (iy + oy) / 2 - B.arch;
  c.fillStyle = browCol(A); c.beginPath();
  c.moveTo(ix, iy - B.t * 0.55);
  c.quadraticCurveTo((ix + ox) / 2, my - B.t * 0.5, ox, oy - B.t * 0.22);
  c.quadraticCurveTo(ox + s * 0.8, oy + B.t * 0.05, ox - s * 0.6, oy + B.t * 0.2);
  c.quadraticCurveTo((ix + ox) / 2 + s * 1, my + B.t * 0.42, ix, iy + B.t * 0.5);
  c.closePath(); c.fill();
}
function paintBeardSpecs(c, A, ey, dx) {
  if (A.beard) { c.fillStyle = A.beard; c.beginPath(); c.moveTo(-36, 2); c.quadraticCurveTo(-39, 55, 0, 61); c.quadraticCurveTo(39, 55, 36, 2); c.quadraticCurveTo(24, 15, 0, 14); c.quadraticCurveTo(-24, 15, -36, 2); c.fill(); c.beginPath(); c.ellipse(0, 15.5, 12, 3.4, 0, 0, 7); c.fill(); }
  if (A.specs) { c.strokeStyle = A.specs; c.lineWidth = 2.2; for (const s of [-1, 1]) { c.beginPath(); c.arc(s * dx, ey, 11.5, 0, 7); c.stroke(); } c.beginPath(); c.moveTo(-dx + 11.5, ey - 2); c.lineTo(dx - 11.5, ey - 2); c.stroke(); }
}
function freckles(c, A, key) {
  if (lum(A.skin) < 0.45 || hash01('frk:' + key) > 0.35) return;
  c.fillStyle = rgba(shade(A.skin, -0.3), 0.55);
  for (let i = 0; i < 26; i++) { const s = i % 2 ? 1 : -1, u = hash01(key + 'f' + i), v = hash01(key + 'g' + i); c.beginPath(); c.arc(s * (5 + u * 20), 2 + v * 9 - u * 3, 0.55 + 0.35 * hash01(key + 'h' + i), 0, 7); c.fill(); }
}
// mouths: (x, y) is the mouth center
function mouthPath(c, w, yT, cT, yB, cB, dl = 0, dr = 0) { c.beginPath(); c.moveTo(-w, yT + dl); c.quadraticCurveTo(0, cT, w, yT + dr); c.quadraticCurveTo(0, cB, -w, yT + dl); c.closePath(); }
function openMouth(c, A, L, w, yT, cT, cB, opts) {
  const dl = opts.dl || 0, dr = opts.dr || 0;
  c.save(); mouthPath(c, w, yT, cT, yT, cB, dl, dr); c.fillStyle = '#3a1517'; c.fill(); c.clip();
  if (opts.tongue) { c.fillStyle = '#b4535a'; c.beginPath(); c.ellipse(0, cB - 2, w * 0.55, 4, 0, 0, 7); c.fill(); }
  c.fillStyle = '#fbf4e8';
  if (opts.top) { c.beginPath(); c.moveTo(-w, yT - 6); c.lineTo(w, yT - 6); c.lineTo(w, yT + opts.top); c.quadraticCurveTo(0, cT + opts.top + 1.2, -w, yT + opts.top); c.fill(); }
  if (opts.bot) { c.beginPath(); c.moveTo(-w, cB + 6); c.lineTo(w, cB + 6); c.lineTo(w, cB - opts.bot - 3); c.quadraticCurveTo(0, cB - opts.bot, -w, cB - opts.bot - 3); c.fill(); }
  if (opts.grit) { c.strokeStyle = 'rgba(70,30,30,.75)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-w, (yT + cB) / 2 - 1 + (dl + dr) / 4); c.quadraticCurveTo(0, (cT + cB) / 2 + 0.5, w, (yT + cB) / 2 - 1 + (dl + dr) / 4); c.stroke(); for (const t of [-0.45, 0, 0.45]) { c.beginPath(); c.moveTo(t * w, cT); c.lineTo(t * w, cB); c.stroke(); } }
  c.restore();
  c.strokeStyle = L.line; c.lineWidth = opts.lw || 1.5; c.lineJoin = 'round'; mouthPath(c, w, yT, cT, yT, cB, dl, dr); c.stroke();
}
// style 3: sports-anime-inspired 3D -----------------------------------------
function paintFace3(c, A, E, a) {
  const fem = A.g === 'f', dx = 19.5, ey = -1.5, L = lipCols(A), ink = faceInk(A);
  // crisp graphic shading: a cel shadow under the nose, cheek warmth, a hard plane under the cheekbone (men) or soft blush (women)
  softBlob(c, -23, 10, 8, 5, 0, '#e0605a', fem ? 0.2 : 0.1); softBlob(c, 23, 10, 8, 5, 0, '#e0605a', fem ? 0.2 : 0.1);
  freckles(c, A, a.key);
  c.fillStyle = rgba(shade(A.skin, -0.45), 0.42); c.beginPath(); c.moveTo(-3.8, 11); c.quadraticCurveTo(0, 14, 3.8, 11); c.quadraticCurveTo(0, 12.2, -3.8, 11); c.fill();
  for (const s of [-1, 1]) { c.fillStyle = rgba(shade(A.skin, -0.4), 0.16); c.beginPath(); c.moveTo(s * 38, 6); c.quadraticCurveTo(s * 29, 15, s * 19, 27); c.quadraticCurveTo(s * 31, 18, s * 40, 15); c.fill(); }
  // eyes: sharp almonds, bold upper lash line, outer corner lifted
  const P = { st: 3, w: 9.8, hu: 6.8, hl: 4.8, tilt: 2.4, ir: 6.3, iy: 0.5, lash: fem ? 2.6 : 2.3, flick: true, crease: false };
  for (const s of [-1, 1]) paintEye(c, A, s * dx, ey, s, P, E);
  // brows: thick, strongly angled down toward the nose
  const B = { w: 10.5, t: fem ? 4.0 : 5.0, out: -2.2, arch: fem ? 1.8 : 1.0 };
  for (const s of [-1, 1]) paintBrow(c, A, s * dx + s * 0.5, ey - 12.8, s, B, E);
  paintBeardSpecs(c, A, ey, dx);
  // mouth
  const my = 20; c.save(); c.translate(0, my); c.lineCap = 'round';
  switch (E.mouth) {
    case 'smirk':
      c.strokeStyle = L.line; c.lineWidth = 1.9; c.beginPath(); c.moveTo(-10, -0.6); c.quadraticCurveTo(-1, 2.2, 9, -1.4); c.quadraticCurveTo(10.6, -2.4, 11.6, -3.6); c.stroke();
      c.strokeStyle = rgba(L.line, 0.35); c.lineWidth = 1.3; c.beginPath(); c.moveTo(-4.5, 5.2); c.quadraticCurveTo(0, 6.4, 4.5, 5.2); c.stroke(); break;
    case 'grin': openMouth(c, A, L, 12.5, -1.5, -3.4, 12, { top: 4, bot: 2.2, dl: 0.6, dr: -1.4, lw: 1.7 }); break;
    case 'grit': openMouth(c, A, L, 11.5, 0, -1.4, 6.6, { top: 4, bot: 3.6, grit: true }); break;
    case 'grimace': openMouth(c, A, L, 11, 2, -1.2, 7.6, { top: 3.8, bot: 3.6, grit: true, dl: 1.4, dr: 2.6 }); break;
    case 'slack': openMouth(c, A, L, 4.4, 0.8, -1, 6, {}); break;
    case 'shout': openMouth(c, A, L, 10.5, -2.2, -6, 15.5, { top: 3.2, tongue: true }); break;
  }
  c.restore();
}
// style 5: stylized athletic realism ------------------------------------------
function paintFace5(c, A, E, a) {
  const fem = A.g === 'f', dx = 19, ey = -1.5, L = lipCols(A), sk = A.skin, deep = lum(sk) < 0.1, dk = shade(sk, -0.5), lt = shade(sk, deep ? 0.5 : 0.35);
  const sv = (a) => a * (deep ? 0.6 : 1), sl = (a) => a * (deep ? 1.7 : 1);   // deep skin: lift the light planes, ease the shadow planes, so the face never goes muddy
  // painted planes: cheekbone light and the hollow under it, jaw and chin, under-chin, a lit forehead, a cool shadow at the temples
  softBlob(c, 0, -24, 26, 10, 0, lt, sl(0.14));
  for (const s of [-1, 1]) {
    softBlob(c, s * 24, 5, 10, 5.5, s * -0.35, lt, sl(0.22));
    softBlob(c, s * 27, 15, 11, 4.4, s * -0.75, dk, sv(fem ? 0.28 : 0.38));
    softBlob(c, s * 37, 27, 8, 19, s * 0.25, dk, sv(fem ? 0.28 : 0.42));
    softBlob(c, s * 30, 34, 10, 4, s * -0.5, dk, sv(fem ? 0.14 : 0.24));   // the jaw line
    softBlob(c, s * 35, -6, 6, 10, 0, dk, sv(0.1));
  }
  softBlob(c, 0, 35, 8, 4, 0, lt, sl(0.14)); softBlob(c, 0, 46, 26, 7, 0, dk, sv(0.26));
  softBlob(c, -23, 10, 8, 4.5, 0, '#d8645c', fem ? 0.12 : 0.06); softBlob(c, 23, 10, 8, 4.5, 0, '#d8645c', fem ? 0.12 : 0.06);
  freckles(c, A, a.key);
  // sculpted nose: bridge side shade, alar wings, the shadow under the tip
  softBlob(c, -3.6, 2, 2.4, 8, 0, dk, sv(0.3)); softBlob(c, 1.6, 1, 1.4, 6.5, 0, lt, sl(0.25));
  softBlob(c, 0, 12, 6, 2.2, 0, dk, sv(0.55));
  c.strokeStyle = rgba(dk, 0.7); c.lineWidth = 1.1; c.lineCap = 'round';
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 4.8, 8.4); c.quadraticCurveTo(s * 5.8, 11.4, s * 2.6, 11.9); c.stroke(); }
  // smile lines (deeper when smiling), a little more on men
  c.strokeStyle = rgba(dk, (fem ? 0.14 : 0.22) + (E.mouth === 'smile' || E.mouth === 'shout' ? 0.14 : 0));
  c.lineWidth = 1.1; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 6.6, 10.5); c.quadraticCurveTo(s * 12, 15, s * 12.4, 22); c.stroke(); }
  // eyes: closer-to-real almonds, smaller irises, a lid crease
  const P = { st: 5, w: 9.0, hu: 5.8, hl: 4.2, tilt: 1.0, ir: 5.4, iy: 0.4, lash: fem ? 2.1 : 1.7, flick: false, crease: true };
  softBlob(c, -dx, ey - 5, 10, 3.6, 0, dk, 0.1); softBlob(c, dx, ey - 5, 10, 3.6, 0, dk, 0.1);   // the brow-ridge shadow, light so it never muddies at play size
  for (const s of [-1, 1]) paintEye(c, A, s * dx, ey, s, P, E);
  // brows: heavy and low, nearly straight with a short tail
  const B = { w: 10.5, t: fem ? 3.6 : 4.8, out: -0.6, arch: fem ? 1.8 : 0.7 };
  for (const s of [-1, 1]) paintBrow(c, A, s * dx + s * 0.3, ey - 10.4, s, B, E);
  paintBeardSpecs(c, A, ey, dx);
  // mouth with sculpted lips
  const my = 20; c.save(); c.translate(0, my); c.lineCap = 'round'; c.lineJoin = 'round';
  const lips = (w, line, up, lo) => {
    // upper lip with a cupid's bow, fuller lower lip with a highlight, a dark mouth line that sets the expression
    c.fillStyle = L.up; c.beginPath(); c.moveTo(-w, line(-w)); c.quadraticCurveTo(-w * 0.55, -up, -w * 0.15, -up + 0.2); c.quadraticCurveTo(0, -up + 1, w * 0.15, -up + 0.2); c.quadraticCurveTo(w * 0.55, -up, w, line(w));
    for (let i = 8; i >= -8; i--) c.lineTo(i / 8 * w, line(i / 8 * w)); c.fill();
    c.fillStyle = L.lo; c.beginPath(); c.moveTo(-w * 0.86, line(-w * 0.86) + 0.3); for (let i = -7; i <= 7; i++) c.lineTo(i / 8 * w, line(i / 8 * w) + 0.3); c.lineTo(w * 0.86, line(w * 0.86) + 0.3); c.quadraticCurveTo(0, lo * 2 + 0.6, -w * 0.86, line(-w * 0.86) + 0.3); c.fill();
    softBlob(c, 0, lo * 0.75, w * 0.4, 1.2, 0, '#ffffff', 0.22);
    c.strokeStyle = L.line; c.lineWidth = 1.3; c.beginPath(); for (let i = -8; i <= 8; i++) { const x = i / 8 * w; i === -8 ? c.moveTo(x, line(x)) : c.lineTo(x, line(x)); } c.stroke();
    softBlob(c, 0, lo + 5.5, w * 0.5, 1.8, 0, dk, 0.3);   // the crease above the chin
  };
  switch (E.mouth) {
    case 'calm': lips(fem ? 11.5 : 12, (x) => 0.8 - Math.max(0, Math.abs(x) - 5.5) * 0.5 + (x > 0 ? -0.25 : 0), fem ? 3.8 : 3.2, fem ? 5.4 : 4.6); break;
    case 'set': lips(11, (x) => 0.2 + Math.max(0, Math.abs(x) - 7.5) * 0.28, fem ? 3 : 2.5, fem ? 4.2 : 3.6); break;
    case 'smile':
      openMouth(c, A, L, 12.5, -1, -2.6, 10.5, { top: 4.6, bot: 1.2, lw: 1.2, dl: -0.6, dr: -0.6 });
      c.fillStyle = L.lo; c.beginPath(); c.moveTo(-10, 3.5); c.quadraticCurveTo(0, 14.6, 10, 3.5); c.quadraticCurveTo(0, 11, -10, 3.5); c.fill();
      softBlob(c, 0, 17, 6, 1.8, 0, dk, 0.28); break;
    case 'grimace': openMouth(c, A, L, 10.5, 1.8, -0.8, 7, { top: 3.4, bot: 3.2, grit: true, dl: 1.2, dr: 2.2, lw: 1.2 }); break;
    case 'slack': openMouth(c, A, L, 4.8, 0.6, -1.2, 5.6, { lw: 1.1 }); c.fillStyle = L.lo; c.beginPath(); c.ellipse(0, 6.4, 4.4, 1.3, 0, 0, 7); c.fill(); break;
    case 'shout': openMouth(c, A, L, 10, -2, -5.2, 14.5, { top: 3, tongue: true, lw: 1.3 }); break;
  }
  c.restore();
}
class Athlete {
  constructor(game, def, team) {
    this.g = game; this.def = def; this.team = team; this.key = def.key; this.name = def.label || def.key; this.num = def.num;
    this.boss = !!def.isBoss;
    const L = Object.assign({ g: 'm', hs: 'cap', hc: '#2a1a10', skin: def.skin || '#d9a07a', ht: 1, bw: 1 }, APPEAR[def.key] || {});
    if (def.look) Object.assign(L, def.look);   // weekend teams carry their own look (teams.json)
    if (def.skin && (!APPEAR[def.key] || def.open)) L.skin = def.skin;
    if (!L.eye) L.eye = eyeFor(def.key || def.label || 'x', L);   // FINAL BOSS and APPEAR looks keep their defined eyes
    this.look = L; this.gear = gearFor(def.key || def.label || 'x');
    this.scale = CHAR * L.ht * (this.boss ? 1.22 : 1);
    this.gs = CHAR_GS * L.ht * (this.boss ? 1.22 : 1);   // gameplay footprint (hit radius, player ring), unchanged by the true-scale body
    this.shots = def.shots || SHOTS_BY[def.key] || ['comet', 'moon'];
    const G = hifiGeos();
    this.root = new THREE.Group(); this.body = new THREE.Group(); this.root.add(this.body);
    const bw = L.bw, fem = L.g === 'f', gx = L.gx || 0, sh = fem ? 0.86 - 0.06 * gx : 1.05 + 0.05 * gx;   // Gordon 12/6: the gender balance reads at phone size (shoulders, waist and hip, neck, kit cut); body type still varies with bw
    // canvases
    this.jerseyTex = canvasTex(512, JERSEY_H, () => { });
    this.faceTex = canvasTex(FACE_W, FACE_H, () => { }, game.mobile ? 1 : 2);   // desktop: 1024 x 512 so faces stay crisp at 1440p; phones keep 512 x 256
    this.mats = {
      torso: rimify(new THREE.MeshStandardMaterial({ map: this.jerseyTex, vertexColors: true, roughness: 0.74, metalness: 0, normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.3, 0.3) }), team === 1 ? RIM_T1 : RIM_U),
      head: rimify(new THREE.MeshStandardMaterial({ map: this.faceTex, vertexColors: true, roughness: 0.62, metalness: 0 }), team === 1 ? RIM_T1 : RIM_U),
      limb: team === 1 ? game.limbMat1 : game.limbMat,
    };
    const mk = (parts, mat, parent, white) => { const geo = mergeParts(parts, white || WHITE_UV); const m = new THREE.Mesh(geo, mat); m.castShadow = true; parent.add(m); this.geos.push(geo); return m; };
    this.geos = [];
    // hips and shorts
    this.hips = new THREE.Group(); this.hips.position.y = 0.96; this.body.add(this.hips);
    let L1 = []; P(L1, G.shorts, { scl: [bw * (fem ? 1.1 + 0.07 * gx : 0.98 - 0.03 * gx), 1, fem ? 0.86 : 0.82], key: 'shorts' }); P(L1, G.cyl, { pos: [0, 0.115, 0], scl: [0.272 * bw, 0.03, 0.225], key: 'trim' });
    mk(L1, this.mats.limb, this.hips);
    // torso, neck, shoulder caps (jersey uses the canvas, everything else samples its white strip)
    this.torso = new THREE.Group(); this.torso.position.y = 0.06; this.hips.add(this.torso);
    const jv = (u, v) => [u, 16 / JERSEY_H + v * 256 / JERSEY_H];
    L1 = []; P(L1, fem ? G.torsoF : G.torsoM, { scl: [bw * sh, 1, 0.72], key: 'white', uv: 'own', uvMap: jv });
    P(L1, G.cyl, { pos: [0, fem ? 0.69 : 0.675, 0.0], scl: fem ? [0.082, 0.18, 0.082] : [0.118, 0.15, 0.118], key: 'skin' });
    for (const s of [-1, 1]) P(L1, G.sph, { pos: [s * 0.31 * bw * sh, 0.55, 0], scl: fem ? [0.13, 0.1, 0.13] : [0.16, 0.13, 0.15], key: 'sleeve' });
    mk(L1, this.mats.torso, this.torso);
    // head with face canvas, hair, ears, nose, band or glasses
    this.headG = new THREE.Group(); this.headG.position.y = 0.72; this.torso.add(this.headG);
    L1 = []; P(L1, G.head, { pos: [0, 0.22, 0], scl: [1, 1.06, 1], key: 'white', uv: 'own' });
    for (const s of [-1, 1]) P(L1, G.sphLo, { pos: [s * 0.265, 0.2, -0.01], scl: [0.028, 0.06, 0.045], key: 'skin' });
    P(L1, G.sphLo, faceStyle() === 3 ? { pos: [0, 0.182, 0.266], scl: [0.023, 0.034, 0.021], key: 'skin' } : { pos: [0, 0.184, 0.264], scl: [0.03, 0.046, 0.027], key: 'skin' });   // wc-faces: a sculpted nose, not a ball (fuller in style 5)
    this.hairParts(L1, L.hs, fem, L.vol || 1);
    if (team === 1 && game.opp.visor !== false) { P(L1, G.box, { pos: [0, 0.245, 0.235], scl: [0.46, 0.085, 0.07], key: 'glass' }); for (const s of [-1, 1]) P(L1, G.box, { pos: [s * 0.075, 0.245, 0.272], scl: [0.12, 0.06, 0.012], key: 'lens' }); }
    else if (L.hs !== 'cap' && L.hs !== 'short' && (L.band != null ? L.band : !(fem && FEM_SHOW.has(L.hs)))) P(L1, G.cyl, { pos: [0, 0.385, -0.02], rot: [-0.18, 0, 0], scl: [0.262, 0.05, 0.27], key: 'band' });
    if (this.boss && game.opp.crown !== false) P(L1, G.crown, { pos: [0, 0.52, 0], scl: [0.2, 0.17, 0.2], key: 'gold' });
    mk(L1, this.mats.head, this.headG, FACE_WHITE_UV);
    if (L.hs === 'pony') { const pv = L.vol || 1, pl = []; P(pl, G.cap1, { pos: [0, -0.17 * pv, 0], scl: [0.08 * pv * pv, 0.2 * pv, 0.07 * pv * pv], key: 'hair' }); P(pl, G.cyl, { pos: [0, 0.0, 0], scl: [0.045, 0.04, 0.045], key: 'band' }); const pg = new THREE.Group(); pg.position.set(0, 0.36 - 0.05 * (pv - 1), -0.26 - 0.15 * (pv - 1)); this.headG.add(pg); mk(pl, this.mats.limb, pg); this.pony = pg; }
    if (this.boss) {
      const cmat = new THREE.MeshStandardMaterial({ color: game.opp.crown === false ? shade(game.opp.sig || '#7b2ad6', -0.1) : '#7b2ad6', roughness: 0.5, side: THREE.DoubleSide, emissive: game.opp.crown === false ? shade(game.opp.dark || '#2a0a4a', -0.4) : '#2a0a4a' });
      const cg = new THREE.PlaneGeometry(0.7, 1.0, 4, 8); const p = cg.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const k = 1 + (0.5 - y) * 0.6; p.setX(i, p.getX(i) * k); p.setZ(i, -Math.pow(p.getX(i) * 1.3, 2) * 0.3 - (0.5 - y) * 0.08); } cg.translate(0, -0.5, 0); cg.computeVertexNormals();
      this.cape = new THREE.Mesh(cg, cmat); this.cape.position.set(0, 0.64, -0.24); this.cape.rotation.x = 0.15; this.cape.castShadow = true; this.torso.add(this.cape);
    }
    // arms
    this.arm = [];
    for (const s of [-1, 1]) {
      const shg = new THREE.Group(); shg.position.set(s * 0.36 * bw * sh, 0.53, 0); this.torso.add(shg);
      L1 = []; if (fem) { P(L1, G.cylT, { pos: [0, -0.03, 0], scl: [0.112, 0.1, 0.108], key: 'sleeve' }); P(L1, G.cyl, { pos: [0, -0.08, 0], scl: [0.1, 0.02, 0.097], key: 'trim' }); }   // fitted cap sleeve
      else { P(L1, G.cylT, { pos: [0, -0.065, 0], scl: [0.132, 0.18, 0.126], key: 'sleeve' }); P(L1, G.cyl, { pos: [0, -0.155, 0], scl: [0.118, 0.022, 0.113], key: 'trim' }); }   // straight, fuller sleeve
      const am = (fem ? 0.86 : 1.12) * Math.sqrt(bw); P(L1, G.cap1, { pos: [0, -0.18, 0], scl: [0.09 * am, 0.12, 0.09 * am], key: 'skin' }); P(L1, G.sph, { pos: [0, -0.17, 0.03], scl: [0.085 * am, 0.105, 0.085 * am], key: 'skin' });
      const ai = s < 0 ? 0 : 1, GR = this.gear;
      if (GR.sl[ai]) {   // compression arm sleeve: wraps the upper arm from under the jersey sleeve, and the forearm to the wristband
        P(L1, G.cap1, { pos: [0, -0.2, 0], scl: [0.096 * am, 0.105, 0.096 * am], key: 'asl' }); P(L1, G.sph, { pos: [0, -0.17, 0.03], scl: [0.091 * am, 0.11, 0.091 * am], key: 'asl' });
        if (GR.stripe) P(L1, G.cyl, { pos: [0, fem ? -0.12 : -0.19, 0], scl: [0.1 * am, 0.022, 0.1 * am], key: 'aslS' });
      }
      mk(L1, this.mats.limb, shg);
      const el = new THREE.Group(); el.position.y = -0.31; shg.add(el);
      const fm = (fem ? 0.92 : 1.06) * Math.sqrt(bw); L1 = []; P(L1, G.cap1, { pos: [0, -0.12, 0], scl: [0.076 * fm, 0.1, 0.076 * fm], key: 'skin' }); P(L1, G.sph, { pos: [0, -0.06, 0.01], scl: [0.084 * fm, 0.095, 0.082 * fm], key: 'skin' });
      P(L1, G.cyl, { pos: [0, -0.235, 0], scl: [0.082, 0.07, 0.082], key: 'band' });
      P(L1, G.sph, { pos: [0, -0.31, 0.005], scl: [0.072, 0.085, 0.05], key: 'skin' }); P(L1, G.sph, { pos: [0, -0.385, 0.012], scl: [0.066, 0.055, 0.045], key: 'skin' });
      P(L1, G.sphLo, { pos: [s * -0.0, -0.3, 0.06], scl: [0.03, 0.05, 0.03], key: 'skin' });
      if (GR.sl[ai]) { P(L1, G.cap1, { pos: [0, -0.12, 0], scl: [0.081 * fm, 0.098, 0.081 * fm], key: 'asl' }); P(L1, G.sph, { pos: [0, -0.06, 0.01], scl: [0.089 * fm, 0.1, 0.087 * fm], key: 'asl' }); }
      if (ai === 1 && GR.tape) {   // finger tape on the throwing hand: 2 or 3 wraps across the fingers, or the thumb
        if (GR.tape === 'thumb') { P(L1, G.cyl, { pos: [0, -0.31, 0.06], scl: [0.033, 0.018, 0.033], key: 'tape' }); P(L1, G.cyl, { pos: [0, -0.338, 0.06], scl: [0.029, 0.012, 0.029], key: 'tape' }); }
        else for (let k = 0; k < GR.tape; k++) P(L1, G.cyl, { pos: [0, -0.372 - k * 0.017, 0.012], scl: [0.069 - k * 0.004, 0.009, 0.048 - k * 0.003], key: 'tape' });
      }
      mk(L1, this.mats.limb, el);
      const hand = new THREE.Object3D(); hand.position.set(0, -0.34, 0.01); el.add(hand);
      this.arm.push({ sh: shg, el, hand });
    }
    // legs
    this.leg = [];
    for (const s of [-1, 1]) {
      const hp = new THREE.Group(); hp.position.set(s * (fem ? 0.148 + 0.01 * gx : 0.13) * bw, -0.06, 0); this.hips.add(hp);
      L1 = []; if (fem) { P(L1, G.cylT, { pos: [0, -0.04, 0], scl: [0.148, 0.16, 0.14], key: 'shorts' }); P(L1, G.cyl, { pos: [0, -0.12, 0], scl: [0.128, 0.02, 0.124], key: 'trim' }); }   // fitted, shorter cut
      else { P(L1, G.cylT, { pos: [0, -0.1, 0], scl: [0.162, 0.29, 0.156], key: 'shorts' }); P(L1, G.cyl, { pos: [0, -0.245, 0], scl: [0.142, 0.022, 0.138], key: 'trim' }); }   // straight, longer, looser cut
      P(L1, G.cap1, { pos: [0, -0.31, 0], scl: [0.11, 0.13, 0.112], key: 'skin' });
      mk(L1, this.mats.limb, hp);
      const kn = new THREE.Group(); kn.position.y = -0.46; hp.add(kn);
      L1 = []; if (this.gear.kp === 'cap') P(L1, G.sph, { pos: [0, 0.0, 0.035], scl: [0.098, 0.105, 0.085], key: 'pad' });   // padded cap
      else { P(L1, G.cyl, { pos: [0, -0.005, 0.0], scl: [0.09, 0.13, 0.088], key: 'pad' }); P(L1, G.sph, { pos: [0, 0.0, 0.03], scl: [0.088, 0.075, 0.07], key: 'pad' }); }   // low-profile compression sleeve
      P(L1, G.cap1, { pos: [0, -0.15, 0], scl: [0.078, 0.09, 0.08], key: 'skin' }); P(L1, G.sph, { pos: [0, -0.11, -0.03], scl: [0.082, 0.12, 0.082], key: 'skin' });
      P(L1, G.cyl, { pos: [0, -0.29, 0], scl: [0.08, 0.15, 0.08], key: 'sock' }); P(L1, G.cyl, { pos: [0, -0.23, 0], scl: [0.083, 0.025, 0.083], key: 'trim' });
      if (this.gear.brace[s < 0 ? 0 : 1]) { P(L1, G.cyl, { pos: [0, -0.325, 0], scl: [0.088, 0.07, 0.088], key: 'brace' }); P(L1, G.cyl, { pos: [0, -0.33, 0.012], scl: [0.09, 0.012, 0.09], rot: [0.5, 0, 0], key: 'brace' }); }   // ankle brace with a figure-eight strap
      P(L1, G.sph, { pos: [0, -0.37, 0.045], scl: [0.1, 0.07, 0.165], key: 'shoe' }); P(L1, G.sph, { pos: [0, -0.385, 0.155], scl: [0.09, 0.056, 0.072], key: 'shoeT' });
      P(L1, G.box, { pos: [0, -0.42, 0.05], scl: [0.2, 0.045, 0.35], key: 'sole' });
      mk(L1, this.mats.limb, kn);
      this.leg.push({ hp, kn });
    }
    this.shadow = new THREE.Mesh(GEO.plane, game.shadowMat); this.shadow.rotation.x = -Math.PI / 2; this.shadow.renderOrder = 1; game.scene.add(this.shadow);
    this.root.scale.setScalar(this.scale);
    game.scene.add(this.root);
    this.pose = this.blankPose(); this.tgt = this.blankPose();
    this.expr = ''; this.setExpr('neutral');
    this.reset();
  }
  hairParts(L1, hs, fem, V = 1) {
    const G = hifiGeos(), y0 = 0.22, e = V - 1;   // V > 1: bigger silhouette pieces (World Champions women), readable from behind at phone size
    const lift = fem && hs !== 'pixie' ? 0.2 : 0;   // wc-faces: women's hairline up off the brows (the brows carry the expression); Nina's pixie keeps its fringe
    const cap = (t, r, rx = -0.28, dz = -0.015) => P(L1, G.cap(t), { pos: [0, y0, dz], rot: [rx - lift, 0, 0], scl: [r, r * 1.04, r * 1.04], key: 'hair' });
    switch (hs) {
      case 'crop': cap(0.4, 0.276); break;
      case 'fade': cap(0.36, 0.278); P(L1, G.cap(0.2), { pos: [0, y0 + 0.08, 0], scl: [0.25, 0.14, 0.25], key: 'hair' }); break;
      case 'curly': cap(0.46, 0.285); for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; P(L1, G.sphLo, { pos: [Math.cos(a) * (0.17 + 0.08 * e), y0 + 0.19 + (i % 2) * 0.03 - 0.08 * e, Math.sin(a) * (0.17 + 0.08 * e) - 0.03], scl: [0.09 * V, 0.08 * V, 0.09 * V], key: 'hair' }); } if (e > 0) for (let i = 0; i < 7; i++) { const a = Math.PI * (1.1 + 0.8 * i / 6); P(L1, G.sphLo, { pos: [Math.cos(a) * 0.24, y0 - 0.06, Math.sin(a) * 0.22 - 0.04], scl: [0.1, 0.11, 0.1], key: 'hair' }); } break;
      case 'afro': P(L1, G.sph, { pos: [0, y0 + 0.09 + 0.04 * e, -0.05], scl: [0.37 * (1 + 0.35 * e), 0.33 * (1 + 0.35 * e), 0.35 * (1 + 0.35 * e)], key: 'hair' }); break;
      case 'rainbow': for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; P(L1, G.sph, { pos: [Math.cos(a) * 0.2, y0 + 0.13 + Math.sin(a * 2) * 0.04, Math.sin(a) * 0.2 - 0.04], scl: [0.17, 0.16, 0.17], key: 'rb' + (i % 6) }); } P(L1, G.sph, { pos: [0, y0 + 0.24, -0.04], scl: [0.22, 0.17, 0.22], key: 'rb' + 2 }); break;   // the staff's rainbow wig
      case 'pony': cap(0.5, 0.285); if (e > 0) P(L1, G.sph, { pos: [0, y0 + 0.1, -0.2], scl: [0.17, 0.15, 0.12], key: 'hair' }); break;
      case 'braids': cap(0.52, 0.286); for (const s of [-1, 1]) { P(L1, G.cap1, { pos: [s * (0.16 + 0.03 * e), y0 - 0.2 - 0.12 * e, -0.13], rot: [0.12, 0, s * 0.12], scl: [0.048 * V, 0.17 * V, 0.048 * V], key: 'hair' }); P(L1, G.sphLo, { pos: [s * (0.175 + 0.03 * e), y0 - 0.42 - 0.28 * e, -0.1], scl: [0.04, 0.03, 0.04], key: 'band' }); } break;   // two braids over the shoulders
      case 'highbun': cap(0.5, 0.284, -0.34); P(L1, G.sph, { pos: [0, y0 + 0.3 + 0.07 * e, -0.06], scl: [0.13 * V, 0.12 * V, 0.13 * V], key: 'hair' }); P(L1, G.cyl, { pos: [0, y0 + 0.215, -0.05], scl: [0.07, 0.025, 0.07], key: 'band' }); break;
      case 'pixie': cap(0.42, 0.28, -0.32); P(L1, G.cap(0.24), { pos: [0.07, y0 + 0.13, 0.13], rot: [-1.05, 0, -0.45], scl: [0.17, 0.09, 0.13], key: 'hair' }); P(L1, G.sphLo, { pos: [-0.2, y0 - 0.02, 0.02], scl: [0.06, 0.09, 0.08], key: 'hair' }); break;   // short crop with a side-swept fringe and a tapered sideburn (no teammate has it)
      case 'bun': cap(0.5, 0.284); P(L1, G.sph, { pos: [0, y0 + 0.23 + 0.03 * e, -0.16 - 0.06 * e], scl: [0.11 * V * V, 0.1 * V * V, 0.11 * V * V], key: 'hair' }); break;
      case 'long': cap(0.52, 0.288); P(L1, G.cap1, { pos: [0, y0 - 0.17 - 0.15 * e, -0.15 - 0.03 * e], rot: [0.15, 0, 0], scl: [0.235 * (1 + 0.3 * e), 0.2 * V, 0.1 * V], key: 'hair' }); if (e > 0) for (const s of [-1, 1]) P(L1, G.cap1, { pos: [s * 0.24, y0 - 0.14, -0.05], scl: [0.06, 0.16, 0.08], key: 'hair' }); break;
      case 'spiky': cap(0.44, 0.282); for (let i = 0; i < 7; i++) { const a = (i / 6 - 0.5) * 2.2; P(L1, G.cone, { pos: [Math.sin(a) * 0.16, y0 + 0.24 - Math.abs(a) * 0.04, Math.cos(a) * 0.04 - 0.05], rot: [-0.3, 0, -a * 0.5], scl: [0.06, 0.16, 0.06], key: 'hair' }); } break;
      case 'mohawk': cap(0.3, 0.274, -0.2); for (let i = 0; i < 6; i++) P(L1, G.cone, { pos: [0, y0 + 0.27 - Math.abs(i - 2.5) * 0.02, 0.15 - i * 0.07], rot: [-0.4 + i * 0.14, 0, 0], scl: [0.045, 0.16, 0.07], key: 'hair' }); break;
      case 'locs': cap(0.46, 0.286); for (let i = 0; i < 9; i++) { const a = Math.PI * (0.15 + 0.7 * i / 8) + Math.PI; P(L1, G.cap1, { pos: [Math.cos(a) * 0.24, y0 - 0.08, Math.sin(a) * 0.24 * 0.9 - 0.02], scl: [0.035, 0.12, 0.035], key: 'hair' }); } break;
      default: // ball cap (forward) for 'cap'
        P(L1, G.cap(0.45), { pos: [0, y0 + 0.01, -0.01], rot: [-0.15, 0, 0], scl: [0.29, 0.3, 0.3], key: 'band' });
        P(L1, G.box, { pos: [0, y0 + 0.1, 0.27], rot: [0.25, 0, 0], scl: [0.3, 0.025, 0.2], key: 'band' });
    }
  }
  setExpr(e) { const fs = faceStyle(); if (e === this.expr && fs === this.fst) return; this.expr = e; this.fst = fs; this.faceTex.userData.redraw((c) => drawFace(c, this, e)); }
  palette(kit) { return this.gearPal(this.palette0(kit), kit); }
  gearPal(p, kit) {
    // sleeve: the kit's second color, black or white; the stripe takes the kit's accent (or white on black); tape white or a skin-tone wrap
    const G = this.gear, sec = this.team === 1 && this.g.opp.visor !== false ? '#a6f23a' : (lum(kit.base) > 0.75 ? (kit.sleeve || kit.trim) : kit.base);
    p.asl = G.slc === 'black' ? '#17151a' : G.slc === 'white' ? '#f2f0ec' : sec;
    p.aslS = contrast(p.asl, kit.accent || '#ffffff') > 2 ? (kit.accent || '#ffffff') : (lum(p.asl) > 0.5 ? '#17151a' : '#f2f0ec');
    p.tape = G.tapeC === 'white' ? '#f4f1ea' : hexMix(this.look.skin, '#d9b48a', 0.55); p.brace = G.brace[0] && G.brace[1] ? '#17151a' : '#f2f0ec';
    p.pad = G.kpc === 'black' ? '#1c1a20' : G.kpc === 'white' ? '#ecebe6' : sec;
    return p;
  }
  palette0(kit) {
    const L = this.look;
    const base = { skin: L.skin, skinD: shade(L.skin, -0.12), hair: L.hc, white: '#ffffff', gold: '#ffc83d', rb0: '#e8333a', rb1: '#ff8a1f', rb2: '#ffd23a', rb3: '#2fb84a', rb4: '#2f7de8', rb5: '#8a3fd8' };
    if (this.team === 1 && this.g.opp.visor !== false) return Object.assign(base, { sleeve: '#17131f', trim: '#a6f23a', shorts: '#0e0b14', sock: '#17131f', band: '#a6f23a', shoe: '#a6f23a', shoeT: '#17131f', sole: '#101010', pad: '#101010', glass: '#a6f23a', lens: '#0c1418' });
    const lightBase = lum(kit.base) > 0.75;
    return Object.assign(base, { sleeve: kit.sleeve || kit.base, trim: kit.trim, shorts: kit.shorts, sock: lightBase ? '#ffffff' : kit.base, band: kit.accent, shoe: '#f4f2ee', shoeT: kit.trim, sole: lightBase ? kit.trim : '#ffffff', pad: '#1c1a20', glass: '#222', lens: '#111' });
  }
  drawKit(kit) {
    this.jerseyTex.userData.redraw((c, w, h) => { drawJersey(c, w, 256, kit, this.name, this.num, this.boss); c.fillStyle = '#ffffff'; c.fillRect(0, 256, w, 16); });
    const pal = this.palette(kit); for (const g of this.geos) paintGeo(g, pal);
  }
  blankPose() { return { lean: 0.08, twist: 0, side: 0, head: 0, hipY: 0, sh: [0.15, 0.1, 0.15, 0.1], el: [-0.5, -0.5], hp: [0, 0], kn: [0.2, 0.2], spread: [0.08, 0.08], sq: 1, roll: 0, flip: 0 }; }
  reset() {
    this.x = 0; this.z = 0; this.h = 0; this.vx = 0; this.vz = 0; this.vh = 0;
    this.role = 'in'; this.held = null; this.held2 = null; this.oob = 0; this.backF = 0; this.qx = 0; this.qz = 0; this.forceHead = false;
    this.state = 'idle'; this.st = 0; this.ko = false;
    this.yaw = this.team === 0 ? 120 * DEG : -120 * DEG; this.runDir = 0; this.runF = 0; this.steps = 0; this.airF = 0; this.airSteps = 0; this.airPowerOK = false;
    this.catchF = -999; this.catchCool = 0; this.catchHeld = 0; this.shake = 0; this.shakeMax = 0; this.invuln = 0; this.tired = 0;
    this.ai = { t: 0, plan: null, delay: 0, press: -1, dodge: 0, dz: 0, home: null, think: 0, claimBall: null, dodgeAt: 0 };
    this.wantPower = false; this.throwType = 'normal'; this.throwTarget = null; this.passTarget = null;
    this.visible = true; this.root.visible = true; this.shadow.visible = true; this.popScale = 1;
    this.gait = null;
    this.lane = null; this.knock = null; this.happyT = 0; this.pendingOut = null; this.pendWhy = null; this.rushCarry = false; this.rushThrow = false; this.xAim = null; this.noLook = false; this.ninaPlay = null;
    if (this.faceTex) this.setExpr('neutral');
  }
  get infield() { return this.role === 'in'; }
  get hasBall() { return !!this.held; }
  get side() { return this.team === 0 ? -1 : 1; }
  facingVec() { return [Math.sin(this.yaw), Math.cos(this.yaw)]; }
  locked() { return LOCKED.has(this.state); }
  set(state) { this.state = state; this.st = 0; }
}

// gaze (soft-look 12/6, STYLE-BIBLE Motion: "heads lead a look by up to about 35 degrees, then shoulders follow, then feet"):
// head: up to 0.6 rad of neck yaw, +0.25 / -0.3 pitch; past `lead` the torso takes 45% of the extra (up to 0.45); past head + torso the feet
// re-plant (visual only, never while holding a ball). One critically damped spring per axis (w rad/s), so looks ease in with a little lag and settle.
// rigid long hair hangs past the shoulders, so those heads turn less on the neck and the shoulders take more (no hair through the body)
const HANG_HS = new Set(['long', 'locs', 'braids']);
const IDLE_STANCES = ['wide', 'stagger', 'loose', 'knees', 'defender', 'hands', 'shuffle', 'coiled', 'calm'];   // the athletic idle library (hip = ball-holder variant)
const IDLE_FIDGETS = ['shoulders', 'wrists', 'toetap', 'sleeve', 'lookback', 'reset', 'kneebounce', 'clap'];
const IDLE_FID_N = { shoulders: 54, wrists: 44, toetap: 46, sleeve: 56, lookback: 62, reset: 58, kneebounce: 64, clap: 50 };
const GAZE = { head: 0.6, up: 0.25, down: 0.3, lead: 0.35, torsoK: 0.45, torso: 0.45, feet: 0.6, w: 6.5, wOff: 11, feetEase: 0.045, neck: 0.66 };
const NOI = { mx: 0, mz: 0, dash: 0, holdRun: false, throw: false, catch: false, catchHeld: false, jump: false, pass: false };
const DODGE_HIT = { lean: { r: 0.62, top: 1.7 }, dive: { r: 0.95, top: 0.62 }, spin: { r: 0.8, top: 1.9 }, matador: { r: 0.5, top: 1.75 }, getup: { r: 1, top: 0.9 } };
const DODGES = new Set(['lean', 'dive', 'spin', 'matador']);
const LOCKED = new Set(['lean', 'dive', 'spin', 'matador', 'getup', 'pump', 'teeter', 'stagger', 'windup', 'release', 'recover', 'catch', 'bobble', 'hitstun', 'knock', 'down', 'getup', 'ko', 'tired', 'squat', 'land', 'walkin', 'drop', 'pwind', 'prel', 'prec', 'block']);

// ---------------------------------------------------------------- editions (PC native and Mobile native are two builds; the picker routes between them)
const ED_KEY = 'fbg-edition';
const ED_URLS = { pc: 'https://gordonusc.github.io/final-boss-pc/play/', mobile: 'https://gordonusc.github.io/final-boss/play/' };
function readEd() { try { const v = localStorage.getItem(ED_KEY); return v === 'pc' || v === 'mobile' ? v : null; } catch (e) { return null; } }
function saveEd(v) { try { localStorage.setItem(ED_KEY, v); } catch (e) { } }
function guessEdition() {
  // a mouse or trackpad on a laptop-or-larger screen suggests PC; touch-first or a small screen suggests Mobile
  const mm = (q) => !!(window.matchMedia && matchMedia(q).matches);
  const fine = mm('(pointer: fine)'), coarse = mm('(pointer: coarse)');
  const big = Math.min(screen.width || 0, screen.height || 0) >= 700 && Math.max(screen.width || 0, screen.height || 0) >= 1000;
  return fine && !coarse && big ? 'pc' : 'mobile';
}
function readSnd() { try { return localStorage.getItem('fbg-sound2'); } catch (e) { return null; } }
function saveSnd(v) { try { localStorage.setItem('fbg-sound2', v ? 'on' : 'off'); } catch (e) { } }
// camera views (pause menu, V key; saved as fbg-cam). Game is the original camera and the default
const CAM_VIEWS = ['game', 'broadcast', 'sideline', 'courtside'], CAM_NAMES = { game: 'Game', broadcast: 'Broadcast', sideline: 'Sideline', courtside: 'Courtside' };

// ---------------------------------------------------------------- audio
// World Champions swaps the lines that name FINAL BOSS or THE GLITCHES (transcribed 12/5) for its own ElevenLabs calls, or silence
const WC_VO = { vo_win: 'wc_win', vo_lose: 'vo_handup', vo_point_fb: 'wc_point', vo_point_gl: null, vo_lead: null, vo_tide: null, vo_opptide: null, vo_boss: null, vo_phase2: null, vo_go: 'wc_rush', vo_headshot: null, vo_mo3: null, vo_mo4: null };   // vo_mo3/4 name FINAL BOSS and THE GLITCHES
// rotating theme songs: file id -> loop start/end in seconds (bar lines); THEME_SLOTS maps the old loop names to a level
const THEMES = { thai: { s: 4.0376, e: 116.0372 }, futurebass: { s: 18.0383, e: 107.6430 }, dnb: { s: 15.0399, e: 104.3485 }, popdance: { s: 0.5130, e: 101.1720 }, anthem: { s: 1.9275, e: 114.4286 } };
const THEME_IDS = Object.keys(THEMES);
const THEME_SLOTS = { music_menu: 1, music_match: 1, music_weekend: 0.55 };
class Sfx {
  constructor() { this.on = false; this.ctx = null; }
  enable(v) { this.on = v; if (!v && this.mus) { try { this.mus.s.stop(); } catch (e) { } this.mus = null; this.musName = null; } if (v && !this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination); this.noiseBuf = this.makeNoise(); } catch (e) { this.on = false; } } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); }
  makeNoise() { const b = this.ctx.createBuffer(1, this.ctx.sampleRate * 1.5, this.ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; }
  // synthesized tones and noise are retired (2026-10-26): every sound is an ElevenLabs or Kenney sample; WebAudio only mixes
  tone() { }
  noise() { }
  _toneRetired(type, f0, f1, dur, vol = 0.3, delay = 0) {
    if (!this.on || !this.ctx) return; const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  _noiseRetired(dur, f0, f1, q = 1, vol = 0.3, delay = 0, type = 'bandpass') {
    if (!this.on || !this.ctx) return; const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.05, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  }
  _throw(p) { this.noise(p ? 0.45 : 0.22, p ? 500 : 900, p ? 4000 : 2400, 2, p ? 0.5 : 0.3); if (p) this.tone('sawtooth', 220, 880, 0.4, 0.08); }
  _hit(p) { this.tone('sine', p ? 150 : 190, 45, p ? 0.35 : 0.2, 0.7); this.noise(0.12, 1800, 300, 0.8, 0.5); }
  _catch() { this.tone('square', 660, 990, 0.08, 0.18); this.tone('square', 990, 1320, 0.1, 0.14, 0.06); this.noise(0.06, 3000, 2000, 1, 0.25); }
  bobble() { this.smp('catch', 0.5, 0.8); }
  _crowd(big) { this.noise(big ? 1.4 : 0.9, 600, 1400, 0.4, big ? 0.35 : 0.2); }
  _step() { this.tone('sine', 120, 80, 0.04, 0.12); }
  ko() { this.smp('ko_sting', 0.55); }
  _buzz() { this.tone('square', 140, 120, 0.7, 0.18); }
  tick() { this.smp('ui_move', 0.35); }
  _roar(l = 1) {
    this.noise(0.9 + 1.6 * l, 520, 1300, 0.5, 0.18 + 0.2 * l); this.noise(0.8 + 1.2 * l, 160, 240, 0.7, 0.12 * l, 0, 'lowpass');
    for (let k = 0; k < Math.round(l * 3); k++) this.tone('sine', 1800 + Math.random() * 500, 2500 + Math.random() * 400, 0.3, 0.04, 0.15 + k * 0.32);
    for (let i = 0; i < Math.round(10 * l); i++) this.noise(0.05, 2100, 1500, 1.3, 0.14, 0.1 + Math.random() * (0.6 + l));
  }
  _groan(l = 1) { this.noise(0.6 + 1.2 * l, 640, 190, 0.6, 0.1 + 0.18 * l); this.tone('sawtooth', 200, 125, 0.4 + 0.9 * l, 0.03); }
  _ooh() { this.noise(0.9, 300, 950, 0.8, 0.2); }
  _chant() { for (const r of [0, 1.2]) for (const t of [0, 0.3, 0.6, 0.78, 0.96]) this.noise(0.06, 2300, 1600, 1.4, 0.3, r + t); }
  // ---- recorded audio (ElevenLabs + Kenney CC0), loaded from assets/audio/ once sound is on; the synth versions above are the fallback
  ensure() {
    if (this.loading || !this.ctx || !this.base) return; this.loading = true; this.buf = this.buf || {};
    const C = this.ctx;
    this.sfxBus = C.createGain(); this.sfxBus.connect(this.master);
    this.bedBus = C.createGain(); this.bedBus.connect(this.master);
    this.vBus = C.createGain(); this.vBus.gain.value = 1.15; this.vBus.connect(this.master);
    const names = ['crowd_bed', 'crowd_hype', 'crowd_roar', 'crowd_groan', 'crowd_ooh', 'crowd_chant', 'hit', 'catch', 'throw', 'whistle', 'buzzer', 'squeak', 'bounce',
      'ui_move', 'ui_select', 'ui_back', 'big_hit', 'ko_sting', 'vo_choose', 'vo_pc', 'vo_mobile', 'vo_ko', 'vo_boss',
      'vo_three', 'vo_two', 'vo_one', 'tick_3', 'tick_2', 'tick_1', 'call_fb', 'call_gl', 'vo_double', 'vo_triple', 'vo_save', 'vo_mo1', 'vo_mo2', 'vo_mo3', 'vo_mo4', 'deflect_pop', 'ball_left_1', 'ball_left_2', 'ball_left_3', 'ball_right_1', 'ball_right_2', 'ball_right_3',
      'vo_open', 'vo_rps', 'vo_ready', 'vo_set', 'vo_go', 'vo_next', 'vo_catch', 'vo_headshot', 'vo_tide', 'vo_opptide', 'vo_lead', 'vo_point_fb', 'vo_point_gl', 'vo_phase2', 'vo_ot', 'vo_win', 'vo_lose', 'vo_clutch'];
    for (let i = 0; i < 5; i++) names.push('k_hit' + i, 'k_power' + i, 'k_step' + i, 'k_bounce' + i);
    setTimeout(() => this.flushWant(), 0);
    for (const n of names) {
      fetch(this.base + n + '.mp3').then(r => r.ok ? r.arrayBuffer() : null).then(ab => { if (ab) C.decodeAudioData(ab, b => { this.buf[n] = b; }, () => {}); }).catch(() => {});
    }
  }
  smp(n, vol = 1, rate = 1, delay = 0, bus) {
    if (!this.on || !this.ctx) return null; this.ensure();
    const b = this.buf && this.buf[n]; if (!b) return null;
    const C = this.ctx, s = C.createBufferSource(), g = C.createGain();
    s.buffer = b; s.playbackRate.value = rate; g.gain.value = vol; s.connect(g); g.connect(bus || this.sfxBus); s.start(C.currentTime + delay); return s;
  }
  smpAt(n, vol, offset, dur, bus) {
    // play part of a sample (the Burden count words)
    if (!this.on || !this.ctx) return null; this.ensure(); const b = this.buf && this.buf[n]; if (!b) return null;
    const C = this.ctx, s = C.createBufferSource(), g = C.createGain(); s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(bus || this.sfxBus);
    s.start(C.currentTime, offset, dur); return s;
  }
  wcChant(want) {
    // World Champions: a quiet U-S-A chant bed while Team USA has the momentum. The 15 s take is not a seamless loop, so each repeat
    // fades in over 1.5 s while the last one fades out (crossfade), on the crowd bed bus.
    if (!this.on || !this.ctx || !this.buf || !this.buf.wc_chant_usa) return;
    const C = this.ctx, now = C.currentTime, b = this.buf.wc_chant_usa, X = 1.5, V = 0.22;
    if (!this.wcChG) { this.wcChG = C.createGain(); this.wcChG.gain.value = 0; this.wcChG.connect(this.bedBus || this.sfxBus); this.wcChNext = 0; }
    this.wcChG.gain.setTargetAtTime(want ? 1 : 0, now, want ? 0.6 : 0.9);
    if (!want) { if (this.wcChNext && now > this.wcChNext + 3) this.wcChNext = 0; return; }
    if (!this.wcChNext || this.wcChNext < now) this.wcChNext = now;
    if (this.wcChNext - now > 0.5) return;
    const s = C.createBufferSource(), g = C.createGain(), t = this.wcChNext, d = b.duration;
    s.buffer = b; s.connect(g); g.connect(this.wcChG);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(V, t + X); g.gain.setValueAtTime(V, t + d - X); g.gain.linearRampToValueAtTime(0.0001, t + d);
    s.start(t); s.stop(t + d + 0.05); this.wcChNext = t + d - X;
  }
  any(prefix, vol, rate) { return this.smp(prefix + ((Math.random() * 5) | 0), vol, rate * (0.94 + Math.random() * 0.12)); }
  vo(n, prio = 1) {
    // one announcer line at a time; a higher-priority call may talk over a lower one; the crowd ducks under the voice
    if (WC.on && n in WC_VO) { n = WC_VO[n]; if (!n) return; }
    if (!this.on || !this.ctx) return; const now = this.ctx.currentTime;
    if (now < (this.voUntil || 0) && prio <= (this.voPrio || 0)) return;
    const s = this.smp(n, 1, 1, 0, this.vBus); if (!s) return;
    const d = s.buffer.duration; this.voUntil = now + d; this.voPrio = prio;
    if (this.onVo) this.onVo(n);
    this.bedBus.gain.cancelScheduledValues(now); this.bedBus.gain.setTargetAtTime(0.4, now, 0.04); this.bedBus.gain.setTargetAtTime(1, now + d, 0.35);
    if (this.musBus) { this.musBus.gain.cancelScheduledValues(now); this.musBus.gain.setTargetAtTime(0.14, now, 0.05); this.musBus.gain.setTargetAtTime(0.3, now + d, 0.4); }
  }
  mood(m, e, live) {
    // crowd beds: a steady murmur that swells with excitement, plus a cheering loop that rises with a happy crowd
    if (!this.ctx) return;
    const want = this.on && live && this.buf && this.buf.crowd_bed && this.buf.crowd_hype, bedN = WC.on && this.buf && this.buf.wc_crowd_bed ? 'wc_crowd_bed' : 'crowd_bed';   // World Champions: the Bangkok arena bed
    if (this.beds && this.bedN !== bedN) { const t = this.ctx.currentTime; for (const b of this.beds) { b.g.gain.setTargetAtTime(0, t, 0.3); b.s.stop(t + 1.5); } this.beds = null; }
    if (want && !this.beds) {
      const C = this.ctx; this.bedN = bedN; this.beds = [bedN, 'crowd_hype'].map(n => { const s = C.createBufferSource(), g = C.createGain(); s.buffer = this.buf[n]; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(this.bedBus); s.start(); return { s, g }; });
    }
    if (!want && this.beds) { const t = this.ctx.currentTime; for (const b of this.beds) { b.g.gain.setTargetAtTime(0, t, 0.2); b.s.stop(t + 1.2); } this.beds = null; }
    if (!this.beds) return;
    const t = this.ctx.currentTime, up = Math.max(0, m), dn = Math.max(0, -m);
    this.beds[0].g.gain.setTargetAtTime(0.55 + 0.35 * e - 0.25 * dn, t, 0.3);
    this.beds[1].g.gain.setTargetAtTime(Math.min(0.85, up * (0.25 + 0.75 * e)), t, 0.35);
  }
  throw(p) { if (this.smp('throw', p ? 0.95 : 0.6, p ? 0.82 : 1 + Math.random() * 0.12)) { if (p) this.tone('sawtooth', 220, 880, 0.4, 0.04); } else this._throw(p); }
  hit(p) { const fs = this.fmtSnd('hit'); if (fs) { this.smp(fs, p ? 1 : 0.8, (p ? 0.9 : 1) * (0.96 + Math.random() * 0.08)); return; } if (this.any(p ? 'k_power' : 'k_hit', p ? 1 : 0.8, p ? 0.9 : 1)) { this.smp('hit', p ? 0.9 : 0.55, p ? 0.85 : 1.05); } else this._hit(p); }
  catch() { const fs = this.fmtSnd('catch'); if (fs) { this.smp(fs, 0.95, 0.97 + Math.random() * 0.08); return; } if (!this.smp('catch', 0.95, 0.97 + Math.random() * 0.08)) this._catch(); }
  crowd(big) { if (!this.smp('crowd_roar', big ? 0.9 : 0.5)) this._crowd(big); }
  step() { if (!this.any('k_step', 0.22, 1.1)) this._step(); }
  buzz() { if (!this.smp('buzzer', 0.75)) this._buzz(); }
  roar(l = 1) { if (WC.on && this.smp('wc_roar', 0.4 + 0.5 * l)) return; if (!this.smp('crowd_roar', 0.45 + 0.5 * l)) this._roar(l); }   // World Champions: the assets-v2 arena roar
  groan(l = 1) { if (!this.smp('crowd_groan', 0.35 + 0.55 * l)) this._groan(l); }
  ooh() { if (!this.smp('crowd_ooh', 0.75)) this._ooh(); }
  chant() { if (!this.smp(!WC.on && SC.team === 'finalboss' && this.buf && this.buf.crowd_fb_chant && Math.random() < 0.5 ? 'crowd_fb_chant' : 'crowd_chant', 0.8)) this._chant(); }   // the crowd chants FINAL BOSS only for FINAL BOSS
  whistle() { this.smp('whistle', 0.35, 1 + Math.random() * 0.05); }
  squeak() { const t = this.ctx ? this.ctx.currentTime : 0; if (t - (this.lastSq || 0) < 0.25) return; this.lastSq = t; this.smp('squeak', 0.4, 0.9 + Math.random() * 0.25); }
  // World Champions: Foam and Cloth balls sound different (footage/BALL-FEEL.md); Sin City keeps its sounds. fmtSnd returns the loaded
  // format sample for a ball event, or null (Sin City, or the file not loaded yet: the old sound plays).
  fmtSnd(n) { const f = WC.on && WC.fmt, k = 'ball_' + f + '_' + n; return f && this.buf && this.buf[k] ? k : null; }
  bounce(k) { const t = this.ctx ? this.ctx.currentTime : 0; if (t - (this.lastBn || 0) < 0.05) return; this.lastBn = t; const fs = this.fmtSnd('bounce'); if (fs) { this.smp(fs, (0.3 + 0.6 * k) * (WC.fmt === 'cloth' ? 0.8 : 1), 0.95 + Math.random() * 0.1 + 0.08 * (1 - k)); return; } if (!this.any('k_bounce', 0.25 + 0.5 * k, 1.15)) this.smp('bounce', 0.3 + 0.5 * k); }
  block() { const fs = this.fmtSnd('block'); if (fs) { this.smp(fs, 0.9, 0.96 + Math.random() * 0.08); return; } this.hit(false); }
  stinger() { this.smp('ui_select', 0.8); }
  ui(n) { this.smp('ui_' + n, n === 'move' ? 0.45 : 0.8); }
  bigHit() { this.smp('big_hit', 0.85); }
  unlock() {
    // iOS: create and resume the context inside the first tap, and play one silent frame so later sounds are allowed
    try {
      if (!this.ctx) { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination); }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      const b = this.ctx.createBuffer(1, 1, 22050), s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.ctx.destination); s.start(0);
      this.unlocked = true;
    } catch (e) { }
  }
  // ---- rotating theme songs (Gordon 12/6): five ElevenLabs takes on one shared motif (worlds-boss-rush-20261205/music/MOTIF.md).
  // One is picked at random per page load and plays wherever the menu, match or weekend loop used to; each new match after the
  // first moves to a different one (never the same twice in a row). The old loops stay as the fallback if a theme fails to load.
  themePick(avoid) { const ids = THEME_IDS.filter(k => k !== avoid); return ids[Math.floor(Math.random() * ids.length)] || THEME_IDS[0]; }
  nextTheme() { this.theme = this.themePick(this.theme || null); return this.theme; }
  music(name) {
    // one music loop at a time (menu or match), streamed in only when sound is on; crossfades and ducks under the announcer
    this.wantMusic = name;
    if (!this.on || !this.ctx || !this.base) return;
    const C = this.ctx;
    if (!this.musBus) { this.musBus = C.createGain(); this.musBus.gain.value = 0.3; this.musBus.connect(this.master); }
    const slot = name && THEME_SLOTS[name];
    if (slot != null && this.themeBase && !(this.themeBad && this.themeBad[this.theme || ''])) {
      if (!this.theme) this.theme = this.themePick(null);
      const id = this.theme, key = 'theme_' + id;
      this.musLvl = slot;   // the weekend and World Champions screens sat about 6 dB lower than menu and match; keep that balance
      if (this.musName === key) { if (this.mus) this.mus.g.gain.setTargetAtTime(slot, C.currentTime, 0.6); return; }
      const t = C.currentTime;
      if (this.mus) { const o = this.mus; o.g.gain.setTargetAtTime(0, t, 0.35); try { o.s.stop(t + 2); } catch (e) { } this.mus = null; }
      this.musName = key; this.buf = this.buf || {};
      // keep only the current theme decoded (~41 MB PCM each); the fading source still holds its own buffer until it stops
      for (const k in this.buf) if (k.startsWith('theme_') && k !== key) delete this.buf[k];
      const T = THEMES[id];
      const go = (b) => { if (this.musName !== key || !this.on) return; const s = C.createBufferSource(), g = C.createGain(); s.buffer = b; s.loop = true;
        // loop points sit on bar lines (seconds, measured on the encoded files) so MP3 padding never leaves a gap
        if (T && b.duration > T.e) { s.loopStart = T.s; s.loopEnd = T.e; }
        g.gain.value = 0; s.connect(g); g.connect(this.musBus); s.start(); g.gain.setTargetAtTime(this.musLvl, C.currentTime, 0.5); this.mus = { s, g }; };
      if (this.buf[key]) return go(this.buf[key]);
      const bad = () => { this.themeBad = this.themeBad || {}; this.themeBad[id] = 1; if (this.musName === key) { this.musName = null; this.music(this.wantMusic); } };
      fetch(this.themeBase + id + '.mp3').then(r => r.ok ? r.arrayBuffer() : null).then(ab => { if (!ab) return bad(); C.decodeAudioData(ab, b => { this.buf[key] = b; go(b); }, bad); }).catch(bad);
      return;
    }
    if (this.musName === name) return;
    const t = C.currentTime;
    if (this.mus) { const o = this.mus; o.g.gain.setTargetAtTime(0, t, 0.25); try { o.s.stop(t + 1.5); } catch (e) { } this.mus = null; }
    this.musName = name; if (!name) return;
    this.buf = this.buf || {};
    const go = (b) => { if (this.musName !== name || !this.on) return; const s = C.createBufferSource(), g = C.createGain(); s.buffer = b; s.loop = true;
      // exact bar lengths, so MP3 padding never leaves a gap in Safari
      const L = { music_menu: 30.0, music_match: 46.286, music_weekend: 43.279 }[name]; if (L && b.duration > L) { s.loopStart = 0; s.loopEnd = L; } g.gain.value = 0; s.connect(g); g.connect(this.musBus); s.start(); g.gain.setTargetAtTime(1, C.currentTime, 0.4); this.mus = { s, g }; };
    if (this.buf[name]) return go(this.buf[name]);
    fetch(this.base + name + '.mp3').then(r => r.ok ? r.arrayBuffer() : null).then(ab => { if (ab) C.decodeAudioData(ab, b => { this.buf[name] = b; go(b); }, () => { }); }).catch(() => { });
  }
}

// ---------------------------------------------------------------- the game
class Game {
  constructor(el, opts) {
    this.opts = Object.assign({ mode: 'fb', difficulty: 'normal', sound: true, look: null, control: 'BELLAMY', basePath: BASE }, opts || {});
    this.base = this.opts.basePath;
    this.el = el;
    this.rm = this.opts.reducedMotion != null ? !!this.opts.reducedMotion : !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.level = AI_LEVEL[this.opts.difficulty] || AI_LEVEL.normal;
    this.look = this.opts.look || DEFAULT_LOOK; this.mode = this.opts.mode === 'vc' ? 'vc' : 'fb';
    this.controlKey = rosterKey(this.opts.player) || rosterKey(this.opts.control) || 'BELLAMY';
    this.squad = ROSTER.map(r => r.key);
    this.opp = oppFrom(this.opts.opponent);   // data-driven opponent (teams.json); THE GLITCHES by default
    this.ruleRandom = Math.random;   // replaced only in deterministic rule tests
    this.sfx = new Sfx(); this.sfx.base = this.base + 'assets/audio/'; this.sfx.themeBase = this.base + 'assets/music/themes/';
    // QA ring buffer: countdown and announcer events with sim time, so automated playtests can measure timing
    this.qa = []; this.qaLog = (ev, o) => { this.qa.push(Object.assign({ ev, frame: this.frame, ctlT: +(this.ctlT || 0).toFixed(3), ms: Math.round(performance.now()) }, o || {})); if (this.qa.length > 80) this.qa.shift(); };
    this.sfx.onVo = (n) => this.qaLog('vo', { n });
    this.keys = {}; this.edge = {}; this.lastTap = { dir: 0, f: -99 };
    this.touch = { mx: 0, mz: 0, run: false, btn: {} };
    this.matchesStarted = 0; this.frame = 0; this.phase = 'title'; this.paused = false; this.visible = true; this.hitstop = 0; this.slowS = 0;
    this.shakeAmp = 0; this.shakeF = 0; this.shakeMax = 1; this.fever = false;
    this.fx = []; this.queue = [[], []]; this.rushT = 999;
    this.stats = { hits: 0, catches: 0, power: 0, kos: 0, bestCombo: 0, headshots: 0, backIn: 0, blocks: 0 };
    // PC native: a page opts in with { native: true }; it only takes effect with a fine pointer (mouse or trackpad), never on touch
    const finePtr = !!(window.matchMedia && matchMedia('(pointer: fine)').matches);
    this.native = !!this.opts.native && finePtr && !this.opts.touch;
    this.edition = this.opts.edition === 'pc' ? 'pc' : 'mobile';
    this.edUrls = Object.assign({}, ED_URLS, this.opts.editions || {});
    this.mobile = this.edition === 'mobile' && (!finePtr || !!this.opts.touch || !!(window.matchMedia && matchMedia('(pointer: coarse)').matches));
    this.texQ = this.native ? 2 : 1; this.full = false; this.rs = 1; this.dts = [];
    this.buildDOM();
    if (!this.initGL()) return;
    this.buildWorld();
    this.buildStands();
    this.makeBalls();
    this.buildTeams();
    this.applyLook(this.look);
    this.applyMode(this.mode);
    this.bindInput();
    this.resetMatch();
    this.showTitle();
    if (this.wantPicker() && !this.opts.worlds && !(this.edition === 'mobile' && this.ftueFirst())) this.showPicker();
    this.last = performance.now(); this.acc = 0;
    this.loop = this.loop.bind(this); this.raf = requestAnimationFrame(this.loop);
    if (document.fonts && document.fonts.load) {
      const redo = () => { if (this.dead) return; this.applyLook(this.look); this.drawBanner(); };
      Promise.all([document.fonts.load(font(60)), document.fonts.load("600 14px 'Chakra Petch'"), document.fonts.load("40px 'Permanent Marker'"), document.fonts.load('60px Yellowtail')]).then(redo).catch(() => { });
      let fq = 0; document.fonts.addEventListener && document.fonts.addEventListener('loadingdone', () => { clearTimeout(fq); fq = setTimeout(redo, 120); });
      setTimeout(redo, 2500);
    }
  }

  buildDOM() {
    if (EMBED_CSS && !document.querySelector('[data-fbg-css]')) {
      const st = document.createElement('style'); st.dataset.fbgCss = '1'; st.textContent = EMBED_CSS; document.head.appendChild(st);
    } else if (!document.querySelector('[data-fbg-css]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = this.base + 'game.css'; l.dataset.fbgCss = '1'; document.head.appendChild(l);
    }
    if (!document.querySelector('link[href*="Permanent+Marker"]')) {
      const f3 = document.createElement('link'); f3.rel = 'stylesheet'; f3.href = 'https://fonts.googleapis.com/css2?family=Knewave&display=swap'; document.head.appendChild(f3);
      const f2 = document.createElement('link'); f2.rel = 'stylesheet'; f2.href = 'https://fonts.googleapis.com/css2?family=Permanent+Marker&family=Yellowtail&display=swap'; document.head.appendChild(f2);
    }
    if (!document.querySelector('link[href*="family=Archivo"]')) {
      const fa = document.createElement('link'); fa.rel = 'stylesheet'; fa.href = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@125,800;125,900&display=swap'; document.head.appendChild(fa);
    }
    if (!document.querySelector('link[href*="family=Teko"]')) {
      const f = document.createElement('link'); f.rel = 'stylesheet'; f.href = 'https://fonts.googleapis.com/css2?family=Teko:wght@500;600;700&family=Chakra+Petch:wght@400;600;700&display=swap'; document.head.appendChild(f);
    }
    const r = document.createElement('div'); r.className = 'fbg-root'; this.root = r;
    r.innerHTML = `
<div class="fbg-stage" tabindex="0" role="application" aria-label="Boss Rush dodgeball game. Keyboard or touch controls.">
  <canvas class="fbg-canvas" aria-hidden="true"></canvas>
  <div class="fbg-vignette"></div>
  <div class="fbg-world"></div>
  <div class="fbg-flash"></div>
  <div class="fbg-hud">
    <div class="fbg-team l"><div class="fbg-tname"><span class="fbg-crest">${CREST_FB}</span><span>FINAL BOSS</span></div><div class="fbg-live" data-t="0"></div><i class="fbg-mom" aria-hidden="true"><b class="m0"></b></i><div class="fbg-q" data-t="0"></div></div>
    <div class="fbg-mid"><div class="fbg-games"><b class="fbg-g0">0</b><div class="fbg-clock">3:00</div><b class="fbg-g1">0</b></div><div class="fbg-sub">GAME 1</div><div class="fbg-score">0</div></div>
    <div class="fbg-team r"><div class="fbg-tname"><span>${this.opp.name}</span><span class="fbg-crest g">${CREST_GL}</span></div><div class="fbg-live" data-t="1"></div><i class="fbg-mom" aria-hidden="true"><b class="m1"></b></i><div class="fbg-q" data-t="1"></div></div>
  </div>
  <div class="fbg-crowd" aria-hidden="true"><span>CROWD WATCHING</span><i><b></b></i></div>
  <div class="fbg-ctl" hidden></div>
  <div class="fbg-bossbar"><span>GLITCH KING</span><i></i></div>
  <div class="fbg-coach" aria-live="polite"><i class="fbg-coach-c" aria-hidden="true"></i><span>${this.opts.worlds ? 'NINA FIORE PLAYBOOK' : 'COACH FIORE'}</span><b></b></div>
  <div class="fbg-next" aria-live="polite" hidden></div>
  <div class="fbg-cd" hidden aria-hidden="true"><div class="fbg-cd-disc"><b class="fbg-cd-n"></b></div><span class="fbg-cd-t"></span></div>
  <div class="fbg-meter"><b>DASH</b><div class="fbg-steps"></div><span class="fbg-mhint"></span></div>
  <div class="fbg-keys" aria-hidden="true"><span><i>WASD</i>Move</span><span class="k-throw"><i>J</i><i class="m">LMB</i>Throw</span><span class="k-catch"><i>K</i><i class="m">RMB</i>Catch</span><span class="k-dash"><i>U</i>Dash</span><span><i>L</i>Jump</span><span class="k-pass"><i>Shift</i><i>E</i>Pass</span><span><i>Q</i>Switch</span><span><i>Esc</i>Time out</span><span><i>M</i>Menu</span></div>
  <div class="fbg-btns"><button class="fbg-btn ghost fbg-qual" type="button">Quality: Auto</button><button class="fbg-btn ghost fbg-menu" type="button" hidden>Menu <span class="fbg-kbd">M</span></button><button class="fbg-btn ghost fbg-sound" type="button" aria-pressed="${readSnd() !== 'off'}">${readSnd() !== 'off' ? 'Sound on' : 'Sound off'}</button><button class="fbg-btn ghost fbg-pause" type="button">Time out</button></div>
  <div class="fbg-vs" hidden></div>
  <div class="fbg-poster"><p>Boss Rush needs WebGL. This is a still from the game.</p></div>
  <div class="fbg-sr" aria-live="polite"></div>
  <div class="fbg-rotate" hidden role="dialog" aria-label="Turn your phone sideways"><div class="fbg-rot-card"><i class="fbg-rot-phone" aria-hidden="true"></i><b>TURN IT SIDEWAYS</b><span>Boss Rush plays best in landscape: the whole court, thumbs on both sides.</span><button type="button" class="fbg-btn ghost fbg-rot-tall">Play tall anyway</button></div></div>
</div>
<div class="fbg-touch" aria-label="Touch controls">
  <div class="fbg-stickzone"><div class="fbg-stick"><div class="fbg-knob"></div></div></div>
  <button class="fbg-tb dash" data-b="sprint" type="button" aria-label="Dash, hold">DASH</button>
  <div class="fbg-tbtns">
    <button class="fbg-tb catch" data-b="catch" type="button">CATCH</button>
    <button class="fbg-tb throw" data-b="throw" type="button">THROW</button>
    <button class="fbg-tb" data-b="pass" type="button">PASS</button>
    <button class="fbg-tb" data-b="jump" type="button">JUMP</button>
  </div>
  <button class="fbg-tb sw" data-b="switch" type="button" aria-label="Switch player">SWITCH</button>
  <button class="fbg-tb callb" data-b="call" type="button" aria-label="Call a team play">CALL</button>
  <button class="fbg-tb fakeb" data-b="fake" type="button" aria-label="Pump fake">FAKE</button>
</div>
<div class="fbg-ov" hidden><div class="fbg-card"></div></div>`;
    this.el.appendChild(r);
    const q = (s) => r.querySelector(s);
    this.$ = { stage: q('.fbg-stage'), canvas: q('.fbg-canvas'), world: q('.fbg-world'), flash: q('.fbg-flash'), clock: q('.fbg-clock'), score: q('.fbg-score'), crowd: q('.fbg-crowd'), crowdL: q('.fbg-crowd span'), crowdB: q('.fbg-crowd b'),
      looknm: q('.fbg-looknm') || document.createElement('div'), chip: q('.fbg-chip'), l0: q('.fbg-live[data-t="0"]'), l1: q('.fbg-live[data-t="1"]'), q0: q('.fbg-q[data-t="0"]'), q1: q('.fbg-q[data-t="1"]'),
      mom0: q('.fbg-mom .m0'), mom1: q('.fbg-mom .m1'), g0: q('.fbg-g0'), g1: q('.fbg-g1'), sub: q('.fbg-sub'), ctl: q('.fbg-ctl'), boss: q('.fbg-bossbar'), bossI: q('.fbg-bossbar i'),
      meter: q('.fbg-meter'), meterB: q('.fbg-meter b'), mhint: q('.fbg-mhint'), steps: q('.fbg-steps'), vs: q('.fbg-vs'), ov: q('.fbg-ov'), card: q('.fbg-card'), sound: q('.fbg-sound'), qual: q('.fbg-qual'), pause: q('.fbg-pause'), sr: q('.fbg-sr'),
      poster: q('.fbg-poster'), coach: q('.fbg-coach'), coachB: q('.fbg-coach b'), cd: q('.fbg-cd'), cdN: q('.fbg-cd-n'), cdT: q('.fbg-cd-t'), touch: q('.fbg-touch'), knob: q('.fbg-knob'), stick: q('.fbg-stick'), keys: q('.fbg-keys'), menu: q('.fbg-menu') };
    this.$.poster.style.backgroundImage = `url(${assetURL(this.base, 'poster.jpg')})`;
    for (let i = 1; i <= 9; i++) { const c = document.createElement('i'); this.$.steps.appendChild(c); }
    if (this.rm) r.classList.add('rm');
    const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    if (coarse || this.opts.touch) r.classList.add('has-touch');
    if (this.native) { r.classList.add('is-native'); this.$.menu.hidden = false; this.$.qual.hidden = true; }
    r.classList.add('ed-' + this.edition);
    if (this.mobile) {
      // Mobile native: no page scroll or pinch zoom inside the game, and the first tap unlocks audio on iOS
      r.classList.add('is-mobile'); this.$.qual.hidden = true;
      const stop = (e) => { if (e.cancelable) e.preventDefault(); };
      r.addEventListener('gesturestart', stop); r.addEventListener('dblclick', stop);
      r.addEventListener('touchmove', (e) => { if (!(e.target.closest && e.target.closest('.fbg-card'))) stop(e); }, { passive: false });
      try { this.tallOK = sessionStorage.getItem('fbg-tall') === '1'; } catch (e) { }
      r.querySelector('.fbg-rot-tall').addEventListener('click', () => { this.tallOK = true; try { sessionStorage.setItem('fbg-tall', '1'); } catch (e) { } this.checkRotate(); });
    }
    this.onFirstTap = () => { this.sfx.unlock(); r.removeEventListener('pointerdown', this.onFirstTap, true); };
    r.addEventListener('pointerdown', this.onFirstTap, true);
    if (this.opts.fill) r.classList.add('is-fill');
    // settings buttons live inside whichever card is open (title, menu, results); one delegated handler serves them all
    this.$.card.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-q],[data-d]'); if (!b) return;
      if (b.dataset.q) this.setQuality(b.dataset.q);
      else if (b.dataset.d === 'full') this.setFull(!this.full);
      else if (b.dataset.d === 'fs') this.toggleFullscreen();
      this.syncMenu();
    });
    this.$.menu.addEventListener('click', () => { if (this.paused) this.resume(); else this.pause('menu'); });
    this.onFs = () => { this.syncMenu(); if (!(document.fullscreenElement || document.webkitFullscreenElement)) this.$.stage.focus({ preventScroll: true }); };
    document.addEventListener('fullscreenchange', this.onFs); document.addEventListener('webkitfullscreenchange', this.onFs);
    this.$.sound.addEventListener('click', () => this.toggleSound());
    this.$.pause.setAttribute('aria-label', 'Time out or pause');
    this.$.qual.addEventListener('click', () => { const order = ['auto', 'high', 'med', 'low']; this.setQuality(order[(order.indexOf(this.qMode) + 1) % 4]); });
    this.$.pause.addEventListener('click', () => { if (this.phase === 'title' || this.phase === 'result') return; this.paused ? this.resume() : this.pause(); });
  }
  settingsHTML() {
    if (!this.native) return '';
    if (!this.tac2RulesBound) { this.tac2RulesBound = true; this.root.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('[data-rp],[data-rc],[data-rb]'); if (!b) return;
      const v = Object.assign({}, TAC2_RULESET); if (b.dataset.rp) v.preset = b.dataset.rp; if (b.dataset.rc) v.clock = +b.dataset.rc; if (b.dataset.rb) v.balls = +b.dataset.rb;
      try { localStorage.setItem('fbg-rules', JSON.stringify(v)); } catch (er) { } location.reload(); }); }
    const q = (k, n) => `<button type="button" class="fbg-sb" data-q="${k}" aria-pressed="${this.qMode === k}">${n}</button>`;
    return `<div class="fbg-set"><div class="fbg-seg" role="group" aria-label="Quality"><span>Quality</span>${q('auto', 'Auto')}${q('high', 'High')}${q('ultra', 'Ultra')}</div>
      <div class="fbg-seg" role="group" aria-label="Rules"><span>Rules</span>${['arcade', 'sincity'].map(p => `<button type="button" class="fbg-sb" data-rp="${p}" aria-pressed="${TAC2_RULESET.preset === p}">${p === 'arcade' ? 'Arcade' : 'Sin City 2027'}</button>`).join('')}</div>
      <div class="fbg-seg" role="group" aria-label="Throw clock"><span>Clock</span>${[10, 15, 20].map(c => `<button type="button" class="fbg-sb" data-rc="${c}" aria-pressed="${TAC2_RULESET.clock === c}">${c} s</button>`).join('')}</div>
      <div class="fbg-seg" role="group" aria-label="Balls"><span>Balls</span>${[5, 6].map(c => `<button type="button" class="fbg-sb" data-rb="${c}" aria-pressed="${TAC2_RULESET.balls === c}">${c}</button>`).join('')}</div>
      ${TAC2_RULESET.preset === 'sincity' ? '<p class="fbg-setnote">Sin City 2027, Mixed No-Sting: up to 8 on court, at least 2 women per team. Every team in Boss Rush meets it. The event page does not publish the ball count or throw clock, so set yours.</p>' : ''}
      <div class="fbg-seg" role="group" aria-label="Display"><span>Display</span><button type="button" class="fbg-sb" data-d="full"></button><button type="button" class="fbg-sb" data-d="fs"></button></div>
      <p class="fbg-setnote"></p></div>`;
  }
  syncMenu() {
    const c = this.$ && this.$.card; if (!c || !this.native) return;
    const fs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    c.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.q === this.qMode)));
    c.querySelectorAll('[data-d="full"]').forEach(b => { b.textContent = this.full ? 'Back to the page' : 'Full window'; });
    c.querySelectorAll('[data-d="fs"]').forEach(b => { b.setAttribute('aria-pressed', String(fs)); b.innerHTML = (fs ? 'Exit fullscreen' : 'Fullscreen') + ' <span class="fbg-kbd">F</span>'; });
    const n = c.querySelector('.fbg-setnote'), cv = this.$.canvas;
    if (n && cv) { const dev = window.devicePixelRatio || 1; n.textContent = `Drawing ${cv.width} x ${cv.height} for a ${Math.round(this.W * dev)} x ${Math.round(this.H * dev)} view. ${this.qMode === 'auto' ? 'Auto is on ' + this.tier + (this.rs < 1 ? ' at ' + Math.round(this.rs * 100) + '% scale' : '') + ' and adapts to hold 60 fps.' : this.tier[0].toUpperCase() + this.tier.slice(1) + ' is fixed.'}`; }
  }
  setFull(on) {
    // full window: the arena takes the whole browser window like a desktop game; the page keeps a placeholder so nothing jumps
    on = !!on && this.native && !this.dead; if (this.full === on) return; this.full = on;
    if (on) {
      this.ph = this.ph || document.createElement('div'); this.ph.className = 'fbg-ph'; this.ph.style.height = this.root.offsetHeight + 'px';
      this.root.parentNode.insertBefore(this.ph, this.root); document.body.appendChild(this.root);
    } else {
      const d = document; if (d.fullscreenElement || d.webkitFullscreenElement) { const p = (d.exitFullscreen || d.webkitExitFullscreen).call(d); if (p && p.catch) p.catch(() => {}); }
      if (this.ph && this.ph.parentNode) { this.ph.parentNode.insertBefore(this.root, this.ph); this.ph.remove(); }
    }
    this.root.classList.toggle('is-full', on); document.documentElement.classList.toggle('fbg-lock', on);
    this.resize(); this.syncMenu();
    try { this.$.stage.focus({ preventScroll: true }); } catch (e) {}
    if (!on) try { this.root.scrollIntoView({ block: 'center' }); } catch (e) {}
  }
  toggleFullscreen() {
    if (!this.native) return;
    const d = document;
    if (d.fullscreenElement || d.webkitFullscreenElement) { const p = (d.exitFullscreen || d.webkitExitFullscreen).call(d); if (p && p.catch) p.catch(() => {}); return; }
    this.setFull(true);
    const req = this.root.requestFullscreen || this.root.webkitRequestFullscreen;
    if (req) { try { const p = req.call(this.root, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) {} }
  }
  // what the sound buttons show: on by default (fbg-sound2 unset) even before the first gesture unlocks audio; only a manual off reads off
  sndOn() { return this.sfx.on || readSnd() !== 'off'; }
  toggleSound(v) {
    const on = v != null ? v : !this.sndOn(); this.sfx.enable(on); saveSnd(on);
    if (on) this.sfx.music(this.phase === 'title' || this.phase === 'result' ? 'music_menu' : 'music_match');
    this.$.sound.setAttribute('aria-pressed', String(on)); this.$.sound.textContent = on ? 'Sound on' : 'Sound off';
    const b = this.$.card.querySelector('.fbg-snd'); if (b) b.textContent = on ? 'Sound on' : 'Sound off';
  }

  initGL() {
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.$.canvas, antialias: !this.mobile, alpha: false, powerPreference: 'high-performance' });
      if (!this.renderer.getContext()) throw new Error('no gl');
    } catch (e) { this.root.classList.add('no-webgl'); this.dead = true; return false; }
    const R = this.renderer;
    R.outputColorSpace = THREE.SRGBColorSpace;
    // filmic tone mapping (STYLE-BIBLE Light): highlights roll off instead of clipping to white plastic; exposure is set per look in softLook()
    R.toneMapping = THREE.CustomToneMapping; R.toneMappingExposure = 1;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.5, 220);
    this.view = { cx: 0, d: 20, tz: -1.8, fov: 34, wide: true, punch: 0, px: 0, pz: 0 };
    this.camMode = this.camLoad(); this.camX = 0; this.camBasis = null;
    this.limbMat = rimify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 }));
    this.limbMat1 = rimify(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0 }), RIM_T1);
    const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    this.qMode = this.opts.quality || 'auto';
    this.tier = this.qMode === 'auto' ? (coarse ? 'med' : 'high') : this.qMode;
    this.frameMs = 16; this.qFrames = 0; this.qDrops = 0;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.root);
    this.io = new IntersectionObserver((es) => { for (const e of es) this.visible = e.isIntersecting; if (!this.visible && this.phase === 'play' && !this.paused) this.pause(true); }, { threshold: 0.05 });
    this.io.observe(this.root);
    this.$.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.root.classList.add('no-webgl'); });
    return true;
  }
  resize() {
    if (WC.on) requestAnimationFrame(() => this.hudNamesFit());
    const w = this.root.clientWidth;
    // small landscape phones (iPhone SE 667x375) keep the wide 16:9 layout: narrow means a narrow AND tall view, not every view under 700 px
    const narrow = w < 700 && !((window.innerWidth || 0) > (window.innerHeight || 0) * 1.2);
    this.root.classList.toggle('is-short', Math.min(this.root.clientHeight || 999, window.innerHeight || 999) < 680 && !narrow);
    this.root.classList.toggle('is-narrow', narrow); this.root.classList.toggle('is-wide', !narrow);
    const st = this.$.stage; const W = st.clientWidth, H = st.clientHeight; if (!W || !H) return;
    this.W = W; this.H = H;
    this.applyTier(true);
    const aspect = W / H, v = this.view;
    v.wide = aspect >= 1.25;
    v.fov = v.wide ? 21 : 40;   // wc52: a longer lens wide (was 27) so the far side reads nearly as big as the near side
    this._fitKey = null;
    if (v.wide) this.fitGame(true);
    else {
      // tall keeps the pre-wc52 game camera exactly (wc53, Gordon: portrait never gets farther away): fov 40, follow pan
      v.dT = v.tzT = null; const halfW = 8.2;
      v.d = halfW / (Math.tan(v.fov / 2 * DEG) * aspect); v.tz = -1.4;
      v.d *= 1 + 0.7 * (HZ_FULL - 4.5) / 4.5; v.tz += -2.2;
      const cb = this.root.querySelector('.fbg-touch > .fbg-tb.callb'); if (cb) cb.style.top = ''; { const fk = this.root.querySelector('.fbg-touch > .fbg-tb.fakeb'); if (fk) fk.style.top = ''; }
    }
    // desktop HUD type scale: the HUD was drawn for a ~600 px tall stage; in full window it grows with the screen (1080p about 1.45x, 1440p about 1.9x)
    const z = this.full ? Math.max(1, Math.min(2.4, H / 745)) : 1;
    this.root.style.setProperty('--fbg-z', z.toFixed(3));
    this.camera.fov = v.fov; this.camera.aspect = aspect; this.camera.updateProjectionMatrix();
    this.pxPerUnit = H / (2 * v.d * Math.tan(v.fov / 2 * DEG));
    this.placeBackdrop();
    if (this.layoutStands) this.layoutStands();
    this.checkRotate();
  }
  // the game camera's distance and aim (Gordon 12/6, "move the camera closer"): the closest lens that still holds both back lines, the near
  // corners inside the screen edges and safe areas, the far side line below the top HUD, the far outline queue and a 5 m lob under the top
  // edge, and (tall) the near line above the thumb row. The court sits centered in that room. Refit on resize, on a court change (World
  // Champions' 9 m width) or when the HUD band changes; a refit in play eases in so the lens never jumps
  fitGame(snap, live) {
    const v = this.view, W = this.W, H = this.H; if (!W || !H || !this.$ || !this.$.stage) return;
    const st = this.$.stage.getBoundingClientRect(), aspect = W / H, tall = !v.wide;
    if (!this._safeEl) { const e = document.createElement('div'); e.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:0;top:0;width:0;height:0;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'; this.root.appendChild(e); this._safeEl = e; }
    const sa = getComputedStyle(this._safeEl), sl = parseFloat(sa.paddingLeft) || 0, sr = parseFloat(sa.paddingRight) || 0;
    // the top HUD band (team panels and the clock), measured; a stage without it (title) assumes the in-play band
    let hudB = 0; const hud = this.root.querySelector('.fbg-hud');
    if (hud && !hud.closest('[hidden]') && getComputedStyle(hud).display !== 'none') { const r = hud.getBoundingClientRect(); if (r.height > 8 && r.bottom - st.top < H * 0.4) hudB = r.bottom - st.top; }
    if (hudB < 8) hudB = H * (tall ? 0.14 : 0.24);
    // the floor of the room: the stage bottom; in a tall frame the thumb row that rides above the control band (CALL, SWITCH, DASH) too
    let botLim = H - 4;
    if (tall) for (const e of this.root.querySelectorAll('.fbg-touch .fbg-tb')) { if (e.closest('[hidden]') || getComputedStyle(e).display === 'none') continue; const r = e.getBoundingClientRect(); if (r.height > 2 && r.top < st.bottom && r.bottom > st.top + H * 0.5) botLim = Math.min(botLim, r.top - st.top - 8); }
    // CALL rides 8 px under the HUD at the left edge in landscape (the stands corner outside the court), never closer than 8 px to the pad
    const cb = this.root.querySelector('.fbg-touch > .fbg-tb.callb'), tch = this.$.touch;
    if (cb && tch) { if (this.mobile && v.wide) { const tr = tch.getBoundingClientRect(), sk = this.$.stick && this.$.stick.getBoundingClientRect(); let y = st.top + hudB + 8 - tr.top; if (sk && sk.height && !this.$.stick.classList.contains('free')) y = Math.min(y, sk.top - tr.top - 8 - (cb.offsetHeight || 44)); cb.style.top = Math.max(0, Math.round(y)) + 'px'; } else cb.style.top = ''; }
    { const fk = this.root.querySelector('.fbg-touch > .fbg-tb.fakeb'); if (fk) fk.style.top = cb ? cb.style.top : ''; }   // Bangkok #1: FAKE rides beside CALL
    const key = [W, H, HZ, Math.round(hudB / 6), Math.round(botLim / 6), Math.round(sl), Math.round(sr), v.fov].join(':');
    if (key !== this._fitKey) this._fitKey = key;
    else if (!live) return;
    const tf = Math.tan(v.fov / 2 * DEG), X = HX_FULL + 0.12, Zn = HZ + 0.12;   // the painted lines; players past them are framed one by one below
    // players in play are framed too: feet (with 0.3 s of lead and a body's width, a body length when laid out) inside the sides and above
    // the floor, heads under the top edge; a ball fetched from behind the back line eases the lens out and it settles back after
    const F = [], Hd = [];
    if (live) for (const a of this.all) {
      if (!a.active || !a.root.visible || a.role === 'gone') continue;
      const sc = a.scale || 1, lead = (q) => Math.max(-1.5, Math.min(1.5, (q || 0) * 0.3)), pd = (a.state === 'down' || a.state === 'hitstun' || (a.h || 0) > 0.3 ? 1.2 : 0.45) * sc;
      const x0 = Math.max(-HX_FULL - 2.2, Math.min(a.x, a.x + lead(a.vx)) - pd), x1 = Math.min(HX_FULL + 2.2, Math.max(a.x, a.x + lead(a.vx)) + pd), zn = Math.min(HZ + 2, Math.max(a.z, a.z + lead(a.vz)) + 0.3), zf = Math.min(a.z, a.z + lead(a.vz));
      if (Math.abs(x0) > HX_FULL || Math.abs(x1) > HX_FULL || zn > Zn) F.push(x0, zn, x1);
      Hd.push(a.x, 2.3 * sc + (a.h || 0), zf);
    }
    const sy = (d, tz, x, y, z) => { const cy = SINP * d, cz = tz + COSP * d, ry = y - cy, rz = z - cz, w = -ry * SINP - rz * COSP, b = ry * COSP - rz * SINP; return (1 - b / (w * tf)) / 2 * H; };
    const sx = (d, tz, x, y, z) => { const cy = SINP * d, cz = tz + COSP * d, ry = y - cy, rz = z - cz, w = -ry * SINP - rz * COSP; return (x / (w * tf * aspect) + 1) / 2 * W; };
    const top = (d, tz) => { let m = Math.min(sy(d, tz, 0, 0, -HZ) - (hudB + 6), sy(d, tz, 0, 2.6, -(HZ + 1.9)) - 2, sy(d, tz, 0, 5, 0) - 2); for (let i = 0; i < Hd.length; i += 3) m = Math.min(m, sy(d, tz, Hd[i], Hd[i + 1], Hd[i + 2]) - 2); return m; };
    const bot = (d, tz) => { let m = botLim - sy(d, tz, X, 0, Zn); for (let i = 0; i < F.length; i += 3) m = Math.min(m, botLim - sy(d, tz, 0, 0, F[i + 1])); return m; };
    const aim = (d) => { let lo = -14, hi = 14; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (top(d, m) - bot(d, m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; };
    const side = (d, tz) => { if (sx(d, tz, -X, 0, Zn) < sl + 4 || sx(d, tz, X, 0, Zn) > W - sr - 4) return false; for (let i = 0; i < F.length; i += 3) if (sx(d, tz, F[i], 0, F[i + 1]) < sl + 4 || sx(d, tz, F[i + 2], 0, F[i + 1]) > W - sr - 4) return false; return true; };
    const ok = (d) => { const tz = aim(d); return top(d, tz) >= 0 && bot(d, tz) >= 0 && side(d, tz); };
    let lo = 6, hi = 90; if (!ok(hi)) lo = hi;
    for (let i = 0; i < 36 && hi - lo > 0.01; i++) { const m = (lo + hi) / 2; if (ok(m)) hi = m; else lo = m; }
    // out at once, back in slowly (a fit every 10 frames closes 12% of the gap), so the lens never bobs
    const dN = !snap && v.dT != null && hi < v.dT ? v.dT + (hi - v.dT) * 0.12 : hi;
    v.dT = dN; v.tzT = aim(dN);
    if (snap || v.d == null) { v.d = v.dT; v.tz = v.tzT; }
    this.pxPerUnit = H / (2 * v.dT * tf);
  }
  buildWorld() {
    const S = this.scene;
    this.hemi = new THREE.HemisphereLight('#ffe8d4', '#5a3424', 1.5); S.add(this.hemi);
    this.key = new THREE.DirectionalLight('#fff0dc', 2.8); this.key.position.set(-5, 15, 9); this.key.target.position.set(0, 0, -1); S.add(this.key); S.add(this.key.target);
    const sc = this.key.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 10; sc.bottom = -10; sc.near = 2; sc.far = 45; this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.025; this.key.shadow.mapSize.set(2048, 2048);
    this.rimL = new THREE.DirectionalLight('#ff7a3a', 1.6); this.rimL.position.set(-12, 6, -12); S.add(this.rimL);
    this.rimR = new THREE.DirectionalLight('#9a6bff', 1.5); this.rimR.position.set(12, 6, -12); S.add(this.rimR);
    this.fill = new THREE.DirectionalLight('#ffd7b0', 1.1); this.fill.position.set(0, 6, 14); S.add(this.fill);
    const loader = new THREE.TextureLoader();
    // dark base under everything
    const base = new THREE.Mesh(new THREE.PlaneGeometry(80, 50), new THREE.MeshBasicMaterial({ color: '#0b0608' })); base.rotation.x = -Math.PI / 2; base.position.set(0, -0.02, -4); S.add(base);
    const floorTex = loader.load(assetURL(this.base, 'floor-maple.jpg')); floorTex.colorSpace = THREE.SRGBColorSpace; floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(34 / 2.6, 24 / 2.6); floorTex.anisotropy = 8;
    this.mapleTex = floorTex;
    this.waterTex = canvasTex(512, 512, (c, w, h) => drawWater(c, w, h)); this.waterTex.wrapS = this.waterTex.wrapT = THREE.RepeatWrapping; this.waterTex.repeat.set(8, 5.6);
    this.floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.32, metalness: 0.0, color: '#ffe0bc' });
    { const lm = loader.load(assetURL(this.base, 'court-light.jpg')); lm.colorSpace = THREE.SRGBColorSpace; this.floorMat.lightMap = lm; this.floorMat.lightMapIntensity = 0.5; }   // Blender light bake (court_light_bake.py): pooled gym light, darker corners
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(34, 24), this.floorMat); floor.position.z = 1.5; floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; S.add(floor); this.floor = floor;
    this.courtTex = canvasTex(2080, 1200, () => { });
    this.courtMat = new THREE.MeshStandardMaterial({ map: this.courtTex, transparent: true, depthWrite: false, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 });
    const court = new THREE.Mesh(new THREE.PlaneGeometry(26, 15), this.courtMat); court.rotation.x = -Math.PI / 2; court.position.y = 0.003; court.receiveShadow = true; S.add(court); this.court = court;
    // pool caustics (Miami night): two scrolling layers, additive
    this.causticTex = causticTexture(); this.causticTex.wrapS = this.causticTex.wrapT = THREE.RepeatWrapping;
    this.caustics = [0, 1].map(i => { const t = this.causticTex.clone(); t.needsUpdate = true; t.repeat.set(5 + i * 1.3, 3 + i * 0.8); const m = new THREE.Mesh(new THREE.PlaneGeometry(2 * HX, 2 * HZ), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.28, color: '#bff8ff' })); m.rotation.x = -Math.PI / 2; m.position.y = 0.005 + i * 0.001; m.renderOrder = 1; m.visible = false; S.add(m); return m; });
    this.glowTex = canvasTex(1000, 560, () => { });
    this.glowMat = new THREE.MeshBasicMaterial({ map: this.glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.45 });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(25, 14), this.glowMat); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.006; glow.renderOrder = 1; S.add(glow); this.glowPlane = glow;
    // light pools and reflected light streaks
    this.poolTex = radialTex([[0, 'rgba(255,255,255,0.55)'], [0.45, 'rgba(255,255,255,0.18)'], [1, 'rgba(255,255,255,0)']]);
    this.pools = [];
    for (const [x, z, s] of [[-5.5, -0.5, 9], [5.5, -0.5, 9], [0, 1.5, 7]]) {
      const m = new THREE.Mesh(GEO.plane || geos().plane, new THREE.MeshBasicMaterial({ map: this.poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffe6c8', opacity: 0.09 }));
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.008, z); m.scale.set(s, s * 0.7, 1); m.renderOrder = 1; S.add(m); this.pools.push(m);
    }
    const streakTex = canvasTex(64, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.25, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; const hg = c.createLinearGradient(0, 0, w, 0); c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'destination-in'; hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(0.5, 'rgba(0,0,0,1)'); hg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = hg; c.fillRect(0, 0, w, h); });
    this.streaks = [];
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: streakTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffd9a0', opacity: 0.11 })); m.rotation.x = -Math.PI / 2; const x = -11.7 + i * 2.6; m.position.set(x, 0.01, -3.0); m.scale.set(0.9, 8.5, 1); m.renderOrder = 2; S.add(m); this.streaks.push(m); }
    // planar reflection gloss layer
    this.buildGloss();
    // backdrop plate (Blender), tilted to face the camera like rising stands, with a cheap crowd bounce
    this.bdTex = { fb: loader.load(assetURL(this.base, 'backdrop-fb.jpg')), vc: loader.load(assetURL(this.base, 'backdrop-vc.jpg')) };
    for (const k in this.bdTex) { this.bdTex[k].colorSpace = THREE.SRGBColorSpace; this.bdTex[k].anisotropy = 4; }
    this.crowdT = { value: 0 }; this.wcUWC = { value: 0 }; this.crowdAmp = { value: 1 }; this.crowdMood = { value: 0 }; this.crowdExc = { value: 0 };
    this.bdMat = new THREE.MeshBasicMaterial({ map: this.bdTex.fb, color: '#d8ccd0' });
    this.bdMat.onBeforeCompile = (s) => {
      s.uniforms.uT = this.crowdT; s.uniforms.uWC = this.wcUWC; s.uniforms.uAmp = this.crowdAmp; s.uniforms.uMood = this.crowdMood; s.uniforms.uExc = this.crowdExc;
      s.fragmentShader = 'uniform float uT; uniform float uWC; uniform float uAmp; uniform float uMood; uniform float uExc;\n' + s.fragmentShader.replace('#include <map_fragment>',
        `vec2 cuv = vMapUv; float fy = 1.0 - cuv.y; float band = step(0.11, fy) * step(fy, 0.68) * (1.0 - step(0.365, cuv.x) * step(cuv.x, 0.635) * step(fy, 0.37));   // rec gym plate: running-track crowd and bleachers bounce, the Strip window stays still
         float col = floor(cuv.x * 220.0); float h = fract(sin(col * 12.9898) * 43758.5453);
         float up = max(uMood, 0.0), dn = max(-uMood, 0.0);
         cuv.y += band * uAmp * (0.006 + 0.022 * uExc * up) * (1.0 - 0.8 * dn) * max(0.0, sin(uT * (6.0 + h * 5.0 + 6.0 * uExc * up) + h * 30.0));
         vec4 sampledDiffuseColor = texture2D(map, cuv); diffuseColor *= sampledDiffuseColor;
         diffuseColor.rgb *= 1.0 + (0.2 * up - 0.38 * dn) * (1.0 - uWC);
         float fl = fract(sin(dot(floor(vMapUv * vec2(260.0, 70.0)) + floor(uT * 9.0), vec2(12.9898, 78.233))) * 43758.5453);
         diffuseColor.rgb += band * uAmp * step(1.0 - 0.016 * uExc * up, fl) * vec3(1.3);`);
    };
    this.backdrop = new THREE.Mesh(GEO.plane, this.bdMat); S.add(this.backdrop);
    // light shafts and haze in front of the stands
    const shaftTex = canvasTex(128, 512, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(255,255,255,0.7)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.beginPath(); c.moveTo(w * 0.42, 0); c.lineTo(w * 0.58, 0); c.lineTo(w, h); c.lineTo(0, h); c.closePath(); c.fill(); });
    this.shafts = [];
    for (const [x, r] of [[-9, 0.35], [-3, 0.1], [3, -0.1], [9, -0.35]]) { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: shaftTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffd6a0', opacity: 0.1 })); m.scale.set(4.5, 7, 1); m.position.set(x, 3.6, -7.3); m.rotation.set(-PITCH, 0, r); m.userData.r0 = r; m.renderOrder = 3; S.add(m); this.shafts.push(m); }
    this.hazeTex = radialTex([[0, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']]);
    this.haze = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.hazeTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffb070', opacity: 0.12 })); this.haze.scale.set(40, 5, 1); this.haze.position.set(0, 1.2, -7.4); this.haze.rotation.x = -PITCH; this.haze.renderOrder = 3; S.add(this.haze);
    // LED ribbon boards along the far edge
    this.ribbonTex = canvasTex(2048, 64, () => { }, this.texQ);
    this.ribbonMat = new THREE.MeshBasicMaterial({ map: this.ribbonTex });
    const rb = new THREE.Mesh(new THREE.BoxGeometry(26, 0.85, 0.14), [this.darkMat = new THREE.MeshStandardMaterial({ color: '#111' }), this.darkMat, this.darkMat, this.darkMat, this.ribbonMat, this.darkMat]);
    rb.position.set(0, 0.43, -7.15); S.add(rb); this.ribbon = rb;
    // palms for Miami night (neon outline signs at the sides)
    this.palmTex = canvasTex(512, 1024, (c, w, h) => drawPalm(c, w, h));
    this.palms = [];
    for (const [x, s, flip] of [[-13.2, 6.5, 1], [13.2, 6.5, -1]]) {
      const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.palmTex, transparent: true, color: '#1a0f2e', depthWrite: false }));
      m.scale.set(s * 0.5 * flip, s, 1); m.position.set(x, s / 2 - 0.2, -6.9); m.rotation.x = -PITCH * 0.5; S.add(m); this.palms.push(m);
    }
    this.shadowTex = radialTex([[0, 'rgba(10,4,16,0.6)'], [0.55, 'rgba(10,4,16,0.32)'], [1, 'rgba(10,4,16,0)']]);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false });
    this.tex = { crown: crownTex(), pixel: pixelTex(), star: starTex(), sparkle: sparkleTex(), ring: ringTex(), speed: speedTex(), glow: radialTex([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']], 64), dust: radialTex([[0, 'rgba(255,240,220,0.9)'], [1, 'rgba(255,240,220,0)']], 64) };
    this.spritePool = [];
    for (let i = 0; i < 180; i++) { const m = new THREE.SpriteMaterial({ map: this.tex.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }); const s = new THREE.Sprite(m); s.visible = false; s.renderOrder = 5; S.add(s); this.spritePool.push(s); }
    // floor decals: shock rings that spread from hits and catches (laid flat on the court, not camera-facing sprites)
    this.decals = [];
    for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.tex.ring, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false; S.add(m); this.decals.push({ m, t: 0, life: 1, s0: 1, s1: 1, a0: 1 }); }
    // readable lines: the center line and both side lines brighten as a player nears them (P0f), never always on
    this.lineStrips = [[0, 0, 0.16, 2 * HZ + 0.1], [0, -HZ, 18.2, 0.16], [0, HZ, 18.2, 0.16]].map(([x, z, w, d]) => { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ color: '#fff6dc', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.011, z); m.scale.set(w, d, 1); m.renderOrder = 2; S.add(m); return m; });
    this.initPost();
    this.resize();
  }
  paintCourt() {
    const kit = this.kit, vc = this.mode === 'vc';
    const P = 80, X = (x) => (x + 13) * P, Z = (z) => (z + 7.5) * P;
    const tb = kit.base === '#ffffff' || lum(kit.base) > 0.8 ? kit.trim : kit.base;
    this.courtTex.userData.redraw((c, w, h) => {
      c.clearRect(0, 0, w, h);
      const cx0 = X(-HX), cz0 = Z(-HZ), cw = 2 * HX * P, ch = 9 * P;
      c.save(); c.beginPath(); c.rect(0, 0, w, h); c.rect(cx0, cz0, cw, ch); c.clip('evenodd');
      if (vc) {
        // pool deck tiles and a navy tile band hugging the court
        const ts = 0.5 * P; c.fillStyle = '#123a6a'; c.fillRect(0, 0, w, h);
        for (let y = 0, j = 0; y < h; y += ts, j++) for (let x = 0, i = 0; x < w; x += ts, i++) {
          const inBand = x > cx0 - 0.9 * P && x < cx0 + cw + 0.9 * P && y > cz0 - 0.9 * P && y < cz0 + ch + 0.9 * P;
          c.fillStyle = inBand ? ((i + j) % 2 ? '#1d5aa8' : '#2468c0') : ((i + j) % 2 ? '#7fd6e8' : '#9fe3ef');
          c.fillRect(x + 2, y + 2, ts - 4, ts - 4);
        }
        c.fillStyle = 'rgba(10,6,40,.25)'; c.fillRect(0, 0, w, h);
      } else {
        c.fillStyle = 'rgba(20,6,8,.30)'; c.fillRect(0, 0, w, h);
        c.globalAlpha = 0.92; c.fillStyle = shade(tb, -0.15);
        c.fillRect(cx0 - 0.7 * P, cz0 - 0.7 * P, cw + 1.4 * P, 0.7 * P); c.fillRect(cx0 - 0.7 * P, cz0 + ch, cw + 1.4 * P, 0.7 * P);
        c.fillRect(cx0 - 2.2 * P, cz0 - 0.7 * P, 2.2 * P, ch + 1.4 * P); c.fillStyle = WC.on ? shade(OPPC.dark, -0.2) : '#2a4a10'; c.fillRect(cx0 + cw, cz0 - 0.7 * P, 2.2 * P, ch + 1.4 * P);
        c.globalAlpha = 1;
      }
      c.restore();
      if (!vc) {
        c.fillStyle = 'rgba(13,58,67,.22)'; c.fillRect(cx0, cz0, cw/2, ch);
        c.fillStyle = 'rgba(24,37,55,.15)'; c.fillRect(X(0), cz0, cw/2, ch);
        // Baseline hash marks read as a sporting surface at oblique camera angles.
        c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 3;
        for (let z = -3; z <= 3; z++) for (const x of [-HX, HX]) {
          c.beginPath(); c.moveTo(X(x), Z(z)); c.lineTo(X(x + (x < 0 ? .18 : -.18)), Z(z)); c.stroke();
        }
      }
      const line = '#fbf6ee';
      c.strokeStyle = line; c.lineWidth = 9; c.strokeRect(cx0, cz0, cw, ch);
      c.beginPath(); c.moveTo(X(0), cz0); c.lineTo(X(0), cz0 + ch); c.stroke();
      c.lineWidth = 9;
      // WDBF Cloth 2026, 1.3.1: all lines one color; on a court set up for both formats the Cloth attack and neutral zone lines use a different
      // color from the boundary lines. Cloth draws its attack lines (1.3.4, 5.5 m from the center line) and neutral zone lines (1.3.5, 7 m from each
      // back line, so 2 m from center) in one color, CLOTH_LINE, and tints the neutral zone between them (1.4.2). Foam keeps its team-colored activation lines.
      const clothC = WC.on && WC.fmt === 'cloth';
      if (clothC) {
        const nz = WC.R.neutral; c.fillStyle = CLOTH_NZ_TINT; c.fillRect(X(-nz), cz0, X(nz) - X(-nz), ch);
        c.strokeStyle = CLOTH_LINE; c.lineWidth = 8; for (const nx of [-nz, nz]) { c.beginPath(); c.moveTo(X(nx), cz0); c.lineTo(X(nx), cz0 + ch); c.stroke(); }
        c.lineWidth = 9;
      }
      for (const ax of [-ATK, ATK]) { c.strokeStyle = clothC ? CLOTH_LINE : vc ? (ax < 0 ? '#ff6fc0' : '#7ff3ff') : (ax < 0 ? tb : OPPC.sig); c.beginPath(); c.moveTo(X(ax), cz0); c.lineTo(X(ax), cz0 + ch); c.stroke(); }
      c.save(); c.font = font(0.34 * P); c.textAlign = 'center';
      for (const ax of [-ATK, ATK]) { c.fillStyle = clothC ? CLOTH_LINE : vc ? '#ffffff' : (ax < 0 ? tb : shade(OPPC.sig, -0.45)); c.save(); c.translate(X(ax) + (ax < 0 ? -14 : 14), Z(HZ) - 0.6 * P); c.rotate(-Math.PI / 2); c.fillText(WC.on ? WC.R.atkName : 'ATTACK', 0, 0); c.restore(); }
      c.restore();
      if (WC.on) {
        // World Champions floor: ball markings on the center line and a plain center mark (no event or federation marks); the Cloth zones are drawn above
        const marks = WC.fmt === 'cloth' ? [-3, -1.5, 0, 1.5, 3] : [-3.6, -2.3, -1.0, 1.0, 2.3, 3.6];
        c.beginPath(); c.arc(X(0), Z(0), 1.5 * P, 0, Math.PI * 2); c.fillStyle = 'rgba(10,49,97,.55)'; c.fill(); c.lineWidth = 8; c.strokeStyle = '#ffffff'; c.stroke();
        c.save(); c.font = font(0.5 * P); c.textAlign = 'center'; c.fillStyle = '#ffffff'; c.translate(X(0), Z(0)); c.rotate(-Math.PI / 2); c.fillText('BANGKOK', 0, -0.05 * P); c.font = font(0.36 * P); c.fillStyle = '#ffc93c'; c.fillText('2026', 0, 0.38 * P); c.restore();
        for (const z of marks) { c.beginPath(); c.arc(X(0), Z(z), 0.13 * P, 0, Math.PI * 2); c.fillStyle = '#fbf6ee'; c.fill(); }
      } else if (vc) {
        c.strokeStyle = '#ffffff'; c.lineWidth = 10; c.beginPath(); c.arc(X(0), Z(0), 1.9 * P, 0, Math.PI * 2); c.stroke();
        c.save(); c.beginPath(); c.arc(X(0), Z(0), 1.75 * P, 0, Math.PI * 2); c.clip();
        for (let k = 0; k < 5; k++) { c.fillStyle = k % 2 ? 'rgba(255,111,192,.75)' : 'rgba(255,255,255,.55)'; c.fillRect(X(0) - 2 * P, Z(0) + 0.25 * P + k * 0.28 * P, 4 * P, 0.16 * P); }
        c.restore();
        c.save(); c.translate(X(0) - 0.55 * P, Z(0) - 1.55 * P); c.scale(1.1 * P / 512, 1.9 * P / 1024); c.globalAlpha = 0.9; c.drawImage(this.palmTex.image, 0, 0); c.restore();
      } else {
        c.beginPath(); c.arc(X(0), Z(0), 2.05 * P, 0, Math.PI * 2); c.fillStyle = shade(tb, -0.1); c.fill();
        c.lineWidth = 10; c.strokeStyle = '#ffc83d'; c.stroke();
        c.beginPath(); c.arc(X(0), Z(0), 1.8 * P, 0, Math.PI * 2); c.lineWidth = 4; c.strokeStyle = line; c.stroke();
        c.save(); c.translate(X(0), Z(0)); c.scale(1, 0.92); crown(c, 0, -0.08 * P, 1.05 * P, '#ffc83d', shade(tb, -0.55)); c.restore();
      }
    });
    this.glowTex.userData.redraw((c, w, h) => {
      c.clearRect(0, 0, w, h);
      const p = 40, X2 = (x) => (x + 12.5) * p, Z2 = (z) => (z + 7) * p;
      c.shadowBlur = 18; c.shadowColor = vc ? '#ff3fa1' : '#ffb060'; c.strokeStyle = vc ? '#ff6fc0' : '#ffcf8a'; c.lineWidth = 5;
      c.strokeRect(X2(-HX), Z2(-HZ), 2 * HX * p, 9 * p);
      c.shadowColor = vc ? '#5fd3e0' : '#ffc83d'; c.strokeStyle = vc ? '#7ff3ff' : '#ffd36e';
      c.beginPath(); c.moveTo(X2(0), Z2(-HZ)); c.lineTo(X2(0), Z2(HZ)); c.stroke();
    });
  }
  applyLook(look) {
    this.look = look || this.look;
    // the page sends looks without the special flag, so Lights Out is also known by its id
    const special = this.look.special || (this.look.id === LIGHTS_OUT.id ? LIGHTS_OUT.special : null);
    this.loPlayoff = special === 'lightsout' ? this.isSunday() : null;
    this.kit = this.look.kit ? this.look.kit : (special === 'lightsout' ? lightsOutKit(this.look.colors, this.loPlayoff) : kitFrom(this.look.colors));
    const kit = this.kit;
    for (const p of this.teams[0]) p.drawKit(kit);
    const r = this.root.style;
    r.setProperty('--fbg-c0', kit.all[0]); r.setProperty('--fbg-c1', kit.all[1]); r.setProperty('--fbg-c2', kit.all[2]); r.setProperty('--fbg-c3', kit.all[3]);
    r.setProperty('--fbg-tb', kit.base === '#ffffff' || lum(kit.base) > 0.8 ? kit.trim : kit.base); r.setProperty('--fbg-tt', kit.trim); r.setProperty('--fbg-ta', kit.accent);
    if (this.$.chip) this.$.chip.querySelectorAll('i').forEach((i, k) => i.style.background = kit.all[k]);
    this.$.looknm.textContent = this.look.name || '';
    this.paintCourt();
    if (this.ribbonTex) this.paintRibbon();
    if (this.drawSigns) this.drawSigns();
  }
  isSunday() { return !!(this.wkMatch && this.wkMatch.day === 'sun'); }
  lightsOutStale() { return this.loPlayoff != null && this.loPlayoff !== this.isSunday(); }
  applyMode(mode) {
    this.mode = mode === 'vc' ? 'vc' : 'fb';
    const vc = this.mode === 'vc';
    this.root.classList.toggle('mode-vc', vc);
    // the crowd is depth, not content: one value step under the court and players
    this.bdMat.map = this.bdTex[this.mode]; this.bdMat.color.set(vc ? '#b8aec0' : '#a89ca2'); this.bdMat.needsUpdate = true;
    if (this.signs) for (const sg of this.signs) sg.mat.color.set('#b3aaae'); if (this.bannerMat) this.bannerMat.color.set('#c2b8bc'); if (this.ribbonMat) this.ribbonMat.color.set('#a8a0a4');
    this.scene.background = new THREE.Color(vc ? '#0a0618' : '#0b0608');
    this.palms.forEach(p => p.visible = false);
    this.floorMat.map = vc ? this.waterTex : this.mapleTex; this.floorMat.color.set(vc ? '#ffffff' : '#dce0d4'); this.floorMat.roughness = vc ? 0.28 : 0.58; this.floorMat.needsUpdate = true;
    this.caustics.forEach(c => c.visible = vc);
    this.hemi.color.set(vc ? '#d8b8ff' : '#e4f1ff'); this.hemi.groundColor.set(vc ? '#1a4a6a' : '#263b47'); this.hemi.intensity = vc ? 1.35 : 1.5;
    this.key.color.set(vc ? '#ffe6f4' : '#fff7ea'); this.key.intensity = vc ? 2.4 : 2.35;
    this.rimL.color.set(vc ? '#ff3fa1' : '#ff7a3a'); this.rimR.color.set(vc ? '#3ff0ff' : '#77b9e8');
    this.rimL.intensity = vc ? 1.6 : 0.85; this.rimR.intensity = vc ? 1.5 : 1.0;
    RIM_U.color.value.set(vc ? '#ff6fd0' : '#ffb070'); RIM_U.strength.value = 0.85;
    RIM_T1.color.value.set(vc ? '#6ff3ff' : (OPPC.id === 'glitches' ? '#c8ff6a' : shade(OPPC.sig, 0.3))); RIM_T1.strength.value = vc ? 0.85 : 0.95;   // the Glitches' dark kits need a brighter edge to read over court and crowd
    this.pools.forEach((p, i) => p.material.color.set(vc ? (i % 2 ? '#ff8cc2' : '#7ff3ff') : '#ffe6c8'));
    this.streaks.forEach((s, i) => s.material.color.set(vc ? (i % 2 ? '#ff6fd0' : '#6ff3ff') : '#ffd9a0'));
    this.shafts.forEach(s => s.material.color.set(vc ? '#c48cff' : '#ffd6a0'));
    this.haze.material.color.set(vc ? '#b06cff' : '#ffb070');
    this.glossMat.uniforms.tint.value.set(vc ? '#e0f6ff' : '#ffe8d0'); this.glossMat.uniforms.strength.value = vc ? 0.24 : 0.12;
    this.glowMat.opacity = vc ? 0.4 : 0.16;
    if (this.kit) { this.paintCourt(); this.paintRibbon(); }
    if (this.drawBanner) this.drawBanner();
    if (this.wcDress) this.wcDress(WC.on);   // World Champions: the Bangkok stands (CROWD-SPEC); Sin City restores itself above
    this.softLook();
  }
  // soft-look 12/6 (STYLE-BIBLE Light: "a warm, high three-quarter key, a soft cool fill at about half the key, a gentle rim; filmic tone
  // mapping with faces in the mid-tones"). Runs last in applyMode, after wcDress, so each look's mood stays: WC Bangkok warm ivory and gold,
  // Sin City sunset pink and pool aqua (neon stays on the signs, off the skin), Vice City night pink and cyan.
  softLook() {
    const wc = WC.on, vc = this.mode === 'vc';
    const L = wc ? { exp: 1.0, key: ['#FFEBD2', 1.9], fill: ['#DCE8F2', 0.95], sky: '#FFF1DC', gnd: '#2E4A48', hemi: 1.35, rl: ['#FFD28A', 0.55], rr: ['#9FDCD5', 0.6], rimU: ['#FFD9A8', 0.42], rimT: 0.5 }
      : vc ? { exp: 1.0, key: ['#ffe6f0', 1.85], fill: ['#d6dcff', 0.9], sky: '#e2c8ff', gnd: '#1f4a68', hemi: 1.3, rl: ['#ff3fa1', 1.1], rr: ['#3ff0ff', 1.05], rimU: ['#ffb3dd', 0.45], rimT: 0.5 }
      : { exp: 1.0, key: ['#ffeedd', 1.9], fill: ['#d8e6ff', 0.95], sky: '#eef2ff', gnd: '#34303c', hemi: 1.4, rl: ['#ff9a6a', 0.6], rr: ['#8fd0f0', 0.75], rimU: ['#ffc2a0', 0.42], rimT: 0.5 };
    this.renderer.toneMappingExposure = L.exp;
    this.key.color.set(L.key[0]); this.key.intensity = L.key[1];
    this.fill.color.set(L.fill[0]); this.fill.intensity = L.fill[1];
    this.hemi.color.set(L.sky); this.hemi.groundColor.set(L.gnd); this.hemi.intensity = L.hemi;
    this.rimL.color.set(L.rl[0]); this.rimL.intensity = L.rl[1]; this.rimR.color.set(L.rr[0]); this.rimR.intensity = L.rr[1];
    RIM_U.color.value.set(L.rimU[0]); RIM_U.strength.value = L.rimU[1]; RIM_T1.strength.value = L.rimT;
  }
  bindInput() {
    const map = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'up', w: 'up', W: 'up', ArrowDown: 'down', s: 'down', S: 'down', j: 'throw', J: 'throw', ' ': 'throw', u: 'sprint', U: 'sprint', k: 'catch', K: 'catch', l: 'jump', L: 'jump', Shift: 'pass', e: 'pass', E: 'pass', q: 'switch', Q: 'switch', c: 'call', C: 'call', Escape: 'pause', p: 'pause', P: 'pause', Enter: 'enter', '1': 'rock', '2': 'paper', '3': 'scissors', f: 'fs', F: 'fs', m: 'menu', M: 'menu', v: 'cam', V: 'cam', g: 'fake', G: 'fake' };
    this.onKeyDown = (e) => {
      const k = map[e.key]; if (!k) return;
      const inGame = this.phase !== 'title' && this.phase !== 'result';
      const focusOK = this.root.contains(document.activeElement) || document.activeElement === document.body;
      if (!this.visible || !focusOK) return;
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (k === 'cam') { if (inGame && this.phase !== 'handshake') { e.preventDefault(); if (!e.repeat) this.camCycle(); } return; }
      if (k === 'fs' || k === 'menu') {
        if (!this.native) return; e.preventDefault(); if (e.repeat) return;
        if (k === 'fs') this.toggleFullscreen(); else if (inGame && this.phase !== 'handshake') { this.paused ? this.resume() : this.pause('menu'); }
        return;
      }
      if (this.phase === 'handshake') { if (k === 'enter' || k === 'throw' || k === 'pause') this.finishHandshake(); e.preventDefault(); return; }
      // in full window, Esc on the title or results card goes back to the page
      if (!inGame && k === 'pause' && this.full) { this.setFull(false); e.preventDefault(); return; }
      if (!inGame) { if (k === 'enter' && this.phase === 'title' && document.activeElement === this.$.stage && !this.picking) { if (this.wkView) this.startWeekendMatch(); else this.showBracket(); e.preventDefault(); } return; }
      if (k === 'pause') { this.paused ? this.resume() : this.pause(); e.preventDefault(); return; }
      if (this.paused) return;
      e.preventDefault();
      if (!this.keys[k]) {
        this.edge[k] = true;
        if (k === 'left' || k === 'right') {
          const dir = k === 'left' ? -1 : 1;
          if (this.lastTap.dir === dir && this.frame - this.lastTap.f <= 14) this.edge.dash = dir;
          this.lastTap = { dir, f: this.frame };
        }
        if (k === 'up' || k === 'down') {   // TV cameras: a double tap along the screen's up/down axis is a dash too (userIntentCam)
          const dir = k === 'up' ? -1 : 1, L = this.lastTapV || { dir: 0, f: -99 };
          if (L.dir === dir && this.frame - L.f <= 14) this.edge.dashV = dir;
          this.lastTapV = { dir, f: this.frame };
        }
      }
      this.keys[k] = true;
    };
    this.onKeyUp = (e) => { const k = map[e.key]; if (k) this.keys[k] = false; };
    window.addEventListener('keydown', this.onKeyDown); window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', () => { this.keys = {}; });
    // touch stick
    const zone = this.root.querySelector('.fbg-stickzone'); let sid = null, ox = 0, oy = 0;
    const R = 46;
    const move = (e) => {
      const dx = e.clientX - ox, dy = e.clientY - oy; const d = Math.hypot(dx, dy); const k = d > R ? R / d : 1;
      this.$.knob.style.transform = `translate(${dx * k}px,${dy * k}px)`;
      this.touch.mx = Math.abs(dx) > 10 ? Math.max(-1, Math.min(1, dx / R)) : 0; this.touch.mz = Math.abs(dy) > 10 ? Math.max(-1, Math.min(1, dy / R)) : 0;
      const fr = d / R;
      if (fr > 0.85 && Math.abs(dx) > Math.abs(dy) * 1.2) { if (!this.touch.run) { this.touch.run = true; this.edge.dash = dx < 0 ? -1 : 1; } } else if (fr < 0.6) this.touch.run = false;
      if (fr > 0.85 && Math.abs(dy) > Math.abs(dx) * 1.2) { if (!this.touch.runV) { this.touch.runV = true; this.edge.dashV = dy < 0 ? -1 : 1; } } else if (fr < 0.6) this.touch.runV = false;
    };
    zone.addEventListener('pointerdown', (e) => {
      sid = e.pointerId; try { zone.setPointerCapture(sid); } catch (er) { }
      if (this.mobile) {
        // floating pad: it centers under the thumb wherever it lands in the left zone
        const rr = this.root.getBoundingClientRect(), st = this.$.stick, h = st.offsetHeight || 112;
        st.classList.add('free'); st.style.left = (e.clientX - rr.left) + 'px'; st.style.bottom = (rr.bottom - e.clientY) + 'px'; st.style.margin = `0 0 ${-h / 2}px ${-h / 2}px`;
        ox = e.clientX; oy = e.clientY;
      } else { const r = this.$.stick.getBoundingClientRect(); ox = r.left + r.width / 2; oy = r.top + r.height / 2; }
      move(e); e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === sid) move(e); });
    const up = (e) => { if (e.pointerId !== sid) return; sid = null; this.touch.mx = 0; this.touch.mz = 0; this.touch.run = false; this.touch.runV = false; this.$.knob.style.transform = ''; const st = this.$.stick; st.classList.remove('free'); st.style.left = st.style.bottom = st.style.margin = ''; };
    zone.addEventListener('pointerup', up); zone.addEventListener('pointercancel', up);
    this.root.querySelectorAll('.fbg-tb').forEach(b => {
      const k = b.dataset.b;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (er) { } this.touch.btn[k] = true; this.edge[k] = true; b.classList.add('on'); if (this.phase === 'title') return; });
      const off = () => { this.touch.btn[k] = false; b.classList.remove('on'); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('contextmenu', e => e.preventDefault());
    });
    this.$.stage.addEventListener('pointerdown', () => { this.$.stage.focus({ preventScroll: true }); });
    // PC native mouse: left button throws, right button catches (hold to duck), mirroring J and K
    this.$.stage.addEventListener('mousedown', (e) => {
      if (!this.native || this.paused || this.phase !== 'play' || (e.target.closest && e.target.closest('button,.fbg-ov,.fbg-vs,.fbg-btns'))) return;
      if (e.button === 0) { this.edge.throw = true; e.preventDefault(); } else if (e.button === 2) { this.edge.catch = true; this.keys.catch = true; e.preventDefault(); }
    });
    this.onMouseUp = (e) => { if (e.button === 2) this.keys.catch = false; };
    window.addEventListener('mouseup', this.onMouseUp);
    this.$.stage.addEventListener('contextmenu', (e) => { e.preventDefault(); });   // right button is CATCH; never a browser menu over the court
    // Gordon 10/26 (PC): Shift is PASS and the mouse throws, and Shift+click on a link opens a new window. During a match nothing on the page may
    // open a window or tab: modified clicks (Shift, Ctrl, Cmd, Alt) and middle clicks are cancelled page-wide while play is live; the game still gets its mousedown
    this.onGuardClick = (e) => {
      const live = !this.dead && this.phase !== 'title' && this.phase !== 'result' && !this.paused;
      if (!live || !(e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.button === 1)) return;
      e.preventDefault(); if (e.type !== 'mousedown') e.stopPropagation();
    };
    for (const ev of ['mousedown', 'click', 'auxclick']) document.addEventListener(ev, this.onGuardClick, true);
    this.onGuardCtx = (e) => { if (this.root.contains(e.target) && !this.dead && this.phase !== 'title' && this.phase !== 'result') e.preventDefault(); };
    document.addEventListener('contextmenu', this.onGuardCtx, true);
  }
  userIntent() {
    if (this.camBasis) return this.userIntentCam();
    const k = this.keys, t = this.touch, e = this.edge;
    // P0e: holding Dash (U, or the DASH button) sprints toward the center line; double-tap and the pad flick still work
    const fwd = this.user ? -this.user.side : 1, sprint = !!(k.sprint || t.btn.sprint);
    let mx = (k.right ? 1 : 0) - (k.left ? 1 : 0) + t.mx;
    if (sprint && !(mx * fwd > 0.3)) mx = (this.user && this.user.x * this.user.side < 1.0 && this.rushT >= RULES.rushF) ? 0 : fwd;   // DASH alone never carries you over the center line
    let mz = (k.down ? 1 : 0) - (k.up ? 1 : 0) + t.mz;
    mx = Math.max(-1, Math.min(1, mx)); mz = Math.max(-1, Math.min(1, mz));
    const it = { mx, mz, dash: e.dash || (e.sprint ? fwd : 0), holdRun: (k.left || k.right || t.run || sprint), throw: !!e.throw, catch: !!e.catch, catchHeld: !!(k.catch || t.btn.catch), jump: !!e.jump, pass: !!e.pass, sw: !!e.switch, call: !!e.call, fake: !!e.fake };
    this.edge = {};
    return it;
  }
  // TV cameras: the stick and keys are screen-relative (up on the stick moves up the screen), turned onto the floor through the live camera
  userIntentCam() {
    const k = this.keys, t = this.touch, e = this.edge, B = this.camBasis, cl = (v) => Math.max(-1, Math.min(1, v));
    const fwd = this.user ? -this.user.side : 1, sprint = !!(k.sprint || t.btn.sprint);
    const sx = cl((k.right ? 1 : 0) - (k.left ? 1 : 0) + t.mx), sy = cl((k.down ? 1 : 0) - (k.up ? 1 : 0) + t.mz);
    let mx = cl(sx * B.rx - sy * B.fx), mz = cl(sx * B.rz - sy * B.fz);
    if (sprint && !(mx * fwd > 0.3)) mx = (this.user && this.user.x * this.user.side < 1.0 && this.rushT >= RULES.rushF) ? 0 : fwd;
    const dwx = (e.dash || 0) * B.rx - (e.dashV || 0) * B.fx, xAxisIsSide = Math.abs(B.rx) >= Math.abs(B.fx);
    const dash = Math.abs(dwx) > 0.5 ? Math.sign(dwx) : (e.sprint ? fwd : 0);
    const holdRun = (xAxisIsSide ? (k.left || k.right || t.run) : (k.up || k.down || t.runV)) || sprint;
    const it = { mx, mz, dash, holdRun, throw: !!e.throw, catch: !!e.catch, catchHeld: !!(k.catch || t.btn.catch), jump: !!e.jump, pass: !!e.pass, sw: !!e.switch, call: !!e.call, fake: !!e.fake };
    this.edge = {};
    return it;
  }

  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000); this.last = now;
    if (this.dead) return;
    if (!this.visible) {
      // offscreen: keep pre-play phases moving (ro-sham-bo auto-pick, lineup), skip rendering; play itself auto-pauses
      if (this.phase !== 'play' && this.phase !== 'title' && !this.paused) { this.acc += dt; let n = 0; while (this.acc >= DT && n < 6) { this.acc -= DT; this.tick(); n++; } if (n >= 6) this.acc = 0; }
      return;
    }
    this.fpsS = (this.fpsS || 60) * 0.95 + (1 / Math.max(0.001, dt)) * 0.05; this.autoQuality(dt);
    // game-winning out: after its hit stop, 0.4 s of real time at half speed (reduced motion: 75%)
    let sdt = dt; if (this.slowS > 0 && this.hitstop <= 0) { this.slowS -= dt; sdt = dt * (this.rm ? 0.75 : 0.5); }
    this.acc += sdt; let n = 0;
    while (this.acc >= DT && n < 6) { this.acc -= DT; this.tick(); n++; }
    if (n >= 6) this.acc = 0;
    this.render(); this.tbFade();
  }
  // touch buttons never hide a player (Gordon 12/6): a button with any athlete's projected screen box behind it fades to 40% while they overlap.
  // It stays fully tappable (opacity only). Both editions, World Champions and Sin City.
  tbFade() {
    if (!this.root.classList.contains('has-touch')) return;
    const f = this._tbF = (this._tbF || 0) + 1;
    if (!this._tbB || f % 16 === 0) {
      const rr = this.$.stage.getBoundingClientRect();
      this._tbB = [...this.root.querySelectorAll('.fbg-touch .fbg-tb')].map(el => { const r = el.getBoundingClientRect(); return { el, l: r.left - rr.left, r: r.right - rr.left, t: r.top - rr.top, b: r.bottom - rr.top, on: el.classList.contains('tb-under') }; }).filter(b => b.r > b.l);
    }
    const live = this.phase !== 'title' && this.phase !== 'result', M = 14, boxes = [];
    if (live) for (const a of this.all || []) {
      if (!a.root || !a.root.visible) continue;
      const k = a.scale || 1, y0 = a.h || 0; let l = 1e9, r = -1e9, t = 1e9, b = -1e9;
      for (const dx of [-0.45, 0.45]) for (const y of [y0, y0 + 2.3 * k]) { const p = this.toScreen(a.x + dx * k, y, a.z); if (p.x < l) l = p.x; if (p.x > r) r = p.x; if (p.y < t) t = p.y; if (p.y > b) b = p.y; }
      boxes.push(l - M, r + M, t - M, b + M);
    }
    for (const B of this._tbB) {
      let hit = false; for (let i = 0; i < boxes.length && !hit; i += 4) hit = boxes[i] < B.r && boxes[i + 1] > B.l && boxes[i + 2] < B.b && boxes[i + 3] > B.t;
      if (hit !== B.on) { B.on = hit; B.el.classList.toggle('tb-under', hit); }
    }
  }
  animate(a) {
    if (!a.active) return;
    let k = 0.35;
    const s = a.state, t = a.st;
    const gait = this.updateCourtGait(a);
    let P;
    switch (s) {
      case 'idle': P = a.role === 'outline' ? this.poseBenchVar(a) : (a.role === 'in' ? this.poseReady(a) : (a.hasBall ? this.poseHold(a) : this.poseIdle(a))); k = a.riseF > 0 ? 0.15 : 0.25; break;
      case 'block': if (this.mvAI(a) && t >= 10) { P = this.poseHold(a); const d = Math.max(0, 1 - (t - 10) / 14); P.kn = [0.95 + 0.5 * d, 0.95 + 0.5 * d]; P.hipY -= 0.2 * d; P.head += 0.3 * d; k = 0.2; } else { P = this.poseCatch(a); k = a.st < 4 ? 0.9 : 0.3; } break;
      case 'walk': P = this.poseWalk(a); k = a.riseF > 0 ? 0.15 : 0.3; break;
      case 'run': P = this.poseRun(a); k = 0.45; break;
      case 'squat': P = this.poseSquat(a); k = 0.6; break;
      case 'air': P = this.poseAir(a); k = 0.35; break;
      case 'land': P = this.poseSquat(a, 1 - t / (this.mvAI(a) ? MV.land : 6)); k = 0.6; break;
      case 'windup': case 'pwind': P = this.poseWind(a, s === 'pwind'); k = s === 'pwind' ? 0.35 : 0.5; break;
      case 'release': case 'prel': P = this.poseRelease(a, s === 'prel'); k = 0.85; break;
      case 'recover': case 'prec': P = this.poseRecover(a); k = 0.25; break;
      case 'catchready': P = this.poseCatchReady(a); k = 0.6; break;
      case 'catch': P = this.poseCatch(a); k = t < 4 ? 0.9 : 0.3; break;
      case 'bobble': P = this.poseBobble(a); k = 0.5; break;
      case 'duck': P = this.poseDuck(a); k = 0.6; break;
      case 'hitstun': P = this.poseHit(a); k = t < 6 ? 0.6 : 0.3; break;
      case 'knock': P = this.poseKnock(a); k = 0.4; break;
      case 'down': P = this.poseDown(a); k = 0.4; break;
      case 'getup': P = this.poseGetup(a); k = 0.3; break;
      case 'tired': P = this.poseTired(a); k = 0.2; break;
      case 'ko': P = this.poseKO(a); k = 0.2; break;
      case 'walkin': P = this.poseWalk(a); k = 0.3; break;
      case 'drop': P = this.poseHit(a); k = 0.3; break;
      case 'teeter': P = this.poseTeeter(a); k = 0.5; break;
      case 'pump': if (WC.on) { P = t < MV.pumpCock ? this.poseWind(a, false, MV.pumpCock) : t < MV.pumpPush ? this.poseRelease(a, false) : this.poseHold(a); k = t < MV.pumpPush ? 0.55 : 0.3; }   // cock, then the forward push with the ball kept (the sell)
        else { P = a.st < 8 ? this.poseWind(a, false) : this.poseHold(a); k = 0.55; } break;
      case 'lean': P = this.poseLean(a); k = t < 3 ? 0.7 : 0.4; break;
      case 'spin': P = this.poseRun(a); P.twist = Math.sin(t * 0.8) * 0.6; P.lean = 0.25; k = 0.5; break;
      case 'matador': P = this.poseLean(a); P.sh = [-2.6, 0.9, -2.6, 0.9]; P.twist = 0.7; k = 0.8; break;
      case 'dive': P = this.poseKnock(a); P.roll = (a.diveDir || 1) * -Math.min(1.3, t * 0.16); P.lean = 0.6; k = 0.5; break;
      case 'stagger': P = this.poseHit(a); k = 0.3; break;
      default: P = this.poseIdle(a);
    }
    if (gait) this.styleCourtGait(a, P, gait);
    if ((a.held2 || (a.twoSwap && a.held)) && a.role === 'in') this.poseTwo(a, P, s);
    if (a.riseF > 0) a.riseF--;
    if (a.scoopF > 0) { a.scoopF--; if (s === 'idle' || s === 'walk' || s === 'run') { P = this.poseScoop(a); k = 0.5; } }
    a.setExpr(exprFor(a, this));
    a.tgt = P; this.blend(a, k); this.place(a);
  }
  // Lower-body pose only: derive cadence from measured displacement after physics.
  // Gameplay velocity, facing, step counters and line rulings remain authoritative.
  updateCourtGait(a) {
    const eligible = (this.phase === 'play' || this.phase === 'lineup') && a.role === 'in' && !a.oob && a.h < 0.001 &&
      /^(idle|walk|run|teeter|balance)$/.test(a.state);
    const g = a.gait || (a.gait = { x: a.x, z: a.z, speed: 0, phase: a.team ? Math.PI : 0,
      dx: 0, dz: 0, turn: 0 });
    const x = a.x - g.x, z = a.z - g.z, d = Math.hypot(x, z);
    g.x = a.x; g.z = a.z;
    if (!eligible || d > 0.18) { g.speed = g.dx = g.dz = g.turn = 0; return null; }
    const moving = d > 0.003 && (a.state === 'walk' || a.state === 'run');
    const speed = moving ? d / DT : 0, was = g.speed;
    g.turn *= 0.72;
    if (moving) {
      const nx = x / d, nz = z / d;
      if (was < 0.3) { g.phase = Math.cos(a.yaw) * nz + Math.sin(a.yaw) * nx < 0 ? Math.PI : 0; }
      else if (nx * g.dx + nz * g.dz < 0.48) { g.turn = 1; g.phase = Math.cos(g.phase) >= 0 ? 0 : Math.PI; }
      g.dx = nx; g.dz = nz;
      g.phase = (g.phase + d * (a.state === 'run' ? 4.1 : 6.1)) % (Math.PI * 2);
    }
    g.speed = speed;
    return g;
  }
  styleCourtGait(a, p, g) {
    if (a.state !== 'walk' && a.state !== 'run') return;
    // Do not change hips position, torso, arms or the body transform. The held ball reads the hand.
    const run = a.state === 'run', load = Math.min(1, g.speed / (run ? TUNE.run : TUNE.walk));
    const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
    const side = (g.dx * cy - g.dz * sy) * load, front = g.dx * sy + g.dz * cy;
    const toCenter = this.rushT >= RULES.rushF ? Math.max(0, a.x * a.side) : 10;
    const toSide = Math.abs(a.x) < HX ? Math.max(0, HZ - Math.abs(a.z)) : 10;
    const clearance = Math.min(1, 0.30 + 1.2 * Math.min(toCenter, toSide));
    const swing = Math.sin(g.phase), beat = Math.cos(g.phase), amp = load * (1 - 0.55 * g.turn) * clearance;
    const stride = swing * amp * (run ? 0.80 : 0.49) * front;
    p.hp = [stride - 0.19, -stride - 0.19];
    p.kn = [0.29 + Math.max(0, -beat) * amp * (run ? 0.91 : 0.62),
      0.29 + Math.max(0, beat) * amp * (run ? 0.91 : 0.62)];
    p.spread = [0.13 + Math.max(0, -side) * clearance * (0.31 + swing * 0.14),
      0.13 + Math.max(0, side) * clearance * (0.31 - swing * 0.14)];
  }
  bp(a) { return a.blankPose(); }
  // World Champions move timing (MV, from MOVES.md) for AI athletes; the human and every other mode keep TUNE
  mvAI(a) { return WC.on && (a !== this.user || !!this.simAll); }
  thrN(a, key) {
    if (!this.mvAI(a)) return TUNE[key];
    const c = WC.fmt === 'cloth' ? MV.cloth[{ rel: 'rel', rec: 'rec', pRec: 'pRec' }[key]] : null;
    return c != null ? c : (MV.ai[key] != null ? MV.ai[key] : TUNE[key]);
  }
  poseScoop(a) {
    // rush pickup: bent deep at the ball, one arm straight down scooping it, then up to the chest (MOVES.md rush_pickup)
    const p = this.poseHold(a), r = a.scoopF / MV.scoop, d = Math.min(1, r * 1.6);
    p.lean = 0.42 + 0.85 * d; p.hipY = -0.13 - 0.25 * d; p.kn = [0.95 + 0.6 * d, 0.95 + 0.4 * d]; p.hp = [-0.62 - 0.6 * d, -0.62 - 0.35 * d];
    p.sh[2] = -0.9 * (1 - d) - 0.35 * d; p.el[1] = -1.5 * (1 - d) - 0.1 * d; p.head = -0.25 + 0.3 * d; return p;
  }
  poseIdle(a) { const p = this.bp(a); const t = (this.frame + a.num.length * 17) * 0.09; if (a.role !== 'in') { p.hipY = -0.02; p.kn = [0.25, 0.25]; p.hp = [-0.12, -0.12]; p.sh = [-0.5, 0.2, -0.5, 0.2]; p.el = [-1.0, -1.0]; return p; } p.hipY = Math.sin(t) * 0.02 - 0.13; p.kn = [0.95, 0.95]; p.hp = [-0.62, -0.62]; p.spread = [0.2, 0.2]; p.lean = 0.42 + Math.sin(t) * 0.025; p.sh = [-0.85, 0.38, -0.85, 0.38]; p.el = [-0.95, -0.95]; p.head = -0.25 + Math.sin(t * 0.5) * 0.05; return p; }
  poseTwo(a, p, s) {
    // TWO BALLS: the left arm carries the second ball at the chest (the mirror of poseHold's right arm) wherever the left arm would swing free;
    // windup keeps its forward guide arm (the ball rides it), catchready, block and catch already bring both hands up
    if (s === 'idle' || s === 'walk' || s === 'run' || s === 'pump' || s === 'recover' || s === 'prec' || s === 'land' || (s === 'block' && a.st >= 10)) { p.sh[0] = s === 'run' ? -0.7 : -0.9; p.sh[1] = 0.35; p.el[0] = s === 'run' ? -1.7 : -1.5; }
    else if (s === 'release' || s === 'prel') { p.sh[0] = Math.min(p.sh[0], -0.4); p.el[0] = -1.4; }
  }
  poseHold(a) { const p = this.poseIdle(a); p.sh[2] = -0.9; p.sh[3] = 0.35; p.el[1] = -1.5; p.twist = -0.15; return p; }
  poseWalk(a) { const p = this.bp(a); const ph = a.st * 0.32 + (a.num.length); const s = Math.sin(ph); p.hp = [s * 0.55 - 0.1, -s * 0.55 - 0.1]; p.kn = [Math.max(0, -Math.cos(ph)) * 0.8 + 0.15, Math.max(0, Math.cos(ph)) * 0.8 + 0.15]; p.sh = [-s * 0.5 - 0.1, 0.15, s * 0.5 - 0.1, 0.15]; p.el = [-0.7, -0.7]; p.hipY = Math.abs(Math.cos(ph)) * 0.04 - 0.02; p.lean = 0.14; if (a.hasBall) { p.sh[2] = -0.9; p.el[1] = -1.5; } return p; }
  poseRun(a) { const p = this.bp(a); const ph = (a.runF / TUNE.stepF) * Math.PI; const s = Math.sin(ph); p.hp = [s * 1.0 - 0.25, -s * 1.0 - 0.25]; p.kn = [Math.max(0, -Math.cos(ph)) * 1.5 + 0.3, Math.max(0, Math.cos(ph)) * 1.5 + 0.3]; p.sh = [-s * 1.1, 0.12, s * 1.1, 0.12]; p.el = [-1.5, -1.5]; p.hipY = Math.abs(Math.sin(ph)) * 0.08 - 0.05; p.lean = 0.42; p.sq = 1 + Math.abs(Math.cos(ph)) * 0.04; if (a.hasBall) { p.sh[2] = -0.7 + s * 0.3; p.el[1] = -1.7; } return p; }
  poseSquat(a, f = 1) { const p = this.bp(a); p.hipY = -0.2 * f; p.kn = [1.3 * f, 1.3 * f]; p.hp = [-0.9 * f, -0.9 * f]; p.lean = 0.45 * f; p.sh = [0.5 * f, 0.2, 0.5 * f, 0.2]; p.sq = 1 - 0.14 * f; if (a.cheer) { p.sh = [-2.8, 0.3, -2.8, 0.3]; } return p; }
  poseAir(a) { const p = this.bp(a); const up = a.vh > 0; p.kn = up ? [0.4, 1.4] : [1.2, 0.6]; p.hp = up ? [-0.3, -1.0] : [-0.9, -0.3]; p.sh = [-2.4, 0.4, -2.4, 0.4]; p.el = [-0.4, -0.4]; p.lean = 0.1; p.sq = up ? 1.12 : 1.04; if (a.hasBall) { p.sh = [-1.2, 0.3, 2.6, 0.2]; p.el = [-0.5, -1.2]; p.twist = -0.6; } if (a.state === 'air' && a.airF > 26) p.sq = 1; if (a.boss && this.phase === 'p2intro') { p.sh = [-1.4, 1.2, -1.4, 1.2]; } return p; }
  poseWind(a, power, nOver) {
    const p = this.bp(a); const mv = this.mvAI(a), n = nOver || this.thrN(a, power ? 'pWind' : 'wind') * (a.windMul || 1); const f = Math.min(1, a.st / (mv ? 0.7 * n : n));
    const e = 1 - Math.pow(1 - f, 3);
    if (a.passing) { p.sh = [-0.9 * e, 0.2, -0.9 * e, -0.2]; p.el = [-0.9, -0.9]; p.lean = 0.05; p.kn = [0.3, 0.3]; return p; }
    p.twist = -0.9 * e * (power ? 1.25 : 1); p.lean = -0.18 * e - (power ? 0.12 : 0); p.side = -0.08 * e;
    p.sh = [-1.3 * e, 0.3, 2.5 * e + (power ? 0.4 : 0), 0.35]; p.el = [-0.3, -1.4 * e];
    if (mv && WC.fmt === 'cloth') { p.el[1] = -0.6 * e; p.sh[2] = 2.2 * e + (power ? 0.4 : 0); }   // cloth palm grip: ball carried back at arm's length
    p.hp = [-0.6 * e, 0.35 * e]; p.kn = [0.3, 0.75 * e]; p.hipY = -0.08 * e; p.sq = 1 - 0.07 * e;
    if (a.state === 'air' || a.h > 0) { p.hp = [-0.8, -0.2]; p.kn = [1.0, 0.6]; }
    return p;
  }
  poseRelease(a, power) { const p = this.bp(a); if (a.passing) { p.sh = [-1.6, 0.1, -1.6, -0.1]; p.el = [-0.2, -0.2]; p.lean = 0.25; return p; } p.twist = 0.85; p.lean = 0.45; p.sh = [0.6, 0.3, -1.9, 0.15]; p.el = [-0.6, -0.15]; p.hp = [0.35, -0.85]; p.kn = [0.7, 0.2]; p.hipY = -0.05; p.sq = power ? 1.12 : 1.07; return p; }
  poseRecover(a) { const p = this.bp(a); const f = Math.min(1, a.st / (this.mvAI(a) ? 0.6 * this.thrN(a, a.state === 'prec' ? 'pRec' : 'rec') : 10)); p.twist = 0.9 * (1 - f) + 0.1; p.lean = 0.45 * (1 - f) + 0.12; p.sh = [0.3, 0.3, -0.9 + 0.5 * f, -0.4 * (1 - f)]; p.el = [-0.8, -0.6]; p.hp = [0.25 * (1 - f), -0.6 * (1 - f)]; p.kn = [0.5, 0.3]; return p; }
  poseCatchReady(a) { const p = this.bp(a); p.sh = [-1.45, 0.45, -1.45, 0.45]; p.el = [-0.35, -0.35]; p.kn = [0.6, 0.6]; p.hp = [-0.4, -0.4]; p.lean = 0.28; p.hipY = -0.07; p.head = 0.15; return p; }
  poseCatch(a) { const p = this.bp(a); const f = Math.min(1, a.st / 5); p.sh = [-0.85, -0.1, -0.85, -0.1]; p.el = [-1.9, -1.9]; p.lean = -0.3 * (1 - f) + 0.1; p.kn = [0.7, 0.7]; p.hp = [-0.3, -0.3]; p.sq = a.st < 3 ? 0.88 : 1; p.hipY = -0.05; return p; }
  poseBobble(a) { const p = this.bp(a); const w = Math.sin(a.st * 0.9); p.sh = [-1.9 + w * 0.6, 0.4, -1.9 - w * 0.6, 0.4]; p.el = [-0.6, -0.6]; p.lean = -0.1; p.head = -0.25; p.kn = [0.5, 0.5]; return p; }
  poseDuck(a) { const p = this.bp(a); p.hipY = -0.42; p.kn = [1.9, 1.9]; p.hp = [-1.4, -1.4]; p.lean = 0.75; p.sh = [-2.4, 0.6, -2.4, 0.6]; p.el = [-1.9, -1.9]; p.head = 0.4;
    if (WC.on && WC.fmt === 'cloth') { p.hipY = -0.48; p.lean = 1.15; p.head = 0.7; p.hp = [-1.6, -1.6]; }   // cloth ducks fold to about 90 deg, head below the hips (MOVES.md)
    return p; }
  poseHit(a) {
    // a clean hit FOLDS FORWARD into a crouch within about 5 ticks, head down, arms tucked (MOVES.md); it is not a recoil back
    const p = this.bp(a); const f = Math.min(1, a.st / 5), e = 1 - (1 - f) * (1 - f);
    p.lean = 0.6 * e; p.head = 0.45 * e; p.hipY = -0.3 * e; p.kn = [1.3 * e + 0.2, 1.1 * e + 0.2]; p.hp = [-1.0 * e, -0.75 * e];
    p.sh = [-0.9, 0.3, -0.75, 0.3]; p.el = [-1.7, -1.6]; p.sq = a.st < 3 ? 0.9 : 1;
    if (WC.on && a.state === 'hitstun' && a.st >= MV.admitAt) {
      // stand and raise one arm straight up: "I'm out"
      const u = Math.min(1, (a.st - MV.admitAt) / 5), v = 1 - u;
      p.lean = 0.6 * v + 0.08; p.head = 0.45 * v - 0.15 * u; p.hipY = -0.3 * v; p.kn = [1.5 * v + 0.15, 1.3 * v + 0.15]; p.hp = [-1.0 * v - 0.1, -0.75 * v - 0.1];
      p.sh = [-0.9 * v - 0.2 * u, 0.3, -0.75 * v - 2.95 * u, 0.3 * v + 0.1]; p.el = [-1.7 * v - 0.4 * u, -1.6 * v - 0.05 * u];
    }
    return p;
  }
  poseKnock(a) { const p = this.bp(a); p.lean = -1.0; p.roll = -Math.min(1.45, a.st * 0.09); p.sh = [-2.6, 1.1, -2.2, 1.0]; p.el = [-0.2, -0.3]; p.hp = [-0.8, 0.2]; p.kn = [0.9, 0.3]; p.head = -0.4; return p; }
  poseDown(a) { const p = this.bp(a); p.roll = -1.5; p.lean = 0; p.sh = [-2.9, 1.0, -2.9, 1.1]; p.el = [-0.2, -0.2]; p.hp = [-0.1, 0.1]; p.kn = [0.2, 0.4]; p.hipY = -0.62; const b = a.st < 8 ? Math.sin(a.st / 8 * Math.PI) * 0.12 : 0; p.hipY += b; return p; }
  poseGetup(a) { const p = this.bp(a); const f = Math.min(1, a.st / 16); p.roll = -1.5 * (1 - f); p.hipY = -0.62 * (1 - f) - 0.1 * Math.sin(f * Math.PI); p.lean = 0.6 * Math.sin(f * Math.PI); p.kn = [1.4 * (1 - f) + 0.3, 1.2 * (1 - f) + 0.3]; p.hp = [-1.1 * (1 - f), -0.8 * (1 - f)]; p.sh = [0.3, 0.3, 0.3, 0.3]; return p; }
  poseTired(a) { const p = this.bp(a); const t = a.st * 0.18; p.lean = 0.7 + Math.sin(t) * 0.06; p.hipY = -0.12; p.kn = [0.55, 0.55]; p.hp = [-0.5, -0.5]; p.sh = [-0.55, 0.05, -0.55, 0.05]; p.el = [-0.2, -0.2]; p.head = 0.15 + Math.sin(t) * 0.08; if (a.st % 16 === 0) this.sweat(a); return p; }
  poseLean(a) { const p = this.bp(a); p.lean = -0.55; p.twist = 0.35 * (a.leanDir || 1); p.sh = [-1.9, 0.7, -1.9, 0.7]; p.el = [-0.5, -0.5]; p.kn = [0.8, 0.4]; p.hp = [-0.2, 0.3]; p.hipY = -0.08; p.head = 0.3; return p; }
  poseTeeter(a) { const p = this.bp(a); const t = a.st * 0.55; p.lean = -0.35 + Math.sin(t * 0.5) * 0.1; p.sh = [-2.2 + Math.sin(t) * 0.9, 0.9, -2.2 - Math.sin(t) * 0.9, 0.9]; p.el = [-0.4, -0.4]; p.kn = [0.35, 0.15]; p.hp = [-0.2, 0.25]; p.head = 0.2; return p; }
  poseKO(a) { const p = this.bp(a); p.sh = [-2.2, 1.3, -2.2, 1.3]; p.el = [-0.3, -0.3]; p.kn = [0.6, 0.2]; p.hp = [-0.2, 0.2]; p.lean = -0.2; p.flip = a.st * 0.12; return p; }
  poseBench(a) {
    // out and waiting (Gordon 12/6: "when players get out they face the court from the sidelines"): standing, watching, a small bounce and a clap
    // now and then; arms up when a teammate makes a catch (cheerT). Reduced motion: still.
    const p = this.bp(a), t = (this.frame + a.num.length * 23) * 0.06, mv = this.rm ? 0 : 1;
    if (a.cheerT > 0) { a.cheerT--; p.sh = [-2.6, 0.35, -2.6, 0.35]; p.el = [-0.15, -0.15]; p.hipY = Math.abs(Math.sin(t * 3)) * 0.06 * mv; p.kn = [0.2, 0.2]; p.head = 0.1; return p; }
    p.hipY = -0.05 + Math.abs(Math.sin(t * 1.6)) * 0.03 * mv; p.kn = [0.35, 0.35]; p.hp = [-0.2, -0.2]; p.lean = 0.15; p.head = Math.sin(t) * 0.05 * mv;
    if (mv && Math.floor(t / 4 + a.num.length) % 3 === 0) { const c = 0.05 + 0.28 * Math.abs(Math.sin(t * 7)); p.sh = [-1.0, c, -1.0, c]; p.el = [-1.2, -1.2]; }
    else { p.sh = [-0.45, 0.15, -0.45, 0.15]; p.el = [-0.6, -0.6]; }
    return p;
  }
  // GAZE (Gordon 12/6: players look at the ball an opponent is holding, or at the free ball they are going for).
  // Priority: (a) the free ball on my side I am going to pick up, (b) the most threatening opponent with a ball (nearest, or winding up),
  // (c) a ball in flight, (d) the opponents' center. Out players in the queue track the ball. The pick runs every 3rd frame per player;
  // the head and upper torso then ease toward it every frame within yaw and pitch limits.
  gazePick(a) {
    a.gzB = null; a.gzP = null; a.gzWhy = '';
    const ph = this.phase;
    if (!a.active || !(ph === 'play' || ph === 'lineup' || ph === 'rps' || ph === 'ot-wait')) return;
    const near = (list) => { let best = null, bd = 1e9; for (const b of list) { const d = Math.hypot(b.x - a.x, b.z - a.z); if (d < bd) { bd = d; best = b; } } return best; };
    if (a.role === 'outline') {
      const fl = near(this.balls.filter(b => b.state === 'flight'));
      const B = fl || near(this.balls.filter(b => b.state === 'held')) || near(this.balls.filter(b => b.state === 'loose' || b.state === 'rest'));
      if (B) { a.gzB = B; a.gzWhy = 'ball'; } else { a.gzP = { x: 0, y: 1.2, z: 0 }; a.gzWhy = 'center'; }
      return;
    }
    if (a.role !== 'in') return;
    const free = (b) => b.state === 'loose' || b.state === 'rest';
    if (!a.held) {
      let B = null;
      if (ph === 'lineup') B = near(this.balls.filter(b => b.state === 'rest' && b.rushTeam === a.team));
      else if (a !== this.user) B = a.ai.claimBall && free(a.ai.claimBall) ? a.ai.claimBall : null;
      else {
        const sp = Math.hypot(a.vx, a.vz);
        if (sp > 0.5) { const c = near(this.balls.filter(b => free(b) && b.x * a.side > -0.3 && Math.hypot(b.x - a.x, b.z - a.z) < 6)); if (c) { const dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz) || 1; if ((dx * a.vx + dz * a.vz) / (d * sp) > 0.6) B = c; } }
      }
      if (B) { a.gzB = B; a.gzWhy = 'pickup'; return; }
    }
    if (a.ai && a.ai.bigT && a.ai.bigT.held && this.frame - (a.ai.bigTF || 0) < 45) { a.gzB = a.ai.bigT.held; a.gzWhy = 'threat'; return; }   // a big thrower watches the threat
    let H = null, hs = 1e9;
    for (const o of this.all) {
      if (!o.active || o.team === a.team || o.role !== 'in' || !o.held) continue;
      const wind = o.state === 'windup' || o.state === 'pwind' || o.state === 'pump';
      const sc = Math.hypot(o.x - a.x, o.z - a.z) - (wind ? 6 : 0);
      if (sc < hs) { hs = sc; H = o.held; }
    }
    if (H) { a.gzB = H; a.gzWhy = 'holder'; return; }
    const fl = near(this.balls.filter(b => b.state === 'flight'));
    if (fl) { a.gzB = fl; a.gzWhy = 'flight'; return; }
    let n = 0, cx = 0, cz = 0; for (const o of this.all) if (o.active && o.team !== a.team && o.role === 'in') { n++; cx += o.x; cz += o.z; }
    if (n) { a.gzP = { x: cx / n, y: 1.3, z: cz / n }; a.gzWhy = 'center'; }
  }
  gazeAim(a) {
    if (a.gzI == null) { a.gzI = (this._gzN = ((this._gzN || 0) + 1)) % 3; a.gzSeed = (a.gzI * 97 + (this._gzN * 61)) % 360; }
    if ((this.frame + a.gzI) % 3 === 0) this.gazePick(a);
    const s = a.state, still = a.role === 'outline' || s === 'idle' || s === 'walk' || s === 'catchready' || s === 'block';
    const w = still ? 1 : (s === 'run' ? 0.5 : 0);   // throws, catches, hits and falls own the head and torso
    let gy = 0, gp = 0;
    // look at the holder's chest, not the ball in their hand; a free or flying ball is looked at directly
    const B = a.gzB, hd = B && B.state === 'held' && B.holder;
    const T = hd ? { x: hd.x, y: hd.h + 1.2 * (hd.scale || 1), z: hd.z } : (B ? { x: B.x, y: B.h, z: B.z } : a.gzP);
    // an occasional glance back to center (about 0.6 s every 4 to 7 s, staggered per player), only when nothing is coming
    const per = 240 + (a.gzSeed % 180), ph = (this.frame + a.gzSeed * 7) % per, glance = still && ph < 36 && a.gzWhy !== 'flight' && a.gzWhy !== 'pickup' && !(B && B.holder && (B.holder.state === 'windup' || B.holder.state === 'pwind'));
    if (T && w > 0 && !glance) {
      const dx = T.x - a.x, dz = T.z - a.z, d = Math.hypot(dx, dz);
      if (d > 0.25) {
        let r = Math.atan2(dx, dz) - (a.yaw + (a.pose.flip || 0)); r = ((r % 6.2832) + 9.4248) % 6.2832 - 3.1416;
        const reach = GAZE.head + GAZE.torso + (a.held ? 0 : GAZE.feet);
        gy = Math.max(-reach, Math.min(reach, r)) * w;
        gp = Math.max(-GAZE.down, Math.min(GAZE.up, Math.atan2(T.y - 1.55 * (a.scale || 1) - a.h, d))) * w;
      }
    }
    // relaxed settling: a slow, tiny drift (no saccades) so a held look is alive, not locked
    const tt = this.frame / 60 + a.gzSeed;
    if (w > 0) { gy += 0.035 * Math.sin(tt * 0.61) * w; gp += 0.02 * Math.sin(tt * 0.47 + 1.3) * w; }
    const om = w > 0 ? GAZE.w : GAZE.wOff, k = om * om * DT, c = 2 * om * DT;
    a.gzVY = (a.gzVY || 0) + (gy - (a.gzY || 0)) * k - (a.gzVY || 0) * c; a.gzY = (a.gzY || 0) + a.gzVY * DT;
    a.gzVP = (a.gzVP || 0) + (gp - (a.gzPt || 0)) * k - (a.gzVP || 0) * c; a.gzPt = (a.gzPt || 0) + a.gzVP * DT;
    if (a.gzHang == null) a.gzHang = !!(a.look && HANG_HS.has(a.look.hs));
    const hl = a.gzHang ? 0.32 : GAZE.head, ld = a.gzHang ? 0.22 : GAZE.lead, tk = a.gzHang ? 0.6 : GAZE.torsoK;
    a.gzPt = Math.max(-GAZE.down, Math.min(a.gzHang ? 0 : GAZE.up, a.gzPt));
    // split the look: head first, then shoulders, then feet
    const Y = a.gzY, sg = Math.sign(Y), ay = Math.abs(Y);
    const tor = sg * Math.min(GAZE.torso, Math.max(0, ay - ld) * tk);
    const over = Y - tor, fT = (still && !a.held) ? Math.sign(over) * Math.min(GAZE.feet, Math.max(0, Math.abs(over) - hl)) : 0;
    a.gzF = (a.gzF || 0) + (fT - (a.gzF || 0)) * (fT === 0 && !still ? 0.25 : GAZE.feetEase);
    a.gzT = tor; a.gzH = Math.max(-hl, Math.min(hl, Y - tor - a.gzF));
  }
  blend(a, k) {
    const c = a.pose, t = a.tgt;
    for (const key of ['lean', 'twist', 'side', 'head', 'hipY', 'sq', 'roll', 'flip']) c[key] += (t[key] - c[key]) * k;
    for (let i = 0; i < 4; i++) c.sh[i] += (t.sh[i] - c.sh[i]) * k;
    for (let i = 0; i < 2; i++) { c.el[i] += (t.el[i] - c.el[i]) * k; c.hp[i] += (t.hp[i] - c.hp[i]) * k; c.kn[i] += (t.kn[i] - c.kn[i]) * k; }
  }
  place(a) {
    const p = a.pose;
    // sprite-only hit flash (flash-safety rule: never the full screen): tint this athlete's own torso and head for a few ticks
    const fl = a.flashF > 0 ? (this.rm ? 0.3 : 0.6) : 0; if (a.flashF > 0) a.flashF--;
    if (fl !== (a._fl || 0)) { a._fl = fl; a.mats.torso.emissive.setScalar(fl); a.mats.head.emissive.setScalar(fl); }
    this.gazeAim(a);
    a.lifeOff = (a.lifeOff || 0) + ((a.lifeOffT || 0) - (a.lifeOff || 0)) * 0.12; a.lifeOffT = 0;   // idle side step (visual only)
    const lo = a.lifeOff, ly = a.yaw + p.flip;
    a.root.position.set(a.x + lo * Math.cos(ly), a.h, a.z - lo * Math.sin(ly));
    a.root.rotation.set(0, a.yaw + p.flip + (a.gzF || 0), 0);   // gzF: the feet re-plant for a look past head + shoulders (visual only)
    a.hips.position.y = 0.96 + p.hipY;
    a.body.rotation.set(p.roll, 0, 0);
    a.bodyY = p.roll ? -p.roll * 0.12 : 0; a.body.position.set(0, a.bodyY, 0);
    const sq = p.sq * (a.popScale ?? 1); const sx = (a.popScale ?? 1) / Math.sqrt(Math.max(0.3, p.sq));
    a.body.scale.set(sx, sq, sx);
    a.torso.rotation.set(p.lean, p.twist + (a.gzT || 0), p.side);
    // the neck never turns the head past the shoulder line (GAZE.neck), whatever the pose and the look add up to
    a.headG.rotation.set(-p.head * 0.6 - p.lean * 0.3 - a.gzPt, Math.max(-(a.gzHang ? 0.36 : GAZE.neck), Math.min(a.gzHang ? 0.36 : GAZE.neck, -p.twist * 0.4 + (a.gzH || 0))), 0);
    // arms: index 0 = left (x -), 1 = right
    a.arm[0].sh.rotation.set(p.sh[0], 0, -p.sh[1]); a.arm[1].sh.rotation.set(p.sh[2], 0, p.sh[3]);
    a.arm[0].el.rotation.x = p.el[0]; a.arm[1].el.rotation.x = p.el[1];
    a.leg[0].hp.rotation.set(p.hp[0], 0, -(p.spread ? p.spread[0] : 0)); a.leg[1].hp.rotation.set(p.hp[1], 0, (p.spread ? p.spread[1] : 0));
    a.leg[0].kn.rotation.x = p.kn[0]; a.leg[1].kn.rotation.x = p.kn[1];
    if (a.pony) a.pony.rotation.x = -0.5 - p.lean * 0.6 + Math.sin(this.frame * 0.2) * 0.08 + (a.state === 'run' ? -0.5 : 0);
    if (a.cape) { a.cape.rotation.x = 0.15 + (a.state === 'run' ? 0.6 : 0) + Math.sin(this.frame * 0.15) * 0.06 + (a.vh > 0 ? -0.3 : 0.2 * Math.min(1, Math.abs(a.vh) / 5)); }
    // shadow shrinks with height
    const hs = a.h; const r = 1.05 * a.scale * (1 - Math.min(hs / 3, 0.6));
    a.shadow.position.set(a.root.position.x, 0.012, a.root.position.z); a.shadow.scale.set(r, r * 0.62, 1); a.shadow.material.opacity = 1;
    a.shadow.visible = a.root.visible && (a.popScale ?? 1) > 0.05;
  }
  spawnSprite(o) {
    const s = this.spritePool.find(x => !x.visible); if (!s) return null;
    s.visible = true; s.material.map = o.tex || this.tex.glow; s.material.color.set(o.color || '#ffffff'); s.material.opacity = o.alpha ?? 1;
    s.material.blending = o.normal ? THREE.NormalBlending : THREE.AdditiveBlending; s.material.rotation = o.rot || 0; s.material.needsUpdate = true;
    s.position.set(o.x, o.y, o.z); s.scale.set(o.s, o.s, 1);
    this.fx.push(Object.assign({ sp: s, life: o.life || 20, t: 0, vx: 0, vy: 0, vz: 0, g: 0, s0: o.s, s1: o.s1 ?? o.s, a0: o.alpha ?? 1, spin: 0 }, o));
    return s;
  }
  decal(x, z, s0, s1, life, color, alpha) {
    const d = this.decals && (this.decals.find(o => !o.m.visible) || this.decals.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b))); if (!d) return;
    Object.assign(d, { t: 0, life, s0, s1, a0: alpha }); d.m.visible = true; d.m.position.set(x, 0.02, z); d.m.scale.set(s0, s0 * 0.62, 1); d.m.material.color.set(color); d.m.material.opacity = alpha;
  }
  impact(x, y, z, power, team) {
    // hit VFX: a white-hot core, a floor shock ring in the thrower's team color, and debris; reduced motion keeps only a soft glow
    if (this.rm) { this.spawnSprite({ tex: this.tex.glow, x, y, z, s: 1.2, s1: 1.6, life: 8, color: '#ffffff', alpha: 0.6 }); return; }
    const col = team === 1 ? OPPC.sig : '#ffc83d';
    this.spawnSprite({ tex: this.tex.glow, x, y, z, s: power ? 2.2 : 1.4, s1: power ? 4.8 : 3.0, life: power ? 9 : 7, color: '#ffffff', alpha: 1, fade: 0.8 });
    this.decal(x, z, power ? 0.6 : 0.4, power ? 5.4 : 3.4, power ? 24 : 16, col, power ? 0.95 : 0.7);
    if (power) this.decal(x, z, 0.3, 2.6, 14, '#ffffff', 0.8);
    this.burst(x, y, z, col, power ? 14 : 8);
  }
  updateFX() {
    if (this.decals) for (const d of this.decals) {
      if (!d.m.visible) continue; d.t++; const k = d.t / d.life, e = 1 - Math.pow(1 - Math.min(1, k), 3), sc = d.s0 + (d.s1 - d.s0) * e;
      d.m.scale.set(sc, sc * 0.62, 1); d.m.material.opacity = d.a0 * Math.pow(Math.max(0, 1 - k), 1.4); if (d.t >= d.life) d.m.visible = false;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i]; f.t++;
      const k = f.t / f.life;
      f.vy -= f.g * DT; f.x += f.vx * DT; f.y += f.vy * DT; f.z += f.vz * DT;
      f.sp.position.set(f.x, f.y, f.z);
      const s = f.ease === 'pop' ? (k < 0.3 ? f.s0 + (f.s1 - f.s0) * (k / 0.3) : f.s1) : f.s0 + (f.s1 - f.s0) * k;
      f.sp.scale.set(s, s, 1); f.sp.material.opacity = f.a0 * (1 - Math.pow(k, f.fade || 1.5)); f.sp.material.rotation += f.spin;
      if (f.t >= f.life) { f.sp.visible = false; this.fx.splice(i, 1); }
    }
  }
  spark(x, y, z, s) {
    this.spawnSprite({ tex: this.tex.star, x, y, z, s: s * 0.4, s1: s, life: 12, ease: 'pop', rot: Math.random() * 6, spin: 0.05, normal: true, fade: 3 });
    this.spawnSprite({ tex: this.tex.glow, x, y, z, s: s * 1.4, s1: s * 2.2, life: 10, color: '#ffd36e', alpha: 0.9 });
    for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2, v = 6 + Math.random() * 6; this.spawnSprite({ tex: this.tex.sparkle, x, y, z, s: 0.35, s1: 0.1, life: 14 + (Math.random() * 8 | 0), vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 + 2, vz: 0, g: 18, color: i % 2 ? '#ffc83d' : '#ffffff' }); }
  }
  burst(x, y, z, color, n) { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4; this.spawnSprite({ tex: i % 3 ? this.tex.sparkle : this.tex.glow, x, y, z, s: 0.4, s1: 0.05, life: 22 + (Math.random() * 10 | 0), vx: Math.cos(a) * v, vy: 2 + Math.random() * 4, vz: Math.sin(a) * v * 0.5, g: 8, color }); } }
  sparkle(x, y, z) { this.spawnSprite({ tex: this.tex.sparkle, x, y, z, s: 0.5, s1: 0.1, life: 24, vy: 0.8, color: '#fff6c8', spin: 0.1 }); }
  dust(a, n = 2) { this.dustAt(a.x, a.z, n); }
  dustAt(x, z, n = 2) { for (let i = 0; i < n; i++) this.spawnSprite({ tex: this.tex.dust, x: x + (Math.random() - 0.5) * 0.4, y: 0.15, z: z + (Math.random() - 0.5) * 0.3, s: 0.35, s1: 0.9, life: 18, vx: (Math.random() - 0.5) * 2, vy: 0.6, normal: true, alpha: 0.5, color: this.mode === 'vc' ? '#ffe8f2' : '#f3dcc0' }); }
  trail(B) { this.spawnSprite({ tex: this.tex.glow, x: B.x, y: B.h, z: B.z, s: B.type === 'comet' ? 0.9 : 0.6, s1: 0.1, life: this.rm ? 4 : 12, color: B.trailC, alpha: 0.8 }); }
  ringFx(a, color) { this.spawnSprite({ tex: this.tex.ring, x: a.x, y: a.h + 1.2 * a.scale, z: a.z, s: 0.4, s1: 2.6, life: 14, color, fade: 1 }); }
  aura(a) { for (let i = 0; i < 3; i++) this.spawnSprite({ tex: this.tex.glow, x: a.x, y: a.h + 1.1, z: a.z, s: 1.8 + i, s1: 3.2 + i, life: 14 + i * 4, color: a.team === 0 ? '#ffc83d' : OPPC.sig, alpha: 0.45 }); }
  sweat(a) { this.spawnSprite({ tex: this.tex.glow, x: a.x + (Math.random() - 0.5) * 0.3, y: a.h + 2.0 * a.scale, z: a.z, s: 0.22, s1: 0.12, life: 20, vx: (Math.random() - 0.5) * 2, vy: 2.5, g: 10, color: '#9fe8ff', normal: true }); }
  shakeScreen(px, f) { if (this.rm || !px) return; this.shakeAmp = Math.max(this.shakeAmp, px); this.shakeF = Math.max(this.shakeF, f); this.shakeMax = this.shakeF; }
  flash(a, inv) { if (this.rm) return; const el = this.$.flash; el.classList.toggle('inv', !!inv); el.style.transition = 'none'; el.style.opacity = String(a); requestAnimationFrame(() => { el.style.transition = 'opacity .18s'; el.style.opacity = '0'; }); }
  pop(a, text, cls = '') {
    const v = this.toScreen(a.x, a.h + 2.4 * a.scale, a.z);
    // World Champions: event pops (#N BACK IN, CAUGHT, OUT, BLOCK ...) are small and ride in the band above the court, over the player's column,
    // so the court and the players stay clear (live-shot review 12/5)
    if (WC.on && this.phase === 'play') return this.popAt(v.x, Math.min(v.y, (this.H || 400) * 0.2), text, (cls + ' wc-mini').replace(/\bbig\b/, ''));
    this.popAt(v.x, v.y, text, cls);
  }
  // World Champions: one banner at a time (DESIGN-ASSESSMENT #5). While a banner is up, a new one waits its turn (a short queue, stale items dropped);
  // a banner also clears any big centered pop under it (LINE UP). Sin City keeps its own behavior.
  wcBrushGate(text, sub, cls, y, dur) {
    const now = performance.now();
    if ((this._wcBrushUntil || 0) > now) {
      this._wcBrushQ = (this._wcBrushQ || []).filter(q => now - q.at < 1800).slice(-1); this._wcBrushQ.push({ text, sub, cls, y, dur, at: now });
      clearTimeout(this._wcBrushTO); this._wcBrushTO = setTimeout(() => this.wcBrushDrain(), this._wcBrushUntil - now + 40); return true;
    }
    this.wcBrushTake(dur); return false;
  }
  // the banner slot is taken (by a banner shown now, a drained banner, or a native wcx overlay)
  wcBrushTake(dur) {
    const now = performance.now();
    this._wcBrushUntil = now + Math.min(dur, 1.6) * 1000 * 0.8;
    // a tip card that is up steps aside for the banner and comes back for its remaining time after it (never two text cards at once)
    const tip = this.root.querySelector('.fbg-wc-teach.on'); if (tip) { tip.classList.remove('on'); clearTimeout(this.wcTeachT); clearTimeout(this.wcTipBackT); this.wcTipBackT = setTimeout(() => { if (!WC.on || this.phase !== 'play') return; tip.classList.add('on'); this.wcTeachT = setTimeout(() => tip.classList.remove('on'), 2200); }, this._wcBrushUntil - now + 60); }
    if (this.$.world) this.$.world.querySelectorAll('.fbg-pop.big').forEach(el => el.remove());
  }
  // a queued banner is SHOWN here, not re-announced: going back through popBrush made every queued banner enter popBrush twice
  // (once when it was queued, once when it drained), which is the doubled "SET! | USA +1 POINT" in the live pop log (wc14).
  // The next queued banner gets its own drain, so a second waiting banner is not stranded.
  wcBrushDrain() {
    const now = performance.now(), q = (this._wcBrushQ || []).filter(x => now - x.at < 1800); this._wcBrushQ = [];
    if (!WC.on || !q.length || this.phase === 'title' || this.phase === 'result') return;
    const b = q.shift(); this._wcBrushQ = q; this.wcBrushTake(b.dur); this.brushShow(b.text, b.sub, b.cls, b.y, b.dur);
    if (q.length) { clearTimeout(this._wcBrushTO); this._wcBrushTO = setTimeout(() => this.wcBrushDrain(), this._wcBrushUntil - performance.now() + 40); }
  }
  wcRushQuiet() { return WC.on && this.phase === 'play' && this.rushT < 66; }   // the first 1.1 s after GO belong to the OPENING RUSH banner
  popCenter(text, cls = '', y = 0.42, dur = 1.6) { if (WC.on && this.phase === 'play') { y = Math.min(y, 0.2); cls = (cls + ' wc-mini').replace(/\bbig\b/, ''); } this.popAt(this.W / 2, this.H * y, text, cls, dur); }
  popAt(x, y, text, cls, dur = 0.9) {
    if (WC.on && this.phase === 'play' && !/wc-mini/.test(cls || '')) { y = Math.min(y, (this.H || 400) * 0.2); cls = ((cls || '') + ' wc-mini').replace(/\bbig\b/, ''); }   // every World Champions pop stays above the court
    x = Math.max(70, Math.min((this.W || 400) - 70, x));
    const el = document.createElement('div'); el.className = 'fbg-pop ' + cls; el.textContent = text; el.style.left = x + 'px'; el.style.top = y + 'px'; if (dur !== 0.9) el.style.animationDuration = dur + 's';
    this.$.world.appendChild(el); { const hw = el.offsetWidth / 2 + 8; if (x - hw < 0) el.style.left = hw + 'px'; else if (x + hw > this.W) el.style.left = (this.W - hw) + 'px'; } setTimeout(() => el.remove(), dur * 1000 + 50);
    if (WC.on && this.$.ctl && !this.$.ctl.hidden) {
      // World Champions: a pop never sits behind the Burden / Advantage pill; it steps to the side of it (live QA 12/6)
      const wr = this.$.world.getBoundingClientRect(), c = this.$.ctl.getBoundingClientRect(), e = el.getBoundingClientRect();
      if (c.width && !(e.right < c.left - 4 || e.left > c.right + 4 || e.bottom < c.top - 4 || e.top > c.bottom + 4)) {
        const hw = e.width / 2 + 10, cx = (c.left + c.right) / 2 - wr.left, nx = (x < cx ? c.left - wr.left - hw : c.right - wr.left + hw);
        el.style.left = Math.max(hw, Math.min((this.W || 400) - hw, nx)) + 'px';
      }
    }
    if (/big/.test(cls)) this.say(text);
  }
  say(t) { this.$.sr.textContent = t; }
  toScreen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.camera); return { x: (v.x + 1) / 2 * this.W, y: (1 - v.y) / 2 * this.H }; }


  // ------------------------------------------------ stands: SIN CITY CLASSIC banner and fan signs (CanvasTexture planes, crisp text)
  buildStands() {
    this.standsG = new THREE.Group(); this.scene.add(this.standsG);
    const tq = this.texQ;
    this.bannerTex = [canvasTex(1024, 192, () => { }, tq), canvasTex(1024, 192, () => { }, tq)];
    this.neonTex = canvasTex(1024, 300, () => { }, tq);
    this.bannerMat = new THREE.MeshBasicMaterial({ map: this.bannerTex[0], transparent: true, depthWrite: false });
    this.banner = new THREE.Mesh(GEO.plane, this.bannerMat); this.banner.rotation.x = -PITCH; this.banner.renderOrder = 3; this.standsG.add(this.banner);
    this.signs = SIGNS.map((s, i) => {
      const tex = canvasTex(256, 216, () => { }, tq);
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      const g = new THREE.Group(); const m = new THREE.Mesh(GEO.plane, mat); m.position.y = -0.18; g.add(m); g.rotation.x = -PITCH;
      this.standsG.add(g);
      return { def: s, tex, mat, g, m, ph: i * 1.7 + 0.3, sp: 1.6 + (i % 3) * 0.35, wig: 0, bx: 0, by: 0 };
    });
    this.buildProps();
    this.drawBanner();
  }
  signInk() {
    // marker colors on a white card: the look's two most legible colors against white
    const cs = this.kit.all.slice().sort((a, b) => contrast(b, '#ffffff') - contrast(a, '#ffffff'));
    const ink = contrast(cs[0], '#ffffff') >= 3 ? cs[0] : shade(cs[0], -0.55);
    let ink2 = cs[1] && contrast(cs[1], '#ffffff') >= 2.4 ? cs[1] : (this.kit.accent && contrast(this.kit.accent, '#ffffff') >= 2.4 ? this.kit.accent : shade(ink, 0.25));
    if (ink2 === ink) ink2 = shade(ink, 0.3);
    return { ink, ink2, band: this.kit.base === '#ffffff' || lum(this.kit.base) > 0.85 ? this.kit.trim : this.kit.base, band2: this.kit.trim };
  }
  drawSigns() {
    if (!this.signs || !this.kit) return;
    if (WC.on && this.wcC && this.wcC.on) return this.wcDrawSigns();
    const K = this.signInk();
    const MK = (s) => `${s}px 'Permanent Marker', 'Marker Felt', 'Comic Sans MS', cursive`;
    for (const sg of this.signs) {
      sg.tex.userData.redraw((c, w, h) => {
        c.clearRect(0, 0, w, h);
        if (sg.def.style) return this.drawStyledSign(sg, c, w, h);
        // stick
        c.fillStyle = '#5a3a22'; c.fillRect(w / 2 - 7, 150, 14, 66); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(w / 2 + 2, 150, 5, 66);
        // card with a slight hand-cut tilt
        c.save(); c.translate(w / 2, 82); c.rotate(((sg.ph * 13) % 7 - 3) * 0.006);
        c.fillStyle = 'rgba(10,4,16,.35)'; c.fillRect(-120, -72, 246, 152);
        c.fillStyle = '#fbfaf6'; c.fillRect(-124, -78, 248, 152);
        c.fillStyle = K.band; c.fillRect(-124, -78, 248, 14); c.fillStyle = K.band2; c.fillRect(-124, 60, 248, 14);
        c.lineWidth = 4; c.strokeStyle = K.band; c.strokeRect(-122, -76, 244, 148);
        const lines = sg.def.t; const one = lines.length === 1;
        lines.forEach((ln, i) => {
          let fs = one ? 64 : (i === 0 ? 46 : 38); c.font = MK(fs);
          const mw = 220; let tw = c.measureText(ln).width; const sx = tw > mw ? mw / tw : 1;
          c.save(); c.translate(0, one ? 22 : (i === 0 ? -6 : 42)); c.scale(sx, 1); c.rotate(i ? 0.02 : -0.03);
          c.textAlign = 'center'; c.fillStyle = i === 0 ? K.ink : K.ink2; c.fillText(ln, 0, 0); c.restore();
        });
        c.restore();
      });
    }
  }
  drawBanner() {
    if (!this.bannerTex) return;
    const vc = this.mode === 'vc';
    if (WC.on && this.wcC && this.wcC.on) { this.bannerMat.map = this.wcC.tex.banner; this.bannerMat.blending = THREE.NormalBlending; this.bannerMat.needsUpdate = true; this.layoutStands(); return; }   // World Champions: สวัสดี SAWASDEE · WELCOME, WORLD! replaces the bulb marquee
    if (!vc) {
      [0, 1].forEach(phase => this.bannerTex[phase].userData.redraw((c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.fillStyle = '#120818'; c.fillRect(0, 0, w, h);
        const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#3a1663'); g.addColorStop(1, '#170b22'); c.fillStyle = g; c.fillRect(22, 22, w - 44, h - 44);
        c.lineWidth = 6; c.strokeStyle = '#ffc83d'; c.strokeRect(22, 22, w - 44, h - 44);
        // chasing bulbs around the frame
        const bulbs = []; for (let x = 18; x <= w - 18; x += 30) { bulbs.push([x, 11]); bulbs.push([x, h - 11]); } for (let y = 41; y <= h - 41; y += 30) { bulbs.push([11, y]); bulbs.push([w - 11, y]); }
        bulbs.forEach(([x, y], i) => { const on = (i + phase) % 2 === 0; c.beginPath(); c.arc(x, y, 7, 0, 7); c.fillStyle = on ? '#fff3c4' : '#6b4a1a'; if (on) { c.shadowBlur = 12; c.shadowColor = '#ffc83d'; } c.fill(); c.shadowBlur = 0; });
        c.textAlign = 'center'; c.textBaseline = 'middle';
        drawBulbText(c, this.wkMatch && this.wkMatch.day === 'sun' ? 'PLAN FOR EXTRA TIME' : (MARQUEE_NOW || MARQUEE)[(this.marqI || 0) % (MARQUEE_NOW || MARQUEE).length], w / 2, h / 2 + 8, w - 170, 128);
        // diamonds as end caps
        for (const x of [52, w - 52]) { c.save(); c.translate(x, h / 2); c.rotate(Math.PI / 4); c.fillStyle = '#ff3b2f'; c.fillRect(-11, -11, 22, 22); c.restore(); }
      }));
      this.bannerMat.map = this.bannerTex[0]; this.bannerMat.blending = THREE.NormalBlending;
    } else {
      this.neonTex.userData.redraw((c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.fillStyle = 'rgba(22,8,44,.62)'; c.beginPath(); c.roundRect ? c.roundRect(40, 18, w - 80, h - 36, 40) : c.rect(40, 18, w - 80, h - 36); c.fill();
        const neon = (draw, col) => { c.save(); c.shadowColor = col; c.shadowBlur = 30; c.strokeStyle = col; c.lineWidth = 10; draw('s'); c.shadowBlur = 14; draw('s'); c.restore(); c.save(); c.strokeStyle = '#fff6fb'; c.lineWidth = 3; draw('s'); c.restore(); };
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = "150px Yellowtail, 'Brush Script MT', 'Snell Roundhand', cursive";
        const t1 = 'Welcome'; const s1 = Math.min(1, 760 / c.measureText(t1).width);
        neon((m) => { c.save(); c.translate(w / 2, 118); c.scale(s1, 1); c.rotate(-0.04); c.strokeText(t1, 0, 0); c.restore(); }, '#ff3fa1');
        c.font = font(86); const t2 = 'T O   T H E   F A M I L Y'; const s2 = Math.min(1, 620 / c.measureText(t2).width);
        neon((m) => { c.save(); c.translate(w / 2, 232); c.scale(s2, 1); c.strokeText(t2, 0, 0); c.restore(); }, '#5fd3e0');
      });
      this.bannerMat.map = this.neonTex; this.bannerMat.blending = THREE.NormalBlending;
    }
    this.bannerMat.needsUpdate = true;
    this.layoutStands();
  }
  layoutStands() {
    if (!this.standsG || !this.bd) return;
    const v = this.view, vc = this.mode === 'vc', p = new THREE.Vector3();
    // stands group is offset by parallax in render(); children use plate coordinates
    const wcs = WC.on && this.wcC && this.wcC.on;
    if (wcs) { const bw = 6.2; this.banner.scale.set(bw, bw / 8, 1); this.standPoint(0, 0.595, p, 0.8); this.banner.position.copy(p); }
    else if (!vc) { const bw = 8.6; this.banner.scale.set(bw, bw * 192 / 1024, 1); this.standPoint(0, 0.6, p, 0.3); this.banner.position.copy(p); }
    else { const bw = 8.4; this.banner.scale.set(bw, bw * 300 / 1024, 1); this.standPoint(0, 0.6, p, 0.3); this.banner.position.copy(p); }
    this.banner.rotation.x = -PITCH;
    // 15 signs across the front of the stands: player signs mixed with the allusion signs and two for the visiting team
    const order = [0, 10, 1, 13, 2, 3, 11, 8, 4, 14, 5, 12, 6, 7, 9], spots = order.map((_, k) => [-0.44 + k * 0.88 / 14, k % 2 ? 0.86 : 0.8]);
    const phoneSet = [3, 10, 0, 13, 7, 11, 6];
    const narrowSpots = [[-0.27, 0.84], [-0.18, 0.87], [-0.09, 0.84], [0.0, 0.87], [0.09, 0.84], [0.18, 0.87], [0.27, 0.84]];
    const sc = (v.wide ? 0.95 : 1.15) * (wcs ? 0.62 : 1);
    const show = v.wide ? this.signs.map((_, i) => i) : phoneSet;
    this.layoutProps();
    this.signs.forEach((sg, i) => {
      const k = show.indexOf(i); sg.g.visible = k >= 0; if (k < 0) return;
      if (sg.def.who === '*p2' && OPPC.id !== 'glitches') { sg.g.visible = false; return; }
      const sp = v.wide ? spots[order.indexOf(i)] : narrowSpots[k];
      this.standPoint(sp[0], wcs ? sp[1] + 0.02 : sp[1], p, wcs ? 0.8 : 0.15); sg.bx = p.x; sg.by = p.y;
      sg.m.scale.set(1.78 * sc, 1.5 * sc, 1);
      sg.g.position.copy(p);
    });
  }
  crowdReact(kind) {
    // the home crowd backs FINAL BOSS: mood -1 (stunned) .. +1 (roaring), excitement 0..1
    const K = { catch: [0.6, 0.6], oppcatch: [-0.5, 0.4], plus: [0.3, 0.35], bigplus: [0.65, 0.75], minus: [-0.25, 0.2], bigminus: [-0.5, 0.4],
      clutch: [1, 1], tide: [1, 1], bigmoment: [1, 1], oppbig: [-0.9, 0.7], opptide: [-0.85, 0.6], lead: [0.95, 0.95], opplead: [-0.75, 0.5], gamewin: [0.9, 0.9], gamelose: [-0.7, 0.4], matchwin: [1, 1], matchlose: [-1, 0.3] }[kind];
    if (!K) return;
    if (WC.on && this.wcCrowdReact) this.wcCrowdReact(kind);
    this.mood = Math.max(-1, Math.min(1, (this.mood || 0) * 0.35 + K[0])); this.exc = Math.max(this.exc || 0, K[1]);
    const S = this.sfx, big = Math.abs(K[0]) >= 0.85;
    if (K[0] > 0) { S.roar(K[1]); if (big) { S.chant(); if (this.signs) for (const sg of this.signs) sg.wig = 1; } if (kind === 'bigplus') S.ooh(); }
    else S.groan(Math.min(1, -K[0] + 0.2));
    const VO = { tide: ['vo_tide', 3], opptide: ['vo_opptide', 3], clutch: ['vo_clutch', 3], lead: ['vo_lead', 3] }[kind];
    if (VO) this.sfx.vo(VO[0], VO[1]); else if (kind === 'catch' && Math.random() < 0.45) this.sfx.vo('vo_catch', 1);
    if (kind === 'tide') { this.popBrush('THE TIDE TURNS!', 'THE CROWD IS ON ITS FEET', '', 0.3, 1.8); this.ref(HOMEN() + ' fights back'); }
    if (kind === 'opptide') { this.popBrush('UH OH...', this.opp.name + ' ' + teamIs(this.opp.name) + ' COMING BACK', 'lime', 0.3, 1.6); }
    if (kind === 'clutch') this.popBrush('CLUTCH!', 'LAST ONE STANDING', '', 0.3, 1.6);
    if (big && K[0] > 0 && !this.rm) this.flash(0.12);
  }
  bigMoment(kind, team, who, quiet) {
    // double out, triple out and a deflection SAVE: the top crowd tier, the announcer, a camera punch and confetti in the team's color AND shape
    const home = team === 0;
    this.crowdReact(home ? 'bigmoment' : 'oppbig');
    this.sfx.vo(kind === 'save' ? 'vo_save' : kind === 'triple' ? 'vo_triple' : 'vo_double', 4);
    if (!quiet) this.popBrush(kind === 'save' ? 'SAVE!' : kind === 'triple' ? 'TRIPLE OUT!' : 'DOUBLE OUT!', kind === 'save' ? 'CAUGHT OFF THE DEFLECTION' : (home ? HOMEN() : this.opp.short || '' + this.opp.short + '') + ' CLEAN UP', home ? 'gold' : 'lime', 0.3, 1.7);
    if (who) this.punch(who.x, who.z, kind === 'triple' ? 1.4 : 1.1);
    if (!this.rm && who) for (let i = 0; i < (kind === 'triple' ? 34 : 22); i++) { const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 4.5; this.spawnSprite({ tex: home ? this.tex.crown : (this.tex.t1 || this.tex.pixel), x: who.x, y: who.h + 2, z: who.z, s: 0.32, s1: 0.22, life: 40 + (Math.random() * 20 | 0), vx: Math.cos(a) * v, vy: 4 + Math.random() * 4, vz: Math.sin(a) * v * 0.5, g: 9, color: home ? '#ffc83d' : OPPC.sig, normal: true, spin: 0.15 }); }
    this.addMomentum(team, kind === 'triple' ? 0.75 : 0.55);
    this.qaLog('big', { kind, team });
  }
  addMomentum(team, amt) {
    // one scalar: + favors FINAL BOSS, - the opponent; it decays over several seconds; a flip earns an announcer callback
    const before = this.mom || 0; this.mom = Math.max(-1, Math.min(1, before + (team === 0 ? amt : -amt)));
    if (Math.abs(this.mom) > 0.4 && Math.sign(this.mom) !== Math.sign(before) && Math.abs(before) > 0.15) {
      const lines = this.mom > 0 ? ['vo_mo1', 'vo_mo2', 'vo_mo3'] : ['vo_mo2', 'vo_mo4'];
      setTimeout(() => this.sfx.vo(lines[(Math.random() * lines.length) | 0], 3), 1200); this.awStat('momFlips');
    }
  }
  momLift(a) {
    // a small, temporary lift for the hot team and a slight dip for the other (kept modest so skill decides games)
    const m = this.mom || 0; if (Math.abs(m) < 0.4) return 0;
    const hot = (m > 0 ? 0 : 1) === a.team; return hot ? 0.08 * Math.abs(m) : -0.05 * Math.abs(m);
  }
  checkTide() {
    // a swing of 2 or more live players back to level (or better) is a tide turn
    if (this.phase !== 'play') return;
    const t = this.tide || (this.tide = { low: 0, high: 0 });
    const adv = this.liveCount(0) - this.liveCount(1);
    t.low = Math.min(t.low, adv); t.high = Math.max(t.high, adv);
    if (t.low <= -2 && adv >= 0 && this.liveCount(0) > 0) { t.low = t.high = adv; this.crowdReact('tide'); }
    else if (t.high >= 2 && adv <= 0 && this.liveCount(1) > 0) { t.low = t.high = adv; this.crowdReact('opptide'); }
  }
  crowdTick() {
    this.mood = (this.mood || 0) * 0.994; this.exc = (this.exc || 0) * 0.988;
    if (this.phase === 'play' && !this.paused) this.mom = (this.mom || 0) * 0.9965;   // about 3 s half life
    if (this.$.mom0) { const m = this.mom || 0, k = Math.round(m * 100); if (k !== this._momK) { this._momK = k; this.$.mom0.style.transform = `scaleX(${Math.max(0, m).toFixed(3)})`; this.$.mom1.style.transform = `scaleX(${Math.max(0, -m).toFixed(3)})`; this.root.classList.toggle('mom0', m > 0.4); this.root.classList.toggle('mom1', m < -0.4); RIM_U.strength.value = 0.85 + (m > 0.4 ? 0.5 * m : 0); RIM_T1.strength.value = 0.95 + (m < -0.4 ? -0.5 * m : 0); } }
    const m = this.mood, e = this.exc;
    this.crowdMood.value = m; this.crowdExc.value = e; this.crowdAmp.value = (this.rm || this.tier === 'low' || WC.on) ? 0 : 1;   // World Champions: the fans are instanced, the plate stays still
    if (!this.$.crowd) { this.sfx.mood(m, e, this.phase !== 'title' && this.phase !== 'result' && !this.paused); return; }
    const word = m > 0.6 ? 'CROWD ROARING' : m > 0.25 ? 'CROWD CHEERING' : m < -0.5 ? 'CROWD STUNNED' : m < -0.2 ? 'CROWD GROANING' : 'CROWD WATCHING';
    if (word !== this.crowdWord) { this.crowdWord = word; this.$.crowdL.textContent = word; this.$.crowd.classList.toggle('up', m > 0.25); this.$.crowd.classList.toggle('down', m < -0.2); }
    this.$.crowdB.style.left = (50 + 46 * m).toFixed(1) + '%';
    this.sfx.mood(m, e, this.phase !== 'title' && this.phase !== 'result' && !this.paused);
  }
  cheer(name) { if (!this.signs) return; for (const sg of this.signs) if (sg.def.who === name) sg.wig = 1; }
  updateStands() {
    if (!this.standsG) return;
    const v = this.view;
    const t = this.frame / 60, rm = this.rm;
    if (this.wcC && this.wcC.on) this.updateWcCrowd();
    if (WC.on) { this.bannerMat.opacity = 1; }   // World Champions: a steady welcome banner, no bulbs, no neon flicker
    else if (this.mode !== 'vc') { if (!rm && this.frame % 14 === 0) { this.bannerPh = 1 - (this.bannerPh || 0); this.bannerMat.map = this.bannerTex[this.bannerPh]; } }
    else this.bannerMat.opacity = rm ? 1 : (Math.sin(t * 37) > 0.985 ? 0.55 : 1);
    // arena life: the rig's light shafts drift slowly and brighten with the crowd; the haze breathes with excitement
    if (this.shafts && !rm) {
      const ex = this.crowdExc ? this.crowdExc.value : 0, up = this.crowdMood ? Math.max(0, this.crowdMood.value) : 0;
      this.shafts.forEach((m, i) => { m.rotation.z = m.userData.r0 + Math.sin(t * 0.35 + i * 1.9) * 0.045; m.material.opacity = 0.085 + 0.05 * ex * (0.5 + up) + 0.015 * Math.sin(t * 0.8 + i); });
      this.haze.material.opacity = WC.on ? 0.06 + 0.04 * ex : 0.11 + 0.06 * ex;
    }
    this.updateProps();
    for (const sg of this.signs) {
      if (!sg.g.visible) continue;
      if (rm) { sg.g.position.y = sg.by; sg.g.rotation.z = 0; sg.wig = 0; continue; }
      const bob = Math.sin(t * sg.sp + sg.ph) * 0.07, w = sg.wig;
      sg.g.position.y = sg.by + bob + Math.abs(Math.sin(t * 14)) * 0.42 * w;
      sg.g.rotation.z = Math.sin(t * 0.9 + sg.ph) * 0.05 + Math.sin(t * 24) * 0.28 * w;
      sg.wig = w > 0.01 ? w * 0.975 : 0;
    }
  }

  // ------------------------------------------------ balls and teams
  makeBalls() {
    this.balls = [];
    const tex = ballTex();
    for (let i = 0; i < RULES.balls; i++) {
      const mat = toon('#ffffff', tex);
      const mesh = part(geos().ball, mat, this.scene, [0, BALL_R, 0]);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.glow, color: '#ff8a5a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      glow.renderOrder = 4; this.scene.add(glow);
      const shadow = new THREE.Mesh(GEO.plane, this.shadowMat); shadow.rotation.x = -Math.PI / 2; shadow.renderOrder = 1; this.scene.add(shadow);
      const b = { id: i, mesh, mat, glow, shadow, trail: this.makeTrail(), hist: [] };
      this.resetBall(b); this.balls.push(b);
    }
  }
  makeTrail() {
    // camera-facing ribbon behind a ball in flight: tapers to the tail, fades by age, additive
    const N = TRAIL_N, geo = new THREE.BufferGeometry(), idx = [];
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('a', new THREE.BufferAttribute(new Float32Array(N * 2), 1).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < N - 1; i++) { const j = i * 2; idx.push(j, j + 1, j + 2, j + 1, j + 3, j + 2); }
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({ uniforms: { col: { value: new THREE.Color('#ffffff') }, op: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float a; varying float vA; void main(){ vA = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 col; uniform float op; varying float vA; void main(){ gl_FragColor = vec4(col * vA * op, 1.0);\n#include <colorspace_fragment>\n}' });
    const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = 4; m.visible = false; this.scene.add(m); return m;
  }
  updateTrails() {
    const cp = this.camera.position, tmp = this._tv || (this._tv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    for (const B of this.balls) {
      const H = B.hist, m = B.trail;
      if (B.state !== 'flight' && H.length) H.shift();
      if (H.length < 3) { m.visible = false; continue; }
      const pos = m.geometry.attributes.position, al = m.geometry.attributes.a, n = H.length, N = TRAIL_N;
      const pow = B.power || B.type === 'zig' || B.type === 'comet', w0 = (pow ? 0.3 : 0.15) * (this.rm ? 0.7 : 1);
      for (let i = 0; i < N; i++) {
        const k = Math.min(i, n - 1), p = H[k], q = H[Math.min(n - 1, k + 1)], o = H[Math.max(0, k - 1)];
        tmp[0].set(q.x - o.x, q.h - o.h, q.z - o.z); tmp[1].set(cp.x - p.x, cp.y - p.h, cp.z - p.z); tmp[2].crossVectors(tmp[0], tmp[1]).normalize();
        const f = k / (n - 1), w = w0 * (0.15 + 0.85 * f);
        pos.setXYZ(i * 2, p.x + tmp[2].x * w, p.h + tmp[2].y * w, p.z + tmp[2].z * w); pos.setXYZ(i * 2 + 1, p.x - tmp[2].x * w, p.h - tmp[2].y * w, p.z - tmp[2].z * w);
        const av = i < n ? Math.pow(f, 1.6) : 0; al.setX(i * 2, av); al.setX(i * 2 + 1, av);
      }
      pos.needsUpdate = true; al.needsUpdate = true;
      m.material.uniforms.col.value.set(pow ? B.trailC : (B.type === 'pass' ? '#bfe9ff' : '#fff1d6')); m.material.uniforms.op.value = pow ? 0.95 : (B.type === 'pass' ? 0.25 : 0.5);
      m.visible = true;
    }
  }
  settleBall(b) {
    if (b.pop) { for (const v of b.pop.victims) { if (v.pendingOut === b) { v.pendingOut = null; if (v.role === 'in' && v.state === 'stagger') v.set('idle'); } } }
    for (const a of this.all || []) { if (a.pendingOut === b) a.pendingOut = null; if (a.ai && a.ai.react && a.ai.react.B === b) { a.ai.react = null; a.ai.press = -1; } }
    b.pending = null; b.pop = null; b.land = null; b.claim = null; b.target = null; b.hitSet = new Set(); if (b.landRing) b.landRing.visible = false;
  }
  resetBall(b) {
    if (b.pop || b.pending) this.settleBall(b);
    if (b.hist) b.hist.length = 0;
    Object.assign(b, { state: 'rest', x: 0, z: 0, h: BALL_R, vx: 0, vz: 0, vh: 0, holder: null, thrower: null, team: -1, live: false, crossed: false, cleared: true, rushTeam: -1,
      type: 'normal', power: false, age: 0, hitSet: new Set(), target: null, pending: null, squash: 0, spin: b.spin || 0, trailC: '#ffffff', bounces: 0, claim: null, outF: 0, flash: 0, grav: 0, fromSide: 0, deflected: false, defSide: 0, forceHead: false, restF: 0, sig: null, curve: null, wob: 0, hard: false, pop: null, land: null });
    b.mesh.visible = b.shadow.visible = b.glow.visible = true;   // the post-match ceremony hides them
  }
  buildTeams() {
    this.opp = oppFrom(this.opts.opponent);
    const k0 = kitFrom(DEFAULT_LOOK.colors), k1 = kitFrom(this.opp.colors);
    this.kit1 = k1;
    this.all = []; this.teams = [[], []];
    for (const def of ROSTER) { const a = new Athlete(this, def, 0); a.drawKit(k0); this.teams[0].push(a); this.all.push(a); }
    this.makeOppTeam(); this.all.push(...this.teams[1]);
    this.oppStyle = this.opts.oppStyle && OPP_STYLES[this.opts.oppStyle] ? this.opts.oppStyle : (this.opp.style && OPP_STYLES[this.opp.style] ? this.opp.style : 'glitches');
    this.assignRatings();
    this.tactic = [this.scTactic(), Object.assign({}, TACTICS[this.oppStyle] || TACTICS.glitches, this.opp.tactic || {})];
    this.coach = [{}, {}];
    this.footTex = radialTex([[0, 'rgba(255,255,255,0)'], [0.5, 'rgba(255,255,255,0.08)'], [0.78, 'rgba(255,255,255,0.75)'], [0.9, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]);
    this.ringTex = canvasTex(128, 128, (c) => { c.strokeStyle = '#fff'; c.lineWidth = 9; c.beginPath(); c.arc(64, 64, 50, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 0.25; c.fillStyle = '#fff'; c.beginPath(); c.arc(64, 64, 46, 0, Math.PI * 2); c.fill(); });
    for (const a of this.all) this.athleteExtras(a);
    this.buildOfficials();
    this.applyOppLook();
  }
  abil(kind, team) { if (team !== 1) return 0; let v = 0; for (const x of (this.opp.abilities || [])) if (x.kind === kind) v += x.amount; return v + (this.AB ? this.abExtra(kind) : 0); }
  abilityTell(a, kind) {
    // the tell: a short call-out in the team's color and shape (plus its sound if the team provides one), at most every few seconds
    const x = (this.opp.abilities || []).find(y => y.kind === kind); if (!x || a.team !== 1) return;
    this.abilT = this.abilT || {}; if (this.frame < (this.abilT[kind] || 0)) return; this.abilT[kind] = this.frame + 180;
    this.pop(a, x.tell.text || x.id, 'small lime sh1'); if (x.tell.sfx) this.sfx.smp(x.tell.sfx, 0.8); this.awStat('ability_' + kind);
  }
  assignRatings() {
    const off = DIFF_OFF[this.opts.difficulty] || 0, st = OPP_STYLES[this.oppStyle] || OPP_STYLES.glitches;
    const SW = !WC.on && !scFB() ? wkTeam(SC.team) : null;
    if (SW) for (const a of this.teams[0]) {
      // playing as a weekend team: that team's own ratings (teams.json, captain from brt), no round offset, no AI-only abilities on the human's side
      const src = a.def && a.def.scCaptain ? SW.brt : SW.rt; a.rt = {};
      for (const k in BOSS_RT) a.rt[k] = Math.min(clampR(src[k] + (a.def && a.def.scCaptain ? 0 : (hash01(a.key + k) - 0.5) * 0.12)), BOSS_RT[k] - 0.04);
      a.arch = a.def && a.def.scCaptain ? 'captain' : (a.rt.power >= 0.84 ? 'power arm' : (a.rt.catch >= 0.7 ? 'catcher' : 'scrapper'));
    }
    if (!SW) for (const a of this.teams[0]) { const wr = WC.on && a.def && a.def.role ? WC_ROLES.find(r => r.role === a.def.role) : null; const s = wr ? Object.assign({ arch: wr.role.toLowerCase() }, wr.s) : (FB_STRENGTH[a.key] || {}); a.rt = Object.assign({}, FB_BASE, s); a.arch = s.arch || 'balanced'; delete a.rt.arch; }
    for (const a of this.teams[1]) {
      const W = this.opp.wk && this.opp.id !== 'glitches' ? this.opp.wk : null;
      if (W && W.fb) {
        // FINAL BOSS as an opponent: its real strength-forward profiles (FB_STRENGTH), a little under full strength, never above the GLITCH KING
        const s0 = FB_STRENGTH[a.key] || {}; a.rt = {};
        for (const k in BOSS_RT) a.rt[k] = Math.min(clampR((s0[k] != null ? s0[k] : FB_BASE[k]) - 0.05 + off * 0.5), BOSS_RT[k] - 0.04);
        a.arch = s0.arch || 'all-rounder'; continue;
      }
      if (W) {
        // weekend team: its own ratings (teams.json), a per-round offset (WK_OFF, tuned by simulation), never above the GLITCH KING
        const wo = (WK_OFF[W.rank] || 0) + off * 0.5, src = a.boss ? W.brt : W.rt; a.rt = {};
        for (const k in BOSS_RT) a.rt[k] = Math.min(clampR(src[k] + (a.boss ? 0 : (hash01(a.key + k) - 0.5) * 0.12) + wo), BOSS_RT[k] - 0.04);
        if (W.nat) { const wr = WC_ROLES.find(r => r.role === (a.def && a.def.role)); if (wr) for (const k in wr.s) a.rt[k] = Math.min(clampR(a.rt[k] + 0.12), BOSS_RT[k] - 0.02); }   // nations: role strengths from the rules, never a weakness
        a.arch = a.boss ? 'star' : (a.rt.power >= 0.84 ? 'power arm' : (a.rt.catch >= 0.7 ? 'catcher' : 'scrapper')); continue;
      }
      if (a.boss) { a.rt = {}; for (const k in BOSS_RT) a.rt[k] = clampR(BOSS_RT[k] + off * 0.5); a.arch = 'boss'; continue; }
      const given = a.def && a.def.rt;
      const r = {}; for (const k in st.base) r[k] = Math.min(clampR((given && given[k] != null ? given[k] : st.base[k] + (hash01(a.key + k) - 0.5) * 2 * ((st.spreadK && st.spreadK[k]) || st.spread)) + off), BOSS_RT[k] - 0.04);
      r.foot = Math.min(BOSS_RT.foot - 0.02, r.foot + this.abil('dodgeBias', 1));
      a.rt = r; a.arch = r.power >= 0.84 ? 'power arm' : (r.catch >= 0.7 ? 'catcher' : 'scrapper');
    }
  }
  inPlayers(team) { return this.teams[team].filter(a => a.active && a.role === 'in'); }
  liveCount(team) { return this.teams[team].filter(a => a.role === 'in' || a.role === 'returning').length; }

  // ------------------------------------------------ match flow
  resetMatch() {
    this.handshake = null; this.clock = RULES.match; this.points = [0, 0]; this.gameNo = 0; this.ot = false; this.otClock = RULES.ot; this.sudden = false; this.over = false;
    this.mlog = []; this.mseq = 0; this.pm = null; this.score = 0; this.combo = 0; this.stats = { hits: 0, catches: 0, power: 0, kos: 0, bestCombo: 0, headshots: 0, backIn: 0, blocks: 0 };
    this.rushWins = [0, 0];
    this.timeoutUsed = false; this.timeoutT = 0; this.result = null; this.lastBig = -1; this.lastCtl = -1;
    if (WC.on) this.wcMatchReset();
    this.setupGame();
    this.updateHUD(true);
  }
  // Gordon 12/6: the YOU marker must read as the controlled athlete. Lined up at the end of the back line, the controlled player stood
  // beside the corner staff official, and the tag read as the official's. The controlled athlete takes a middle slot (who you control is unchanged).
  lineSlots(ps, t) {
    if (t !== 0) return ps;
    const ctl = ps.find(a => a.key === this.controlKey) || ps.find(a => a === this.user);
    if (!ctl || ps.length < 3) return ps;
    const rest = ps.filter(a => a !== ctl), mid = Math.floor((ps.length - 1) / 2);
    return rest.slice(0, mid).concat([ctl], rest.slice(mid));
  }
  setupGame() {
    this.gameNo++; this.p2 = false; this.mom = 0; this.coach = [{}, {}]; this.wcSusp = false; this.wcResetWatch = false; for (const a of this.all || []) a.onBack = false; this.ctlTeam = -1; this.ctlT = 0; this.lastCtlSec = -1; this.gameEndT = 0; this.rushT = 999;
    this.$.boss.classList.remove('on'); this.$.ctl.hidden = true;
    this.queue = [[], []]; this.outSequence = 0; this.tide = { low: 0, high: 0 };
    // 8 on 8 (Sin City): more than 8 on the home roster -> the bench sits; the controlled player always plays; the coed rule holds (2+ non-male)
    const bench = new Set();
    if (!WC.on && this.teams[0].length > ON_COURT) {
      const ctl = this.teams[0].find(a => a.key === this.controlKey), nm = (a) => ((a.look && a.look.g) || 'm') !== 'm';
      const pref = (a) => a.key === 'YOU' ? 0 : (a === this.teams[0][this.teams[0].length - 1] ? 1 : 2);   // Gordon 12/6: the unnamed YOU slot sits first, then the newest entry
      const cand = this.teams[0].filter(a => a !== ctl).reverse().sort((x, y) => pref(x) - pref(y));
      for (const a of cand) { if (this.teams[0].length - bench.size <= ON_COURT) break; const left = this.teams[0].filter(x => !bench.has(x) && x !== a); if (left.filter(nm).length >= 2) bench.add(a); }
    }
    for (const a of bench) { a.reset(); a.active = false; a.role = 'bench'; a.root.visible = false; a.shadow.visible = false; if (a.ring) a.ring.visible = false; if (a.tag) a.tag.hidden = true; }
    for (const t of [0, 1]) {
      const ps = this.lineSlots(this.teams[t].filter(a => !bench.has(a)), t);
      ps.forEach((a, i) => {
        a.reset(); a.active = true; a.root.visible = true; a.shadow.visible = true; a.role = 'in'; if (a.tag) a.tag.hidden = false;
        a.x = a.side * (HX - 0.45); a.z = -HZ + 0.6 + i * ((2 * HZ - 1.2) / (ps.length - 1));
        a.ai.home = [a.side * (3.8 + (i % 3) * 1.7), Math.max(-(HZ - 0.6), Math.min(HZ - 0.6, a.z * 0.95))];
        a.yaw = a.team === 0 ? 100 * DEG : -100 * DEG;
      });
    }
    for (const b of this.balls) { this.resetBall(b); b.mesh.visible = true; }
    if (this.signs && this.gameNo > 1) this.rotateSigns();
    if (this.abState) { this.abState.key = false; this.abState.mid = false; this.abState.burstUsed = false; }
    this.user = this.teams[0].find(a => a.key === this.controlKey) || this.teams[0][3] || this.teams[0][0];
    if (WC.on) this.wcSetup();
    this.renderLive();
  }
  placeRushBalls(w) {
    this.lastCtl = w;
    const nb = RULES.balls, hi = Math.ceil(nb / 2), lo = nb - hi, row = (n) => n === 3 ? [1.0, 2.3, 3.6] : n === 2 ? [1.7, 3.3] : n === 1 ? [2.3] : Array.from({ length: n }, (_, i) => 0.8 + i * (3.2 / Math.max(1, n - 1)));
    const z0 = row(w === 0 ? hi : lo);
    const z1 = row(w === 1 ? hi : lo).map(z => -z);
    let i = 0;
    for (const z of z0) { const b = this.balls[i++]; this.resetBall(b); b.z = z; b.rushTeam = 0; }
    for (const z of z1) { const b = this.balls[i++]; this.resetBall(b); b.z = z; b.rushTeam = 1; }
  }
  start() {
    if (this.dead) return;
    if (!this.wkMatch && !WC.on) { const qid = this.quickOppId || 'glitches'; if (this.opp && (this.opp.id || 'glitches') !== qid) this.setOpponent(qid === 'glitches' ? null : wkTeam(qid)); }   // TAC2: quick match plays the drawn opponent (THE GLITCHES until a draw)
    if (this.lightsOutStale()) this.applyLook(this.look);   // Lights Out: Playoff kit on Sunday, Day One otherwise
    this.$.card.classList.remove('is-wk');
    this.sfx.enable(this.sfx.on);
    this.ftueBegin();
    this.resetMatch();
    this.paused = false; this.$.ov.hidden = true; this.$.pause.textContent = 'Time out';
    if (this.native && this.opts.autoFull !== false) this.setFull(true);
    this.phase = 'intro'; this.introT = 0;
    this.showVS();
    this.sfx.stinger(); this.sfx.vo('vo_open', 3); if (this.matchesStarted++) this.sfx.nextTheme(); this.sfx.music('music_match');
    this.$.stage.focus({ preventScroll: true });
    this.checkRotate();
  }
  showVS() {
    const t0 = this.teams[0], t1 = this.teams[1];
    if (WC.on) return this.wcShowVS();
    this.$.vs.innerHTML = `<div class="fbg-vsp l"><small>${esc(this.look.name || '')}</small><h3>${esc(HOMEN())}</h3><ul class="two">${t0.map(a => `<li${a === this.user ? ' class="me"' : ''}><span>#${a.num}</span>${a.name}</li>`).join('')}</ul></div>
      <div class="fbg-vsp r${!this.wkMatch && this.quickOppId ? ' qd' : ''}"><small>${this.wkMatch ? esc(this.wkMatch.label) : (this.quickOppId ? 'QUICK DRAW' : 'Boss team')}</small><h3>${this.opp.name}</h3>${!this.wkMatch && this.quickOppId ? `<p class="fbg-vswho">${esc((this.opp.wk && this.opp.wk.who) || (this.opp.id && this.opp.id !== 'glitches' ? '' : 'Scrappy and chaotic: big arms, wandering eyes.'))}</p>` : ''}<ul class="two">${t1.map(a => `<li>${a.name}<span>#${a.num}</span></li>`).join('')}</ul></div><div class="fbg-vsx">VS</div>`;
    this.$.vs.hidden = false;
    if (this.opp.wk && this.opp.id !== 'glitches' && !this.opp.wk.nat && !this.opp.wk.fb) { const id = this.opp.id; setTimeout(() => { if (this.phase === 'intro' && this.opp.id === id) this.sfx.vo('intro_' + id + '_1', 4); }, 1400); }
  }
  startBrief() {
    if (this.gameNo % 2 === 1) this.preloadFact();
    if (this.opp.wk && this.opp.id !== 'glitches' && !this.opp.wk.nat && !this.opp.wk.fb && this.gameNo === 3) this.sfx.vo('intro_' + this.opp.id + '_2', 2);
    if (this.factWanted()) { this.phase = 'brief'; this.$.vs.hidden = true; return this.startFact(); }
    if (this.ftueOn() && this.gameNo === 1 && (!WC.on || (this.wcS && this.wcS.setNo === 1))) { this.phase = 'brief'; this.$.vs.hidden = true; if (WC.on) return this.wcAfterBrief(); this.lastCtl = 0; return this.ftueSCLineup(); }   // wc-ftue: teach by doing, not by a rules card
    if (WC.on) return this.wcBrief();   // a Fun Fabulous Fact instead of the rules flash on games 2, 4, 6
    // the rules card before every game: what to do on GO, how you get out, and the controls
    this.phase = 'brief'; this.briefT = 0; this.briefGo = false;
    if (this.ot) this.sfx.vo('vo_ot', 3); else if (this.lastCtl >= 0) this.sfx.vo('vo_next', 1);
    const touch = this.root.classList.contains('has-touch');
    const title = this.ot ? 'OVERTIME: 60 S' : 'GAME ' + this.gameNo;
    const rules = [['rush', 'Rush right only', 'on GO, run only for the balls on your right as you face the other team'], ['line', 'Clear the line', 'carry a rushed ball past your attack line before you throw'], ['catch', 'Catch = back in', 'the thrower is out and your next teammate returns'],
      ['head', 'No headshots', 'a standing headshot puts the thrower out'], ['clock', RULES.control + ' s control', TAC2_MAJ() + ' or more balls on your side, held or loose, starts ' + RULES.control + ' s. Drop to ' + (TAC2_MAJ() - 1) + ' and it resets. At 0, all ' + RULES.balls + ' balls go over'], ['back', 'Back line only', 'leave only out the back, 10 s to return']];
    const ctl = touch ? 'Left pad moves (flick to dash). <b>THROW</b>, <b>CATCH</b> (hold to duck), <b>JUMP</b>, <b>PASS</b>.'
      : '<span class="fbg-kbd">Arrows</span>/<span class="fbg-kbd">WASD</span> move, double-tap to dash. <span class="fbg-kbd">J</span>' + (this.native ? '/<span class="fbg-kbd">Left click</span>' : '') + ' throw, <span class="fbg-kbd">K</span>' + (this.native ? '/<span class="fbg-kbd">Right click</span>' : '') + ' catch (hold to duck), <span class="fbg-kbd">L</span> jump, <span class="fbg-kbd">Shift</span> or <span class="fbg-kbd">E</span> pass, <span class="fbg-kbd">Q</span> switch, <span class="fbg-kbd">G</span> pump fake.';
    this.$.vs.innerHTML = `<div class="fbg-rps fbg-brief" role="dialog" aria-label="${title} rules"><h3>${title}</h3>
      <p class="fbg-bwho">${this.lastCtl < 0 ? 'Ro-sham-bo decides who rushes the 3 balls. After that, the 3 balls alternate every game.' : (this.lastCtl === 1 ? HOMEN() + ' rushes the 3 balls on its right this game. ' + this.opp.name + ' rush the 2 on theirs.' : '' + this.opp.name + ' rush the 3 balls on their right this game. FINAL BOSS rushes the 2 on its right.')}</p>
      ${this.ftueOn() ? '' : '<p>Out by a live ball, a caught throw, or crossing the center or a side line. Clear the other team to win the game.</p>'}
      <ul class="fbg-rules${this.ftueOn() ? ' one' : ''}">${(this.ftueOn() ? [rules[[2, 0, 1, 3, 5, 4][(this.gameNo - 2) % 6]]] : rules).map(r => `<li>${ruleIcon(r[0])}<b>${r[1]}</b><span>${r[2]}</span></li>`).join('')}</ul>
      ${this.ftueOn() ? '' : `<p class="fbg-bctl">${ctl}</p>`}
      <button type="button" class="fbg-btn fbg-bgo">READY <small>${touch ? 'tap' : 'Enter'}</small></button><i class="fbg-btime"></i></div>`;
    this.$.vs.hidden = false; this.$.vs.classList.add('live');
    const go = this.$.vs.querySelector('.fbg-bgo'); go.addEventListener('click', () => { this.briefGo = true; });
    try { go.focus({ preventScroll: true }); } catch (e) {}
  }
  briefTick() {
    this.briefT++;
    for (const a of this.all) if (a.active) { a.tgt = this.poseIdle(a); this.blend(a, 0.2); this.place(a); }
    // READY, Enter, Space or J moves on; game 1 waits for the player, later briefs move on by themselves
    if (this.briefT > 20 && (this.briefGo || this.edge.enter || this.edge.throw)) this.briefGo = true;
    this.edge = {};
    // first game waits for READY (20 s safety); between games the card flashes for 6 s, READY skips it
    const lim = this.lastCtl < 0 ? (this.simAll ? 1200 : Infinity) : (this.ftueOn() ? 150 : WC.on ? 200 : 360);   // wc-ftue: first match, quicker turnover; v2 (critique L2): World Champions sets turn over faster   // dot 10/26: game 1's rules wait for READY; later games keep the timed flash
    if (lim === 360 || lim === 150) { const bar = this.$.vs.querySelector('.fbg-btime'); if (bar) bar.style.transform = `scaleX(${Math.max(0, 1 - this.briefT / lim).toFixed(3)})`; }
    if (this.briefGo || this.briefT > lim) { this.$.vs.classList.remove('live'); this.afterBrief(); }
  }
  afterBrief() {
    if (WC.on) return this.wcAfterBrief();   // World Champions: no ro-sham-bo; every set starts with the Opening Rush
    // Sin City: ro-sham-bo for the first game only, then the 3 balls alternate every game
    if (this.lastCtl < 0) return this.startRPS();
    const w = 1 - this.lastCtl; this.rpsWinner = w;
    if (this.ftueOn()) this.ftueCheer('GAME ' + this.gameNo + ": YOU'VE GOT THIS", 'Same moves: grab, throw, catch');
    this.$.vs.hidden = true; this.placeRushBalls(w);
    this.phase = 'lineup'; this.lineT = 0;
    this.popCenter('READY', 'big', 0.45, 0.75); this.sfx.vo('vo_ready', 2); this.ref((w === 0 ? HOMEN() : '' + this.opp.name + '') + ' has the 3 balls. Rush only your right'); this.showLanes(true);
  }
  startRPS() {
    this.sfx.vo('vo_rps', 2);
    this.phase = 'rps'; this.rpsT = 0; this.rpsPick = null; this.rpsCPU = null; this.rpsDone = 0;
    const names = ['ROCK', 'PAPER', 'SCISSORS'];
    this.$.vs.innerHTML = `<div class="fbg-rps"><h3>RO-SHAM-BO</h3><p>${this.gameNo === 1 && !this.ot ? 'Winner takes 3 balls on its right.' : (this.ot ? 'Overtime. Winner takes 3 balls.' : 'Game ' + this.gameNo + '. Winner takes 3 balls on its right.')}</p>
      <div class="fbg-rpsb">${names.map((n, i) => `<button type="button" data-r="${i}">${rpsIcon(i)}<b>${n}</b><small>${i + 1}</small></button>`).join('')}</div><div class="fbg-rpsr" aria-live="polite"></div>${this.gameNo > 1 || this.ot ? '<i class="fbg-btime"></i>' : ''}</div>`;
    this.$.vs.hidden = false; this.$.vs.classList.add('live');
    this.$.vs.querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => { if (this.rpsPick == null) this.rpsPick = +b.dataset.r; }));
  }
  rpsTick() {
    this.rpsT++;
    for (const a of this.all) if (a.active) { a.tgt = a.role === 'in' ? this.poseReady(a) : this.poseIdle(a); this.blend(a, 0.2); this.place(a); }
    if (this.rpsPick == null) {
      if (this.edge.rock) this.rpsPick = 0; else if (this.edge.paper) this.rpsPick = 1; else if (this.edge.scissors) this.rpsPick = 2; else if (this.edge.enter || this.edge.throw) this.rpsPick = (Math.random() * 3) | 0;
      // game 1 waits for the player's pick (a first-timer needs the time); later games pick for you after 2.5 s, with a visible timer
      else if ((this.gameNo > 1 || this.ot) && this.rpsT > 150) this.rpsPick = (Math.random() * 3) | 0;
      if ((this.gameNo > 1 || this.ot) && this.rpsPick == null) { const bar = this.$.vs.querySelector('.fbg-btime'); if (bar) bar.style.transform = `scaleX(${Math.max(0, 1 - this.rpsT / 150).toFixed(3)})`; }
    }
    this.edge = {};
    if (this.rpsPick != null && this.rpsCPU == null) {
      this.rpsCPU = (Math.random() * 3) | 0; this.rpsDone = this.rpsT;
      const names = ['ROCK', 'PAPER', 'SCISSORS'];
      const r = this.$.vs.querySelector('.fbg-rpsr');
      this.$.vs.querySelectorAll('[data-r]').forEach(b => b.classList.toggle('on', +b.dataset.r === this.rpsPick));
      const w = this.rpsPick === this.rpsCPU ? -1 : ((this.rpsPick - this.rpsCPU + 3) % 3 === 1 ? 0 : 1);
      this.rpsWinner = w;
      if (r) r.innerHTML = `You: <b>${names[this.rpsPick]}</b>. ${this.opp.short}: <b>${names[this.rpsCPU]}</b>. ${w < 0 ? 'Tie, go again.' : (w === 0 ? HOMEN() + ' gets 3 balls.' : '' + this.opp.name + ' get 3 balls.')}`;
      this.sfx.catch();
    }
    if (this.rpsCPU != null && this.rpsT - this.rpsDone > (this.rpsWinner < 0 ? 50 : 70)) {
      if (this.rpsWinner < 0) { this.startRPS(); return; }
      this.$.vs.hidden = true; this.$.vs.classList.remove('live');
      this.placeRushBalls(this.rpsWinner);
      this.phase = 'lineup'; this.lineT = 0;
      this.popCenter('READY', 'big', 0.45, 0.75); this.sfx.vo('vo_ready', 2); this.ref('Rush only the balls on your right'); this.showLanes(true);
    }
  }
  lineupTick() {
    this.lineT++;
    const ui = this.userIntent();
    if (WC.on && this.wcResume) {
      for (const a of this.all) if (a.active) this.lineupMove(a, ui, null);
      for (const b of this.balls) this.placeBallMesh(b);
      const rs = this.wcResume === 'reset';   // Cloth 9.10: a reset (one foot on the back line, no Opening Rush)
      if (this.lineT === 45) { this.popCenter(rs ? 'RESET' : 'LINE UP', 'big', 0.45, 0.6); this.sfx.whistle(); }
      if (this.lineT >= 100) { this.phase = 'play'; this.rushT = RULES.rushF; this.wcResume = null; this.wcResetWatch = rs; this.popBrush('PLAY!', rs ? 'STEP OFF THE BACK LINE' : 'ALL BALLS LIVE', '', 0.3, 1.0); this.sfx.whistle(); this.sfx.crowd(false); }
      this.edge = {}; return;
    }
    // Gordon 12/6: no false starts. Before GO nobody steps toward the center line; sliding along the back line stays free.
    for (const a of this.all) if (a.active) this.lineupMove(a, ui, [-0.6, 0.3, -0.6, 0.3]);
    for (const b of this.balls) this.placeBallMesh(b);
    if (this.lineT === 45) { this.popCenter('SET', 'big', 0.45, 0.75); this.sfx.vo('vo_set', 2); }
    if (this.lanes && this.lanesOn) for (const m of this.lanes) m.material.opacity = 0.34 + 0.1 * Math.sin(this.lineT * 0.15);
    if (this.lineT === 90) { this.phase = 'play'; this.rushT = 0; this.ninaRushStart(); this.cheer('*go'); if (WC.on) { this._wcBrushUntil = 0; this._wcBrushQ = []; this.wcxRush(this.noBlock ? 'NO-BLOCKING FROM THE START' : (WC.fmt === 'foam' ? '3 BALLS EACH · ON YOUR RIGHT' : '5 BALLS · CROSS THE ATTACK LINE'), this.noBlock); if (this.noBlock) { this.root.classList.add('wc-nb'); this.wcTeach('noblock', 'NO-BLOCKING', 'The half ended inside 5 seconds, so this set starts with blocking off. Dodge it or catch it.'); } } else this.popBrush('RUSH!', (this.rpsWinner === 0 ? 'FINAL BOSS' : '' + this.opp.short + '') + ' rush 3 balls', '', 0.3, 1.3); this.sfx.crowd(true); this.sfx.vo('vo_go', 3); this.sfx.whistle(); }
  }
  // Lineup (before GO): the human may slide along the back line but never toward the center line; dash, throw and jump do nothing.
  // Everyone else holds the ready crouch with idle life. The forward limit is the back-line start spot (HX - 0.45).
  lineupIntent(a, ui) {
    if (a !== this.user || a.role !== 'in') return NOI;
    const it = Object.assign({}, NOI, { mx: ui.mx, mz: ui.mz });
    if (it.mx * -a.side > 0) it.mx = 0;   // forward (toward the center line) is clamped; lateral stays at full speed
    return it;
  }
  lineupHold(a) {
    const x0 = HX - 0.45;
    if (a.x * a.side < x0) { a.x = a.side * x0; if (a.vx * a.side < 0) a.vx = 0; }
  }
  lineupMove(a, ui, arms) {
    const it = this.lineupIntent(a, ui);
    if (a === this.user && a.role === 'in') { this.control(a, it); this.physics(a); this.lineupHold(a); }
    if (a.state === 'walk') { this.animate(a); return; }
    const p = a.role === 'in' ? this.poseReady(a, 'lineup') : this.poseSquat(a, 0.45);
    a.tgt = p; this.blend(a, 0.25); this.place(a);
  }
  pause(auto) {
    if (this.phase === 'handshake') { if (!auto) this.finishHandshake(); return; }
    if (this.phase === 'title' || this.phase === 'result' || this.dead) return;
    this.paused = true; this.$.pause.textContent = 'Resume';
    const timeout = !auto && !this.timeoutUsed, menu = auto === 'menu';
    if (timeout) { this.timeoutUsed = true; this.timeoutT = RULES.timeout * 60; this.clothSuspend(); }
    else this.timeoutT = 0;
    this.$.card.innerHTML = `<h2>${timeout ? 'TIME <em>OUT</em>' : menu ? '<em>MENU</em>' : 'PAUSED'}</h2><p class="fbg-to">${timeout ? 'Your one 30 second time out. Play resumes on its own at 0' + (this.wcSusp ? ', with a reset from the back line.' : '.') : menu ? 'The clock is stopped. Your time out is saved for when you need it.' : (auto ? 'The game paused while it was off screen.' : 'Your time out is used, so this is a plain pause.')}</p>${this.camRowHTML()}${this.settingsHTML()}<div class="fbg-row"><button class="fbg-btn fbg-res-go" type="button">RESUME</button><button class="fbg-btn ghost fbg-restart" type="button">RESTART</button>${WC.on ? '<button class="fbg-btn ghost fbg-wc-exit" type="button">Exit to divisions</button>' : ''}<button class="fbg-btn ghost fbg-ftue-replay" type="button">Replay tutorial</button><button class="fbg-btn ghost fbg-snd" type="button">${this.sndOn() ? 'Sound on' : 'Sound off'}</button></div>${this.edChip()}`;
    this.syncMenu(); this.bindEdChip('pause');
    this.$.card.querySelectorAll('[data-cam]').forEach(b => b.addEventListener('click', () => this.camSet(b.dataset.cam)));
    this.$.card.querySelector('.fbg-res-go').addEventListener('click', () => this.resume());
    this.$.card.querySelector('.fbg-restart').addEventListener('click', () => this.start());
    this.$.card.querySelector('.fbg-ftue-replay').addEventListener('click', () => this.ftueReplayNow());
    const wx = this.$.card.querySelector('.fbg-wc-exit');   // World Champions: leave the match (not recorded) and go back to the division picker
    if (wx) wx.addEventListener('click', () => { this.sfx.ui('back'); this.paused = false; this.ctlCountdown(0); this.wcMatch = null; this.resetMatch(); this.wcShowBoard(true); });
    this.$.card.querySelector('.fbg-snd').addEventListener('click', () => this.toggleSound());
    this.$.ov.hidden = false;
  }
  timeoutTick() {
    if (this.timeoutT <= 0) return;
    this.timeoutT--;
    if (this.timeoutT % 60 === 0) { const p = this.$.card.querySelector('.fbg-to'); if (p) p.textContent = `Your one 30 second time out: ${this.timeoutT / 60} s left.`; }
    if (this.timeoutT === 0) this.resume();
  }
  resume() { if (!this.paused) return; const rot = this.root.querySelector('.fbg-rotate'); if (rot && !rot.hidden) return; this.paused = false; this.timeoutT = 0; this.$.ov.hidden = true; this.$.pause.textContent = this.timeoutUsed ? 'Pause' : 'Time out'; this.$.stage.focus({ preventScroll: true }); if (this.wcSusp) this.clothReset(); }   // Cloth 9.9.5: play resumes with a reset
  endMatch(result) {
    if (this.over) return; this.over = true; this.ftueEnd(); this.phase = 'handshake'; this.resultT = 0; this.result = result;
    this.paused = false; this.keys = {}; this.edge = {}; this.timeoutT = 0; this.hitstop = 0; this.slowS = 0;
    this.$.ov.hidden = true; this.$.vs.hidden = true; this.$.pause.textContent = 'View result';
    this.handshake = { stage: 'assemble', frame: 0, pairs: new Set(), lines: this.teams.map(t => t.filter(a => a.active)) };
    for (const a of this.all) { a.held = null; a.held2 = null; a.h = 0; a.vx = a.vz = a.vh = 0; a.popScale = 1; a.shake = 0; a.role = 'ceremony'; a.oob = 0; a.stumbleT = 0; a.set('walk'); a.root.visible = a.active; }
    for (const b of this.balls) { this.resetBall(b); b.mesh.visible = b.shadow.visible = b.glow.visible = false; }
    if (this.lanes) this.showLanes(false);
    this.sfx.buzz(); this.crowdReact(result.win ? 'matchwin' : 'matchlose'); if (!WC.on) this.sfx.vo(result.win ? 'vo_win' : 'vo_lose', 4); else this.handshake.win = !!result.win;   // World Champions: the win line waits for the first slap
    if (this.wkMatch) this.wkRecord(result.win, this.points);
    if (WC.on && this.wcMatch) this.wcRecord(result);
    this.pm = WC.on ? null : this.buildPost(result);
    if (!WC.on) this.popCenter('GOOD GAME', 'big gold'); this.say('Match complete. Teams form a sportsmanship line. Press Enter or View result to skip.');
  }
  handshakeTick() {
    const h = this.handshake; if (!h) return;
    h.frame++;
    const assembleFrames = this.rm ? 45 : (WC.on ? 100 : 240), passFrames = 240;   // World Champions: the slaps start sooner (dot / Lemarchand: movement shows sportsmanship before any line)
    for (let t = 0; t < 2; t++) h.lines[t].forEach((a, i) => {
      const dir = t === 0 ? 1 : -1, lane = t === 0 ? 0.70 : -0.70;
      const startX = -dir * (1.6 + i * 0.85);
      if (h.stage === 'assemble') {
        if (this.rm) { a.x = startX; a.z = lane; a.set('idle'); }
        else this.walkTo(a, startX, lane, 5);
      } else {
        const travel = Math.min(1, h.frame / passFrames) * 9.15;
        a.x = startX + dir * travel; a.z = lane;
        if (a.state !== 'walk') a.set('walk'); else a.st++;
      }
      if (h.stage === 'pass' || a.state !== 'walk') a.yaw = dir * Math.PI / 2;
      if (WC.on && a.greetT > 0) a.yaw = t === 0 ? Math.PI : 0;   // the pair turns to face each other for the slap
      if (h.stage === 'assemble' && a.state === 'walk') a.st++;
      a.tgt = a.state === 'walk' ? this.poseWalk(a) : a.blankPose();
      if (a.greetT > 0) { a.greetT--; a.tgt.sh[2] = -1.2; a.tgt.sh[3] = 0.85; a.tgt.el[1] = -0.5; }
      this.blend(a, 0.35); this.place(a); a.setExpr('happy');
    });
    if (h.stage === 'assemble' && h.frame >= assembleFrames) { h.stage = 'pass'; h.frame = 0; if (!WC.on) this.popCenter('GOOD GAME • WELL PLAYED', 'small gold', 0.5, 2); }
    else if (h.stage === 'pass') {
      for (let i = 0; i < h.lines[0].length; i++) for (let j = 0; j < h.lines[1].length; j++) {
        const a = h.lines[0][i], b = h.lines[1][j], key = i + ':' + j;
        if (Math.abs(a.x - b.x) < 0.22 && !h.pairs.has(key)) {
          h.pairs.add(key); a.greetT = b.greetT = WC.on ? 22 : 14;
          if (WC.on) {
            // a reciprocal slap, staggered down the line as pairs meet; the words wait for the first one
            if (this.frame - (h.slapF || -99) > 4) { this.sfx.smp('catch', 0.22, 1.35 + Math.random() * 0.1); h.slapF = this.frame; }
            if (!h.spoke) { h.spoke = true; this.popCenter('GOOD GAME', 'big gold'); if (h.win) this.sfx.vo('wc_win', 4); this.qaLog('handshakeFirstSlap', { frame: h.frame }); }
          }
        }
      }
      if (h.frame >= passFrames) this.finishHandshake();
    }
    this.edge = {};
  }
  finishHandshake() {
    if (this.dead || this.phase !== 'handshake') return;
    this.phase = 'result'; this.resultT = 0; this.$.pause.textContent = 'Time out';
    for (const a of this.all) { a.greetT = 0; a.set('idle'); }
    this.showResults();
  }
  showResults() {
    if (this.phase !== 'result') return;
    if (WC.on) return this.wcShowResults();
    const r = this.result, s = this.stats, wk = !!this.wkMatch, w = this.wk, n = wk ? this.wkInfo(w) : null;
    this.sfx.music('music_menu');
    if (this.pm && !this.pm.seen) return this.showPost();
    let wkLine = '';
    if (wk && w) {
      wkLine = w.done ? (w.done.champion ? 'CHAMPIONS! ' + HOMEN() + ' wins the weekend.' : w.done.why) : (n ? 'Next: ' + n.label.toLowerCase().replace(/^\w/, c => c.toUpperCase()) + ' against ' + wkTeam(n.opp).name + '.' : '');
      const sunN = w.fb.filter(x => x.day === 'sun').length;
      const vo = w.done ? (w.done.champion ? 'vo_wk_champ' : 'vo_wk_over') : (n && n.comeback ? 'vo_wk_comeback' : (w.sun && w.sun.reset && n && n.step === 4 ? 'vo_wk_reset' : (n && n.day === 'sun' && sunN === 0 ? 'vo_wk_through' : (n && n.step === 3 ? 'vo_wk_winners' : (n && n.step === 4 ? 'vo_wk_grand' : '')))));
      if (vo) { this.sfx.loadOne(vo, this.sfx.base + vo + '.mp3'); setTimeout(() => { if (this.phase === 'result' || this.phase === 'title') this.sfx.vo(vo, 4); }, 1300); }
    }
    this.$.card.innerHTML = `<h2>${r.win ? 'YOU <em>WIN</em>' : 'NICE <em>TRY</em>'}</h2><p>${esc(r.msg)}</p>${wkLine ? `<p class="fbg-wk-res">${esc(wkLine)}</p>` : ''}
      <div class="fbg-resgrid">${this.chipHTML()}<div class="fbg-res"><div><b>${this.points[0]} to ${this.points[1]}</b><span>Games</span></div><div><b>${this.score.toLocaleString()}</b><span>Score</span></div><div><b>${s.kos}</b><span>Outs you made</span></div>
      <div><b>${s.catches}</b><span>Catches</span></div><div><b>${s.backIn}</b><span>Teammates back in</span></div><div><b>${s.headshots}</b><span>Headshot calls</span></div></div></div>
      <p style="color:var(--fbg-ash)">Look: ${esc(this.look.name || '')}. Honor system, always.</p>
      <div class="fbg-row">${wk ? `<button class="fbg-btn fbg-go" type="button">${w && w.done ? 'SEE THE WEEKEND' : 'CONTINUE WEEKEND'}</button>` : '<button class="fbg-btn fbg-go" type="button">REMATCH</button><button class="fbg-btn ghost fbg-newdraw" type="button">NEW DRAW</button>'}<button class="fbg-btn ghost fbg-lineup-b" type="button">PICK A PLAYER</button>${wk && w && w.done ? '<button class="fbg-btn ghost fbg-staffb" type="button">THANK YOU, STAFF</button>' : ''}${this.full ? '<button class="fbg-btn ghost" type="button" data-d="full">Back to the page</button>' : ''}</div>`;
    this.$.card.querySelector('.fbg-go').addEventListener('click', () => { if (wk) { this.wkMatch = null; this.showBracket(); } else this.start(); });
    this.$.card.querySelector('.fbg-lineup-b').addEventListener('click', () => { this.wkMatch = null; this.resetMatch(); this.phase = 'title'; this.showTitle(); });
    { const nd = this.$.card.querySelector('.fbg-newdraw'); if (nd) nd.addEventListener('click', () => { this.wkMatch = null; this.quickDraw(); this.start(); }); }
    { const sb = this.$.card.querySelector('.fbg-staffb'); if (sb) sb.addEventListener('click', () => this.showStaffCredits(() => this.showResults())); }
    this.$.ov.hidden = false;
    this.bindChip();
    const b = this.$.card.querySelector('.fbg-go'); if (b) b.focus({ preventScroll: true });
  }
  showTitle() {
    if (this.opts.worlds) return this.wcShowBoard();   // worlds/ page (opts.worlds): the World Championships board is the home screen; Sin City never shows
    if (WC.on) this.wcExit();
    if (!this.scInit) { this.scInit = true; const sv = scLoad(); if (sv !== SC.team) this.scApply(sv); else this.scChrome(); }   // the saved Sin City team (FINAL BOSS by default)
    if (this.ftueFirst() && !this.ftueBrowse && !this.ftueReplay) return this.ftueHome('sc');   // wc-ftue: first run, one big PLAY
    this.phase = 'title'; this.wkView = false; this.$.card.classList.remove('is-wk');
    const touch = this.root.classList.contains('has-touch');
    const how = touch
      ? `<li data-n="1">Drag the left pad to move. Flick it hard to <b>dash</b>.</li>
         <li data-n="2"><b>THROW</b>. Dash 4 to 7 steps first for a <b>power shot</b>.</li>
         <li data-n="3"><b>CATCH</b> right before impact (hold to duck). <b>JUMP</b>, <b>PASS</b>.</li>`
      : `<li data-n="1"><span class="fbg-kbd">Arrows</span> or <span class="fbg-kbd">WASD</span> move. Double-tap to <b>dash</b>. <span class="fbg-kbd">Q</span> switches player.</li>
         <li data-n="2"><span class="fbg-kbd">J</span>${this.native ? ', <span class="fbg-kbd">Left click</span>' : ''} or <span class="fbg-kbd">Space</span> throws. Throw on dash steps 4 to 7 for a <b>power shot</b>.</li>
         <li data-n="3"><span class="fbg-kbd">K</span>${this.native ? ' or <span class="fbg-kbd">Right click</span>' : ''} catches or blocks right before impact (hold to duck). <span class="fbg-kbd">L</span> jumps, <span class="fbg-kbd">Shift</span> or <span class="fbg-kbd">E</span> passes.</li>`;
    const rules = [['rush', 'Rush right', 'grab only the balls on your right'], ['line', 'Clear the line', 'carry it past your attack line first'], ['catch', 'Catch = back in', 'thrower out, your next teammate returns'],
      ['head', 'No headshots', 'a standing headshot puts the thrower out'], ['clock', RULES.control + ' s control', TAC2_MAJ() + '+ on your side, held or loose. ' + (TAC2_MAJ() - 1) + ' resets it. At 0, all ' + RULES.balls + ' go over'], ['back', 'Back line only', 'leave only out the back, 10 s to return']];
    this.$.card.classList.remove('is-picker'); this.$.ov.classList.remove('picker');
    this.sfx.music('music_menu');
    const sct = wkTeam(SC.team);
    this.$.card.innerHTML = `${this.edChip()}<div class="fbg-wc-as fbg-sc-as"><span class="fbg-wc-as-l">Playing as</span><button type="button" class="fbg-wc-asb fbg-sc-asb" aria-haspopup="dialog" aria-label="Playing as ${esc(sct.name)}. Change team"><span class="fbg-sc-cr">${sct.crest}</span><b>${esc(sct.short)}</b><span aria-hidden="true">·</span><u>Change</u></button></div>
      <h2>BOSS <em>RUSH</em></h2>
      <p>Sin City style, arcade format: 8 on 8, ${RULES.balls} balls, no sting. Most games in 3 minutes wins.</p>
      <ul class="fbg-rules">${rules.map(r => `<li>${ruleIcon(r[0])}<b>${r[1]}</b><span>${r[2]}</span></li>`).join('')}</ul>
      <details class="fbg-more"><summary>How Sin City plays</summary>
        <p>Both teams start on their back line. Ro-sham-bo decides the first game: the winner rushes the 3 balls on its right, the other team the 2 on its right. After that, the 3 balls alternate every game. On GO, rush only the balls on your right as you face the other team. Leave early and you lose those balls.</p>
        <p>You are out if a live ball hits you and nobody catches it, if your throw is caught, if you cross the center line or a side line, or if you stay out the back for more than 10 seconds. A ball held in your hands can block a throw.</p>
        <p>A ball is live once it crosses the center line, and dead once it touches the floor, a wall, or another ball. A game ends when a team is out, worth 1 point. Mercy at an 8 game lead. A tie goes to a shortened 60 second overtime (the tournament plays longer), then sudden death. Play on the honor system.</p>
      </details>
      <ol class="fbg-how">${how}</ol>
      <div class="fbg-lineup"><h3>PICK YOUR PLAYER</h3><div class="fbg-pool"></div></div>
      ${this.settingsHTML()}<div class="fbg-row"><button class="fbg-btn fbg-go fbg-wkb" type="button">${(() => { const w = wkLoad(); return w && !w.done && w.fb.length && w.me === SC.team ? 'CONTINUE WEEKEND' : 'SIN CITY WEEKEND'; })()}</button><button class="fbg-btn fbg-wcb" type="button">${(() => { const t = wcLoad(); return t && !t.done && t.me.length ? 'CONTINUE WORLDS' : 'WORLD CHAMPIONS'; })()}</button><button class="fbg-btn ghost fbg-quick" type="button">Quick match</button><button class="fbg-btn ghost fbg-staffb" type="button">Thank you, Staff</button><button class="fbg-btn ghost fbg-snd" type="button">${this.sndOn() ? 'Sound on' : 'Sound off'}</button></div>
      <p class="fbg-wkp">World Champions: play as any nation at the Bangkok 2026 World Championships (Team USA by default), against real nations and the WDBF 2026 Foam and Cloth rules. Sin City Weekend: Saturday pools, then Sunday double elimination against 16 fabulous teams. Quick match: one match against a team drawn at random from all ${QUICK_POOL().length}.</p>`;
    this.renderPicker(); this.syncMenu(); this.bindEdChip('title');
    { const cb = this.$.card.querySelector('.fbg-sc-asb'); if (cb) cb.addEventListener('click', () => { this.sfx.ui('select'); this.scTeamSheet(); }); }
    // Gordon 10/26: Sin City Weekend is the default; a quick match is one tap away
    this.$.card.querySelector('.fbg-wkb').addEventListener('click', () => { this.sfx.ui('select'); this.showBracket(); });
    this.$.card.querySelector('.fbg-quick').addEventListener('click', () => { this.wkMatch = null; this.quickDraw(); this.start(); });
    this.$.card.querySelector('.fbg-wcb').addEventListener('click', () => { this.sfx.ui('select'); this.wcShowBoard(); });
    this.$.card.querySelector('.fbg-snd').addEventListener('click', () => this.toggleSound());
    this.$.card.querySelector('.fbg-staffb').addEventListener('click', () => this.showStaffCredits(() => this.showTitle()));
    this.$.ov.hidden = false;
  }
  wantPicker() {
    const p = this.opts.picker;
    if (p === false) return false;
    if (p === 'always') return true;
    return !readEd();
  }
  edName(k) { return k === 'pc' ? 'PC' : 'MOBILE'; }
  showPicker(from) {
    // the first screen: pick PC or MOBILE so the controls, HUD and quality fit the hands holding the game
    this.phase = 'title'; this.picking = true; this.pickFrom = from || null;
    const guess = readEd() || guessEdition();
    const art = (k) => assetURL(this.base, 'picker-' + k + (this.native ? '-2x' : '') + '.jpg');
    const tile = (k, sub, how) => `<button type="button" class="fbg-ed fbg-ed-${k}" data-ed="${k}" aria-describedby="fbg-ed-${k}-d"${k === guess ? ' data-guess="1"' : ''}>
        <span class="fbg-ed-art" style="background-image:url('${art(k)}')"></span>
        <span class="fbg-ed-name">${this.edName(k)}</span>
        <span class="fbg-ed-sub" id="fbg-ed-${k}-d">${sub}</span>
        <span class="fbg-ed-how">${how}</span>
        ${k === guess ? '<span class="fbg-ed-best">Best for this screen</span>' : ''}</button>`;
    this.$.card.innerHTML = `<div class="fbg-picker" role="group" aria-labelledby="fbg-pick-h">
      <h2 id="fbg-pick-h">CHOOSE YOUR <em>CONTROLS</em></h2>
      <p class="fbg-pick-p">Same Sin City match, two native builds. Pick the one that fits your hands.</p>
      <div class="fbg-eds">${tile('pc', 'Keyboard and mouse', 'Full window at your screen\'s resolution. Click to throw, right click to catch.')}${tile('mobile', 'Touch, landscape', 'Big thumb buttons, a floating pad, haptics, tuned for 60 fps on a phone.')}</div>
      <p class="fbg-pick-note">${from === 'pause' ? 'Switching ends this match.' : 'You can switch any time from the pause menu.'}</p></div>`;
    this.$.card.classList.add('is-picker'); this.$.ov.hidden = false; this.$.ov.classList.add('picker');
    const tiles = [...this.$.card.querySelectorAll('.fbg-ed')];
    tiles.forEach((b, i) => {
      b.addEventListener('click', () => this.chooseEdition(b.dataset.ed));
      b.addEventListener('focus', () => { tiles.forEach(t => t.classList.toggle('fbg-hot', t === b)); if (this._edFocus !== undefined && this._edFocus !== i) this.sfx.ui('move'); this._edFocus = i; });
      b.addEventListener('pointerenter', () => { if (!this.mobile) b.focus({ preventScroll: true }); });
      b.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); tiles[1 - i].focus({ preventScroll: true }); } });
    });
    this._edFocus = undefined;
    const g = tiles.find(t => t.dataset.guess) || tiles[0];
    try { if (this.root.getBoundingClientRect().top < (window.innerHeight || 800) && this.root.getBoundingClientRect().bottom > 0) g.focus({ preventScroll: true }); } catch (e) { }
    g.classList.add('fbg-hot');
    this.sfx.music('music_menu');
    if (this.sfx.on) this.sfx.vo('vo_choose', 2);
  }
  chooseEdition(k) {
    if (!this.picking) return;
    saveEd(k);
    // the choice is a tap or click, so this is the moment sound can start on a phone (unless the player turned it off before)
    if (readSnd() !== 'off' && !this.sfx.on) this.toggleSound(true);
    this.sfx.ui('select'); this.sfx.vo(k === 'pc' ? 'vo_pc' : 'vo_mobile', 3);
    this.$.card.querySelectorAll('.fbg-ed').forEach(b => b.classList.toggle('picked', b.dataset.ed === k));
    if (k !== this.edition) {
      // the other edition is its own native build: go there (its play page skips the picker because the choice is saved)
      this.picking = false;
      const url = this.edUrls[k];
      setTimeout(() => { try { window.location.href = url; } catch (e) { } }, this.rm ? 150 : 900);
      return;
    }
    setTimeout(() => {
      this.picking = false; this.$.card.classList.remove('is-picker'); this.$.ov.classList.remove('picker');
      if (this.pickFrom === 'pause') this.pause('menu'); else this.showTitle();
      this.checkRotate();
    }, this.rm ? 60 : 420);
  }
  edChip() {
    if (this.opts.worlds) return '';   // the worlds/ page links nowhere else
    const other = this.edition === 'pc' ? 'mobile' : 'pc';
    return `<p class="fbg-edchip"><b>${this.edName(this.edition)} EDITION</b><button type="button" class="fbg-edsw" data-other="${other}">Switch to ${this.edName(other) === 'PC' ? 'PC' : 'Mobile'}</button></p>`;
  }
  bindEdChip(from) {
    const b = this.$.card.querySelector('.fbg-edsw'); if (!b) return;
    b.addEventListener('click', () => { this.sfx.ui('back'); this.showPicker(from); });
  }
  haptic(p) {
    // short, guarded vibration on Mobile only (Android Chrome; iOS Safari ignores it); never with reduced motion
    if (!this.mobile || this.rm || !navigator.vibrate) return;
    try { navigator.vibrate(p); } catch (e) { }
  }
  checkRotate() {
    // landscape first: in portrait, a phone gets a turn-it-sideways card over the match (with a play-tall escape)
    const el = this.root.querySelector('.fbg-rotate'); if (!el) return;
    const portrait = this.mobile && (window.innerHeight || 0) > (window.innerWidth || 0) * 1.05;
    const inMatch = this.phase !== 'title' && this.phase !== 'result' && !this.picking;
    const show = portrait && inMatch && !this.tallOK && !this.ftueOn();   // wc-ftue: no forced rotate in the first match; a gentle tip comes later
    if (el.hidden === !show) return;
    el.hidden = !show;
    if (show && this.phase === 'play' && !this.paused) this.pause(true);
  }
  renderPicker() {
    const pool = this.$.card.querySelector('.fbg-pool'); if (!pool) return;
    pool.innerHTML = scHomeDefs(SC.team).map(r => { const nm = r.label || r.key; const sub = r.open ? (r.label === 'YOU' ? 'open slot' : '#' + r.num + ' new') : (r.key === 'FIORE' && scFB() ? '#1 coach' : (r.scCaptain ? '#' + r.num + ' captain' : '#' + r.num)); return `<button class="fbg-pick${nm.length > 9 ? ' long' : ''}${r.open ? ' open' : ''}" type="button" aria-pressed="${r.key === this.controlKey}" data-k="${r.key}">${esc(nm)}<small>${sub}${r.key === this.controlKey ? ' you' : ''}</small></button>`; }).join('');
    this.renderYouEditor();
    pool.querySelectorAll('.fbg-pick').forEach(b => b.addEventListener('click', () => {
      this.controlKey = b.dataset.k; this.user = this.teams[0].find(a => a.key === this.controlKey); this.renderPicker();
      const nb = pool.querySelector(`[data-k="${CSS.escape(this.controlKey)}"]`); if (nb) nb.focus();
    }));
  }

  renderYouEditor() {
    const box = this.$.card.querySelector('.fbg-lineup'); if (!box) return;
    let ed = box.querySelector('.fbg-youed');
    if (this.controlKey !== 'YOU') { if (ed) ed.remove(); return; }
    const d = youDef(); if (!d) return;
    if (!ed) {
      ed = document.createElement('div'); ed.className = 'fbg-youed';
      ed.innerHTML = `<p class="fbg-youp">Put yourself on the court.</p>
        <label>Name on your back <input class="fbg-yn" maxlength="11" autocomplete="off" spellcheck="false" placeholder="YOUR NAME"></label>
        <label>Number <input class="fbg-yno" inputmode="numeric" maxlength="2" placeholder="?"></label>
        <div class="fbg-skins" role="group" aria-label="Skin tone">${YOU_SKINS.map((c, i) => `<button type="button" class="fbg-sk" data-c="${c}" style="background:${c}" aria-label="Skin tone ${i + 1}"></button>`).join('')}</div>
        <p class="fbg-ymsg" aria-live="polite"></p>`;
      box.appendChild(ed);
      const yn = ed.querySelector('.fbg-yn'), yno = ed.querySelector('.fbg-yno'), msg = ed.querySelector('.fbg-ymsg');
      yn.addEventListener('input', () => { const v = cleanYouName(yn.value); d.label = v || 'YOU'; this.applyYou(); });
      yno.addEventListener('input', () => {
        const raw = yno.value.replace(/\D/g, '').slice(0, 2); yno.value = raw;
        if (!raw) { d.num = '?'; msg.textContent = ''; }
        else if (TAKEN_NUMS.has(String(+raw))) { msg.textContent = '#' + (+raw) + ' is taken on this team. Try another.'; return; }
        else { d.num = String(+raw); msg.textContent = ''; }
        this.applyYou();
      });
      ed.querySelectorAll('.fbg-sk').forEach(b => b.addEventListener('click', () => { d.skin = b.dataset.c; this.applyYou(); }));
    }
    ed.querySelector('.fbg-yn').value = d.label === 'YOU' ? '' : d.label;
    ed.querySelector('.fbg-yno').value = d.num === '?' ? '' : d.num;
    ed.querySelectorAll('.fbg-sk').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === d.skin)));
  }
  applyYou() {
    const d = youDef(); saveYou();
    const a = this.teams[0].find(x => x.key === 'YOU');
    if (a) { a.name = d.label; a.num = d.num; a.look.skin = d.skin; a.drawKit(this.kit || kitFrom(DEFAULT_LOOK.colors)); const e = a.expr; a.expr = ''; a.setExpr(e || 'neutral'); }
    const pool = this.$.card.querySelector('.fbg-pool'); const btn = pool && pool.querySelector('[data-k="YOU"]');
    if (btn) { const nm = d.label; btn.firstChild.textContent = nm; btn.querySelector('small').textContent = (d.label === 'YOU' ? 'open slot' : '#' + d.num + ' new') + (this.controlKey === 'YOU' ? ' you' : ''); btn.classList.toggle('long', nm.length > 9); }
    this.$.card.querySelectorAll('.fbg-sk').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.c === d.skin)));
  }

  // ------------------------------------------------ main tick
  tick() {
    this.frame++;
    if (WC.on && this.wcChantOn && (this.phase !== 'play' || this.paused)) { this.wcChantOn = false; this.sfx.wcChant(false); }   // the chant bed only plays in play
    if (this.paused) { this.timeoutTick(); this.edge = {}; return; }
    this.updateFX(); this.staffTick();
    switch (this.phase) {
      case 'title': this.attract(); return;
      case 'intro':
        this.introT++;
        for (const a of this.all) if (a.active) this.animate(a);
        if (this.introT === 2 && this.staffFinal()) this.staffWalkout();
        if (this.introT === 112 && !this.staffWalkEl) { if (WC.on) this.popBrush('BANGKOK 2026', WC_DIVS[WC.div].name + ' · WDBF RULES', '', 0.5, 1.2); else this.popBrush('ALL HEART!', 'Sin City style, no sting', '', 0.5, 1.2); }
        if (this.introT >= 150 && !(WC.on && WCF.hold())) { this.$.vs.hidden = true; this.startBrief(); }   // wc-facts: an open fact card holds the walkout a little
        this.edge = {}; return;
      case 'brief': this.briefTick(); return;
      case 'rps': this.rpsTick(); return;
      case 'lineup': this.lineupTick(); return;
      case 'gameover': this.gameOverTick(); return;
      case 'ot-wait': for (const a of this.all) if (a.active) { this.control(a, NOI); this.physics(a); this.animate(a); } for (const b of this.balls) this.updateBall(b); this.edge = {}; return;
      case 'handshake': this.handshakeTick(); return;
      case 'fact': this.factTick(); return;
      case 'result':
        this.resultT++;
        if (this.wcCheerT > 0) this.wcCheerT--;
        for (const a of this.all) if (a.active) { const hop = this.wcCheerT > 0 && a.team === 0 && (this.frame + a.num.length * 17) % 46 === 0; this.control(a, hop ? Object.assign({}, NOI, { jump: true }) : NOI); this.physics(a); this.animate(a); if (this.wcCheerT > 0 && a.team === 0) a.setExpr('happy'); }
        for (const b of this.balls) this.updateBall(b);
        this.edge = {}; return;
    }
    if (this.hitstop > 0) { this.hitstop--; for (const a of this.all) if (a.shake > 0) a.shake--; return; }
    // world frames: they stop during hit-stop, so catch windows and AI reaction timing never expire while the world is frozen
    this.wf = (this.wf || 0) + 1;
    const ui = this.ftueInput(this.userIntent());
    if (ui.sw) this.switchUser(true);
    if (ui.call) this.tac2CallPress();
    this.tac2Tick();
    this.assignClaims();
    this.coachTick(0); this.coachTick(1);
    for (const a of this.all) {
      if (!a.active) continue;
      const it = (a === this.user && a.role === 'in' && !this.simAll) ? ui : this.lineSense(a, this.aiIntent(a));   // simAll: the controlled slot is AI too, so it never sits on a ball (wc-stall)
      if (a.state === 'teeter') { a.st++; this.teeterTick(a, it); this.physics(a); this.animate(a); continue; }
      this.control(a, it);
      this.physics(a);
      this.animate(a);
    }
    for (const b of this.balls) this.updateBall(b);
    this.ballHits();
    this.rules();
    this.abTick();
  }
  attract() {
    for (const a of this.all) if (a.active) { a.tgt = a.role === 'in' ? this.poseReady(a) : this.poseIdle(a); this.blend(a, 0.2); this.place(a); }
    for (const b of this.balls) { if (b.state === 'rest' && b.rushTeam < 0) { b.z = -3.6 + b.id * 1.8; } this.placeBallMesh(b); }
  }
  gameOverTick() {
    this.gameEndT++;
    for (const a of this.all) if (a.active) { this.control(a, NOI); this.physics(a); this.animate(a); }
    for (const b of this.balls) this.updateBall(b);
    this.edge = {};
    if (WC.on && this.gameEndT === 110) return this.wcAfterSet();   // v2 (critique L2)
    if (this.gameEndT === 150) {
      const lead = Math.abs(this.points[0] - this.points[1]);
      if (this.ot || this.sudden) return this.endMatch({ win: this.lastGameWinner === 0, msg: this.lastGameWinner === 0 ? 'Overtime goes to ' + HOMEN() + '.' : 'Overtime goes to ' + this.opp.name + '.' });
      if (lead >= RULES.mercy) return this.endMatch({ win: this.points[0] > this.points[1], msg: `Mercy rule at ${this.points[0]} to ${this.points[1]}.` });
      this.setupGame(); this.startBrief();
    }
  }

  // ------------------------------------------------ AI
  assignClaims() {
    const live = [this.liveCount(0), this.liveCount(1)];
    const rushLim = WC.on && this.rushT < 100 ? (WC.fmt === 'foam' ? [WC_AI.foamRush.n, WC_AI.foamRush.n] : [this.wcMixOf(0).rush, this.wcMixOf(1).rush]) : null, rc = [0, 0];   // World Champions: a 2-rusher mix sends 2, the third ball waits
    if (rushLim) for (const b of this.balls) if (b.state === 'rest' && b.claim) rc[b.claim.team]++;
    for (const b of this.balls) {
      let team = -1;
      if (b.state === 'rest' && this.rushT < RULES.rushF) { team = b.rushTeam; if (team === -2) { let bd2 = 1e9; for (const a of this.all) if (a.active && a.role === 'in' && !a.held) { const d = Math.hypot(a.x - b.x, a.z - b.z) - 2.4 * ((a.rt || FB_BASE).foot - 0.6); if (d < bd2) { bd2 = d; team = a.team; } } if (team === -2) team = -1; } }
      else if (b.state === 'loose' && Math.abs(b.z) < HZ + 0.25 && this.clothNZ() && Math.abs(b.x) < WC.R.neutral - 0.05) {
        // Cloth 18.2 + CLOTH-STUDY.md #11: a ball in the neutral zone is the nearer side's; it walks in after a 1.5 to 3 s look
        if (!b.restF) b.nzLook = null; else if (b.nzLook == null) b.nzLook = WC_AI.nzLook[0] + Math.random() * WC_AI.nzLook[1];
        team = b.restF && b.restF >= b.nzLook ? this.nzCloser(b) : -1;
      }
      else if (b.state === 'loose' && Math.abs(b.z) < HZ + 0.25 && Math.abs(b.x) > 0.25) team = b.x < 0 ? 0 : 1;
      if (team < 0) { b.claim = null; continue; }
      if (Math.abs(b.x) > HX - 0.1 && live[team] <= 1) { b.claim = null; continue; }
      const c = b.claim;
      const two = b.state === 'loose' && this.twoOK(team);   // TWO BALLS: a holder may go get a second only while the side has more balls than live players
      const ok = (a) => a && a.team === team && a.role === 'in' && (!a.held || (two && !a.held2)) && (a !== this.user || this.simAll) && !a.locked() && a.oob === 0 || (a && a.oob > 0 && a.ai.claimBall === b);
      if (ok(c) && c.ai.claimBall === b) continue;
      if (rushLim && b.state === 'rest') { if (rc[team] >= Math.min(3, rushLim[team])) { if (c && c.ai.claimBall === b) c.ai.claimBall = null; b.claim = null; continue; } rc[team]++; }
      let best = null, bd = 1e9;
      for (const a of this.teams[team]) {
        if (!ok(a) || (a.ai.claimBall && a.ai.claimBall !== b && a.ai.claimBall.claim === a)) continue;
        const d = Math.hypot(a.x - b.x, a.z - b.z) + (a.held ? TWO.claimPen : 0) - (b.state === 'rest' && this.rushT < RULES.rushF ? 2.4 * ((a.rt || FB_BASE).foot - 0.6) + (wcRole(a) === 'RUSHER' ? 3 : 0) : 0); if (d < bd) { bd = d; best = a; }   // TAC2 speed split: quick feet run the rush
      }
      if (c && c.ai.claimBall === b) c.ai.claimBall = null;
      b.claim = best; if (best) best.ai.claimBall = b;
    }
    for (const a of this.all) if (a.ai.claimBall && a.ai.claimBall.claim !== a) a.ai.claimBall = null;
  }
  seek(a, it, tx, tz, run) {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz) || 1;
    if (d < 0.12) return it;
    it.mx = dx / d; it.mz = dz / d;
    if (run && d > 2.5 && Math.abs(dx) > Math.abs(dz) * 1.2) { it.holdRun = true; if (a.state !== 'run') it.dash = Math.sign(dx); }
    return it;
  }
  incomingFor(a) {
    let best = null, bt = 1e9;
    for (const b of this.balls) {
      if (b.state !== 'flight' || b.team === a.team || b.type === 'pass' || !b.live && b.x * b.fromSide > 0 && Math.abs(b.x) > 2) continue;
      const rx = a.x - b.x, rz = a.z - b.z; const sp2 = b.vx * b.vx + b.vz * b.vz; if (sp2 < 1) continue;
      const t = (rx * b.vx + rz * b.vz) / sp2; if (t < 0 || t > 1.4) continue;
      const px = b.x + b.vx * t - a.x, pz = b.z + b.vz * t - a.z; if (Math.hypot(px, pz) > 0.9) continue;
      if (t < bt) { bt = t; best = b; }
    }
    return best;
  }
  aiIntent(a) {
    const it = Object.assign({}, NOI);
    // Phase 1 fix (aware reaction >= 85%): an aware player whose catch moment arrives while finishing a throw, a landing or a catch
    // recovery cancels that tail and reacts; a catch cooldown never swallows a throw the player has seen
    { const R = a.ai.react; if (a.role === 'in' && R && R.aware && R.kind === 'catch' && R.B.state === 'flight' && a.ai.press > (this.wf || 0)) { const sp = Math.hypot(R.B.vx, R.B.vz) || 1; if (Math.hypot(R.B.x - a.x, R.B.z - a.z) < Math.max(1.2, sp * 0.14)) a.ai.press = this.wf || 0; } }   // the ball came early (a curve, a speed-up): catch now
    if (a.role === 'in' && a.ai.press >= 0 && (this.wf || 0) >= a.ai.press && a.ai.react && a.ai.react.aware && a.ai.react.B.state === 'flight') {
      if (a.state === 'recover' || a.state === 'prec' || a.state === 'land' || a.state === 'walkin' || a.state === 'pump' || (a.state === 'catch' && a.st > 6) || (a.state === 'block' && a.st > 6) || (a.state === 'bobble' && a.st > 10)) a.set('idle');
      a.catchCool = 0;
    }
    if (a.role !== 'in' || a.locked()) return it;
    const ai = a.ai; ai.t++;
    if (ai.press >= 0 && (this.wf || 0) >= ai.press && a.catchCool === 0 && a.state !== 'air') { it.catch = true; ai.press = -1; if (ai.react && ai.react.kind === 'duck') it.catchHeld = true; }
    if (this.reactIntent(a, it)) return it;
    if (a.held && !a.held2 && ai.claimBall && !(ai.plan && (ai.plan.k === 'sync' || ai.plan.k === 'throw' || ai.plan.k === 'pass')) && a.oob === 0 && a.held.cleared) { const b = ai.claimBall; return this.seek(a, it, b.x, b.z, false); }   // TWO BALLS: walk over for the off-hand ball
    if (a.onBack && this.wcResetWatch && Math.abs(a.x) > HX - 0.6) return this.seek(a, it, a.side * (HX - 1.0), a.z, false);   // Cloth 9.10.2: after a reset, step fully into the court first
    if (a.held) return this.aiWithBall(a, it);
    if (ai.claimBall) { const b = ai.claimBall; const tx = b.state === 'rest' ? b.x + a.side * 0.35 : b.x; if (WC.on && b.state !== 'rest') { this.seek(a, it, tx, b.z, false); it.mx *= WC_AI.retrieve; it.mz *= WC_AI.retrieve; return it; } return this.seek(a, it, tx, b.z, true); }   // one player walks to a free ball (5.6)
    { const pm = this.postMove(a, it); if (pm) return pm; }
    if (this.phase === 'play' && this.rushT < RULES.rushF && !a.held && a.oob === 0) {
      if (WC.on && WC.fmt === 'foam') { if (a.ai.rushWalk == null || this.rushT < 2) a.ai.rushWalk = WC_AI.foamRush.walk[0] + Math.random() * WC_AI.foamRush.walk[1]; this.seek(a, it, a.side * a.ai.rushWalk, a.z, false); it.mx *= 0.5; it.mz *= 0.5; return it; }   // Foam: the 4 who do not sprint walk up to 3 to 4 m
      if (WC.on) { const rl = wcRole(a); if (rl === 'RUSHER' || (rl === 'POWER ARM' && this.wcMixOf(a.team).rush >= 4)) return this.seek(a, it, a.side * 4.5, a.z, true); this.seek(a, it, a.side * Math.min(HX - 0.45, WC_AI.rushStep), a.z, false); it.mx *= 0.45; it.mz *= 0.45; return it; }   // RUSHERs (and a 4-rush mix's POWER ARM) go up; the rest crouch-step
      return this.seek(a, it, a.side * (HX - 0.45), a.z, false);
    }
    if (a.oob > 0) return this.seek(a, it, a.side * (HX - 0.8), Math.max(-3.5, Math.min(3.5, a.z)), false);
    // formation: drift around home, back off when the other side holds more balls
    const foeHeld = this.balls.filter(b => b.holder && b.holder.team !== a.team).length;
    const h = ai.home || [a.side * 5, 0];
    if (!ai.wander || ai.t % 100 === 0) ai.wander = [h[0] + (Math.random() - 0.5) * 2.2, Math.max(-(HZ - 0.6), Math.min(HZ - 0.6, h[1] + (Math.random() - 0.5) * 2.4))];
    let tx = ai.wander[0], tz = ai.wander[1];
    if (WC.on && ai.wcHome) { if (ai.t % 100 === 1) ai.wdz = (Math.random() - 0.5) * 0.8; tx = ai.wcHome[0]; tz = Math.max(-(HZ - 0.6), Math.min(HZ - 0.6, ai.wcHome[1] + (ai.wdz || 0))); }   // drift sideways only
    if (foeHeld >= 3) tx = a.side * Math.max(Math.abs(tx), 6.2);
    if (!WC.on) tx = a.side * Math.max(Math.abs(tx), 6.8);   // Sin City: non-holders wait deep too (TARGETING.md 5.3, 5.5)
    const d = Math.hypot(tx - a.x, tz - a.z);
    if (d > 0.4) { it.mx = (tx - a.x) / d * 0.6; it.mz = (tz - a.z) / d * 0.6; }
    return it;
  }
  lineSense(a, it) {
    // a soft boundary near the side lines and the center line; sharp players see it from farther, and misjudging is rare and rolled once per approach
    if (a.role !== 'in' || this.rushT < RULES.rushF) return it;
    const r = a.rt || FB_BASE, m = 0.45 + 1.1 * r.aware * (this.momLift ? 1 + this.momLift(a) : 1);
    const own = a.x * a.side + this.clothNZ(), zr = HZ - Math.abs(a.z), near = own < m || zr < m;
    if (near && !a.ai.nearLine) { a.ai.nearLine = true; a.ai.lineMiss = Math.random() < 0.12 * Math.pow(1 - r.aware, 1.5); if (a.ai.lineMiss) this.awStat('lineMiss'); }
    else if (!near) a.ai.nearLine = false;
    if (a.ai.lineMiss) return it;
    if (own < m && it.mx * a.side < 0) it.mx *= Math.max(0, own / m) - 0.25;
    if (zr < m && it.mz * Math.sign(a.z) > 0) it.mz *= Math.max(0, zr / m) - 0.25;
    return it;
  }
  startTeeter(a, kind, out, speed) {
    // toe the line: arms wheel, lean back; recover or carry over (out)
    a.set('teeter'); a.vx = a.vz = 0; a.tee = { kind, out, speed, f: 0, saved: false };
    const r = a.rt || FB_BASE;
    a.tee.fall = this.aiPlays(a) ? (this.ruleRandom ? this.ruleRandom() : Math.random()) < Math.min(0.9, Math.max(0, (speed - 1.6) / 4.5)) * (1 - r.foot) * 0.9 : null;
    this.awStat('teeter'); this.lineFlash = 30;
  }
  teeterTick(a, it) {
    const T = a.tee; T.f++;
    if (a === this.user && !this.simAll) {
      // forgiveness: let go of the push (or reverse) during the teeter and you stay in
      const push = T.kind === 'center' ? it.mx * -a.side : it.mz * T.out;
      if (push < 0.2) T.saved = true;
      if (T.saved && T.f >= 6) return this.endTeeter(a, false);
      if (T.f >= 20) return this.endTeeter(a, !T.saved);
      return;
    }
    if (T.f >= 18) this.endTeeter(a, !!T.fall);
  }
  endTeeter(a, fall) {
    const T = a.tee; a.tee = null;
    if (!fall) {
      a.set('idle'); if (T.kind === 'center') a.x -= -a.side * 0.25; else a.z -= T.out * 0.25;
      this.awStat('teeterSaved'); this.ringFx(a, a.team === 0 ? '#ffc83d' : OPPC.sig);
      if (a === this.user || Math.random() < 0.4) this.sfx.ooh();
      return;
    }
    this.awStat('teeterFell');
    if (T.kind === 'center') { const nz = this.clothNZ(); a.x = a.side * (-0.35 - nz); this.eliminate(a, 'line'); if (nz) this.clothLineCall(a); else if (a === this.user) this.popCenter('CENTER LINE: OUT', 'big red', 0.36); }
    else { a.z = T.out * (HZ + 0.35); this.eliminate(a, 'side'); if (a === this.user) this.popCenter('SIDE LINE: OUT', 'big red', 0.36); }
  }
  wings(t, except) {
    // far-left and far-right players as the team faces the other team (FINAL BOSS faces +x, so its left is -z)
    const L = t === 0 ? -1 : 1, ps = this.inPlayers(t).filter(m => m !== except && m.oob === 0 && !LOCKED.has(m.state));
    if (!ps.length) return { left: null, right: null };
    const s = ps.slice().sort((p, q) => q.z * L - p.z * L); return { left: s[0], right: s[s.length - 1] };
  }
  coachSay(label) {
    // COACH FIORE's bench card: the FINAL BOSS plan as a one or two word game label (labels, not quotes), at most every few seconds
    if (!this.$.coach || this.frame < (this.coachNext || 0) || this.coachLast === label) return;
    if (this.wcRushQuiet()) { clearTimeout(this.wcCoachTO); this.wcCoachTO = setTimeout(() => this.coachSay(label), Math.max(0, (66 - this.rushT) / 60 * 1000) + 800); return; }   // World Champions: the playbook call waits until 0.8 s after the rush banner
    this.coachLast = label; this.coachNext = this.frame + 240;
    this.$.coachB.textContent = label; const el = this.$.coach; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(this.coachTO); this.coachTO = setTimeout(() => el.classList.remove('on'), 2600);
    this.qaLog('coach', { label });
  }
  scTactic() { return WC.on || scFB() ? TACTICS.finalboss : Object.assign({}, TACTICS.finalboss, (wkTeam(SC.team) || {}).w || {}); }   // a picked weekend team plays its own style
  fbTeam() { return WC.on ? 0 : (scFB() ? 0 : (this.opp && this.opp.id === 'finalboss' ? 1 : -1)); }
  smartTactic(t = 0) {
    // FINAL BOSS is the best-coached team: it reads the ball count, the clock, the score and how the other team plays
    const o = this.tactic[1 - t], foes = this.inPlayers(1 - t), aw = foes.length ? foes.reduce((s, f) => s + (f.rt || FB_BASE).aware, 0) / foes.length : 0.6;
    const behind = this.points[t] < this.points[1 - t], late = !this.ot && this.clock < 60;
    return Object.assign({}, TACTICS.finalboss, {
      patience: Math.max(0.05, 0.12 + 0.3 * (1 - o.patience) - (behind && late ? 0.2 : 0)),   // wait out an aggressive team a little; press when behind late
      fake: Math.min(0.9, aw),                                                          // fakes only bait players who watch
      push: 0.8, flank: 0.6, calls: 0.5, lastBall: this.liveCount(t) <= 2 ? 0.4 : 0.9,
    });
  }
  coachTick(t) {
    // the coach above the players: one plan per possession, by team style
    if (WC.on) return this.wcCoach(t);
    if (this.rushT < RULES.rushF || this.phase !== 'play') return;
    const C = this.coach[t], T = this.tactic[t];
    const holders = this.inPlayers(t).filter(a => a.held && a.held.cleared && a.oob === 0), n = holders.length;
    if (n !== C.n) {
      if (t === this.fbTeam()) this.tactic[t] = this.smartTactic(t);   // FINAL BOSS is the best-coached team, on either side
      if ((C.n || 0) === 0 && n >= 1) { C.patient = Math.random() < T.patience; C.lastHold = Math.random() < T.lastBall; C.flankLeft = Math.random() < T.flank ? 2 : 0; C.callAt = Math.random() < T.calls ? this.frame + 40 + ((Math.random() * 70) | 0) : 0; if (n === 1) this.awStat('oneBallPoss' + t); }
      if (n === 1 && (C.n || 0) > 1) this.awStat('oneBallPoss' + t);
      C.n = n; if (n === 0) C.flankLeft = 0;
      const ai = holders.filter(a => this.aiPlays(a) && (!a.ai.plan || a.ai.plan.k !== 'sync'));
      if (t === 0 && ai.length >= 2 && !C.plan && this.ninaCall(t, ai)) { /* Coach Nina's play is on (DELAY, SMALL X, WIDE X) */ }
      else if (n >= 3 && ai.length >= 2 && !C.plan && Math.random() < T.push) {
        const mode = Math.random() < T.fake ? 'fake' : 'multi';
        C.plan = { k: 'push', mode, members: ai.slice(0, n >= 4 && ai.length >= 3 ? Math.min(3, ai.length - 1) : 3), t0: this.frame }; if (n >= 4) this.awStat('tac_reserve'); this.awStat('plan_push_' + mode); if (t === 0) this.coachSay(mode === 'fake' ? 'PUMP FAKE' : 'PUSH');
        for (const m of C.plan.members) { m.ai.plan = { k: 'coach' }; m.ai.t = 0; }
      } else if (n >= 1 && C.patient && this.ctlTeam !== t) { this.awStat('plan_patience'); if (t === 0) this.coachSay('HOLD'); }
      else if (n === 1 && C.lastHold && t === 0) this.coachSay('LAST BALL: KEEP IT');
    }
    if (C.plan && C.plan.k === 'push') this.pushTick(t, C);
    // calls: a wing yells for the ball; the holder passes there (for the player, it is a suggestion to follow with PASS)
    if (C.callAt && this.frame >= C.callAt && n >= 1) {
      C.callAt = 0; const h = holders[(Math.random() * n) | 0], W = this.wings(t, h);
      const side = !W.left ? 'right' : !W.right ? 'left' : (Math.abs(W.left.z - h.z) > Math.abs(W.right.z - h.z) ? 'left' : 'right'), caller = W[side];
      if (caller && !caller.held && Math.abs(caller.z - h.z) > 1.5) {
        this.awStat('plan_call'); this.sfx.smp('ball_' + side + '_' + (1 + ((Math.random() * 3) | 0)), 0.85); this.qaLog('call', { side, team: t });
        this.pop(caller, 'BALL ' + side.toUpperCase() + '!', 'small ' + (t === 0 ? 'gold sh0' : 'lime sh1'));
        if (h === this.user && !this.simAll) this.callSuggest = { to: caller, until: this.frame + 150 };
        else if (this.aiPlays(h) && (!h.ai.plan || h.ai.plan.k !== 'coach')) { h.ai.plan = { k: 'pass', to: caller }; h.ai.t = 0; h.ai.delay = 6; }
      }
    }
  }
  pushTick(t, C) {
    // coordinated push: the holders walk up to the attack line together, then fake-and-throw or fire together
    const P = C.plan, M = P.members.filter(m => m.role === 'in' && m.held && m.held.cleared && m.oob === 0);
    if (M.length < 2 || this.frame - P.t0 > 200) { for (const m of M) if (m.ai.plan && m.ai.plan.k === 'coach') m.ai.plan = null; C.plan = null; return; }
    const ready = M.every(m => Math.abs(m.x - m.side * (ATK + 0.7)) < 0.45) || this.frame - P.t0 > 80 || (this.ctlTeam === t && this.ctlT > RULES.control - 4);
    if (!ready) return;
    C.plan = null;
    const foes = this.inPlayers(1 - t).filter(f => f.oob === 0); if (!foes.length) return;
    if (P.mode === 'fake') {
      const shooter = M.slice().sort((a, b) => (b.rt || FB_BASE).acc - (a.rt || FB_BASE).acc)[0];
      let baited = [];
      for (const m of M) {
        if (m === shooter) continue;
        // pump fake: a windup that stops short; an aware defender who is watching commits early
        m.ai.plan = null; m.set('pump'); this.awStat('fakes'); this.qaLog('fake', { team: t });
        const f = foes[(Math.random() * foes.length) | 0]; m.yaw = Math.atan2(f.x - m.x, f.z - m.z);
        if (this.aiPlays(f) && this.viewOf(f, m.x, m.z) === 1 && Math.random() < 0.85 * (f.rt || FB_BASE).aware * (1 + this.abil('fakeBait', t)) && !f.locked()) {
          const chest = Math.random() < 0.5; f.ai.react = { fake: true, B: { state: 'flight' }, aware: true, kind: chest ? 'catch' : 'dodge', at: (this.wf || 0) + 1, impactF: (this.wf || 0) + 16 };
          if (chest) f.ai.press = (this.wf || 0) + 6; baited.push(f); this.awStat('fakeBaited'); this.pop(f, '!', 'tiny ' + (f.team === 0 ? 'gold sh0' : 'lime sh1'));
        }
      }
      shooter.syncTarget = baited.length ? baited[0] : null; shooter.ai.plan = { k: 'throw' }; shooter.ai.t = 0; shooter.ai.delay = 9; shooter.fakeShot = !!baited.length; this.abOnFake(t, shooter);
    } else {
      const target = this.pickTarget(M[0], null); if (!target) return;
      this.tac2Count(t, M, target); return;
      
    }
  }
  trySync(a) {
    // "Two balls beat any dodger": sometimes a holder calls "Three!" and a teammate releases with them at one target
    const team = a.team; this.syncCool = this.syncCool || [0, 0];
    if (this.frame < this.syncCool[team]) return false;
    const st = team === 1 ? (this.opp.wk && this.opp.id !== 'glitches' ? this.opp.wk.sync : (OPP_STYLES[this.oppStyle] || OPP_STYLES.glitches).sync) : 0.2;
    if (Math.random() > st * 0.35) { this.syncCool[team] = this.frame + 30; return false; }
    const mate = this.inPlayers(team).find(m => m !== a && this.aiPlays(m) && m.held && m.held.cleared && m.oob === 0 && (!m.ai.plan || m.ai.plan.k === 'throw'));
    if (!mate || a.oob > 0) return false;
    const target = this.pickTarget(a, null); if (!target) return false;
    if (team === 1 && this.abMulti(a, target)) { this.syncCool[team] = this.frame + 360; return true; }
    this.tac2Count(team, [a, mate], target); mate.ai.t = 0;
    this.syncCool[team] = this.frame + 360;
    return true;
  }
  aiWithBall(a, it) {
    const b = a.held, ai = a.ai;
    if (ai.plan && ai.plan.k === 'cover') { const cv = this.tac2CoverIt(a, it); if (cv) return cv; }
    if (ai.plan && ai.plan.k === 'pumpAt') { if (this.frame >= ai.plan.at) { ai.plan = null; if (!a.locked()) { a.set('pump'); this.awStat('ninaPumpCover'); } } return it; }
    if (a.oob > 0) return this.seek(a, it, a.side * (HX - 0.9), Math.max(-3, Math.min(3, a.z)), false);
    { const nr = this.ninaHold(a, it); if (nr) return nr; }
    if (!b.cleared) return this.seek(a, it, a.side * (ATK + 1.2), Math.max(-(HZ - 0.7), Math.min(HZ - 0.7, a.z)), false);
    if (WC.on) { const w = this.wcHold(a, it); if (w) return w; }
    const pressure = this.ctlTeam === a.team ? this.ctlT : 0;
    const foeHeld = this.balls.filter(x => x.holder && x.holder.team !== a.team).length;
    if (ai.plan == null && this.liveCount(a.team) === 1 && foeHeld > 0 && pressure < RULES.control * 0.5) { ai.plan = { k: 'bait' }; ai.t = 0; ai.delay = 0; }
    if (ai.plan == null && this.trySync(a)) ai.t = 0;
    if (ai.plan == null) {
      const C = this.coach[a.team], T = this.tactic[a.team], mine = this.balls.filter(x => x.holder && x.holder.team === a.team).length;
      const forced = this.ctlTeam === a.team || (!WC.on && this.liveCount(a.team) <= 2) || (this.clock < 20 && !this.ot) || foeHeld === 0 && mine >= 3;
      if (!forced && mine === 1 && C.lastHold && foeHeld > 0) { ai.plan = { k: 'hold', until: ai.t + 45 }; this.awStat('plan_lastHold'); }
      else if (!forced && C.patient && mine < 3) { ai.plan = { k: 'hold', until: ai.t + 45 }; }
      else if (C.flankLeft > 0 && mine <= 2) {
        // the first two balls go to the wings
        const W = this.wings(a.team, a), wing = (W.left && !W.left.held && Math.abs(W.left.z - a.z) > 2) ? W.left : (W.right && !W.right.held && Math.abs(W.right.z - a.z) > 2 ? W.right : null);
        C.flankLeft--; if (wing && wing !== this.user) { ai.plan = { k: 'pass', to: wing }; ai.delay = 4; ai.t = 0; this.awStat('plan_flank'); if (a.team === 0) this.coachSay('FLANK'); }
      }
      if (ai.plan) ai.t = 0;
    }
    if (ai.plan && ai.plan.k === 'hold') {
      // patience and the last ball: hold, reposition, block if they throw; re-decide every so often
      if (ai.t > ai.plan.until) { ai.plan = null; return it; }
      if (!WC.on && this.bigWalk(a, it, 5.2)) return it;   // Sin City: a big thrower uses the hold to walk up
      const h = ai.home || [a.side * 5.5, 0]; const tx = a.side * Math.max(5.2, Math.abs(h[0])), tz = h[1]; const d = Math.hypot(tx - a.x, tz - a.z); if (d > 0.5) { it.mx = (tx - a.x) / d * 0.6; it.mz = (tz - a.z) / d * 0.6; }
      return it;
    }
    if (ai.plan && ai.plan.k === 'coach') { const tx = a.side * (ATK + 0.7); if (Math.abs(tx - a.x) > 0.3) it.mx = Math.sign(tx - a.x) * 0.8; return it; }
    if (ai.plan && ai.plan.k === 'pass' && ai.plan.to) { if (ai.t < (ai.delay || 0)) return it; const to = ai.plan.to; ai.plan = null; if (to.role === 'in' && !to.held && to.oob === 0) { a.passTarget = to; it.pass = true; } return it; }
    if (ai.plan == null) {
      ai.delay = pressure > RULES.control * 0.55 ? 6 + ((Math.random() * 10) | 0) : 22 + ((Math.random() * 55) | 0);
      const r = Math.random();
      const powerP = a.team === 1 ? (this.p2 && a.boss ? 0.75 : (this.opp.wk && this.opp.id !== 'glitches' ? (AI_LEVEL[this.opp.wk.lvl] || this.level).p : this.level.p)) : 0.3;
      if (r < 0.08) ai.plan = { k: 'pass' };
      else if (Math.random() < powerP && Math.abs(a.x) > 3.4) ai.plan = { k: Math.random() < 0.7 ? 'run' : 'jump', stepAt: TUNE.powMin + ((Math.random() * 4) | 0) };
      else ai.plan = { k: 'throw' };
      ai.t = 0;
    }
    const P = ai.plan;
    if (P.k === 'bait') {
      // last one standing: bait a throw, dodge it, then punish while they are empty-handed
      if (foeHeld === 0 || ai.t > 300 || pressure > RULES.control * 0.5) { it.throw = true; ai.plan = null; return it; }
      it.mz = Math.sin(ai.t * 0.07) * 0.8; const tx = a.side * 4.6; if (Math.abs(tx - a.x) > 0.5) it.mx = Math.sign(tx - a.x) * 0.5; return it;
    }
    if (P.k === 'decoy') {
      // step up with the throwers, pump-fake on their release (the ball stays), then a staggered follow-up or a backpedal as cover
      const D = P.d;
      if (this.frame >= D.at && !D.done) {
        D.done = true; if (!a.locked()) a.set('pump'); this.awStat('decoyFake');
        const foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0); const f = foes[(Math.random() * foes.length) | 0];
        if (f) { a.yaw = Math.atan2(f.x - a.x, f.z - a.z); if (this.aiPlays(f) && !f.locked() && !(f.ai.react && f.ai.react.aware && !f.ai.react.fake) && this.viewOf(f, a.x, a.z) === 1 && Math.random() < 0.5 * (f.rt || FB_BASE).aware) { f.ai.react = { fake: true, B: { state: 'flight' }, aware: true, kind: 'dodge', at: (this.wf || 0) + 1, impactF: (this.wf || 0) + 16 }; this.awStat('decoyBaited'); this.pop(f, '!', 'tiny ' + (f.team === 0 ? 'gold sh0' : 'lime sh1')); } }
        if (D.follow && f) { ai.plan = { k: 'throw' }; a.syncTarget = foes.find(x => x !== D.not) || f; a.throwTarget = a.syncTarget; ai.t = 0; ai.delay = 14 + ((Math.random() * 16) | 0); this.awStat('decoyFollow'); return it; }
        ai.plan = null; a.ai.post = { hold: this.frame + 20, end: this.frame + 120, d: Math.min(HX - 1, Math.abs(a.x) + 2.5) }; return it;
      }
      if (this.frame > D.at + 30) { ai.plan = null; return it; }
      const tx = a.side * Math.max(1.5, D.d0 - 1.2); if (Math.abs(tx - a.x) > 0.3) it.mx = Math.sign(tx - a.x) * 0.6; return it;
    }
    if (P.k === 'sync') {
      const S = P.s;
      if (!S.target || S.target.role !== 'in' || this.frame > S.at + 30) { ai.plan = null; a.syncTarget = null; return it; }
      { const G = a.ai.big; if (this.frame >= S.at && G && G.close && G.ball === a.held && !G.th && a.x * a.side > this.aiLimit(a) + 0.8 && this.frame < (S.at0 || (S.at0 = S.at)) + 150 && !(WC.on && WC.fmt === 'foam' && this.ctlTeam === a.team && this.ctlT >= WC.R.burden - 2.0)) S.at = this.frame + 1; }   // never inside the last 2 s of a Foam Burden; an unthreatened big thrower takes up to 1.25 s more to get close
      if (this.frame >= S.at) { a.syncTarget = S.target; a.tac2Vid = S.vid || 0; it.throw = true; ai.plan = null; return it; }
      if (this.bigWalk(a, it, 4.5)) return it;   // Gordon 12/6: an unthreatened big thrower walks up as close as legal, a threatened one backs off
      const tx = a.side * (WC.on ? (S.rd != null ? S.rd : 3.6) : ATK + 0.9); if (Math.abs(tx - a.x) > 0.3) it.mx = Math.sign(tx - a.x) * (WC.on && S.sp ? S.sp : 0.7); return it;   // World Champions: the push walks up at the measured pace
    }
    if (P.k === 'throw' && ai.t < ai.delay + 150 && this.bigWalk(a, it, 4.2) && (a.ai.big.th ? ai.t < ai.delay : a.x * a.side > this.aiLimit(a) + 0.8)) return it;   // a big thrower takes the time to walk up (or backs off when threatened)
    if (ai.t < ai.delay) { const tx = a.side * 4.2; if (Math.abs(tx - a.x) > 0.6) it.mx = Math.sign(tx - a.x) * 0.5; return it; }
    if (P.k === 'pass') { const m = P.to && P.to.role === 'in' && P.to !== a && !P.to.held ? [P.to] : this.inPlayers(a.team).filter(x => x !== a && !x.held && Math.abs(x.x) > ATK); if (m.length) { a.passTarget = m[(Math.random() * m.length) | 0]; it.pass = true; } else it.throw = true; ai.plan = null; return it; }
    if (P.k === 'throw') { it.throw = true; ai.plan = null; return it; }
    if (P.k === 'run') {
      if (!P.go) { const bx = a.side * 8.3; if (Math.abs(a.x - bx) > 0.4 && ai.t < ai.delay + 60) { it.mx = Math.sign(bx - a.x); return it; } P.go = true; it.dash = -a.side; }
      it.holdRun = true; it.mx = -a.side;
      if (a.state === 'run' && (a.steps >= P.stepAt || Math.abs(a.x) < 1.4)) { it.throw = true; ai.plan = null; }
      else if (a.state !== 'run' && ai.t > ai.delay + 120) { it.throw = true; ai.plan = null; }
      return it;
    }
    if (P.k === 'jump') {
      if (!P.go) { P.go = true; it.dash = -a.side; it.holdRun = true; it.mx = -a.side; return it; }
      if (a.state === 'run' && !P.j) { it.jump = true; P.j = true; return it; }
      if (a.state === 'air' && a.airF >= 16) { it.throw = true; ai.plan = null; }
      if (ai.t > ai.delay + 100) { it.throw = true; ai.plan = null; }
      return it;
    }
    return it;
  }
  // ------------------------------------------------ P0b/P0c: awareness. Every AI player in a throw's path may notice it (facing, time, busy, rating);
  // aware players catch, block with a held ball, dodge or duck; unaware players do not react (the honest miss)
  aiPlays(a) { return a.role === 'in' && (a !== this.user || !!this.simAll); }
  awStat(k, n = 1) { const s = this.aiStats || (this.aiStats = {}); s[k] = (s[k] || 0) + n; }
  viewOf(a, x, z) { const fv = a.facingVec(), dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz) || 1, c = (fv[0] * dx + fv[1] * dz) / d; return c > 0.34 ? 1 : (c > -0.34 ? 0.55 : 0.15); }
  busyOf(a) { return a.oob > 0 ? 0.35 : (a.ai.claimBall ? 0.55 : (a.locked() ? 0.6 : 1)); }
  windupNotice(th) {
    // "Dodge on their load, not their release": a target watching the thrower reads the windup
    const t = th.throwTarget; if (!t || t.team === th.team || !this.aiPlays(t)) return;
    if (th.noLook) { this.awStat('noLookWindups'); return; }   // Nina's X: no eye contact, so the target cannot read the load
    if (this.viewOf(t, th.x, th.z) < 1) return;
    const r = t.rt || FB_BASE; if (Math.random() < clampR(this.busyOf(t) * (0.15 + 0.8 * r.aware))) t.ai.loadRead = { th, f: (this.wf || 0) };
  }
  noticeThrow(B) {
    const th = B.thrower; const sp2 = B.vx * B.vx + B.vz * B.vz; if (!th || sp2 < 1) return;
    for (const a of this.teams[1 - th.team]) {
      if (!this.aiPlays(a)) continue;
      const rx = a.x - B.x, rz = a.z - B.z, t = (rx * B.vx + rz * B.vz) / sp2;
      if (B.ftueSure) { a.ai.react = { B, aware: false, kind: 'none', impactF: (this.wf || 0) + 60 }; a.ai.press = -1; continue; }   // wc-ftue: the first throw lands
      if (t < 0 || t > 1.8) continue;
      if (Math.hypot(B.x + B.vx * t - a.x, B.z + B.vz * t - a.z) > (a === B.target ? 1.3 : 0.9)) continue;
      this.awStat('inPath'); if (a.held) this.awStat('holderInPath');
      const r = a.rt || FB_BASE, lr = a.ai.loadRead, read = !!(lr && lr.th === th && (this.wf || 0) - lr.f < 45); a.ai.loadRead = null;
      // contact happens about half a meter before the closest approach; a player needs about 8 frames (133 ms at 60 Hz) to notice in time
      const tc = Math.max(0, t - 0.5 / Math.sqrt(sp2)), impactF = (this.wf || 0) + Math.max(1, Math.round(tc * 60));
      const delay0 = read ? 1 : Math.round(14 - 9 * r.foot);
      const busyR = a.ai.react && a.ai.react.aware && a.ai.react.B !== B && a.ai.react.B.state === 'flight' && Math.abs(a.ai.react.impactF - impactF) < 15 || !!(a.ai.react && a.ai.react.fake);
      let aware = read && !busyR;
      if (!aware) aware = Math.random() < (busyR ? 0.3 : 1) * (1 + (this.momLift ? this.momLift(a) : 0)) * clampR(this.viewOf(a, th.x, th.z) * this.busyOf(a) * (0.3 + 0.65 * r.aware) * (t < 0.3 ? 0.45 : 1));
      if (aware && impactF - (this.wf || 0) - delay0 < 8) { aware = false; this.awStat('tooClose'); }
      // an unnoticed second ball never cancels the reaction a player already has to the first one (it used to wipe it, so the first ball hit too)
      if (!aware) { this.awStat('unaware'); if (busyR && !(a.ai.react && a.ai.react.fake)) continue; a.ai.react = { B, aware: false, kind: 'none', impactF }; a.ai.press = -1; continue; }
      this.awStat('aware'); this.awStat(read ? 'onLoad' : 'onFlight'); if (a.held) this.awStat('holderAware');
      const sc = a.scale || 1, hImp = B.h + B.vh * t - 0.5 * (B.grav || 0) * t * t;
      const trick = B.type === 'hook' || B.type === 'zig' || B.type === 'moon' || B.type === 'hop', heavy = B.power || B.heavy;
      const last = this.liveCount(a.team) === 1;
      const delay = delay0;
      let kind;
      if (a.held) kind = last ? 'dodge' : (wcRole(a) === 'BLOCKER' || this.abBlockKind(a) || Math.random() < 0.8 + 0.18 * r.comp ? 'block' : 'dodge');     // block and hold; the last one standing dodges, then punishes
      else {
        // no-sting balls are very catchable: catch first at chest height, then duck high balls, else sidestep
        const chest = hImp > 0.6 * sc && hImp < 1.5 * sc;
        let pc = (chest ? 0.4 + 0.55 * r.catch : 0.12 + 0.3 * r.catch) * (1 + this.abil('catchWindow', a.team)); if (trick) pc *= 0.55; if (heavy) pc *= 0.7; if (last) pc *= 0.7;
        pc *= this.abCatchMul(a, hImp, sc); if (B.hard) pc *= 0.6; pc *= this.tac2CatchMul(B); if (WC.on && (th !== this.user || this.simAll)) pc *= WC_AI.catchMul * (WC.fmt === 'cloth' ? 0.7 : 0.5) * this.wcMixOf(a.team).catch; if (wcRole(a) === 'CATCHER') pc *= 1.3; if (WC.on && B.inSync) pc *= 0.67; if (this.ftueOn() && th === this.user) pc *= 0.5;   // AI vs AI only: the player's throws still meet elite hands
        if (Math.random() < pc || this.abHighCatch(a, hImp, sc)) kind = 'catch';
        else kind = this.pickEvade(a, hImp, sc, impactF - (this.wf || 0) - delay);
      }
      kind = this.abOnNotice(a, B, kind, impactF, hImp, sc);
      a.ai.react = { B, aware: true, kind, at: (this.wf || 0) + delay, impactF, src: read ? 'load' : 'flight' };
      this.awStat('k_' + kind); if (a.held && kind === 'block') this.awStat('holderBlock');
      if (kind !== 'catch' && kind !== 'block') { const tr = this.dodgeTier(a); this.awStat('ev_' + tr); this.awStat('ev_' + tr + '_' + kind); }
      this.awStat('aware_' + this.dodgeTier(a));
      if (kind === 'catch') { this.awStat('catchTry_' + a.arch); if (this.abil('catchWindow', a.team)) this.abilityTell(a, 'catchWindow'); this.abCatchTell(a, hImp, sc); const err = Math.round((Math.random() - 0.5) * 2 * (1 - r.catch) * 8 * (1 - this.abil('catchWindow', a.team)) * this.abErrMul(a)); a.ai.press = Math.max((this.wf || 0) + delay, impactF - (10 + Math.min(2, err))); }   // a touch earlier: contact comes before the closest approach
      else a.ai.press = -1;
      if (kind === 'duck') a.ai.press = Math.max((this.wf || 0) + delay, impactF - TUNE.duckAfter - 3);
      // the tell: a quick turn toward the throw and a tiny ! (brand gold for FINAL BOSS, lime for the Glitches)
      if (!a.locked()) a.yaw = Math.atan2(th.x - a.x, th.z - a.z);
      this.pop(a, '!', 'tiny ' + (a.team === 0 ? 'gold sh0' : 'lime sh1'));
    }
  }
  dodgeTier(a) { const f = (a.rt || FB_BASE).foot; return f < 0.55 ? 'beginner' : f < 0.78 ? 'mid' : 'elite'; }
  pickEvade(a, hImp, sc, lead) {
    // P0j athletic evasion, scaled by the dodge (footwork) rating: low balls get a hop, high balls a duck, chest-high balls a sidestep,
    // lean, spin, dive or (elite only) a late matador pull-back; beginners sometimes freeze
    const f = (a.rt || FB_BASE).foot, tier = this.dodgeTier(a);
    if (f < 0.55 && Math.random() < (0.55 - f) * 0.9) return 'freeze';
    if (hImp < 0.55 * sc && lead > 14) return Math.random() < 0.45 + 0.45 * f ? 'hop' : 'dodge';
    if (hImp > 1.3 * sc && lead > TUNE.duckAfter + 3) return Math.random() < 0.75 ? 'duck' : 'dodge';
    const nearLine = Math.abs(a.z) > HZ - 1.6;
    const W = [['dodge', 1], ['lean', 0.5 + f], ['spin', 0.2 + f * 0.8], ['dive', nearLine ? 0.05 : 0.15 + 0.6 * f], ['matador', tier === 'elite' && lead > 8 ? 1.3 : 0]];
    let r = Math.random() * W.reduce((t, w) => t + w[1], 0);
    for (const [k, w] of W) { r -= w; if (r <= 0) return k; }
    return 'dodge';
  }
  evadeDir(a, B) {
    // step off the ball's line, away from side lines, and never into a teammate who is set to catch
    const cross = B.vx * (a.z - B.z) - B.vz * (a.x - B.x); let dz = cross >= 0 ? 1 : -1;
    if (Math.abs(a.z) > HZ - 1.2 && Math.sign(a.z) === dz) dz = -dz;
    for (const m of this.teams[a.team]) if (m !== a && m.ai.react && m.ai.react.kind === 'catch' && Math.abs(m.x - a.x) < 1.4 && Math.sign(m.z - a.z) === dz && Math.abs(m.z - a.z) < 1.6) { dz = -dz; break; }
    return dz;
  }
  reactIntent(a, it) {
    // returns true when an aware reaction owns this player's input this tick
    const R = a.ai.react; if (!R) return false;
    if (R.fake) { if ((this.wf || 0) > R.impactF) { a.ai.react = null; return false; } if (R.kind === 'dodge') { if (R.dz == null) R.dz = Math.abs(a.z) > HZ - 1.2 ? -Math.sign(a.z) : (Math.random() < 0.5 ? -1 : 1); it.mz = R.dz; } return true; }
    if (R.B.state !== 'flight' || (this.wf || 0) > R.impactF + 12) { a.ai.react = null; return false; }
    if (R.kind === 'save' && !R.B.pop) { a.ai.react = null; return false; }
    if (!R.aware || (this.wf || 0) < R.at) return false;
    if (R.kind === 'block') { a.yaw = Math.atan2(R.B.x - a.x, R.B.z - a.z); return true; }
    if (R.kind === 'save') { const d = Math.hypot(R.tx - a.x, R.tz - a.z); if (d > 0.35) { it.mx = (R.tx - a.x) / d; it.mz = (R.tz - a.z) / d; } a.yaw = Math.atan2(R.B.x - a.x, R.B.z - a.z); return true; }
    if (R.kind === 'catch') { if ((this.wf || 0) < R.impactF + 4) { a.yaw = Math.atan2(R.B.x - a.x, R.B.z - a.z); return true; } return false; }
    if (R.kind === 'duck') { it.catchHeld = true; return true; }
    if (R.kind === 'freeze') { if (!R.done && (this.wf || 0) >= R.impactF - 5 && !LOCKED.has(a.state)) { R.done = 1; a.set('lean'); a.leanDir = Math.random() < 0.5 ? -1 : 1; a.vz = 0.5 * a.leanDir; } return true; }   // a beginner who freezes still flinches, late (visible, rarely enough)
    if (R.kind === 'hop') { if ((this.wf || 0) >= R.impactF - 14 && !R.done && a.h <= 0.001) { it.jump = true; R.done = 1; } return true; }
    if (R.kind === 'lean' || R.kind === 'spin' || R.kind === 'dive' || R.kind === 'matador') {
      const lead = { lean: 10, spin: 12, dive: 13, matador: 7 }[R.kind];
      if (!R.done && (this.wf || 0) >= R.impactF - lead && !LOCKED.has(a.state)) {
        R.done = 1; const dz = this.evadeDir(a, R.B), sp = { lean: 1.4, spin: 2.8, dive: 6.2, matador: 3.6 }[R.kind] * (0.7 + 0.5 * (a.rt || FB_BASE).foot);
        a.set(R.kind); a.vz = dz * sp; a.vx = R.kind === 'dive' ? 0 : a.side * 0.6; a.leanDir = dz; a.diveDir = dz;
        if (R.kind === 'dive') this.dust(a, 4);
        // elite dodgers sometimes chain a second move (a sidestep the other way)
        if ((a.rt || FB_BASE).foot > 0.8 && Math.random() < 0.35) { R.chain = { at: (this.wf || 0) + ({ lean: 14, spin: 16, matador: 11, dive: 34 }[R.kind]), dz: -dz }; this.awStat('chain'); }
      }
      if (R.chain && (this.wf || 0) >= R.chain.at && !LOCKED.has(a.state)) { it.mz = R.chain.dz; }
      return true;
    }
    if (R.kind === 'dodge') {
      if (R.dz == null) {
        // step off the ball's line, never over a side line or the center line
        const cross = R.B.vx * (a.z - R.B.z) - R.B.vz * (a.x - R.B.x); R.dz = cross >= 0 ? 1 : -1;
        if (Math.abs(R.B.vx) < Math.abs(R.B.vz)) R.dz = 0;
        if (Math.abs(a.z) > HZ - 1.1 && Math.sign(a.z) === R.dz) R.dz = -R.dz;
      }
      it.mz = R.dz; it.mx = Math.abs(a.x) < HX - 1.2 ? a.side * 0.45 : 0;
      if (R.dz === 0) { it.mz = a.z > R.B.z ? 1 : -1; }
      return true;
    }
    return false;
  }
  switchUser(manual) {
    const ins = this.inPlayers(0).filter(a => a !== this.user || !manual); if (!ins.length) return;
    // teammate nearest a ball (loose on our side or incoming), else nearest to the current one
    let best = null, bd = 1e9;
    const targets = this.balls.filter(b => (b.state === 'loose' && b.x < 0) || (b.state === 'flight' && b.team === 1) || (b.holder && b.holder.team === 0));
    for (const a of ins) { if (manual && a === this.user) continue; for (const b of targets) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = a; } } }
    if (!best) best = ins.find(a => a !== this.user) || ins[0];
    if (best && best !== this.user) { this.user = best; this.pop(best, 'YOU', 'small gold'); }
  }

  // ------------------------------------------------ athlete control
  control(a, it) {
    a.st++;
    if (a.catchCool > 0) a.catchCool--;
    if (a.role === 'outline') {
      this.walkTo(a, a.qx, a.qz, WC.on ? MV.walkOff : 3.6);   // World Champions: walk off at a real 2.2 m/s
      // Gordon 12/6: out players face the court from the sideline. Once in place, turn (smoothly) toward center court
      if (a.state === 'idle') { const want = Math.atan2(-a.x, -a.z), d = ((want - a.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; a.yaw += Math.max(-0.2, Math.min(0.2, d)); }
      return;
    }
    if (a.role === 'returning') {
      a.backF++;
      const tx = a.side * 6.2, tz = -HZ + 1.0;
      this.walkTo(a, tx, tz, a.sprintBack ? 7 : 4.5);   // World Champions: a caught-back teammate sprints in
      if (Math.abs(a.x - tx) < 0.35 && Math.abs(a.z - tz) < 0.35 || a.backF > RULES.back * 60) { a.role = 'in'; a.sprintBack = false; a.set('idle'); a.vx = a.vz = 0; this.pop(a, 'IN!', 'small gold'); this.renderLive(); }
      return;
    }
    if (a.role === 'gone' || a.state === 'ko') { this.koStep(a); return; }
    if (a.oob > 0) { a.oob++; if (a.oob > RULES.oob * 60) { this.eliminate(a, 'oob'); this.ref('OUT: 10 SECONDS'); return; } }
    const st = a.state;
    switch (st) {
      case 'squat': if (a.st >= 4) { a.set('air'); a.vh = GRAV * (TUNE.airF / 60) / 2 * (a.jumpMul || 1); a.jumpMul = 0; a.airF = 0; } return;
      case 'land': if (WC.on && a.st >= 2 && a.held && it.throw && a.oob === 0) { a.landHold = 0; a.set('idle'); this.beginThrow(a, it); this.awStat('dodgeCancel'); return; }   // Bangkok 2026 study #2: jump the ball, throw on landing
        if (a.st >= (this.mvAI(a) ? MV.land : 6) + (a.landHold || 0)) { a.landHold = 0; a.set('idle'); } return;
      case 'windup': case 'pwind': { const n = this.thrN(a, st === 'pwind' ? 'pWind' : 'wind'); if (a.st >= (a.passing ? 4 : Math.round(n * (a.windMul || 1)))) { a.set(st === 'pwind' ? 'prel' : 'release'); this.release(a); } return; }
      case 'release': case 'prel': if (a.st >= (a.passing ? TUNE.rel : this.thrN(a, st === 'prel' ? 'pRel' : 'rel'))) a.set(st === 'prel' ? 'prec' : 'recover'); return;
      case 'recover': case 'prec': if (a.st >= (a.passing ? 6 : this.thrN(a, st === 'prec' ? 'pRec' : 'rec'))) { a.passing = false; a.set(a.h > 0 ? 'air' : 'idle'); } return;
      case 'catch': if (a.st >= (this.mvAI(a) ? MV.catch : 14)) a.set('idle'); return;
      case 'block': if (a.st >= (this.mvAI(a) ? MV.block : 12)) a.set('idle'); return;
      case 'bobble': if (a.st >= 22) a.set('idle'); return;
      case 'hitstun': if (a.st >= (WC.on ? MV.hitstun : 22)) a.set('ko'); return;
      case 'knock': return;
      case 'down': if (a.st >= 24) a.set('ko'); return;
      case 'walkin': if (a.st >= 20) a.set('idle'); return;
      case 'stagger': return;
      case 'lean': case 'spin': case 'matador': {   // Bangkok 2026 study #2 ("move cancelling"): once the ball is past, the back half of a dodge cancels straight into a throw
        const n = { lean: 14, spin: 16, matador: 11 }[st]; if (st === 'spin') a.yaw += 0.42;
        if (WC.on && a.st === (n >> 1) && a.held && this.aiPlays(a) && !(a.ai.react && a.ai.react.B && a.ai.react.B.state === 'flight') && Math.random() < 0.45) it.throw = true;   // the AI answers out of its own dodge
        if (WC.on && a.st >= (n >> 1) && a.held && it.throw && a.oob === 0) { a.set('idle'); this.beginThrow(a, it); this.awStat('dodgeCancel'); return; }
        if (a.st >= n) a.set('idle'); return; }
      case 'dive': if (a.st >= 16) { a.set('getup'); a.vx = a.vz = 0; if (Math.abs(a.z) > HZ - 0.3 && this.startTeeter && this.phase === 'play') { a.set('idle'); this.startTeeter(a, 'side', Math.sign(a.z), 2.2); } } return;
      case 'getup': if (a.st >= 18) a.set('idle'); return;
      case 'pump': if (a.st >= (WC.on ? MV.pump : 14)) a.set('idle'); return;
    }
    if (it.catch && a.catchCool === 0 && st !== 'air') { a.catchF = this.wf || 0; a.set('catchready'); a.catchHeld = 0; }
    if (a.state === 'catchready') {
      a.catchHeld = it.catchHeld ? a.catchHeld + 1 : 0;
      if (a.catchHeld > (a === this.user ? TUNE.duckAfterUser : TUNE.duckAfter) && !a.held) a.set('duck');
      else if (a.st >= 16) { if (it.catchHeld && !a.held) a.set('duck'); else { a.set('idle'); a.catchCool = TUNE.catchCool; } }
      else return;
    }
    if (a.state === 'duck') { if (!it.catchHeld || a.st >= TUNE.duckMax) { a.set('idle'); a.catchCool = 8; a.riseF = MV.duckRise; } else return; }
    if (a.held && (it.throw || it.pass) && a.oob === 0) { this.beginThrow(a, it); return; }
    if (it.fake && a.held && a.oob === 0 && (a.state === 'idle' || a.state === 'walk')) { this.userFake(a); return; }   // Bangkok 2026 study #1: the player's pump fake (G)
    const ground = a.h <= 0.0001;
    if (it.jump && ground && (a.state === 'idle' || a.state === 'walk' || a.state === 'run')) { a.airSteps = a.state === 'run' ? Math.max(1, a.steps) : 0; a.set('squat'); this.sfx.step(); return; }
    if (a.state === 'air') { a.airF++; return; }
    if (it.dash && (a.state === 'idle' || a.state === 'walk')) { if (a === this.user) this.sfx.squeak(); a.set('run'); a.runDir = it.dash; a.runF = 0; a.steps = 0; }
    if (a.state === 'run') {
      const holding = it.holdRun && Math.sign(it.mx || a.runDir) === a.runDir;
      if (!holding) a.set('idle');
      else if (this.rushT >= RULES.rushF && a.x * a.side < 0.7 && a.runDir === -a.side) { a.set('idle'); a.vx = a.runDir * 2.2; }
      else { a.runF++; if (a.runF % TUNE.stepF === 0) { a.steps++; if (a === this.user) this.sfx.step(); this.dust(a); } a.vx = a.runDir * TUNE.run; a.vz = it.mz * TUNE.walk * 0.6; return; }
    }
    const mag = Math.hypot(it.mx, it.mz);
    if (mag > 0.15) { const k = Math.min(1, mag) / mag; const sp = TUNE.walk * (a.boss && this.p2 ? 1.15 : 1) * (1 + this.abil('moveSpeed', a.team)) * (a.ai.react && a.ai.react.aware && a.ai.react.kind === 'dodge' ? 0.8 + 0.7 * (a.rt || FB_BASE).foot : 1); if (a.team === 1 && mag > 0.8 && this.abil('moveSpeed', 1)) this.abilityTell(a, 'moveSpeed'); a.vx = it.mx * k * sp; a.vz = it.mz * k * sp * 0.85; if (a.state !== 'walk') a.set('walk'); }
    else { a.vx *= 0.6; a.vz *= 0.6; if (a.state !== 'idle') a.set('idle'); }
  }
  userFake(a) {
    // the same pump the AI uses: the ball stays in hand. A defender in front who sees it may bite and commit to a dodge for about 0.4 s
    a.set('pump'); this.awStat('userFake'); this.qaLog('userFake', {});
    const foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0 && this.aiPlays(f) && !f.locked() && !(f.ai.react && f.ai.react.aware && !f.ai.react.fake));
    let f = null, bd = 1e9; for (const x of foes) { const d = Math.abs(x.z - a.z) + 0.3 * Math.abs(x.x - a.x); if (d < bd) { bd = d; f = x; } }
    if (!f) return; a.yaw = Math.atan2(f.x - a.x, f.z - a.z);
    if (this.viewOf(f, a.x, a.z) === 1 && Math.random() < 0.55 * (f.rt || FB_BASE).aware + 0.15) { f.ai.react = { fake: true, B: { state: 'flight' }, aware: true, kind: 'dodge', at: (this.wf || 0) + 1, impactF: (this.wf || 0) + 24 }; this.awStat('userFakeBit'); this.pop(f, 'BIT ON THE FAKE', 'small gold'); }
  }
  walkTo(a, tx, tz, sp) {
    const dx = tx - a.x, dz = tz - a.z, d = Math.hypot(dx, dz);
    if (a.state === 'ko' || a.state === 'knock' || a.state === 'down' || a.state === 'hitstun') { this.koStep(a); return; }
    if (d > 0.08) { const s = Math.min(sp * DT, d); a.x += dx / d * s; a.z += dz / d * s; if (a.state !== 'walk') a.set('walk'); a.yaw = Math.atan2(dx, dz); }
    else if (a.state !== 'idle') { a.set('idle'); }   // out players turn toward the court in control() (Gordon 12/6)
  }
  beginThrow(a, it) {
    const inAir = a.state === 'air';
    a.passing = !!it.pass;
    if (it.pass) {
      a.passTarget = a.passTarget && a.passTarget.role === 'in' ? a.passTarget : this.pickPass(a, it);
      if (!a.passTarget) { a.passing = false; return; }
      a.throwType = 'pass'; a.wantPower = false; a.set('windup'); a.vx *= 0.3; a.vz *= 0.3; return;
    }
    let power = false, type = 'normal';
    if (a.state === 'run') { if (a.steps >= TUNE.powMin && a.steps <= TUNE.powMax) { power = true; type = a.shots[0]; } else type = 'dash'; }
    else if (inAir) { const f = a.airF; if (a.airSteps >= 1 && f >= TUNE.airPowA && f <= TUNE.airPowB) { power = true; type = a.shots[1]; } else type = 'jump'; }
    if (a.boss && this.p2 && Math.random() < 0.6) { power = true; type = a.shots[(Math.random() * 2) | 0]; }
    if (a.team === 1 && !power && !inAir && Math.random() < this.abil('throwCurve', 1)) { type = 'hook'; this.abilityTell(a, 'throwCurve'); }
    if (this.abOnThrow(a, it, inAir, power)) return;
    if (a.sig) type = a.sig.k.base;
    a.wantPower = power; a.throwType = type;
    a.throwTarget = this.abTarget(a, this.pickTarget(a, it));
    this.windupNotice(a);
    a.set(power ? 'pwind' : 'windup');
    if (!inAir) { a.vx *= power ? 0.5 : 0.35; a.vz *= 0.3; }
    if (power) { this.aura(a); if (a.team === 0) this.stats.power++; if (a === this.user) { this.meterFire = this.frame + 30; this.haptic([20, 30, 40]); } }
  }

  // ---------------------------------------------------------------- TAC2 (11/23): advanced team tactics, the Call Wheel, the Sin City preset, Quick Draw
  // Researched in ~/work/boss-rush-tactics-20261123/TACTICS-RESEARCH.md. Targets come from game state only (never from gender).
  quickDraw() {
    const pool = QUICK_POOL(); let last = this.quickOppId || null; try { last = last || localStorage.getItem('fbg-lastq'); } catch (e) { }
    const pick = pool.filter(id => id !== last), rnd = typeof this.opts.seed === 'number' ? (this.seedRnd || (this.seedRnd = tac2Seeded(this.opts.seed))) : Math.random;
    const id = pick[(rnd() * pick.length) | 0] || 'glitches';
    this.quickOppId = id; try { localStorage.setItem('fbg-lastq', id); } catch (e) { }
    this.qaLog('quickDraw', { id }); this.qd = (this.qd || []).concat([id]); return id;
  }
  tac2State() { return this.tac2 || (this.tac2 = { count: [null, null], call: null, counterUntil: [0, 0], cover: null, showdownSet: -1, gaps: [], vols: {}, vid: 0, wheelEl: null }); }
  tac2Count(team, members, target) {
    // "3, 2, 1, THROW!": everyone releases on THROW. Composure keeps a release on time; a nervous arm lets go late (off-sync)
    const T = this.tac2State(); if (T.count[team]) return false;
    const vid = ++T.vid, go = this.frame + 66;
    T.count[team] = { t0: this.frame, go, target, vid, step: -1, user: this.user && this.user.team === team && this.user.held && this.user.held.cleared };
    for (const m of members) {
      if (m === this.user && !this.simAll) continue;
      const comp = (m.rt || FB_BASE).comp, late = Math.random() < 0.3 * (1 - comp) ? 9 + ((Math.random() * 12) | 0) : ((Math.random() * 3) | 0);
      m.ai.plan = { k: 'sync', s: { at: go + late, target, team, vid } }; m.ai.t = 0;
    }
    { const tac = this.tactic && this.tactic[team], fb = team === 1 && (this.opp.abilities || []).some(x => x.kind === 'fakeBait'); this.aiDecoys(team, members, go, Math.min(0.45, 0.25 + (tac ? 0.12 * (tac.fake || 0) : 0) + (fb ? 0.1 : 0))); }   // decoy pump-fakes in sync
    this.awStat('sync'); this.awStat('tac_count'); this.qaLog('count', { team, n: members.length });
    return true;
  }
  tac2Tick() {
    if (this.phase !== 'play') return;
    const T = this.tac2State();
    for (const team of [0, 1]) {
      const C = T.count[team]; if (!C) continue;
      const step = Math.min(3, Math.floor((this.frame - C.t0) / 22));
      if (step !== C.step) {
        C.step = step; const lab = ['3', '2', '1', 'THROW!'][step], cls = 'small ' + (team === 0 ? 'gold sh0' : 'lime sh1');
        const who = this.inPlayers(team).find(m => m.held) || this.inPlayers(team)[0];
        if (who) this.pop(who, lab, cls);
        if (step === 0) this.sfx.smp(team === 0 ? 'call_fb' : 'call_gl', 0.85);
        if (step === 3 && C.user && team === this.user.team && this.user.held) this.ref('THROW ON GO');
      }
      if (this.frame > C.go + 40) T.count[team] = null;
    }
    // the Call Wheel commits after a short pause on the chosen call
    if (T.call && this.frame >= T.call.commitAt) { const c = TAC2_CALLS[T.call.i]; T.call = null; this.tac2Wheel(null); this.tac2DoCall(0, c.id, this.user); }
    // COVER: a teammate with a ball steps in front of the caller for 3 s
    if (T.cover && (this.frame > T.cover.until || T.cover.mate.role !== 'in' || !T.cover.mate.held)) T.cover = null;
    // AI teams make their own calls too (Ball left and Push already exist; Counter and Cover come from here)
    if (this.frame % 30 === 0) for (const team of [0, 1]) this.tac2AiCalls(team);
    // SHOWDOWN: the last one standing on each side
    if (this.liveCount(0) === 1 && this.liveCount(1) === 1 && T.showdownSet !== this.gameNo) {
      T.showdownSet = this.gameNo; this.ref('SHOWDOWN: LAST ONE STANDING'); if (this.coachSay) this.coachSay('SHOWDOWN'); this.awStat('tac_showdown'); this.qaLog('showdown', {});
      if (this.sfx.vo) this.sfx.smp('crowd_ooh', 0.8);
    }
  }
  tac2CallPress() {
    // C (or CALL) steps through the wheel; the call goes out 0.8 s after the last press
    if (this.phase !== 'play' || !this.user || this.user.role !== 'in') return;
    const T = this.tac2State(); const i = T.call ? (T.call.i + 1) % TAC2_CALLS.length : 0;
    T.call = { i, commitAt: this.frame + 48 }; this.tac2Wheel(i);
  }
  tac2Wheel(i) {
    const T = this.tac2State();
    if (!T.wheelEl) { const el = document.createElement('div'); el.className = 'fbg-callw'; el.setAttribute('aria-live', 'polite'); el.hidden = true; (this.$.stage || this.root).appendChild(el); T.wheelEl = el; }
    const el = T.wheelEl; if (i == null) { el.hidden = true; this.tac2WheelAway(false); return; }
    el.innerHTML = TAC2_CALLS.map((c, k) => `<button type="button" data-i="${k}" class="${k === i ? 'on' : ''}">${c.label}</button>`).join(''); el.hidden = false;
    if (!el._wired) { el._wired = true; el.addEventListener('pointerdown', (e) => { const b = e.target.closest('button[data-i]'); if (!b) return; e.preventDefault(); e.stopPropagation(); this.tac2Choose(+b.dataset.i); }); }
    this.tac2WheelPlace(el); this.tac2WheelAway(true);
  }
  // the call UI never covers a control (Gordon 12/6, "the call screen covers the controls in broadcast"): it sits in the top band just under the
  // HUD (camSafe's top cut, the same HUD rectangles the TV views keep clear) and steps down only if a control would still be under it
  tac2WheelPlace(el) {
    const S = this.camSafe ? this.camSafe() : { t: this.H * 0.12 };
    el.style.top = Math.round(S.t + 4) + 'px'; el.style.bottom = 'auto';
    const ctl = [...this.root.querySelectorAll('.fbg-touch .fbg-tb, .fbg-stick')].filter(e => !e.closest('[hidden]') && getComputedStyle(e).display !== 'none').map(e => e.getBoundingClientRect()).filter(r => r.width && r.height);
    const G = 8, hits = () => { const w = el.getBoundingClientRect(); return ctl.some(r => r.left - G < w.right && r.right + G > w.left && r.top - G < w.bottom && r.bottom + G > w.top); };   // at least 8 px of air to every control
    for (let k = 0; k < 12 && hits(); k++) el.style.top = Math.round(parseFloat(el.style.top) + 24) + 'px';
  }
  tac2Choose(k) {
    const T = this.tac2State(), c = TAC2_CALLS[k]; if (!c || this.phase !== 'play' || !this.user || this.user.role !== 'in') { T.call = null; this.tac2Wheel(null); return; }
    T.call = null; this.tac2Wheel(null); this.tac2DoCall(0, c.id, this.user);
  }
  // tap-away (a tap on the court, not on a control or the call UI) closes it without a call
  tac2WheelAway(on) {
    if (!this._tac2Away) this._tac2Away = (e) => { const T = this.tac2State(); if (!T.call) return; const t = e.target; if (t.closest && (t.closest('.fbg-callw') || t.closest('.fbg-touch .fbg-tb') || t.closest('.fbg-stickzone'))) return; T.call = null; this.tac2Wheel(null); };
    if (on && !this._tac2AwayOn) { this._tac2AwayOn = true; this.root.addEventListener('pointerdown', this._tac2Away, true); }
    else if (!on && this._tac2AwayOn) { this._tac2AwayOn = false; this.root.removeEventListener('pointerdown', this._tac2Away, true); }
  }
  tac2DoCall(team, id, caller) {
    const T = this.tac2State(), mates = this.inPlayers(team).filter(m => m !== caller && this.aiPlays(m));
    const holders = mates.filter(m => m.held && m.held.cleared && m.oob === 0 && !m.locked());
    const lab = (TAC2_CALLS.find(c => c.id === id) || {}).label || id;
    if (caller && !this.wcRushQuiet()) this.pop(caller, lab, 'small ' + (team === 0 ? 'gold sh0' : 'lime sh1'));
    this.awStat('call_' + id); this.qaLog('teamCall', { team, id });
    if (id === 'go') {
      const M = holders.slice(0, 3); if (caller && caller.held && caller.held.cleared && this.aiPlays(caller)) M.push(caller);
      const tgt = this.pickTarget(M[0] || caller, null); if (M.length && tgt) this.tac2Count(team, M, tgt);
    } else if (id === 'ball') {
      const h = holders.slice().sort((p, q) => Math.hypot(p.x - caller.x, p.z - caller.z) - Math.hypot(q.x - caller.x, q.z - caller.z))[0];
      if (h && caller && !caller.held) { h.ai.plan = { k: 'pass', to: caller }; h.ai.t = 0; h.ai.delay = 4; }
    } else if (id === 'cover') {
      const h = holders.slice().sort((p, q) => Math.hypot(p.x - caller.x, p.z - caller.z) - Math.hypot(q.x - caller.x, q.z - caller.z))[0];
      if (h) { T.cover = { mate: h, who: caller, until: this.frame + 180, team }; h.ai.plan = { k: 'cover' }; h.ai.t = 0; }
    } else if (id === 'trade') {
      const foes = this.inPlayers(1 - team).filter(f => f.oob === 0), threat = foes.filter(f => f.held || f.state === 'windup').sort((p, q) => Math.hypot(p.x - caller.x, p.z - caller.z) - Math.hypot(q.x - caller.x, q.z - caller.z))[0];
      if (threat) for (const h of holders.slice(0, 2)) { h.syncTarget = threat; h.throwTarget = threat; h.ai.plan = { k: 'throw' }; h.ai.t = 0; h.ai.delay = 2; }
    } else if (id === 'counter') { T.counterUntil[team] = this.frame + 240; }
  }
  tac2AiCalls(team) {
    // AI callers: COUNTER when the other side is loaded up; COVER for the last two on a side
    const T = this.tac2State(), tac = this.tactic && this.tactic[team]; if (!tac || this.rushT < RULES.rushF) return;
    const foeHeld = this.balls.filter(b => b.holder && b.holder.team !== team).length, mine = this.balls.filter(b => b.holder && b.holder.team === team && b.cleared).length;   // balls, not holders (two in hand count as two)
    const caller = this.inPlayers(team).find(m => this.aiPlays(m)); if (!caller) return;
    if (!WC.on && this.frame > T.counterUntil[team] && foeHeld >= 2 && mine >= 1 && Math.random() < 0.18 * tac.calls) this.tac2DoCall(team, 'counter', caller);
    else if (!T.cover && this.liveCount(team) === 2 && mine >= 1 && Math.random() < 0.12 * tac.calls) {
      const free = this.inPlayers(team).find(m => !m.held && this.aiPlays(m)); if (free) this.tac2DoCall(team, 'cover', free);
    }
  }
  tac2OnRelease(a, B) {
    const T = this.tac2State(); if (B.type === 'pass') return;
    // volley sync: a ball released 8 or more frames after the first one in its volley is off-sync
    const P = a.tac2Vid; a.tac2Vid = 0; const C = T.count[a.team], vid = P || (C && Math.abs(this.frame - C.go) <= 30 ? C.vid : 0);
    if (vid) {
      const V = T.vols[vid] || (T.vols[vid] = { first: this.frame, n: 0 }); V.n++;
      const gap = this.frame - V.first; if (V.n > 1) { T.gaps.push(gap); if (gap >= 8) { B.offSync = true; this.awStat('tac_offSync'); } else { B.inSync = true; this.awStat('tac_inSync'); } }
      if (a === this.user && !this.simAll && C && Math.abs(this.frame - C.go) <= 8) { B.inSync = true; B.sync = true; this.pop(a, 'IN SYNC!', 'small gold sh0'); this.awStat('tac_userSync'); }
    }
    // COUNTER: the other side just threw, so its thrower is in the post-throw window; loaded teammates fire back
    const foe = 1 - a.team;
    if (B.cleared !== false && this.frame <= T.counterUntil[foe]) {
      for (const h of this.inPlayers(foe).filter(m => this.aiPlays(m) && m.held && m.held.cleared && m.oob === 0 && !m.locked()).slice(0, 2)) {
        h.syncTarget = a; h.throwTarget = a; h.ai.plan = { k: 'throw' }; h.ai.t = 0; h.ai.delay = 3; this.awStat('tac_counter');
      }
    }
  }
  tac2CatchMul(B) { return B.offSync ? 2 : (B.inSync ? 0.75 : 1); }
  tac2CoverIt(a, it) {
    // the covering teammate stands between the caller and the nearest loaded opponent, ball up to block
    const T = this.tac2State(), K = T.cover; if (!K || K.mate !== a) { if (a.ai.plan && a.ai.plan.k === 'cover') a.ai.plan = null; return null; }
    const foes = this.inPlayers(1 - a.team).filter(f => f.held), w = K.who; if (!w || w.role !== 'in') { T.cover = null; return null; }
    const f = foes.sort((p, q) => Math.hypot(p.x - w.x, p.z - w.z) - Math.hypot(q.x - w.x, q.z - w.z))[0];
    const tx = f ? w.x + (f.x - w.x) * 0.22 : w.x - w.side * 0.9, tz = f ? w.z + (f.z - w.z) * 0.22 : w.z;
    this.awStat('tac_coverStep'); return this.seek(a, it, Math.max(Math.min(tx, a.side > 0 ? HX - 0.3 : -0.3), a.side > 0 ? 0.3 : -(HX - 0.3)), Math.max(-(HZ - 0.4), Math.min(HZ - 0.4, tz)), false);
  }
  // Gordon 12/6: "often, if no one on the opposite team is pumpfaking at them or more than halfway to the front line, then big throwers should try to
  // throw from as close as possible; if they are threatened they may back off and try to throw from safety." AI only, both modes; RULES untouched.
  aiDecoys(team, members, at, p) {
    // Gordon 12/6: "other players with the ball may sometimes move up and pretend to throw in sync with the actual throwers"
    const M = new Set(members), first = members[0] && members[0].ai.plan && members[0].ai.plan.s ? members[0].ai.plan.s.target : null;
    for (const m of this.inPlayers(team)) {
      if (M.has(m) || !m.held || !m.held.cleared || m.oob > 0 || !this.aiPlays(m) || m.locked() || (m.ai.plan && m.ai.plan.k !== 'hold' && m.ai.plan.k !== 'coach')) continue;
      if (Math.random() >= p) continue;
      m.ai.plan = { k: 'decoy', d: { at: at + 6 + ((Math.random() * 6) | 0), d0: Math.abs(m.x), follow: Math.random() < 0.35, not: first } }; m.ai.t = 0; this.awStat('decoy');
    }
  }
  aiBig(a) { return !!a && (WC.on ? wcRole(a) === 'POWER ARM' : a.arch === 'power arm') || !!(a && a.rt && a.rt.power >= 0.84); }
  aiThreat(a) {
    // a threat: an opponent pump-faking or winding up at this player, or any opponent holding a ball past the midpoint of their own half
    for (const o of this.teams[1 - a.team]) {
      if (!o.active || o.role !== 'in') continue;
      if ((o.state === 'pump' || o.state === 'windup' || o.state === 'pwind') && (!o.throwTarget || o.throwTarget === a)) return o;
      if (o.held && Math.abs(o.x) < HX / 2) return o;
    }
    return null;
  }
  aiLimit(a) { return WC.on && WC.fmt === 'cloth' ? -1.3 : 0.6; }   // the closest legal release: just behind the center line (Foam, Sin City); in the Cloth neutral zone, short of the far zone line
  bigWalk(a, it, safe) {
    if (!this.aiPlays(a) || !a.held || !this.aiBig(a)) return false;
    const B = a.ai.big || (a.ai.big = {});
    if (B.ball !== a.held) { B.ball = a.held; B.close = Math.random() < (WC.on ? 0.8 : 0.85); B.chk = 0; B.th = null; B.hes = 0; }   // "often": about 2 of 3 throws
    if (!B.close) return false;
    if (this.frame >= B.chk) {   // re-read the threat every 0.2 to 0.3 s
      B.chk = this.frame + 12 + ((Math.random() * 6) | 0); const th = this.aiThreat(a);
      if (!!th !== !!B.th) B.hes = this.frame + 8 + ((Math.random() * 7) | 0);   // a beat of judgment when the read changes
      B.th = th; if (th) { a.ai.bigT = th; a.ai.bigTF = this.frame; }
    }
    if (this.frame < B.hes) return true;
    const tx = a.side * (B.th ? Math.max(a.x * a.side + 0.6, safe) : this.aiLimit(a));
    if (Math.abs(tx - a.x) > 0.25) it.mx = Math.sign(tx - a.x) * (B.th ? 0.6 : 0.85);   // a purposeful walk up (about 2.7 m/s), a slower backpedal
    return true;
  }
  tgtScore(m, f) {
    // near lane first, then the player who just threw, is backpedaling, bent over or on the floor, the same target again within 4 s, and the front line
    const fv = f.facingVec(), away = fv[0] * (m.x - f.x) + fv[1] * (m.z - f.z) < 0, mem = this.tgtMem && this.tgtMem[m.team];
    return -0.6 * Math.abs(f.z - m.z) + (away ? 2 : 0) + (f.state === 'catchready' ? -2.5 : 0) + (f.held ? (WC.on && !this.noBlock ? -2.5 : -1) : 0)
      + (this.frame - (f.relF == null ? -1e4 : f.relF) < 90 ? 2.5 : 0) + (f.vx * f.side > 1 ? 2 : 0) + (f.state === 'squat' ? 1.5 : 0) + (f.state === 'dive' || f.state === 'getup' || f.state === 'down' ? 2 : 0)
      + (mem && mem.f === f && this.frame - mem.t < 240 ? 1.5 : 0) + (Math.abs(f.x) < 3 ? 2.5 : 0) + Math.random() * 1.5;
  }
  tgtRemember(m, f) { (this.tgtMem || (this.tgtMem = [{}, {}]))[m.team] = { f, t: this.frame }; }
  postMove(a, it) {
    // after a throw from the front: hold at the line about 1 s (the punish window), then backpedal facing forward 3 to 4 m in 2 s
    const P = a.ai.post; if (!P) return null;
    if (this.frame > P.end || this.phase !== 'play') { a.ai.post = null; return null; }
    if (this.frame < P.hold) return it;
    const tx = a.side * P.d; if (Math.abs(tx - a.x) < 0.3) { a.ai.post = null; return null; }
    it.mx = Math.sign(tx - a.x) * 0.55; return it;
  }
  wcMixOf(team) { const id = team === 0 ? wcMix((WC.nat) || 'usa').id : ((this.opp && this.opp.wk && this.opp.wk.mix) || 'balanced'); return WC_MIXES.find(x => x.id === id) || WC_MIXES[0]; }
  pickTarget(a, it) {
    let foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0); if (!foes.length) return null;
    { const ft = this.ftueTarget(a, foes); if (ft) return ft; }
    if (a.team === 1 && this.ftueProtect() && !a.syncTarget) { const o = foes.filter(f => f !== this.user); if (o.length) foes = o; }   // wc-ftue: the newcomer gets 20 s to find their feet
    if (a === this.user) {
      if (it && Math.abs(it.mz) > 0.3) { const s = foes.slice().sort((p, q) => p.z - q.z); return it.mz < 0 ? s[0] : s[s.length - 1]; }
      return foes.slice().sort((p, q) => (Math.abs(p.z - a.z) + Math.abs(p.x - a.x) * 0.25) - (Math.abs(q.z - a.z) + Math.abs(q.x - a.x) * 0.25))[0];
    }
    if (a.syncTarget && a.syncTarget.role === 'in') return a.syncTarget;
    let best = null, bs = -1e9;
    for (const f of foes) {
      const fv = f.facingVec(); const tx = a.x - f.x, tz = a.z - f.z; const away = (fv[0] * tx + fv[1] * tz) < 0;
      // throw where they are not looking, at the busy, and at rushers who linger up front; avoid a set catcher
      const linger = Math.abs(f.x) < ATK + 0.6 ? 2 : 0, set = f.state === 'catchready' ? -2.5 : 0, busy = f.ai.claimBall ? 1.5 : 0;
      const mem = this.tgtMem && this.tgtMem[a.team], recent = this.frame - (f.relF == null ? -1e4 : f.relF) < 90;
      const s = (away ? 3 : 0) + (f.locked() ? 2 : 0) + (f.held ? -1.5 : 0) + linger + set + busy - Math.abs(tz) * 0.6 - Math.abs(tx) * 0.1 + (recent ? 2.5 : 0) + (f.vx * f.side > 1 ? 2 : 0) + (mem && mem.f === f && this.frame - mem.t < 240 ? 1.5 : 0) + Math.random() * 2.5 + (f === this.user ? 0.6 : 0);
      if (s > bs) { bs = s; best = f; }
    }
    if (best) this.tgtRemember(a, best);
    return best;
  }
  pickPass(a, it) {
    const mates = this.inPlayers(a.team).filter(m => m !== a && !m.held && !m.locked());
    if (!mates.length) return null;
    const cs = this.callSuggest; if (a === this.user && cs && this.frame < cs.until && mates.includes(cs.to) && Math.hypot(it ? it.mx : 0, it ? it.mz : 0) < 0.2) { this.callSuggest = null; return cs.to; }
    const mx = it ? it.mx : 0, mz = it ? it.mz : 0;
    if (Math.hypot(mx, mz) < 0.2) return mates.slice().sort((p, q) => Math.abs(q.x) - Math.abs(p.x))[0];
    let best = null, bs = -1e9;
    for (const m of mates) { const dx = m.x - a.x, dz = m.z - a.z, d = Math.hypot(dx, dz) || 1; const s = (dx * mx + dz * mz * 1.5) / d - d * 0.02; if (s > bs) { bs = s; best = m; } }
    return best;
  }
  release(a) {
    const B = a.held; if (!B) return;
    if (a === this.user) this.wcUserThrew = true;
    // TWO BALLS: one ball per throw; the off-hand ball stays in hand (it moves to the throwing hand after the follow-through)
    a.twoSwap = !!a.held2; a.held = a.held2 || null; a.held2 = null; B.holder = null; B.byUser = a === this.user; B.thrower = a; B.team = a.team; B.age = 0; B.hitSet = new Set(); B.pending = null; B.bounces = 0; B.claim = null;
    if (a.throwType !== 'pass') { a.relF = this.frame; if (this.aiPlays(a) && Math.abs(a.x) < 4.5) a.ai.post = { hold: this.frame + 60, end: this.frame + 180, d: Math.min(HX - 1, Math.abs(a.x) + 3.5) }; }   // TARGETING.md 5.4
    B.fromSide = a.side; B.crossed = false; B.live = false; B.deflected = false; B.forceHead = !!a.forceHead; a.forceHead = false;
    const hx = a.x + Math.sin(a.yaw) * 0.4, hz = a.z + Math.cos(a.yaw) * 0.4;
    B.x = hx; B.z = hz; B.h = a.h + 1.45 * a.scale; B.state = 'flight'; B.type = a.throwType; B.power = a.wantPower; B.pierce = 0; this.abRelease0(a, B); if (WC.on && B.type !== 'pass') this.wcOnThrow(a);
    if (a === this.user) this.haptic(B.power ? [14, 18, 22] : 10);
    if (B.type === 'pass') {
      const t = a.passTarget; B.target = t;
      const d = Math.hypot(t.x - B.x, t.z - B.z); const eta = Math.max(0.35, d / TUNE.vPass);
      B.vx = (t.x - B.x) / eta; B.vz = (t.z - B.z) / eta; B.vh = ((t.h + 1.2 * VK) - B.h) / eta + 0.5 * 12 * eta; B.grav = 12;
      a.passTarget = null; this.sfx.throw(false); return;
    }
    if (!B.cleared) {
      // a rushed ball must clear the attack line before it is thrown: dead ball to the other team
      B.vx = -a.side * 6; B.vz = 0; B.vh = 3; B.grav = GRAV; B.state = 'loose'; B.team = -1; B.x = a.x; B.cleared = true;
      this.pop(a, 'DEAD BALL', 'red'); this.ref('CLEAR THE LINE FIRST'); this.sfx.buzz();
      return;
    }
    const t = a.throwTarget && a.throwTarget.role === 'in' ? a.throwTarget : this.pickTarget(a, null);
    B.target = t; this.ftueOnRelease(a, B); B.sync = !!a.syncTarget; a.syncTarget = null; this.tac2OnRelease(a, B);
    const cpu = a !== this.user || !!this.simAll, rt = a.rt || FB_BASE;
    // a power arm's ball is heavier: faster, louder, a wider trail
    B.heavy = cpu && rt.power >= 0.84;
    const sBoost = this.abil('throwSpeed', a.team); if (sBoost) this.abilityTell(a, 'throwSpeed');
    const spd = ({ normal: TUNE.vNormal, dash: TUNE.vDash, jump: TUNE.vJump, comet: 23, hook: 20, hop: 20, moon: 13, zig: 19 }[B.type] || 14) * (cpu ? 0.9 + 0.22 * rt.power : 1) * (1 + sBoost) * ((a.sig && a.sig.k.speed) || 1) * this.abPow(a) * (cpu && WC.on && WC.fmt === 'foam' ? (t === this.user && !this.simAll ? WC_AI.foamSpeedYou : WC_AI.foamSpeed) : 1) * (B.ftueSlow ? 0.55 : 1);   // wc-ftue: the set-up catch is a slow lob
    let tx = t ? t.x : a.x - a.side * 9, tz = t ? t.z : a.z;
    if (t) { const d0 = Math.hypot(tx - B.x, tz - B.z); const eta0 = d0 / spd; tx += t.vx * eta0 * 0.6; tz += t.vz * eta0 * 0.6; }
    if (cpu && t) tz += (Math.random() - 0.5) * 1.5 * (1 - rt.acc) / this.abAccM(a);   // accuracy: command players hit their spot
    if (a.xAim && t) { const ux = tx - B.x, uz = tz - B.z, L = Math.hypot(ux, uz) || 1, o = a.xAim.side * 0.3 * t.scale; tx += -uz / L * o; tz += ux / L * o; }   // SMALL X: left or right shoulder (or shin)
    const dx = tx - B.x, dz = tz - B.z, d = Math.hypot(dx, dz) || 1, eta = d / spd;
    B.vx = dx / d * spd; B.vz = dz / d * spd; B.grav = 6 * VK;
    // "Hit hips and legs. Never aim at a head": CPU throwers aim between the knees and the hips
    const aimH = B.ftueSlow ? 1.15 : (a.xAim && a.xAim.h) || (a.sig && a.sig.k.aim) || (cpu ? (WC.on && t && !t.held && Math.random() < 0.55 ? 0.22 + Math.random() * 0.26 : 0.5 + Math.random() * 0.42) + (Math.random() - 0.5) * 0.5 * (1 - rt.acc) : 0.9);   // Bangkok 2026 study #9: a player with no ball cannot block, so World Champions throwers often go at the feet
    const th = (B.forceHead ? 1.78 : aimH) * (t ? t.scale : 1);
    if (cpu && B.type !== 'pass') { this.awStat('aiThrows'); this.awStat('throw_' + a.arch); if (this.balls.filter(x => x.holder && x.holder.team === a.team).length === 0 && this.balls.filter(x => x.state === 'flight' && x.team === a.team && x !== B).length === 0) this.awStat('oneBallThrow' + a.team); B.fakeShot = !!a.fakeShot; a.fakeShot = false; if (B.fakeShot) this.awStat('fakeShots'); if (aimH < 1.1) this.awStat('belowChest'); if (B.sync) this.awStat('syncBalls'); }
    B.vh = (th - B.h) / eta + 0.5 * B.grav * eta;
    if (B.type === 'hook') { const ang = (Math.random() < 0.5 ? -1 : 1) * 0.5; const c = Math.cos(ang), s = Math.sin(ang); const vx = B.vx * c - B.vz * s, vz = B.vx * s + B.vz * c; B.vx = vx; B.vz = vz; B.vh = 0.3 * VK; B.grav = 0; }
    if (B.type === 'comet') { B.vh = (1.0 * (t ? t.scale : 1) - B.h) / eta; B.grav = 0; }
    if (B.type === 'hop') { B.vh = -6; B.grav = 20; }
    if (B.type === 'moon') { const e = Math.max(0.9, eta); B.vx = dx / e; B.vz = dz / e; B.grav = 18 * VK; B.vh = ((t ? t.scale * 1.15 : 1.2 * VK) - B.h) / e + 0.5 * B.grav * e; }
    if (B.type === 'zig') { B.zigBase = { vx: B.vx, vz: B.vz }; B.vh = (1.0 * VK - B.h) / eta; B.grav = 0; }
    B.trailC = B.power ? ({ comet: '#ffc83d', hook: '#ff6b4a', hop: '#7ff3ff', moon: '#c9a0ff', zig: OPPC.sig }[B.type] || '#ffffff') : (B.heavy ? (a.team === 0 ? '#ffc83d' : OPPC.sig) : '#ffffff');
    this.sfx.throw(B.power || B.heavy);
    if (B.power) { this.pop(a, SHOT_NAME[B.type] || 'POWER!', a.team === 0 ? 'gold' : 'lime'); B.flash = 6; }
    if (this.ctlTeam === a.team) this.ctlT = Math.max(0, this.ctlT - 0);
    this.abRelease1(a, B, t);
    if (a.ninaPlay) { B.nina = a.ninaPlay; this.awStat('ninaBall_' + a.ninaPlay); } a.xAim = null; a.noLook = false; a.ninaPlay = null; a.rushCarry = false; a.rushThrow = false;
    this.noticeThrow(B);
    if (a.held && cpu) this.twoFollow(a, t);
  }
  twoFollow(a, first) {
    // TWO BALLS, AI: the off-hand ball either goes right back out at a different target once the normal release and recovery are done,
    // or stays in hand as a shield (blocks with both) and waits for the team's next call
    const ai = a.ai; this.awStat('twoThrow1');
    if (Math.random() >= TWO.followP[WC.on ? WC.fmt : 'sin']) { this.awStat('twoShield'); if (!WC.on) { ai.plan = { k: 'hold', until: ai.t + 60 }; } return; }
    const foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0 && f !== first); if (!foes.length) return;
    let best = null, bs = -1e9;
    for (const f of foes) { const fv = f.facingVec(), away = fv[0] * (a.x - f.x) + fv[1] * (a.z - f.z) < 0; const s = (away ? 2 : 0) + (f.state === 'catchready' ? -2.5 : 0) + (f.locked() ? 1.5 : 0) - Math.hypot(f.x - a.x, f.z - a.z) * 0.2 + Math.random() * 1.5; if (s > bs) { bs = s; best = f; } }
    const pw = a.wantPower, wait = this.thrN(a, pw ? 'pRel' : 'rel') + this.thrN(a, pw ? 'pRec' : 'rec') + TWO.followGap + ((Math.random() * TWO.followRand) | 0);
    ai.plan = { k: 'sync', s: { at: this.frame + wait, target: best, team: a.team } }; ai.t = 0; this.awStat('twoFollow');
  }

  // ------------------------------------------------ physics
  physics(a) {
    if (!a.active || a.role !== 'in') { this.faceIdle(a); return; }
    if (a.state === 'ko') return;
    if (a.state === 'knock') {
      a.vh -= GRAV * DT; a.h += a.vh * DT; a.x += a.vx * DT; a.z += a.vz * DT;
      if (a.h <= 0) { a.h = 0; a.vh = 0; a.vx *= 0.3; a.vz *= 0.3; a.set('down'); this.dust(a, 5); this.shakeScreen(this.rm ? 0 : 2, 6); }
      return;
    }
    if (a.state === 'hitstun' && a.st < 12 && a.knock) { a.x += a.knock.dx / 12; a.z += a.knock.dz / 12; }
    if (a.state === 'air' || a.h > 0) {
      a.vh -= GRAV * DT; a.h += a.vh * DT; a.x += a.vx * DT; a.z += a.vz * DT;
      if (a.h <= 0) { a.h = 0; a.vh = 0; if (a.state === 'air') { a.set('land'); this.dust(a, 3); } a.vx *= 0.3; a.vz *= 0.3; }
    } else if (!a.locked() || a.state === 'walkin' || DODGES.has(a.state)) { a.x += a.vx * DT; a.z += a.vz * DT; if (DODGES.has(a.state)) { a.vx *= 0.93; a.vz *= 0.93; } }
    else { a.vx *= 0.8; a.vz *= 0.8; a.x += a.vx * DT * 0.3; a.z += a.vz * DT * 0.3; }
    this.clampAthlete(a);
    // facing
    let fx, fz;
    if (a.state === 'run') { fx = a.runDir; fz = -0.5; }
    else if (a.state === 'down' || a.state === 'getup') return;
    else if (a.held && a.throwTarget && !a.noLook && (a.state === 'windup' || a.state === 'pwind')) { fx = a.throwTarget.x - a.x; fz = a.throwTarget.z - a.z; }
    else if (a.held && a.passTarget && a.passing) { fx = a.passTarget.x - a.x; fz = a.passTarget.z - a.z; }
    else {
      const R = a.ai && a.ai.react, inc = this.aiPlays(a) ? (R && R.aware && !R.fake && R.B.state === 'flight' ? R.B : null) : this.incomingFor(a);
      if (inc) { fx = inc.x - a.x; fz = inc.z - a.z; }
      else if (a.ai.claimBall && !a.held) { fx = a.ai.claimBall.x - a.x; fz = a.ai.claimBall.z - a.z; }
      else { fx = -a.side; fz = 0; }
      const l = Math.hypot(fx, fz) || 1; fx /= l; fz = fz / l - 0.55;
    }
    const target = Math.atan2(fx, fz);
    let d = target - a.yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    a.yaw += Math.max(-Math.PI / TUNE.turnF, Math.min(Math.PI / TUNE.turnF, d));
  }
  faceIdle(a) { }
  clampAthlete(a) {
    const s = a.side, rush = this.rushT < RULES.rushF;
    const backOK = this.backLineBallFor(a);
    const isUser = a === this.user;
    // center line: CPU never crosses; the player may, and pays for it in rules()
    // P0f, identical in both editions: after the rush a grounded player is held at the line; reaching it with speed starts a visible teeter,
    // and only momentum that carries over is an out. Airborne players and anyone already across are not held back, so rules() calls the crossing.
    // World Champions Cloth (WDBF Cloth 2026, 1.4.2, 26.3, 26.4): the neutral zone belongs to neither team, so after the rush the line a player
    // may not touch is the OPPONENT'S neutral zone line, 2 m past the center line; nz shifts the same hold, teeter and out from the center line to it
    const nz = rush ? 0 : this.clothNZ();
    const grounded = a.h <= 0.001 && a.state !== 'knock' && a.state !== 'air', px = a.x - a.vx * DT, pz = a.z - a.vz * DT;
    const hold = !rush && grounded && px * s + nz > -0.02;
    if (hold && a.role === 'in' && a.state !== 'teeter' && a.x * s + nz < 0.11 && a.vx * s < -1.0 && !LOCKED.has(a.state)) this.startTeeter(a, 'center', 0, Math.abs(a.vx));
    const cen = rush ? -1.0 : (hold ? 0.06 - nz : -9);
    if (s < 0) a.x = Math.min(-cen, a.x); else a.x = Math.max(cen, a.x);
    // back line: only to fetch a ball that is already out
    const maxX = !WC.on && (backOK || a.oob > 0) ? HX + 1.6 : HX - 0.25;   // World Champions: nobody leaves the court through the back (the ball crew returns balls)
    if (s < 0) a.x = Math.max(-maxX, a.x); else a.x = Math.min(maxX, a.x);
    const beyondBack = Math.abs(a.x) > HX;
    if (beyondBack && a.oob === 0 && a.role === 'in') { a.oob = 1; if (isUser) this.ref('OUT THE BACK: 10 S'); }
    if (!beyondBack && a.oob > 0) a.oob = 0;
    const zl = beyondBack ? HZ + 1.2 : HZ - 0.08, holdZ = !beyondBack && grounded && Math.abs(pz) <= HZ + 0.02;
    if (holdZ && a.role === 'in' && a.state !== 'teeter' && Math.abs(a.z) > zl - 0.04 && a.vz * Math.sign(a.z) > 1.0 && !LOCKED.has(a.state) && this.phase === 'play') this.startTeeter(a, 'side', Math.sign(a.z), Math.abs(a.vz));
    if (holdZ || beyondBack) a.z = Math.max(-zl, Math.min(zl, a.z));
  }
  backLineBallFor(a) {
    if (this.liveCount(a.team) <= 1) return false;
    return this.balls.some(b => b.state === 'loose' && Math.abs(b.x) > HX - 0.05 && Math.sign(b.x) === a.side && Math.abs(b.z) < HZ + 1.3);
  }

  // ------------------------------------------------ balls
  updateBall(B) {
    B.age++; if (B.flash > 0) B.flash--; if (B.squash > 0) B.squash *= 0.8;
    if (B.state === 'held') { this.placeBallMesh(B); return; }
    if (B.state === 'rest') { this.pickup(B); this.placeBallMesh(B); return; }
    if (B.pending) {
      const p = B.pending; p.f--;
      if ((this.wf || 0) - p.a.catchF <= TUNE.catchLate && p.a.catchF >= p.start) { B.pending = null; this.doCatch(p.a, B, false); return; }
      if (p.f <= 0) { B.pending = null; this.applyHit(p.a, B); }
      this.placeBallMesh(B); return;
    }
    if (B.state === 'flight') {
      if (B.ftueSlow && B.target && B.target.role === 'in') { const t = B.target, sp = Math.hypot(B.vx, B.vz) || 1, dx = t.x - B.x, dz = t.z - B.z, d = Math.hypot(dx, dz) || 1; if (d > 0.6) { B.vx += (dx / d * sp - B.vx) * 0.12; B.vz += (dz / d * sp - B.vz) * 0.12; } }   // wc-ftue: the set-up lob follows the newcomer, so moving never makes it miss
      if (B.type === 'hook' && B.age === 24 && B.live !== null) {
        const t = this.nearestFoe(B); if (t) { const sp = Math.hypot(B.vx, B.vz); const want = Math.atan2(t.z - B.z, t.x - B.x); const cur = Math.atan2(B.vz, B.vx); let d = want - cur; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; d = Math.max(-60 * DEG, Math.min(60 * DEG, d)); const n = cur + d; B.vx = Math.cos(n) * sp; B.vz = Math.sin(n) * sp; B.target = t; this.burst(B.x, B.h, B.z, '#ff6b4a', 6); }
      }
      if (B.type === 'zig' && B.zigBase) { const w = Math.sin(B.age * 0.22) * 6.5; const bx = B.zigBase.vx, bz = B.zigBase.vz, l = Math.hypot(bx, bz) || 1; B.vx = bx - (bz / l) * w * 0.3; B.vz = bz + (bx / l) * w; }
      if (B.type === 'pass' && B.target) { const t = B.target; const dx = t.x - B.x, dz = t.z - B.z; if (Math.hypot(dx, dz) < 4) { B.vx += dx * 0.15; B.vz += dz * 0.15; } }
      if ((B.curve || B.wob || B.sig) && !B.deflected) this.abFlight(B);
      B.vh -= (B.grav || 0) * DT; B.x += B.vx * DT; B.z += B.vz * DT; B.h += B.vh * DT;
      // live once it crosses the center line; a deflection that comes back over is dead
      if (!B.crossed && B.x * B.fromSide < 0) { B.crossed = true; if (B.type !== 'pass') B.live = true; }
      if (B.deflected && B.x * B.defSide < 0) this.killBall(B, 'over');
      if (B.type === 'hop' && B.h <= BALL_R) { B.h = BALL_R; B.vh = 3.2 + B.bounces * 0.6; B.bounces++; B.vx *= 1.12; B.vz *= 1.12; this.dustAt(B.x, B.z, 2); }
      if ((B.power || B.type === 'dash' || B.heavy || B.pop || B.sig) && B.live) this.trail(B);
      if ((B.power || B.heavy) && B.live && B.age % 4 === 0 && !this.rm) this.spawnSprite({ tex: B.team === 0 ? this.tex.crown : (this.tex.t1 || this.tex.pixel), x: B.x, y: B.h, z: B.z, s: 0.26, s1: 0.1, life: 14, color: B.team === 0 ? '#ffc83d' : OPPC.sig, alpha: 0.9 });
      if (B.type === 'pass') {
        const t = B.target; if (t && t.role === 'in' && !t.held && Math.hypot(t.x - B.x, t.z - B.z) < 0.7 && Math.abs((t.h + 1.2 * VK) - B.h) < 1.3) { this.give(t, B); t.set('catch'); B.squash = 1; this.sfx.catch(); this.abOnPass(B.thrower || t, t); return; }
      }
      if (B.type !== 'hop' && B.h <= BALL_R) { B.h = BALL_R; this.killBall(B, 'floor'); this.dustAt(B.x, B.z, 2); return; }
      if (B.type === 'hop' && B.bounces > 5) { this.killBall(B, 'floor'); return; }
      if (Math.abs(B.x) > 12.3 || Math.abs(B.z) > HZ + 2.1) {
        if (!B.deflected) { this.killBall(B, 'wall'); return; }
        // keep a lofted deflection in the arena until it reaches the floor
        if (Math.abs(B.x) > 12.3) { B.x = Math.sign(B.x) * 12.3; B.vx *= -0.35; }
        if (Math.abs(B.z) > HZ + 2.1) { B.z = Math.sign(B.z) * (HZ + 2.1); B.vz *= -0.35; }
      }
      this.placeBallMesh(B); return;
    }
    // loose (dead) ball
    const BF = ballF();   // per-format ball feel (Sin City: e 0.625, Gordon 12/6 +25%)
    B.vh -= GRAV * DT; if (BF.drag < 1 && B.h > BALL_R + 0.02) { B.vx *= BF.drag; B.vz *= BF.drag; } B.x += B.vx * DT; B.z += B.vz * DT; B.h += B.vh * DT;
    if (B.h <= BALL_R) { B.h = BALL_R; if (Math.abs(B.vh) > BF.cut) { this.sfx.bounce(Math.min(1, Math.abs(B.vh) / 7)); B.vh = -B.vh * BF.e; } else B.vh = 0; B.vx *= BF.roll; B.vz *= BF.roll; }
    if (Math.abs(B.x) > 12) { B.x = Math.sign(B.x) * 12; B.vx = -B.vx * 0.5; }
    if (Math.abs(B.z) > HZ + 1.7) { B.z = Math.sign(B.z) * (HZ + 1.7); B.vz = -B.vz * 0.5; }
    const slow = Math.hypot(B.vx, B.vz) < 0.35 && B.h <= BALL_R + 0.01;
    if (slow) B.restF++; else B.restF = 0;
    // shaggers return balls that rolled out a side line, or sat out the back too long
    if (B.restF > 40 && (Math.abs(B.z) > HZ + 0.15 || (WC.on && Math.abs(B.x) > HX))) this.shag(B);
    else if (B.restF > 360 && Math.abs(B.x) > HX) this.shag(B);
    else if (B.restF > 90 && Math.abs(B.x) < 0.3 && !this.clothNZ()) { B.vx = (B.x === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(B.x)) * 2.2; B.restF = 0; }
    this.pickup(B);
    this.placeBallMesh(B);
  }
  // Cloth 31.13: the ball crew places a returned ball behind the team's attack line
  shag(B) { B.z = Math.sign(B.z || 1) * Math.min(Math.abs(B.z), HZ - 0.9); B.x = Math.sign(B.x || 1) * Math.max(this.clothNZ() ? ATK + 0.5 : 0, Math.min(Math.abs(B.x), HX - 1.0)); B.h = 1.4; B.vh = 2; B.vx = B.vz = 0; B.restF = 0; this.sparkle(B.x, 1.4, B.z); }
  pickup(B) {
    if (B.h > 1.1) return;
    let best = null, bd = 0.78;
    const rush = this.rushT < RULES.rushF && this.phase === 'play';
    const two = [null, null];
    for (const a of this.all) {
      if (!a.active || a.role !== 'in' || a.locked() || (a.state === 'air' && a.h > 1.2)) continue;
      // TWO BALLS: a holder may take a second (loose, never a rush ball) only while the side has more balls than live players
      if (a.held && (a.held2 || B.state === 'rest' || !(two[a.team] != null ? two[a.team] : (two[a.team] = this.twoOK(a.team))))) continue;
      if (B.state === 'rest') { if (!rush || (B.rushTeam !== a.team && B.rushTeam !== -2)) continue; }
      else if (this.clothNZ() ? B.x * a.side < -(WC.R.neutral - 0.05) : Math.sign(B.x) !== a.side && Math.abs(B.x) > 0.3) continue;   // Cloth: a ball in the neutral zone is in no team's possession, so either team may pick it up (1.4.2, 30.2)
      const d = Math.hypot(a.x - B.x, a.z - B.z) + (a.held ? 0.25 : 0); if (d < bd) { bd = d; best = a; }
    }
    if (best) { const wasRest = B.state === 'rest'; this.give(best, B); if (wasRest && WC.on) best.scoopF = MV.scoop; B.cleared = !wasRest; if (wasRest) this.ninaRushPick(best); if (wasRest && best === this.user) this.pop(best, 'CLEAR THE LINE', 'small cyan'); }
  }
  killBall(B, why) {
    if (B.pop) { const P = B.pop; B.state = 'loose'; this.resolvePop(B, null); B.pop = null; void P; }
    B.state = 'loose'; B.live = false; B.thrower = null; B.target = null; B.deflected = false;
    B.vx *= 0.45; B.vz *= 0.45; B.vh = Math.abs(B.vh) * 0.4 + 1.5;
  }
  nearestFoe(B) { let best = null, bd = 1e9; for (const f of this.inPlayers(1 - B.team)) { const d = Math.hypot(f.x - B.x, f.z - B.z); if (d < bd && !B.hitSet.has(f)) { bd = d; best = f; } } return best; }
  give(a, B) {
    // TWO BALLS: a second ball goes to the off hand and keeps the holder's plan (a called volley or follow-up still goes)
    const second = !!(a.held && a.held !== B && !a.held2);
    B.state = 'held'; B.holder = a; if (second) { a.held2 = B; this.awStat('twoPick'); } else a.held = B; B.team = a.team; B.vx = B.vz = B.vh = 0; B.live = false; B.claim = null; if (!second) a.ai.plan = null; a.ai.claimBall = null;
    for (const p of this.all) if (p.ai.press >= 0 && !(p.ai.react && p.ai.react.B.state === 'flight') && !this.balls.some(b => b.state === 'flight' && b.target === p)) p.ai.press = -1;
  }
  // TWO BALLS helpers. sideBalls: the team's balls in hand plus loose or resting on its half (the same tally as ball control, Burden and
  // Advantage, without balls in flight); twoOK: the extra pickup is allowed only while that outnumbers the team's live players.
  sideBalls(t) {
    let n = 0;
    for (const b of this.balls) {
      if (b.state === 'held' && b.holder) { if (b.holder.team === t) n++; continue; }
      if (b.state === 'flight' || Math.abs(b.x) < 0.3) continue;
      if ((b.x < 0 ? 0 : 1) === t) n++;
    }
    return n;
  }
  twoOK(t) { return this.sideBalls(t) > this.liveCount(t); }
  heldOf(a) { return a.held2 ? [a.held, a.held2] : (a.held ? [a.held] : []); }
  unhold(B) {
    // take a ball out of its holder's hands; the off-hand ball moves to the throwing hand
    const a = B.holder; B.holder = null; if (!a) return;
    if (a.held === B) { a.held = a.held2 || null; a.held2 = null; } else if (a.held2 === B) a.held2 = null;
  }
  ballHits() {
    // live balls against players, then ball against ball in the air (both go dead)
    for (const B of this.balls) {
      if (B.state !== 'flight' || B.type === 'pass' || B.pending) continue;
      for (const f of this.all) {
        if (!f.active || f.role !== 'in' || f.oob > 0 || B.hitSet.has(f)) continue;
        if (f.team === B.team && !B.deflected) continue;
        if (f.state === 'knock' || f.state === 'down' || f.state === 'ko' || f.state === 'hitstun') continue;
        // evading a ball you saw: the better the footwork, the smaller the target (beginner about 1.06x, elite about 0.76x)
        const dh = DODGE_HIT[f.state], fr = f.ai && f.ai.react, ev = fr && fr.aware && fr.B === B && fr.kind !== 'catch' && fr.kind !== 'block' && fr.kind !== 'freeze';
        const r = (0.4 * f.gs + 0.22) * (dh ? dh.r : 1) * (ev ? 1.3 - 0.6 * (f.rt || FB_BASE).foot : 1) * (B.ftueSure && f === B.target ? 1.7 : 1);
        if (Math.hypot(f.x - B.x, f.z - B.z) > r) continue;
        const top = (f.state === 'duck' ? 1.0 : (dh ? dh.top : 1.98)) * f.scale + f.h, bot = f.h - 0.1;
        if (B.h > top + 0.12 || B.h < bot) continue;
        if (!B.live) { this.killBall(B, 'notlive'); break; }
        this.contact(f, B); break;
      }
    }
    for (let i = 0; i < this.balls.length; i++) for (let j = i + 1; j < this.balls.length; j++) {
      const a = this.balls[i], b = this.balls[j];
      if (a.state !== 'flight' || b.state !== 'flight') continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) < 0.45 && Math.abs(a.h - b.h) < 0.45) {
        a.vx = -a.vx * 0.5; b.vx = -b.vx * 0.5; this.killBall(a, 'ball'); this.killBall(b, 'ball');
        this.spark((a.x + b.x) / 2, (a.h + b.h) / 2, (a.z + b.z) / 2, 1.2); this.ref('BALLS COLLIDE: DEAD'); this.sfx.bobble();
      }
    }
  }
  contact(f, B) {
    const thrower = B.thrower;
    if (B.ftueSlow && this.ftueCatchAssist(f, B)) return;
    if (f.team === B.team) {
      if (B.deflected && B.live && !f.held && f.state === 'catchready' && (this.wf || 0) - f.catchF <= TUNE.catchBobble) this.doCatch(f, B, true);
      return;
    }
    // P0j: a late athletic move (lean, spin, dive, matador) against a ball the player saw is a skill check at contact
    const fr = f.ai && f.ai.react;
    if (fr && fr.aware && fr.B === B && fr.done && DODGES.has(fr.kind) && f.state !== 'hitstun') {
      const base = { lean: 0.55, spin: 0.6, dive: 0.75, matador: 0.85 }[fr.kind], foot = (f.rt || FB_BASE).foot;
      if (Math.random() < base * (0.5 + 0.55 * foot)) { B.hitSet.add(f); this.awStat('evadeOK_' + this.dodgeTier(f)); if (!(B.byUser && this.ftueOn())) this.pop(f, 'MISS', 'tiny ' + (f.team === 0 ? 'gold sh0' : 'lime sh1')); return; }
      this.awStat('evadeFail_' + this.dodgeTier(f));
    }
    if (this.abEvade(f, B)) return;
    const crouched = f.state === 'duck';
    const headLine = f.h + (crouched ? 0.8 : 1.6) * f.scale;
    if (B.pop && f.team === B.pop.team && f.state === 'catchready' && ((this.wf || 0) - f.catchF) <= TUNE.catchBobble) { return this.doCatch(f, B, true); }
    if (RULES.headshot !== false && !B.pop && (B.h > headLine || B.forceHead)) {
      // direct headshot: dead ball, victim stays in. Standing headshot puts the thrower out.
      B.hitSet.add(f); B.vx *= -0.25; B.vz *= -0.25; B.vh = 4; this.killBall(B, 'head');
      this.spark(B.x, B.h, B.z, 1.3); this.hitstop = 4; f.shake = 8; f.shakeMax = 8;
      if (!crouched && thrower && thrower.role === 'in') {
        this.popBrush('HEADSHOT!', 'THROWER OUT', 'red'); this.stats.headshots++; this.sfx.vo('vo_headshot', 2);
        this.eliminate(thrower, 'headshot');
      } else this.pop(f, 'HEADSHOT: NO CALL', 'small');
      return;
    }
    const fv = f.facingVec(); const bl = Math.hypot(B.vx, B.vz) || 1;
    const facingOK = (fv[0] * -B.vx / bl + fv[1] * -B.vz / bl) > Math.cos(100 * DEG);
    if (facingOK && f.state === 'catchready') {
      const age = (this.wf || 0) - f.catchF;
      if (age <= TUNE.catchBobble + (f.held2 && !this.noBlock ? TWO.blockWin : 0)) return f.held ? (this.noBlock ? this.wcNoBlockHit(f, B) : this.block(f, B, true)) : this.doCatch(f, B, age <= TUNE.catchClean);   // TWO BALLS: both hands up, a slightly longer timed block
    }
    const R = f.ai && f.ai.react && f.ai.react.B === B ? f.ai.react : null;
    if (R && !R.aware && (f.state === 'catchready' || f.state === 'duck')) this.awStat('unawareReacted');
    if (f.held && this.aiPlays(f) && !(R && R.aware && R.kind === 'block')) return this.applyHit(f, B);   // an unaware holder never raised the ball
    if (f.held && this.noBlock) return this.wcNoBlockHit(f, B);   // No-Blocking: a held ball does not protect you
    if (f.held && facingOK && !f.locked()) {
      this.awStat('blockTry');
      const comp = (f.rt || FB_BASE).comp;
      if (Math.random() < Math.min(0.98, this.abBlockP(f, this.aiPlays(f) ? 0.8 + 0.18 * comp : 0.6) + (f.held2 ? TWO.blockP : 0))) { this.awStat('blockOK'); return this.block(f, B, false); }   // TWO BALLS: a wider shield
      // the blocking ball is knocked loose: that counts as out
      this.ref('BLOCK DROPPED'); return this.applyHit(f, B);
    }
    if (facingOK && !f.locked() && !f.held && f.state !== 'air' && f.state !== 'duck') { B.pending = { a: f, f: TUNE.catchLate, start: this.wf || 0 }; return; }
    this.applyHit(f, B);
  }
  block(f, B, timed) {
    B.hitSet.add(f); B.vx = -B.vx * 0.3 + (this.ruleRandom() - 0.5) * 2; B.vz = -B.vz * 0.3 + (this.ruleRandom() - 0.5) * 2;
    const loft = timed || this.ruleRandom() < 0.45; B.vh = loft ? 6.5 : 3; B.grav = GRAV;
    B.state = 'flight'; B.live = true; B.pending = null; B.deflected = true; B.defSide = f.side; B.type = 'normal'; B.power = false;
    B.target = this.nearestFoe(B); this.noticeThrow(B);
    f.set('block'); this.hitstop = 4; this.spark(B.x, B.h, B.z, 1.2); this.pop(f, f.held2 ? 'DOUBLE BLOCK!' : 'BLOCK!', f.team === 0 ? 'gold' : 'lime'); this.sfx.block(); if (f.held2) this.awStat('twoBlock');
    if (f.team === 0) { this.stats.blocks++; this.addScore(60); }
  }
  doCatch(f, B, clean) {
    const thrower = B.thrower;
    if (f.team === 1 && this.AB && this.AB.tens && thrower && thrower.team !== f.team) clean = true;   // TENS ACROSS THE BOARD: the best hands never bobble
    if (thrower && thrower.team === f.team) { this.give(f, B); B.cleared = true; f.set('catch'); this.sfx.catch(); this.pop(f, 'SECURED', 'small ' + (f.team === 0 ? 'gold sh0' : 'lime sh1')); return; }
    if (f.team === 0) this.cheer(f.key);
    const save = !!(B.pop && B.pop.team === f.team && RULES.saveOnTeammateCatch); let saved = [];
    if (B.pop && B.pop.team === f.team) saved = this.resolvePop(B, f) || [];
    this.give(f, B); B.squash = 1; B.cleared = true;
    f.set(clean ? 'catch' : 'bobble');
    f.x += f.side * 0.2; this.clampAthlete(f);
    this.hitstop = 6; f.flashF = clean ? 4 : 2; this.ringFx(f, clean ? '#ffffff' : '#ffc83d'); this.catchFlash(f); if (f.team === 0 || f === this.user) this.punch(f.x, f.z, 1);
    this.sfx.catch(); if (f === this.user) this.haptic(clean ? [18, 30, 28] : 22);
    this.abOnCatch(f);
    if (this.aiPlays(f)) { this.awStat('catchOK_' + f.arch); f.ai.react = null; f.ai.plan = { k: 'throw' }; f.ai.delay = 8 + ((Math.random() * 10) | 0); f.ai.t = 0; }   // catch, then answer right away
    this.crowdReact(f.team === 0 ? (this.liveCount(0) === 1 ? 'clutch' : 'catch') : 'oppcatch');
    // every team catch the stats count is one event (a save is recorded as the save); WebKit sim 10/27 found one catch with no event
    const cev = f.team === 0 && !save ? this.mev('catch', f, { you: f === this.user, out: thrower && thrower.role === 'in' ? thrower.name : '' }) : null;   // dot 10/27: name an out only if the thrower was in play
    if (f.team === 0) { this.stats.catches++; this.addScore(clean ? 150 : 90); } else this.breakCombo();
    for (const m of this.queue[f.team] || []) m.cheerT = 45;   // the teammates waiting outside the sideline throw their arms up
    if (thrower && thrower.role === 'in') { this.quietPop = save ? thrower : null; this.eliminate(thrower, 'caught'); this.quietPop = null; }
    this.addMomentum(f.team, 0.12);
    // the first teammate in the outline comes back in
    const q = this.queue[f.team];
    let back = null;
    if (q.length) {
      const r = q.shift(); back = r; r.role = 'returning'; r.backF = 0; r.h = 0; r.vh = r.vx = r.vz = 0; r.popScale = 1; r.knock = null; r.shake = 0; r.set('walk');
      if (WC.on) {
        // World Champions catch-back beat (DESIGN-ASSESSMENT #3, WDBF Foam 22 to 23): a short hit-stop, the catcher flashes, the teammate SPRINTS in
        // from the queue tagged "#N BACK IN", and consecutive Team USA catch-backs count a CHAIN with a rising catch pitch
        this.hitstop = this.rm ? 2 : 5; r.sprintBack = true; if (f.team === 0) this.sfx.smp('wc_catch_back', 0.8); else this.pop(r, '#' + r.num + ' BACK IN', 'small lime sh1');
        const ch = f.team === 0 ? (this.wcChain = (this.wcChain || 0) + 1) : 0;
        // Team USA: the CATCH-BACK burst says CATCH! and #N IS BACK IN (after the SAVE! sequence on a save); the opponent keeps the plain banner
        if (f.team === 0) { if (!save) this.wcxCatchBack(r.num, ch); else { const n = r.num; clearTimeout(this._wcxCBT); this._wcxCBT = setTimeout(() => { if (this.phase === 'play') this.wcxCatchBack(n, ch); }, 1440); } }
        else if (!save) this.popBrush('CATCH!', `#${r.num} BACK IN`, 'lime');
        if (ch >= 2) { this.sfx.smp('catch', 0.5, Math.min(1.6, 1 + 0.12 * (ch - 1)), 0.08); this.sfx.roar(Math.min(1, 0.35 + 0.15 * ch)); }
        this.qaLog('catchBack', { team: f.team, num: r.num, chain: ch });
      } else if (!save) this.popBrush('CATCH!', `${r.name} ${r.num} BACK IN`, f.team === 0 ? '' : 'lime');
      if (f.team === 0) this.stats.backIn++;
      this.layoutQueue(f.team);
    } else if (save) { /* the sequence below says it */ } else if (f.team === 0) this.popBrush(clean ? 'CATCH!' : 'BOBBLE!', thrower ? `${thrower.name} OUT` : '', ''); else this.pop(f, 'CATCH!', 'lime');
    if (cev && back) { cev.kind = 'catchBack'; cev.back = back.name; }
    this.ftueOnCatch(f, back);
    if (WC.on && back && f.team === 0) this.wcTeach('catch', 'CATCH = BACK IN', 'Your catch put their thrower out and brought ' + back.name + ' back. Catches win games.');
    if (save) { const cl = f.team === 0 ? 'gold' : 'lime'; this.calloutSeq([{ t: 'SAVE!', sub: (saved.length ? saved.map(v => v.name).join(' AND ') + (saved.length > 1 ? ' STAY IN' : ' STAYS IN') : 'CAUGHT OFF THE DEFLECTION'), cls: cl, dur: 1.05 }, { t: (thrower ? thrower.name : 'THROWER') + ' OUT', sub: 'CAUGHT OFF THE DEFLECTION', cls: 'red', dur: 1.0 }].concat(back && !(WC.on && f.team === 0) ? [{ t: 'BACK IN', sub: WC.on ? back.name : `${back.name} ${back.num}`, cls: cl, dur: 1.1 }] : [])); this.qaLog('saveSeq', { steps: back ? 3 : 2 }); }
    this.checkTide();
    this.renderLive();
    this.say(`${f.name} catches. ${thrower ? thrower.name + ' is out.' : ''}`);
  }
  popUp(f, B, why) {
    // "A ball that is deflected is still a live ball": it pops up off the body (or the dropped block) and stays live until the floor, a wall, an out player or the center line
    const sp = Math.hypot(B.vx, B.vz) || 1, ux = B.vx / sp, uz = B.vz / sp;
    B.state = 'flight'; B.live = true; B.crossed = true; B.deflected = true; B.defSide = f.side; B.type = 'normal'; B.power = false; B.grav = GRAV; B.pending = null;
    B.vx = ux * (1.2 + Math.random() * 1.6) + (Math.random() - 0.5) * 2.2; B.vz = uz * 0.8 + (Math.random() - 0.5) * 2.6; B.vh = 5.2 + Math.random() * 2.2; B.h = Math.max(B.h, 1.0);
    const P = B.pop || (B.pop = { team: f.team, victims: [], saved: false, t0: this.frame, thrower: B.thrower, byUser: !!B.byUser });
    if (!P.victims.includes(f)) P.victims.push(f);
    f.set('stagger'); f.vx = f.vz = 0; f.pendingOut = B; f.pendWhy = why;
    this.hitstop = Math.max(this.hitstop, this.rm ? 2 : 7); this.sfx.smp('deflect_pop', 0.9); this.spark(B.x, B.h, B.z, 1.4);
    this.pop(f, 'LIVE!', 'small ' + (f.team === 0 ? 'gold sh0' : 'lime sh1'));
    // landing spot: where the ball comes down, so players and people can read it
    const tl = (B.vh + Math.sqrt(B.vh * B.vh + 2 * GRAV * Math.max(0, B.h - BALL_R))) / GRAV; B.land = { x: B.x + B.vx * tl, z: B.z + B.vz * tl, f: (this.wf || 0) + Math.round(tl * 60) };
    this.awStat('popups');
    // touch players: control jumps to the nearest teammate under a falling pop-up, so a save is one CATCH tap away (dot 10/26)
    if (f.team === 0 && !this.simAll && this.root.classList.contains('has-touch') && this.user) { const c = this.inPlayers(0).filter(m => m !== f && !m.held && m.state !== 'stagger').sort((p, q) => Math.hypot(p.x - B.land.x, p.z - B.land.z) - Math.hypot(q.x - B.land.x, q.z - B.land.z))[0]; if (c && c !== this.user && Math.hypot(c.x - B.land.x, c.z - B.land.z) < 3.4 && Math.hypot(c.x - B.land.x, c.z - B.land.z) + 0.6 < Math.hypot(this.user.x - B.land.x, this.user.z - B.land.z)) { this.user = c; this.pop(c, 'YOU: SAVE IT', 'small gold sh0'); } }
    // aware teammates near the landing spot go for the save; unaware ones do not react and can be hit by it
    for (const m of this.teams[f.team]) {
      if (m === f || !this.aiPlays(m) || m.held || m.state === 'stagger') continue;
      const d = Math.hypot(m.x - B.land.x, m.z - B.land.z); if (d > 3.4) continue;
      const r = m.rt || FB_BASE; const aware = Math.random() < clampR(this.viewOf(m, B.x, B.z) * (0.35 + 0.6 * r.aware) * (1 + (this.momLift ? this.momLift(m) : 0)));
      if (!aware) { this.awStat('popUnaware'); continue; }
      this.awStat('popAware');
      m.ai.react = { B, aware: true, kind: 'save', at: (this.wf || 0) + 3, impactF: B.land.f, tx: B.land.x, tz: B.land.z };
      m.ai.press = Math.max((this.wf || 0) + 4, B.land.f - 12 - Math.round((1 - r.catch) * 4));
      this.pop(m, '!', 'tiny ' + (m.team === 0 ? 'gold sh0' : 'lime sh1'));
    }
  }
  resolvePop(B, saver) {
    const P = B.pop; if (!P) return; B.pop = null; B.land = null;
    const victims = P.victims.filter(v => v.pendingOut === B);
    for (const v of victims) { v.pendingOut = null; }
    if (saver && RULES.saveOnTeammateCatch) {
      // confirmed by Gordon 2026-10-26 ("that is in the rules"): a teammate catching a deflection off a hit player before the floor saves that player and puts the thrower out
      for (const v of victims) { if (v.role === 'in') v.set('idle'); }
      if (saver.team === 0) this.mev('save', saver, { you: saver === this.user, saved: victims.map(v => v.name), out: P.thrower && P.thrower.role === 'in' && P.thrower.team !== saver.team ? P.thrower.name : '' }); this.awStat('saves'); if (saver.team === 0) this.stats.saves = (this.stats.saves || 0) + 1; this.bigMoment('save', saver.team, saver, true);
      return victims;
    }
    const gone = victims.filter(v => v.role === 'in');
    if (P.team === 1 && gone.length && P.thrower && P.thrower.team === 0) this.mev(gone.length >= 2 ? 'double' : 'out', P.thrower, { you: !!P.byUser, victims: gone.map(v => v.name) });
    for (const v of victims) if (v.role === 'in') this.eliminate(v, v.pendWhy || 'hit');
    if (victims.length >= 2 && P.team === 1) this.stats.doubles = (this.stats.doubles || 0) + 1;
    if (victims.length >= 2) { this.awStat(victims.length >= 3 ? 'triples' : 'doubles'); this.bigMoment(victims.length >= 3 ? 'triple' : 'double', 1 - P.team, victims[victims.length - 1]); }
  }
  applyHit(f, B) {
    const thr0 = B.thrower;   // killBall clears B.thrower; the counter call needs it (Bangkok #5)
    if (B.thrower && B.thrower.team === 0) this.cheer(B.thrower.key);
    const power = B.power || B.type === 'zig';
    // P0g: sometimes the ball pops up off the body and stays live (more off softer hits that land high on the body, never on a headshot)
    const rel = (B.h - f.h) / (2 * (f.scale || 1)), popP = 0.06 + (power ? 0.04 : 0.1) * Math.min(1, Math.max(0, rel)) + (B.pop ? 0.05 : 0);
    if ((this.forcePop > 0 ? (this.forcePop--, true) : Math.random() < popP) && (!B.pop || B.pop.victims.length < 3)) { /* forcePop is a QA hook */ B.hitSet.add(f); if (B.thrower && B.thrower.team === 1 - f.team) { /* stats count the pop as a hit */ } this.sfx.hit(false); this.popUp(f, B, power ? 'power' : 'hit'); return; }
    if (B.pop && B.pop.team === f.team) {
      // a live pop-up hitting another teammate: that player is out too (double and triple outs)
      B.hitSet.add(f); if (!B.pop.victims.includes(f)) B.pop.victims.push(f); f.pendingOut = B; f.pendWhy = 'hit';
      this.sfx.hit(false); this.spark(B.x, B.h, B.z, 1.6); this.killBall(B, 'hit'); return;
    }
    B.hitSet.add(f);
    // bug fix (MOVES.md): a plain out froze longer (hsKO 12) than a power out (8). Now plain 5, power 8, and the game-winning out 12 plus slow-mo
    const lastOut = this.inPlayers(f.team).length <= 1;
    this.hitstop = this.rm ? (lastOut ? 8 : power ? 5 : 3) : (lastOut ? TUNE.hsKO : power ? TUNE.hsPower : TUNE.hsNormal);   // reduced motion keeps a shorter, still scaled stop (3/5/8)
    if (lastOut) this.slowS = TUNE.koSlowS;
    f.shake = this.hitstop + 6; f.shakeMax = f.shake;
    if (!this.rm) { if (power) this.shakeScreen(7, 16); else this.shakeScreen(4, 10); }
    this.spark(B.x, B.h, B.z, power ? 2.6 : 1.8); this.impact(B.x, B.h, B.z, power, B.thrower ? B.thrower.team : 1 - f.team);
    if (power) f.flashF = 4;   // flash-safety rule: the power-hit flash is on the hit player's sprite, never the full screen
    this.sfx.hit(power); if (power || B.heavy) this.sfx.bigHit();
    if (this.aiPlays(f)) { const tr = this.dodgeTier(f); this.awStat('hitTaken_' + tr); const R = f.ai.react; if (R && R.B === B && R.aware && R.kind !== 'catch' && R.kind !== 'block') this.awStat('evHit_' + tr); }
    if (B.thrower && this.aiPlays(B.thrower)) { this.awStat('hit_' + B.thrower.arch); if (B.sync) this.awStat('syncHits'); else this.awStat('singleHits'); if (B.fakeShot) this.awStat('fakeShotHits'); }
    if (f === this.user) this.haptic([45, 35, 70]); else if (B.thrower === this.user) this.haptic(power ? [24, 20, 30] : 16);
    const dir = Math.sign(B.vx) || -f.side;
    // the ball goes dead off the hit
    B.vx = -B.vx * 0.18 + (Math.random() - 0.5) * 2; B.vz = -B.vz * 0.18 + (Math.random() - 0.5) * 2; B.vh = 6; this.killBall(B, 'hit'); B.vh = 6;
    B.squash = 1;
    if (f.team === 1) { this.stats.hits++; this.addScore(power ? 200 : 100); } else this.breakCombo();
    if (f.team === 1 && f.role === 'in' && B.thrower && B.thrower.team === 0) this.mev('out', B.thrower, { you: !!B.byUser, victims: [f.name] });
    if (f.team === 1 && B.byUser) this.ftueOnHit(this.user, B);
    this.eliminate(f, power ? 'power' : 'hit', dir);
    if (WC.on && thr0 && thr0.team !== f.team && f.relF != null && this.frame - f.relF <= 120) this.wcCounterCall(thr0);   // Bangkok 2026 study: name the counter
  }
  wcCounterCall(t) {
    // a hit on a player within 2 s of that player's own release (the answer's flight included) is a COUNTER; two by the same team inside 1.5 s is a DOUBLE COUNTER
    const w = this.wcCtr, dbl = w && w.team === t.team && this.frame - w.f <= 90;
    this.wcCtr = { team: t.team, f: this.frame };
    if (dbl) { this.wcCtr = null; this.popBrush('DOUBLE COUNTER', t.team === 0 ? 'TWO THROWERS PUNISHED' : 'THEY HIT BACK TWICE', t.team === 0 ? 'gold' : 'red', 0.3, 1.2); this.crowdReact(t.team === 0 ? 'bigplus' : 'bigminus'); }
    else this.pop(t, 'COUNTER!', t.team === 0 ? 'gold' : 'red');
    this.qaLog('counter', { team: t.team, dbl: !!dbl });
  }
  eliminate(a, why, dir) {
    if (a.role !== 'in') return;
    if (WC.on && this.wcPlayN && this.wcPlayN.team === a.team && a.held) this.wcPlayN.throws += a.held2 ? 2 : 1;   // Cloth 18.9: a holder out before an attempt: every ball in their control counts as thrown
    for (const b of this.heldOf(a)) { b.holder = null; b.state = 'loose'; b.live = false; b.vh = 4; b.vx = (dir || -a.side) * 1.5; b.vz = (Math.random() - 0.5) * 2 + (b === a.held2 ? 1.2 : 0); b.cleared = true; }
    a.held = null; a.held2 = null;
    // the outline slot is reserved at elimination (FIFO), whatever each exit animation takes; a catch can return a player still leaving
    a.outOrder = ++this.outSequence; this.queue[a.team].push(a); this.layoutQueue(a.team);
    a.role = 'gone'; a.oob = 0; a.ai.press = -1; a.ai.claimBall = null; this.sfx.whistle();
    if (WC.on && a.team === 0) this.wcChain = 0;   // a Team USA out ends the catch-back chain
    dir = dir || -a.side;
    if (why === 'power') { a.knock = {}; a.vx = dir * 7; a.vz = (Math.random() - 0.5) * 2; a.vh = 6; a.h = 0.05; a.set('knock'); }
    else if (why === 'hit') { a.knock = { dx: dir * 0.8, dz: 0 }; a.set('hitstun'); }
    else a.set('ko');
    this.staffSignal(a);
    if (a.team === 1) { this.stats.kos++; this.addScore(why === 'caught' ? 150 : 120); }
    if (why !== 'caught') this.crowdReact(a.team === 1 ? (why === 'power' ? 'bigplus' : 'plus') : (why === 'power' ? 'bigminus' : 'minus'));
    this.checkTide();
    if ((why === 'power' || why === 'hit') && (a.team === 1 || a === this.user)) this.punch(a.x, a.z, why === 'power' ? 1.2 : 0.7);
    const call = { playn: 'PLAY N: OUT', hit: 'OUT!', power: 'OUT!', caught: 'CAUGHT: OUT', headshot: 'THROWER OUT', line: 'LINE: OUT', side: 'OUT OF BOUNDS', oob: 'OUT: 10 S' }[why] || 'OUT!';
    if (this.quietPop !== a) this.pop(a, call, a.team === 0 ? 'red' : 'lime');
    if (a.team === 1 && (why === 'hit') && Math.random() < 0.35) setTimeout(() => { if (this.phase === 'play') { this.pop(a, 'HONOR CALL', 'small lime'); this.sfx.smp('crowd_handup', 0.45); } }, 500);
    this.sfx.ko();
    if (a === this.user) { setTimeout(() => this.switchUser(false), 0); this.ftueUserOut(); }
    if (WC.on && this.sudden && !this.over && this.phase === 'play') { this.popCenter('SUDDEN DEATH!', 'big red'); this.gameOver(1 - a.team); }
    else if (this.sudden && !this.over && !WC.on) { this.lastGameWinner = 1 - a.team; this.points[1 - a.team]++; this.phase = 'gameover'; this.gameEndT = 0; this.popCenter('SUDDEN DEATH!', 'big red'); }
    this.renderLive();
  }
  koStep(a) {
    if (a.state !== 'ko') {
      // physics for knock and hitstun while gone
      if (a.state === 'knock') { a.vh -= GRAV * DT; a.h += a.vh * DT; a.x += a.vx * DT; a.z += a.vz * DT; if (a.h <= 0) { a.h = 0; a.set('down'); this.dust(a, 5); } }
      else if (a.state === 'hitstun') { if (a.knock && a.st < 12) { a.x += a.knock.dx / 12; a.z += a.knock.dz / 12; } if (a.st >= (WC.on ? MV.hitstun : 22)) a.set('ko'); }
      else if (a.state === 'down') { if (a.st >= 24) a.set('ko'); }
      else a.set('ko');
      return;
    }
    if (a.st === 1) this.burst(a.x, 1.2, a.z, '#ffffff', 10);
    if (a.st < 36) { a.h = Math.min(2.2, a.h + 0.06); if (a.st % 4 === 0) this.sparkle(a.x + (Math.random() - 0.5) * 0.8, a.h + 1 + Math.random(), a.z); }
    if (a.st === 36) { this.burst(a.x, a.h + 1, a.z, a.team === 0 ? '#ffc83d' : OPPC.sig, 20); }
    if (a.st > 36 && a.st <= 44) a.popScale = Math.max(0, 1 - (a.st - 36) / 8);
    if (a.st === 50) {
      // join the outline queue in order of arrival, on the far side line beside our half
      a.role = 'outline'; a.h = 0; a.popScale = 1; a.vx = a.vz = 0;
      this.layoutQueue(a.team);
      a.x = a.qx; a.z = a.qz - 0.8; a.set('walkin'); this.burst(a.x, 1, a.z, '#ffffff', 8);
      this.renderLive();
    }
  }
  layoutQueue(team) {
    // World Champions (FORMATIONS.md s6, the real Worlds placement): the queue stands about 1.3 m outside the far sideline in a short file from the
    // team's own back corner forward, clear of the touch buttons; Sin City keeps its line
    if (WC.on) { this.queue[team].forEach((a, i) => { const s = a.side; a.qx = s * (HX - 0.4 - i * 0.75); a.qz = -(HZ + 1.3); }); return; }
    this.queue[team].forEach((a, i) => { const s = a.side; a.qx = s * (HX - 0.5 - i * 0.95); a.qz = -(HZ + 1.0); });
  }

  // ------------------------------------------------ rules per tick
  rules() {
    if (this.phase !== 'play') return;
    if (this.rushT < RULES.rushF) { this.rushT++; if (this.rushT >= RULES.rushF || !this.balls.some(b => b.state === 'rest')) this.endRush(); }
    // clocks (World Champions: match clock plus the WDBF set clock)
    if (WC.on) { if (this.wcClocks()) return; }
    else if (!this.ot) {
      const before = this.clock; this.clock -= DT;
      this.bigCountdown(before, this.clock);
      if (this.clock <= 0) { this.clock = 0; return this.timeUp(); }
    } else if (!this.sudden) {
      const before = this.otClock; this.otClock -= DT;
      this.bigCountdown(before, this.otClock);
      if (this.otClock <= 0) { this.otClock = 0; return this.otExpire(); }
    }
    // attack line clearing
    for (const b of this.balls) if (b.state === 'held' && !b.cleared && b.holder.x * b.holder.side >= ATK) { b.cleared = true; if (b.holder === this.user) this.pop(b.holder, 'CLEARED', 'small cyan'); }
    // player violations: center line after the rush (Cloth: the opponent's neutral zone line), side lines
    const nz = this.clothNZ();
    if (this.wcResetWatch) this.clothResetWatch();   // Cloth 9.10.2
    for (const a of this.all) if (a.active && a.role === 'in' && a.oob === 0) {
      if (this.rushT >= RULES.rushF && (nz ? a.h <= 0.001 && a.x * a.side + nz < -0.05 : a.x * a.side < -0.05)) { this.eliminate(a, 'line'); if (nz) this.clothLineCall(a); else if (a === this.user) this.popCenter('CENTER LINE: OUT', 'big red', 0.36); }   // Cloth 26.4: grounded on their neutral zone line (an airborne attack may cross it, 28.1, and is called where it lands)
      else if (Math.abs(a.z) > HZ + 0.2 && Math.abs(a.x) < HX) { this.eliminate(a, 'side'); if (a === this.user) this.popCenter('SIDE LINE: OUT', 'big red', 0.36); }
    }
    // ball control (Gordon 2026-10-26): a team has ball control while 3 or more balls are ON ITS SIDE
    // (held by its players, including out of bounds, or loose/in the air over its half); the 15 s count
    // starts the instant it reaches 3 and resets when it drops to 2 or fewer. Rush balls on the center line count for no one.
    const held = [0, 0];
    for (const b of this.balls) {
      if (b.state === 'held' && b.holder) { held[b.holder.team]++; continue; }
      if (b.state === 'rest' && Math.abs(b.x) < 0.5) continue;
      if (Math.abs(b.x) < 0.05) continue;
      held[b.x < 0 ? 0 : 1]++;
    }
    const mj = TAC2_MAJ(), maj = WC.on ? -2 : (held[0] >= mj ? 0 : (held[1] >= mj ? 1 : -1));
    if (WC.on) this.wcBurden();   // World Champions: Foam Burden or Cloth Advantage (WDBF 2026) instead of Sin City ball control
    if (WC.on) { const m = this.mom || 0; this.wcChantOn = ME() === 'usa' && (this.wcChantOn ? m > 0.2 : m > 0.45); this.sfx.wcChant(this.wcChantOn && !this.paused); }   // the U-S-A chant: Team USA only
    else if (maj < 0 || maj !== this.ctlTeam) { if (this.ctlTeam >= 0 && maj < 0) this.$.ctl.hidden = true; this.ctlTeam = maj; this.ctlT = 0; this.lastCtlSec = -1; this.ctlCountdown(0); }
    if (!WC.on && maj >= 0) {
      this.ctlT += DT; const left = Math.max(0, Math.ceil(RULES.control - this.ctlT));
      if (left !== this.lastCtlSec) {
        this.lastCtlSec = left; this.$.ctl.hidden = false; this.$.ctl.className = 'fbg-ctl t' + maj; this.$.ctl.innerHTML = `${maj === 0 ? esc(HOMEN()) : '' + this.opp.short + ''} BALL CONTROL <b>${left}</b>`;
        // 10 to 4 counts quietly on the HUD chip; 3, 2, 1 get the big brand numeral, the announcer and a rising tick
        if (left <= 3 && left > 0) this.ctlCountdown(left, maj);
      }
      if (this.ctlT >= RULES.control) this.controlViolation(maj);
    }
    // phase two: the GLITCH KING powers up when his team is down to 3
    if (!this.p2 && this.opp.p2 !== false && this.liveCount(1) <= 3 && this.boss.role === 'in') { this.p2 = true; this.cheer('*p2'); this.popBrush('PHASE TWO!', 'THE GLITCH KING POWERS UP', 'red'); this.sfx.stinger(); this.sfx.vo('vo_phase2', 3); this.$.boss.classList.add('on'); this.aura(this.boss); }
    if (this.p2) this.$.bossI.style.transform = `scaleX(${this.liveCount(1) / 8})`;
    // game over
    const l0 = this.liveCount(0), l1 = this.liveCount(1);
    if (l0 === 0 || l1 === 0) this.gameOver(l0 === 0 ? 1 : 0);
  }
  showLanes(on) {
    // each team's right-hand side as it faces the other team: FINAL BOSS (left end) is the near half, THE GLITCHES (right end) the far half
    if (this.lanes && this.lanesHX !== HX) { for (const m of this.lanes) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } this.lanes = null; }   // the court length changed (Women's Foam)
    if (!this.lanes) {
      this.lanesHX = HX;
      this.lanes = [0, 1].map(t => { const m = new THREE.Mesh(new THREE.PlaneGeometry(HX, HZ - 0.3), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0 }));
        m.rotation.x = -Math.PI / 2; m.position.set(t === 0 ? -HX / 2 : HX / 2, 0.009, t === 0 ? (HZ + 0.3) / 2 : -(HZ + 0.3) / 2); m.renderOrder = 2; m.visible = false; this.scene.add(m); return m; });
    }
    { const fl = WC.on && WC.fmt === 'cloth' ? -1 : 1; this.lanes[0].position.z = fl * (HZ + 0.3) / 2; this.lanes[1].position.z = -fl * (HZ + 0.3) / 2; }
    this.lanesOn = on; this.lanes[0].material.color.set(this.kit && this.kit.accent || '#ffc83d'); this.lanes[1].material.color.set(OPPC.sig);
    for (const m of this.lanes) m.visible = on;
  }
  endRush() {
    if (this.lanes) this.showLanes(false);
    this.rushT = RULES.rushF;
    this.rushF0 = this.frame - this.rushT;   // the whistle frame (Cloth's first attack is timed from it)
    if (this.clothNZ()) { for (const b of this.balls) if (b.state === 'rest') { b.state = 'loose'; b.vx = b.vz = b.vh = 0; b.restF = 0; } return; }   // Cloth 13.11.2: an unclaimed ball stays on the center line, open to either team
    for (const b of this.balls) if (b.state === 'rest') { b.state = 'loose'; b.vx = (b.rushTeam === 0 ? -1 : b.rushTeam === 1 ? 1 : (Math.random() < 0.5 ? -1 : 1)) * 2.6; b.vh = 1.5; }
  }
  controlViolation(t) {
    this.popCenter('BALL CONTROL: VIOLATION', 'big red', 0.36); this.ref('Every ball goes to the other side'); this.sfx.buzz();
    const other = 1 - t; let k = 0;
    // dot 10/26: play stops on a violation, so every pending interaction is settled once BEFORE the balls move: a late-catch window or an airborne
    // deflection awaiting a save is void (no catch, no out, the deflected player stays in); no dead, relocated ball can resolve later
    for (const b of this.balls) this.settleBall(b);
    // Gordon 2026-10-26 + rulebook: on a violation the other team gets ALL the balls, wherever they are
    for (const b of this.balls) {
      if (b.holder) this.unhold(b);
      b.state = 'loose'; b.live = false; b.cleared = true; b.thrower = null; b.team = -1; b.x = (other === 0 ? -1 : 1) * (4 + (k % 3)); b.z = -3 + k * 1.5; b.h = 1.2; b.vh = 2; b.vx = b.vz = 0; k++;
    }
    this.qaLog('violation', { team: t });
    this.ctlTeam = -1; this.ctlT = 0; this.$.ctl.hidden = true; this.ctlCountdown(0);
  }
  ctlCountdown(n, team) {
    // Gordon 2026-10-26: a vocal and visual 3, 2, 1 when the ball control clock is down to 3 seconds
    const el = this.$.cd; if (!el) return;
    if (!n) { if (this.wcxRingOn) this.wcxBurdenEnd(false); if (this.wcSqueeze) { this.wcSqueeze = false; this.root.classList.remove('wc-squeeze', 'wc-sq0', 'wc-sq1'); } if (!el.hidden) { el.hidden = true; el.classList.remove('go'); this.root.classList.remove('cd-on'); } return; }
    const mine = team === 0; // the player is always on FINAL BOSS
    if (!this.wcxRingOn) {   // World Champions Foam Burden shows its ring instead of the disc
      this.root.classList.add('cd-on');
      el.className = 'fbg-cd t' + team + (mine ? ' mine' : ' theirs'); el.hidden = false;
      this.$.cdN.textContent = String(n);
      this.$.cdT.textContent = mine ? 'THROW IT!' : 'THEY MUST THROW';
      void el.offsetWidth; el.classList.add('go');
    }
    this.sfx.smp('tick_' + n, 0.9); if (!this.wcVoiced) this.sfx.vo(['', 'vo_one', 'vo_two', 'vo_three'][n], 5);   // World Champions Burden says its own count
    if (mine) this.haptic(n === 1 ? [30, 40, 30] : 18);
    this.say(n + '. ' + (mine ? 'Throw it.' : 'They must throw.'));
    this.qaLog('cd', { n, team, left: +(RULES.control - this.ctlT).toFixed(3) });
  }
  bigCountdown(before, now) {
    const s = Math.ceil(now);
    if (now <= 10 && s !== Math.ceil(before) && s > 0) { this.popCenter(String(s), 'big gold', 0.5); this.sfx.tick(); }
  }
  gameOver(w) {
    if (this.phase !== 'play') return;
    this.ctlCountdown(0);
    const before = this.points[0] - this.points[1];
    this.points[w] += WC.on ? WC.R.setWin : 1; this.lastGameWinner = w; if (WC.on && this.wcS) this.wcS.played.push(w);
    const after = this.points[0] - this.points[1];
    this.phase = 'gameover'; this.gameEndT = 0;
    if (WC.on) this.popBrush('SET!', (w === 0 ? WC.home.name : this.opp.short) + ' +' + WC.R.setWin + (WC.R.setWin > 1 ? ' POINTS' : ' POINT'), w === 0 ? '' : 'lime');
    else this.popBrush('GAME!', w === 0 ? 'POINT ' + HOMEN() : 'POINT ' + this.opp.short, w === 0 ? '' : 'lime');
    if (before < 0 && after >= 0) { this.crowdReact('lead'); this.ref(after > 0 ? HOMEN() + ' takes the lead' : 'All square'); }
    else if (before > 0 && after <= 0) { this.crowdReact('opplead'); this.ref(after < 0 ? '' + this.opp.name + ' take the lead' : 'All square'); }
    else this.crowdReact(w === 0 ? 'gamewin' : 'gamelose');
    if (!(before < 0 && after >= 0)) this.sfx.vo(w === 0 ? 'vo_point_fb' : 'vo_point_gl', 2);
    this.sfx.buzz();
    this.updateHUD(true);
  }
  timeUp() {
    this.popCenter('TIME! GAME VOID', 'big red'); this.sfx.buzz();
    const [p0, p1] = this.points;
    if (p0 !== p1) return this.endMatch({ win: p0 > p1, time: true, msg: p0 > p1 ? `Time. ${HOMEN()} takes the match, ${p0} games to ${p1}.` : `Time. ${this.opp.name} take it, ${p1} games to ${p0}.` });
    // tied: overtime game, then sudden death
    this.ot = true; this.otClock = RULES.ot;
    this.phase = 'gameover'; this.gameEndT = 100; this.lastGameWinner = -1;
    setTimeout(() => { if (this.over) return; this.popCenter('OVERTIME', 'big red'); this.setupGame(); this.startBrief(); }, this.rm ? 300 : 900);
    this.phase = 'ot-wait';
  }
  otExpire() {
    const l0 = this.liveCount(0), l1 = this.liveCount(1);
    if (l0 !== l1) return this.endMatch({ win: l0 > l1, msg: `Overtime ends: ${Math.max(l0, l1)} players left to ${Math.min(l0, l1)}.` });
    this.sudden = true; this.popCenter('SUDDEN DEATH', 'big red'); this.sfx.buzz();
  }
  ref(t) { this.popAt(this.W / 2, this.H * 0.26, t, 'small ref', 1.4); }

  // ------------------------------------------------ visuals per frame
  placeBallMesh(B) {
    const m = B.mesh;
    if (B.state === 'held' && B.holder) {
      const a = B.holder; a.root.updateMatrixWorld(true);
      const v = this._hv || (this._hv = new THREE.Vector3()); if (a.twoSwap && !TWO_SWAP.has(a.state)) a.twoSwap = false;
      a.arm[a.held2 === B || (a.twoSwap && a.held === B) ? 0 : 1].hand.getWorldPosition(v);   // TWO BALLS: the off-hand ball rides the left hand
      const fv = a.facingVec(); B.x = v.x + fv[0] * 0.1; B.z = v.z + fv[1] * 0.1; B.h = v.y + 0.04;
    }
    m.position.set(B.x, B.h, B.z);
    if (B.state === 'flight') { const H = B.hist, l = H[H.length - 1]; if (!l || Math.abs(l.x - B.x) + Math.abs(l.z - B.z) + Math.abs(l.h - B.h) > 0.01) { H.push({ x: B.x, h: B.h, z: B.z }); if (H.length > TRAIL_N) H.shift(); } }
    const sp = Math.hypot(B.vx, B.vz);
    B.spin += sp * DT * 2; m.rotation.set(B.spin, 0, B.spin * 0.3);
    let sx = 1, sy = 1;
    if (B.state === 'flight' && B.type === 'comet') { sx = 1.45; sy = 0.62; } else if (B.state === 'flight' && sp > 15) { sx = 1.18; sy = 0.86; }
    if (B.squash > 0.05) { sx *= 1 + B.squash * 0.35; sy *= 1 - B.squash * 0.35; }
    m.scale.set(sx, sy, sx); if (B.state === 'flight' && sp > 0.1) m.rotation.y = -Math.atan2(B.vz, B.vx);
    const r = 0.62 * (BALL_R / 0.22) * (1 - Math.min((B.h - BALL_R) / 3, 0.6));
    B.shadow.position.set(B.x, 0.014, B.z); B.shadow.scale.set(r, r * 0.6, 1);
    const g = B.glow.material; B.glow.position.copy(m.position);
    if (B.state === 'flight' && B.live) { g.opacity = B.power ? 0.9 : 0.55; g.color.set(B.power ? B.trailC : '#ffffff'); B.glow.scale.setScalar(B.power ? 1.9 + Math.sin(this.frame) * 0.2 : 1.1); }
    else if (B.state === 'rest') { g.opacity = 0.5 + 0.3 * Math.sin(this.frame * 0.15 + B.id); g.color.set(B.rushTeam === 0 ? this.kit.accent : (B.rushTeam === -2 ? '#ffffff' : OPPC.sig)); B.glow.scale.setScalar(1.3); }
    else { g.opacity = B.state === 'held' ? 0 : 0.18; g.color.set('#ff7a5a'); B.glow.scale.setScalar(0.9); }
    // a live ball reads first: bright core and glow; a dead ball goes dull
    if (B.mat.emissive) B.mat.emissive.set(B.flash > 0 && !this.rm ? '#ffffff' : (B.state === 'flight' && B.live ? '#5a1a10' : '#000000'));
    if (B.mat.color) B.mat.color.set(B.state === 'loose' ? '#b9aeb0' : '#ffffff');
    if (B.state === 'flight' && B.live) { B.shadow.material = this.shadowLive || (this.shadowLive = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, color: '#000000', opacity: 1 })); B.shadow.scale.multiplyScalar(0.8 + 0.35 * Math.min(1, (B.h - 0.22) / 2.5)); }
    else B.shadow.material = this.shadowMat;
    if (B.land && B.pop && B.state === 'flight') { if (!B.landRing) { B.landRing = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.tex.ring, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); B.landRing.rotation.x = -Math.PI / 2; B.landRing.renderOrder = 2; this.scene.add(B.landRing); } const L = B.landRing; L.visible = true; L.position.set(B.land.x, 0.02, B.land.z); const s0 = 0.9 + 0.15 * Math.sin(this.frame * 0.4); L.scale.set(s0, s0 * 0.62, 1); L.material.color.set(B.pop.team === 0 ? '#ffc83d' : OPPC.sig); L.material.opacity = 0.85; }
    else if (B.landRing) B.landRing.visible = false;
    this.abBallFx(B);
  }
  addScore(n) { this.combo++; const m = Math.min(4, 1 + Math.floor((this.combo - 1) / 2) * 0.5); this.score += Math.round(n * m); this.stats.bestCombo = Math.max(this.stats.bestCombo, m); if (this.combo >= 3 && this.combo % 2 === 1) this.popCenter(`COMBO x${m}`, 'small cyan', 0.3); }
  breakCombo() { this.combo = 0; }
  renderLive() {
    const dots = (t) => this.teams[t].filter(a => a.role !== 'bench').map(a => `<i class="${a.role === 'in' || a.role === 'returning' ? '' : 'off'}${a === this.user ? ' me' : ''}" title="${esc(a.name)}"></i>`).join('');
    this.$.l0.innerHTML = dots(0); this.$.l1.innerHTML = dots(1);
    this.$.l0.classList.toggle('danger', this.liveCount(0) <= 2 && this.phase === 'play'); this.$.l1.classList.toggle('danger', this.liveCount(1) <= 2 && this.phase === 'play');
    // main 10/27: a bare "NEXT #0" read like a placeholder; the next player in the outline is named, the rest keep their numbers
    const num = (a) => a.num && a.num !== '?' ? '#' + a.num : '';
    const q = (t) => this.queue[t].map((a, i) => `<span>${i === 0 ? 'NEXT ' + esc(a.name) + (num(a) ? ' ' + num(a) : '') : (num(a) || esc(a.name))}</span>`).join('');
    this.$.q0.innerHTML = this.queue[0].length ? 'Outline: ' + q(0) : '';
    { const nx = this.root.querySelector('.fbg-next'), n0 = this.queue[0][0]; if (nx) { nx.hidden = !n0 || this.phase !== 'play'; if (n0) nx.innerHTML = `<b>NEXT IN</b> ${esc(n0.name)}${n0.num && n0.num !== '?' ? ' #' + n0.num : ''}${this.queue[0].length > 1 ? ` <i>+${this.queue[0].length - 1}</i>` : ''}`; } } this.$.q1.innerHTML = this.queue[1].length ? 'Outline: ' + q(1) : '';
  }
  tutorialTick() {
    if (this.ftueOn()) return this.ftueTick();
    if (WC.on && (this.wcRushQuiet() || (this._wcBrushUntil || 0) > performance.now() || this.root.classList.contains('cd-on') || this.root.querySelector('.fbg-wc-teach.on'))) return;   // one banner at a time, never over a tip card
    // first rally teaches one exchange: catch the incoming throw, then throw back, then the dash power window
    const u = this.user; if (this.phase !== 'play' || !u || u.role !== 'in') return;
    const touch = this.root.classList.contains('has-touch'), seen = (k) => { try { return sessionStorage.getItem(k) === '1'; } catch (e) { return false; } }, mark = (k) => { try { sessionStorage.setItem(k, '1'); } catch (e) { } };
    if (!this.tutCatch && !seen('fbg-tut-catch') && !u.held && this._kInc) { this.tutCatch = true; mark('fbg-tut-catch'); this.popBrush('CATCH IT', touch ? 'tap CATCH right before it hits you' : 'press K or right click right before it hits you', '', 0.62, 1.8); }
    if (this.tutCatch && !this.tutThrow && !seen('fbg-tut-throw') && u.held && u.held.cleared && this.stats.catches > 0) { this.tutThrow = true; mark('fbg-tut-throw'); this.popBrush('NOW THROW IT BACK', touch ? 'tap THROW: they are out of position' : 'press J or left click: they are out of position', '', 0.62, 1.8); return; }
    if (this.tutDone || !u.held || !u.held.cleared) return;
    if (seen('fbg-tut-dash') || (WC.on && this.wcUserThrew)) { this.tutDone = true; return; }   // World Champions: only before the first throw
    this.tutDone = true; mark('fbg-tut-dash');
    this.popBrush('DASH, THEN THROW', touch ? 'hold DASH, throw on steps 4 to 7' : 'hold U, throw on steps 4 to 7', '', 0.62, 2.4);
  }
  updateHUD(force) {
    this.tutorialTick();
    const c = this.ot ? this.otClock : this.clock; const txt = this.sudden ? 'SD' : fmtClock(Math.max(0, Math.ceil(c)));
    if (force || this.$.clock.textContent !== txt) this.$.clock.textContent = txt;
    this.$.clock.classList.toggle('fever', this.ot || c <= 10);
    if (this.$.sub) this.$.sub.classList.toggle('wc-nb', !!(WC.on && (this.noBlock || this.wcNbWarn())));
    const S = this.wcS, sub = WC.on && S ? (this.phase === 'handshake' ? 'SPORTSMANSHIP' : this.phase === 'title' ? WC_DIVS[WC.div].name : (this.sudden ? 'SUDDEN DEATH' : (this.wcNbWarn() ? 'NO-BLOCKING IN ' + fmtClock(Math.max(0, Math.ceil(this.setClock || 0))) : (S.tb ? 'TIE-BREAK ' : S.final ? 'FINAL SET ' : 'SET ' + S.setNo + ' ') + fmtClock(Math.max(0, Math.ceil(this.setClock || 0))) + (this.noBlock ? ' · NO-BLOCKING' : ''))))
      : this.phase === 'handshake' ? 'SPORTSMANSHIP' : this.sudden ? 'SUDDEN DEATH' : (this.ot ? 'OVERTIME' : (this.phase === 'title' ? '3 MINUTES' : 'GAME ' + this.gameNo));
    if (this.$.sub.textContent !== sub) this.$.sub.textContent = sub;
    if (this.$.g0.textContent !== String(this.points[0])) this.$.g0.textContent = this.points[0];
    if (this.$.g1.textContent !== String(this.points[1])) this.$.g1.textContent = this.points[1];
    const sc = this.score.toLocaleString(); if (this.$.score.textContent !== sc) this.$.score.textContent = sc;
    {
      // the controls light up with the moment: holding a ball lights Throw (and Pass), an incoming throw lights Catch; keys on PC, thumb buttons on Mobile
      const u = this.user, live = this.phase === 'play' && !this.paused && u && u.role === 'in';
      if (this.frame % 6 === 0) this._kInc = !!(live && !u.held && this.incomingFor(u));
      const st = (live ? 'on' : '') + (live && u.held ? ' hold' : '') + (live && this._kInc ? ' inc' : '');
      if (this._kSt !== st) { this._kSt = st; if (this.$.keys) this.$.keys.className = 'fbg-keys ' + st; this.root.classList.toggle('k-hold', live && !!u.held); this.root.classList.toggle('k-inc', !!(live && this._kInc)); }
    }
  }
  // ------------------------------------------------ camera choice (Gordon 12/05: "give additional Dodgeball Live broadcast camera options, based on the youtubes")
  // game: the original camera above, untouched. broadcast: the Worlds livestream end camera, behind your own end line down the court's length.
  // sideline: a high, centered TV wide shot. courtside: low and close with a slow drift after the ball. Every view but game is fitted each
  // frame so the whole court (read at runtime from HX_FULL and HZ), the outline queue and every player stay inside the HUD-safe frame.
  camLoad() { try { const v = localStorage.getItem('fbg-cam2'); return CAM_VIEWS.includes(v) ? v : 'game'; } catch (e) { return 'game'; } }
  camSave() { try { localStorage.setItem('fbg-cam2', this.camMode); } catch (e) { } }
  camSet(m, instant) {
    if (!CAM_VIEWS.includes(m) || m === this.camMode) return;
    const c = this.camera;
    this.camFrom = { p: c.position.clone(), q: c.quaternion.clone(), fov: c.fov };
    this.camX = instant || this.rm ? 0 : 1; this.camT0 = performance.now();
    this.camMode = m; this.camYaw = null; this.camE = null; this.camSave();
    if (m === 'game' && !this.camX) this.camRestore();
    const c2 = this.$ && this.$.card; if (c2) c2.querySelectorAll('[data-cam]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cam === m)));
    if (this.phase === 'play' || this.paused) this.say('Camera: ' + CAM_NAMES[m]);
  }
  camCycle() { this.camSet(CAM_VIEWS[(CAM_VIEWS.indexOf(this.camMode) + 1) % CAM_VIEWS.length]); }
  camRowHTML() { return `<div class="fbg-set fbg-cam"><div class="fbg-seg" role="group" aria-label="Camera"><span>Camera${this.native || !(window.matchMedia && matchMedia('(pointer: coarse)').matches) ? ' <span class="fbg-kbd">V</span>' : ''}</span>${CAM_VIEWS.map(m => `<button type="button" class="fbg-sb" data-cam="${m}" aria-pressed="${this.camMode === m}">${CAM_NAMES[m]}</button>`).join('')}</div></div>`; }
  camRestore() { const v = this.view; this.camera.fov = v.fov; this.camera.aspect = this.W / this.H; this.camera.updateProjectionMatrix(); this.camBasis = null; if (this.shafts) { this.shafts.forEach(o => o.visible = true); this.haze.visible = true; } }
  // the box every TV view keeps in frame: the court (HX_FULL, HZ read now, so a narrower court reframes itself) at head height, the outline
  // queue 1 m off the far side line, and every live player and ball in flight. It grows at once and shrinks slowly, so the lens never bobs
  camPts(rf) {
    const X = HX_FULL + 0.6, t = [-X, X, -(HZ + 1.9), HZ + 0.6, 2.6];
    for (const a of this.all) if (a.active && a.root.visible) {
      // where the player is and where a knockback carries them in the next 8 ticks, so a fast flight never leaves the frame before the lens follows
      const sc = a.scale || 1, lead = (v) => Math.max(-1.5, Math.min(1.5, (v || 0) * 8 * DT)), x2 = a.x + lead(a.vx), z2 = a.z + lead(a.vz);   // vx, vz are m/s
      const pd = (a.state === 'down' || a.state === 'hitstun' || (a.h || 0) > 0.3 ? 1.9 : 0.8) * sc;   // a player laid out on the floor is a body length long
      t[0] = Math.min(t[0], a.x - pd, x2 - pd); t[1] = Math.max(t[1], a.x + pd, x2 + pd); t[2] = Math.min(t[2], a.z - pd, z2 - pd); t[3] = Math.max(t[3], a.z + pd, z2 + pd); t[4] = Math.max(t[4], 2.7 * sc + (a.h || 0));
    }
    for (const b of this.balls) if (b.state === 'flight') { t[0] = Math.min(t[0], b.x - 0.4); t[1] = Math.max(t[1], b.x + 0.4); t[2] = Math.min(t[2], b.z - 0.4); t[3] = Math.max(t[3], b.z + 0.4); t[4] = Math.max(t[4], (b.h || 0) + 0.5); }
    const E = this.camE && rf ? this.camE : (this.camE = t.slice()), k = 1 - Math.pow(0.96, rf || 1);
    for (let i = 0; i < 5; i++) { const grow = (i === 0 || i === 2) ? t[i] < E[i] : t[i] > E[i]; E[i] = grow ? t[i] : E[i] + (t[i] - E[i]) * k; }
    const P = this._camP || (this._camP = []); P.length = 0;
    for (const x of [E[0], E[1]]) for (const z of [E[2], E[3]]) for (const y of [0, E[4]]) P.push(x, y, z);
    return P;
  }
  // insets in stage pixels that the TV views keep the court out of: the top HUD band (score, banners, the playbook card), the joystick,
  // the thumb-button stack and the dash meter. Each obstacle is cut from whichever side of the usable rectangle loses the least area. Measured from the live DOM, refreshed twice a second
  camSafe() {
    if (this._camSafe && this.frame - this._camSafeF < 10 && this._camSafeW === this.W && this._camSafeH === this.H) return this._camSafe;
    // insets only grow while the stage keeps its size (the dash meter widens with its hint, banners come and go), so the lens never pumps
    const keep = this._camSafe && this._camSafeW === this.W && this._camSafeH === this.H ? this._camSafe : null;
    const W = this.W, H = this.H, st = this.$.stage.getBoundingClientRect(), U = { x0: 0, y0: 0, x1: W, y1: H }, G = 6;
    // only VISIBLE in-play HUD counts: not display:none, visibility:hidden or faded out (on desktop the hidden playbook card sits at the
    // bottom at opacity 0, and once was read as a 1022 px top band), not off the stage, not a full-stage container
    const shown = (e) => { if (!e || e.closest('[hidden]')) return false; for (let n = e; n && n !== this.root; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.05) return false; } return true; };
    const rect = (e) => { if (!shown(e)) return null; const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) return null;
      const q = { x0: b.left - st.left - G, y0: b.top - st.top - G, x1: b.right - st.left + G, y1: b.bottom - st.top + G };
      if (q.x1 <= 0 || q.y1 <= 0 || q.x0 >= W || q.y0 >= H || (b.width > W * 0.9 && b.height > H * 0.5)) return null; return q; };
    const box = (els) => { let r = null; for (const e of els) { const q = rect(e); if (q) r = r ? { x0: Math.min(r.x0, q.x0), y0: Math.min(r.y0, q.y0), x1: Math.max(r.x1, q.x1), y1: Math.max(r.y1, q.y1) } : q; } return r; };
    const q = (sel) => [...this.root.querySelectorAll(sel)];
    // the top band: each HUD piece that sits in the top half cuts from the top (banners and pops live there); a piece lower down is an obstacle
    const low = [];
    for (const e of [...q('.fbg-hud'), ...q('.fbg-coach')]) { const r = rect(e); if (!r) continue; if (r.y0 < H * 0.3) U.y0 = Math.max(U.y0, r.y1); else low.push(r); }
    const tbs = q('.fbg-tb'), half = st.left + W / 2, tbL = tbs.filter(e => { const b = e.getBoundingClientRect(); return b.width && b.right <= half; }), tbR = tbs.filter(e => !tbL.includes(e));   // per side: a left-hand CALL never merges with the right cluster into one full-width box
    for (const r of [box(q('.fbg-stick')), box(tbR), ...tbL.map(e => rect(e)), box([...q('.fbg-meter'), ...q('.fbg-mhint')]), ...low]) {
      if (!r || r.x1 <= U.x0 || r.x0 >= U.x1 || r.y1 <= U.y0 || r.y0 >= U.y1) continue;
      const opts = [{ x0: r.x1 }, { x1: r.x0 }, { y1: r.y0 }, { y0: r.y1 }].map(o => Object.assign({}, U, o)).filter(o => o.x1 - o.x0 > W * 0.3 && o.y1 - o.y0 > H * 0.3);
      if (!opts.length) continue;
      opts.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)); Object.assign(U, opts[0]);
    }
    // sane caps: the top band at most 25% of the height, each side and the bottom at most 30%
    U.y0 = Math.min(U.y0, H * 0.25); U.y1 = Math.max(U.y1, H * 0.7); U.x0 = Math.min(U.x0, W * 0.3); U.x1 = Math.max(U.x1, W * 0.7);
    this._camSafeF = this.frame; this._camSafeW = W; this._camSafeH = H;
    const S = { l: U.x0, r: W - U.x1, t: U.y0, b: H - U.y1 }; if (keep) for (const k in S) S[k] = Math.max(S[k], keep[k]);
    return (this._camSafe = S);
  }
  // closest camera along a fixed look direction (yaw, pitch) that keeps every point inside the frame margins [l, r, b, t] (fractions of half the frame)
  camFit(yaw, pitch, fov, aspect, M, P, out) {
    const f = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize(), u = new THREE.Vector3().crossVectors(r, f);
    const ty = Math.tan(fov / 2 * DEG), tx = ty * aspect;
    const lx = -tx * (1 - M[0]), hx = tx * (1 - M[1]), ly = -ty * (1 - M[2]), hy = ty * (1 - M[3]);
    let A1 = -1e9, A2 = 1e9, B1 = -1e9, B2 = 1e9;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2], a = r.x * x + r.y * y + r.z * z, b = u.x * x + u.y * y + u.z * z, w = f.x * x + f.y * y + f.z * z;
      A1 = Math.max(A1, a - hx * w); A2 = Math.min(A2, a - lx * w); B1 = Math.max(B1, b - hy * w); B2 = Math.min(B2, b - ly * w);
    }
    const cw = Math.min((A2 - A1) / (hx - lx), (B2 - B1) / (hy - ly));
    const ca = ((A1 + hx * cw) + (A2 + lx * cw)) / 2, cb = ((B1 + hy * cw) + (B2 + ly * cw)) / 2;
    out.p.set(0, 0, 0).addScaledVector(r, ca).addScaledVector(u, cb).addScaledVector(f, cw);
    out.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, u, f.clone().negate())); out.fov = fov;
    // a fit is only trusted inside the arena's reach (camera far plane 220 m); anything else falls back to the game framing, never a black frame
    const o = out.p; out.ok = hx > lx && hy > ly && isFinite(cw) && isFinite(o.x + o.y + o.z) && Math.abs(o.x) < 70 && o.y > 1 && o.y < 90 && Math.abs(o.z) < 80;
    return out;
  }
  // the pose of a TV view this frame. Margins [left, right, bottom, top] keep the court clear of the HUD: in a tall frame the score and
  // banners take the top of the stage and the controls sit below it
  camPose(m, rf, out) {
    const aspect = this.W / this.H, tall = aspect < 1, s = this.user ? this.user.side : -1, P = this.camPts(rf), end = s < 0 ? Math.PI / 2 : -Math.PI / 2;
    // the usable frame: the stage minus the HUD band, the joystick and the thumb buttons (camSafe), plus a small pad; Courtside wide gets more
    const S = this.camSafe(), hw = this.W / 2, hh = this.H / 2, pad = m === 'courtside' && !tall ? 0.07 : 0.03;
    const M = [S.l / hw + pad, S.r / hw + pad, S.b / hh + pad, S.t / hh + pad];
    // broadcast: the Worlds end camera sits 21.5 m behind the end line and 7.2 m up (FORMATIONS.md 7). Here the arena is shallower, so the
    // lens comes inside, about 10 to 14 m behind your end line, 5 to 7 m up, wider, centered on the long axis with your team nearest
    if (m === 'broadcast') return this.camFit(end, (tall ? 26 : 17) * DEG, tall ? 60 : 34, aspect, M, P, out);
    if (m === 'sideline') return this.camFit(0, (tall ? 55 : 42) * DEG, tall ? 30 : 28, aspect, M, P, out);
    // courtside: low and wide; the yaw drifts after the ball in flight, else the controlled player, so the play swings toward the lens
    const fl = this.balls.find(b => b.state === 'flight' && b.live), u = this.user;
    const fx = fl ? fl.x : u ? u.x : 0, fz = fl ? fl.z : u ? u.z : 0;
    // tall: a three-quarter angle from the corner of your end line and the near side line; wide: along the near side line
    const want = tall ? end + s * (30 + 10 * Math.max(-1, Math.min(1, fx * -s / HX_FULL))) * DEG : Math.max(-1, Math.min(1, fx / HX_FULL)) * 16 * DEG;
    if (this.camYaw == null || !rf) this.camYaw = want; else this.camYaw += (want - this.camYaw) * (1 - Math.pow(0.97, rf));
    return this.camFit(this.camYaw, (tall ? 17 : 15) * DEG, tall ? 64 : 58, aspect, M, P, out);
  }
  // called from render() after the game camera is placed: swap in the chosen view, blending 0.4 s from where the lens was (a hard cut under reduced motion)
  camTV(nowMs, rf, sx, sy) {
    const c = this.camera, m = this.camMode, P = this._camPose || (this._camPose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), fov: 34 });
    if (m === 'game') { P.p.copy(c.position); P.q.copy(c.quaternion); P.fov = this.view.fov; }
    else { this.camPose(m, rf, P); P.p.x += sx; P.p.y += sy;
      if (!P.ok) { this.camFail = (this.camFail || 0) + 1; this.camE = null; P.p.copy(c.position); P.q.copy(c.quaternion); P.fov = this.view.fov; } }
    let k = 1;
    if (this.camX) { const t = Math.min(1, (nowMs - this.camT0) / 400); k = t * t * (3 - 2 * t); if (t >= 1) this.camX = 0; }
    if (k < 1 && this.camFrom) { c.position.copy(this.camFrom.p).lerp(P.p, k); c.quaternion.copy(this.camFrom.q).slerp(P.q, k); c.fov = this.camFrom.fov + (P.fov - this.camFrom.fov) * k; }
    else { c.position.copy(P.p); c.quaternion.copy(P.q); c.fov = P.fov; }
    c.aspect = this.W / this.H; c.updateProjectionMatrix(); c.updateMatrixWorld();
    if (m === 'game' && !this.camX) { this.camRestore(); return; }
    // the light shafts and haze are cards tilted for the game camera; from the TV angles they would hang over the court, so they rest
    if (this.shafts) { this.shafts.forEach(o => o.visible = false); this.haze.visible = false; }
    // screen-relative movement: the floor directions that move the controlled player straight right and straight up on screen, measured at
    // the player (perspective bends them away from the frame's center)
    const u = this.user, ux = u ? u.x : 0, uz = u ? u.z : 0, V = this._camV || (this._camV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    V[0].set(ux, 0, uz).project(c); V[1].set(ux + 0.5, 0, uz).project(c); V[2].set(ux, 0, uz + 0.5).project(c);
    const ax = (V[1].x - V[0].x) * this.W, ay = -(V[1].y - V[0].y) * this.H, bx = (V[2].x - V[0].x) * this.W, by = -(V[2].y - V[0].y) * this.H, det = ax * by - bx * ay;
    if (Math.abs(det) < 1e-9) return;
    // inverse of [[ax, bx], [ay, by]]: screen right (1, 0) and screen up (0, -1) back to the floor
    let rx = by / det, rz = -ay / det, fx = bx / det, fz = -ax / det; const rl = Math.hypot(rx, rz) || 1, fL = Math.hypot(fx, fz) || 1;
    this.camBasis = { rx: rx / rl, rz: rz / rl, fx: fx / fL, fz: fz / fL };
  }
  render() {
    if (!this.renderer) return;
    const v = this.view;
    let tx = 0;
    if (!v.wide && v.dT == null) {
      const u = this.user; let focus = u ? u.x * 0.55 : 0;
      const fl = this.balls.filter(b => b.state === 'flight' && b.live); if (fl.length) focus = focus * 0.6 + fl[0].x * 0.4;
      tx = Math.max(-4.6, Math.min(4.6, focus));
    }
    // render-time step: shake and punch decay in seconds, so they last the same on 60, 120 and 144 Hz screens
    const nowMs = performance.now(), rf = Math.min(3, Math.max(0, (nowMs - (this._rt || nowMs)) / (1000 / 60))); this._rt = nowMs;
    v.cx += (tx - v.cx) * (1 - Math.pow(0.92, rf));
    if (v.wide && this.frame % 10 === 0 && this._fitF !== this.frame) { this._fitF = this.frame; this.fitGame(false, this.phase === 'play'); }
    if (v.dT != null) { const k = 1 - Math.pow(v.dT > v.d ? 0.8 : 0.9, rf); v.d += (v.dT - v.d) * k; v.tz += (v.tzT - v.tz) * k; }
    let sx = 0, sy = 0, roll = 0;
    if (this.shakeF > 0) {
      // smooth, decaying trauma (k squared) from layered sines instead of per-frame white noise
      this.shakeF = Math.max(0, this.shakeF - rf); const k = this.shakeF / this.shakeMax; const amp = this.shakeAmp * k * k / this.pxPerUnit; const q = nowMs / 1000 * 88;
      sx = amp * (Math.sin(q + 0.3) * 0.65 + Math.sin(q * 2.37 + 1.7) * 0.35); sy = amp * (Math.sin(q * 1.13 + 2.1) * 0.65 + Math.sin(q * 2.71 + 0.4) * 0.35);
      roll = amp * 0.02 * Math.sin(q * 0.91 + 4.0);
      if (this.shakeF <= 0) this.shakeAmp = 0;
    }
    // camera punch-in on catches and knockouts
    let d = v.d, tX = v.cx, tZ = v.tz;
    if (v.punch > 0) { v.punch = Math.max(0, v.punch - rf); const t = v.punch / 26; const e = Math.sin(Math.min(1, (1 - t) * 3) * Math.PI / 2) * Math.min(1, t * 2.2); d *= 1 - 0.3 * e * Math.min(1.3, v.pk || 1); tX += (v.px - tX) * 0.35 * e; tZ += (v.pz - tZ) * 0.35 * e; }
    const T = new THREE.Vector3(tX + sx, sy, tZ);
    this.camera.position.set(T.x, T.y + SINP * d, T.z + COSP * d); this.camera.lookAt(T); if (roll) this.camera.rotateZ(roll);
    if (this.camMode !== 'game' || this.camX) this.camTV(nowMs, rf, sx, sy);
    if (this.backdrop) { this.backdrop.position.x = v.cx * 0.3; if (this.standsG) this.standsG.position.x = v.cx * 0.3; }
    this.crowdT.value = this.frame / 60; this.crowdTick();
    if (this.mode === 'vc') { const t = this.frame / 60; this.caustics[0].material.map.offset.set(t * 0.02, t * 0.013); this.caustics[1].material.map.offset.set(-t * 0.017, t * 0.021); }
    if (this.glowMat) { const base = this.mode === 'vc' ? 0.75 : 0.45; this.glowMat.opacity = (this.ctlTeam >= 0 || this.ot) ? base + 0.3 * (0.5 + 0.5 * Math.sin(this.frame * 0.15)) : base; }
    for (const a of this.all) {
      if (!a.active) continue;
      if (a.shake > 0 && !this.rm) { const k = a.shake / Math.max(1, a.shakeMax); const amp = 3 / this.pxPerUnit * k; const o = (a.shake % 2 ? 1 : -1) * amp; if (a.h > 0.2) { a.body.position.y = (a.bodyY || 0) + o; a.body.position.x = 0; } else { a.body.position.x = o; a.body.position.y = a.bodyY || 0; } }
      else { a.body.position.x = 0; a.body.position.y = a.bodyY || 0; }
      if (this.hitstop <= 0 && a.shake > 0) a.shake--;
      const you = a === this.user && a.role === 'in' && this.phase !== 'title';
      const holder = !!a.held && a.role === 'in';
      a.foot.visible = a.role === 'in' && a.root.visible && this.phase !== 'title' && !a.ring.visible;
      if (a.foot.visible) { const s = 1.05 * a.scale; a.foot.scale.set(s, s * 0.62, 1); a.foot.position.set(a.x, 0.016, a.z); }
      a.ring.visible = holder && !you && a.root.visible;   // the player you control gets the rainbow star instead (updateUserStar)
      if (a.ring.visible) {
        const pulse = you ? 1 + 0.08 * Math.sin(this.frame * 0.2) : 1;
        const s = (you ? 1.5 : 1.15) * a.gs * pulse; a.ring.scale.set(s, s * 0.62, 1); a.ring.position.set(a.x, 0.02, a.z);
        a.ring.material.color.set(you ? '#ffc83d' : (a.team === 0 ? '#ffffff' : OPPC.sig)); a.ring.material.opacity = you ? 0.95 : 0.7;
      }
    }
    if (this.lineStrips) {
      let dc = 9, ds = [9, 9];
      for (const a of this.all) if (a.active && a.role === 'in') { dc = Math.min(dc, Math.abs(a.x)); if (a.z < 0) ds[0] = Math.min(ds[0], HZ + a.z); else ds[1] = Math.min(ds[1], HZ - a.z); }
      const op = (d) => this.phase === 'play' && this.rushT >= RULES.rushF ? Math.max(0, 1 - d / 1.3) * 0.55 : 0;
      const lf = (this.lineFlash || 0) > 0 ? (this.lineFlash--, 0.25) : 0;
      this.lineStrips[0].material.opacity = Math.min(0.85, op(dc) + lf); this.lineStrips[1].material.opacity = Math.min(0.85, op(ds[0]) + lf); this.lineStrips[2].material.opacity = Math.min(0.85, op(ds[1]) + lf);
    }
    this.updateUserStar();
    this.updateStands();
    this.updateTrails();
    this.renderFrame();
    this.updateTags();
    this.updateHUD();
    this.updateMeter();
  }
  updateTags() {
    const show = this.phase !== 'title';
    for (const a of this.all) {
      const you = show && a === this.user && a.role === 'in' && a.key !== 'STAFF' && !a.staffName;
      let note = '';
      if (show && a.role === 'in' && a.oob > 0) note = 'BACK IN ' + Math.max(0, Math.ceil(RULES.oob - a.oob / 60));
      else if (show && a.role === 'returning') note = 'IN ' + Math.max(0, Math.ceil(RULES.back - a.backF / 60));
      else if (you && a.held && !a.held.cleared) note = 'CLEAR THE LINE';
      const vis = (you || note) && a.root.visible && (a.popScale ?? 1) > 0.5;
      if (!vis) { if (a.tag.style.display !== 'none') a.tag.style.display = 'none'; continue; }
      a.tag.style.display = '';
      const v = this.toScreen(a.x, a.h + 2.2 * a.scale + (a.boss ? 0.3 : 0), a.z);
      a.tag.style.transform = `translate(${v.x}px,${v.y}px) translate(-50%,-100%)`;
      if (a.tagYou.hidden === you) a.tagYou.hidden = !you;
      const x2 = you && !!a.held2; if (a.tagX2 && a.tagX2.hidden === x2) a.tagX2.hidden = !x2;   // TWO BALLS: the badge on your marker while both hands hold a ball
      if (a.tagNote.textContent !== note) a.tagNote.textContent = note;
      a.tagNote.hidden = !note;
    }
  }
  updateMeter() {
    // the meter only shows when it matters: holding a ball (idle: DASH), dashing (steps 1 to 9, power window 4 to 7), and it flashes on a power throw
    const u = this.user; if (!u) return;
    const running = u.state === 'run' || (u.state === 'air' && u.airSteps > 0);
    const steps = u.state === 'run' ? u.steps : (u.state === 'air' ? u.airSteps : 0);
    const fire = (this.meterFire || 0) > this.frame;
    const show = this.phase === 'play' && u.role === 'in' && (!!u.held || running || fire);
    const lo = TUNE.powMin, hi = TUNE.powMax, win = running && steps >= lo && steps <= hi;
    const key = [show, steps, running, fire].join('|');
    if (this._mk === key) return; this._mk = key;
    const cells = this.$.steps.children;
    for (let i = 0; i < cells.length; i++) { const n = i + 1; cells[i].className = (n >= lo && n <= hi ? 'win ' : '') + (n <= steps ? 'lit' : ''); }
    const M = this.$.meter; M.classList.toggle('show', show); M.classList.toggle('on', running); M.classList.toggle('power', win); M.classList.toggle('fire', fire);
    this.$.meterB.textContent = fire ? 'POWER!' : (running ? (win ? 'THROW!' : 'STEPS') : 'DASH');
    const touch = this.root.classList.contains('has-touch');
    this.$.mhint.textContent = running || fire ? '' : (touch ? 'hold DASH, throw on 4 to 7' : 'hold U or double-tap, throw on 4 to 7');
  }
  snapshot() {
    const pl = (a) => ({ name: a.name, num: a.num, team: a.team, role: a.role, state: a.state, x: +a.x.toFixed(2), z: +a.z.toFixed(2), h: +a.h.toFixed(2), hasBall: !!a.held, oob: a.oob > 0, boss: a.boss });
    return {
      phase: this.phase, paused: this.paused, timeout: this.timeoutT > 0, frame: this.frame, clock: +(this.clock || 0).toFixed(2), otClock: +(this.otClock || 0).toFixed(2), ot: this.ot, sudden: this.sudden, phaseTwo: this.p2,
      points: this.points.slice(), gameNo: this.gameNo, live: [this.liveCount(0), this.liveCount(1)], rush: this.rushT < RULES.rushF && this.phase === 'play',
      control: { team: this.ctlTeam, t: +(this.ctlT || 0).toFixed(2) }, queue: [this.queue[0].map(a => a.num), this.queue[1].map(a => a.num)],
      score: this.score, combo: this.combo, stats: Object.assign({}, this.stats), mode: this.mode, look: this.look && this.look.name, lookId: this.look && this.look.id,
      user: this.user ? Object.assign(pl(this.user), { steps: this.user.steps }) : null,
      balls: this.balls.map(b => ({ id: b.id, state: b.state, live: b.live, cleared: b.cleared, team: b.team, rushTeam: b.rushTeam, type: b.type, power: b.power, x: +b.x.toFixed(2), z: +b.z.toFixed(2), h: +b.h.toFixed(2), vx: +b.vx.toFixed(2), vz: +b.vz.toFixed(2), holder: b.holder ? b.holder.name : null, target: b.target ? b.target.name : null })),
      bossHp: this.liveCount(1), players: this.all.filter(a => a.active).map(pl), fps: Math.round(this.fpsS || 0), result: this.result || null, reducedMotion: this.rm,
    };
  }
  stage(name) {
    // QA helpers: set up a rules moment on demand so automated playtests can exercise it
    const u = this.user; if (!u || this.phase !== 'play') return false;
    if (this.rushT < RULES.rushF) this.endRush();
    const cpu = this.inPlayers(1).filter(a => !a.held && !a.locked())[0]; if (!cpu && name !== 'countdown') return false;
    const takeBall = (holder) => { const b = this.balls.find(x => x.state !== 'held' && x.state !== 'flight') || this.balls.find(x => x.state !== 'flight'); if (!b) return null; if (b.holder) this.unhold(b); this.give(holder, b); b.cleared = true; return b; };
    if (name === 'headshot' || name === 'catch') {
      for (const b of this.heldOf(u)) { this.unhold(b); b.state = 'loose'; b.vh = 2; }
      if (name === 'catch' && !this.queue[0].length) { const m = this.inPlayers(0).find(a => a !== u && !a.held); if (m) { m.role = 'outline'; m.set('idle'); this.queue[0].push(m); this.layoutQueue(0); m.x = m.qx; m.z = m.qz; this.renderLive(); } }
      u.x = -4.2; u.z = 0; u.vx = u.vz = 0; u.set('idle'); u.yaw = 100 * DEG;
      cpu.x = 4.6; cpu.z = 0; cpu.vx = cpu.vz = 0; cpu.set('idle'); cpu.ai.plan = { k: 'throw' }; cpu.ai.delay = 0; cpu.ai.t = 99;
      if (!takeBall(cpu)) return false;
      cpu.forceHead = name === 'headshot'; cpu.throwTarget = u; cpu.throwType = 'normal'; cpu.wantPower = false; cpu.set('windup');
      return true;
    }
    if (name === 'countdown') {
      const mates = this.inPlayers(0).filter(a => a !== u);
      for (let i = 0; i < 3; i++) { const m = i === 0 ? u : mates[i]; if (!m) break; if (!m.held) takeBall(m); m.ai.plan = { k: 'throw' }; m.ai.t = 0; m.ai.delay = 420; }
      return true;
    }
    return false;
  }
  applyTier(fromResize) {
    const R = this.renderer, t = this.tier;
    const dev = window.devicePixelRatio || 1;
    let dpr;
    if (this.native) {
      const budget = t === 'ultra' || t === 'high' ? 16e6 : t === 'med' ? 6e6 : 2.5e6;
      dpr = Math.min(dev, Math.sqrt(budget / Math.max(1, (this.W || 1280) * (this.H || 720)))) * (this.qMode === 'auto' ? this.rs : 1);
    } else {
      // phones: up to 2x density (sharper athletes and lines on a 3x iPhone), bounded by a pixel budget so a landscape phone stays cheap
      const budget = t === 'high' ? 3e6 : t === 'med' ? 1.8e6 : 0.9e6;
      dpr = Math.min(t === 'low' ? 1 : 2, dev, Math.sqrt(budget / Math.max(1, (this.W || 390) * (this.H || 390))));
    }
    R.setPixelRatio(dpr); if (this.W) R.setSize(this.W, this.H, false);
    // Mobile native holds 60 fps on an iPhone: real-time shadows and the reflection pass only on High; the baked court light carries the look
    const rich = this.mobile ? t === 'high' : t !== 'low';
    R.shadowMap.enabled = rich;
    if (this.key) { const ms = t === 'high' ? 2048 : 1024; if (this.key.shadow.mapSize.x !== ms) { this.key.shadow.mapSize.set(ms, ms); if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; } } this.key.castShadow = rich; }
    this.useRefl = rich; this.useBloom = t === 'high' && !this.rm && !this.mobile;
    if (this.glossMesh) this.glossMesh.visible = this.useRefl;
    if (this.W) this.sizePost();
    if (this.$.qual) this.$.qual.textContent = 'Quality: ' + (this.qMode === 'auto' ? 'Auto (' + t + ')' : t);
    this.syncMenu();
    if (!fromResize && this.scene) this.scene.traverse(o => { if (o.material && o.material.needsUpdate !== undefined && o.receiveShadow) o.material.needsUpdate = true; });
  }
  setQuality(q) {
    this.qMode = q; if (q !== 'auto') this.tier = q; else { this.tier = matchMedia('(pointer: coarse)').matches ? 'med' : 'high'; this.qDrops = 0; this.qFrames = 0; this.rs = 1; this.dts.length = 0; }
    this.applyTier(false);
  }
  autoQuality(dt) {
    if (this.qMode !== 'auto' || this.phase === 'title' || this.paused) return;
    this.frameMs = this.frameMs * 0.95 + dt * 1000 * 0.05; this.qFrames++;
    // judge 90-frame windows by their median, so one stall (shader compile, notification, app switch) cannot cost a tier
    const D = this.dts; D.push(dt * 1000); if (D.length < 90) return;
    const med = D.slice().sort((a, b) => a - b)[45]; D.length = 0; this.frameMs = med;
    if (this.native) {
      if (med > 18.5) {
        if (this.rs > 0.61) { this.rs = Math.max(0.6, +(this.rs - 0.1).toFixed(2)); this.applyTier(true); }
        else if (this.tier !== 'low' && this.qDrops < 3) { this.tier = this.tier === 'ultra' ? 'high' : this.tier === 'high' ? 'med' : 'low'; this.qDrops++; this.rs = 0.8; this.applyTier(false); }
      } else if (med < 12.5 && this.rs < 1) { this.rs = Math.min(1, +(this.rs + 0.1).toFixed(2)); this.applyTier(true); }
      return;
    }
    if (med > 20 && this.tier !== 'low' && this.qDrops < 2) {
      this.tier = this.tier === 'high' ? 'med' : 'low'; this.qDrops++; this.qFrames = 0; this.frameMs = 16; this.applyTier(false);
    }
  }
  placeBackdrop() {
    if (!this.backdrop) return;
    const v = this.view, BW = 30, BH = BW * 768 / 4096;
    const B = new THREE.Vector3(0, -0.05, -8.0), u = new THREE.Vector3(0, COSP, -SINP);
    this.bd = { BW, BH, B, u };
    this.backdrop.scale.set(BW, BH, 1); this.backdrop.rotation.x = -PITCH;
    this.backdrop.position.copy(B).addScaledVector(u, BH / 2);
  }
  standPoint(fx, fy, out, lift = 0.06) {
    // fx: -0.5..0.5 across the plate; fy: 0 top .. 1 bottom
    const b = this.bd; out.copy(b.B).addScaledVector(b.u, (1 - fy) * b.BH); out.x = fx * b.BW; out.y += SINP * lift; out.z += COSP * lift; return out;
  }
  buildGloss() {
    this.reflRT = new THREE.WebGLRenderTarget(512, 256, { type: THREE.UnsignedByteType });
    this.reflCam = new THREE.PerspectiveCamera();
    this.reflMatrix = new THREE.Matrix4();
    this.glossMat = new THREE.ShaderMaterial({
      uniforms: { tRefl: { value: this.reflRT.texture }, texMatrix: { value: this.reflMatrix }, strength: { value: 0.42 }, texel: { value: new THREE.Vector2(1 / 512, 1 / 256) }, tint: { value: new THREE.Color('#ffe8d0') } },
      vertexShader: `uniform mat4 texMatrix; varying vec4 vR; varying vec3 vW;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vR = texMatrix * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform sampler2D tRefl; uniform float strength; uniform vec2 texel; uniform vec3 tint; varying vec4 vR; varying vec3 vW;
        void main(){ vec2 uv = vR.xy / vR.w; vec3 c = vec3(0.0);
          c += texture2D(tRefl, uv).rgb * 0.36;
          c += texture2D(tRefl, uv + vec2(texel.x*1.5, 0.0)).rgb * 0.16; c += texture2D(tRefl, uv - vec2(texel.x*1.5, 0.0)).rgb * 0.16;
          c += texture2D(tRefl, uv + vec2(0.0, texel.y*2.5)).rgb * 0.16; c += texture2D(tRefl, uv - vec2(0.0, texel.y*2.5)).rgb * 0.16;
          float edge = smoothstep(7.4, 5.5, abs(vW.z + 0.0)) * smoothstep(13.0, 11.0, abs(vW.x));
          gl_FragColor = vec4(c * tint * strength * edge, 1.0);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.glossMesh = new THREE.Mesh(new THREE.PlaneGeometry(26, 15), this.glossMat); this.glossMesh.rotation.x = -Math.PI / 2; this.glossMesh.position.y = 0.012; this.glossMesh.renderOrder = 2; this.scene.add(this.glossMesh);
  }
  renderReflection() {
    const cam = this.camera, rc = this.reflCam, R = this.renderer;
    cam.updateMatrixWorld();
    const cp = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
    const rot = new THREE.Matrix4().extractRotation(cam.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(cp);
    rc.position.set(cp.x, -cp.y, cp.z);
    rc.up.set(0, 1, 0).applyMatrix4(rot); rc.up.y = -rc.up.y;
    rc.lookAt(look.x, -look.y, look.z);
    rc.near = cam.near; rc.far = cam.far; rc.fov = cam.fov; rc.aspect = cam.aspect; rc.updateProjectionMatrix(); rc.updateMatrixWorld();
    // oblique near plane clipped at the floor (y = 0)
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.001); plane.applyMatrix4(rc.matrixWorldInverse);
    const cp4 = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const pm = rc.projectionMatrix, q = new THREE.Vector4();
    q.x = (Math.sign(cp4.x) + pm.elements[8]) / pm.elements[0]; q.y = (Math.sign(cp4.y) + pm.elements[9]) / pm.elements[5]; q.z = -1.0; q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    cp4.multiplyScalar(2.0 / cp4.dot(q));
    pm.elements[2] = cp4.x; pm.elements[6] = cp4.y; pm.elements[10] = cp4.z + 1.0; pm.elements[14] = cp4.w;
    this.reflMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);
    const hide = [this.glossMesh, this.floor, this.court, this.glowPlane, ...this.pools, ...this.streaks, ...this.caustics, ...this.decals.map(d => d.m), ...this.balls.map(b => b.trail)];
    const vis = hide.map(o => o.visible); hide.forEach(o => o.visible = false);
    const shadows = []; for (const a of this.all) { shadows.push(a.shadow.visible); a.shadow.visible = false; a.ring && (a.ring.visible = false); a.foot && (a.foot.visible = false); }
    const bs = this.balls ? this.balls.map(b => b.shadow.visible) : []; if (this.balls) this.balls.forEach(b => b.shadow.visible = false);
    const sm = R.shadowMap.enabled; R.shadowMap.enabled = false;
    R.setRenderTarget(this.reflRT); R.clear(); R.render(this.scene, rc); R.setRenderTarget(null);
    R.shadowMap.enabled = sm;
    hide.forEach((o, i) => o.visible = vis[i]); this.all.forEach((a, i) => a.shadow.visible = shadows[i]);
    if (this.balls) this.balls.forEach((b, i) => b.shadow.visible = bs[i]);
  }
  initPost() {
    const isGL2 = this.renderer.capabilities.isWebGL2;
    this.post = {
      main: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: isGL2 ? 4 : 0 }),
      a: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), b: new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }),
      cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene: new THREE.Scene(),
    };
    const vs = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    this.post.bright = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, th: { value: 0.9 } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; uniform float th; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(th, th + 0.25, l), 1.0); }', depthTest: false });
    this.post.blur = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; uniform vec2 dir; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227; c += texture2D(t, vUv + dir * 1.385).rgb * 0.316; c += texture2D(t, vUv - dir * 1.385).rgb * 0.316; c += texture2D(t, vUv + dir * 3.23).rgb * 0.07; c += texture2D(t, vUv - dir * 3.23).rgb * 0.07; gl_FragColor = vec4(c, 1.0); }', depthTest: false });
    this.post.comp = new THREE.ShaderMaterial({ uniforms: { t: { value: null }, bl: { value: null }, k: { value: 0.75 } }, vertexShader: vs, fragmentShader: 'uniform sampler2D t; uniform sampler2D bl; uniform float k; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb + texture2D(bl, vUv).rgb * k; gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}', depthTest: false });
    this.post.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post.comp); this.post.scene.add(this.post.quad);
  }
  sizePost() {
    const R = this.renderer, pr = R.getPixelRatio(), W = Math.max(4, Math.floor(this.W * pr)), H = Math.max(4, Math.floor(this.H * pr));
    if (this.post) { this.post.main.setSize(W, H); this.post.a.setSize(Math.max(4, W >> 2), Math.max(4, H >> 2)); this.post.b.setSize(Math.max(4, W >> 2), Math.max(4, H >> 2)); }
    const rs = this.tier === 'high' ? 0.5 : 0.33;
    if (this.reflRT) { const rw = Math.max(4, Math.floor(this.W * pr * rs)), rh = Math.max(4, Math.floor(this.H * pr * rs)); this.reflRT.setSize(rw, rh); this.glossMat.uniforms.texel.value.set(1 / rw, 1 / rh); }
  }
  pass(mat, target) { const P = this.post; P.quad.material = mat; this.renderer.setRenderTarget(target); this.renderer.render(P.scene, P.cam); }
  renderFrame() {
    const R = this.renderer;
    R.shadowMap.needsUpdate = R.shadowMap.enabled;
    if (this.useRefl && this.glossMesh) this.renderReflection();
    if (this.useBloom) {
      const P = this.post;
      R.setRenderTarget(P.main); R.clear(); R.render(this.scene, this.camera);
      P.bright.uniforms.t.value = P.main.texture; this.pass(P.bright, P.a);
      const tw = 1 / P.a.width, th = 1 / P.a.height;
      for (let i = 0; i < 2; i++) {
        P.blur.uniforms.t.value = P.a.texture; P.blur.uniforms.dir.value.set(tw * (1 + i), 0); this.pass(P.blur, P.b);
        P.blur.uniforms.t.value = P.b.texture; P.blur.uniforms.dir.value.set(0, th * (1 + i)); this.pass(P.blur, P.a);
      }
      P.comp.uniforms.t.value = P.main.texture; P.comp.uniforms.bl.value = P.a.texture; P.comp.uniforms.k.value = this.mode === 'vc' ? 0.6 : 0.32;
      this.pass(P.comp, null);
    } else { R.setRenderTarget(null); R.render(this.scene, this.camera); }
  }
  paintRibbon() {
    const kit = this.kit, vc = this.mode === 'vc';
    this.ribbonTex.userData.redraw((c, w, h) => {
      if (WC.on) return this.wcPaintRibbon(c, w, h);
      const L = w * 0.42, Rr = w * 0.58;
      const g1 = c.createLinearGradient(0, 0, L, 0); g1.addColorStop(0, shade(vc ? '#ff3fa1' : kit.trim, -0.35)); g1.addColorStop(1, vc ? '#ff3fa1' : kit.trim);
      c.fillStyle = g1; c.fillRect(0, 0, L, h);
      c.fillStyle = '#0d0a12'; c.fillRect(L, 0, Rr - L, h);
      const g2 = c.createLinearGradient(Rr, 0, w, 0); g2.addColorStop(0, shade(OPPC.sig, -0.5)); g2.addColorStop(1, shade(OPPC.sig, -0.78)); c.fillStyle = vc ? '#0e3a40' : g2; c.fillRect(Rr, 0, w - Rr, h);
      // diagonal slashes
      c.globalAlpha = 0.25; c.fillStyle = '#000'; for (let x = 0; x < w; x += 60) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + 24, 0); c.lineTo(x + 38, 0); c.lineTo(x + 14, h); c.fill(); } c.globalAlpha = 1;
      c.textBaseline = 'middle'; c.textAlign = 'center'; c.font = font(54);
      const txt = (t, x, col, st) => { c.save(); c.translate(x, h / 2 + 3); c.transform(1, 0, -0.18, 1, 0, 0); c.lineWidth = 5; c.strokeStyle = st; c.strokeText(t, 0, 0); c.fillStyle = col; c.fillText(t, 0, 0); c.restore(); };
      { const tw = c.measureText(WC.on ? wcTeamName(ME()) : HOMEN()).width, mw = L * 0.86; if (tw > mw) c.font = font(Math.floor(54 * mw / tw)); }
      txt(WC.on ? wcTeamName(ME()) : HOMEN(), L * 0.5, '#fff7e8', '#2a0a0a'); c.font = font(54); if (!WC.on && scFB()) { crown(c, L * 0.18, h / 2 + 2, 16, '#ffc83d', '#3a1a00'); crown(c, L * 0.82, h / 2 + 2, 16, '#ffc83d', '#3a1a00'); }
      c.font = font(40); txt(WC.on ? 'W O R L D S   2 0 2 6' : 'B O S S   R U S H', w / 2, vc ? '#7ff3ff' : '#d8d0e8', '#000');
      c.font = font(54); txt('' + this.opp.name + '', Rr + (w - Rr) * 0.5, vc ? '#7ff3ff' : shade(OPPC.sig, 0.35), '#0a1a02');
      for (const x of [Rr + (w - Rr) * 0.15, Rr + (w - Rr) * 0.85]) { if (OPPC.id === 'glitches') glitchGlyph(c, x, h / 2, 14, vc ? '#7ff3ff' : OPPC.sig); else if (this.tex.t1 && this.tex.t1.image) { c.save(); c.globalAlpha = 0.9; try { c.drawImage(this.tex.t1.image, x - 22, h / 2 - 22, 44, 44); } catch (e) { } c.restore(); } }
    });
  }
  punch(x, z, strength = 1) { if (this.rm) return; const v = this.view; v.punch = Math.max(v.punch, 26); v.px = x; v.pz = z; v.pk = strength; }
  catchFlash(a) {
    const y = a.h + 1.3 * a.scale;
    if (!this.rm) this.decal(a.x, a.z, 0.5, 3.6, 18, a.team === 1 ? OPPC.sig : '#ffc83d', 0.85);
    this.spawnSprite({ tex: this.tex.speed, x: a.x, y, z: a.z, s: 1.2, s1: 4.2, life: 16, color: '#ffd23a', alpha: 0.95, rot: Math.random() * 6, fade: 1.2 });
    this.spawnSprite({ tex: this.tex.star, x: a.x, y, z: a.z, s: 0.6, s1: 2.0, life: 12, ease: 'pop', normal: true, fade: 3 });
    this.spawnSprite({ tex: this.tex.glow, x: a.x, y, z: a.z, s: 2.4, s1: 3.6, life: 12, color: '#ffc83d', alpha: 0.9 });
  }
  popBrush(text, sub, cls = '', y = 0.36, dur = 1.5) {
    if (WC.on && this.wcBrushGate(text, sub, cls, y, dur)) return;   // World Champions: busy, so it waits its turn and wcBrushDrain shows it
    this.brushShow(text, sub, cls, y, dur);
  }
  brushShow(text, sub, cls = '', y = 0.36, dur = 1.5) {
    if (WC.on && (this.phase === 'play' || this.phase === 'lineup')) { y = Math.min(y, 0.2); cls += ' wc-sm'; }   // World Champions: banners ride above the court, smaller
    if (this._brush && this._brush.isConnected) { const o = this._brush; o.classList.add('out'); setTimeout(() => o.remove(), 170); }
    const el = document.createElement('div'); el.className = 'fbg-brush ' + cls; this._brush = el;
    el.innerHTML = `<b>${esc(text)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    el.style.left = (this.W / 2) + 'px'; el.style.top = (this.H * y) + 'px'; el.style.animationDuration = dur + 's';
    this.$.world.appendChild(el); setTimeout(() => el.remove(), dur * 1000 + 60);
    this.say(text + (sub ? '. ' + sub : ''));
  }
  destroy() { for (const ev of ['mousedown', 'click', 'auxclick']) document.removeEventListener(ev, this.onGuardClick, true); document.removeEventListener('contextmenu', this.onGuardCtx, true); if (this.full) this.setFull(false); cancelAnimationFrame(this.raf); window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp); window.removeEventListener('mouseup', this.onMouseUp); document.removeEventListener('fullscreenchange', this.onFs); document.removeEventListener('webkitfullscreenchange', this.onFs); this.ro && this.ro.disconnect(); this.io && this.io.disconnect(); this.renderer && this.renderer.dispose(); this.root.remove(); }
}

// ================================================================ Phase 2 (2026-10-26): Sin City Weekend, opponent abilities, Fun Fabulous Facts, the stands, the share chip
// Shared by the Mobile and PC editions (identical block). Every opponent plays the SAME real rules (15 s ball control, catch = back in,
// saveOnTeammateCatch, mercy, overtime). Teams differ only by play style, strategy weights, ratings and abilities, and every ability
// has a visible AND audible tell plus a counter (WK_TEAMS from teams.json; Astra direction check 2026-10-26).
const OPPC = { sig: '#a6f23a', dark: '#17131f', id: 'glitches' };   // the current opponent's signature color (THE GLITCHES by default)
const GLITCHES_WK = { id: 'glitches', name: 'THE GLITCHES', short: 'GLITCHES', lvl: 'hard', rank: 17, pool: 'final', sig: '#a6f23a', dark: '#17131f', shape: 'pixel', crest: CREST_GL, emblem: null,
  who: 'The final boss: a crew of corrupted sprites led by the GLITCH KING, the strongest player on the floor.', scout: 'Big arms, wandering eyes, a few slippery dodgers. When they are down to 3, the GLITCH KING powers up.',
  weak: { stat: 'none', text: 'No weakness. Phase two at 3 players left.', teaches: 'Everything this weekend taught you.' }, ab: [], signs: ['GAME OVER?', 'PHASE TWO!', 'NEW HIGH SCORE'], taunt: 'Insert coin to continue!' };
// crowd allusions (STANDS.md, SAFE only, 3 words or fewer; Astra: no logos, no casino names, no HIGH ROLLER)
const ALLUDE = [['CATCH =', 'BACK IN'], ['FINAL', 'BOSS'], ['COMEBACK'], ['NO STING'], ['HAND UP!'], ['20TH', 'ANNIVERSARY'], ['ALL IN'], ['HIT ME!']];   // Astra 10/26: the advertised anniversary, not a counted run
// the arena marquee alludes to the weekend without printing the tournament's name (rectangular frame, never the welcome-sign silhouette)
const MARQUEE = ['WELCOME TO THE FAMILY', '15 YEARS OF DODGEBALL'];
const WC_ALLUDE = [['CATCH =', 'BACK IN'], ['BANGKOK', '2026'], ['45', 'NATIONS'], ['NO-BLOCKING'], ['HAND UP!'], ['BURDEN!'], ['GOLD', 'OR BUST'], ['HIT ME!']];
const WC_MARQUEE = ['WORLD CHAMPIONSHIPS', 'BANGKOK 2026', '155 TEAMS, 6 DIVISIONS'];
let ALLUDE_NOW = null, MARQUEE_NOW = null;
const FACTS_GORDON_STORY = true;   // deck B (Gordon's own Sin City story) is approved by Gordon (relayed by main 2026-10-26)
// per-round difficulty: the weekend ramps from beatable to the GLITCH KING. Offsets on top of each team's ratings, tuned by
// simulation (tools: sim by round, FINAL BOSS win rate measured per opponent); Phase 1 found the catch-first and power-arm
// profiles crushed FINAL BOSS early, so the easy pools sit well below the defaults.
const WK_OFF = {1: -0.2, 2: -0.16, 3: -0.15, 4: -0.12, 5: -0.1, 6: -0.1, 7: -0.12, 8: -0.12, 9: -0.11, 10: -0.07, 11: -0.09, 12: -0.04, 13: -0.08, 14: -0.06, 15: -0.02, 16: -0.04};
// the Sin City staff (photo order, left to right). All eight mapped by Gordon 10/27.
// Gordon 10/27: the staff names, spelled exactly as given; alphabetical by last name in the thank-you line. Gordon mapped every face.
const STAFF_NAMES = ['Alexandra Bustamante', 'Jamell Dorton', 'Casey Flammond', 'Val Horton', 'Jake Mason', 'Anh Phan', 'Brendan Tickner', 'Chris Yeh'];
const STAFF_CREDITS = [
  { name: 'Jamell Dorton', role: 'Sin City Staff', alt: 'Jamell Dorton, illustrated' },
  { name: 'Casey Flammond', role: 'Sin City Staff', alt: 'Casey Flammond in a rainbow wig, illustrated' },
  { name: 'Jake Mason', role: 'Tournament Commissioner', alt: 'Commissioner Jake Mason, illustrated' },
  { name: 'Brendan Tickner', role: 'Sin City Staff', alt: 'Brendan Tickner, illustrated' },
  { name: 'Alexandra Bustamante', role: 'Sin City Staff', alt: 'Alexandra Bustamante, illustrated' },
  { name: 'Chris Yeh', role: 'Sin City Staff', alt: 'Chris Yeh, illustrated' },
  { name: 'Anh Phan', role: 'Sin City Staff', alt: 'Anh Phan, illustrated' },
  { name: 'Val Horton', role: 'Sin City Staff', alt: 'Val Horton, illustrated' },
];
// officials on the far sideline: the head referee at the center line, a line judge at each far corner
const STAFF_OFFICIALS = [
  { name: 'Jake Mason', x: 0, z: -(HZ + 0.95), look: { g: 'm', hs: 'crop', hc: '#5a3a24', skin: '#e8b48e', beard: '#4a2e1c', ht: 1.03, bw: 1.02 } },
  { name: 'Casey Flammond', x: -(HX + 0.9), z: -(HZ + 0.45), look: { g: 'm', hs: 'rainbow', hc: '#ff8a1f', skin: '#f0c09a', beard: '#c46a32', specs: '#1b1b1b', ht: 0.98, bw: 1 } },
  { name: 'Alexandra Bustamante', x: HX + 0.9, z: -(HZ + 0.45), look: { g: 'f', hs: 'curly', hc: '#1c1410', skin: '#b07a55', specs: '#1b1b1b', ht: 0.92, bw: 1.05 } },
];
const POST_KEY = 'fbg-post-v1';
const POST_PRI = { double: 5, save: 4, catchBack: 3, catch: 2, out: 1 };
// Coach Fiore's next steps: each one is a rule the game enforces (RULES, the title card), never a diagnosis of the player
const FIORE_STEPS = [
  'Catch, then answer right away: a catch puts the thrower out and brings your next teammate back in.',
  'When a ball pops off a teammate, go get it. Catch it before the floor and your teammate stays in.',
  'Carry the ball past your attack line before you throw, and rush only the balls on your right.',
  'Throw on dash steps 4 to 7 for a power shot.',
  'Hold a ball to block: a ball in your hands can stop a throw.',
];
// Commissioner Jake Mason's sportsmanship lines (dot's brief): encouragement, never a claim that sportsmanship was measured
const JAKE_LINES = ['Big respect for every player. Let\'s keep it kind!', 'Win or lose, there\'s room for a fresh start.', 'Make room to celebrate each other.', 'Take a bow, take a breath, and bring kindness next round!'];
const WK_KEY = 'fbg-weekend-v1';
const SUN_ROUNDS = ['WINNERS ROUND 1', 'WINNERS QUARTERFINAL', 'WINNERS SEMIFINAL', 'WINNERS FINAL', 'GRAND FINAL'];
function QUICK_POOL() { return ['glitches'].concat(WK_TEAMS.filter(t => tac2NonMale(t) >= 2).map(t => t.id), SC.team === 'finalboss' ? [] : ['finalboss']).filter(id => id !== SC.team); }
// ---- Sin City: play as any weekend team (Gordon 12/6: the same "Playing as" chip as World Champions; FINAL BOSS by default, zero taps).
// The picked team is the home side: its roster, kit, crest, colors, signs and ratings (teams.json), never its AI-only abilities.
// FINAL BOSS then joins the field as an opponent with its real roster (FIORE keeps her pixie). The Sin City RULES never change.
const SC_KEY = 'fbg-sc-team-v1';
const SC = { team: 'finalboss' };
function scOK(id) { return id === 'finalboss' || WK_TEAMS.some(t => t.id === id); }
function scLoad() { try { const v = localStorage.getItem(SC_KEY); return v && scOK(v) ? v : 'finalboss'; } catch (e) { return 'finalboss'; } }
function scSave(id) { try { if (id === 'finalboss') localStorage.removeItem(SC_KEY); else localStorage.setItem(SC_KEY, id); } catch (e) { } }
function scFB() { return SC.team === 'finalboss'; }
// FINAL BOSS in the weekend team shape (as an opponent): the real roster, strength-forward lines only (FB_STRENGTH), no invented weakness.
// The captain is BELLAMY (FB_STRENGTH: "calls the plays"); the open YOU slot does not travel.
const FB_WK = { id: 'finalboss', fb: true, name: 'FINAL BOSS', short: 'FINAL BOSS', lvl: 'hard', rank: 13, pool: 'A', colors: LIGHTS_OUT.colors, sig: '#FFC93C', dark: '#14254F', shape: 'crown', crest: CREST_FB,
  emblem: '<path d="M13 30V17l6 6 5-9 5 9 6-6v13z" fill="#FFC93C" stroke="#14254F" stroke-width="2" stroke-linejoin="round"/>',
  who: 'Coach Nina Fiore\'s team, the best-coached team in the building.', scout: 'Reads the ball count, the clock and the score. Catches win games: expect them to answer every throw.',
  weak: { stat: 'none', text: 'Captain BELLAMY calls the plays. No weakness on the board.' }, ab: [], signs: ['FINAL BOSS!', 'COACH NINA #1', 'CATCH = BACK IN'], taunt: '', w: TACTICS.finalboss,
  get players() { return ROSTER.filter(r => !r.open && r.key !== 'BELLAMY').map(r => ({ key: r.key, num: r.num, skin: r.skin, build: r.build, shots: r.shots || SHOTS_BY[r.key] })); },
  get boss() { const r = ROSTER.find(x => x.key === 'BELLAMY'); return { key: r.key, stage: 'CAPTAIN BELLAMY', num: r.num, skin: r.skin, build: r.build, shots: r.shots || SHOTS_BY[r.key] }; } };
function scName(id) { return id === 'finalboss' ? 'FINAL BOSS' : ((wkTeam(id) || {}).short || 'FINAL BOSS'); }
function scHomeDefs(id) {
  // the home roster: FINAL BOSS's ROSTER, or the weekend team's captain and players (8, so nobody sits)
  if (id === 'finalboss' || !wkTeam(id)) return ROSTER;
  const t = wkTeam(id); return [t.boss].concat(t.players).map((p, i) => ({ key: p.key, num: p.num, skin: p.skin, build: p.build, shots: p.shots, look: p.look, role: p.role, label: p.key, scCaptain: i === 0 }));
}
function tac2Seeded(seed) { let x = (seed >>> 0) || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
function wkTeam(id) { return id === 'glitches' ? GLITCHES_WK : (id === 'finalboss' ? FB_WK : (WK_TEAMS.find(t => t.id === id) || null)); }
function wkLoad() { try { const v = JSON.parse(localStorage.getItem(WK_KEY) || 'null'); if (!(v && v.v === 1 && v.pools)) return null; if (!v.me) { v.me = 'finalboss'; v.mp = 'A'; } return v; } catch (e) { return null; } }   // runs from before the team chip are FINAL BOSS's
function wkSave(w) { try { if (w) localStorage.setItem(WK_KEY, JSON.stringify(w)); else localStorage.removeItem(WK_KEY); } catch (e) { } }
function seeded(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function wkPower(id) { if (id === 'finalboss') return 0.7; const t = wkTeam(id); if (!t || id === 'glitches') return 0.8; const r = t.rt; return (r.aware + r.catch + r.acc + r.power + r.foot + r.comp) / 6 + (WK_OFF[t.rank] || 0) + 0.004 * t.rank; }
function oppFromWK(t) {
  // a weekend team becomes the engine's opponent shape; THE GLITCHES keep their visor, crown and phase two
  if (!t || t.id === 'glitches') return Object.assign({}, BOSS_TEAM, { id: 'glitches', wk: GLITCHES_WK, sig: '#a6f23a', dark: '#17131f', abilities: [], built: true });
  if (t.id === 'finalboss') t = Object.assign({}, FB_WK, { wcKit: lightsOutKit(LIGHTS_OUT.colors, false), players: FB_WK.players, boss: FB_WK.boss });   // FINAL BOSS as an opponent: its Lights Out Day One kit
  return { id: t.id, wk: t, built: true, name: t.name, short: t.short, colors: t.colors, sig: t.sig, dark: t.dark, emblem: t.shape, style: null, tactic: null, abilities: [], visor: false, crown: false, p2: false,
    players: t.players.map(p => ({ key: p.key, num: p.num, skin: p.skin, build: p.build, shots: p.shots, look: p.look, role: p.role })),
    boss: { key: t.boss.key, stage: t.boss.stage, num: t.boss.num, skin: t.boss.skin, build: t.boss.build, shots: t.boss.shots, look: t.boss.look, role: t.boss.role } };
}
function svgURI(inner, vb) { return 'url("data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb || '0 0 48 48'}">${inner}</svg>`) + '")'; }
function ord(n) { return n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th'); }

// ---- Fun Fabulous Facts card component (from fabulous-facts-20261026/ship card.js and anim.js, same timeline as Gordon's preview)
const FF = (function () {
  const escH = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/(\S+-\S+)/g, '<span style="white-space:nowrap">$1</span>');
  function frame() {
    const W = 1920, H = 1080, i = 40, c = 64;
    const pts = [[i + c, i], [W - i - c, i], [W - i, i + c], [W - i, H - i - c], [W - i - c, H - i], [i + c, H - i], [i, H - i - c], [i, i + c]];
    const poly = pts.map(p => p.join(',')).join(' ');
    let bulbs = '', n = 0; const step = 44; let carry = 0;
    for (const [a, b] of pts.map((p, k) => [p, pts[(k + 1) % pts.length]])) {
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      for (let t = carry; t < L; t += step) { bulbs += `<circle class="b${n % 2 ? ' alt' : ''}" cx="${(a[0] + dx * t / L).toFixed(1)}" cy="${(a[1] + dy * t / L).toFixed(1)}" r="9.5"/>`; n++; }
      carry = (carry - L) % step; if (carry < 0) carry += step;
    }
    return `<svg class="ff-frame" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon class="inner" points="${poly}"/><polygon class="band" points="${poly}"/><polygon class="edge" points="${poly}"/><g class="bulbs">${bulbs}</g></svg>`;
  }
  const crownI = '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M6 50 L10 18 L24 34 L32 10 L40 34 L54 18 L58 50 Z" fill="#FFC93C" stroke="#0E0B16" stroke-width="4" stroke-linejoin="round"/><circle cx="10" cy="16" r="5" fill="#F6E7C8" stroke="#0E0B16" stroke-width="3"/><circle cx="32" cy="8" r="5" fill="#F6E7C8" stroke="#0E0B16" stroke-width="3"/><circle cx="54" cy="16" r="5" fill="#F6E7C8" stroke="#0E0B16" stroke-width="3"/></svg>';
  const bulbI = '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="22" fill="#FFC93C" stroke="#0E0B16" stroke-width="4"/><circle cx="32" cy="32" r="9" fill="#F6E7C8"/></svg>';
  const qmark = '<svg class="ff-qmark" viewBox="0 0 130 100" aria-hidden="true"><path d="M8 96 V58 C8 26 22 8 52 2 L56 18 C38 24 32 34 32 50 H56 V96 Z M74 96 V58 C74 26 88 8 118 2 L122 18 C104 24 98 34 98 50 H122 V96 Z"/></svg>';
  const PRISM = ['#E40303', '#FF8C00', '#FFED00', '#008026', '#004DFF', '#750787', '#FFFFFF', '#FFAFC8', '#5BCEFA', '#613915', '#000000'];
  const prism = '<div class="ff-prism" aria-hidden="true">' + PRISM.map(c => `<i style="background:${c}"></i>`).join('') + '</div>';
  const label = (card) => card.deck === 'B' ? `<p class="ff-label">${crownI}<span>Gordon's Sin City</span></p>${prism}` : `<p class="ff-label">${bulbI}<span>${card.layout === 'dyk' ? 'Did you know?' : (card.exp ? 'Fabulous experience' : 'Fabulous fact')}</span></p>${prism}`;
  function render(card, o) {
    const el = document.createElement('div'); el.className = `ff L-${card.layout}${o.mobile ? ' m' : ''} D-${card.deck}`;
    el.style.setProperty('--u', (o.width / 1920) + 'px'); el.dataset.id = card.id;
    const portal = `<div class="ff-portal"><img alt="" src="${o.spotBase}spot-${card.spot}${o.spotSuffix}"></div>`;
    let col;
    if (card.layout === 'big') col = `${label(card)}<svg class="ff-num" viewBox="0 0 1000 380" preserveAspectRatio="xMinYMid meet" role="img" aria-label="${escH(card.num)}"><text x="8" y="318" font-size="380" stroke-width="16">${escH(card.num)}</text></svg><p class="ff-body">${escH(card.text)}</p>`;
    else if (card.layout === 'quote') col = `${label(card)}${card.exp ? '' : qmark}<p class="ff-quote">${escH(card.quote)}</p><p class="ff-body">${escH(card.text)}</p><p class="ff-by">${escH(card.by)}</p>`;
    else col = `${label(card)}<p class="ff-head">${escH(card.head)}</p><p class="ff-body">${escH(card.text)}</p>`;
    el.innerHTML = frame() + portal + `<div class="ff-col">${col}</div>`;
    return el;
  }
  function fit(root) {
    root.querySelectorAll('.ff-num').forEach(svg => {
      const t = svg.querySelector('text'); let fs = +t.getAttribute('font-size') || 380; if (!svg.dataset.fit) { fs = 380; t.setAttribute('font-size', fs); }
      try { while (t.getComputedTextLength() > 980 && fs > 120) { fs -= 10; t.setAttribute('font-size', fs); } } catch (e) { }
      const h = Math.round(fs * 0.93); svg.setAttribute('viewBox', `0 0 1000 ${h}`); t.setAttribute('y', Math.round(fs * 0.83)); svg.style.height = `calc(${h} * var(--u))`; svg.dataset.fit = '1';
    });
  }
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), seg = (t, a, d) => clamp((t - a) / d), outCubic = p => 1 - Math.pow(1 - p, 3);
  const outBack = p => { const c = 1.7; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };
  const fmt = (n, card) => { const s = Math.round(n).toLocaleString('en-US'); if (card.num === '#1') return '#' + s; if (/th$/.test(card.num)) return s + 'th'; return s + (card.num.endsWith('+') ? '+' : ''); };
  const T = { scrimIn: 0, cardIn: 0.08, cardD: 0.22, label: 0.3, count: 0.45, countD: 1.0, portal: 0.5, body: 0.7, vo: 0.8, exitD: 0.3 };
  const duration = (card, voSecs) => Math.max(5.0, T.vo + (voSecs || 4) + 0.6) + T.exitD;
  function seek(root, card, t, o) {
    const total = o.total || duration(card, o.voSecs), exitStart = Math.min(o.exitAt != null ? o.exitAt : Infinity, total - T.exitD), ex = seg(t, exitStart, T.exitD);
    const ff = root.querySelector('.ff'), scrim = root.querySelector('.ff-scrim'), R = !!o.reduced;
    if (scrim) scrim.style.opacity = (seg(t, T.scrimIn, 0.2) * (1 - ex)).toFixed(3);
    const pin = outCubic(seg(t, T.cardIn, T.cardD)), sc = R ? 1 : (1.25 - 0.25 * pin) * (1 - 0.04 * ex);
    ff.style.opacity = (R ? seg(t, T.cardIn, 0.15) : pin) * (1 - ex); ff.style.transform = `scale(${sc.toFixed(4)})`;
    const pl = R ? 1 : outCubic(seg(t, T.label, 0.2));
    root.querySelectorAll('.ff-label, .ff-prism').forEach(e => { e.style.opacity = pl; e.style.transform = `translateX(${((1 - pl) * -24).toFixed(1)}px)`; });
    const txt = root.querySelector('.ff-num text');
    if (txt && card.count != null) { const pc = R ? 1 : outCubic(seg(t, T.count, T.countD)); txt.textContent = pc >= 1 ? card.num : fmt(card.count * pc, card); /* a count-up number never runs under the medallion */ try { if (txt.getComputedTextLength() > 980) fit(root); } catch (e) { } txt.parentNode.style.opacity = R ? 1 : seg(t, T.count - 0.05, 0.1); }
    const portal = root.querySelector('.ff-portal'), img = portal && portal.querySelector('img');
    if (portal) {
      const pp = R ? 1 : outBack(seg(t, T.portal, 0.28)); portal.style.transform = `scale(${pp.toFixed(4)})`; portal.style.opacity = R ? 1 : clamp(pp * 2);
      if (img) { let y = 0, sx = 1, sy = 1; if (!R) for (const b of [1.6, 3.2]) { const p = seg(t, b, 0.5); if (p > 0 && p < 1) { y = -Math.sin(p * Math.PI) * 18; const sq = p > 0.85 ? (1 - p) / 0.15 : 0; sx = 1 + 0.04 * sq; sy = 1 - 0.04 * sq; } } img.style.transform = `translateY(${y.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`; }
    }
    root.querySelectorAll('.ff-body, .ff-quote, .ff-head, .ff-qmark, .ff-by').forEach((e, i) => { const p = R ? 1 : outCubic(seg(t, T.body + i * 0.06, 0.24)); e.style.opacity = p; e.style.transform = `translateY(${((1 - p) * 16).toFixed(1)}px)`; });
    const g = root.querySelector('.ff-frame .bulbs'); if (g) g.classList.toggle('chase', !R && Math.floor(t * 4) % 2 === 1);
    return { total, done: t >= exitStart + T.exitD };
  }
  return { render, fit, seek, duration, T };
})();

Object.assign(Sfx.prototype, {
  // lazy clips (team intros, ability tells, fact reads, weekend calls): fetched only when a match or card needs them, so a phone never downloads all of it
  loadOne(n, url) {
    this.want = this.want || {}; this.buf = this.buf || {};
    if (this.buf[n]) return; this.want[n] = url;
    if (!this.on || !this.ctx || !this.loading) return;
    this.lone = this.lone || {}; if (this.lone[n]) return; this.lone[n] = 1;
    fetch(url).then(r => r.ok ? r.arrayBuffer() : null).then(ab => { if (ab) this.ctx.decodeAudioData(ab, b => { this.buf[n] = b; }, () => { }); }).catch(() => { });
  },
  flushWant() { for (const k in (this.want || {})) this.loadOne(k, this.want[k]); },
  voH(n, prio = 2) {
    // an announcer read that can be cut: returns the source so a skipped fact card stops its read at once
    if (!this.on || !this.ctx) return null; const now = this.ctx.currentTime;
    const s = this.smp(n, 1, 1, 0, this.vBus); if (!s) return null;
    const d = s.buffer.duration; this.voUntil = now + d; this.voPrio = prio; if (this.onVo) this.onVo(n);
    this.bedBus.gain.cancelScheduledValues(now); this.bedBus.gain.setTargetAtTime(0.4, now, 0.04); this.bedBus.gain.setTargetAtTime(1, now + d, 0.35);
    if (this.musBus) { this.musBus.gain.cancelScheduledValues(now); this.musBus.gain.setTargetAtTime(0.14, now, 0.05); this.musBus.gain.setTargetAtTime(0.3, now + d, 0.4); }
    return s;
  },
  stopH(s) { if (!s || !this.ctx) return; try { s.stop(this.ctx.currentTime + 0.12); } catch (e) { } this.voUntil = 0; if (this.musBus) this.musBus.gain.setTargetAtTime(0.3, this.ctx.currentTime, 0.2); if (this.bedBus) this.bedBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.2); },
});

Object.assign(Game.prototype, {
  // ------------------------------------------------ opponents: build, swap, look
  makeOppTeam() {
    // World Champions: the nation's kit (home, or away on a clash)
    const k1 = (this.opp.wk && this.opp.wk.wcKit) || kitFrom(this.opp.colors); this.kit1 = k1; this.teams[1] = [];
    for (const def of this.opp.players) { const a = new Athlete(this, def, 1); a.drawKit(k1); a.def = def; this.teams[1].push(a); }
    const b = new Athlete(this, Object.assign({ isBoss: true }, this.opp.boss), 1); b.drawKit(k1); this.boss = b; b.stage = this.opp.boss.stage || this.opp.boss.key; this.teams[1].splice(3, 0, b);
  },
  athleteExtras(a) {
    const t = document.createElement('div'); t.className = 'fbg-tag t' + a.team; t.innerHTML = `<div class="fbg-you" hidden>YOU<b class="fbg-x2" hidden>x2</b></div><div class="fbg-note" hidden></div>`;
    this.$.world.appendChild(t); a.tag = t; a.tagYou = t.querySelector('.fbg-you'); a.tagNote = t.querySelector('.fbg-note'); a.tagX2 = t.querySelector('.fbg-x2');
    const ring = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.ringTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffc83d', opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; ring.renderOrder = 2; ring.visible = false; this.scene.add(ring); a.ring = ring;
    this.footTexT = this.footTexT || [teamFootTex(0), teamFootTex(1)];
    const foot = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: this.footTexT[a.team], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: a.team === 0 ? '#ffc83d' : OPPC.sig, opacity: 0.42 }));
    foot.rotation.x = -Math.PI / 2; foot.renderOrder = 1; foot.visible = false; this.scene.add(foot); a.foot = foot;
  },
  setOpponent(t) {
    // swap the whole opposing team between matches (weekend opponents, or back to THE GLITCHES for a quick match)
    const want = t ? t.id : 'glitches'; if (this.opp && (this.opp.id || 'glitches') === want && this.teams[1].length) return;
    for (const a of this.teams[1]) {
      this.scene.remove(a.root); this.scene.remove(a.shadow); this.scene.remove(a.ring); this.scene.remove(a.foot); a.tag.remove();
      for (const g of a.geos) g.dispose(); a.jerseyTex.dispose(); a.faceTex.dispose(); a.mats.torso.dispose(); a.mats.head.dispose(); a.ring.material.dispose(); a.foot.material.dispose();
    }
    this.opts.opponent = oppFromWK(t); this.opp = this.opts.opponent;
    this.makeOppTeam(); for (const a of this.teams[1]) this.athleteExtras(a);
    this.all = this.teams[0].concat(this.teams[1]);
    this.oppStyle = 'glitches'; this.assignRatings();
    this.tactic = [this.scTactic(), Object.assign({}, TACTICS.glitches, this.opp.wk && this.opp.id !== 'glitches' ? this.opp.wk.w : {})];
    this.applyOppLook(); this.applyLook(this.look); this.applyMode(this.mode);
    this.resetMatch(); if (this.phase === 'title') this.attract();
  },
  applyOppLook() {
    const o = this.opp, W = o.wk || GLITCHES_WK, glitch = (o.id || 'glitches') === 'glitches';
    OPPC.sig = o.sig || '#a6f23a'; OPPC.dark = o.dark || '#17131f'; OPPC.id = o.id || 'glitches';
    const r = this.root.style; r.setProperty('--fbg-lime', OPPC.sig); r.setProperty('--fbg-oppdk', OPPC.dark);
    if (glitch || !W.emblem) r.removeProperty('--sh-pixel'); else r.setProperty('--sh-pixel', svgURI(W.emblem));
    const tn = this.root.querySelector('.fbg-team.r .fbg-tname'); if (tn) { tn.innerHTML = `<span>${esc(o.name)}</span><span class="fbg-crest g">${W.crest || CREST_GL}</span>`; this.hudNamesFit(); }
    const bs = this.$.boss && this.$.boss.querySelector('span'); if (bs) bs.textContent = glitch ? 'GLITCH KING' : (this.boss.stage || this.boss.name);
    this.$.boss.classList.toggle('wk', !glitch);
    // the team's emblem as a white sprite texture (confetti, trails, catch rings) so the opponent's cues carry its SHAPE as well as its color
    if (glitch) this.tex.t1 = this.tex.pixel;
    else {
      const tex = canvasTex(64, 64, () => { }); this.tex.t1 = tex; const img = new Image(); this.oppImg = img;
      img.onload = () => { if (this.oppImg !== img) return; tex.userData.redraw((c, w, h) => { c.clearRect(0, 0, w, h); c.drawImage(img, 4, 4, w - 8, h - 8); c.globalCompositeOperation = 'source-in'; c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); }); if (this.ribbonTex) this.paintRibbon(); };
      img.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 6 36 38" width="64" height="64">${W.emblem}</svg>`);
    }
    RIM_T1.color.value.set(this.mode === 'vc' ? '#6ff3ff' : (glitch ? '#c8ff6a' : shade(OPPC.sig, 0.3)));
    this.buildAbilities();
    // lazy audio for this opponent: two intro calls and the ability tells
    if (!glitch && !W.nat && !W.fb) { this.sfx.loadOne('intro_' + o.id + '_1', this.base + 'assets/weekend/audio/' + o.id + '-1.mp3'); this.sfx.loadOne('intro_' + o.id + '_2', this.base + 'assets/weekend/audio/' + o.id + '-2.mp3'); }
    for (const A of (W.ab || [])) this.sfx.loadOne(A.sfx, this.base + 'assets/audio/' + A.sfx + '.mp3');
    for (const n of ['crowd_fb_chant', 'crowd_handup', 'crowd_catch_build']) this.sfx.loadOne(n, this.sfx.base + n + '.mp3');
    if (this.signs) this.drawSigns();
  },
  // ------------------------------------------------ abilities: one engine hook each, each with a tell (call-out in the team's color and shape, a sound, a particle)
  buildAbilities() { this.AB = {}; this.abT = {}; this.abState = { key: false, burst: 0, mid: false }; for (const A of ((this.opp.wk && this.opp.wk.ab) || [])) this.AB[A.hook] = this.AB[A.hook] || A; },
  ab(h, a) { return (!a || a.team === 1) && this.AB ? this.AB[h] || null : null; },
  abTell(a, A, gap = 150) {
    if (!A || !a) return; this.abT = this.abT || {}; const key = A.name + ':' + a.key;
    this.awStat('ab_' + A.hook); this.qaLog('ability', { name: A.name, who: a.key });
    if (this.frame < (this.abT[A.name] || 0) && this.frame < (this.abT[key] || 0)) return;
    this.abT[A.name] = this.frame + gap; this.abT[key] = this.frame + gap;
    this.pop(a, A.say, 'small lime sh1'); this.sfx.smp(A.sfx, 0.85);
    if (!this.rm) for (let i = 0; i < 7; i++) { const g = Math.random() * Math.PI * 2; this.spawnSprite({ tex: this.tex.t1 || this.tex.pixel, x: a.x, y: a.h + 1.6 * a.scale, z: a.z, s: 0.24, s1: 0.12, life: 26, vx: Math.cos(g) * 1.6, vy: 2.2, vz: Math.sin(g) * 0.8, g: 5, color: OPPC.sig, normal: true, alpha: 0.95 }); }
  },
  abExtra(kind) {
    // extra amounts fed into the existing ability kinds (fake bait, quick feet on a jammer burst)
    if (kind === 'fakeBait' && this.AB.fake) return this.AB.fake.k.bait;
    if (kind === 'moveSpeed' && this.AB.burst && this.frame < (this.abState.burst || 0)) return this.AB.burst.k.mul - 1;
    return 0;
  },
  abPow(a) {
    // throw speed from abilities: proofing (a held ball rises), hero answer (after a catch), key change (behind by 2)
    if (a.team !== 1 || !this.AB) return 1; let m = 1;
    const P = this.AB.proof; if (P && a.heldF) m *= 1 + (P.k.max - 1) * Math.min(1, a.heldF / (P.k.sec * 60));
    if (this.AB.answer && a.answer) m *= this.AB.answer.k.power;
    if (this.AB.keychange && this.abState.key) m *= this.AB.keychange.k.power;
    return m;
  },
  abAccM(a) { if (a.team !== 1 || !this.AB) return 1; let m = 1; if (a.sig && a.sig.k.acc) m *= a.sig.k.acc; if (this.AB.bloom && a.bloom > 0) m *= this.AB.bloom.k.acc; return m; },
  abOnThrow(a, it, inAir, power) {
    // at the windup (dodge on the load): signature throws, the boa fake and pass-then-throw tempo, each told before the ball leaves
    if (a.team !== 1 || !this.aiPlays(a) || it.pass || inAir || power) return false;
    const boa = this.AB.boa; if (boa && !a.boaSoft && !a.syncTarget && Math.random() < boa.k.p) {
      a.set('pump'); a.boaSoft = true; this.abTell(a, boa, 90); this.awStat('fakes');
      for (const f of this.inPlayers(0)) if (this.aiPlays(f) && this.viewOf(f, a.x, a.z) === 1 && !f.locked() && Math.random() < 0.6 * (f.rt || FB_BASE).aware) { f.ai.react = { fake: true, B: { state: 'flight' }, aware: true, kind: 'dodge', at: (this.wf || 0) + 1, impactF: (this.wf || 0) + 14 }; this.awStat('fakeBaited'); }
      return true;
    }
    const S = this.AB.shot; if (S && !a.syncTarget && Math.random() < 0.34) { a.sig = S; this.abTell(a, S, 100); }
    if (this.AB.answer && a.answer) this.abTell(a, this.AB.answer, 100);
    return false;
  },
  abRelease0(a, B) { B.sig = null; if (a.team === 1 && a.sig && a.sig.k.release) B.h = a.h + a.sig.k.release * a.scale; },
  abRelease1(a, B, t) {
    if (a.team !== 1) { if (a.boaSoft) a.boaSoft = false; return; }
    const S = a.sig; a.sig = null; a.windMul = 0;
    if (a.boaSoft) { a.boaSoft = false; const sp = 0.85; B.vx *= sp; B.vz *= sp; const tt = t ? Math.hypot(t.x - B.x, t.z - B.z) / Math.hypot(B.vx, B.vz) : 0.6; B.grav = 6 * VK; B.vh = (0.4 * (t ? t.scale : 1) - B.h) / tt + 0.5 * B.grav * tt; }
    if (a.answer) a.answer = false;
    if (a.bloom > 0) a.bloom--;
    if (!S) return;
    B.sig = S; B.trailC = OPPC.sig; const k = S.k;
    if (k.flat) { B.h = Math.max(0.42, k.aim * (t ? t.scale : 1)); B.vh = 0; B.grav = 0; }
    if (k.curve) B.curve = { a: (Math.random() < 0.5 ? -1 : 1) * k.curve * 9, from: 16 };
    if (k.wobble) B.wob = k.wobble;
    if (k.hard) B.hard = true;
    if (k.back && t) { /* bouquet: aimed at the back row (targeted in abTarget) */ }
  },
  abTarget(a, t) {
    // bouquet toss: a high lob over the front line onto the back row
    if (a.team === 1 && a.sig && a.sig.k.back) { const foes = this.inPlayers(0).filter(f => f.oob === 0); if (foes.length) return foes.slice().sort((p, q) => p.x - q.x)[0]; }
    return t;
  },
  abFlight(B) {
    if (B.curve && B.age > B.curve.from && B.live !== null) { const sp = Math.hypot(B.vx, B.vz) || 1; B.vx += -B.vz / sp * B.curve.a * DT; B.vz += B.vx / sp * B.curve.a * DT; }
    if (B.wob) { const sp = Math.hypot(B.vx, B.vz) || 1, w = Math.cos(B.age * 0.5) * B.wob * 9 * DT; B.vx += -B.vz / sp * w; B.vz += B.vx / sp * w; if (B.age % 3 === 0 && !this.rm) this.sparkle(B.x, B.h, B.z); }
    if (B.sig && B.live && B.age % 3 === 0 && !this.rm) this.spawnSprite({ tex: this.tex.t1 || this.tex.pixel, x: B.x, y: B.h, z: B.z, s: 0.22, s1: 0.08, life: 16, color: OPPC.sig, alpha: 0.9 });
  },
  abCatchMul(a, hImp, sc) {
    // catch choices: lasso reach above the waist, pyramid stunts for high balls, tens at chest height
    if (a.team !== 1 || !this.AB) return 1; let m = 1;
    if (this.AB.reach && hImp > 0.6 * sc) m *= this.AB.reach.k.mul;
    if (this.AB.tens && hImp > 0.6 * sc && hImp < 1.5 * sc) m *= 1.15;
    return m;
  },
  abHighCatch(a, hImp, sc) { const P = this.ab('highcatch', a); return !!(P && hImp > 1.3 * sc && hImp < 2.0 * sc && Math.random() < P.k.p); },
  abCatchTell(a, hImp, sc) {
    if (a.team !== 1) return;
    if (this.AB.reach && hImp > 0.6 * sc) this.abTell(a, this.AB.reach);
    else if (this.AB.highcatch && hImp > 1.3 * sc) this.abTell(a, this.AB.highcatch);
    else if (this.AB.tens && hImp > 0.6 * sc && hImp < 1.5 * sc) this.abTell(a, this.AB.tens);
  },
  abErrMul(a) { return a.team === 1 && this.AB && this.AB.tens ? 0.4 : 1; },
  abOnNotice(a, B, kind, impactF, hImp, sc) {
    // team reactions that ride on a noticed throw: rescue dives, the partner dip, the school of fish, the moon hop and the jammer burst
    if (a.team !== 1 || !this.AB) return kind;
    const R = this.AB.rescue;
    if (R && kind !== 'catch' && kind !== 'block' && Math.random() < 0.45) {
      const sp = Math.hypot(B.vx, B.vz) || 1, ux = B.vx / sp, uz = B.vz / sp;
      const ix = a.x - ux * 0.95, iz = a.z - uz * 0.95;   // a point on the ball's path, just in front of the target
      const m = this.inPlayers(1).filter(m => m !== a && this.aiPlays(m) && !m.held && !m.locked() && m.oob === 0 && !(m.ai.react && m.ai.react.aware && m.ai.react.B.state === 'flight') && Math.hypot(m.x - ix, m.z - iz) < R.k.r).sort((p, q) => Math.hypot(p.x - ix, p.z - iz) - Math.hypot(q.x - ix, q.z - iz))[0];
      if (m && ix * m.side > 0.3) {
        m.ai.react = { B, aware: true, kind: 'save', at: (this.wf || 0) + 2, impactF: impactF - 3, tx: ix, tz: iz, rescue: true };
        m.ai.press = Math.max((this.wf || 0) + 3, impactF - 13); this.abTell(m, R, 120); this.awStat('rescues');
        if (R.k.partner) return 'duck';
      }
    }
    if (this.AB.moonhop && hImp < 0.9 * sc && kind !== 'catch' && kind !== 'block' && Math.random() < 0.8) { a.jumpMul = 1.3; a.landHold = this.AB.moonhop.k.land; kind = 'hop'; this.abTell(a, this.AB.moonhop, 90); }
    if (this.AB.burst && kind !== 'catch' && kind !== 'block' && !this.abState.burstUsed) { this.abState.burstUsed = true; this.abState.burst = this.frame + this.AB.burst.k.frames; this.abTell(a, this.AB.burst, 60); }
    const S = this.AB.school;
    if (S && kind !== 'catch' && kind !== 'block' && kind !== 'freeze') {
      const mates = this.inPlayers(1).filter(m => m !== a && this.aiPlays(m) && !m.held && !m.locked() && !m.ai.react && Math.hypot(m.x - a.x, m.z - a.z) < 2.6).sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z)).slice(0, S.k.n);
      if (mates.length) { for (const m of mates) m.ai.react = { B, aware: true, kind: 'dodge', at: (this.wf || 0) + S.k.lag, impactF, school: true }; this.abTell(a, S, 120); }
    }
    return kind;
  },
  abEvade(f, B) {
    // contact-time abilities: twirl and toe pick (cooldowns, so a second ball right after beats them), the cape over the upper body, the strobe step
    if (f.team !== 1 || !this.AB || !this.aiPlays(f)) return false;
    const fr = f.ai && f.ai.react, saw = fr && fr.aware && fr.B === B && fr.kind !== 'catch' && fr.kind !== 'block';
    f.abCd = f.abCd || {};
    const go = (A, p, test) => {
      if (!A || !test || this.frame < (f.abCd[A.hook] || 0) || Math.random() > p) return false;
      f.abCd[A.hook] = this.frame + (A.k.cd || 180); B.hitSet.add(f); this.abTell(f, A, 30); this.pop(f, 'MISS', 'tiny lime sh1'); this.awStat('abEvade_' + A.hook);
      return true;
    };
    const E = this.AB.evade;
    if (E && go(E, E.k.p, saw)) { if (!LOCKED.has(f.state)) { f.set(E.k.state); f.vz = (Math.random() < 0.5 ? -1 : 1) * 2.4; } return true; }
    const C = this.AB.cape;
    if (C && go(C, C.k.p, saw && B.h > f.h + 1.05 * f.scale)) return true;
    const T = this.AB.strobe;
    if (T && go(T, T.k.p, !!(fr && fr.aware && fr.B === B))) { const dz = (f.z > B.z ? 1 : -1) * 0.7; f.z = Math.max(-(HZ - 0.4), Math.min(HZ - 0.4, f.z + dz)); this.spawnSprite({ tex: this.tex.glow, x: f.x, y: f.h + 1.1, z: f.z - dz, s: 2.2, s1: 2.6, life: 12, color: OPPC.sig, alpha: 0.85 }); return true; }
    return false;
  },
  abOnCatch(f) {
    if (f.team !== 1 || !this.AB) return;
    if (this.AB.answer) { f.answer = true; f.windMul = this.AB.answer.k.wind; this.abTell(f, this.AB.answer, 90); }
    if (this.AB.bloom) { f.bloom = this.AB.bloom.k.uses; this.abTell(f, this.AB.bloom, 90); }
    if (this.AB.tens) this.abTell(f, this.AB.tens, 120);
  },
  abOnPass(from, to) {
    const P = this.ab('passthrow', from); if (!P || !this.aiPlays(to)) return;
    to.ai.plan = { k: 'throw' }; to.ai.delay = 3; to.ai.t = 0; to.windMul = P.k.wind; this.abTell(to, P, 90);
  },
  abOnFake(t, shooter) { const F = t === 1 && this.ab('fake'); if (F) this.abTell(shooter, F, 60); },
  abBlockP(f, p) { if (f.team === 1 && this.AB && this.AB.royal) { this.abTell(f, this.AB.royal, 90); return 0.98; } return p; },
  abBlockKind(a) { return a.team === 1 && this.AB && this.AB.royal; },
  abMulti(a, target) {
    // coordinated throws with an audible count-in: five-six-seven-eight, three-part harmony, the decree double
    const M = this.AB && this.AB.multi; if (!M || a.team !== 1) return false;
    const holders = this.inPlayers(1).filter(m => this.aiPlays(m) && m.held && m.held.cleared && m.oob === 0 && (!m.ai.plan || m.ai.plan.k === 'throw')).sort((p, q) => (p === a ? -1 : 0) - (q === a ? -1 : 0)).slice(0, M.k.n);
    if (holders.length < 2) return false;
    holders.forEach((m, i) => { m.ai.plan = { k: 'sync', s: { at: this.frame + M.k.count + i * (M.k.stagger || 0), target, team: 1 } }; m.ai.t = 0; });
    this.abTell(a, M, 60); this.awStat('sync');
    return true;
  },
  abTick() {
    // per play tick: proofing glow, key change, midnight strike near the end of the control clock
    if (!this.AB || this.phase !== 'play') return;
    for (const a of this.teams[1]) { if (a.held && a.role === 'in') { a.heldF = (a.heldF || 0) + 1; if (this.AB.proof && a.heldF === 150) this.abTell(a, this.AB.proof, 240); } else a.heldF = 0; }
    const K = this.AB.keychange;
    if (K) { const down = this.liveCount(0) - this.liveCount(1) >= 2; if (down && !this.abState.key) { this.abState.key = true; for (const a of this.teams[1]) if (a.rt) a.rt.comp = clampR(a.rt.comp + K.k.comp); const s = this.inPlayers(1)[0]; if (s) this.abTell(s, K, 600); this.popBrush('KEY CHANGE!', this.opp.short + ' FIND A HIGHER NOTE', 'lime', 0.3, 1.4); } else if (!down && this.abState.key && this.liveCount(0) <= this.liveCount(1)) { this.abState.key = false; for (const a of this.teams[1]) if (a.rt) a.rt.comp = clampR(a.rt.comp - K.k.comp); } }
    const MS = this.AB.midnight;
    if (MS) {
      if (this.ctlTeam !== 1) { this.abState.mid = false; this.abState.chime = false; }
      else {
        if (!this.abState.chime && this.ctlT >= RULES.control - 5) { this.abState.chime = true; this.sfx.smp(MS.sfx, 0.5); }
        if (!this.abState.mid && this.ctlT >= RULES.control - 3) {
          this.abState.mid = true;
          const H = this.inPlayers(1).filter(m => this.aiPlays(m) && m.held && m.held.cleared && m.oob === 0);
          const foes = this.inPlayers(0).filter(f => f.oob === 0);
          if (H.length && foes.length) { const tgt = foes.slice().sort((p, q) => this.viewOf(p, H[0].x, H[0].z) - this.viewOf(q, H[0].x, H[0].z))[0]; H.forEach((m, i) => { m.ai.plan = { k: 'sync', s: { at: this.frame + 6 + i * 2, target: tgt, team: 1 } }; m.ai.t = 0; }); this.abTell(H[0], MS, 300); }
        }
      }
    }
  },
  abBallFx(B) {
    // proofing: a held ball glows warm as it rises (the tell); jammer burst sparks at the skaters' feet
    if (B.state === 'held' && B.holder && B.holder.team === 1 && this.AB && this.AB.proof && B.holder.heldF > 60) { const g = B.glow.material; g.opacity = Math.min(0.8, (B.holder.heldF - 60) / 180); g.color.set('#ffb347'); B.glow.scale.setScalar(1.2 + 0.5 * Math.min(1, B.holder.heldF / 240)); }
  },
  // ------------------------------------------------ Sin City Weekend: Saturday pools, Sunday double elimination, ending at THE GLITCHES
  wkNew() {
    // the weekend from the picked team's side (me): it plays its own pool on Saturday (the seeded champions go straight to Sunday)
    const seed = (Math.random() * 1e9) | 0, R = seeded(seed), P = WK_BRACKET.pools, me = SC.team;
    const pools = { A: ['finalboss'].concat(P.A), B: P.B.slice(), C: P.C.slice(), D: P.D.slice() }, games = {};
    const mp = Object.keys(pools).find(k => pools[k].includes(me)) || 'seed';
    for (const p in pools) {
      games[p] = []; const ts = pools[p];
      for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
        const a = ts[i], b = ts[j]; if (a === me || b === me) continue;
        const pa = 1 / (1 + Math.exp(-(wkPower(a) - wkPower(b)) * 18)), aw = R() < pa, big = 2 + ((R() * 3) | 0), small = (R() * big) | 0;
        games[p].push({ a, b, w: aw ? a : b, s: aw ? [big, small] : [small, big] });
      }
    }
    const w = { v: 1, seed, me, mp, day: 'sat', pools, games, fb: [], sun: null, done: null };
    if (mp === 'seed') this.wkSunday(w, null);   // the seeded team waits for Sunday: the pool winners come to it
    return w;
  },
  wkSunday(w, st) {
    // Sunday's path from the picked team's side: the other pools' winners, then the seeded champions, then THE GLITCHES;
    // a loss sends it to Comeback Road against a runner-up (same shape as FINAL BOSS's original path: B1, C1, D1, seeded, GLITCHES)
    st = st || {}; for (const p of ['A', 'B', 'C', 'D']) st[p] = st[p] || this.wkStand(w, p);
    const others = ['A', 'B', 'C', 'D'].filter(p => p !== w.mp), seedMe = w.mp === 'seed';
    const path = seedMe ? others.map(p => st[p][0].id).concat(['glitches']) : others.map(p => st[p][0].id).concat([WK_BRACKET.seeded, 'glitches']);
    const mine = seedMe ? null : st[w.mp].slice(0, 2).map(r => r.id).find(id => id !== w.me);
    const ru = seedMe ? others.map(p => st[p][1].id) : [st[others[1]][1].id, st[others[2]][1].id, mine, st[others[0]][1].id];
    w.day = 'sun'; w.sun = { step: 0, losses: 0, reset: false, comeback: null, path, ru, poolPlace: seedMe ? 0 : st[w.mp].findIndex(r => r.id === w.me) + 1 };
  },
  wkStand(w, p) {
    const T = {}; for (const id of w.pools[p]) T[id] = { id, W: 0, L: 0, d: 0 };
    const add = (g) => { const [x, y] = g.s; T[g.a].d += x - y; T[g.b].d += y - x; if (g.w === g.a) { T[g.a].W++; T[g.b].L++; } else { T[g.b].W++; T[g.a].L++; } };
    for (const g of w.games[p]) add(g);
    const me = w.me || 'finalboss', mp = w.mp || 'A';
    if (p === mp) for (const r of w.fb.filter(r => r.day === 'sat')) add({ a: me, b: r.opp, w: r.win ? me : r.opp, s: r.pts });
    const h2h = (x, y) => { const gs = w.games[p].filter(g => (g.a === x && g.b === y) || (g.a === y && g.b === x)); if (p === mp) for (const r of w.fb.filter(r => r.day === 'sat' && (r.opp === x || r.opp === y) && (x === me || y === me))) gs.push({ w: r.win ? me : r.opp }); return gs.length ? (gs[0].w === x ? -1 : 1) : 0; };
    return Object.values(T).sort((a, b) => b.W - a.W || b.d - a.d || h2h(a.id, b.id) || wkPower(b.id) - wkPower(a.id));
  },
  wkInfo(w) {
    w = w || this.wk; if (!w || w.done) return null;
    if (w.day === 'sat') { const i = w.fb.length, opps = w.pools[w.mp].filter(id => id !== w.me); return { day: 'sat', opp: opps[i], label: `SATURDAY: POOL ${w.mp}, GAME ${i + 1} OF ${opps.length}`, short: 'POOL ' + w.mp, i }; }
    const S = w.sun;
    if (S.comeback) return { day: 'sun', opp: S.comeback, label: 'SUNDAY: COMEBACK ROAD', short: 'COMEBACK ROAD', comeback: true };
    return { day: 'sun', opp: S.path[S.step], label: 'SUNDAY: ' + SUN_ROUNDS[S.step] + (S.reset ? ', BRACKET RESET' : ''), short: SUN_ROUNDS[S.step], step: S.step };
  },
  wkRecord(win, pts) {
    const w = this.wk, n = this.wkMatch; if (!w || !n || n.recorded) return; n.recorded = true;
    w.fb.push({ day: n.day, opp: n.opp, win: !!win, pts: pts.slice(), label: n.short });
    if (n.day === 'sat') {
      if (w.fb.filter(r => r.day === 'sat').length >= w.pools[w.mp].length - 1) {
        const st = {}; for (const p of ['A', 'B', 'C', 'D']) st[p] = this.wkStand(w, p);
        const top = st[w.mp].slice(0, 2).map(r => r.id), place = st[w.mp].findIndex(r => r.id === w.me) + 1;
        if (!top.includes(w.me)) { w.done = { champion: false, place, why: `${scName(w.me)} finished ${ord(place)} in Pool ${w.mp}. Only the top 2 play on Sunday.` }; }
        else this.wkSunday(w, st);
      }
    } else {
      const S = w.sun;
      if (S.comeback) { if (win) { S.comeback = null; S.step++; } else { S.losses++; w.done = { champion: false, place: [7, 5, 4, 3][Math.min(3, S.step)], why: `Two Sunday losses end the weekend. ${scName(w.me)} fell on Comeback Road.` }; } }
      else if (win) { if (S.step >= 4) w.done = { champion: true, place: 1, why: `${scName(w.me)} beat THE GLITCHES and the GLITCH KING.` }; else S.step++; }
      else {
        S.losses++;
        if (S.step >= 4) { if (S.losses === 1) S.reset = true; else w.done = { champion: false, place: 2, why: 'The GLITCH KING keeps the crown, for now. Second place.' }; }
        else S.comeback = S.ru[S.step];
      }
    }
    wkSave(w);
  },
  wkPoolHTML(w, p) {
    const st = this.wkStand(w, p), name = (id) => wkTeam(id).short, crest = (id) => wkTeam(id).crest, me = w.me || 'finalboss';
    return `<div class="fbg-wk-pool${p === (w.mp || 'A') ? ' mine' : ''}"><h4>POOL ${p}</h4><ol>${st.map((r, i) => `<li class="${r.id === me ? 'fb' : ''}${i < 2 ? ' adv' : ''}"><span class="fbg-wk-cr">${crest(r.id)}</span><b>${esc(name(r.id))}</b><i>${r.W} to ${r.L}</i></li>`).join('')}</ol></div>`;
  },
  showBracket() {
    // the weekend board: next opponent first (scouting, tells and counters), then Saturday pools and the Sunday path
    this.phase = 'title'; this.picking = false; this.wkView = true;
    if (!this.wk) this.wk = wkLoad();
    if (this.wk && (this.wk.me || 'finalboss') !== SC.team) this.wk = null;   // a weekend belongs to the team that played it: a new pick starts a new weekend
    if (!this.wk) { this.wk = this.wkNew(); wkSave(this.wk); this.sfx.loadOne('vo_wk_welcome', this.sfx.base + 'vo_wk_welcome.mp3'); setTimeout(() => this.sfx.vo('vo_wk_welcome', 3), 600); }
    const w = this.wk, n = this.wkInfo(w), t = n ? wkTeam(n.opp) : null, art = this.base + 'assets/art/keyart-' + (this.native ? '1920' : '960') + '.jpg';
    this.sfx.music('music_weekend');
    const oth = ['A', 'B', 'C', 'D'].filter(p => p !== w.mp);
    const sun = w.sun, round = (i) => { const id = sun ? sun.path[i] : (i === 3 ? WK_BRACKET.seeded : (i === 4 ? 'glitches' : null)), tm = id ? wkTeam(id) : null, res = sun ? w.fb.filter(r => r.day === 'sun' && r.opp === id) : [];
      const st = !sun ? 'tbd' : res.some(r => r.win) ? 'won' : (res.length ? 'lost' : (n && n.step === i && !n.comeback ? 'next' : (sun.step > i ? 'won' : 'up')));
      return `<li class="${st}"><small>${SUN_ROUNDS[i]}</small><span class="fbg-wk-cr">${tm ? tm.crest : ''}</span><b>${tm ? esc(tm.short) : 'WINNER OF POOL ' + oth[i]}</b><em>${st === 'won' ? 'WON' : st === 'lost' ? 'LOST' : st === 'next' ? 'NEXT' : ''}</em></li>`; };
    const crb = sun && (sun.comeback || w.fb.some(r => r.label === 'COMEBACK ROAD')) ? `<p class="fbg-wk-cb">Comeback Road: ${w.fb.filter(r => r.label === 'COMEBACK ROAD').map(r => `${esc(wkTeam(r.opp).short)} ${r.win ? 'won' : 'lost'}`).join(', ') || 'one more loss ends the weekend'}</p>` : '';
    let next = '';
    if (n && t) {
      const abl = t.ab.map(A => `<li><b>${esc(A.name)}</b><span>Tell: ${esc(A.tell)}</span><span>Counter: ${esc(A.counter)}</span></li>`).join('');
      next = `<section class="fbg-wk-next"><div class="fbg-wk-crest">${t.id === 'glitches' || t.fb ? `<span class="fbg-wk-svg">${t.fb ? CREST_FB : CREST_GL}</span>` : `<img alt="${esc(t.name)} crest" src="${this.base}assets/weekend/crests/${t.id}-${this.native ? 512 : 256}.webp">`}</div>
        <div class="fbg-wk-nt"><small>${n.label}</small><h3>${esc(t.name)}</h3><p>${esc(t.who)}</p><p class="fbg-wk-scout"><b>Scouting</b> ${esc(t.scout)}</p>${t.weak && t.weak.stat !== 'none' ? `<p class="fbg-wk-scout"><b>Weakness</b> ${esc(t.weak.text)}</p>` : `<p class="fbg-wk-scout"><b>Boss</b> ${esc(t.weak.text)}</p>`}
        ${abl ? `<details class="fbg-wk-ab"><summary>Abilities, tells and counters</summary><ul>${abl}</ul></details>` : ''}</div></section>`;
    } else if (w.done) {
      next = `<section class="fbg-wk-next done${w.done.champion ? ' champ' : ''}"><div class="fbg-wk-crest"><img alt="" src="${this.base}assets/art/${w.done.champion ? 'trophy' : 'boss-ball'}-256.webp"></div><div class="fbg-wk-nt"><small>${w.done.champion ? 'SUNDAY: CHAMPIONS' : 'THE WEEKEND IS OVER'}</small><h3>${w.done.champion ? esc(scName(w.me)) + ' <em>WINS THE WEEKEND</em>' : esc(scName(w.me)) + ': ' + ord(w.done.place) + ' PLACE'}</h3><p>${esc(w.done.why)}</p><p class="fbg-wk-scout">${w.fb.filter(r => r.win).length} wins, ${w.fb.filter(r => !r.win).length} losses this weekend. Hand up, walk it off, run it back.</p></div></section>`;
    }
    this.$.card.classList.remove('is-picker'); this.$.ov.classList.remove('picker'); this.$.card.classList.add('is-wk');
    this.$.card.innerHTML = `<div class="fbg-wk" style="--wk-art:url('${art}')">
      <header class="fbg-wk-h"><h2>SIN CITY <em>WEEKEND</em></h2><p>An arcade weekend inspired by the tournament: fictional teams, the same real rules every match.</p></header>
      ${next}
      <div class="fbg-row fbg-wk-row">${n ? `<button class="fbg-btn fbg-wk-go" type="button">PLAY ${esc(t.short)}</button>` : `<button class="fbg-btn fbg-wk-new" type="button">RUN IT BACK</button>`}<button class="fbg-btn ghost fbg-wk-quick" type="button">Quick match</button><button class="fbg-btn ghost fbg-wk-back" type="button">Back</button></div>
      <div class="fbg-wk-days"><section class="fbg-wk-sat"><h3>SATURDAY POOLS</h3><div class="fbg-wk-pools">${['A', 'B', 'C', 'D'].map(p => this.wkPoolHTML(w, p)).join('')}</div><p class="fbg-wk-note">Top 2 in each pool play Sunday. The defending champions wait in the winners final.</p></section>
      <section class="fbg-wk-sun"><h3>SUNDAY: DOUBLE ELIMINATION</h3><ol class="fbg-wk-path">${[0, 1, 2, 3, 4].map(round).join('')}</ol>${crb}<p class="fbg-wk-note">A Sunday loss sends you to Comeback Road. Two losses end the weekend. Plan for extra time.</p></section></div>
      ${n && w.fb.length ? `<p class="fbg-wk-reset"><button class="fbg-btn ghost fbg-wk-new" type="button">Start a new weekend</button></p>` : ''}</div>`;
    const q = (s) => this.$.card.querySelector(s);
    if (q('.fbg-wk-go')) q('.fbg-wk-go').addEventListener('click', () => this.startWeekendMatch());
    this.$.card.querySelectorAll('.fbg-wk-new').forEach(b => b.addEventListener('click', () => { this.wk = this.wkNew(); wkSave(this.wk); this.showBracket(); }));
    q('.fbg-wk-quick').addEventListener('click', () => { this.wkView = false; this.wkMatch = null; this.$.card.classList.remove('is-wk'); this.quickDraw(); this.start(); });
    q('.fbg-wk-back').addEventListener('click', () => { this.wkView = false; this.$.card.classList.remove('is-wk'); this.showTitle(); });
    this.$.ov.hidden = false;
    const go = q('.fbg-wk-go') || q('.fbg-wk-new'); try { go.focus({ preventScroll: true }); } catch (e) { }
    if (t && t.id !== 'glitches' && !t.fb) { this.sfx.loadOne('intro_' + t.id + '_1', this.base + 'assets/weekend/audio/' + t.id + '-1.mp3'); }
    if (sun && sun.step === 0 && !w.fb.some(r => r.day === 'sun') && !sun.said) { sun.said = true; wkSave(w); this.sfx.loadOne('vo_wk_sunday', this.sfx.base + 'vo_wk_sunday.mp3'); setTimeout(() => this.sfx.vo('vo_wk_sunday', 3), 700); }
  },
  startWeekendMatch() {
    const n = this.wkInfo(); if (!n) return this.showBracket();
    this.wkView = false; this.$.card.classList.remove('is-wk');
    this.wkMatch = n; this.setOpponent(wkTeam(n.opp));
    this.start();
  },
  // ------------------------------------------------ Fun Fabulous Facts between games (never during play; one tap, click or key skips)
  nextFact() {
    let o = null; try { o = JSON.parse(sessionStorage.getItem('fbg-facts') || 'null'); } catch (e) { }
    const A = FACT_CARDS.filter(c => c.deck === 'A'), B = FACT_CARDS.filter(c => c.deck === 'B' && FACTS_GORDON_STORY);
    if (!o || !Array.isArray(o.a) || o.a.length !== A.length) { const sh = (x) => x.map(c => [Math.random(), c.id]).sort((p, q) => p[0] - q[0]).map(p => p[1]); o = { a: sh(A), b: sh(B), i: 0, j: 0, k: 0 }; if (o.a.includes('S01')) o.a = ['S01', ...o.a.filter(x => x !== 'S01')]; }
    let id; if (B.length && o.k % 3 === 2) { id = o.b[o.j % o.b.length]; o.j++; } else { id = o.a[o.i % o.a.length]; o.i++; } o.k++;
    try { sessionStorage.setItem('fbg-facts', JSON.stringify(o)); } catch (e) { }
    return FACT_CARDS.find(c => c.id === id) || A[0];
  },
  preloadFact() { if (!this.factNext) this.factNext = this.nextFact(); const c = this.factNext; this.sfx.loadOne('fact_sting', this.sfx.base + 'fact_sting.mp3'); this.sfx.loadOne('fact_' + c.id, this.sfx.base + 'fact_' + c.id + '.mp3'); const im = new Image(); im.src = this.base + 'assets/facts/spots/spot-' + c.spot + (this.edition === 'mobile' ? '-384.webp' : '.webp'); },
  factWanted() { return !WC.on && !this.ftueOn() && !this.ot && !this.sudden && this.lastCtl >= 0 && this.gameNo > 1 && this.gameNo % 2 === 0 && this.opts.facts !== false; },
  startFact(after) {
    const card = this.factNext || this.nextFact(); this.factNext = null;
    this.factPrev = this.phase; this.factAfter = after || null; this.phase = 'fact'; this.factT = 0; this.factExit = null; this.factCard = card;
    const ov = document.createElement('div'); ov.className = 'ff-overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Fun fabulous fact. Tap or press a key to skip.');
    const W = Math.min((this.W || 800) * 0.86, 1650, (this.H || 450) * 0.9 * 16 / 9);
    ov.innerHTML = '<div class="ff-scrim"></div>';
    const el = FF.render(card, { width: W, mobile: this.mobile, spotBase: this.base + 'assets/facts/spots/', spotSuffix: this.edition === 'mobile' ? '-384.webp' : '.webp' });
    ov.appendChild(el); const sk = document.createElement('p'); sk.className = 'ff-skip'; sk.textContent = this.root.classList.contains('has-touch') ? 'Tap to skip' : 'Enter to skip'; ov.appendChild(sk);
    ov.addEventListener('pointerdown', (e) => { e.preventDefault(); this.factSkip = true; });
    this.$.stage.appendChild(ov); this.factEl = ov;
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (this.factEl === ov) FF.fit(ov); }); FF.fit(ov);
    this.factSnd = []; this.factSkip = false;
    setTimeout(() => { if (this.factEl === ov && this.factExit == null) { const s = this.sfx.smp('fact_sting', 0.32); if (s) this.factSnd.push(s); } }, 80);
    setTimeout(() => { if (this.factEl === ov && this.factExit == null && !card.voStale) { const s = this.sfx.voH('fact_' + card.id, 3); if (s) this.factSnd.push(s); } }, 800);
    this.say((card.head || card.num || '') + '. ' + (card.quote ? card.quote + ' ' : '') + card.text);
    this.qaLog('fact', { id: card.id }); this.preloadFact();
  },
  factTick() {
    this.factT++; const t = this.factT / 60;
    for (const a of this.all) if (a.active) { a.tgt = this.poseIdle(a); this.blend(a, 0.2); this.place(a); }
    const e = this.edge; if (this.factExit == null && this.factT > 6 && (this.factSkip || e.enter || e.throw || e.catch || e.jump || e.pass || e.pause || e.switch)) { this.factExit = t; for (const s of this.factSnd) this.sfx.stopH(s); this.qaLog('factSkip', { id: this.factCard.id, t: +t.toFixed(2) }); }
    this.edge = {};
    const r = FF.seek(this.factEl, this.factCard, t, { voSecs: this.factCard.voSecs, reduced: this.rm, exitAt: this.factExit });
    if (r.done) this.endFact();
  },
  endFact() {
    if (this.factEl) { this.factEl.remove(); this.factEl = null; }
    const prev = this.factPrev, after = this.factAfter; this.factAfter = null;
    if (after) return after();
    if (prev === 'brief' || prev === 'gameover') { this.phase = 'brief'; this.$.vs.classList.remove('live'); this.afterBrief(); }
    else this.phase = prev || 'play';
  },
  // ------------------------------------------------ the save moment: ONE readable callout sequence (Phase 1 fix: CAUGHT, SAVE! and CATCH! used to stack)
  calloutSeq(steps) {
    clearTimeout(this.seqTO); let i = 0;
    const run = () => { const s = steps[i++]; if (!s || this.phase !== 'play' && this.phase !== 'gameover') return; this.popBrush(s.t, s.sub, s.cls || '', 0.34, s.dur || 1.0); if (i < steps.length) this.seqTO = setTimeout(run, (s.next || 0.72) * 1000); };
    run();
  },
  // ------------------------------------------------ the result chip (casino-chip share card): own stats only, saves and double outs as the headline
  chipCanvas() {
    const S = 1080, cv = document.createElement('canvas'); cv.width = cv.height = S; const c = cv.getContext('2d');
    const s = this.stats, win = !!(this.result && this.result.win), BB = '#0E0B16', GOLD = '#FFC93C', RED = '#E8173A', CREAM = '#F6E7C8';
    const AF = (w, px) => `${w} ${px}px Archivo, 'Arial Black', sans-serif`;
    c.fillStyle = BB; c.fillRect(0, 0, S, S);
    // the chip: red body, cream edge spots, gold inner ring, Boss Black center with the boss ball
    const cx = S / 2, cy = 400, R = 300;
    c.fillStyle = RED; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    c.fillStyle = CREAM; for (let i = 0; i < 8; i++) { c.save(); c.translate(cx, cy); c.rotate(i * Math.PI / 4 + Math.PI / 8); c.fillRect(-34, -R, 68, 58); c.restore(); }
    c.strokeStyle = BB; c.lineWidth = 10; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.stroke();
    c.fillStyle = BB; c.beginPath(); c.arc(cx, cy, R - 78, 0, 7); c.fill();
    c.strokeStyle = GOLD; c.lineWidth = 8; c.setLineDash([22, 14]); c.beginPath(); c.arc(cx, cy, R - 92, 0, 7); c.stroke(); c.setLineDash([]);
    const ring = (text, r0, top) => { c.save(); c.translate(cx, cy); c.font = AF(900, 44); c.fillStyle = CREAM; c.textAlign = 'center'; c.textBaseline = 'middle'; const step = 0.105, a0 = (top ? -Math.PI / 2 : Math.PI / 2) - (text.length - 1) * step / 2 * (top ? 1 : -1);
      for (let i = 0; i < text.length; i++) { const a = a0 + i * step * (top ? 1 : -1); c.save(); c.rotate(a); c.translate(r0, 0); c.rotate(top ? Math.PI / 2 : -Math.PI / 2); c.fillText(text[i], 0, 0); c.restore(); } c.restore(); };
    if (this.chipBall && this.chipBall.complete && this.chipBall.naturalWidth) { const bw = 230, bh = bw * this.chipBall.naturalHeight / this.chipBall.naturalWidth; c.drawImage(this.chipBall, cx - bw / 2, cy - bh / 2 - 6, bw, bh); }
    ring(HOMEN().slice(0, 16), R - 132, true); ring('VEGAS ARCADE', R - 132, false);
    // headline stats
    const stat = (x, n, lab) => { c.textAlign = 'center'; c.fillStyle = GOLD; c.font = AF(900, 150); c.fillText(String(n), x, 840); c.fillStyle = CREAM; c.font = AF(800, 40); c.fillText(lab, x, 892); };
    c.textBaseline = 'alphabetic'; stat(300, s.saves || 0, 'SAVES'); stat(780, s.doubles || 0, 'DOUBLE OUTS');
    c.fillStyle = GOLD; c.fillRect(538, 720, 4, 190);
    const W = this.wkMatch ? this.wkMatch.short : 'QUICK MATCH';
    c.fillStyle = CREAM; c.font = AF(800, 38); c.textAlign = 'center';
    c.fillText(`${win ? 'WIN' : 'LOSS'}  ${this.points[0]} to ${this.points[1]}  vs ${this.opp.name}`, cx, 966);
    c.fillStyle = '#CBBFA8'; c.font = AF(600, 30); c.fillText(`${W}   ${s.catches} catches   ${s.kos} outs   ${s.backIn} back in   ${this.score.toLocaleString('en-US')} pts`, cx, 1016);
    c.fillStyle = GOLD; c.font = AF(900, 34); c.textAlign = 'left'; c.fillText('BOSS RUSH', 40, 64); c.textAlign = 'right'; c.fillStyle = CREAM; c.font = AF(600, 26); c.fillText('my own match stats', S - 40, 60);
    return cv;
  },
  chipHTML() {
    if (!this.chipBall) { this.chipBall = new Image(); this.chipBall.src = this.base + 'assets/art/boss-ball-256.webp'; }
    return `<div class="fbg-chip-wrap"><img class="fbg-chipimg" alt="Your result chip: saves and double outs headline your match." width="1080" height="1080"><div class="fbg-chip-act"><a class="fbg-btn ghost fbg-chip-save" download="boss-rush-result.png" href="#">Save image</a><button class="fbg-btn ghost fbg-chip-share" type="button" hidden>Share</button></div></div>`;
  },
  bindChip() {
    const img = this.$.card.querySelector('.fbg-chipimg'); if (!img) return;
    const draw = () => { let cv; try { cv = this.chipCanvas(); } catch (e) { return; } try { img.src = cv.toDataURL('image/png'); } catch (e) { } const a = this.$.card.querySelector('.fbg-chip-save'); if (a) a.href = img.src; this.chipCv = cv;
      const sh = this.$.card.querySelector('.fbg-chip-share');
      if (sh && navigator.share && navigator.canShare && cv.toBlob) cv.toBlob(b => { if (!b) return; const f = new File([b], 'boss-rush-result.png', { type: 'image/png' }); try { if (navigator.canShare({ files: [f] })) { sh.hidden = false; sh.onclick = () => { navigator.share({ files: [f], title: 'Boss Rush' }).catch(() => { }); }; } } catch (e) { } }); };
    draw(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(draw); if (this.chipBall && !this.chipBall.complete) this.chipBall.onload = draw;
  },
  // ------------------------------------------------ the stands: allusion signs, opponent fans, the inflatable boss ball
  buildProps() {
    const L = new THREE.TextureLoader();
    const t = L.load(this.base + 'assets/art/boss-ball-256.webp'); t.colorSpace = THREE.SRGBColorSpace;
    this.bbSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, color: '#d8ccd0' })); this.bbSprite.renderOrder = 3; this.standsG.add(this.bbSprite); this.bbT = 0;
    const bt = L.load(this.base + 'assets/art/banner.webp'); bt.colorSpace = THREE.SRGBColorSpace;
    this.rafters = [-1, 1].map(s => { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: bt, transparent: true, depthWrite: false, color: '#b8acb0' })); m.renderOrder = 3; m.rotation.x = -PITCH; this.standsG.add(m); m.userData.s = s; return m; });
  },
  layoutProps() {
    if (!this.rafters || !this.bd) return; const p = new THREE.Vector3(), v = this.view;
    for (const m of this.rafters) { const fx = m.userData.s * (v.wide ? 0.38 : 0.3); this.standPoint(fx, 0.17, p, 0.25); m.position.copy(p); const h = this.bd.BH * 0.3; m.scale.set(h * 0.34, h, 1); }
  },
  updateProps() {
    if (!this.bbSprite || !this.bd) return;
    if (WC.on) { this.bbSprite.visible = false; return; }   // World Champions: no FINAL BOSS mascot ball in Bangkok
    // the inflatable boss ball crowd-surfs over the stands between games and rests on the rail during play
    const p = new THREE.Vector3(), live = this.phase === 'play';
    this.bbT += live ? 0.0006 : 0.0025; const fx = -0.42 + ((this.bbT % 1) * 0.84), hop = this.rm ? 0 : Math.abs(Math.sin(this.frame * (live ? 0.03 : 0.09))) * (live ? 0.02 : 0.07);
    this.standPoint(fx, 0.5 - hop, p, 0.35); this.bbSprite.position.copy(p); const s = this.bd.BH * (live ? 0.16 : 0.22); this.bbSprite.scale.set(s, s, 1);
    if (!this.rm) this.bbSprite.material.rotation = Math.sin(this.frame * 0.04) * 0.25;
  },
  drawStyledSign(sg, c, w, h) {
    // allusion signs in the brand's type (Archivo expanded black): Boss Cream on Boss Black, or Boss Black on Power-Up Gold; opponent fans in their colors
    const st = sg.def.style, W = this.opp.wk || GLITCHES_WK, opp = st === 'opp';
    let lines = opp ? [String(W.signs[sg.def.who === '*opp0' ? 0 : 1] || W.signs[0] || '').toUpperCase()] : sg.def.t.slice();
    const bg = st === 'gold' ? '#FFC93C' : (opp ? OPPC.dark : '#0E0B16'), ink = st === 'gold' ? '#0E0B16' : '#F6E7C8', edge = opp ? OPPC.sig : (st === 'gold' ? '#0E0B16' : '#FFC93C');
    c.fillStyle = '#3a2a1a'; c.fillRect(w / 2 - 7, 150, 14, 66);
    c.save(); c.translate(w / 2, 82); c.rotate(((sg.ph * 13) % 7 - 3) * 0.006);
    c.fillStyle = bg; c.fillRect(-124, -76, 248, 150); c.lineWidth = 7; c.strokeStyle = edge; c.strokeRect(-120, -72, 240, 142);
    try { c.fontStretch = 'expanded'; } catch (e) { }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = ink;
    const F = (px) => `900 ${px}px Archivo, 'Arial Black', Impact, sans-serif`;
    if (lines.length === 1 && lines[0].indexOf(' ') > 0) { c.font = F(52); if (c.measureText(lines[0]).width > 220) { const ws = lines[0].split(' '); const k = Math.ceil(ws.length / 2); lines = [ws.slice(0, k).join(' '), ws.slice(k).join(' ')]; } }
    lines.forEach((ln, i) => { const fs = lines.length === 1 ? 58 : 44; c.font = F(fs); const tw = c.measureText(ln).width, sx = tw > 222 ? 222 / tw : 1; c.save(); c.translate(0, lines.length === 1 ? 2 : (i ? 26 : -22)); c.scale(sx, 1); c.fillText(ln, 0, 0); c.restore(); });
    try { c.fontStretch = 'normal'; } catch (e) { }
    c.restore();
  },
  rotateSigns() {
    // between games the crowd flips its allusion signs; the marquee alternates its two lines
    this.allI = (this.allI || 0) + 3;
    for (const sg of this.signs) { const m = /^\*a(\d)$/.exec(sg.def.who); if (m) sg.def.t = (ALLUDE_NOW || ALLUDE)[(this.allI + +m[1]) % (ALLUDE_NOW || ALLUDE).length]; }
    this.staffK = (this.staffK || 0) + 1; if (this.staffK % 2 === 1 && !WC.on) this.staffThanks();   // the Sin City staff thanks stay in Sin City
    this.marqI = (this.marqI || 0) + 1; this.drawSigns(); this.drawBanner();
  },
});


Object.assign(Game.prototype, {
  // ------------------------------------------------ the Sin City Dodgeball staff (Gordon 10/27: "Gratitude is the attitude"). Officials on the court,
  // a thank-you wave between games, the Sunday finals bow, a fact card and the credits roll. Shirts are a generic staff look: no logos, no wordmarks.
  buildOfficials() {
    if (this.officials) return;
    const kit = kitFrom(['#141018', '#ff3fa1', '#ffc83d', '#7b34e6']);
    this.officials = STAFF_OFFICIALS.map((o, i) => {
      const a = new Athlete(this, { key: 'STAFF', num: '', look: o.look }, 0); a.drawKit(kit);
      { const pal = Object.assign(a.palette(kit), { shorts: '#141018', sock: '#141018', band: '#141018', shoe: '#141018', shoeT: '#ffc83d' }); for (const gg of a.geos) paintGeo(gg, pal); }   // dark trousers, plain staff look
      a.offIdx = i; a.role = 'official'; a.active = false;
      a.x = o.x; a.z = o.z; a.yaw = Math.atan2(-o.x * 0.35, -o.z); a.callT = 0; a.setExpr('happy'); a.staffName = o.name; return a;
    });
  },
  staffPose(a) {
    const p = a.blankPose(), t = ((this.frame || 0) + a.offIdx * 23) * 0.05;
    p.sh = [0.12, 0.12, 0.12, 0.12]; p.el = [-0.25, -0.25]; p.kn = [0.06, 0.06]; p.hp = [0, 0]; p.hipY = Math.sin(t) * 0.006; p.lean = 0.02; p.head = 0.02;
    if (this.staffBowT > 0) { const k = Math.min(1, Math.sin(Math.min(1, (150 - this.staffBowT) / 60) * Math.PI) * 1.2); p.lean = 0.9 * k; p.head = 0.3 * k; p.sh = [0.5, 0.15, 0.5, 0.15]; p.el = [-0.4, -0.4]; }
    else if (this.staffWaveT > 0) { const w = Math.sin(((this.frame || 0) + a.offIdx * 9) * 0.25); p.sh[2] = -2.7; p.sh[3] = 0.35 + w * 0.35; p.el[1] = -0.3; }
    else if (a.callT > 0) { p.sh[2] = -2.95; p.sh[3] = 0.12; p.el[1] = -0.05; }
    return p;
  },
  staffTick() {
    if (!this.officials) return;
    if (this.staffBowT > 0) this.staffBowT--; if (this.staffWaveT > 0) this.staffWaveT--;
    const show = this.phase !== 'title' || !this.picking;
    for (const a of this.officials) {
      if (a.callT > 0) a.callT--;
      if (!Number.isFinite(a.pose.hipY) || !Number.isFinite(a.pose.lean)) a.pose = a.blankPose();   // a NaN pose (no frame count yet) would hide the official for good
      a.root.visible = show; a.shadow.visible = show; a.tgt = this.staffPose(a); this.blend(a, this.rm ? 1 : 0.2); this.place(a);
    }
  },
  staffSignal(out) {
    // the nearest official calls the out (raises a hand), the way the staff run every court
    if (!this.officials || this.phase !== 'play') return;
    const o = this.officials.slice().sort((p, q) => Math.abs(p.x - out.x) - Math.abs(q.x - out.x))[0]; if (o) o.callT = 70;
  },
  staffThanks() {
    // between games: the crowd's allusion signs read THANK YOU STAFF!, the stands ripple left to right, the officials wave back
    if (!this.signs) return;
    for (const sg of this.signs) if (/^\*a\d$/.test(sg.def.who)) sg.def.t = ['THANK YOU', 'STAFF!'];
    if (!this.rm) this.signs.slice().sort((p, q) => (p.g ? p.g.position.x : 0) - (q.g ? q.g.position.x : 0)).forEach((sg, i) => setTimeout(() => { if (!this.dead) sg.wig = 1; }, i * 55));
    this.staffWaveT = 150; this.popBrush('THANK YOU, STAFF!', 'GRATITUDE IS THE ATTITUDE', 'gold', 0.3, 1.8);
    this.say('The crowd thanks the Sin City staff. Gratitude is the attitude.'); this.qaLog('staffThanks', {});
  },
  staffFinal() { const n = this.wkMatch; return !!(n && n.day === 'sun' && !n.comeback && n.step >= 3); },   // winners final and grand final
  staffWalkout() {
    // Sunday finals: the staff walk out first and take a bow. Skippable (any key, click or tap), still under reduced motion, no flashing
    if (this.staffWalkEl) return;
    const el = document.createElement('div'); el.className = 'fbg-staffwalk' + (this.rm ? ' still' : ''); el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'The Sin City staff take a bow');
    el.innerHTML = `<img src="${assetURL(this.base, 'art/staff-group-' + (this.native ? '1344' : '672') + '.webp')}" alt="The Sin City Dodgeball staff, illustrated, smiling together"><div><b>THE SIN CITY STAFF</b><span>take a bow. Thank you for building this weekend for all of us.</span></div><button type="button" class="fbg-btn ghost fbg-staffskip">Skip</button>`;
    const done = () => { if (this.staffWalkEl !== el) return; this.staffWalkEl = null; el.classList.add('out'); setTimeout(() => el.remove(), this.rm ? 0 : 260); window.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') done(); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); done(); }); el.querySelector('.fbg-staffskip').addEventListener('click', done);
    window.addEventListener('keydown', key, true);
    this.$.stage.appendChild(el); this.staffWalkEl = el; this.staffBowT = 150; setTimeout(done, 3600);
    this.say('Sunday finals. The Sin City staff take a bow. Thank you for building this weekend for all of us.'); this.qaLog('staffWalkout', {});
  },
  showStaffCredits(back) {
    // the thank-you roll: all eight staff by name, Commissioner Jake Mason with his title
    const art = (k) => assetURL(this.base, 'art/' + k);
    const cards = STAFF_CREDITS.map((s, i) => `<li><img src="${art('staff-' + (i + 1) + '-160.webp')}" alt="${esc(s.alt)}" width="80" height="80"><b>${esc(s.name)}</b>${s.role ? `<span>${esc(s.role)}</span>` : ''}</li>`).join('');
    this.$.card.innerHTML = `<div class="fbg-credits${this.rm ? ' still' : ''}" role="group" aria-labelledby="fbg-cr-h">
      <h2 id="fbg-cr-h">THANK YOU, <em>STAFF!</em></h2>
      <div class="fbg-cr-view"><div class="fbg-cr-roll">
        <img class="fbg-cr-group" src="${art('staff-group-' + (this.native ? '1344' : '672') + '.webp')}" alt="The Sin City Dodgeball staff, illustrated, smiling together">
        <p class="fbg-cr-lead">They work so hard to make the event for all of us. This game says thank you.</p>
        <ul class="fbg-cr-list">${cards}</ul>
        <p class="fbg-cr-names">With thanks to ${esc(STAFF_NAMES.join(', '))} and the whole Sin City Dodgeball staff.</p>
        <p class="fbg-cr-end">Gratitude is the attitude.</p></div></div>
      <div class="fbg-row"><button class="fbg-btn fbg-go fbg-cr-done" type="button">DONE</button></div></div>`;
    const done = () => { if (back) back(); };
    this.$.card.querySelector('.fbg-cr-done').addEventListener('click', done);
    this.$.card.querySelector('.fbg-credits').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } });
    this.$.ov.hidden = false; this.$.card.querySelector('.fbg-cr-done').focus({ preventScroll: true }); this.qaLog('staffCredits', {});
  },
});

Object.assign(Game.prototype, {
  // ------------------------------------------------ the player you control (Gordon 10/26): a rainbow star on the floor with a gold arrow tip along your facing
  buildUserStar() {
    const S = 256, R0 = 98, r0 = 41;
    const star = (c, R, r) => { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; c.lineTo(S / 2 + Math.cos(a) * rr, S / 2 + Math.sin(a) * rr); } c.closePath(); };
    const st = canvasTex(S, S, (c) => {
      c.clearRect(0, 0, S, S);
      star(c, R0 + 22, r0 + 14); c.fillStyle = '#0E0B16'; c.fill();   // dark outline (about 5 px at gameplay size) so it reads on maple and on green
      const g = c.createLinearGradient(S / 2, S / 2 - R0, S / 2, S / 2 + R0);
      ['#E40303', '#FF8C00', '#FFED00', '#008026', '#004DFF', '#750787'].forEach((col, i) => { g.addColorStop(i / 5, col); });
      star(c, R0, r0); c.fillStyle = g; c.fill();
      c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,.55)'; c.stroke();
    });
    const ar = canvasTex(128, 128, (c) => {
      c.clearRect(0, 0, 128, 128);
      const tri = () => { c.beginPath(); c.moveTo(64, 10); c.lineTo(112, 92); c.lineTo(80, 80); c.lineTo(80, 122); c.lineTo(48, 122); c.lineTo(48, 80); c.lineTo(16, 92); c.closePath(); };
      tri(); c.lineWidth = 16; c.lineJoin = 'round'; c.strokeStyle = '#0E0B16'; c.stroke(); tri(); c.fillStyle = '#FFC93C'; c.fill();
    });
    const mk = (tex) => { const m = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.86 })); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false; this.scene.add(m); return m; };
    this.uStar = mk(st); this.uArrow = mk(ar); this.uSpin = 0;
    for (const b of this.balls || []) b.shadow.renderOrder = 3;   // a ball's shadow always draws over the star
    if (this.lineStrips) for (const m of this.lineStrips) m.renderOrder = 3;   // so do the glowing boundary lines
  },
  updateUserStar() {
    if (!this.uStar) this.buildUserStar();
    const a = this.user, on = !!(a && a.role === 'in' && a.root.visible && this.phase !== 'title' && this.phase !== 'handshake');
    this.uStar.visible = this.uArrow.visible = on; if (!on) return;
    const s = 1.8 * a.gs;   // about 1.2x the old player ring (gameplay footprint, not the visual body)
    if (!this.rm) this.uSpin += 0.25 * 2 * Math.PI / 60;   // a slow quarter turn per second, never a flash; static with reduced motion
    this.uStar.position.set(a.x, 0.021, a.z); this.uStar.scale.set(s, s, 1); this.uStar.rotation.set(-Math.PI / 2, 0, this.uSpin);
    const fx = Math.sin(a.yaw), fz = Math.cos(a.yaw), d = 0.62 * s, as = 0.62 * s;
    this.uArrow.position.set(a.x + fx * d, 0.022, a.z + fz * d); this.uArrow.scale.set(as, as, 1); this.uArrow.rotation.set(-Math.PI / 2, 0, a.yaw + Math.PI);
  },
});


Object.assign(Game.prototype, {

  // ------------------------------------------------ post-match: Coach Nina Fiore's card (dot's brief, Studio thread uids 849/850, 2026-10-26)
  // Every line comes from a recorded event or a recorded team total; nothing is inferred. Personal lines use only events whose actor
  // the human controlled (you); team totals are labeled as the team's. Event priority for the highlight: double out, save,
  // catch that brought a teammate back, other catch, out; ties go to the earliest event, then the lowest id.
  mev(kind, a, x) {
    if (!this.mlog) return null;
    const e = Object.assign({ id: ++this.mseq, kind, t: this.frame, game: this.gameNo || 1, actor: a ? a.name : '', num: a ? a.num : '', team: a ? a.team : 0, you: false }, x || {}); this.mlog.push(e); return e;
  },
  postCount(bump) {
    // completed matches, stored per browser; without storage the scouting note stays off (no reliable counter)
    let st = null; try { st = JSON.parse(localStorage.getItem(POST_KEY) || 'null') || { n: 0, scoutAt: 0 }; } catch (e) { st = null; }
    if (!st) { this._postMem = (this._postMem || 0) + (bump ? 1 : 0); return { n: this._postMem, scoutAt: 0, ok: false }; }
    if (bump) { st.n = (st.n || 0) + 1; try { localStorage.setItem(POST_KEY, JSON.stringify(st)); } catch (e) { } }
    st.ok = true; return st;
  },
  postSaveScout(n) { try { const st = JSON.parse(localStorage.getItem(POST_KEY) || 'null') || { n }; st.scoutAt = n; localStorage.setItem(POST_KEY, JSON.stringify(st)); } catch (e) { } },
  postTop(L) { const P = POST_PRI; return L.slice().sort((a, b) => (P[b.kind] || 0) - (P[a.kind] || 0) || a.t - b.t || a.id - b.id)[0] || null; },
  postSay(e) {
    // one recorded event, said plainly: who, what, which game. No replay, no intent, no "match-deciding".
    const g = 'Game ' + e.game + ': ', v = e.victims || [];
    if (e.kind === 'double') return g + 'your throw put ' + v.join(' and ') + ' out together.';
    if (e.kind === 'save') return g + 'you caught a deflection before the floor, so ' + ((e.saved || []).join(' and ') || 'your teammate') + ' stayed in' + (e.out ? ' and ' + e.out + ' was out.' : '.');
    if (e.kind === 'catchBack') return g + (e.out ? 'your catch put ' + e.out + ' out and brought ' : 'your catch brought ') + e.back + ' back in.';
    if (e.kind === 'catch') return g + (e.out ? 'your catch put ' + e.out + ' out.' : 'you made a catch.');
    return g + 'your throw put ' + (v[0] || 'a player') + ' out.';
  },
  buildPost(result) {
    const L = (this.mlog || []).slice(), mine = L.filter(e => e.you && e.team === 0), s = this.stats || {}, win = !!(result && result.win);
    const cnt = (k) => mine.filter(e => e.kind === k).length, plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const ids = new Set(L.map(e => e.id)); const dupFree = ids.size === L.length;
    const st = this.postCount(true), n = st.n;
    const welcome = win ? 'Great match. Here is what I saw.' : 'Good fight out there. Here is what I saw.';
    // one evidenced strength: personal first, then the team's recorded totals, then the no-data line
    const backs = cnt('catchBack'), saves = cnt('save'), dbl = cnt('double'), catches = backs + cnt('catch') + saves, outs = cnt('out') + dbl;
    let strength = '', basis = 'none';
    if (backs) { strength = 'You brought ' + (backs === 1 ? 'a teammate' : plural(backs, 'teammate', 'teammates')) + ' back in. That contribution matters.'; basis = 'you'; }
    else if (saves) { strength = 'You made ' + plural(saves, 'save', 'saves') + ' off a teammate\'s deflection. That kept people in the game.'; basis = 'you'; }
    else if (dbl) { strength = 'You put two players out with one throw' + (dbl > 1 ? ', ' + dbl + ' times' : '') + '.'; basis = 'you'; }
    else if (catches) { strength = 'Your ' + plural(catches, 'catch', 'catches') + ' count.'; basis = 'you'; }
    else if (outs) { strength = 'Your throws put ' + plural(outs, 'player', 'players') + ' out.'; basis = 'you'; }
    else if (s.backIn) { strength = 'Your team brought ' + plural(s.backIn, 'teammate', 'teammates') + ' back in. That contribution matters.'; basis = 'team'; }
    else if (s.catches) { strength = 'Your team made ' + plural(s.catches, 'catch', 'catches') + '.'; basis = 'team'; }
    else if (s.kos) { strength = 'Your team put ' + plural(s.kos, 'player', 'players') + ' out.'; basis = 'team'; }
    if (!strength) strength = 'One result doesn\'t define you. Let\'s focus on your next opportunity.';
    else if (!win) strength = 'A tough result, but ' + strength.replace(/ That contribution matters\.$/, '').replace(/^Your team /, 'your team ').replace(/^Your /, 'your ').replace(/^You /, 'you ').replace(/ count\.$/, ' still count.');
    // the highlight: a recorded personal event, or the team's recorded totals
    const top = this.postTop(mine);
    let hlHead = 'Your Match Highlight', hl = '';
    if (top) { hlHead = 'Your Play of the Match'; hl = this.postSay(top); }
    else {
      const parts = []; if (s.catches) parts.push(plural(s.catches, 'catch', 'catches')); if (s.backIn) parts.push(plural(s.backIn, 'teammate', 'teammates') + ' back in'); if (s.saves) parts.push(plural(s.saves, 'save', 'saves')); if (s.kos) parts.push(plural(s.kos, 'out', 'outs'));
      hl = parts.length ? 'Your team: ' + parts.join(', ') + '.' : 'No highlights were recorded this match. The next one is a fresh start.';
    }
    // one next step: the confirmed next opponent's authored tell and counter, or a rules-checked Fiore instruction
    let next = '', nextKind = 'fiore';
    const w = this.wkMatch ? this.wk : null, ni = w && !w.done ? this.wkInfo(w) : null, t = ni ? wkTeam(ni.opp) : null;
    if (t) {
      const ab = (t.ab || [])[0]; nextKind = 'scout';
      next = 'Next up: ' + t.name + '. ' + (ab && ab.tell && ab.counter ? 'Watch for ' + ab.name + ': ' + ab.tell + ' ' + ab.counter : (t.scout || ''));
    } else next = FIORE_STEPS[n % FIORE_STEPS.length];
    // Coach Fiore's playful scouting note: fiction only. Rule: from the 5th completed match on, 5 matches apart, a win with at least
    // 3 of your own recorded plays including a double out, a save or a catch that brought a teammate back.
    const exceptional = win && mine.length >= 3 && mine.some(e => e.kind === 'double' || e.kind === 'save' || e.kind === 'catchBack');
    const scout = !!(st.ok && n >= 5 && (!st.scoutAt || n - st.scoutAt >= 5) && exceptional && top);
    if (scout) this.postSaveScout(n);
    // Commissioner Jake Mason: every third completed match, never on a scouting moment
    const jake = !scout && n > 0 && n % 3 === 0;
    return { n, win, welcome, strength, basis, hlHead, hl, next, nextKind, scout, scoutText: scout ? 'Your own recorded plays: ' + [[saves, 'save', 'saves'], [backs, 'catch that brought a teammate back', 'catches that brought teammates back'], [dbl, 'double out', 'double outs'], [cnt('catch'), 'other catch', 'other catches'], [cnt('out'), 'out', 'outs']].filter(x => x[0]).map(x => plural(x[0], x[1], x[2])).join(', ') + '.' : '', scoutGoal: FIORE_STEPS[(n + 1) % FIORE_STEPS.length],
      jake, jakeLine: JAKE_LINES[Math.floor(n / 3) % JAKE_LINES.length], events: L.length, mine: mine.length, dupFree, top: top ? top.id : null, seen: false };
  },
  showPost() {
    const p = this.pm, art = (k) => assetURL(this.base, 'art/' + k);
    const jakeMedia = this.rm
      ? `<img class="fbg-jake-art" src="${art('commissioner-jake-480.webp')}" alt="Commissioner Jake Mason, illustrated, smiling with open palms" width="240" height="320">`
      : `<video class="fbg-jake-art" muted playsinline preload="auto" poster="${art('commissioner-jake-480.webp')}" width="240" height="320" aria-label="Commissioner Jake Mason, illustrated, does a small two-step, opens his palms in welcome and bows"><source src="${art('commissioner-jake-dance.webm')}" type="video/webm"><source src="${art('commissioner-jake-dance.mp4')}" type="video/mp4"></video>`;
    this.$.card.innerHTML = `<div class="fbg-post${this.rm ? ' still' : ''}" role="group" aria-labelledby="fbg-post-h">
      <div class="fbg-post-top"><img class="fbg-post-nina" src="${art('coach-nina-256.webp')}" alt="Coach Nina Fiore, illustrated" width="96" height="96">
        <div><p class="fbg-post-kick">COACH NINA FIORE</p><h2 id="fbg-post-h">${esc(p.welcome)}</h2></div></div>
      <div class="fbg-post-body" id="fbg-post-body">
        <section class="fbg-post-s fbg-post-str"><h3>What went well</h3><p>${esc(p.strength)}</p></section>
        <section class="fbg-post-s fbg-post-hl"><h3>${esc(p.hlHead)}</h3><p>${esc(p.hl)}</p></section>
        <section class="fbg-post-s fbg-post-next"><h3>${p.nextKind === 'scout' ? 'Your next step: the scout' : 'Your next step'}</h3><p>${esc(p.next)}</p></section>
        ${p.scout ? `<section class="fbg-post-s fbg-post-scout"><h3>Coach Fiore's Playful Scouting Note</h3><p class="fbg-post-disc">Fictional USA-level recognition, not official scouting, affiliation or selection.</p><p>${esc(p.scoutText)} That looked USA-level to me. Development goal: ${esc(p.scoutGoal)}</p></section>` : ''}
        ${p.jake ? `<section class="fbg-post-s fbg-post-jake">${jakeMedia}<div><h3>Commissioner Jake Mason</h3><p>${esc(p.jakeLine)}</p></div></section>` : ''}
      </div>
      <div class="fbg-row"><button class="fbg-btn fbg-go fbg-post-go" type="button" aria-describedby="fbg-post-h fbg-post-body">SEE RESULTS</button></div></div>`;
    this.$.card.classList.remove('is-wk');
    const go = () => { if (this.phase !== 'result' || !this.pm || this.pm.seen) return; this.pm.seen = true; this.showResults(); };
    this.$.card.querySelector('.fbg-post-go').addEventListener('click', go);
    this.$.card.querySelector('.fbg-post').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); go(); } });
    const v = this.$.card.querySelector('video.fbg-jake-art'); if (v) { v.addEventListener('ended', () => { const i = document.createElement('img'); i.className = 'fbg-jake-art'; i.src = art('commissioner-jake-480.webp'); i.alt = 'Commissioner Jake Mason, illustrated, smiling with open palms'; if (v.isConnected) v.replaceWith(i); });   // after the bow he settles on a face-forward still
      v.addEventListener('error', () => { const i = document.createElement('img'); i.className = 'fbg-jake-art'; i.src = art('commissioner-jake-480.webp'); i.alt = 'Commissioner Jake Mason, illustrated, smiling with open palms'; v.replaceWith(i); }, true);
      const play = () => { try { const pr = v.play(); if (pr && pr.catch) pr.catch(() => { }); } catch (e) { } };
      // dot 10/27: on a phone or a short window the Jake row can sit below the fold of the card; start the bow only once it is in view
      if ('IntersectionObserver' in window) { const io = new IntersectionObserver((es) => { if (es.some(x => x.isIntersecting && x.intersectionRatio >= 0.6)) { io.disconnect(); play(); } }, { root: this.$.card.querySelector('.fbg-post-body'), threshold: [0.6] }); io.observe(v); this._jakeIO = io; } else play(); }
    // when the sections scroll (small landscape phones), a soft fade at the bottom says there is more; it lifts at the end
    const bd = this.$.card.querySelector('.fbg-post-body'), more = () => bd.classList.toggle('more', bd.scrollTop + bd.clientHeight < bd.scrollHeight - 2);
    bd.addEventListener('scroll', more, { passive: true }); requestAnimationFrame(more); setTimeout(more, 2600);
    this.$.ov.hidden = false;
    const b = this.$.card.querySelector('.fbg-post-go'); if (b) b.focus({ preventScroll: true });
  },
  // ------------------------------------------------ Coach Nina Fiore's plays (FINAL BOSS, STRATEGY.md "Nina Fiore coaching note", 2026-10-26)
  ninaKey(foes) {
    // the key player: the best hands and the biggest arm on the floor (the star counts extra)
    return foes.slice().sort((p, q) => this.ninaThreat(q) - this.ninaThreat(p))[0];
  },
  ninaThreat(f) { const r = f.rt || FB_BASE; return r.catch + r.power + (f.boss ? 0.3 : 0) + (f.held ? 0.15 : 0); },
  ninaCatcher(f) { return ((f.rt || FB_BASE).catch) >= 0.7; },   // a known catcher
  ninaWidePair(foes) {
    // the corner (the player nearest a court corner) and the wing next to them; both must be dodgers, never known catchers
    const corner = foes.slice().sort((p, q) => (Math.abs(q.z) + Math.abs(q.x) * 0.6) - (Math.abs(p.z) + Math.abs(p.x) * 0.6))[0];
    if (!corner) return null;
    const wing = foes.filter(f => f !== corner && Math.hypot(f.x - corner.x, f.z - corner.z) < 2.8).sort((p, q) => Math.hypot(p.x - corner.x, p.z - corner.z) - Math.hypot(q.x - corner.x, q.z - corner.z))[0];
    if (!wing || this.ninaCatcher(corner) || this.ninaCatcher(wing)) return null;
    if ((corner.rt || FB_BASE).foot < 0.5 && (wing.rt || FB_BASE).foot < 0.5) return null;
    return [corner, wing];
  },
  ninaCall(t, M) {
    // one of Nina's plays per possession, now and then (visible and fun, never oppressive), only when it does not throw away ball control
    if (t !== 0 || this.phase !== 'play' || this.rushT < RULES.rushF || this.frame < (this.ninaCool || 0)) return false;
    this.ninaCool = this.frame + 240;
    if (Math.random() > 0.25) return false;
    const mine = this.balls.filter(b => b.holder && b.holder.team === t).length, theirs = this.balls.filter(b => b.holder && b.holder.team !== t).length;
    if (mine <= 2 && theirs >= 2) { this.awStat('ninaHeldForControl'); return false; }   // two throws would hand them every ball
    const foes = this.inPlayers(1 - t).filter(f => f.oob === 0); if (!foes.length) return false;
    const pair = this.ninaWidePair(foes), r = Math.random();
    const kind = pair && r < 0.22 ? 'xwide' : (r < 0.6 ? 'delay' : 'xone');
    return this.ninaPlan(kind, M, foes);
  },
  ninaPlan(kind, M, foes) {
    const t = M[0].team, now = this.frame, ready = M.filter(m => this.aiPlays(m) && m.held && m.held.cleared && m.oob === 0);
    if (ready.length < 2 || !foes.length) return false;
    const plan = (m, at, target) => { m.ai.plan = { k: 'sync', s: { at, target, team: t } }; m.ai.t = 0; m.ninaPlay = kind; };
    if (kind === 'delay') {
      // two balls on one key player: the first makes them move, the FOLLOW ball about 1 s later is thrown by the more ACCURATE thrower (not the fastest)
      const target = this.ninaKey(foes); const [a, b] = ready.slice(0, 2), follow = (a.rt || FB_BASE).acc >= (b.rt || FB_BASE).acc ? a : b, lead = follow === a ? b : a;
      plan(lead, now + 8, target); plan(follow, now + 8 + 60, target);
      this.ninaCalled = { kind, target, lead, follow, at: now };
    } else if (kind === 'xone') {
      // SMALL X on one player: left shoulder and right shoulder (or left and right shins), released AT THE SAME TIME, so even a catcher can take only one
      const target = this.ninaKey(foes), [a, b] = ready.slice(0, 2), h = Math.random() < 0.6 ? 1.3 : 0.3;
      for (const [m, side] of [[a, -1], [b, 1]]) { plan(m, now + 12, target); m.xAim = { h, side }; m.noLook = true; }
      // with 3 or 4 balls, the holders not throwing pump-fake with the release to hide who is throwing
      for (const m of ready.slice(2)) { m.ai.plan = { k: 'pumpAt', at: now + 12 + TUNE.wind - 2 }; m.ai.t = 0; }
      this.ninaCalled = { kind, target, throwers: [a, b], h, at: now };
    } else if (kind === 'xwide') {
      // the riskier wider X: the CORNER and the WING next to them, throws crossing; dodgers only, never known catchers; no-look
      const pair = this.ninaWidePair(foes); if (!pair) return false;
      const th = ready.slice(0, 2).sort((p, q) => p.z - q.z), tg = pair.slice().sort((p, q) => q.z - p.z);   // the thrower on one side throws at the target on the other: the paths cross
      th.forEach((m, i) => { plan(m, now + 12, tg[i]); m.noLook = true; });
      this.ninaCalled = { kind, targets: tg, throwers: th, at: now };
    } else return false;
    const label = { delay: 'DELAY', xone: 'SMALL X', xwide: 'WIDE X' }[kind];
    this.coachSay(label); this.awStat('nina_' + kind); this.qaLog('nina', { kind });
    return true;
  },
  // ---- the rush: plan who rushes and where the balls go; protect the balls in game 1; a one-ball play from game 2 only if our rushers were faster
  ninaRushStart() {
    this.rushFirst = [null, null]; this.rushOne = [null, null];
    this.rushPlay = [0, 1].map(t => !WC.on && this.gameNo > 1 && !this.ot && (this.rushWins || [0, 0])[t] > (this.rushWins || [0, 0])[1 - t]);
    if (this.rushPlay[0]) this.coachSay('ONE-BALL PLAY');
    this.qaLog('rushPlan', { play: this.rushPlay.slice(), wins: (this.rushWins || [0, 0]).slice(), game: this.gameNo });
  },
  ninaRushPick(a) {
    if (!this.rushFirst) return;
    a.rushCarry = true;
    if (this.rushFirst[a.team] == null) {
      this.rushFirst[a.team] = this.rushT;
      const o = this.rushFirst[1 - a.team]; if (o == null) { this.rushWins = this.rushWins || [0, 0]; this.rushWins[a.team]++; }   // first to a rush ball wins this rush
    }
    if (this.rushPlay && this.rushPlay[a.team] && !this.rushOne[a.team]) {
      const carriers = this.teams[a.team].filter(m => m.rushCarry && m.held && this.aiPlays(m));
      if (carriers.length >= 2 || this.rushT > 70) { const best = carriers.sort((p, q) => (q.rt || FB_BASE).power - (p.rt || FB_BASE).power)[0]; if (best) { this.rushOne[a.team] = best; best.rushThrow = true; } }
    }
  },
  ninaHold(a, it) {
    // a rushed ball goes back behind the attack line to the corners (Nina); the one-ball thrower answers right off the rush; everyone else holds
    if (!a.rushCarry) return null;
    const b = a.held;
    if (a.rushThrow && b.cleared) {
      a.rushThrow = false; a.rushCarry = false;
      const foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0), tg = foes.length ? this.ninaKey(foes) : null;
      if (tg) { a.ai.plan = { k: 'sync', s: { at: this.frame + 2, target: tg, team: a.team } }; a.ai.t = 0; a.ninaPlay = 'rush'; this.awStat('rushOneBall'); if (a.team !== 0) this.pop(a, 'RUSH PLAY!', 'small lime sh1'); return null; }
    }
    if (a.rushThrow) return this.seek(a, it, a.side * (ATK + 1.0), Math.max(-(HZ - 0.8), Math.min(HZ - 0.8, a.z)), true);
    const wf = WC.on && WC.fmt === 'foam', cz = wf ? a.z : (a.z === 0 ? (a.team === 0 ? -1 : 1) : Math.sign(a.z)) * (HZ - 0.9), cx = a.side * (wf ? ATK + 1.0 : HX - 1.2);   // World Champions Foam: rushed balls go back just behind the 3 m line (Euros 2025), not to the corners
    if (Math.hypot(a.x - cx, a.z - cz) < 0.7 || (this.rushT >= RULES.rushF && a.ai.t > 240)) { a.rushCarry = false; a.ai.plan = { k: 'hold', until: a.ai.t + 50 }; this.awStat('rushToCorner'); return null; }
    if (WC.on && this.balls.some(x => x.holder && x.holder.team !== a.team)) { this.awStat('rushBackpedal'); return this.seek(a, it, cx, cz, false); }   // Bangkok 2026 study #10: with the other side armed, a rusher backpedals facing them instead of turning its back
    return this.seek(a, it, cx, cz, true);
  },
});

// ---------------------------------------------------------------- WORLD CHAMPIONS: mode, tournament, rules engine, ceremony
Object.assign(Game.prototype, {
  wcEnter(div, nat) {
    const D = WC_DIVS[div]; if (!D) return;
    nat = nat && WC_NAT[nat] ? nat : wcNatFor(div); const N = WC_NAT[nat];
    const R = WC_RULES[D.fmt];
    if (!WC.on) { WC.saved = Object.assign({}, RULES); this.wcPrevLook = this.look; this.wcPrevMode = this.mode; }
    else Object.assign(RULES, WC.saved);   // switching divisions: start from the Sin City snapshot again
    WC.on = true; WC.div = div; WC.fmt = D.fmt; WC.R = R; WC.nat = nat; WC.home = { name: N.short, full: N.name };
    Object.assign(RULES, R.engine); ATK = R.atk; HX = HX_FULL - (D.backIn || 0); HZ = WC_COURT_W / 2; this.wcCourtLines();
    this.wkMatch = null; this.quickOppId = null;
    this.wcSetHome(wcHomeDefs(div, nat));
    this.rebuildBalls();
    this.applyLook({ id: 'wc-' + nat, name: wcTeamName(nat), mode: 'fb', colors: N.colors, kit: wcKit(nat) });
    this.applyMode('fb');
    this.wcChrome(true);
    for (const n of ['wc_champ', 'wc_win', 'wc_point', 'wc_rush', 'wc_noblock', 'wc_final', 'vo_handup', 'crowd_handup', 'crowd_catch_build',
      'wc_burden_count', 'wc_catch_back', 'wc_gold_fanfare', 'wc_roar', 'wc_chant_usa',
      ...['bounce', 'hit', 'catch', 'block'].map(k => 'ball_' + D.fmt + '_' + k)]) this.sfx.loadOne(n, this.sfx.base + n + '.mp3');   // assets-v2 (ElevenLabs, the same David arena voice)
  },
  wcExit() {
    if (!WC.on) return;
    this.sfx.wcChant(false); this.wcChantOn = false;
    Object.assign(RULES, WC.saved); WC.on = false; WC.home = null; WC.nat = null; WC.div = WC.fmt = WC.R = null; ATK = 3; HX = HX_FULL; HZ = HZ_FULL; this.wcCourtLines();
    this.wcMatch = null; this.wcS = null; this.noBlock = false;
    this.wcSetHome(scHomeDefs(SC.team));
    this.rebuildBalls();
    this.setOpponent(null);
    this.applyLook(this.wcPrevLook || DEFAULT_LOOK); this.applyMode(this.wcPrevMode || 'fb');
    this.wcChrome(false);
  },
  wcTeach(key, head, line) {
    // v2 (critique L1): one line, the first time a rule fires this session, in its own lane above the controls (never stacked on a callout)
    this.wcTaught = this.wcTaught || {}; if (!WC.on || this.wcTaught[key] || this.simAll) return;
    const busy = (this._wcBrushUntil || 0) > performance.now() || !!this.root.querySelector('.fbg-wc-teach.on');
    if (busy) { this.wcTeachQ = (this.wcTeachQ || []).filter(q => q[0] !== key).concat([[key, head, line]]); clearTimeout(this.wcTeachQT); this.wcTeachQT = setTimeout(() => { const q = (this.wcTeachQ || []).shift(); if (q && WC.on && this.phase === 'play') this.wcTeach(q[0], q[1], q[2]); else this.wcTeachQ = []; }, 450); return; }
    this.wcTaught[key] = 1;
    let el = this.root.querySelector('.fbg-wc-teach'); if (!el) { el = document.createElement('div'); el.className = 'fbg-wc-teach'; el.setAttribute('aria-live', 'polite'); this.$.stage.appendChild(el); }
    el.innerHTML = `<b>${esc(head)}</b><span>${esc(line)}</span>`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(this.wcTeachT); this.wcTeachT = setTimeout(() => { el.classList.remove('on'); const q = (this.wcTeachQ || []).shift(); if (q && WC.on && this.phase === 'play') setTimeout(() => this.wcTeach(q[0], q[1], q[2]), 400); }, 3000);   // tips fade after 3 s, the next waits its turn this.say(head + '. ' + line); this.qaLog('teach', { key });
  },
  // World Champions HUD names follow ONE rule for both sides (Gordon 12/6: "IRL" against "NEW ZEALAND"): full names when both fit, else both codes
  hudNamesFit() {
    if (!WC.on) return;
    const L = this.root.querySelector('.fbg-team.l .fbg-tname > span:last-child'), R = this.root.querySelector('.fbg-team.r .fbg-tname > span:first-child'); if (!L || !R) return;
    const nat = (name) => Object.values(WC_NAT).find(N => N.short === name || N.name === name || N.code === name);
    const me = WC_NAT[ME()], op = nat(this.opp && this.opp.name) || nat(R.dataset.full || R.textContent);
    if (!me || !op) return;
    L.dataset.full = me.short; R.dataset.full = op.short; L.textContent = me.short; R.textContent = op.short;
    const mid = this.root.querySelector('.fbg-mid'), M = mid && mid.getBoundingClientRect();
    const over = (span) => { const tn = span.parentElement, team = tn.closest('.fbg-team'); if (tn.scrollWidth > tn.clientWidth + 1 || span.scrollWidth > span.clientWidth + 1) return true;
      const r = team.getBoundingClientRect(); return !!(M && M.width && r.width && r.left < M.right && r.right > M.left && r.top < M.bottom && r.bottom > M.top); };
    if (over(L) || over(R)) { L.textContent = me.code; R.textContent = op.code; }
  },
  wcChrome(on) {
    // HUD name and crest, the coach card, the crowd's signs and the marquee follow the mode
    const tn = this.root.querySelector('.fbg-team.l .fbg-tname');
    const me = ME(), MN = WC_NAT[me];
    if (tn && on) { tn.innerHTML = `<span class="fbg-crest">${wcTeam(me, WC.div).crest}</span><span>${esc(MN.short)}</span>`; this.hudNamesFit(); }   // off: scChrome
    // the bench card: NINA FIORE PLAYBOOK is Team USA's (approved name); any other nation reads PLAYBOOK
    const cl = this.root.querySelector('.fbg-coach > span'); if (cl) cl.textContent = on ? (me === 'usa' ? 'NINA FIORE PLAYBOOK' : 'PLAYBOOK') : (this.opts.worlds ? 'NINA FIORE PLAYBOOK' : 'COACH FIORE');
    this.root.classList.toggle('wc-on', on);
    if (this.signs) {
      if (on) {
        if (!this.wcSignDefs) this.wcSignDefs = this.signs.map(s => s.def);
        const tm = me === 'usa' ? 'TEAM USA' : MN.short;
        const T = [[MN.code + '!', MN.code + '!'], ['GO', tm], ['BANGKOK', '2026'], ['GOOD LUCK', tm], ['CATCH', 'IT!'], ['OPENING', 'RUSH!'], ['HAND UP', 'HONOR'], ['155 TEAMS', 'ONE FLOOR'], ['ALL HEART', 'all the way'], ['DEFENSE!']];
        this.signs.forEach((s, i) => { const d = this.wcSignDefs[i]; s.def = Object.assign({}, d, { t: i < T.length ? T[i] : (i % 3 ? T[i % T.length] : ['BANGKOK', '2026']), who: d.who === '*go' ? '*go' : (d.who === '*p2' ? '*wc' : '*wc' + i) }); });   // every sign, not just the first 10
      } else if (this.wcSignDefs) this.signs.forEach((s, i) => { s.def = this.wcSignDefs[i]; });
      ALLUDE_NOW = on ? WC_ALLUDE : ALLUDE; MARQUEE_NOW = on ? WC_MARQUEE : MARQUEE;
      this.drawSigns(); this.drawBanner();
    }
    if (this.ribbonTex) this.paintRibbon();
    this.paintCourt();
    if (!on) this.scChrome();
  },
  // ---- Sin City: play as any weekend team (the "Playing as" chip on the title)
  scApply(id) {
    if (WC.on || !scOK(id)) return;
    const was = SC.team, fb = id === 'finalboss', t = wkTeam(id); SC.team = id; scSave(id);
    if (was === 'finalboss' && !fb) this.scFBLook = this.look;
    if (this.opp && this.opp.id === id) this.setOpponent(null);   // you never play yourself
    if (this.quickOppId === id) this.quickOppId = null;
    this.applyLook(fb ? (this.scFBLook || DEFAULT_LOOK) : { id: 'sc-' + id, name: t.short, mode: this.mode, colors: t.colors });
    this.wcSetHome(scHomeDefs(id));
    this.tactic[0] = this.scTactic();
    this.scChrome(); this.qaLog && this.qaLog('scTeam', { id });
  },
  scChrome() {
    // the HUD name and crest, the bench card, the home crowd's signs and the ribbon follow the picked team
    if (WC.on) return;
    const id = SC.team, fb = id === 'finalboss', t = wkTeam(id);
    const tn = this.root.querySelector('.fbg-team.l .fbg-tname'); if (tn) tn.innerHTML = `<span class="fbg-crest">${fb ? CREST_FB : t.crest}</span><span>${esc(HOMEN())}</span>`;
    const cl = this.root.querySelector('.fbg-coach > span'); if (cl && !this.opts.worlds) cl.textContent = fb ? 'COACH FIORE' : 'PLAYBOOK';   // Coach Fiore coaches FINAL BOSS only
    if (this.signs) {
      const P = fb ? null : scHomeDefs(id), fbKeys = ROSTER.map(r => r.key);
      this.signs.forEach((sg, i) => {
        const d = SIGNS[i] || sg.def; let nd = d;
        if (!fb) { const k = fbKeys.indexOf(d.who);
          if (k >= 0) { const pl = P[k % P.length]; nd = Object.assign({}, d, { t: [pl.key + ' ' + pl.num, String(t.signs[k % t.signs.length] || t.short).toUpperCase()], who: pl.key }); }
          else if (d.who === '*a1') nd = Object.assign({}, d, { t: [t.short] }); }
        sg.def = nd;
      });
      ALLUDE_NOW = fb ? ALLUDE : ALLUDE.map(x => x.join(' ') === 'FINAL BOSS' ? [t.short] : x); MARQUEE_NOW = MARQUEE;
      this.drawSigns(); this.drawBanner();
    }
    if (this.ribbonTex) this.paintRibbon();
    this.paintCourt();
  },
  scTeamSheet() {
    // the team sheet: all 17 Sin City teams as crest tiles, grouped by their weekend pool; one tap picks and closes.
    // The same modal dialog as the nation sheet (focus in and kept in, Escape or the backdrop closes, focus back on the chip, contained scroll).
    this.wcSheetClose(true);
    const P = WK_BRACKET.pools, cur = SC.team, groups = [['POOL A', ['finalboss'].concat(P.A)], ['POOL B', P.B], ['POOL C', P.C], ['POOL D', P.D], ['SEEDED: THE DEFENDING CHAMPIONS', [WK_BRACKET.seeded]]];
    const tile = (id) => { const t = wkTeam(id); return `<button type="button" class="fbg-wc-tile fbg-sc-tile${id === cur ? ' on' : ''}" data-team="${id}" aria-pressed="${id === cur}"><span class="fbg-sc-cr">${t.crest}</span><b>${esc(t.short)}</b><small>${id === 'finalboss' ? 'COACH NINA' : esc(t.lvl.toUpperCase())}</small></button>`; };
    const w = wkLoad(), busy = w && !w.done && w.fb.length && w.me === cur;
    const el = document.createElement('div'); el.className = 'fbg-wc-sheet fbg-sc-sheet';
    el.innerHTML = `<div class="fbg-wc-sh-bg" data-close="1"></div><div class="fbg-wc-sh-in" role="dialog" aria-modal="true" aria-labelledby="fbg-sc-sh-h">
      <header class="fbg-wc-sh-hd"><h3 id="fbg-sc-sh-h">PLAY AS <small>SIN CITY WEEKEND</small></h3><button type="button" class="fbg-btn ghost fbg-wc-sh-x" data-close="1">Close</button></header>
      <div class="fbg-wc-sh-list">${groups.map((g, i) => `<section class="fbg-wc-sh-g${g[1].includes(cur) ? ' mine' : ''}" role="group" aria-labelledby="fbg-sc-sh-g${i}"><h4 id="fbg-sc-sh-g${i}">${esc(g[0])}</h4><div class="fbg-wc-tiles">${g[1].map(tile).join('')}</div></section>`).join('')}
      <p class="fbg-wk-note">${busy ? 'A new team starts a new weekend. ' : ''}Your team plays with its own roster, kit and ratings; the rules never change. FINAL BOSS joins the field when you pick another team.</p></div></div>`;
    this.root.appendChild(el); this.wcSheet = el;
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-close],.fbg-sc-tile'); if (!t) return;
      if (t.dataset.close) return this.wcSheetClose();
      this.sfx.ui('select'); this.wcSheetClose(true); if (t.dataset.team !== SC.team) { this.scApply(t.dataset.team); this.wk = null; }
      this.showTitle(); const b = this.$.card.querySelector('.fbg-sc-asb'); try { b.focus({ preventScroll: true }); } catch (e2) { }
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return this.wcSheetClose(); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('button')], i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
    const first = el.querySelector('.fbg-sc-tile.on') || el.querySelector('.fbg-sc-tile'); try { first.focus(); } catch (e) { }
  },
  wcSetHome(defs) {
    // swap the whole home team (Team USA for World Champions, FINAL BOSS otherwise), like setOpponent does for the other side
    for (const a of this.teams[0]) {
      this.scene.remove(a.root); this.scene.remove(a.shadow); this.scene.remove(a.ring); this.scene.remove(a.foot); a.tag.remove();
      for (const g of a.geos) g.dispose(); a.jerseyTex.dispose(); a.faceTex.dispose(); a.mats.torso.dispose(); a.mats.head.dispose(); a.ring.material.dispose(); a.foot.material.dispose();
    }
    const kit = this.kit || kitFrom(DEFAULT_LOOK.colors);
    this.teams[0] = defs.map(def => { const a = new Athlete(this, def, 0); a.drawKit(kit); return a; });
    for (const a of this.teams[0]) this.athleteExtras(a);
    this.all = this.teams[0].concat(this.teams[1]);
    this.controlKey = WC.on || defs !== ROSTER ? defs[0].key : (rosterKey(this.opts.player) || rosterKey(this.opts.control) || 'BELLAMY');
    this.assignRatings(); this.resetMatch();
  },
  rebuildBalls() {
    if (this.balls && this.balls.length === RULES.balls) return;
    for (const b of this.balls || []) { this.scene.remove(b.mesh); this.scene.remove(b.glow); this.scene.remove(b.shadow); this.scene.remove(b.trail); if (b.landRing) this.scene.remove(b.landRing); }
    this.makeBalls();
    if (this.uStar) for (const b of this.balls) b.shadow.renderOrder = 3;
  },
  // ---------------------------------------------------------------- the tournament
  wcD(T) { T = T || this.wcT; return T ? wcDiv(T.div, T.nat) : wcDiv(WC.div, ME()); },
  wcNew(div, nat) {
    nat = nat && WC_NAT[nat] ? nat : (WC.on && WC.div === div ? ME() : wcNatFor(div));
    const D = wcDiv(div, nat), seed = (Math.random() * 1e9) | 0, R = seeded(seed), ok = (id) => !D.pool.includes(id) && id !== D.gold && WC_NAT[id];
    // knockout opponents: a game draw from the 2026 field outside the player's pool (the division's usual knockout nations first)
    let ko = D.ko.filter(ok).map(id => [R(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    if (ko.length < 3) ko = ko.concat(wcField(div).filter(id => ok(id) && !ko.includes(id)).map(id => [R(), id]).sort((a, b) => a[0] - b[0]).map(x => x[1]));
    const sim = [], P = D.pool;
    for (let i = 1; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const a = P[i], b = P[j], pa = 1 / (1 + Math.exp(-(wcPower(a, div) - wcPower(b, div)) * 22)), r = R();
      if (Math.abs(pa - 0.5) < 0.12 && r < 0.18) { const d = D.fmt === 'cloth' ? [5, 5] : [2, 2]; sim.push({ a, b, w: null, s: d }); continue; }
      const aw = R() < pa, big = D.fmt === 'cloth' ? 4 + 2 * ((R() * 2) | 0) : 2 + ((R() * 2) | 0), small = D.fmt === 'cloth' ? 2 * ((R() * 2) | 0) : (R() * big) | 0;
      sim.push({ a, b, w: aw ? a : b, s: aw ? [big, small] : [small, big] });
    }
    return { v: 1, div, nat, seed, stage: 'pool', sim, me: [], ko: { qf: ko[0], sf: ko[1], bronze: ko[2], step: 0 }, done: null };
  },
  wcStand(T) {
    const D = this.wcD(T), me = T.nat, S = {}; for (const id of D.pool) S[id] = { id, W: 0, D: 0, L: 0, d: 0 };
    const add = (a, b, w, s) => { S[a].d += s[0] - s[1]; S[b].d += s[1] - s[0]; if (!w) { S[a].D++; S[b].D++; } else if (w === a) { S[a].W++; S[b].L++; } else { S[b].W++; S[a].L++; } };
    // Game standings, not real Bangkok results: everyone starts 0-0-0 and the simulated games of a round count only once the player's nation has played
    // that round (round r = the player vs pool[r + 1]; the other games are placed greedily into rounds where neither side already plays)
    const k = T.me.filter(r => r.stage === 'pool').length, done = k >= D.pool.length - 1, P = D.pool, busy = [], round = new Map();
    for (let r = 0; r < P.length - 1; r++) busy[r] = new Set([me, P[r + 1]]);
    for (const g of T.sim) { let r = 0; while (r < P.length - 1 && (busy[r].has(g.a) || busy[r].has(g.b))) r++; if (r < P.length - 1) { busy[r].add(g.a); busy[r].add(g.b); } round.set(g, r); }
    for (const g of T.sim) if (done || round.get(g) < k) add(g.a, g.b, g.w, g.s);
    for (const r of T.me.filter(r => r.stage === 'pool')) add(me, r.opp, r.res === 'W' ? me : (r.res === 'L' ? r.opp : null), r.pts);
    return Object.values(S).sort((a, b) => (b.W * 3 + b.D) - (a.W * 3 + a.D) || b.d - a.d || wcPower(b.id, T.div) - wcPower(a.id, T.div));
  },
  wcNext(T) {
    T = T || this.wcT; if (!T || T.done) return null; const D = this.wcD(T);
    if (T.stage === 'pool') { const i = T.me.filter(r => r.stage === 'pool').length; return { stage: 'pool', opp: D.pool[1 + i], label: `${D.poolName}: GAME ${i + 1} OF ${D.pool.length - 1}`, short: 'POOL', i, off: -0.2 + 0.025 * i }; }   // v2 (critique G3): ramp from the Sin City opening-round level
    const K = T.ko;
    if (K.step === 0) return { stage: 'qf', opp: K.qf, label: 'QUARTERFINAL', short: 'QUARTERFINAL', off: -0.12, ko: true };
    if (K.step === 1) return { stage: 'sf', opp: K.sf, label: 'SEMIFINAL', short: 'SEMIFINAL', off: -0.08, ko: true };
    if (K.step === 'bronze') return { stage: 'bronze', opp: K.bronze, label: 'BRONZE MEDAL MATCH', short: 'BRONZE', off: -0.08, ko: true };
    return { stage: 'gold', opp: D.gold, label: 'GOLD MEDAL MATCH', short: 'GOLD', off: -0.04, ko: true };
  },
  wcRecord(result) {
    const T = this.wcT, n = this.wcMatch; if (!T || !n || n.recorded) return; n.recorded = true;
    const res = result.draw ? 'D' : (result.win ? 'W' : 'L');
    this.wcLog(n, res, this.points.slice(), { c: this.stats.catches, b: this.stats.backIn });
  },
  wcLog(n, res, pts, extra) {
    const T = this.wcT; this.wcFactDue = true;   // wc-facts: a result opens a transition, and the board shows its fun fact
    T.me.push(Object.assign({ stage: n.stage, opp: n.opp, res, pts, label: n.short }, extra || {}));
    const D = this.wcD(T), nm = (id) => WC_NAT[id].name, us = wcNice(T.nat);
    if (n.recorded !== undefined) n.recorded = true;
    if (n.stage === 'pool') {
      if (T.me.filter(r => r.stage === 'pool').length >= D.pool.length - 1) {
        const st = this.wcStand(T), place = st.findIndex(r => r.id === T.nat) + 1;
        if (place > 2) T.done = { medal: null, place, why: `${us} finished ${ord(place)} in the pool. The top 2 reach the knockouts.` };
        else T.stage = 'ko';
      }
    } else if (n.stage === 'qf') { if (res === 'W') T.ko.step = 1; else T.done = { medal: null, place: 5, why: `${nm(n.opp)} won the quarterfinal.` }; }
    else if (n.stage === 'sf') { if (res === 'W') T.ko.step = 2; else T.ko.step = 'bronze'; }
    else if (n.stage === 'bronze') T.done = res === 'W' ? { medal: 'bronze', place: 3, why: `Bronze for ${us}.` } : { medal: null, place: 4, why: `${nm(n.opp)} took bronze. Fourth in the world.` };
    else if (n.stage === 'gold') T.done = D.holder === T.nat ? (res === 'W' ? { medal: 'gold', place: 1, why: `${us} beat ${nm(n.opp)} for gold. Title defended.` } : { medal: 'silver', place: 2, why: `Silver. ${nm(n.opp)} take the title, for now.` })
      : (res === 'W' ? { medal: 'gold', place: 1, why: `${us} beat ${nm(n.opp)}, the defending champions, for gold.` } : { medal: 'silver', place: 2, why: `Silver. ${nm(n.opp)} keep the title, for now.` });
    wcSave(T);
  },
  wcShowBoard(pick) {
    this.phase = 'title'; this.picking = false; this.wkView = true;
    if (this.opts.worlds) this.root.classList.add('wc-home');   // worlds/ page: no match HUD (the Sin City FINAL BOSS vs THE GLITCHES) behind the board
    // World Champions art (assets-v2, loaded only here, never in Sin City): the empty Bangkok arena behind the board on the worlds/ page
    this.root.style.setProperty('--wc-arena', `url('${this.base}assets/art/wc/arena-empty.jpg')`);
    if (!this.wcT) this.wcT = wcLoad();
    const T = pick ? null : this.wcT;
    if (!T && !pick && this.opts.worlds && this.ftueFirst() && !this.ftueBrowse) return this.ftueHome('wc');   // wc-ftue: first run, one big PLAY
    if (T && (!WC.on || WC.div !== T.div || WC.nat !== T.nat)) this.wcEnter(T.div, T.nat);
    this.sfx.music('music_weekend');
    // World Champions key art: the 16:9 take on landscape, the 9:16 take on portrait (assets-v2; generic cartoon players, no text, no marks)
    const art = this.base + 'assets/art/wc/keyart-' + ((window.innerHeight || 0) > (window.innerWidth || 0) ? '9x16' : '16x9') + '.jpg';
    const chip = (t) => `<i class="fbg-wc-chip">${t}</i>`;
    const rulesOf = (D) => (D.fmt === 'foam' ? ['6 balls', '3 m activation', '10 s Burden', 'set = 1 pt', 'No-Blocking at 3:00'] : ['5 balls', '5.5 m attack line', 'Advantage 5 + 5 s', 'set = 2 pts', '90 s final set']).concat(D.backIn ? ['17 m court'] : []);
    // PLAYING AS: the nation chip (Gordon 12/6: USA by default, 2 taps to change). On the board it is the run's nation; on the picker, the last division's.
    const selDiv = T ? T.div : (this.wcSelDiv && WC_DIVS[this.wcSelDiv] ? this.wcSelDiv : (WC.div || (this.wcT && this.wcT.div) || 'xf'));
    this.wcSelDiv = selDiv;
    const me = T ? T.nat : wcNatFor(selDiv), MN = WC_NAT[me];
    const asChip = `<div class="fbg-wc-as"><span class="fbg-wc-as-l">Playing as</span><button type="button" class="fbg-wc-asb" aria-haspopup="dialog" aria-label="Playing as ${esc(wcNice(me))}${T ? '' : ', ' + esc(WC_DIVNICE[selDiv])}. Change nation">${wcFlagSVG(me)}<b>${esc(me === 'usa' ? 'USA' : MN.short)}</b><span aria-hidden="true">·</span><u>Change</u></button></div>`;
    let body = '';
    if (!T) {
      // TODAY IN BANGKOK: the chosen nation's next real match (or the one on now), from the Hub schedule, by this device's clock
      const slot = wcRealSlot(me), nx = slot && slot[0], dn = (id) => WC_DIVS[id] ? WC_DIVS[id].name : id;
      const watch = (m) => m.stream && /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(m.stream) ? ` <a class="fbg-wc-watch" href="${esc(m.stream)}" target="_blank" rel="noopener">WATCH LIVE</a>` : '';
      const today = `<section class="fbg-wc-today${nx && nx.live ? ' live' : ''}"><h3>TODAY IN BANGKOK</h3>${nx ? `<p><b>${nx.live ? 'ON NOW' : 'NEXT'}</b> ${esc(nx.label)}</p>${slot.map(m => `<p class="fbg-wc-tm">${esc(me === 'usa' ? 'Team USA' : wcNice(me))} ${esc(dn(m.div))} vs ${esc(WC_NAT[m.opp] ? WC_NAT[m.opp].name : m.opp)} · Court ${m.court}${watch(m)}</p>`).join('')}` : `<p>Pool play is done. <a href="${WC_HUB}" target="_blank" rel="noopener">See live results</a></p>`}<small>Schedule${slot && slot.some(m => m.stream) ? ' and streams' : ''}: Dodgeball Hub. <a href="${WC_HUB}/schedule" target="_blank" rel="noopener">Full schedule</a></small></section>`;
      body = `${today}<section class="fbg-wc-divs"><h3>PICK YOUR DIVISION <button type="button" class="fbg-btn ghost fbg-wc-histb">Past champions</button></h3><div class="fbg-wc-dgrid">${Object.values(WC_DIVS).map(B => { const dn = wcNatFor(B.id), D = wcDiv(B.id, dn); return `<button type="button" class="fbg-wc-div" data-div="${D.id}"><b>${D.name}</b><span class="fbg-wc-crests">${D.pool.map(id => `<span class="fbg-wk-cr" title="${esc(WC_NAT[id].name)}">${wcTeam(id, D.id).crest}</span>`).join('')}</span><small>${D.pool.map(id => WC_NAT[id].short).join(' · ')}</small><span class="fbg-wc-chips">${rulesOf(D).map(chip).join('')}</span><em class="fbg-wc-story">${esc(D.story)}</em>${(() => { const m = wcRealNext(D.id, dn); return m ? `<small class="fbg-wc-real">${m.live ? 'On now' : 'Real next'}: ${dn === 'usa' ? '' : esc(WC_NAT[dn].short) + ' '}vs ${esc(WC_NAT[m.opp].short)}, ${esc(m.label)}, Court ${m.court}</small>` : ''; })()}</button>`; }).join('')}</div>
        <p class="fbg-wk-note">Each nation's real Bangkok pool. Teams play in their real divisions. Numbers only, no real athlete names.</p></section>`;
    } else {
      const D = this.wcD(T), n = this.wcNext(T), st = this.wcStand(T), us = wcNice(T.nat), tn = wcTeamName(T.nat);
      let next = '';
      if (n) { const id = n.opp, t = wcTeam(id, T.div);
        next = `<section class="fbg-wk-next fbg-wc-next${n.stage === 'gold' ? ' gold' : ''}"><div class="fbg-wk-crest"><span class="fbg-wk-svg">${t.crest}</span></div><div class="fbg-wk-nt"><small>${esc(D.name)} · ${esc(n.label)}</small><h3>${esc(WC_NAT[id].name)}</h3><p>${esc(wcLine(id, T.div, n.stage === 'pool'))}</p><p class="fbg-wc-story">${esc(D.story)}</p><p class="fbg-wk-scout"><b>Rules</b> ${rulesOf(D).join(', ')}.</p></div></section>`;
      } else if (T.done) {
        next = `<section class="fbg-wk-next done fbg-wc-done${T.done.medal ? ' ' + T.done.medal : ''}"><div class="fbg-wk-crest">${T.done.medal ? wcMedalSVG(T.done.medal, T.nat) : `<span class="fbg-wk-svg">${wcTeam(T.nat, T.div).crest}</span>`}</div><div class="fbg-wk-nt"><small>${esc(D.name)} · ${T.done.medal ? T.done.medal.toUpperCase() + ' MEDAL' : 'BANGKOK 2026'}</small><h3>${T.done.medal === 'gold' ? esc(tn) + ' <em>WORLD CHAMPIONS</em>' : esc(tn) + ': ' + ord(T.done.place).toUpperCase()}</h3><p>${esc(T.done.why)}</p><p class="fbg-wk-scout">${(() => { const c = (k) => T.me.filter(r => r.res === k).length, pl = (n, a, b) => n + ' ' + (n === 1 ? a : b); return [pl(c('W'), 'win', 'wins'), pl(c('D'), 'draw', 'draws'), pl(c('L'), 'loss', 'losses'), pl(T.me.reduce((a, r) => a + (r.c || 0), 0), 'catch', 'catches')].join(', '); })()}. Good luck in Bangkok, ${esc(us)}.</p></div></section>`;
      }
      const name = (id) => WC_NAT[id].short;
      const pool = `<div class="fbg-wk-pool mine"><h4>${esc(D.poolName)}: GAME STANDINGS (SIMULATED) <small class="fbg-wc-simnote">Not real results. <a href="${WC_HUB}" target="_blank" rel="noopener">Live Bangkok standings</a> · Data: Dodgeball Hub</small></h4><ol>${st.map((r, i) => `<li class="${r.id === T.nat ? 'fb' : ''}${i < 2 ? ' adv' : ''}"><span class="fbg-wk-cr">${wcTeam(r.id, T.div).crest}</span><b>${esc(name(r.id))}</b><i>${r.W}-${r.D}-${r.L}</i></li>`).join('')}</ol></div>`;
      const K = T.ko, played = (stage) => T.me.find(r => r.stage === stage);
      const goldOpen = K.step === 2 || !!played('gold'), reveal = goldOpen && !T.goldSeen && !played('gold');
      const row = (stage, label, id) => { const r = played(stage), cur = n && n.stage === stage, hid = stage === 'gold' && !goldOpen; return `<li class="${r ? (r.res === 'W' ? 'won' : 'lost') : (cur ? 'next' : 'up')}${stage === 'gold' && reveal ? ' wc-reveal' : ''}"><small>${label}</small><span class="fbg-wk-cr">${id && T.stage === 'ko' && !hid ? wcTeam(id, T.div).crest : ''}</span><b>${hid ? (T.stage === 'ko' ? '?' : 'TBD') : (T.stage === 'ko' || r ? esc(name(id)) : 'TBD')}</b><em>${r ? (r.res === 'W' ? 'WON' : 'LOST') : (cur ? 'NEXT' : '')}</em></li>`; };
      const path = `<ol class="fbg-wk-path">${row('qf', 'QUARTERFINAL', K.qf)}${row('sf', 'SEMIFINAL', K.sf)}${K.step === 'bronze' || played('bronze') ? row('bronze', 'BRONZE MEDAL', K.bronze) : ''}${row('gold', 'GOLD MEDAL', D.gold)}</ol>`;
      body = `${next}
        <div class="fbg-row fbg-wk-row">${n ? `<button class="fbg-btn fbg-wk-go fbg-wc-go" type="button">${n.stage === 'gold' ? 'PLAY FOR GOLD' : 'PLAY ' + esc(WC_NAT[n.opp].short)}</button>` : `<button class="fbg-btn fbg-wc-again" type="button">RUN IT BACK</button>`}${n && n.stage === 'pool' ? '<button class="fbg-btn ghost fbg-wc-sim" type="button">Sim this one</button>' : ''}<button class="fbg-btn ghost fbg-wc-pick" type="button">Change division</button>${this.opts.worlds ? '' : '<button class="fbg-btn ghost fbg-wc-back" type="button">Back</button>'}</div>
        <div class="fbg-wk-days"><section class="fbg-wk-sat"><h3>${esc(D.name)}: POOL</h3><div class="fbg-wk-pools">${pool}</div><p class="fbg-wk-note">${esc(us)}'s real 2026 pool. Top 2 reach the knockouts. A pool match can be played (about ${D.fmt === 'cloth' ? 3 : 5} minutes) or simmed by the odds; knockouts are always played.</p>${T.me.length ? `<p class="fbg-wc-catches"><b>${T.me.reduce((a, r) => a + (r.c || 0), 0)}</b> catches · <b>${T.me.reduce((a, r) => a + (r.b || 0), 0)}</b> teammates back in, this tournament</p>` : ''}</section>
        <section class="fbg-wk-sun"><h3>KNOCKOUTS</h3>${path}<p class="fbg-wk-note">Knockout opponents are a game draw from nations in the 2026 field; the real bracket is decided in Bangkok. Lose a semifinal and you play for bronze.</p></section></div>`;
    }
    this.$.card.classList.remove('is-picker'); this.$.ov.classList.remove('picker'); this.$.card.classList.add('is-wk');
    this.$.card.innerHTML = `<div class="fbg-wk fbg-wc" style="--wk-art:url('${art}')">
      <header class="fbg-wk-h">${asChip}${this.opts.worlds ? '<h2>WORLD <em>CHAMPIONSHIPS</em></h2><p>Bangkok 2026. Union Hall, December 7 to 12. 155 teams (Dodgeball Hub). Play as any nation' : '<h2>WORLD <em>CHAMPIONS</em></h2><p>Bangkok, December 7 to 12, 2026. Play as any nation'} against real nations under the WDBF 2026 rules. Match time is shortened to 4 minutes; every set rule is real.</p></header>
      ${body}${!T && !this.opts.worlds ? `<div class="fbg-row fbg-wk-row"><button class="fbg-btn ghost fbg-wc-back" type="button">Back</button></div>` : ''}</div>`;
    const q = (s) => this.$.card.querySelector(s);
    q('.fbg-wc-asb').addEventListener('click', () => { this.sfx.ui('select'); this.wcNationSheet(selDiv, !!T); });
    this.$.card.querySelectorAll('.fbg-wc-div').forEach(b => b.addEventListener('click', () => { this.sfx.ui('select'); const div = b.dataset.div, nat = wcNatFor(div); this.wcSelDiv = div; this.wcEnter(div, nat); this.wcT = this.wcNew(div, nat); wcSave(this.wcT); this.wcShowBoard(); }));
    if (q('.fbg-wc-go')) q('.fbg-wc-go').addEventListener('click', () => this.wcStartMatch());
    if (q('.fbg-wc-sim')) q('.fbg-wc-sim').addEventListener('click', () => this.wcSimMatch());
    if (q('.fbg-wc-again')) q('.fbg-wc-again').addEventListener('click', () => { this.wcT = this.wcNew(T.div, T.nat); wcSave(this.wcT); this.wcShowBoard(); });
    if (q('.fbg-wc-pick')) q('.fbg-wc-pick').addEventListener('click', () => this.wcShowBoard(true));
    if (q('.fbg-wc-histb')) q('.fbg-wc-histb').addEventListener('click', () => { this.sfx.ui('select'); this.wcShowHistory(); });
    if (q('.wc-reveal') && T && !T.goldSeen) { T.goldSeen = true; wcSave(T); setTimeout(() => { this.sfx.whistle(); this.sfx.roar(0.5); }, 450); }   // the gold opponent, revealed once
    this.checkRotate();   // the board is a menu: never leave the turn-sideways card over it
    this.$.card.querySelectorAll('.fbg-wc-back').forEach(b => b.addEventListener('click', () => { this.wkView = false; this.$.card.classList.remove('is-wk'); this.showTitle(); }));
    this.$.ov.hidden = false;
    const go = q('.fbg-wc-go') || q('.fbg-wc-again') || q('.fbg-wc-div'); try { go.focus({ preventScroll: true }); } catch (e) { }
    if (T && this.wcFactDue) { this.wcFactDue = false; if (this.opts.wcFacts !== false && WCF.show(this, 'board')) this.wcFactGap = true; }   // wc-facts: one card per transition
  },
  wcNationSheet(div, onBoard) {
    // the nation sheet: flag tiles for the division's field, the player's pool first, then each other pool, grouped and labelled. One tap picks and closes.
    // A modal dialog: focus moves in and is kept in (Tab wraps), Escape or the backdrop closes, focus returns to the chip. The list scrolls inside
    // (overscroll contained), and the header with Close never scrolls away, so it is never a trap.
    this.wcSheetClose(true);
    const T = onBoard ? this.wcT : null, cur = T ? T.nat : wcNatFor(div), P = WC_ALL && WC_ALL.pools[div], mine = wcPoolOf(div, cur);
    const groups = [[`YOUR POOL · ${mine ? mine.name : ''}`, mine ? mine.ids : [cur]]];
    if (P) for (const k of Object.keys(P).sort()) if (!P[k].includes(cur)) groups.push(['POOL ' + k, P[k].filter(id => WC_NAT[id])]);
    const tile = (id) => `<button type="button" class="fbg-wc-tile${id === cur ? ' on' : ''}" data-nat="${id}" aria-pressed="${id === cur}">${wcFlagSVG(id)}<b>${esc(WC_NAT[id].short)}</b><small>${esc(WC_NAT[id].code)}</small></button>`;
    const tabs = onBoard ? '' : `<div class="fbg-wc-sh-tabs" role="group" aria-label="Division">${Object.values(WC_DIVS).map(D => `<button type="button" class="fbg-wc-sh-tab" data-div="${D.id}" aria-pressed="${D.id === div}">${esc(D.name)}</button>`).join('')}</div>`;
    const busy = T && T.me && T.me.length;
    const el = document.createElement('div'); el.className = 'fbg-wc-sheet';
    el.innerHTML = `<div class="fbg-wc-sh-bg" data-close="1"></div><div class="fbg-wc-sh-in" role="dialog" aria-modal="true" aria-labelledby="fbg-wc-sh-h">
      <header class="fbg-wc-sh-hd"><h3 id="fbg-wc-sh-h">PLAY AS <small>${esc(WC_DIVS[div].name)}</small></h3><button type="button" class="fbg-btn ghost fbg-wc-sh-x" data-close="1">Close</button></header>
      ${tabs}<div class="fbg-wc-sh-list">${groups.map((g, i) => `<section class="fbg-wc-sh-g${i ? '' : ' mine'}" role="group" aria-labelledby="fbg-wc-sh-g${i}"><h4 id="fbg-wc-sh-g${i}">${esc(g[0])}</h4><div class="fbg-wc-tiles">${g[1].map(tile).join('')}</div></section>`).join('')}
      <p class="fbg-wk-note">${busy ? 'A new nation starts a new run in this division. ' : ''}Real 2026 pools: Dodgeball Hub. Every nation's kit is drawn from its flag; numbers only.</p></div></div>`;
    this.root.appendChild(el); this.wcSheet = el;
    const close = () => this.wcSheetClose();
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-close],.fbg-wc-tile,.fbg-wc-sh-tab'); if (!t) return;
      if (t.dataset.close) return close();
      if (t.classList.contains('fbg-wc-sh-tab')) { this.wcSelDiv = t.dataset.div; return this.wcNationSheet(t.dataset.div, false); }
      const id = t.dataset.nat; this.sfx.ui('select'); wcNatSet(div, id); this.wcSheetClose(true);
      if (onBoard) { if (!T || id !== T.nat) { this.wcEnter(div, id); this.wcT = this.wcNew(div, id); wcSave(this.wcT); } this.wcShowBoard(); }
      else this.wcShowBoard(true);
      const b = this.$.card.querySelector('.fbg-wc-asb'); try { b.focus({ preventScroll: true }); } catch (e2) { }
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
      if (e.key !== 'Tab') return;
      const f = [...el.querySelectorAll('button')]; if (!f.length) return; const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
    const first = el.querySelector('.fbg-wc-tile.on') || el.querySelector('.fbg-wc-tile'); try { first.focus({ preventScroll: false }); } catch (e) { }
    this.qaLog && this.qaLog('wcSheet', { div, cur, groups: groups.length });
  },
  wcSheetClose(silent) {
    const el = this.wcSheet; if (!el) return; this.wcSheet = null; el.remove();
    if (!silent) { const b = this.$.card.querySelector('.fbg-wc-asb'); try { b.focus({ preventScroll: true }); } catch (e) { } }
  },
  wcSimMatch() {
    // v2 (critique L2): a pool match can be played or simmed by the odds (knockouts are always played). Simmed matches add no catches.
    const T = this.wcT, n = this.wcNext(T); if (!n || n.stage !== 'pool') return;
    const D = WC_DIVS[T.div], cloth = D.fmt === 'cloth', pu = 1 / (1 + Math.exp(-(0.6 - (wcOppLevel(n.opp, T.div, T.nat) + n.off)) * 9)), r = Math.random();
    const res = Math.abs(pu - 0.5) < 0.2 && r < 0.12 ? 'D' : (Math.random() < pu ? 'W' : 'L');
    const a = cloth ? 6 + 2 * ((Math.random() * 3) | 0) : 5 + ((Math.random() * 4) | 0), b = res === 'D' ? a : (cloth ? 2 * ((Math.random() * (a / 2)) | 0) : (Math.random() * a) | 0);
    this.wcLog(n, res, res === 'L' ? [b, a] : [a, b], { sim: true, c: 0, b: 0 });
    this.sfx.ui('select'); this.wcShowBoard();
  },
  wcStartMatch() {
    this.root.classList.remove('wc-home');
    WCF.hide(true); this.wcFactIntro = !this.wcFactGap && this.opts.wcFacts !== false; this.wcFactGap = false; this.wcFactDue = false;   // wc-facts: no board card this transition, so the intro gets one
    const T = this.wcT, n = this.wcNext(T); if (!n) return this.wcShowBoard();
    if (!WC.on || WC.div !== T.div || WC.nat !== T.nat) this.wcEnter(T.div, T.nat);
    this.wcSheetClose(true); this.wkView = false; this.$.card.classList.remove('is-wk');
    if (this.$.ctl) { this.$.ctl.hidden = true; this.$.ctl.innerHTML = ''; } this.lastCtlSec = -1;   // never carry the last match's ADVANTAGE / Burden pill into the next one
    const t = wcTeam(n.opp, T.div), b = wcOppLevel(n.opp, T.div, T.nat) + n.off + (DIFF_OFF[this.opts.difficulty] || 0) * 0.5 - (this.ftueFirst() ? 0.12 : 0);   // wc-ftue: the first match is a forgiving warm-up
    t.rt = {}; t.brt = {}; for (const k of ['aware', 'catch', 'acc', 'power', 'foot', 'comp']) { const tl = (t.tilt && t.tilt[k]) || 0; t.rt[k] = b + tl; t.brt[k] = b + 0.1 + tl; }   // rank strength, tilted by the team mix
    t.id = n.opp + '-' + T.div + '-' + n.stage; t.nid = n.opp; t.rank = 0;
    // kits (JERSEYS.md s3, s5): Team USA home white in pools, the navy playoff kit in knockouts; any other nation plays in its home kit.
    // On a clash the opponent wears away; if that still clashes, the player's nation changes to its away kit instead.
    const me = T.nat, home = wcKit(n.opp); let myKit = wcKit(me, me === 'usa' && n.ko ? 'playoff' : 'home'), oppKit = home;
    if (wcClash(home, myKit)) { const away = wcKit(n.opp, 'away'); if (!wcClash(away, myKit)) oppKit = away; else { const mine2 = wcKit(me, 'away'); if (!wcClash(home, mine2)) myKit = mine2; else oppKit = away; } }
    if (!this.kit || !this.kit.wc || this.kit.wc.which !== myKit.wc.which || this.kit.wc.id !== me) this.applyLook(Object.assign({}, this.look, { kit: myKit }));
    t.wcKit = oppKit;
    this.qaLog('kit', { me, mine: myKit.wc.which, opp: n.opp, oppKit: oppKit.wc.which, contrast: +contrast(oppKit.base, myKit.base).toFixed(2) });
    if (n.stage === 'sf' || n.stage === 'gold') { this.sfx.loadOne('wc_gold_fanfare', this.sfx.base + 'wc_gold_fanfare.mp3'); const gb = this.base + 'assets/wc/'; wcGLB(gb + 'medal_gold.glb').catch(() => { }); wcGLB(gb + 'podium.glb').catch(() => { }); }
    this.wcMatch = n; this.setOpponent(t);
    this.start();
  },
  // ---------------------------------------------------------------- the rules engine (WDBF 2026), called from rules(), gameOver(), gameOverTick()
  wcMatchReset() { this.wcS = { setNo: 0, final: false, tb: false, matchOver: false, nbStart: false, nbSet: false, played: [] }; this.wcLastThrowT = -1; this.wcPlayN = null; this.noBlock = false; },
  wcSetup() {
    const S = this.wcS || (this.wcMatchReset(), this.wcS), R = WC.R; S.setNo++; this.wcChain = 0;
    this.setClock = S.tb ? (R.tiebreak || R.setClock) : (S.final ? R.finalSet : R.setClock);
    this.noBlock = !!S.nbStart; S.nbStart = false; S.nbSet = false; this.sudden = false; this.wcPlayN = null; this.wcLastThrowT = -1;
  },
  wcClocks() {
    const S = this.wcS, R = WC.R; if (!S) return false;
    const setDrives = S.final || S.tb || S.matchOver;
    if (!S.final && !S.tb && !S.matchOver) {
      const before = this.clock; this.clock -= DT; if (!setDrives) this.bigCountdown(before, this.clock);
      if (this.clock <= 0) { this.clock = 0; this.wcMatchExpired(); if (this.phase !== 'play') return true; }
    }
    if (!this.sudden && !S.nbSet) {
      const before = this.setClock; this.setClock -= DT; if (setDrives) this.bigCountdown(before, this.setClock);
      if (WC.fmt === 'foam' && !this.noBlock && before > 30 && this.setClock <= 30) { this.sfx.stinger(); this.qaLog('nbwarn', {}); }   // the warning lives in the set clock line (a banner here collided with the Burden ring in portrait)   // Bangkok 2026 study: "30 seconds to no block ... on the bell" (Foam 28.1.2)
      if (this.setClock <= 0) { this.setClock = 0; return this.wcSetExpired(); }
    }
    return false;
  },
  wcMatchExpired() {
    const S = this.wcS; S.matchOver = true;
    if (WC.fmt === 'foam') { this.popBrush('TIME!', '3 BALLS EACH, NO-BLOCKING', 'red', 0.3, 1.6); this.sfx.buzz(); this.wcRestart('half'); this.wcNoBlock(); }   // 7.6.5: the set plays on to a winner
    else { this.popBrush('TIME!', 'THIS SET PLAYS OUT', 'red', 0.3, 1.4); this.sfx.buzz(); }
  },
  wcSetExpired() {
    const S = this.wcS;
    if (WC.fmt === 'foam') { S.nbSet = true; if (!this.noBlock) this.wcNoBlock(); return false; }   // 3:00 of regular play, then No-Blocking until the set is won
    const l0 = this.liveCount(0), l1 = this.liveCount(1);
    if (l0 === l1) {
      if (S.tb) { this.sudden = true; this.popBrush('SUDDEN DEATH', 'FIRST TEAM TO GET AN OUT WINS', 'red', 0.3, 1.6); this.sfx.buzz(); return false; }   // 9.7.3
      this.wcSetDraw(); return true;
    }
    this.popCenter('TIME! ' + l0 + ' TO ' + l1 + ' PLAYERS', 'big gold', 0.36); this.gameOver(l0 > l1 ? 0 : 1); return true;   // 10.2.1 (2)
  },
  wcNbWarn() { const S = this.wcS; return !!(WC.on && WC.fmt === 'foam' && S && !S.tb && !S.nbSet && !this.noBlock && !this.sudden && this.phase === 'play' && this.setClock <= 30); },   // Bangkok #3: the last 30 s before No-Blocking
  wcNoBlock() {
    if (this.noBlock) return; this.noBlock = true;
    this.popBrush('NO-BLOCKING!', 'A BALL IN YOUR HANDS WILL NOT SAVE YOU', 'red', 0.3, 1.6); this.sfx.vo('wc_noblock', 4); this.sfx.whistle();
    this.root.classList.add('wc-nb'); this.qaLog('noblock', {});
    this.wcTeach('noblock', 'NO-BLOCKING', 'A ball in your hands no longer protects you. Dodge it or catch it.');
  },
  wcSetDraw() {
    if (this.phase !== 'play') return;
    this.ctlCountdown(0); const R = WC.R;
    this.points[0] += R.setDraw; this.points[1] += R.setDraw; this.lastGameWinner = -1;
    this.phase = 'gameover'; this.gameEndT = 0;
    this.popBrush('SET DRAWN', 'EQUAL PLAYERS LEFT: ' + R.setDraw + ' POINT EACH', 'gold'); this.sfx.buzz(); this.crowdReact('gamelose');
    this.wcS.played.push(-1); this.updateHUD(true);
  },
  wcAfterSet() {
    const S = this.wcS, R = WC.R, [p0, p1] = this.points;
    this.root.classList.remove('wc-nb');
    if (S.tb) return this.wcEndMatch(this.lastGameWinner);
    if (S.final || S.matchOver || this.clock <= 0) {
      if (p0 !== p1) return this.wcEndMatch(p0 > p1 ? 0 : 1);
      if (this.wcMatch && this.wcMatch.ko) { S.tb = true; S.final = false; this.popBrush('TIE-BREAKING SET', WC.fmt === 'cloth' ? '3 MINUTES, THEN SUDDEN DEATH' : '3 MINUTES, THEN NO-BLOCKING', 'red', 0.36, 1.8); this.sfx.buzz(); this.setupGame(); return this.startBrief(); }
      return this.wcEndMatch(-1);
    }
    { const pl = S.played, n = pl.length;   // Bangkok 2026 study #6: the CPU side calls its one timeout after losing two sets in a row, to break momentum (Foam 7.4.3, Cloth 9.8.1: one per half)
      const half = WC.fmt === 'foam' && S.matchOver ? 2 : 1;
      if (n >= 2 && pl[n - 1] === 0 && pl[n - 2] === 0 && (S.cpuTO || 0) < half && !this.simAll) {
        S.cpuTO = half; this.mom = Math.min(this.mom || 0, 0); this.tide = { low: 0, high: 0 };
        this.popBrush('TIMEOUT: ' + this.opp.short, 'THEY STOP THE CLOCK TO BREAK YOUR MOMENTUM', 'red', 0.3, 1.8); this.sfx.whistle(); this.qaLog('cpuTimeout', { set: n });
      } }
    if (WC.fmt === 'cloth' && this.clock < R.finalBelow) { S.final = true; this.sfx.vo('wc_final', 4); }   // 9.6.1
    if (WC.fmt === 'foam' && this.clock <= 5) S.nbStart = true;   // 7.6.4
    this.setupGame(); this.startBrief();
  },
  wcEndMatch(w) {
    const [p0, p1] = this.points, opp = this.opp.name, unit = WC.fmt === 'cloth' ? 'points' : 'sets';
    const msg = w < 0 ? `A draw, ${p0} ${unit} each. In pool play a draw stands.` : (w === 0 ? `${wcNice(ME())} wins, ${p0} ${unit} to ${p1}.` : `${opp} win, ${p1} ${unit} to ${p0}.`);
    this.endMatch({ win: w === 0, draw: w < 0, msg });
  },
  wcOnThrow(a) {
    if (a.passing) return;   // a pass is not a valid attempt (Foam 14.3)
    this.wcLastThrowT = a.team; this.wcThrew = true;
    if (this.wcPlayN && this.wcPlayN.team === a.team) { this.wcPlayN.throws++; a.wcThrew = this.frame; }
  },
  wcBurden() {
    const R = WC.R, held = [0, 0];
    for (const b of this.balls) {
      if (b.state === 'held' && b.holder) { held[b.holder.team]++; continue; }
      if (b.state === 'rest' && Math.abs(b.x) < 0.5) continue;
      if (WC.fmt === 'cloth' && b.state === 'loose' && Math.abs(b.x) < R.neutral - 0.05) { const k = this.nzCloser(b); if (k >= 0) held[k]++; continue; }   // Cloth 18.2: in the neutral zone, the closer team's
      if (Math.abs(b.x) < 0.05) continue;
      held[b.x < 0 ? 0 : 1]++;
    }
    const maj = (RULES.balls >> 1) + 1;
    let t = held[0] >= maj ? 0 : (held[1] >= maj ? 1 : -1);
    if (WC.fmt === 'foam' && t < 0) {
      // Foam 15.2: equal possession goes to the team with more live players, then the team that did not throw last, then the leader, then the last set winner
      const l0 = this.liveCount(0), l1 = this.liveCount(1);
      t = l0 !== l1 ? (l0 > l1 ? 0 : 1) : (this.wcLastThrowT >= 0 ? 1 - this.wcLastThrowT : (this.points[0] !== this.points[1] ? (this.points[0] > this.points[1] ? 0 : 1) : (this.lastGameWinner >= 0 ? this.lastGameWinner : -1)));
    }
    if (this.rushT < RULES.rushF) t = -1;
    const name = (x) => x === 0 ? WC.home.name : this.opp.short;
    if (t !== this.ctlTeam) { this.ctlTeam = t; this.ctlT = 0; this.lastCtlSec = -1; this.ctlCountdown(0); this.wcPlayN = null; if (t < 0) this.$.ctl.hidden = true; }
    if (this.wcThrew) { this.wcThrew = false; if (WC.fmt === 'foam' && t >= 0) { this.ctlT = 0; this.lastCtlSec = -1; this.ctlCountdown(0); } }   // 15.3.2: a valid attempt by either team resets the count
    if (t < 0) return;
    this.ctlT += DT;
    if (WC.fmt === 'foam') {
      const left = Math.max(0, Math.ceil(R.burden - this.ctlT));
      if (left !== this.lastCtlSec) {
        this.lastCtlSec = left; this.$.ctl.hidden = false; this.$.ctl.className = 'fbg-ctl t' + t; this.$.ctl.innerHTML = `${esc(name(t))} BURDEN <b>${left}</b>`;
        if (left <= R.burdenCall && left > 0) this.wcCount(left, t);   // 15.3.3: the last 5 seconds are counted out loud
        if (left === 7) this.wcTeach('burden', 'BURDEN', (t === 0 ? 'You have' : this.opp.short + ' has') + ' more balls (or more players): throw within 10 s or the balls in your hands go over.');
      }
      this.wcxBurdenArc((R.burden - this.ctlT) / R.burdenCall);   // the ring drains with the game's own count (it freezes on a time out)
      if (this.ctlT >= R.burden) this.wcBurdenViolation(t);
      return;
    }
    // Cloth 18: Advantage 5 s, then "play n balls" with 5 s to make n attempts
    if (!this.wcPlayN && this.ctlT >= R.advantage) {
      const n = Math.max(1, Math.min(held[t] - 1, this.liveCount(t)));
      this.wcPlayN = { team: t, n, throws: 0 }; this.lastCtlSec = -1;
      this.popBrush('PLAY ' + n + (n > 1 ? ' BALLS' : ' BALL'), name(t) + ' HAS 5 SECONDS', t === 0 ? 'gold' : 'lime', 0.3, 1.3); this.sfx.whistle(); this.qaLog('playn', { team: t, n });
      this.wcTeach('playn', 'PLAY ' + n, 'Holding most of the balls for 5 s: now ' + n + ' must be thrown within 5 s, or players are called out.');
    }
    const P = this.wcPlayN, left = Math.max(0, Math.ceil((P ? R.advantage + R.playN : R.advantage) - this.ctlT));
    if (left !== this.lastCtlSec) {
      this.lastCtlSec = left; this.$.ctl.hidden = false; this.$.ctl.className = 'fbg-ctl t' + t;
      this.$.ctl.innerHTML = P ? `${esc(name(t))} PLAY ${P.n} <b>${left}</b>` : `${esc(name(t))} ADVANTAGE <b>${left}</b>`;
      if (P && left <= 3 && left > 0) this.wcCount(left, t);
    }
    if (P && P.throws >= P.n) { this.ctlT = 0; this.wcPlayN = null; this.lastCtlSec = -1; this.ctlCountdown(0); return; }
    if (P && this.ctlT >= R.advantage + R.playN) this.wcPlayNOut(t);
  },
  wcCourtLines() {
    if (!this.lineStrips) return;
    const [c, l, r] = this.lineStrips; c.scale.y = 2 * HZ + 0.1; l.position.z = -HZ; r.position.z = HZ;
  },
  // ---- WDBF Cloth 2026 court (CLOTH-AUDIT.md). The neutral zone (1.3.5, 1.4.2) is the 4 m between the two neutral zone lines, each 7 m from its
  // back line: it belongs to neither team. A player may stand, retrieve and throw there; touching the OPPONENT'S neutral zone line or fair
  // territory is out (26.3, 26.4). clothNZ() is where a player's centre stands when a foot touches that line (1.95 m inner edge, less a foot).
  clothNZ() { return WC.on && WC.fmt === 'cloth' && WC.R ? WC.R.neutral - 0.15 : 0; },
  nzCloser(b) {
    // Cloth 18.2: a ball stationary in the neutral zone is in possession of the team closer to it (the nearest live player)
    let best = -1, bd = 1e9;
    for (const a of this.all) if (a.active && a.role === 'in' && a.oob === 0) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < bd) { bd = d; best = a.team; } }
    return best;
  },
  clothLineCall(a) {
    // 26.4: the friendly call, as a rule callout (like PLAY N), plus one teach line the first time
    this.qaLog('nzLine', { team: a.team, user: a === this.user });
    if (a !== this.user || this.simAll) return;
    this.popBrush('LINE: OUT', 'YOU TOUCHED THEIR NEUTRAL ZONE LINE', 'red', 0.3, 1.4); this.sfx.buzz();
    this.wcTeach('nzline', 'NEUTRAL ZONE', 'The blue middle belongs to neither team: go in, even past center, but touching their far line is out.');
  },
  clothSuspend() {
    // 9.9: your time out mid-play is the referee suspending play; 9.9.5: play resumes with a reset
    if (WC.on && WC.fmt === 'cloth' && this.phase === 'play' && this.wcS && !this.wcS.matchOver) this.wcSusp = true;
  },
  clothReset() {
    // 9.9.4 + 9.10: balls in the neutral zone stay exactly where they are; each team gathers the other balls on its half (9.10.3);
    // live players line up with one foot on the back line (9.10.1); held balls stay in hand
    this.wcSusp = false;
    if (!(WC.on && WC.fmt === 'cloth') || this.phase !== 'play') return false;
    this.wcRestart('reset');
    this.qaLog('reset', {});
    return true;
  },
  clothResetWatch() {
    // 9.10.2: when the first player crosses their attack line after a reset, any player not completely within the court is out
    const live = this.all.filter(a => a.active && a.role === 'in');
    for (const a of live) if (a.onBack && Math.abs(a.x) < HX - 0.3) a.onBack = false;
    const first = live.find(a => a.x * a.side < ATK);
    if (!first) return;
    this.wcResetWatch = false;
    const late = live.filter(a => a.onBack);
    for (const a of live) a.onBack = false;
    this.qaLog('resetCross', { team: first.team, late: late.length });
    if (!late.length) return;
    for (const a of late) this.eliminate(a, 'line');
    this.popBrush('BACK LINE: ' + late.length + ' OUT', 'STEP IN BEFORE THE ATTACK LINE IS CROSSED', 'red', 0.3, 1.4); this.sfx.buzz();
    if (late.includes(this.user) && !this.simAll) this.wcTeach('reset', 'RESET', 'Restart with one foot on the back line; once anyone crosses an attack line, still touching it is out.');
  },
  wcCoach(t) {
    // TUNE LOOP: hold, build up, then fire. One deep line plus a stepper; a volley sends each ball at a different player, far diagonal first
    if (this.phase !== 'play') return;
    const V = this.wcV || (this.wcV = [{}, {}]); if (V[t].game !== this.gameNo || V[t].frame0 > this.frame) V[t] = { game: this.gameNo, since: 0, fireAt: 0, frame0: this.frame, first: true };
    const S = V[t], A = WC_AI, R = WC.R, live = this.inPlayers(t), n = live.length;
    if (this.frame % 15 === 0 && n) {
      const W = A.width[Math.min(6, n)], order = live.slice().sort((p, q) => (p.ai.wcZ != null ? p.ai.wcZ : p.z) - (q.ai.wcZ != null ? q.ai.wcZ : q.z));
      order.forEach((m, i) => {
        const z = n === 1 ? Math.sin(this.frame * 0.006) * 2.2 : -W / 2 + i * W / (n - 1);
        if (m.ai.wcD == null) m.ai.wcD = A.depth + Math.random() * A.depthRand;
        const rl = wcRole(m), dd = m.ai.wcD + (rl === 'CATCHER' ? 0.5 : 0) + (rl === 'CLOSER' && n <= 2 ? 0.6 : 0);
        m.ai.wcZ = z; m.ai.wcHome = [m.side * Math.min(HX - 0.4, dd), Math.max(-(HZ - 0.5), Math.min(HZ - 0.5, z))];
      });
    }
    if (this.rushT < (WC.fmt === 'foam' ? A.foamCoach : RULES.rushF)) return;
    const H = live.filter(m => m.held && m.held.cleared && m.oob === 0 && this.aiPlays(m) && !m.rushCarry);
    if (!H.length) { S.since = 0; S.stepper = null; return; }
    const MX = this.wcMixOf(t);
    if (!S.since) { S.since = this.frame; S.fireAt = this.frame + (S.first ? (WC.fmt === 'foam' ? A.foamFirst[0] + Math.random() * (A.foamFirst[1] - A.foamFirst[0]) : A.firstMin + Math.random() * A.firstRand) : (A.holdMin[WC.fmt] + Math.random() * A.holdRand) * MX.hold); S.stepper = null;
      if (S.first && WC.fmt === 'cloth' && this.rushF0 != null) S.fireAt = Math.max(this.frame + 6, this.rushF0 + A.clothFirst[0] + Math.random() * A.clothFirst[1]); }   // Cloth: 2.0 to 3.5 s after the whistle   // each mix holds at its own tempo
    const lead = (m) => Math.abs(m.x) + ({ 'POWER ARM': -6, CATCHER: 6 }[wcRole(m)] || 0);   // the POWER ARM is the stepper and leads; a CATCHER rarely throws first
    if (!S.stepper || !H.includes(S.stepper)) S.stepper = H.slice().sort((p, q) => lead(p) - lead(q))[0];
    for (const m of H) if (m.ai.plan && m.ai.plan.k === 'sync' && this.frame > m.ai.plan.s.at + 40) m.ai.plan = null;   // a stale call never blocks the next one (wc-stall)
    if (WC.fmt === 'foam') {   // one release moment per Burden possession (the count restarts on every throw)
      if (this.ctlTeam !== t) S.bLeft = null;
      else if (S.bLeft == null || this.ctlT < (S.bCtl || 0)) { const fresh = S.bLeft == null; S.bLeft = A.burdenWin[0] + Math.random() * (A.burdenWin[1] - A.burdenWin[0]); if (fresh && S.since && Math.random() < A.quickP) S.fireAt = Math.min(S.fireAt, this.frame + 60 + Math.random() * 60); }   // a quick counter 1 to 2 s into a new possession
      S.bCtl = this.ctlTeam === t ? this.ctlT : 0;
    }
    if (WC.fmt === 'foam' && this.ctlTeam === t && this.ctlT >= R.burden - A.burdenLast) {   // last resort: with 1.5 s of Burden left, any AI holder throws now
      const m = H.find(x => !x.locked()) || H[0]; if (m && !(m.ai.plan && m.ai.plan.k === 'throw')) { m.syncTarget = null; m.ai.plan = { k: 'throw' }; m.ai.t = 0; m.ai.delay = 0; this.awStat('wcBurdenSave'); }
      return;
    }
    if (H.some(m => m.ai.plan && (m.ai.plan.k === 'sync' || m.ai.plan.k === 'throw'))) return;   // an attack is already on its way
    const foes = this.inPlayers(1 - t).filter(f => f.oob === 0); if (!foes.length) return;
    const forced = WC.fmt === 'foam' ? (this.ctlTeam === t && S.bLeft != null && this.ctlT >= R.burden - S.bLeft - 1.5) : !!(this.wcPlayN && this.wcPlayN.team === t);
    if (forced && WC.fmt === 'cloth' && !S.playAt) S.playAt = this.frame + A.playN[0] + Math.random() * A.playN[1];
    let go = forced && (WC.fmt === 'foam' || this.frame >= S.playAt);
    if (!go && this.noBlock && S.since && this.frame >= S.since + 45) { go = true; this.awStat('wcNbFire'); }   // Bangkok 2026 study #4: once blocking is off, a held ball protects no one, so nobody hoards
    if (!go && this.liveCount(t) <= 2 && WC.fmt === 'foam') go = false;   // Foam's last two hold their blocking balls and throw on the Burden call (Euros 2025: 30 to 90 s endgames)
    else if (!go && this.liveCount(t) <= 2) go = this.frame > S.since + 30 && foes.some(f => Math.abs(f.x) < (H.some(m => wcRole(m) === 'CLOSER') ? 4 : 5) && !f.locked());   // a CLOSER waits for a foe inside 4 m   // the last two hoard, deep: only a foe who steps in gets a ball
    else if (!go) go = this.frame >= S.fireAt || (H.length >= TAC2_MAJ() && this.frame >= S.since + A.loadedMin[WC.fmt]);
    if (go && !(forced && WC.fmt === 'cloth') && this.liveCount(t) > 2) {
      const bg = H.find(m => m.ai.big && m.ai.big.close && m.ai.big.ball === m.held && !m.ai.big.th && m.x * m.side > this.aiLimit(m) + 0.8);
      if (bg && (WC.fmt !== 'foam' || this.ctlTeam !== t || this.ctlT < R.burden - 2.6) && this.frame < (S.waitT || (S.waitT = this.frame)) + 150) go = false;   // wait for the big thrower to get close
    }
    let preT = null;
    if (!go && !forced && S.since && this.frame - S.since > 20 && this.liveCount(t) > 2 && this.frame % 6 === 0) {   // Bangkok 2026 study #8: a foe walking up with a ball gets thrown at first, from the home line
      preT = foes.find(f => f.held && f.held.cleared && Math.abs(f.x) < 4.2 && f.vx * f.side < -0.3 && !f.locked()) || null;
      if (preT && H.length >= 2 && Math.random() < 0.12 * MX.volley) { go = true; this.awStat('wcPreThrow'); } else preT = null;
    }
    if (!go) return;
    S.waitT = 0;
    const all = [S.stepper].concat(H.filter(m => m !== S.stepper).sort((p, q) => lead(p) - lead(q)));
    let M = all;
    if (preT) M = [H.slice().sort((p, q) => Math.hypot(p.x - preT.x, p.z - preT.z) - Math.hypot(q.x - preT.x, q.z - preT.z))[0]];
    const foeH = this.balls.filter(b => b.holder && b.holder.team !== t).length;
    if (!preT && !forced && this.liveCount(t) > 2 && H.length >= 3 && foeH <= 1 && Math.random() < 0.6) { M = [H.slice().sort((p, q) => Math.abs(q.z) - Math.abs(p.z))[0]]; this.awStat('wcWingSingle'); }   // Bangkok 2026 study #7: with most of the balls, keep possession: one single from the wing
    if (M.length === 1 && (preT || M[0] !== all[0] || M[0] !== S.stepper)) { /* a pre-throw or a wing single stays single */ }
    else if (forced && WC.fmt === 'cloth') M = M.slice(0, Math.max(1, this.wcPlayN.n - this.wcPlayN.throws));   // Cloth: play exactly the n balls called
    else if (Math.random() >= Math.min(0.95, A.volleyP[WC.fmt] * MX.volley)) M = M.slice(0, 1);   // one Foam attempt resets the Burden
    else if (WC.fmt === 'cloth') M = M.slice(0, A.clothFront);   // Cloth: 3 forward at most; the other holders stay back as cover
    // a Burden release, the last two and Cloth's called balls are deep throws on the spot; anything else is a group push up to the release line (TARGETING.md 5.4)
    const few = this.liveCount(t) <= 2, deep = few || !!preT || (forced && WC.fmt === 'cloth'), used = new Set();   // Cloth's n called balls go on the spot, fast (#5); a Foam Burden attack walks up, called 1.5 s early so the ball leaves on the chosen moment
    const rd = A.push[WC.fmt], lead0 = Math.abs(S.stepper.x), walk = deep ? 0 : Math.max(0, lead0 - rd);
    const T = deep ? 6 : Math.round(Math.min(forced ? 90 : 200, Math.max(40, walk / A.pushSpeed * 60))), at = this.frame + T, foam = WC.fmt === 'foam';
    const cap = live.some(m => wcRole(m) === 'CAPTAIN');   // the CAPTAIN calls the release: tight with the captain in, looser without
    const focus = foes.length <= 2 || Math.random() < MX.focus, vid = M.length > 1 && !foam ? ++this.tac2State().vid : 0;   // one-target volleys by team style, always on the last two (T6)
    let focusT = null, youFocus = false;
    for (let i = 0; i < M.length; i++) { const m = M[i];
      let best = null, bs = -1e9;
      if (preT) best = preT;
      else if ((focus || youFocus) && focusT) best = focusT;
      else for (const f of foes) {
        if (!focus && used.has(f) && used.size < foes.length) continue;
        const sc = foes.length <= 2 ? -Math.hypot(f.x - m.x, f.z - m.z) : this.tgtScore(m, f);
        if (sc > bs) { bs = sc; best = f; }
      }
      if (i === 0) { focusT = best; youFocus = foam && best === this.user && !this.simAll; }   // Foam: a volley that starts at the player stays on the player (volleys beat catchers)
      if (i === 0 && M.length === 1 && best === this.user && !this.simAll && all.length > 1) M = all;   // never a lone ball at the player: the whole volley goes, released within 0.2 s
      used.add(best); m.rushCarry = false; this.tgtRemember(m, best);
      const cl = WC.fmt === 'cloth' && !deep, rdi = cl ? A.clothRel[0] + Math.random() * A.clothRel[1] : (foam && !deep ? (i ? 3 + Math.random() * 1.4 : 1 + Math.random()) : rd);   // Cloth: each pusher its own release spot; Foam: the lead releases 1 to 2 m off center, the others from 3 to 4.4 m
      const d = Math.abs(m.x), sp = deep || d <= rdi ? 0 : Math.min(0.9, (d - rdi) / (T / 60) / 3.2);
      const off = cl ? i * A.clothGap[0] + (i ? Math.random() * A.clothGap[1] * i : 0) : (foam ? i * (15 + ((Math.random() * 15) | 0)) : (i ? (cap ? (Math.random() * 6) | 0 : 2 + ((Math.random() * 12) | 0)) : 0));   // Cloth: about 0.5 s between throwers; Foam volleys: 0.25 to 0.5 s between balls
      m.ai.plan = { k: 'sync', s: { at: at + off, target: best, team: t, vid, rd: deep ? d : rdi, sp } }; m.ai.t = 0;
    }
    this.aiDecoys(t, M, at, (MX.focus > 0.7 || MX.volley > 1.2) ? 0.4 : 0.3);   // Gordon 12/6: other holders step up and pump-fake in sync with the real throwers
    this.awStat('wcAttack_' + M.length); S.since = 0; S.stepper = null; S.first = false; S.playAt = 0;
    // the other side, if loaded, answers the attack within about a second
    const O = V[1 - t], nb = this.noBlock; if (O.since && this.frame - O.since > (nb ? 15 : 40) && Math.random() < (nb ? 0.85 : A.counterP[WC.fmt])) O.fireAt = Math.min(O.fireAt, this.frame + (nb ? 12 + Math.random() * 18 : 40 + Math.random() * 30));   // #4: in No-Blocking, loaded teams pre-counter
  },
  wcHold(a, it) {
    // a World Champions holder waits for the team's call: deep in the line (the stepper a little forward), pump-faking now and then
    const P = a.ai.plan;
    if (P && (P.k === 'sync' || P.k === 'pass' || P.k === 'throw' || P.k === 'decoy')) return null;   // the attack (or a called pass) goes through the normal flow
    if (P) a.ai.plan = null;
    { const pm = this.postMove(a, it); if (pm) return pm; }
    if (this.liveCount(a.team) > 2 && this.bigWalk(a, it, 5)) return it;   // a big thrower starts walking up right after the pickup (Gordon 12/6)
    const S = this.wcV && this.wcV[a.team], h = a.ai.wcHome || [a.side * 7, a.z];
    if (a.ai.wcHD == null || a.ai.wcHDf !== WC.fmt) { a.ai.wcHDf = WC.fmt; a.ai.wcHD = WC.fmt === 'cloth' ? WC_AI.clothHold[0] + Math.random() * WC_AI.clothHold[1] : WC_AI.holdDepth[0] + Math.random() * WC_AI.holdDepth[1]; }
    const hd = wcRole(a) === 'BLOCKER' ? 7.5 + (a.ai.wcHD - 4.5) / 3 : Math.min(Math.abs(h[0]), a.ai.wcHD);   // holders live about 2 m in front of the line; the BLOCKER holds deep (7.5 to 8.5 m) and blocks
    let tx = S && S.stepper === a && WC.fmt !== 'cloth' ? a.side * WC_AI.step[WC.fmt] : a.side * Math.min(HX - 0.4, hd), tz = h[1];
    if (WC.fmt === 'foam') {   // Euros 2025: 2 wingers at 5.5 to 6.5 m, the rest deep at 8 to 8.5 m with their blocking balls
      const wings = this.inPlayers(a.team).filter(m => m.held && this.aiPlays(m)).sort((p, q) => Math.abs(p.x) - Math.abs(q.x)).slice(0, 2);
      tx = wings.includes(a) ? a.side * (WC_AI.wing[0] + (a.ai.wcHD - 4.5) / 3 * WC_AI.wing[1]) : h[0];
    }
    if (this.liveCount(a.team) <= 2) tx = h[0];   // the last two hoard at their deep, wide spots
    const d = Math.hypot(tx - a.x, tz - a.z);
    if (d > 0.35) { it.mx = (tx - a.x) / d * 0.45; it.mz = (tz - a.z) / d * 0.45; }   // holders drift at about 1.4 m/s
    if (!a.locked() && this.frame >= (a.ai.wcPump || 0)) {
      const first = !a.ai.wcPump; a.ai.wcPump = this.frame + 60 + ((Math.random() * 90) | 0);
      if (!first && S && S.since && this.frame < S.fireAt - 40 && Math.random() < 0.6) {
        a.set('pump'); this.awStat('wcPump');
        const foes = this.inPlayers(1 - a.team).filter(f => f.oob === 0), f = foes[(Math.random() * foes.length) | 0];
        if (f) { a.yaw = Math.atan2(f.x - a.x, f.z - a.z); if (this.aiPlays(f) && !f.locked() && !f.ai.react && this.viewOf(f, a.x, a.z) === 1 && Math.random() < 0.4 * (f.rt || FB_BASE).aware) { f.ai.react = { fake: true, B: { state: 'flight' }, aware: true, kind: 'dodge', at: (this.wf || 0) + 1, impactF: (this.wf || 0) + 16 }; this.awStat('fakeBaited'); } }
      }
    }
    return it;
  },
  wcCount(n, t) {
    // Burden felt (DESIGN-ASSESSMENT #4, WDBF Foam 15.3.3, the last 5 s counted out loud): a heartbeat each count (existing step samples, pitched
    // down; no new voice) and a thin pulsing vignette on the side of the team with Burden. The existing 3, 2, 1 voice and ticks stay as they are.
    this.root.classList.remove('wc-sq0', 'wc-sq1'); this.root.classList.add('wc-squeeze', 'wc-sq' + t); this.wcSqueeze = true;
    const hb = 0.55 + 0.05 * (5 - n); this.sfx.smp('k_step0', 0.95, hb); this.sfx.smp('k_step1', 0.7, hb * 0.9, 0.17);
    const W = { 5: [0, 0.62], 4: [0.67, 0.48], 3: [1.17, 0.6], 2: [1.80, 0.75], 1: [2.59, 0.62] }[n];
    this.wcVoiced = !!(W && this.sfx.smpAt('wc_burden_count', 1, W[0], W[1], this.sfx.vBus));
    if (WC.fmt === 'foam') this.wcxBurden(n, t);   // Foam Burden: the ring is the count (no pill, no disc); the voice, ticks and haptics stay
    if (n <= 3) { this.ctlCountdown(n, t); this.wcVoiced = false; return; } if (this.wcxRingOn) { this.sfx.tick(); this.qaLog('cd', { n, team: t }); return; } this.ctlCountdown(0); const el = this.$.cd; if (!el) return; this.root.classList.add('cd-on'); el.className = 'fbg-cd t' + t + (t === 0 ? ' mine' : ' theirs'); el.hidden = false; this.$.cdN.textContent = String(n); this.$.cdT.textContent = t === 0 ? 'THROW IT!' : 'THEY MUST THROW'; void el.offsetWidth; el.classList.add('go'); this.sfx.tick(); this.qaLog('cd', { n, team: t }); },
  wcBurdenViolation(t) {
    // Foam 15.4: play stops, the team with Burden forfeits every ball in its control, everyone lines up on the back line, restart with no Opening Rush
    this.wcxBurdenEnd(true); this.popCenter('BURDEN: VIOLATION', 'big red', 0.36); this.sfx.buzz(); this.sfx.ooh(); if (!this.rm) this.shakeScreen(3, 8);
    const k = this.balls.filter(b => b.holder && b.holder.team === t).length;
    this.qaLog('violation', { team: t, balls: k });
    this.wcRestart('burden', t);
    this.ref(k ? k + (k > 1 ? ' balls go' : ' ball goes') + ' to ' + (t === 0 ? this.opp.short : WC.home.name) + '. Back line, no rush.' : 'Back line, no rush.');
    this.wcTeach('violation', 'BURDEN VIOLATION', 'Play stops, the balls in their hands go over, and both teams restart from the back line.');
  },
  wcRestart(kind, t) {
    // the back-line restart: every live player on the back line, balls placed per the rule, start signal, all balls live, no Opening Rush (Foam 15.4.3 to 15.4.4, 7.6.5.1)
    for (const b of this.balls) this.settleBall(b);
    const drop = (b, team, i, n) => { if (b.holder) this.unhold(b); Object.assign(b, { state: 'loose', live: false, cleared: true, thrower: null, team: -1, rushTeam: -1, x: (team === 0 ? -1 : 1) * (HX - 1.7), z: (i - (n - 1) / 2) * 1.6, h: 0.22, vx: 0, vz: 0, vh: 0, pop: null, land: null, pending: null }); };
    if (kind === 'reset') {
      // Cloth 9.9.4: a ball not in control inside the neutral zone stays put (one in the air comes down where it is); 9.10.3: the rest are each team's to gather
      const nzw = WC.R.neutral - 0.05, k = [0, 0];
      for (const b of this.balls) {
        if (b.state === 'held') continue;
        if (Math.abs(b.x) < nzw && Math.abs(b.z) < HZ) { Object.assign(b, { state: 'loose', live: false, cleared: true, thrower: null, team: -1, rushTeam: -1, h: BALL_R, vx: 0, vz: 0, vh: 0, pop: null, land: null, pending: null, restF: 0 }); continue; }
        const tm = b.x < 0 ? 0 : 1; drop(b, tm, k[tm]++, 5);
      }
    }
    else if (kind === 'burden') this.balls.filter(b => b.holder && b.holder.team === t).forEach((b, i, A) => drop(b, 1 - t, i, A.length));
    else this.balls.forEach((b, i) => drop(b, i % 2, i >> 1, Math.ceil(this.balls.length / 2)));   // half expiry: three balls per side
    for (const b of this.balls) if (b.state === 'flight') drop(b, b.x < 0 ? 0 : 1, 0, 1);
    for (const tm of [0, 1]) {
      const ps = this.lineSlots(this.inPlayers(tm), tm);
      ps.forEach((a, i) => { a.x = a.side * (kind === 'reset' ? HX - 0.2 : HX - 0.45); a.onBack = kind === 'reset'; a.z = -HZ + 0.6 + i * ((2 * HZ - 1.2) / Math.max(1, ps.length - 1)); a.vx = a.vz = a.vh = 0; a.h = 0; a.oob = 0; a.ai.plan = null; a.ai.react = null; a.ai.claimBall = null; a.pendingOut = null; if (!a.locked() || a.state === 'stagger') a.set('idle'); a.yaw = a.team === 0 ? 100 * DEG : -100 * DEG; });
    }
    this.ctlTeam = -1; this.ctlT = 0; this.wcPlayN = null; this.$.ctl.hidden = true; this.ctlCountdown(0);
    this.phase = 'lineup'; this.lineT = 30; this.wcResume = kind;
  },
  wcPlayNOut(t) {
    // Cloth 18.7: players who failed to make an attempt are called out, holders first, no more than the attempts missed
    const P = this.wcPlayN, miss = Math.max(0, P.n - P.throws);
    // TWO BALLS: a two-ball holder who made no attempt is one player out for both unthrown balls (18.7 (1)); 18.7 (2) outs cover only the rest
    const pool = []; let left = miss;
    for (const a of this.inPlayers(t).filter(a => !(a.wcThrew > 0 && this.frame - a.wcThrew < 600)).sort((a, b) => (b.held ? 1 : 0) - (a.held ? 1 : 0))) { if (left <= 0) break; pool.push(a); left -= a.held2 ? 2 : 1; }
    this.popCenter('PLAY ' + P.n + ': ' + pool.length + ' OUT', 'big red', 0.36); this.sfx.buzz(); if (pool.length) { this.sfx.groan(0.7); if (!this.rm) this.shakeScreen(3, 8); } this.qaLog('playnOut', { team: t, out: pool.length });
    for (const a of pool) this.eliminate(a, 'playn');
    this.ctlTeam = -1; this.ctlT = 0; this.wcPlayN = null; this.$.ctl.hidden = true; this.ctlCountdown(0);
  },
  wcPlaceRush() {
    // Foam 11.1.1: three designated balls each, on each team's right. Cloth 13.5/13.6: the two leftmost balls each, the center ball open to both.
    this.lastCtl = 0;
    if (WC.fmt === 'foam') { this.placeRushBalls(0); this.lastCtl = 0; return; }
    const zs = [[-3.0, 0], [-1.5, 0], [0, -2], [1.5, 1], [3.0, 1]];
    this.balls.forEach((b, i) => { this.resetBall(b); b.z = zs[i][0]; b.rushTeam = zs[i][1]; });
  },
  wcBrief() {
    WCF.hide(true);   // wc-facts: removed outright (not faded) before the rules brief, lineup and play, on every path
    const S = this.wcS, R = WC.R, touch = this.root.classList.contains('has-touch');
    this.phase = 'brief'; this.briefT = 0; this.briefGo = false;
    if (S.setNo > 1 && !S.final && !S.tb) this.sfx.vo('vo_next', 1);
    const title = S.tb ? 'TIE-BREAKING SET' : (S.final ? 'FINAL SET: 90 S' : 'SET ' + S.setNo);
    const foam = WC.fmt === 'foam';
    const rules = foam
      ? [['rush', 'Opening Rush', 'on GO, grab the 3 balls on your right'], ['line', '3 m activation', 'carry a rushed ball behind your activation line before you throw'], ['catch', 'Catch = back in', 'the thrower is out and your next teammate returns'],
        ['clock', '10 s Burden', 'the team with more balls (or more players) must throw in 10 s. The last 5 are counted. Miss it and your held balls go over'], ['head', 'Set = 1 point', '3 minutes, then No-Blocking: a ball in your hands no longer saves you'], ['back', 'Teammate save', 'catch a ball deflected off a teammate before the floor and they stay in']]
      : [['rush', 'Opening Rush', 'on GO, grab the 2 balls on your left, and race for the center ball'], ['line', '5.5 m attack line', 'carry a rushed ball behind it before it counts. The blue middle is the neutral zone: anyone can go there, just never touch its far line'], ['catch', 'Catch = back in', 'the thrower is out and your next teammate returns'],
        ['clock', 'Advantage 5 + 5', 'hold most of the balls for 5 s and the ref calls "play n balls": throw them in 5 s or players go out'], ['head', 'Set = 2 points', 'or most players left when the 3 minutes run out. Equal is a draw, 1 point each'], ['back', '90 s final set', 'a set that ends with under 2 minutes left brings the final set; the clock stops']];
    const spot = S.tb ? (foam ? 'Tie-breaking set: 3 minutes, then No-Blocking. First team to win the set wins the match.' : 'Tie-breaking set: 3 minutes, then sudden death. The first team to get an out wins.')
      : S.final ? 'Final set: 90 seconds and the match clock stops. Most points after it wins.'
      : this.noBlock ? 'This set starts in No-Blocking: the half ended inside 5 seconds.'
      : (S.setNo === 1 ? (foam ? 'WDBF Foam 2026. Six on court. A won set is 1 point; most points when time runs out wins.' : 'WDBF Cloth 2026. Six on court. A won set is 2 points, a drawn set 1 each.') : `Score: ${WC.home.name} ${this.points[0]}, ${this.opp.short} ${this.points[1]}.`);
    const compact = S.setNo > 1 && !S.tb && !S.final, shown = compact ? [rules[(S.setNo - 2) % rules.length]] : rules;   // v2 (critique L1): set 2 on, one rule at a time
    const ctl = touch ? 'Left pad moves (flick to dash). <b>THROW</b>, <b>CATCH</b> (hold to duck), <b>JUMP</b>, <b>PASS</b>.' : '<span class="fbg-kbd">WASD</span> move, double-tap to dash. <span class="fbg-kbd">J</span> throw, <span class="fbg-kbd">K</span> catch or block (hold to duck), <span class="fbg-kbd">L</span> jump, <span class="fbg-kbd">Shift</span> pass, <span class="fbg-kbd">Q</span> switch.';
    this.$.vs.innerHTML = `<div class="fbg-rps fbg-brief fbg-wc-brief" role="dialog" aria-label="${title} rules"><h3>${title} <small>${esc(WC_DIVS[WC.div].name)}</small></h3>
      <p class="fbg-bwho">${esc(spot)}</p>
      <ul class="fbg-rules${compact ? ' one' : ''}">${shown.map(r => `<li>${ruleIcon(r[0])}<b>${r[1]}</b><span>${r[2]}</span></li>`).join('')}</ul>
      ${compact ? '' : `<p class="fbg-bctl">${ctl}</p>`}
      <button type="button" class="fbg-btn fbg-bgo">READY <small>${touch ? 'tap' : 'Enter'}</small></button><i class="fbg-btime"></i></div>`;
    this.$.vs.hidden = false; this.$.vs.classList.add('live');
    const go = this.$.vs.querySelector('.fbg-bgo'); go.addEventListener('click', () => { this.briefGo = true; });
    try { go.focus({ preventScroll: true }); } catch (e) { }
  },
  wcAfterBrief() {
    WCF.hide(true);
    this.$.vs.hidden = true; this.wcPlaceRush(); this.rpsWinner = 0;
    if (this.ftueOn() && this.wcS && this.wcS.setNo > 1) this.ftueCheer('SET ' + this.wcS.setNo + ": YOU'VE GOT THIS", 'Same moves: grab, throw, catch');
    this.phase = 'lineup'; this.lineT = 0;
    this.popCenter('LINE UP', 'big', 0.45, 0.75); this.sfx.vo('vo_ready', 2);
    this.ref(WC.fmt === 'foam' ? 'Opening Rush: 3 balls each, on your right' : 'Opening Rush: 2 on your left, the center ball is open');
    this.showLanes(true);
  },
  wcNoBlockHit(f, B) { this.pop(f, 'NO-BLOCKING', 'small red'); this.awStat('noBlockHit'); return this.applyHit(f, B); },
  wcShowVS() {
    // the walkout card: Team USA and the nation, each player as a number and a game role (no names), and the true line about the nation
    const t0 = this.teams[0], t1 = this.teams[1], n = this.wcMatch, D = this.wcD(), nid = this.opp.wk && this.opp.wk.nid, me = ME();
    const role = (a) => a.def && a.def.role ? `<em>${esc(a.def.role)}</em>` : '';
    this.$.vs.innerHTML = `<div class="fbg-vsp l"><small>${esc(D.name)}</small><h3>${esc(WC_NAT[me].name)}</h3><p class="fbg-vswho">${esc(wcLine(me, WC.div, true))}</p><ul class="two">${t0.map(a => `<li${a === this.user ? ' class="me"' : ''}><span>#${a.num}</span>${role(a)}</li>`).join('')}</ul></div>
      <div class="fbg-vsp r${n && n.stage === 'gold' ? ' gold' : ''}"><small>${esc(n ? n.label : 'BANGKOK 2026')}</small><h3>${esc(this.opp.name)}</h3><p class="fbg-vswho">${esc(nid ? wcLine(nid, WC.div, n && n.stage === 'pool') : '')}</p><ul class="two">${t1.map(a => `<li>${role(a)}<span>#${a.num}</span></li>`).join('')}</ul></div><div class="fbg-vsx">VS</div>`;
    this.$.vs.hidden = false;
    if (this.wcFactIntro) { this.wcFactIntro = false; if (!this.ftueOn()) WCF.show(this, 'intro'); }   /* wc-ftue: the very first walkout goes straight to play */   // wc-facts: the fun fact rides the walkout, docked under the VS card
    if (n && n.stage === 'gold') setTimeout(() => { if (this.phase === 'intro') { this.popBrush('GOLD MEDAL MATCH', D.holder === me ? 'DEFEND THE TITLE' : 'THE DEFENDING CHAMPIONS', 'gold', 0.3, 1.6); this.sfx.roar(0.8); } }, 700);
  },
  // ---------------------------------------------------------------- results and the gold medal moment
  wcFact(where, id) { return WCF.show(this, where || 'board', id); },   // wc-facts QA hook: FBGame._game().wcFact('board', 'ban-03')
  wcFactHide() { WCF.hide(true); },
  wcQAFlag(id, w = 132, h = 88) { const c = document.createElement('canvas'); c.width = w; c.height = h; wcFlagPaint(c.getContext('2d'), WC_NAT[id] || WCF_FULL[id] ? id : null, w, h); return c.toDataURL(); },   // QA: one painted flag
  wcQAClash() { const u = [wcKit('usa', 'home'), wcKit('usa', 'playoff')]; return Object.keys(WC_NAT).filter(id => id !== 'usa').map(id => { const h = wcKit(id); return { id, base: h.base, vsHome: +contrast(h.base, u[0].base).toFixed(2), vsPlayoff: +contrast(h.base, u[1].base).toFixed(2), awayPool: wcClash(h, u[0]), awayKO: wcClash(h, u[1]) }; }); },
  wcShowResults() {
    const r = this.result, s = this.stats, T = this.wcT, n = this.wcNext(T), D = this.wcD();
    this.sfx.music('music_menu');
    if (T && T.done && T.done.medal && !this.wcCeremonyDone) { this.wcCeremonyDone = true; return this.wcCeremony(T.done.medal); }
    const head = r.draw ? 'A <em>DRAW</em>' : (r.win ? esc(WC.home.name) + ' <em>WINS</em>' : 'NICE <em>TRY</em>');
    const nextLine = T && T.done ? T.done.why : (n ? `Next: ${n.label.toLowerCase().replace(/^\w/, c => c.toUpperCase())} against ${WC_NAT[n.opp].name}.` : '');
    if (r.win && !(T && T.done)) setTimeout(() => { if (this.phase === 'result') this.sfx.vo('wc_win', 3); }, 900);
    this.$.card.innerHTML = `<h2>${head}</h2><p>${esc(r.msg)}</p>${nextLine ? `<p class="fbg-wk-res">${esc(nextLine)}</p>` : ''}
      <div class="fbg-wc-catchline"><b>${s.catches}</b><span>${s.catches === 1 ? 'catch' : 'catches'}</span><b>${s.backIn}</b><span>${s.backIn === 1 ? 'teammate' : 'teammates'} back in</span></div>
      <div class="fbg-resgrid"><div class="fbg-res"><div><b>${this.points[0]} to ${this.points[1]}</b><span>${WC.fmt === 'cloth' ? 'Points' : 'Sets'}</span></div><div><b>${s.kos}</b><span>Outs you made</span></div>
      <div><b>${s.saves || 0}</b><span>Saves</span></div><div><b>${this.score.toLocaleString()}</b><span>Score</span></div></div></div>
      <p style="color:var(--fbg-ash)">${esc(D.name)}, WDBF 2026 rules. Honor system, always.</p>
      <div class="fbg-row"><button class="fbg-btn fbg-go" type="button">${T && T.done ? 'SEE THE TOURNAMENT' : 'CONTINUE'}</button>${this.full ? '<button class="fbg-btn ghost" type="button" data-d="full">Back to the page</button>' : ''}</div>`;
    this.$.card.querySelector('.fbg-go').addEventListener('click', () => { this.wcMatch = null; this.wcShowBoard(); });
    this.$.ov.hidden = false;
    const b = this.$.card.querySelector('.fbg-go'); if (b) b.focus({ preventScroll: true });
  },
  wcCeremony(medal) {
    // the medal moment: anticipation (a hush and a drum of light), the reveal (medal drops and swings), then the roar and confetti in the kit colors
    const T = this.wcT, D = this.wcD(T), gold = medal === 'gold', me = T.nat, MN = WC_NAT[me];
    const goldNat = gold ? me : D.gold, silverNat = gold ? D.gold : (medal === 'silver' ? me : D.gold), bronzeNat = medal === 'bronze' ? me : (T.ko.bronze || T.ko.sf);
    this.wcCer3D(medal);
    const pod = (id, cls, h) => `<div class="fbg-wc-pod ${cls}${id === me ? ' us' : ''}" style="--h:${h}"><span class="fbg-wk-cr">${wcTeam(id, T.div).crest}</span><b>${esc(WC_NAT[id].short)}</b><i></i></div>`;
    const title = gold ? 'WORLD <em>CHAMPIONS</em>' : (medal === 'silver' ? 'SILVER <em>MEDALISTS</em>' : 'BRONZE <em>MEDALISTS</em>');
    const head = gold ? this.wcxGoldCardHTML(D.name, me) : `<div class="fbg-wc-rays" aria-hidden="true"></div>
      <div class="fbg-wc-mwrap">${wcMedalSVG(medal, me)}</div>
      <h2>${title}</h2><p class="fbg-wc-sub">${esc(wcTeamName(me))} · ${esc(D.name)} · BANGKOK 2026</p>`;   // gold: the GOLD-MEDAL reveal card (wc-anim)
    this.$.card.innerHTML = `<div class="fbg-wc-cer ${medal}${gold ? ' wcx-has-gc' : ''}" role="dialog" aria-label="${medal} medal" style="--wc-lights:url('${this.base}assets/art/wc/arena-lights.jpg')">
      ${head}
      <div class="fbg-wc-podium">${pod(silverNat, 's', 0.68)}${pod(goldNat, 'g', 1)}${pod(bronzeNat, 'b', 0.49)}</div>
      <p class="fbg-wc-catchline"><b>${T.me.reduce((a, r) => a + (r.c || 0), 0)}</b><span>catches</span><b>${T.me.reduce((a, r) => a + (r.b || 0), 0)}</b><span>teammates back in</span></p>
      ${gold ? `<p class="fbg-wc-yours">Your World Champions, ${esc(wcNice(me))}!</p>` : ''}<p class="fbg-wc-note">${esc(T.done.why)} Catches win games. Good luck in Bangkok, ${esc(wcNice(me))}, December 7 to 12. From FINAL BOSS, with love.</p>
      <div class="fbg-row"><button class="fbg-btn fbg-go" type="button">SEE THE TOURNAMENT</button></div></div>`;
    this.$.ov.hidden = false; this.$.card.classList.add('is-cer');
    this.sfx.music(null);
    // the court celebrates under the card: team bursts in the kit colors and a big crowd roar
    const cols = me === 'usa' ? ['#B31942', '#FFFFFF', '#0A3161', '#ffc93c'] : MN.colors.slice(0, 3).concat(['#ffc93c']);
    const pop = (k) => { if (this.dead || this.phase !== 'result') return; for (const a of this.teams[0]) if (a.active) this.burst(a.x, 2.2, a.z, cols[(k + a.num.length) % cols.length], this.rm ? 6 : 18); };
    if (gold) setTimeout(() => this.sfx.smp('wc_gold_fanfare', 0.9), 350);   // assets-v2 brass and timpani, under the medal drop
    setTimeout(() => { this.sfx.roar(1); this.sfx.vo(gold ? 'wc_champ' : 'vo_handup', 5); pop(0); }, 900);
    if (!this.rm) { setTimeout(() => pop(1), 1500); setTimeout(() => { this.sfx.chant(); pop(2); }, 2300); }
    this.wcCheerT = 600;
    const b = this.$.card.querySelector('.fbg-go'); b.addEventListener('click', () => { if (this.wcCerStop) this.wcCerStop(); this.$.card.classList.remove('is-cer'); this.wcMatch = null; this.wcCeremonyDone = false; this.wcShowBoard(); });
    try { b.focus({ preventScroll: true }); } catch (e) { }
    this.qaLog('ceremony', { medal });
  },
  wcShowHistory() {
    // PAST CHAMPIONS: every World Championships with its host city and golds, then the history cards (all from WDBF's own history page)
    const ed = WC_HIST.map(([y, city, g], i) => `<li${g ? '' : ' class="now"'}><b>${y}</b><span>${esc(city)}${y === 2026 ? ' · Union Hall, Dec 7 to 12' : ''}</span><small>${g ? g.map(([d, w]) => `${esc(d)}: <i>${esc(w)}</i>`).join(' · ') : 'This year. Pick a division and play it.'}</small></li>`).join('');
    const cards = WC_HIST_CARDS.map(([h, t]) => `<div class="fbg-wc-hcard"><b>${esc(h)}</b><span>${esc(t)}</span></div>`).join('');
    this.$.card.innerHTML = `<div class="fbg-wk fbg-wc fbg-wc-hist"><header class="fbg-wk-h"><h2>PAST <em>CHAMPIONS</em></h2><p>Eleven World Championships, 2012 to 2026 (none in 2020 or 2021). Golds per division. Source: World Dodgeball Federation.</p></header>
      <ol class="fbg-wc-ed">${ed}</ol><div class="fbg-wc-hcards">${cards}</div>
      <div class="fbg-row fbg-wk-row"><button class="fbg-btn fbg-wc-histback" type="button">Back to divisions</button></div></div>`;
    this.$.card.querySelector('.fbg-wc-histback').addEventListener('click', () => { this.sfx.ui('back'); this.wcShowBoard(true); });
    try { this.$.card.querySelector('.fbg-wc-histback').focus({ preventScroll: true }); } catch (e) { }
  },
  wcCer3D(medal) {
    // assets-v2 GLBs, fetched now (World Champions only). Steps heights .68 / 1 / .49 match the GLB podium tops, so the nation labels sit on them.
    if (this.wcCerStop) this.wcCerStop();
    const base = this.base + 'assets/wc/', t0 = performance.now(), rm = this.rm, stages = [];
    let raf = 0, live = true;
    const stop = () => { live = false; cancelAnimationFrame(raf); for (const st of stages) try { st.dispose(); } catch (e) { } stages.length = 0; if (this.wcCerStop === stop) this.wcCerStop = null; };
    this.wcCerStop = stop;
    Promise.all([medal === 'gold' ? null : wcGLB(base + 'medal_' + medal + '.glb'), wcGLB(base + 'podium.glb')])   // gold: the reveal card draws its own medal (wc-anim)
      .then(([medalSrc, podSrc]) => {
      if (!live || this.dead) return;
      const card = this.$.card.querySelector('.fbg-wc-cer'); if (!card) return stop();
      const mw = card.querySelector('.fbg-wc-mwrap'), pw = card.querySelector('.fbg-wc-podium');
      // medal: pivot at the top of the ribbon, drops in at 0.35 s, then a damped swing and a slow turn to catch the light
      const mc = document.createElement('canvas'); mc.className = 'fbg-wc-m3d'; if (mw && medalSrc) mw.appendChild(mc);
      const M = mw && medalSrc ? wcStage(mc) : null; if (M) stages.push(M);
      const pivot = new THREE.Group(), medalObj = M ? medalSrc.clone() : new THREE.Group(); medalObj.position.y = -3.4; pivot.add(medalObj); pivot.position.y = 3.0; if (M) M.scene.add(pivot);
      const mcam = new THREE.PerspectiveCamera(30, 0.72, 0.1, 100); mcam.position.set(0, 1.0, 12.5); mcam.lookAt(0, 1.0, 0);
      // podium: orthographic, framed so the three steps fill the row exactly; it rises at 1.7 s like the CSS steps it replaces
      const pc = document.createElement('canvas'); pc.className = 'fbg-wc-p3d'; pw.insertBefore(pc, pw.firstChild);
      const Pz = wcStage(pc); stages.push(Pz);
      const podObj = podSrc.clone(); const rise = new THREE.Group(); rise.add(podObj); Pz.scene.add(rise);
      const pcam = new THREE.OrthographicCamera(-2.4, 2.4, 1, 0, 0.1, 50); pcam.position.set(0, 0.25, 10); pcam.lookAt(0, 0.25, 0);
      const fit = () => {
        if (M) { const mwW = mw.clientWidth, mwH = mw.clientHeight, mW = Math.max(60, Math.min(mwW, Math.round(mwH * 0.72)));
        M.r.setSize(mW, mwH, false); mc.style.width = mW + 'px'; mc.style.height = mwH + 'px'; mcam.aspect = mW / mwH; mcam.updateProjectionMatrix(); }
        const W = pw.clientWidth, H = pw.clientHeight, gi = pw.querySelector('.fbg-wc-pod.g i'), K = gi ? gi.offsetHeight : H * 0.6;
        Pz.r.setSize(W, H, false); const u = W / 4.8; pcam.left = -2.4; pcam.right = 2.4; pcam.top = H / u; pcam.bottom = 0; pcam.position.y = 0; pcam.lookAt(0, 0, 0); pcam.updateProjectionMatrix();
        rise.userData.ys = (K / u) / 1.58;   // the gold step top (1.58 in the GLB) lands at the height of the gold label's step
      };
      fit(); card.classList.add('wc-3d');
      const loop = () => {
        if (!live || !card.isConnected || this.dead) return stop();
        const t = (performance.now() - t0) / 1000;
        const drop = rm ? 1 : Math.min(1, Math.max(0, (t - 0.35) / 0.55)), e = 1 - Math.pow(1 - drop, 3);
        pivot.position.y = 3.0 + (1 - e) * 7; const sw = rm ? 0 : Math.max(0, t - 0.9);
        pivot.rotation.z = 0.32 * Math.exp(-sw / 2.2) * Math.sin(sw * 2.6); medalObj.rotation.y = rm ? 0.25 : 0.35 * Math.sin(t * 0.8);
        const rs = rm ? 1 : Math.min(1, Math.max(0, (t - 1.7) / 0.5)), re = rs < 1 ? 1 - Math.pow(1 - rs, 3) * (1 - 0.15 * Math.sin(rs * Math.PI)) : 1;
        rise.scale.y = Math.max(0.001, re * (rise.userData.ys || 1));
        if (M) M.r.render(M.scene, mcam); Pz.r.render(Pz.scene, pcam);
        raf = requestAnimationFrame(loop);
      };
      this.qaLog('cer3d', { medal }); raf = requestAnimationFrame(loop);
    }).catch(() => stop());   // the SVG medal and the CSS steps stay
  },
});

// ================================================================ World Champions UI animations, native (wc-anim, 12/6)
// Gordon skipped Rive (the free plan watermarks the .riv), so the four designs in worlds-boss-rush-20261205/rive-src are rebuilt here in CSS and SVG,
// with the same look and timing: the CATCH-BACK burst (1.4 s), the BURDEN ring (the last 5 s of Foam Burden, driven by the game's own count), the
// OPENING RUSH sting (1.9 s) and the GOLD-MEDAL reveal card (1.6 s, then an idle shimmer). In play each overlay sits in the band between the HUD and
// the far court line and scales to fit it, so the court and the players stay clear. Reduced motion gets plain fades. Sin City never calls these.
function wcxStar(n, r0, r1, cx = 50, cy = 50) {
  let d = '';
  for (let i = 0; i < n * 2; i++) { const a = Math.PI * i / n - Math.PI / 2, r = i % 2 ? r1 : r0; d += (i ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(1) + ' ' + (cy + r * Math.sin(a)).toFixed(1); }
  return d + 'Z';
}
// text fit for the bold expanded face (about 0.74 em a character): the base size, or smaller so the line fits the width
function wcxFit(s, w, base) { return Math.min(base, w / (Math.max(1, s.length) * 0.74)).toFixed(1); }
Object.assign(Game.prototype, {
  wcxLayout() {
    // the free band above the court: from under the HUD's middle block down to the chest height of a player on the far back line (stage pixels),
    // so no player stands under an overlay. A short band (landscape phone) gets the row layout, a tall one (portrait) the stacked layout.
    const rr = this.$.stage.getBoundingClientRect(), mid = this.root.querySelector('.fbg-mid');
    const mb = mid ? mid.getBoundingClientRect().bottom - rr.top : this.H * 0.12;
    // the court's highest point on screen, from all four corners: Game looks across the court (the far side line is on top), Broadcast looks
    // down its length (an end line is on top); wc19 measured only the -HZ side line, which is mid-screen in Broadcast
    let far = 1e9; for (const sx of [-1, 1]) for (const sz of [-1, 1]) far = Math.min(far, this.toScreen(sx * HX, 0, sz * HZ).y - 14, this.toScreen(sx * (HX - 0.6), 1.1, sz * (HZ - 0.6)).y - 8);
    const top = Math.max(4, mb - 4), bot = Math.max(top + 44, far);
    return { top, h: bot - top, cy: (top + bot) / 2, row: bot - top < 124 && this.W > 560 };
  },
  wcxPlace(el, L, w, h, bleed = 0) {
    // bleed: how far the overlay's spinning stars and exit pop reach past its box (they must stay in the band too)
    // landscape (row): smaller and no wider than 72% of the stage, so the sting and the burst stay in the band above the far court line (wc16)
    const s = Math.max(0.5, Math.min(L.row ? 0.8 : 1.15, L.h / (h + bleed), (this.W - 16) / w, L.row ? this.W * 0.72 / w : 9));
    el.style.cssText = `width:${w}px;height:${h}px;left:${(this.W / 2).toFixed(1)}px;top:${L.cy.toFixed(1)}px;transform:translate(-50%,-50%) scale(${s.toFixed(3)})`;
  },
  wcxClaim(ms, label) {
    // take the one-banner slot through the banners' own gate (so the World Champions banner rules still apply), then hold it for this overlay
    this.wcBrushTake(ms / 1000); this._wcBrushUntil = performance.now() + ms;
    if (this._brush && this._brush.isConnected) { const o = this._brush; o.classList.add('out'); setTimeout(() => o.remove(), 170); }
  },
  // 1. CATCH-BACK burst: Team USA's catch brings #N back in
  wcxCatchBack(num, chain) {
    if (!WC.on || this.dead || !this.$.world) return;
    this.wcxClaim(1150, 'CATCH!');
    if (this._wcxCB) this._wcxCB.remove();
    const L = this.wcxLayout(), el = document.createElement('div');
    el.className = 'wcx wcx-cb ' + (L.row ? 'row' : 'col'); el.setAttribute('aria-hidden', 'true');
    const st = (c, n, k) => `<i class="wcx-st ${c}"><svg viewBox="0 0 100 100"><path d="${wcxStar(n, 50, 50 * k)}"/></svg></i>`;
    el.innerHTML = `<div class="wcx-in">${st('g', 16, 0.55)}${st('r', 12, 0.62)}<i class="wcx-ring"></i>
      <div class="wcx-pg"><div class="wcx-pl"><b>CATCH!</b>${chain >= 2 ? `<em>CHAIN x${chain}</em>` : ''}</div><div class="wcx-tag">#${esc(String(num))} IS BACK IN</div></div></div>`;
    this.wcxPlace(el, L, L.row ? 470 : 300, L.row ? 72 : 180, L.row ? 28 : 110);
    this.$.world.appendChild(el); this._wcxCB = el;
    setTimeout(() => { el.remove(); if (this._wcxCB === el) this._wcxCB = null; }, 1450);
    this.say('Catch! Number ' + num + ' is back in.'); this.qaLog('wcx', { k: 'catchBack', num });
  },
  // 2. BURDEN ring: shown for the last 5 s of Foam Burden (WDBF Foam 15.3.3), in place of the Burden pill and the big countdown disc
  wcxBurden(n, t) {
    if (!WC.on || !this.$.world) return;
    let el = this._wcxBD;
    if (!this.wcxRingOn || !el || !el.isConnected) {
      if (el) el.remove(); clearTimeout(this._wcxBDT);
      const L = this.wcxLayout(), who = t === 0 ? 'THROW IT!' : (this.opp.short || 'THEY') + ' MUST THROW';
      el = document.createElement('div'); el.className = 'wcx wcx-bd t' + t + ' ' + (L.row ? 'row' : 'col'); el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `<div class="wcx-in"><div class="wcx-rg"><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="41.2"/><circle class="arc" cx="50" cy="50" r="41.2" pathLength="100" stroke-dasharray="100 100"/></svg>
        <div class="wcx-disc">${L.row ? '' : '<span class="wcx-bl">BURDEN</span>'}<b class="wcx-dg">5</b></div></div>
        <div class="wcx-who">${L.row ? `<small>${t === 0 ? esc(WC.home.name) : esc(this.opp.short || '')} BURDEN</small>` : ''}<span style="font-size:${wcxFit(who, L.row ? 140 : 160, L.row ? 16 : 14)}px">${esc(who)}</span></div></div>`;
      this.wcxPlace(el, L, L.row ? 220 : 170, L.row ? 64 : 150);
      this.$.world.appendChild(el); this._wcxBD = el; this._wcxArc = el.querySelector('.arc'); this.wcxRingOn = true;
      this.root.classList.add('cd-on');   // the Burden pill hides and tips hold off, as for the countdown disc
    }
    el.classList.toggle('hot', n <= 2); el.classList.toggle('last', n <= 1);
    const dg = el.querySelector('.wcx-dg'); dg.textContent = String(n); dg.className = 'wcx-dg'; void dg.offsetWidth; dg.className = 'wcx-dg pop' + (n <= 1 ? ' p3' : n <= 2 ? ' p2' : '');
    this.qaLog('wcx', { k: 'burden', n, team: t });
  },
  wcxBurdenArc(f) { if (this.wcxRingOn && this._wcxArc) this._wcxArc.style.strokeDasharray = (Math.max(0, Math.min(1, f)) * 100).toFixed(2) + ' 100'; },
  wcxBurdenEnd(expired) {
    const el = this._wcxBD; if (!this.wcxRingOn) return;
    this.wcxRingOn = false; this.root.classList.remove('cd-on'); if (!el) return;
    if (expired) { el.classList.add('hot', 'last', 'bang'); const dg = el.querySelector('.wcx-dg'); dg.textContent = '!'; dg.className = 'wcx-dg'; if (this._wcxArc) this._wcxArc.style.strokeDasharray = '0 100'; }
    el.classList.add('out'); clearTimeout(this._wcxBDT);
    this._wcxBDT = setTimeout(() => { el.remove(); if (this._wcxBD === el) { this._wcxBD = null; this._wcxArc = null; } }, expired ? 720 : 280);
    this.qaLog('wcx', { k: 'burdenEnd', expired: !!expired });
  },
  // 3. OPENING RUSH sting: Foam 6 balls ("3 BALLS EACH · ON YOUR RIGHT"), Cloth 5 ("5 BALLS · CROSS THE ATTACK LINE")
  wcxRush(sub, nb) {
    if (!WC.on || this.dead || !this.$.world) return;
    this.wcxClaim(1750, 'OPENING RUSH!');
    if (this._wcxRS) this._wcxRS.remove();
    const L = this.wcxLayout(), el = document.createElement('div'), n = WC.fmt === 'cloth' ? 5 : 6;
    el.className = 'wcx wcx-rush ' + (L.row ? 'row' : 'col') + (nb ? ' nb' : ''); el.setAttribute('aria-hidden', 'true');
    let balls = ''; for (let i = 0; i < n; i++) balls += `<i class="b" style="--i:${i};--f:${((i - (n - 1) / 2) / ((n - 1) / 2)).toFixed(3)}"></i>`;
    el.innerHTML = `<div class="wcx-in"><i class="wcx-sl r"></i><i class="wcx-sl t"></i><b class="wcx-ti">OPENING RUSH!</b>
      <div class="wcx-balls"><i class="ln"></i>${balls}</div><div class="wcx-sub"><span style="font-size:${wcxFit(sub, L.row ? 296 : 330, 16)}px">${esc(sub)}</span></div></div>`;
    this.wcxPlace(el, L, L.row ? 700 : 440, L.row ? 64 : 196);
    this.$.world.appendChild(el); this._wcxRS = el;
    setTimeout(() => { el.remove(); if (this._wcxRS === el) this._wcxRS = null; }, 1950);
    this.say('Opening rush. ' + sub.replace(/ · /g, ', ')); this.qaLog('wcx', { k: 'rush', balls: n });
  },
  // 4. GOLD-MEDAL reveal card for the ceremony (360 x 480 Rive artboard, card 340 x 460; every size below is in card units, --u = 1/340 of its width)
  wcxGoldCardHTML(divName, nat) {
    nat = nat || ME(); const team = wcTeamName(nat), det = divName + ' · BANGKOK 2026', F = WC_NAT[nat].colors, sc = nat === 'usa' ? ['#0A2240', '#B31942'] : [F[0], F[2].toUpperCase() === '#FFFFFF' ? F[3] : F[2]];
    const strap = (a, c) => `<g transform="translate(${a * 30} -150) rotate(${a * 19.5})"><rect x="-20" y="-75" width="14" height="150" fill="${c[0]}"/><rect x="-6" y="-75" width="12" height="150" fill="#fff"/><rect x="6" y="-75" width="14" height="150" fill="${c[1]}"/></g>`;
    const medal = `<svg class="wcx-gc-ms" viewBox="-100 -240 200 330" aria-hidden="true"><defs><radialGradient id="wcxGd" gradientUnits="userSpaceOnUse" cx="-28" cy="-30" r="147"><stop offset="0" stop-color="#FFF1B8"/><stop offset=".45" stop-color="#E2BE5E"/><stop offset="1" stop-color="#A87C22"/></radialGradient><clipPath id="wcxGc"><circle r="71"/></clipPath></defs>
      ${strap(-1, sc)}${strap(1, [sc[1], sc[0]])}<ellipse cy="-80" rx="15" ry="12" fill="none" stroke="#D8B35A" stroke-width="6"/>
      <circle r="75" fill="url(#wcxGd)" stroke="#B8902F" stroke-width="8"/><circle r="58" fill="none" stroke="#F3D98A" stroke-width="3"/>
      <path d="${wcxStar(5, 37, 16.6, -2, -5)}" fill="#FBE39A"/><path d="${wcxStar(5, 37, 16.6, 0, -2)}" fill="#B8902F"/>
      <g clip-path="url(#wcxGc)"><g transform="rotate(28.6)"><rect class="wcx-gc-sh" x="-13" y="-115" width="26" height="230" fill="#fff" fill-opacity=".6"/></g></g></svg>`;
    return `<div class="wcx-gc" role="img" aria-label="Gold medal. Your World Champions, ${esc(wcNice(nat))}! ${esc(det)}."><div class="wcx-gc-in">
      <svg class="wcx-gc-rays" viewBox="0 0 520 520" aria-hidden="true"><path d="${wcxStar(18, 260, 41.6, 260, 260)}"/></svg><i class="wcx-gc-glow"></i>
      <div class="wcx-gc-m">${medal}</div>
      <b class="wcx-gc-t">WORLD CHAMPIONS</b><span class="wcx-gc-team" style="--fs:${wcxFit(team, 310, 30)}">${esc(team)}</span><span class="wcx-gc-d" style="--fs:${wcxFit(det, 300, 15)}">${esc(det)}</span></div></div>`;
  },
});

// ---------------------------------------------------------------- WORLD CHAMPIONS CROWD (CROWD-SPEC v1, Gordon 12/5): Bangkok, not Las Vegas.
// "The world showing up for each other": the two teams on court get the loudest sections behind their benches, every nation in the field is
// sprinkled through the stands in its colors, Thai hosts are in every section. One instanced draw for the fans, one for their handheld signs,
// all motion in the vertex shader. World Champions only: Sin City keeps every Vegas element (wcDress(false) hides all of this).
const WCC = {
  dir: 'assets/art/wc/crowd/',
  // seat rows on wc-stands-plate (fy, fan height as a share of the plate height); upper tier 3 rows, lower tier 5 rows; nobody in the window band
  rows: [[0.455, 0.085], [0.49, 0.09], [0.525, 0.095], [0.675, 0.1], [0.72, 0.105], [0.765, 0.11], [0.81, 0.115], [0.855, 0.12]],
  aisUp: [-0.37, -0.22, -0.12, 0.0, 0.12, 0.22, 0.366], aisLo: [-0.347, -0.248, -0.131, 0.0, 0.131, 0.237, 0.35],
  skin: ['#3B2219', '#5A3825', '#7A4B2E', '#9C6644', '#B9825A', '#D4A07A', '#E8BE98', '#F3D3B8'],
  hair: ['#1B1210', '#2E1E16', '#4A3020', '#7A5232', '#C9A266', '#B5532B', '#CFCFCF', '#ECECEC', '#1C5A5E'],
  // handheld flags, stripes and simple shapes only (CROWD-SPEC 3.1): never emblems, eagles, suns, stars, leaves, dragons or crests; Saudi Arabia plain green.
  // mode: 0 vertical thirds, 1 horizontal thirds, 2 horizontal 1:2:1, 3 five bands 1:1:2:1:1, 4 two bands, 5 plain, 6 disc, 7 cross, 8 Nordic cross,
  // 9 saltire, 10 stripes with a plain canton, 11 plain canton, 12 hoist triangle. AUS, NZL and RSA wave hearts and signs in the crowd (their banners and
  // fact cards draw the whole flag, WCF_FULL). Simple emblems (Gordon 12/6, shapes never text): 13 Canada (1:2:1 + leaf),
  // 14 bands with a center sun (Argentina, F[3] the sun), 15 canton with a white sun (Chinese Taipei), 16 vertical thirds with a center wreath (Mexico). AUS, NZL and RSA wave hearts and signs instead.
  flags: { usa: [10, '#B31942', '#FFFFFF', '#0A3161'], can: [13, '#D80621', '#FFFFFF', '#D80621'], aut: [1, '#ED2939', '#FFFFFF', '#ED2939'], mex: [16, '#006847', '#FFFFFF', '#CE1126'],
    civ: [0, '#F77F00', '#FFFFFF', '#009E60'], eng: [7, '#FFFFFF', '#CE1124'], ger: [1, '#141414', '#DD0000', '#FFCE00'], wal: [4, '#FFFFFF', '#00AD36'], arg: [14, '#74ACDF', '#FFFFFF', '#F6B40E'],
    sco: [9, '#005EB8', '#FFFFFF'], tpe: [15, '#E30A17', '#0B3D91', '#FFFFFF'], irl: [0, '#169B62', '#FFFFFF', '#FF883E'], jpn: [6, '#FFFFFF', '#BC002D'], tha: [3, '#A51931', '#F4F5F8', '#2D2A4A'],
    fra: [0, '#0055A4', '#FFFFFF', '#EF4135'], ned: [1, '#AE1C28', '#FFFFFF', '#21468B'], swe: [8, '#006AA7', '#FECC00'], esp: [2, '#AA151B', '#F1BF00'], ita: [0, '#009246', '#FFFFFF', '#CE2B37'],
    hun: [1, '#CE2939', '#FFFFFF', '#477050'], cze: [12, '#FFFFFF', '#D7141A', '#11457E'], sui: [7, '#DA291C', '#FFFFFF'], ven: [1, '#FFCC00', '#00247D', '#CF142B'], ksa: [5, '#006C35'],
    lux: [1, '#EF3340', '#FFFFFF', '#00A1DE'] },
  // crowd-signs-atlas cells [col, row]: verified cheers only (CROWD-SPEC 4.1, each checked against its source there)
  cheers: { usa: [[0, 0], [1, 0]], can: [[2, 0], [3, 0]], mex: [[4, 0]], arg: [[5, 0]], esp: [[6, 0]], ven: [[7, 0]], fra: [[0, 1]], civ: [[1, 1]], lux: [[2, 1]], sui: [[3, 1]], ger: [[4, 1]],
    aut: [[5, 1]], hun: [[6, 1]], ita: [[7, 1]], ned: [[0, 2]], swe: [[1, 2]], cze: [[2, 2]], jpn: [[3, 2]], tpe: [[4, 2]], tha: [[5, 2], [6, 2], [7, 3]], ksa: [[7, 2]], nzl: [[0, 3]], wal: [[1, 3]],
    sco: [[2, 3]], irl: [[3, 3]], eng: [[4, 3]], aus: [[5, 3]], rsa: [[6, 3]] },
  uni: [[0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [5, 4], [6, 4], [7, 4], [4, 5], [5, 5], [6, 5], [7, 5]],
  host: [[0, 5], [1, 5], [2, 5], [3, 5]],
  vol: ['#0F5C5E', '#D8B35A'],
};
// the rest of the 2026 field (12/6): stripes and simple shapes, plus simple emblems that are not text (WCC.emb; Malaysia's crescent in the crowd shader, mode 17); Nepal as bands;
// Northern Ireland has no stripes-only flag, so its fans wave the sporting green and white (kit bands, like AUS, NZL and RSA)
Object.assign(WCC.flags, { npl: [2, '#003893', '#DC143C'], hkg: [5, '#DE2910'], sgp: [4, '#EF3340', '#FFFFFF'], mas: [17, '#CC0001', '#FFFFFF', '#010066'], bru: [5, '#F7E017'],
  egy: [1, '#CE1126', '#FFFFFF', '#141414'], pur: [12, '#ED0000', '#FFFFFF', '#0050F0'], ind: [1, '#FF9933', '#FFFFFF', '#138808'], col: [1, '#FCD116', '#003893', '#CE1126'],
  pak: [0, '#FFFFFF', '#01411C', '#01411C'], bfa: [4, '#EF2B2D', '#009E49'], pol: [4, '#FFFFFF', '#DC143C'], bel: [0, '#141414', '#FDDA24', '#EF3340'], por: [0, '#006600', '#FF0000', '#FF0000'] });
function wcFlagPaint(c, id, w, h) {
  // the WCC.flags shapes on a canvas (hoist at x = 0), matching the fan shader's flagC, then the flag's simple emblem (WCC.emb: a shape, never text);
  // nations whose flag is mostly emblem (AUS, NZL, RSA, and the fact cards' MAS, HKG, GBR) are drawn whole by wcFlagFull; kit-color bands for any other nation
  if (id && WCF_FULL[id]) { WCF_FULL[id](c, w, h); return; }
  const F = id && WCC.flags[id], k = id && WC_NAT[id] ? WC_NAT[id].colors : ['#0F5C5E', '#D8B35A', '#0F5C5E'];
  const f = (col, x, y, ww, hh) => { c.fillStyle = col; c.fillRect(x * w, y * h, ww * w + 0.5, hh * h + 0.5); };
  if (!F) { f(k[0], 0, 0, 1, 1 / 3); f(k[1], 0, 1 / 3, 1, 1 / 3); f(k[2], 0, 2 / 3, 1, 1 / 3); return; }
  const [m0, a, b, d] = F, m = m0 === 13 || m0 === 16 ? 0 : (m0 === 15 ? 11 : (m0 === 17 ? 10 : m0));
  if (m0 === 13) { f(a, 0, 0, 0.25, 1); f(b, 0.25, 0, 0.5, 1); f(a, 0.75, 0, 0.25, 1); }
  else if (m0 === 14) { f(a, 0, 0, 1, 1 / 3); f(b, 0, 1 / 3, 1, 1 / 3); f(a, 0, 2 / 3, 1, 1 / 3); }
  else if (m === 0) { f(a, 0, 0, 1 / 3, 1); f(b, 1 / 3, 0, 1 / 3, 1); f(d, 2 / 3, 0, 1 / 3, 1); }
  else if (m === 1) { f(a, 0, 0, 1, 1 / 3); f(b, 0, 1 / 3, 1, 1 / 3); f(d, 0, 2 / 3, 1, 1 / 3); }
  else if (m === 2) { f(a, 0, 0, 1, 1); f(b, 0, 0.25, 1, 0.5); }
  else if (m === 3) { f(a, 0, 0, 1, 1); f(b, 0, 1 / 6, 1, 2 / 3); f(d, 0, 1 / 3, 1, 1 / 3); }
  else if (m === 4) { f(a, 0, 0, 1, 0.5); f(b, 0, 0.5, 1, 0.5); }
  else if (m === 5) f(a, 0, 0, 1, 1);
  else if (m === 6) { f(a, 0, 0, 1, 1); c.fillStyle = b; c.beginPath(); c.arc(w / 2, h / 2, h * 0.3, 0, 7); c.fill(); }
  else if (m === 7) { f(a, 0, 0, 1, 1); f(b, 0.4, 0, 0.2, 1); f(b, 0, 0.36, 1, 0.28); }
  else if (m === 8) { f(a, 0, 0, 1, 1); f(b, 0.28, 0, 0.16, 1); f(b, 0, 0.38, 1, 0.24); }
  else if (m === 9) { f(a, 0, 0, 1, 1); c.strokeStyle = b; c.lineWidth = h * 0.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke(); }
  else if (m === 10) { for (let i = 0; i < 13; i++) f(i % 2 ? b : a, 0, i / 13, 1, 1 / 13); f(d, 0, 0, 0.4, 7 / 13); }   // 13 stripes, canton over the top 7
  else if (m === 11) { f(a, 0, 0, 1, 1); f(b, 0, 0, 0.5, 0.5); }
  else { f(a, 0, 0, 1, 0.5); f(b, 0, 0.5, 1, 0.5); c.fillStyle = d; c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.45, h / 2); c.lineTo(0, h); c.fill(); }
  const E = WCC.emb[id]; if (E) E(c, w, h);
}
// ---- simple flag emblems (Gordon 12/6: geometric shapes that are not text are fine; Saudi Arabia stays plain green)
function f2(c, col, x, y, w, h) { c.fillStyle = col; c.fillRect(x, y, w, h); }
function wcfStar(c, cx, cy, n, R, r, rot = -Math.PI / 2) { c.beginPath(); for (let i = 0; i < n * 2; i++) { const q = i % 2 ? r : R, t = rot + i * Math.PI / n; c.lineTo(cx + Math.cos(t) * q, cy + Math.sin(t) * q); } c.closePath(); c.fill(); }
const WCF_LEAF = [[0, -1], [0.14, -0.74], [0.32, -0.82], [0.26, -0.36], [0.52, -0.62], [0.58, -0.47], [0.86, -0.53], [0.75, -0.28], [0.92, -0.18], [0.48, 0.17], [0.56, 0.35], [0.08, 0.27], [0.1, 0.72], [0.035, 0.72]];
function wcfLeaf(c, cx, cy, s) { const P = WCF_LEAF.concat(WCF_LEAF.slice().reverse().map(([x, y]) => [-x, y])); c.beginPath(); P.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](cx + x * s, cy + y * s)); c.closePath(); c.fill(); }
function wcfSun(c, cx, cy, r, n, col, ray) { c.fillStyle = col; wcfStar(c, cx, cy, n, r * (ray || 1.7), r * 1.05, 0); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); }
function wcfUnion(c, w, h) {   // the Union Flag in a w x h box: blue field, white saltire, red cross on white
  c.fillStyle = '#012169'; c.fillRect(0, 0, w, h); c.save(); c.beginPath(); c.rect(0, 0, w, h); c.clip();
  c.strokeStyle = '#FFFFFF'; c.lineWidth = h * 0.2; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
  c.strokeStyle = '#C8102E'; c.lineWidth = h * 0.07; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke(); c.restore();
  c.fillStyle = '#FFFFFF'; c.fillRect(w * 0.42, 0, w * 0.16, h); c.fillRect(0, h * 0.34, w, h * 0.32); c.fillStyle = '#C8102E'; c.fillRect(w * 0.455, 0, w * 0.09, h); c.fillRect(0, h * 0.4, w, h * 0.2);
}
WCC.emb = {
  usa: (c, w, h) => { c.fillStyle = '#FFFFFF'; const cw = w * 0.4, ch = h * 7 / 13, r = Math.min(cw / 6, ch / 5) * 0.32; for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) wcfStar(c, cw * (x + 0.5 + (y % 2) * 0.3) / 5.4, ch * (y + 0.5) / 4, 5, r, r * 0.42); },
  can: (c, w, h) => { c.fillStyle = '#D80621'; wcfLeaf(c, w / 2, h * 0.5, Math.min(w / 2, h) * 0.36); },
  arg: (c, w, h) => wcfSun(c, w / 2, h / 2, h * 0.075, 16, '#F6B40E', 1.9),
  tpe: (c, w, h) => { const cx = w * 0.25, cy = h * 0.25, r = h * 0.09; c.fillStyle = '#FFFFFF'; wcfStar(c, cx, cy, 12, r * 1.9, r * 1.15, 0); c.fillStyle = '#0B3D91'; c.beginPath(); c.arc(cx, cy, r * 1.15, 0, 7); c.fill(); c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); },
  ven: (c, w, h) => { c.fillStyle = '#FFFFFF'; for (let i = 0; i < 8; i++) { const t = Math.PI * (1.1 + 0.8 * i / 7); wcfStar(c, w / 2 + Math.cos(t) * h * 0.24, h * 0.62 + Math.sin(t) * h * 0.24, 5, h * 0.035, h * 0.014); } },
  sgp: (c, w, h) => { const r = h * 0.15, cx = w * 0.17, cy = h * 0.25; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); c.fillStyle = '#EF3340'; c.beginPath(); c.arc(cx + r * 0.3, cy, r * 0.85, 0, 7); c.fill(); c.fillStyle = '#FFFFFF'; for (let i = 0; i < 5; i++) { const t = -Math.PI / 2 + i * 2 * Math.PI / 5; wcfStar(c, cx + r * 1.15 + Math.cos(t) * r * 0.55, cy + Math.sin(t) * r * 0.55, 5, r * 0.2, r * 0.08); } },
  ind: (c, w, h) => { const r = h * 0.13, cx = w / 2, cy = h / 2; c.strokeStyle = '#000080'; c.lineWidth = Math.max(1, r * 0.12); c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke(); c.beginPath(); for (let i = 0; i < 24; i++) { const t = i * Math.PI / 12; c.moveTo(cx, cy); c.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r); } c.lineWidth = Math.max(0.5, r * 0.05); c.stroke(); },
  pak: (c, w, h) => { f2(c, '#FFFFFF', 0, 0, w * 0.25, h); const cx = w * 0.62, cy = h * 0.5, r = h * 0.28; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); c.fillStyle = '#01411C'; c.beginPath(); c.arc(cx + r * 0.25, cy - r * 0.18, r * 0.85, 0, 7); c.fill(); c.fillStyle = '#FFFFFF'; wcfStar(c, cx + r * 0.55, cy - r * 0.45, 5, r * 0.28, r * 0.11, -Math.PI / 2 - 0.6); },
  bfa: (c, w, h) => { c.fillStyle = '#FCD116'; wcfStar(c, w / 2, h / 2, 5, h * 0.17, h * 0.07); },
  pur: (c, w, h) => { for (let i = 0; i < 5; i++) f2(c, i % 2 ? '#FFFFFF' : '#ED0000', 0, i * h / 5, w, h / 5 + 0.5); c.fillStyle = '#0050F0'; c.beginPath(); c.moveTo(0, 0); c.lineTo(w * 0.45, h / 2); c.lineTo(0, h); c.fill(); c.fillStyle = '#FFFFFF'; wcfStar(c, w * 0.15, h / 2, 5, h * 0.12, h * 0.05); },
  mex: (c, w, h) => { const cx = w / 2, cy = h / 2, r = Math.min(w / 3, h) * 0.22; c.fillStyle = '#8C5A2B'; c.beginPath(); c.ellipse(cx, cy - r * 0.1, r * 0.8, r, 0, 0, 7); c.fill(); c.strokeStyle = '#006847'; c.lineWidth = r * 0.28; c.beginPath(); c.arc(cx, cy, r * 1.15, Math.PI * 0.15, Math.PI * 0.85); c.stroke(); },
};
const WCF_FULL = {
  mas: (c, w, h) => { for (let i = 0; i < 14; i++) { c.fillStyle = i % 2 ? '#FFFFFF' : '#CC0001'; c.fillRect(0, i * h / 14, w, h / 14 + 0.5); }
    const cw = w * 0.5, ch = h * 8 / 14, cy = ch / 2, r = ch * 0.36; c.fillStyle = '#010066'; c.fillRect(0, 0, cw, ch);
    c.fillStyle = '#FFCC00'; c.beginPath(); c.arc(cw * 0.36, cy, r, 0, 7); c.fill(); c.fillStyle = '#010066'; c.beginPath(); c.arc(cw * 0.36 + r * 0.28, cy, r * 0.82, 0, 7); c.fill();
    c.fillStyle = '#FFCC00'; wcfStar(c, cw * 0.7, cy, 14, r * 0.78, r * 0.36); },
  hkg: (c, w, h) => { c.fillStyle = '#DE2910'; c.fillRect(0, 0, w, h); const cx = w / 2, cy = h / 2, r = h * 0.2; c.fillStyle = '#FFFFFF';
    for (let i = 0; i < 5; i++) { const t = -Math.PI / 2 + i * 2 * Math.PI / 5; c.beginPath(); c.ellipse(cx + Math.cos(t) * r * 0.62, cy + Math.sin(t) * r * 0.62, r * 0.62, r * 0.36, t, 0, 7); c.fill(); } },
  gbr: (c, w, h) => wcfUnion(c, w, h),
  // 12/6 wc-flags: drawn whole so the chips read right (stripes table kept for the crowd shader)
  sui: (c, w, h) => { f2(c, '#DA291C', 0, 0, w, h); const s = Math.min(w, h) * 0.62, t = s * 0.3, cx = w / 2, cy = h / 2; f2(c, '#FFFFFF', cx - t / 2, cy - s / 2, t, s); f2(c, '#FFFFFF', cx - s / 2, cy - t / 2, s, t); },   // free-standing cross, never touching the edges
  npl: (c, w, h) => { f2(c, '#FFFFFF', 0, 0, w, h); const P = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * w, y * h)); c.closePath(); c.fill(); };
    P([[0.2, 0.04], [0.78, 0.47], [0.38, 0.47], [0.8, 0.96], [0.2, 0.96]], '#003893'); P([[0.25, 0.12], [0.66, 0.43], [0.29, 0.43], [0.68, 0.91], [0.25, 0.91]], '#DC143C');
    c.fillStyle = '#FFFFFF'; wcfStar(c, w * 0.37, h * 0.32, 12, h * 0.06, h * 0.035, 0); wcfStar(c, w * 0.39, h * 0.72, 12, h * 0.09, h * 0.05, 0); },   // the double pennant on white, moon and sun as shapes
  bru: (c, w, h) => { f2(c, '#F7E017', 0, 0, w, h); const P = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * w, y * h)); c.closePath(); c.fill(); };
    P([[0, 0.1], [0, 0.32], [1, 0.78], [1, 0.56]], '#FFFFFF'); P([[0, 0.32], [0, 0.5], [1, 0.96], [1, 0.78]], '#141414'); c.fillStyle = '#CF1126'; c.beginPath(); c.arc(w / 2, h / 2, h * 0.17, 0, 7); c.fill(); },   // yellow, white and black diagonal bands, the red crest as a plain disc
  col: (c, w, h) => { f2(c, '#FCD116', 0, 0, w, h / 2 + 0.5); f2(c, '#003893', 0, h / 2, w, h / 4 + 0.5); f2(c, '#CE1126', 0, h * 0.75, w, h / 4 + 0.5); },   // yellow is half the flag
  por: (c, w, h) => { f2(c, '#006600', 0, 0, w * 0.4, h); f2(c, '#FF0000', w * 0.4, 0, w * 0.6 + 0.5, h); const r = h * 0.2; c.fillStyle = '#FFE000'; c.beginPath(); c.arc(w * 0.4, h / 2, r, 0, 7); c.fill();
    f2(c, '#FF0000', w * 0.4 - r * 0.42, h / 2 - r * 0.5, r * 0.84, r * 0.9); f2(c, '#FFFFFF', w * 0.4 - r * 0.25, h / 2 - r * 0.32, r * 0.5, r * 0.55); },   // 2:3 green and red, the armillary as a yellow disc and shield
  aus: (c, w, h) => { c.fillStyle = '#012169'; c.fillRect(0, 0, w, h); wcfUnion(c, w / 2, h / 2); c.fillStyle = '#FFFFFF'; wcfStar(c, w * 0.25, h * 0.75, 7, h * 0.12, h * 0.055);
    for (const [x, y, s] of [[0.75, 0.18, 0.05], [0.62, 0.45, 0.05], [0.88, 0.4, 0.05], [0.75, 0.82, 0.05], [0.81, 0.56, 0.03]]) wcfStar(c, w * x, h * y, s === 0.03 ? 5 : 7, h * s, h * s * 0.45); },
  nzl: (c, w, h) => { c.fillStyle = '#00247D'; c.fillRect(0, 0, w, h); wcfUnion(c, w / 2, h / 2);
    for (const [x, y, s] of [[0.75, 0.2, 0.06], [0.64, 0.46, 0.06], [0.86, 0.42, 0.05], [0.75, 0.8, 0.07]]) { c.fillStyle = '#FFFFFF'; wcfStar(c, w * x, h * y, 5, h * s * 1.3, h * s * 0.6); c.fillStyle = '#CC142B'; wcfStar(c, w * x, h * y, 5, h * s, h * s * 0.42); } },
  rsa: (c, w, h) => { const P = (pts, col) => { c.fillStyle = col; c.beginPath(); pts.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * w, y * h)); c.closePath(); c.fill(); };
    P([[0, 0], [1, 0], [1, 0.5], [0, 0.5]], '#E03C31'); P([[0, 0.5], [1, 0.5], [1, 1], [0, 1]], '#001489');
    P([[0, 0], [0.18, 0], [0.5, 0.3], [1, 0.3], [1, 0.7], [0.5, 0.7], [0.18, 1], [0, 1]], '#FFFFFF');
    P([[0, 0.07], [0.09, 0.07], [0.46, 0.38], [1, 0.38], [1, 0.62], [0.46, 0.62], [0.09, 0.93], [0, 0.93]], '#007749');
    P([[0, 0.17], [0.37, 0.5], [0, 0.83]], '#FFB81C'); P([[0, 0.25], [0.29, 0.5], [0, 0.75]], '#000000'); },
};
// ---------------------------------------------------------------- WORLD CHAMPIONS FUN FACTS (wc-facts, Gordon 12/6: "high quality animated fun facts about the
// Dodgeball World Championships, its history, the legends of the game, and Bangkok, randomly between the matches")
// One card per match transition: on the board after a result, or over the next match's intro when the board showed none. Never during live play:
// the card watches the phase every frame and leaves the moment the rules brief, lineup or play begins. No repeats within a session (page load).
const WCF_CAT = { history: 'HISTORY', legends: 'LEGENDS', game: 'THE GAME', bangkok: 'BANGKOK' };
const WCF_CODE = { mas: 'MAS', hkg: 'HKG', gbr: 'GBR' };
let wcfN = 0;
function wcfFlag(c, id, w, h) { wcFlagPaint(c, WC_NAT[id] || WCF_FULL[id] ? id : null, w, h); }   // the same painter as the arena banners
function wcfArt(f, base) {
  const u = 'wcf' + (++wcfN), a = f.art;
  if (a === 'trophy') return `<div class="wcf-art wcf-trophy"><i class="wcf-rays"></i><div class="wcf-spin"><svg viewBox="0 0 100 120" aria-hidden="true"><defs><linearGradient id="${u}g" x1="0" x2="1"><stop offset="0" stop-color="#8a6a22"/><stop offset=".35" stop-color="#ffe9a8"/><stop offset=".55" stop-color="#D8B35A"/><stop offset="1" stop-color="#7a5a1a"/></linearGradient></defs>
      <path d="M26 14h48v6c0 22-9 36-24 40C35 56 26 42 26 20z" fill="url(#${u}g)"/><path d="M26 22c-14 0-16 22 4 26M74 22c14 0 16 22-4 26" fill="none" stroke="url(#${u}g)" stroke-width="5"/>
      <rect x="44" y="60" width="12" height="20" fill="url(#${u}g)"/><path d="M30 92h40l-5-12H35z" fill="url(#${u}g)"/><rect x="24" y="92" width="52" height="12" rx="2" fill="#0F5C5E" stroke="#D8B35A" stroke-width="2"/>
      <path d="M38 22c0 14 4 24 8 28" stroke="#fff8" stroke-width="3" fill="none" stroke-linecap="round"/></svg></div><i class="wcf-sp s1"></i><i class="wcf-sp s2"></i><i class="wcf-sp s3"></i></div>`;
  if (a === 'map') return `<div class="wcf-art wcf-map"><svg viewBox="0 0 120 120" aria-hidden="true"><defs><clipPath id="${u}c"><circle cx="60" cy="62" r="44"/></clipPath><radialGradient id="${u}r" cx=".38" cy=".35"><stop offset="0" stop-color="#2ab3b8"/><stop offset="1" stop-color="#083c3e"/></radialGradient></defs>
      <circle cx="60" cy="62" r="44" fill="url(#${u}r)"/><g clip-path="url(#${u}c)" fill="none" stroke="#D8B35A" stroke-opacity=".45" stroke-width="1.2"><g class="wcf-merid">${[-88, -66, -44, -22, 0, 22, 44, 66, 88, 110, 132].map(x => `<ellipse cx="${60 + x}" cy="62" rx="12" ry="44"/>`).join('')}</g>
      <path d="M16 46h88M16 62h88M16 78h88"/><g class="wcf-land" fill="#D8B35A" fill-opacity=".55" stroke="none"><path d="M30 40c8-6 18-4 22 2s-2 12-8 12-6 8-12 6-8-14-2-20z"/><path d="M66 54c6-4 16-2 20 4s0 14-6 16-8 10-14 6-4-22 0-26z"/><path d="M44 80c4-2 10 0 10 6s-6 8-10 6-4-10 0-12z"/></g></g>
      <circle cx="60" cy="62" r="44" fill="none" stroke="#D8B35A" stroke-width="2"/><path class="wcf-arc" d="M24 30Q60 2 92 40" fill="none" stroke="#F6E7C8" stroke-width="1.6" stroke-dasharray="3 4"/></svg><i class="wcf-pin"><svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 31C5 20 2 15 2 10a10 10 0 0 1 20 0c0 5-3 10-10 21z" fill="#E8173A" stroke="#fff" stroke-width="1.5"/><circle cx="12" cy="10" r="4" fill="#fff"/></svg></i><i class="wcf-pinshadow"></i></div>`;
  if (a === 'flag') { const ns = (f.nations || ['usa']).slice(0, 3); return `<div class="wcf-art wcf-flags n${ns.length}">${ns.map((id, i) => `<div class="wcf-fl" style="--i:${i}"><i class="wcf-pole"></i><canvas data-n="${esc(id)}" width="132" height="88"></canvas><b class="wcf-code">${esc(WCF_CODE[id] || (WC_NAT[id] && WC_NAT[id].code) || '')}</b></div>`).join('')}</div>`; }
  if (a === 'rule') return `<div class="wcf-art wcf-rule"><svg viewBox="0 0 180 100" aria-hidden="true"><rect x="6" y="10" width="168" height="84" rx="3" fill="#0b4547"/><g fill="none" stroke="#F6E7C8" stroke-width="2" class="wcf-lines"><rect x="6" y="10" width="168" height="84" pathLength="100"/><path d="M90 10v84" pathLength="100"/><path d="M62 10v84M118 10v84" stroke="#D8B35A" stroke-dasharray="4 4" pathLength="100"/></g>
      ${[28, 52, 76].map((y, i) => `<circle class="wcf-cb" style="--i:${i}" cx="90" cy="${y}" r="4.5" fill="#E8173A" stroke="#fff" stroke-width="1"/>`).join('')}</svg><div class="wcf-hop"><i class="wcf-ballx"><i class="wcf-bally"><i class="wcf-ball sm"></i></i></i></div></div>`;
  if (a === 'skyline') return `<div class="wcf-art wcf-sky"><i class="wcf-l0" style="background-image:url('${base}assets/art/wc/arena-lights.jpg')"></i>
      <svg class="wcf-l1" viewBox="0 0 400 100" preserveAspectRatio="none" aria-hidden="true"><path fill="#0b3436" d="M0 100V62h14V48h10v14h8V34h12v28h10V54h8v-12h14v20h6V30h4V18h4v12h4v32h12V50h16v12h8V40h10v22h14V26h12v36h6V46h12v16h10V36h8V22h4v14h8v26h12V52h14v10h8V40h12v22h10V30h14v32h8V48h10v14h12V44h12v18h10V34h12v28h8V56h14v44z"/><g fill="#D8B35A" fill-opacity=".8">${Array.from({ length: 26 }, (_, i) => `<rect x="${(i * 53) % 396}" y="${44 + (i * 17) % 40}" width="2" height="3"/>`).join('')}</g></svg>
      <svg class="wcf-l2" viewBox="0 0 400 30" preserveAspectRatio="none" aria-hidden="true"><path fill="#0F5C5E" d="M0 10q25-8 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V30H0z"/><path fill="none" stroke="#D8B35A" stroke-opacity=".7" stroke-width="1.5" d="M0 14q25-6 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0"/></svg><i class="wcf-moon"></i></div>`;
  return `<div class="wcf-art wcf-bounce"><i class="wcf-floor"></i><i class="wcf-shadow"></i><i class="wcf-bally"><i class="wcf-ball"></i></i></div>`;   // 'ball'
}
const WCF = {
  used: new Set(), el: null, g: null, raf: 0, holdN: 0, lastCat: null,
  pick(id) {
    if (id) { const f = WC_FUN.find(x => x.id === id); if (f) { this.used.add(f.id); this.lastCat = f.cat; return f; } }
    let pool = WC_FUN.filter(f => !this.used.has(f.id)); if (!pool.length) return null;   // every fact seen this session: no card rather than a repeat
    const alt = pool.filter(f => f.cat !== this.lastCat); if (alt.length) pool = alt;      // vary the category card to card
    const f = pool[Math.floor(Math.random() * pool.length)]; this.used.add(f.id); this.lastCat = f.cat; return f;
  },
  show(g, where, id) {
    const f = this.pick(id); if (!f || !g.$ || !g.$.stage) return false;
    if (this.el) this.hide(true);
    // the board card covers the board overlay's box (it lives beside the stage); the intro card docks inside the stage, under the VS card
    const st = where === 'board' && g.$.ov && g.$.ov.parentNode ? g.$.ov.parentNode : g.$.stage, box = where === 'board' && g.$.ov ? g.$.ov : st;
    const W = box.clientWidth || st.clientWidth || 800, H = box.clientHeight || st.clientHeight || 450, narrow = W < 600 || H > W * 1.1;
    const el = document.createElement('div'); this.g = g; this.where = where; this.f = f; this.holdN = 0; this.t0 = performance.now();
    el.className = `wcf wcf-${f.cat}${narrow ? ' wcf-narrow' : ''}${g.rm ? ' wcf-rm' : ''} wcf-at-${where}`;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'World Championships fun fact. Tap to close.');
    el.style.setProperty('--wcf-w', Math.min(W - 24, narrow ? 460 : 620) + 'px');
    const words = f.text.split(/\s+/).map((w, i) => `<span class="w" style="--i:${i}">${esc(w)}</span>`).join(' ');
    const touch = g.root && g.root.classList.contains('has-touch');
    el.innerHTML = `<div class="wcf-wrap"><div class="wcf-card">${wcfArt(f, g.base || 'game/')}<div class="wcf-body"><div class="wcf-top"><i class="wcf-chip">${WCF_CAT[f.cat]}</i><small>FUN FACT</small></div>
      <p class="wcf-text">${words}</p><div class="wcf-foot"><small class="wcf-src">Source: ${esc(f.source_label)}</small><span class="wcf-btns"><button type="button" class="wcf-next">Next fact</button><button type="button" class="wcf-x" aria-label="Close fact">&times;</button></span></div></div></div>${where === 'board' ? `<p class="wcf-hint">${touch ? 'Tap' : 'Click'} anywhere to close</p>` : ''}</div>`;
    el.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
    el.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.closest('.wcf-next')) { g.sfx && g.sfx.ui && g.sfx.ui('select'); this.show(g, where); } else this.hide(); });
    st.appendChild(el); this.el = el;
    el.querySelectorAll('canvas[data-n]').forEach(c => { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; wcfFlag(o.getContext('2d'), c.dataset.n, o.width, o.height); c._src = o; this.flagDraw(c, 0); });
    if (g.say) g.say('Fun fact, ' + WCF_CAT[f.cat].toLowerCase() + '. ' + f.text + ' Source: ' + f.source_label + '.');
    if (g.qaLog) g.qaLog('wcFact', { id: f.id, where });
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
    return true;
  },
  flagDraw(c, t) {
    const x = c.getContext('2d'), s = c._src, w = c.width, h = c.height, amp = this.g && this.g.rm ? 0 : 5, n = 33, sw = w / n;
    x.clearRect(0, 0, w, h);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1), ph = k * 5.2 - t * 6, dy = Math.sin(ph) * amp * k, sh = amp ? Math.cos(ph) * 0.22 * k : 0;
      x.drawImage(s, i * sw, 0, sw + 0.6, h, i * sw, 8 + dy, sw + 0.6, h - 16);
      if (sh) { x.fillStyle = sh > 0 ? `rgba(255,255,255,${sh.toFixed(3)})` : `rgba(0,0,0,${(-sh).toFixed(3)})`; x.fillRect(i * sw, 8 + dy, sw + 0.6, h - 16); }
    }
  },
  loop: () => {
    const S = WCF; S.raf = 0; if (!S.el) return;
    const g = S.g, ok = g && !g.dead && WC.on && (S.where === 'board' ? (g.phase === 'title' && g.wkView) || g.phase === 'result' : g.phase === 'intro');
    if (!ok) return S.hide(true);   // the phase moved on: gone now, never a fading card over the brief or lineup
    if (!(g.rm)) { const t = (performance.now() - S.t0) / 1000; S.el.querySelectorAll('canvas[data-n]').forEach(c => S.flagDraw(c, t)); }
    S.raf = requestAnimationFrame(S.loop);
  },
  hide(now) {
    if (now) this.purge();
    const el = this.el; if (!el) return; this.el = null; if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    if (now) { el.remove(); return; }
    el.classList.add('wcf-out'); setTimeout(() => el.remove(), 380);
  },
  purge() { document.querySelectorAll('.wcf').forEach(e => { if (e !== this.el) e.remove(); }); },   // every card still fading out, too
  // the next match's intro waits for an open fact card, up to about 5.5 s more (game ticks, so headless sims never stall); tap ends it sooner
  hold() { if (!this.el || this.where !== 'intro') return false; return ++this.holdN < 330; },
};
function wcRand(s) { let a = 0; for (let i = 0; i < s.length; i++) a = (Math.imul(a ^ s.charCodeAt(i), 2654435761) + i) | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const WCC_MOVE = `
uniform float uT, uRm, uExc, uWaveX, uStomp, uWai, uGold, uGo;
uniform vec4 uErupt; uniform vec2 uOhh, uStand;
float jmp(float a) { return a < 0.18 ? sin(a / 0.18 * 1.5708) : (a < 0.5 ? cos((a - 0.18) / 0.32 * 1.5708) : 0.0); }
float eob(float x) { float c1 = 1.70158; float c3 = c1 + 1.0; return 1.0 + c3 * pow(x - 1.0, 3.0) + c1 * pow(x - 1.0, 2.0); }
// pose (atlas column), lift (in fan heights), sway (radians). role: 0 fan, 1 clapper, 2 flag, 3 host volunteer, 4 holds a sign
vec3 crowdMove(float sec, float seed, float fx, float role) {
  float t = uT, ph = seed * 6.2831, pose = 0.0, lift = 0.0;
  bool flag = role > 1.5 && role < 2.5, vol = role > 2.5 && role < 3.5, hold = role > 3.5;
  float sa = t - uStand.y; bool stand = sa >= 0.0 && sa < 2.0 && (abs(sec - uStand.x) < 0.5 || sec > 1.5);
  float hz = (uExc > 0.5 || stand) ? 3.5 : 1.8, flagP = 5.0 + mod(floor(t * hz * 2.0 + seed * 7.0), 2.0), clap = mod(floor(t / 0.35 + seed * 5.0), 2.0);
  if (role > 0.5 && role < 1.5) pose = clap;
  else if (flag) pose = flagP;
  else if (vol) pose = uWai > 0.5 ? 7.0 : clap;
  else if (hold) pose = 3.0;
  else if (fract(seed * 13.7 + floor(t * 0.3 + seed * 9.0) * 0.618) < 0.07) pose = 2.0;
  float bob = 0.018 * sin(t * (1.6 + 0.8 * seed) + ph) + uStomp * 0.04 * abs(sin(t * 12.566));
  float rot = 0.035 * sin(t * 0.9 + ph);
  if (stand) { if (!flag && !hold) pose = seed > 0.5 ? 3.0 : 2.0; lift += 0.08 * abs(sin(sa * 8.0 + ph)); }
  float k = uWaveX - fx;
  if (k > -0.004 && k < 0.226) { float up = k < 0.08 ? eob(clamp(k / 0.08, 0.0, 1.0)) : 1.0 - smoothstep(0.0, 1.0, (k - 0.08) / 0.146); lift += 0.22 * up; if (k < 0.15 && !hold) pose = 3.0; }
  float oa = t - uOhh.y;
  if (oa >= 0.0 && oa < 1.2 && abs(sec - uOhh.x) < 0.5) { if (!hold) pose = 4.0; lift -= 0.06 * smoothstep(0.0, 0.2, oa) * (1.0 - smoothstep(0.9, 1.2, oa)); }
  float ea = t - uErupt.z - abs(fx - uErupt.x) * 0.5;
  if (ea >= 0.0 && ea < 1.3 && (abs(sec - uErupt.y) < 0.5 || abs(fx - uErupt.x) < 0.18)) { if (ea < 0.9 && !hold) pose = flag ? 5.0 : (seed > 0.4 ? 3.0 : 2.0); lift += 0.3 * jmp(ea); }
  float ga = t - uGo;
  if (ga >= 0.0 && ga < 0.6) { if (!hold && !flag) pose = vol ? 2.0 : 3.0; lift += 0.25 * jmp(ga); }
  float da = t - uGold - seed * 0.4;
  if (uGold >= 0.0 && da >= 0.0) { if (!hold) pose = flag ? flagP : ((vol && da < 1.2) ? 7.0 : (seed > 0.3 ? 3.0 : 2.0)); lift += (da < 6.0 ? 0.2 : 0.1) * abs(sin(da * 6.0 + ph)); }
  if (uRm > 0.5) { lift = 0.0; bob = 0.0; rot = 0.0; }
  return vec3(pose, lift + bob, rot);
}`;
const WCC_FAN_VS = WCC_MOVE + `
attribute vec4 aSeat; attribute vec4 aCell; attribute vec4 aMisc;
attribute vec3 aKit1; attribute vec3 aKit2; attribute vec3 aSkin; attribute vec3 aHair; attribute vec3 aF1; attribute vec3 aF2; attribute vec3 aF3;
uniform vec3 uUp; uniform vec4 uFlagR[32];
varying vec2 vUv; varying vec2 vLoc; varying vec4 vFR; varying float vFM; varying float vFlip;
varying vec3 vK1; varying vec3 vK2; varying vec3 vSk; varying vec3 vHr; varying vec3 vF1; varying vec3 vF2; varying vec3 vF3;
void main() {
  vec3 m = crowdMove(aMisc.x, aMisc.y, aMisc.w, aCell.w);
  float pose = m.x, h = aSeat.w, fl = aCell.z;
  vec2 p = vec2(position.x * h * 0.5, (position.y + 0.5) * h);
  float c = cos(m.z), s = sin(m.z); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec3 wp = aSeat.xyz + vec3(p.x, 0.0, 0.0) + uUp * (p.y + m.y * h);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
  float lu = fl > 0.5 ? 1.0 - uv.x : uv.x;
  vUv = vec2((pose + aCell.y + lu) / 16.0, (7.0 - aCell.x + uv.y) / 8.0);
  vLoc = vec2(lu, uv.y); vFlip = fl; vFM = aMisc.z;
  int bi = int(aCell.x + aCell.y + 0.5) * 2 + int(step(5.5, pose));
  vFR = (pose > 4.5 && pose < 6.5) ? uFlagR[bi] : vec4(0.0);
  vK1 = aKit1; vK2 = aKit2; vSk = aSkin; vHr = aHair; vF1 = aF1; vF2 = aF2; vF3 = aF3;
}`;
const WCC_FAN_FS = `
uniform sampler2D tA; uniform sampler2D tM; uniform vec3 uLight;
varying vec2 vUv; varying vec2 vLoc; varying vec4 vFR; varying float vFM; varying float vFlip;
varying vec3 vK1; varying vec3 vK2; varying vec3 vSk; varying vec3 vHr; varying vec3 vF1; varying vec3 vF2; varying vec3 vF3;
vec3 flagC(float u, float v) {
  float md = floor(vFM + 0.5);
  if (md < 0.5) return u < 0.3333 ? vF1 : (u < 0.6667 ? vF2 : vF3);
  if (md < 1.5) return v < 0.3333 ? vF1 : (v < 0.6667 ? vF2 : vF3);
  if (md < 2.5) return (v < 0.25 || v > 0.75) ? vF1 : vF2;
  if (md < 3.5) return (v < 0.1667 || v > 0.8333) ? vF1 : ((v < 0.3333 || v > 0.6667) ? vF2 : vF3);
  if (md < 4.5) return v < 0.5 ? vF1 : vF2;
  if (md < 5.5) return vF1;
  if (md < 6.5) return length(vec2((u - 0.5) * 1.5, v - 0.5)) < 0.3 ? vF2 : vF1;
  if (md < 7.5) return (abs(u - 0.5) < 0.1 || abs(v - 0.5) < 0.14) ? vF2 : vF1;
  if (md < 8.5) return (abs(u - 0.36) < 0.08 || abs(v - 0.5) < 0.12) ? vF2 : vF1;
  if (md < 9.5) return (abs((u - 0.5) * 1.5 - (v - 0.5)) < 0.13 || abs((u - 0.5) * 1.5 + (v - 0.5)) < 0.13) ? vF2 : vF1;
  if (md < 10.5) return (u < 0.4 && v < 0.54) ? vF3 : (mod(floor(v * 7.0), 2.0) < 0.5 ? vF1 : vF2);
  if (md < 11.5) return (u < 0.5 && v < 0.5) ? vF2 : vF1;
  if (md < 12.5) return u < 0.45 * (1.0 - abs(v - 0.5) * 2.0) ? vF3 : (v < 0.5 ? vF1 : vF2);
  if (md < 13.5) { vec2 p = vec2((u - 0.5) * 1.5, v - 0.5); float a = atan(p.x, p.y), rr = 0.15 + 0.08 * abs(cos(a * 2.5));
    bool leaf = (length(p) < rr && p.y < 0.2) || (abs(p.x) < 0.02 && p.y > 0.1 && p.y < 0.3);
    return (u < 0.25 || u > 0.75 || leaf) ? vF1 : vF2; }
  if (md < 14.5) { if (length(vec2((u - 0.5) * 1.5, v - 0.5)) < 0.11) return vF3; return (v < 0.3333 || v > 0.6667) ? vF1 : vF2; }
  if (md < 15.5) { if (u < 0.5 && v < 0.5) { float d = length(vec2((u - 0.25) * 1.5, v - 0.25)); return d < 0.12 ? vF3 : vF2; } return vF1; }
  if (md > 16.5) { if (u < 0.4 && v < 0.54) { vec2 q = vec2((u - 0.17) * 1.5, v - 0.27); return (length(q) < 0.15 && length(q - vec2(0.05, 0.0)) > 0.12) || length(q - vec2(0.2, 0.0)) < 0.06 ? vF2 : vF3; } return mod(floor(v * 7.0), 2.0) < 0.5 ? vF1 : vF2; }   // Malaysia: crescent and star in the canton
  float d = length(vec2((u - 0.5) * 1.5, v - 0.5)); if (u > 0.3333 && u < 0.6667 && d < 0.14 && d > 0.07) return vF1;
  return u < 0.3333 ? vF1 : (u < 0.6667 ? vF2 : vF3);
}
void main() {
  vec4 a = texture2D(tA, vUv); if (a.a < 0.35) discard;
  vec3 m = texture2D(tM, vUv).rgb, fc = vF1;
  if (vFR.z > 0.0) { vec2 f = clamp((vLoc - vFR.xy) / max(vFR.zw - vFR.xy, vec2(0.001)), 0.0, 1.0); fc = flagC(vFlip > 0.5 ? 1.0 - f.x : f.x, 1.0 - f.y); }
  float rest = clamp(1.0 - a.g - a.b - m.r - m.g - m.b, 0.0, 1.0);
  vec3 base = a.g * vK1 + a.b * vK2 + m.r * vSk + m.g * vHr + m.b * fc + rest * 0.54;
  vec3 col = clamp(base * (0.25 + 0.95 * a.r) * uLight, 0.0, 1.0);
  gl_FragColor = vec4(pow(col, vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;
const WCC_SIGN_VS = WCC_MOVE + `
attribute vec4 aSeat; attribute vec4 aMisc; attribute vec2 aSign;
uniform vec3 uUp; uniform vec3 uNrm;
varying vec2 vUv;
void main() {
  vec3 m = crowdMove(aMisc.x, aMisc.y, aMisc.w, 4.0);
  float h = aSeat.w, sw = h * 0.9;
  vec2 p = vec2(position.x * sw, (position.y + 0.5) * sw * 0.5);
  float r = m.z * 0.7, c = cos(r), s = sin(r); p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec3 wp = aSeat.xyz + vec3(p.x, 0.0, 0.0) + uUp * (p.y + h * 0.8 + m.y * h) + uNrm * 0.03;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
  vUv = vec2((aSign.x + uv.x) / 8.0, (15.0 - aSign.y + uv.y) / 16.0);
}`;
const WCC_SIGN_FS = `
uniform sampler2D tS; uniform vec3 uLight; varying vec2 vUv;
void main() { vec4 a = texture2D(tS, vUv); if (a.a < 0.45) discard; gl_FragColor = vec4(pow(clamp(a.rgb * uLight, 0.0, 1.0), vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;
const WCC_CONF_VS = `
uniform float uT, uGold, uRm; attribute vec4 aR; attribute vec3 aC; varying vec3 vC;
void main() {
  float age = uT - uGold - aR.x * 1.5;
  if (uGold < 0.0 || age < 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = aC; return; }
  float life = 3.0 + 2.0 * aR.y, tt = mod(age, life), k = tt / life, fl = uRm > 0.5 ? 0.0 : 1.0;
  vec3 c = vec3((aR.z - 0.5) * 30.0 + fl * 0.5 * sin(tt * 2.5 + aR.w * 20.0), 10.0 - k * 11.0, -7.5 + aR.w * 11.0);
  float sp = tt * (4.0 + 6.0 * aR.y) * fl + aR.z * 10.0, r = aR.w * 6.28 + tt * fl;
  vec2 q = position.xy * vec2(0.17 * (0.35 + 0.65 * abs(cos(sp))), 0.11);
  q = mat2(cos(r), sin(r), -sin(r), cos(r)) * q;
  vec4 mv = modelViewMatrix * vec4(c, 1.0); mv.xy += q; gl_Position = projectionMatrix * mv;
  vC = aC * (0.72 + 0.28 * abs(cos(sp)));
}`;
const WCC_CONF_FS = `varying vec3 vC; void main() { gl_FragColor = vec4(pow(vC, vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;

Object.assign(Sfx.prototype, {
  // World Champions crowd: the drum-roll stomp into the Opening Rush (the roll ends on GO), and the wave's roar panned left to right
  wcDrum(offset) { return this.smpAt('wc_drumroll', 0.8, Math.max(0, offset || 0), 4 - Math.max(0, offset || 0)); },
  wcWave() {
    if (!this.on || !this.ctx) return; this.ensure(); const b = this.buf && this.buf.wc_wave; if (!b) return;
    const C = this.ctx, s = C.createBufferSource(), g = C.createGain(), now = C.currentTime; s.buffer = b; g.gain.value = 0.75; s.connect(g);
    if (C.createStereoPanner) { const p = C.createStereoPanner(); p.pan.setValueAtTime(-0.8, now); p.pan.linearRampToValueAtTime(0.8, now + 2.4); g.connect(p); p.connect(this.sfxBus); } else g.connect(this.sfxBus);
    s.start(now);
  },
});

Object.assign(Game.prototype, {
  wcOppId() { const w = this.opp && this.opp.wk; return w && w.nid && WC_NAT[w.nid] ? w.nid : null; },
  wcDress(on) {
    // called at the end of applyMode: World Champions dresses the arena for Bangkok; leaving puts Sin City back exactly as it was
    if (!this.standsG || !this.bdMat || !this.bd) return;
    const C = this.wcC;
    if (!on) {
      if (C) { C.on = false; for (const o of [C.mesh, C.signMesh, C.garland, C.conf]) if (o) o.visible = false; C.u.uGold.value = -1; if (this.rafters) this.rafters.forEach((m, i) => { m.material.map = C.raftMap0; m.material.needsUpdate = true; }); }
      if (this.bbSprite) this.bbSprite.visible = true; this.wcUWC.value = 0;
      return;
    }
    const W = C || this.wcCrowdInit();
    W.on = true; this.wcUWC.value = 1;
    this.bdMat.map = W.tex.plate; this.bdMat.color.set('#d9d4cc'); this.bdMat.needsUpdate = true;
    // light (CROWD-SPEC 2): warm white key, gold fill, a soft teal bounce from the ribbon boards; no pink, no purple, no neon
    this.hemi.color.set('#FFF1DC'); this.hemi.groundColor.set('#1E3A3A'); this.hemi.intensity = 1.45;
    this.rimL.color.set('#FFD28A'); this.rimL.intensity = 0.8; this.rimR.color.set('#7FD6CF'); this.rimR.intensity = 0.8;
    this.shafts.forEach(s => s.material.color.set('#FFE6B8')); this.haze.material.color.set('#FFE2B0');
    if (this.bbSprite) this.bbSprite.visible = false;
    const oid = this.wcOppId();
    if (!W.seeded || W.oppId !== oid || W.div !== WC.div || W.meId !== ME()) this.wcCrowdSeed(oid);
    if (this.rafters) this.rafters.forEach((m, i) => { m.material.map = W.raftTex[i]; m.material.needsUpdate = true; });
    for (const o of [W.mesh, W.signMesh, W.garland]) o.visible = true;
    W.conf.visible = W.u.uGold.value >= 0;
    this.drawBanner();
  },
  wcCrowdInit() {
    const L = new THREE.TextureLoader(), d = this.base + WCC.dir, lin = (n, cb) => { const t = L.load(d + n, cb); t.colorSpace = THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t; };
    const C = this.wcC = { on: false, seeded: false, tex: {}, u: null };
    const plate = L.load(d + 'wc-stands-plate.webp'); plate.colorSpace = THREE.SRGBColorSpace; plate.anisotropy = 4; C.tex.plate = plate;
    C.tex.fans = lin('crowd-fans-atlas.webp'); C.tex.mask = lin('crowd-fans-mask2.webp');
    C.tex.signs = lin('crowd-signs-atlas.webp', () => { if (WC.on && !this.dead) this.drawSigns(); });
    C.tex.banner = L.load(d + 'wc-sawasdee-banner.webp'); C.tex.banner.colorSpace = THREE.SRGBColorSpace; C.tex.banner.anisotropy = 4;
    const gt = L.load(d + 'wc-garland.webp'); gt.colorSpace = THREE.SRGBColorSpace; gt.wrapS = THREE.RepeatWrapping; gt.repeat.x = 14; C.tex.garland = gt;
    for (const n of ['wc_crowd_bed', 'wc_drumroll', 'wc_wave']) this.sfx.loadOne(n, this.sfx.base + n + '.mp3');
    // flag rects per body and flag pose (crowd-fans-layout.json flag_rects_uv, cell UV, origin bottom-left)
    const FR = { '5,0': [.4219, .8203, .8047, .9727], '6,0': [.5703, .8008, .9219, .957], '13,0': [.4297, .8281, .7969, .9727], '14,0': [.5703, .8086, .9141, .9609], '5,1': [.4766, .8164, .8672, .9727], '6,1': [.625, .7969, .9844, .957],
      '13,1': [.4766, .8125, .8828, .9727], '14,1': [.625, .793, 1, .957], '5,2': [.3906, .8203, .7812, .9727], '6,2': [.5391, .8008, .8984, .9609], '13,2': [.4219, .832, .7812, .9727], '14,2': [.5625, .8086, .8984, .9609],
      '5,3': [.3359, .8086, .7578, .9727], '6,3': [.4766, .7891, .8672, .9609], '13,3': [.3125, .7969, .7578, .9727], '14,3': [.4609, .7773, .8672, .9609], '5,4': [.4297, .8164, .8203, .9727], '6,4': [.5703, .7969, .9375, .9609],
      '13,4': [.4453, .8125, .8516, .9727], '14,4': [.5938, .7891, .9766, .957], '5,5': [.4766, .8242, .8516, .9727], '6,5': [.6172, .8047, .9688, .9609], '13,5': [.4219, .8203, .8125, .9727], '14,5': [.5625, .7969, .9297, .9609],
      '5,6': [.3672, .8086, .7812, .9727], '6,6': [.5156, .7852, .8984, .9609], '13,6': [.4766, .8242, .8516, .9727], '14,6': [.6172, .8047, .9688, .9609], '5,7': [.4141, .8164, .8125, .9727], '6,7': [.5625, .793, .9297, .9609],
      '13,7': [.3672, .8047, .7891, .9727], '14,7': [.5156, .7852, .9141, .9609] };
    const flagR = []; for (let b = 0; b < 16; b++) for (const pz of [5, 6]) { const r = FR[(pz + 8 * (b >> 3)) + ',' + (b & 7)]; flagR.push(new THREE.Vector4(r[0], r[1], r[2], r[3])); }
    const V = (v) => ({ value: v });
    C.u = { uT: V(0), uRm: V(0), uExc: V(0), uWaveX: V(-9), uStomp: V(0), uWai: V(0), uGold: V(-1), uGo: V(-100), uErupt: V(new THREE.Vector4(0, 9, -100, 0)), uOhh: V(new THREE.Vector2(9, -100)),
      uStand: V(new THREE.Vector2(9, -100)), uUp: V(this.bd.u.clone()), uNrm: V(new THREE.Vector3(0, SINP, COSP)), uFlagR: V(flagR), tA: V(C.tex.fans), tM: V(C.tex.mask), tS: V(C.tex.signs),
      uLight: V(new THREE.Vector3(1.0, 0.95, 0.86).multiplyScalar(0.9)) };
    // seats: fixed positions (jittered so the rows never read as a grid), stair aisles left empty, instance order shuffled so a budget halving drops seats evenly
    const rs = wcRand('wc-seats'), BW = this.bd.BW, BH = this.bd.BH, seats = [], p = new THREE.Vector3();
    WCC.rows.forEach(([fy, hf], ri) => {
      const h = hf * BH, step = h * 0.5 * 0.62 / BW, ais = ri < 3 ? WCC.aisUp : WCC.aisLo;
      for (let fx = -0.5 + step * (ri % 2 ? 0.5 : 0.25); fx < 0.5; fx += step) {
        const x = fx + (rs() - 0.5) * 0.6 * step; if (Math.abs(x) > 0.497 || ais.some(a => Math.abs(x - a) < 0.014)) continue;
        this.standPoint(x, fy, p, 0.12 + 0.07 * ri); seats.push({ fx: x, ri, h, x: p.x, y: p.y, z: p.z, front: ri === 2 || ri === 7 });
      }
    });
    for (let i = seats.length - 1; i > 0; i--) { const j = (rs() * (i + 1)) | 0; [seats[i], seats[j]] = [seats[j], seats[i]]; }
    C.seats = seats.slice(0, 1500); const N = C.seats.length;
    const base = new THREE.PlaneGeometry(1, 1), inst = (n, attrs) => { const g = new THREE.InstancedBufferGeometry(); g.index = base.index; g.setAttribute('position', base.attributes.position); g.setAttribute('uv', base.attributes.uv); for (const [k, s] of attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * s), s)); g.instanceCount = n; return g; };
    C.geo = inst(N, [['aSeat', 4], ['aCell', 4], ['aMisc', 4], ['aKit1', 3], ['aKit2', 3], ['aSkin', 3], ['aHair', 3], ['aF1', 3], ['aF2', 3], ['aF3', 3]]);
    C.mesh = new THREE.Mesh(C.geo, new THREE.ShaderMaterial({ uniforms: C.u, vertexShader: WCC_FAN_VS, fragmentShader: WCC_FAN_FS }));
    C.mesh.frustumCulled = false; C.mesh.renderOrder = 2; C.mesh.visible = false; this.standsG.add(C.mesh);
    C.signGeo = inst(Math.ceil(N / 7), [['aSeat', 4], ['aMisc', 4], ['aSign', 2]]);
    C.signMesh = new THREE.Mesh(C.signGeo, new THREE.ShaderMaterial({ uniforms: C.u, vertexShader: WCC_SIGN_VS, fragmentShader: WCC_SIGN_FS }));
    C.signMesh.frustumCulled = false; C.signMesh.renderOrder = 2; C.signMesh.visible = false; this.standsG.add(C.signMesh);
    // marigold and jasmine along the lower tier's front rail (a welcome touch on rails only, never on people)
    C.garland = new THREE.Mesh(GEO.plane, new THREE.MeshBasicMaterial({ map: gt, transparent: true, depthWrite: false, color: '#e2dcd2' }));
    C.garland.rotation.x = -PITCH; C.garland.renderOrder = 3; C.garland.visible = false; this.standsG.add(C.garland);
    { const n = 14, w = BW, hh = w / n / 4; this.standPoint(0, 0.877, p, 0.72); C.garland.position.copy(p).addScaledVector(this.bd.u, -hh / 2); C.garland.scale.set(w, hh, 1); }
    // confetti for the gold medal in every nation's colors (600, phones 250, reduced motion 40 with no flutter)
    const nc = this.mobile ? 250 : 600; C.confGeo = inst(nc, [['aR', 4], ['aC', 3]]);
    { const rc = wcRand('wc-confetti'), cols = []; for (const k in WC_NAT) for (const c of WC_NAT[k].colors.slice(0, 3)) if (c.toUpperCase() !== '#FFFFFF') cols.push(c); cols.push('#D8B35A', '#D8B35A', '#FFFFFF');
      const R = C.confGeo.attributes.aR.array, Cc = C.confGeo.attributes.aC.array, col = new THREE.Color();
      for (let i = 0; i < nc; i++) { R.set([rc(), rc(), rc(), rc()], i * 4); col.set(cols[(rc() * cols.length) | 0]); Cc.set([col.r, col.g, col.b], i * 3); } }
    C.confN = nc;
    C.conf = new THREE.Mesh(C.confGeo, new THREE.ShaderMaterial({ uniforms: { uT: C.u.uT, uGold: C.u.uGold, uRm: C.u.uRm }, vertexShader: WCC_CONF_VS, fragmentShader: WCC_CONF_FS, side: THREE.DoubleSide }));
    C.conf.frustumCulled = false; C.conf.renderOrder = 5; C.conf.visible = false; this.scene.add(C.conf);
    // the rafter banners: plain vertical banners in each finalist nation's colors (stripes only), Team USA left, the opponent right
    if (this.rafters) { C.raftMap0 = this.rafters[0].material.map; C.raftTex = [0, 1].map(() => canvasTex(128, 384, () => { }, this.texQ)); }
    return C;
  },
  wcCrowdSeed(oid) {
    // sections by nation (CROWD-SPEC 3): USA behind the home bench (screen left), the opponent behind theirs (right), every other nation sprinkled
    // through the middle in blocks of 3 to 8; Thai hosts about 12% of every section; skin, hair and bodies drawn the same way in every section
    const C = this.wcC; C.seeded = true; C.oppId = oid; C.div = WC.div;
    const me = ME(); C.meId = me;   // the home section is the player's nation (Team USA by default)
    const r = wcRand('wc-crowd:' + (oid || 'none') + ':' + (WC.div || '') + (me === 'usa' ? '' : ':' + me)), keys = WC_ATLAS, pick = (a) => a[(r() * a.length) | 0];
    const others = Object.keys(WC_NAT).filter(k => k !== me && k !== oid), away = oid || 'world', col = new THREE.Color();
    for (let i = others.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [others[i], others[j]] = [others[j], others[i]]; }
    // sprinkle blocks along each row, left to right
    const nat = new Array(C.seats.length), byRow = {};
    C.seats.forEach((s, i) => { (byRow[s.ri] = byRow[s.ri] || []).push(i); });
    let oi = (r() * others.length) | 0;
    for (const ri in byRow) {
      const idx = byRow[ri].sort((a, b) => C.seats[a].fx - C.seats[b].fx); let left = 0, cur = 'world';
      for (const i of idx) {
        const s = C.seats[i], q = r();
        if (s.fx < -0.2) nat[i] = q < 0.78 ? me : pick(others);
        else if (s.fx > 0.2) nat[i] = q < 0.72 ? away : pick(others);
        else { if (left <= 0) { left = 3 + ((r() * 6) | 0); cur = r() < 0.2 ? 'world' : others[oi++ % others.length]; } left--; nat[i] = cur; }
      }
    }
    const sec = (fx) => fx < -0.2 ? 0 : (fx > 0.2 ? 1 : 2);
    const flagCard = (id) => { const i = keys.indexOf(id); return i < 0 ? WCC.uni[0] : [i % 8, 6 + ((i / 8) | 0)]; };   // nations added 12/6 have no atlas card
    const pools = {}, cnt = {}, poolOf = (k) => {
      if (!pools[k]) {
        let a;
        if (k === 'host') a = WCC.host.concat(WCC.cheers.tha, [[3, 4], [7, 4]]);
        else if (k === 'world') a = WCC.uni.slice();
        else { const i = keys.indexOf(k); a = (WCC.cheers[k] || []).concat(i < 0 ? [] : [flagCard(k)], i >= 0 && i < 16 ? [[i % 8, 10 + ((i / 8) | 0)]] : [], WCC.uni.filter(() => r() < 0.5)); if (!a.length) a = WCC.uni.slice(); }
        for (let i = a.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
        pools[k] = a; cnt[k] = 0;
      }
      return pools[k][cnt[k]++ % pools[k].length];
    };
    const A = C.geo.attributes, signs = [];
    const set3 = (attr, i, hex) => { col.set(hex); attr.array[i * 3] = col.r; attr.array[i * 3 + 1] = col.g; attr.array[i * 3 + 2] = col.b; };
    C.seats.forEach((s, i) => {
      let who = nat[i]; const hq = r(), host = hq < 0.12 ? (r() < 0.4 ? 'vol' : 'tha') : null; if (host === 'tha') who = 'tha';
      if (who === 'tha' && oid === 'tha' && s.fx > 0.2 && !host && r() < 0.3) { /* the Thailand away end: hosts and fans together */ }
      let k1, k2;
      if (host === 'vol') { k1 = WCC.vol[0]; k2 = WCC.vol[1]; }
      else if (who === 'world') { const g = r() < 0.5; k1 = g ? '#1E8C8A' : '#D8B35A'; k2 = g ? '#D8B35A' : '#0F5C5E'; }
      else { const c = WC_NAT[who].colors; k1 = c[0]; k2 = c[2].toUpperCase() !== '#FFFFFF' ? c[2] : c[1]; }
      const F = host === 'vol' || who === 'world' ? null : WCC.flags[who];
      let body = (r() * 16) | 0; if (body === 8 && !s.front) body = 9; if (s.front && r() < 0.05) body = 8;
      const q = r(); let role = 0;
      if (host === 'vol') role = q < 0.12 ? 4 : 3;
      else if (q < 1 / 11) role = 4;
      else if (q < 1 / 11 + 0.1 && F) role = 2;
      else if (q < 1 / 11 + 0.35) role = 1;
      const flip = role === 2 || role === 4 ? 0 : (r() < 0.5 ? 1 : 0);
      A.aSeat.array.set([s.x, s.y, s.z, s.h], i * 4);
      A.aCell.array.set([body & 7, body >= 8 ? 8 : 0, flip, role], i * 4);
      A.aMisc.array.set([sec(s.fx), r(), F ? F[0] : 5, s.fx], i * 4);
      set3(A.aKit1, i, k1); set3(A.aKit2, i, k2); set3(A.aSkin, i, pick(WCC.skin)); set3(A.aHair, i, WCC.hair[Math.min(8, (r() * 8.35) | 0)]);
      const fc = F || [5, k1]; set3(A.aF1, i, fc[1]); set3(A.aF2, i, fc[2] || fc[1]); set3(A.aF3, i, fc[3] || fc[1]);
      if (role === 4) signs.push([i, poolOf(host ? 'host' : who)]);
    });
    for (const k in A) A[k].needsUpdate = true;
    signs.sort((a, b) => a[0] - b[0]); C.signHolder = signs.map(s => s[0]);
    const S = C.signGeo.attributes; signs.forEach(([i, cell], j) => { if (j * 4 >= S.aSeat.array.length) return; S.aSeat.array.set(A.aSeat.array.subarray(i * 4, i * 4 + 4), j * 4); S.aMisc.array.set(A.aMisc.array.subarray(i * 4, i * 4 + 4), j * 4); S.aSign.array.set(cell, j * 2); });
    C.signN = Math.min(signs.length, S.aSign.array.length / 2); for (const k in S) S[k].needsUpdate = true;
    C.geo.instanceCount = C.halved ? C.seats.length >> 1 : C.seats.length; this.wcSignCount();
    // rafter banners in the two finalists' colors
    if (C.raftTex) [me, oid].forEach((id, i) => C.raftTex[i].userData.redraw((c, w, h) => {
      // a hanging flag (turned a quarter, as flags hang); nations without a stripes-only flag in WCC.flags hang their kit colors in bands
      c.clearRect(0, 0, w, h); const shape = () => { c.beginPath(); c.moveTo(8, 18); c.lineTo(w - 8, 18); c.lineTo(w - 8, h - 50); c.lineTo(w / 2, h - 8); c.lineTo(8, h - 50); c.closePath(); };
      c.save(); shape(); c.clip(); c.translate(w, 18); c.rotate(Math.PI / 2); wcFlagPaint(c, id, h - 18, w); c.restore();
      c.lineWidth = 4; c.strokeStyle = '#D8B35A'; shape(); c.stroke(); c.fillStyle = '#D8B35A'; c.fillRect(0, 6, w, 12);
    }));
  },
  wcSignCount() { const C = this.wcC; if (!C || !C.signHolder) return; const n = C.geo.instanceCount; let k = 0; while (k < C.signN && C.signHolder[k] < n) k++; C.signGeo.instanceCount = k; },
  wcCrowdReact(kind) {
    // the moments (CROWD-SPEC 5): a catch-back eruption in the catcher's section, an "ohhh" (hands on heads) for the section that lost a player,
    // the section standing for a set win or a lead, and the wave around the arena on a USA set win. Nobody jeers, ever.
    const C = this.wcC; if (!C || !C.on || !this.bd) return; const U = C.u, t = this.frame / 60;
    if (kind === 'catch' || kind === 'clutch' || kind === 'oppcatch') {
      const team = kind === 'oppcatch' ? 1 : 0, B = this.balls && this.balls.find(b => b.state === 'held' && b.holder && b.holder.team === team && b.squash > 0.5);
      const fx = Math.max(-0.45, Math.min(0.45, (B ? B.holder.x : (team ? 6 : -6)) / this.bd.BW));
      U.uErupt.value.set(fx, team, t, 0);
      if (this.signs) for (const sg of this.signs) if (sg.g.visible && Math.abs(sg.bx / this.bd.BW - fx) < 0.18) sg.wig = 1;
    } else if (kind === 'minus' || kind === 'bigminus') U.uOhh.value.set(0, t);
    else if (kind === 'plus' || kind === 'bigplus') U.uOhh.value.set(1, t);
    else if (kind === 'lead' || kind === 'tide' || kind === 'bigmoment') U.uStand.value.set(0, t);
    else if (kind === 'opplead' || kind === 'opptide' || kind === 'oppbig') U.uStand.value.set(1, t);
    else if (kind === 'gamewin') { U.uStand.value.set(0, t); this.wcCrowdWave(); }
    else if (kind === 'gamelose') { U.uStand.value.set(1, t); if (Math.random() < 0.35) C.waveAt = t + 2 + Math.random() * 2; }
  },
  wcCrowdWave() {
    const C = this.wcC; if (!C || !C.on || this.rm || this.phase === 'play') return; const t = this.frame / 60;
    if (t - (C.lastWave || -99) < 20) return; C.lastWave = t; C.waveT0 = t; this.sfx.wcWave();
  },
  updateWcCrowd() {
    const C = this.wcC; if (!C || !C.on) return;
    const U = C.u, t = this.frame / 60; U.uT.value = t; U.uRm.value = this.rm ? 1 : 0; U.uExc.value = this.exc || 0;
    // Opening Rush: a drum-roll stomp through the line-up (volunteers give the wai), then everyone jumps at GO
    const lu = this.phase === 'lineup' && !this.wcResume, lt = this.lineT || 0;
    if (lu) { if (!C.lu) { C.lu = true; this.sfx.wcDrum(2.2 - Math.max(0, (90 - lt) / 60)); } U.uStomp.value = Math.min(1, Math.max(0, (lt - 30) / 60)); U.uWai.value = lt < 60 ? 1 : 0; }
    else { if (C.lu && this.phase === 'play') U.uGo.value = t; C.lu = false; U.uStomp.value = 0; U.uWai.value = 0; }
    // the wave: a band 0.08 plate-widths wide runs left to right in 2.4 s (never during play)
    if (C.waveAt && t >= C.waveAt) { C.waveAt = 0; this.wcCrowdWave(); }
    if (C.waveT0 != null) { const x = -0.5 + (t - C.waveT0) / 2.4; if (x > 0.76 || this.phase === 'play') { C.waveT0 = null; U.uWaveX.value = -9; } else U.uWaveX.value = x; }
    // gold medal: everyone up, confetti in every nation's colors, the hosts' wai, then the wave
    const gold = this.phase === 'result' && this.$.card && this.$.card.classList.contains('is-cer') && !!this.$.card.querySelector('.fbg-wc-cer.gold');
    if (gold && U.uGold.value < 0) { U.uGold.value = t; C.conf.visible = true; C.confGeo.instanceCount = this.rm ? 40 : C.confN; C.waveAt = t + 2.6; C.lastWave = -99; }
    else if (!gold && U.uGold.value >= 0) { U.uGold.value = -1; C.conf.visible = false; }
    // budget: if the frame runs over 18 ms for 3 s, halve the fans (the instance order is shuffled, so seats thin out evenly)
    if (!C.halved) { C.slow = this.frameMs > 18 ? (C.slow || 0) + 1 : 0; if (C.slow > 180) { C.halved = true; C.geo.instanceCount = C.seats.length >> 1; this.wcSignCount(); this.qaLog && this.qaLog('wcCrowdHalved', { n: C.geo.instanceCount }); } }
  },
  wcPaintRibbon(c, w, h) {
    // LED ribbon boards in event teal and gold: TEAM USA at the home end, the opponent in its own color at the away end, BANGKOK 2026 · สวัสดี center
    c.fillStyle = '#0F5C5E'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(216,179,90,0.38)'; for (let x = 10; x < w; x += 72) for (const o of [0, 18]) { c.beginPath(); c.moveTo(x + o, 6); c.lineTo(x + o + 14, h / 2); c.lineTo(x + o, h - 6); c.lineTo(x + o + 8, h - 6); c.lineTo(x + o + 22, h / 2); c.lineTo(x + o + 8, 6); c.closePath(); c.fill(); }
    c.fillStyle = '#D8B35A'; c.fillRect(0, 0, w, 4); c.fillRect(0, h - 4, w, 4);
    c.textBaseline = 'middle'; c.textAlign = 'center';
    const txt = (t, x, col, size) => { c.font = font(size); const tw = c.measureText(t).width, pad = 26; c.fillStyle = '#0F5C5E'; c.fillRect(x - tw / 2 - pad, 6, tw + pad * 2, h - 12); c.lineWidth = 5; c.strokeStyle = '#07302f'; c.strokeText(t, x, h / 2 + 3); c.fillStyle = col; c.fillText(t, x, h / 2 + 3); };
    const L = w * 0.42, Rr = w * 0.58, oc = OPPC.sig && contrast(OPPC.sig, '#0F5C5E') >= 2.2 ? OPPC.sig : shade(OPPC.sig || '#ffffff', 0.5);
    const fit = (t, mw, size) => { c.font = font(size); const tw = c.measureText(t).width + 52; return tw > mw ? Math.floor(size * mw / tw) : size; }, hn = wcTeamName(ME());
    txt(hn, L * 0.5, '#fff7e8', fit(hn, L * 0.9, 54)); txt('BANGKOK 2026 · สวัสดี', w / 2, '#D8B35A', 40); txt('' + this.opp.name + '', Rr + (w - Rr) * 0.5, oc, 54);
  },
  wcDrawSigns() {
    // the 15 big signs, redrawn from the sign atlas (CROWD-SPEC 4.3): home end USA cheers and universal signs, the middle the sprinkle, the away end
    // the opponent's cheer and flag card. The opponent slots show the opponent's flag card and never fall back to THE GLITCHES' signs.
    const C = this.wcC, img = C && C.tex.signs && C.tex.signs.image && C.tex.signs.image.width ? C.tex.signs.image : null, keys = WC_ATLAS, oid = this.wcOppId(), me = ME();
    const card = (id) => { const i = keys.indexOf(id); return i < 0 ? [2, 4] : [i % 8, 6 + ((i / 8) | 0)]; };   // a nation added 12/6 has no flag card: a universal sign
    const home = (WCC.cheers[me] || [[3, 4], [6, 4]]).concat([card(me), [0, 4], [1, 4], [5, 4]]), mid = [[0, 5], [3, 4], [7, 4], [2, 4]];
    const away = oid ? (WCC.cheers[oid] || []).concat([card(oid), [6, 4], [4, 4], [1, 4]]) : [[7, 4], [6, 4], [3, 4], [4, 4], [2, 4]];
    const order = [0, 10, 1, 13, 2, 3, 11, 8, 4, 14, 5, 12, 6, 7, 9];
    this.signs.forEach((sg, i) => {
      const k = order.indexOf(i), ow = SIGNS[i] && SIGNS[i].who;
      const cell = (ow === '*p2' || ow === '*opp0' || ow === '*opp1') ? (oid ? card(oid) : [7, 4]) : (k < 6 ? home[k % home.length] : (k < 10 ? mid[(k - 6) % mid.length] : away[(k - 10) % away.length]));
      sg.tex.userData.redraw((c, w, h) => {
        c.clearRect(0, 0, w, h);
        c.fillStyle = '#5a3a22'; c.fillRect(w / 2 - 6, 134, 12, 82); c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(w / 2 + 2, 134, 4, 82);
        c.save(); c.translate(w / 2, 74); c.rotate(((sg.ph * 13) % 7 - 3) * 0.006);
        if (img) c.drawImage(img, cell[0] * 256, cell[1] * 128, 256, 128, -124, -62, 248, 124);
        else { c.fillStyle = '#fbfaf6'; c.fillRect(-120, -58, 240, 116); c.fillStyle = '#0F5C5E'; c.fillRect(-120, -58, 240, 12); c.fillStyle = '#D8B35A'; c.fillRect(-120, 46, 240, 12); c.fillStyle = '#0F5C5E'; c.font = font(44); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(k < 6 ? 'GO USA!' : 'WELCOME, WORLD!', 0, 2, 220); }
        c.restore();
      });
    });
  },
});

function drawPalm(c, w, h) {
  c.fillStyle = '#fff'; c.strokeStyle = '#fff';
  c.lineCap = 'round';
  c.lineWidth = 22; c.beginPath(); c.moveTo(w * 0.5, h); c.bezierCurveTo(w * 0.52, h * 0.7, w * 0.62, h * 0.45, w * 0.58, h * 0.2); c.stroke();
  for (let i = 0; i < 13; i++) {
    const a = -Math.PI * 0.95 + i / 12 * Math.PI * 0.9 + (i % 2) * 0.08; const L = 200 + (i % 3) * 30;
    const x0 = w * 0.58, y0 = h * 0.2;
    c.save(); c.translate(x0, y0); c.rotate(a);
    c.beginPath(); c.moveTo(0, 0);
    for (let j = 0; j <= 12; j++) { const t = j / 12; const x = t * L, y = Math.sin(t * Math.PI) * -18 + t * t * 60; const wd = (1 - t) * 26 + 4; c.lineTo(x, y - wd * (j % 2 ? 1 : 0.4)); }
    for (let j = 12; j >= 0; j--) { const t = j / 12; const x = t * L, y = Math.sin(t * Math.PI) * -18 + t * t * 60; const wd = (1 - t) * 22 + 3; c.lineTo(x, y + wd * (j % 2 ? 1 : 0.4)); }
    c.closePath(); c.fill(); c.restore();
  }
  c.beginPath(); c.arc(w * 0.58, h * 0.2, 22, 0, 7); c.fill();
}
function exprFor(a, g) {
  const s = a.state;
  if (s === 'ko' || a.role === 'gone' || a.role === 'outline') return s === 'ko' || a.role === 'gone' ? 'ko' : 'neutral';
  if (s === 'hitstun' || s === 'knock' || s === 'down' || s === 'drop') return 'ouch';
  if (s === 'catch' || s === 'block' || (g.phase === 'result' && g.result && (a.team === 0) === !!g.result.win)) return 'happy';
  if (s === 'windup' || s === 'pwind' || s === 'release' || s === 'prel' || s === 'run') return 'focus';
  if (s === 'catchready' || s === 'duck' || s === 'bobble') return 'shout';
  return 'neutral';
}
function drawBulbText(c, t, x, y, maxW, size) {
  // marquee letters made of glowing bulbs
  const off = document.createElement('canvas'); off.width = c.canvas.width; off.height = c.canvas.height; const o = off.getContext('2d');
  o.font = font(size); o.textAlign = 'center'; o.textBaseline = 'middle'; const tw = o.measureText(t).width; const sx = Math.min(1, maxW / tw);
  o.save(); o.translate(x, y); o.scale(sx, 1); o.fillStyle = '#fff'; o.fillText(t, 0, 0); o.restore();
  c.save(); c.translate(x, y); c.scale(sx, 1); c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = font(size);
  c.fillStyle = '#ffb347'; c.globalAlpha = 0.85; c.fillText(t, 0, 0); c.globalAlpha = 1; c.restore();
  const d = o.getImageData(0, 0, off.width, off.height).data, step = 9;
  c.shadowColor = '#ffc83d'; c.shadowBlur = 10;
  for (let yy = 4; yy < off.height; yy += step) for (let xx = 4; xx < off.width; xx += step) { if (d[(yy * off.width + xx) * 4 + 3] > 140) { c.fillStyle = (xx + yy) % 27 === 0 ? '#ffffff' : '#fff2c8'; c.beginPath(); c.arc(xx, yy, 4.1, 0, 7); c.fill(); } }
  c.shadowBlur = 0;
}
function pipsHTML(n, max) { let s = ''; for (let i = 0; i < max; i++) s += `<i class="${i < n ? '' : 'off'}"></i>`; return s; }
function fmtClock(c) { const m = Math.floor(c / 60), s = c % 60; return m + ':' + String(s).padStart(2, '0'); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------------------------------------------------------------- FIRST RUN (wc-ftue, Gordon 12/6: "really really think about the first 120 seconds ... so no one
// feels excluded, and they feel quick success that they are doing it right"). Spec: FTUE-SPEC.md. One big PLAY with smart defaults, then the first match
// teaches by doing, one verb at a time (run, grab, throw, catch, dodge), each prompt shown only when it applies and dismissed by doing it.
// The assists are invisible tuning for the first match only: they never change a rule (RULES and WC.R are untouched).
const FTUE_KEY = 'fbg-ftue';
const FTUE_LEGACY = ['fbg-edition', 'fbg-worlds-v1', 'fbg-weekend-v1', 'fbg-you', 'fbg-post-v1', 'fbg-lastq'];   // any of these means a returning player: skip it all
const FTUE_PRAISE = ['NICE HUSTLE', 'GOOD MOVES', 'THE CROWD LOVES IT', 'KEEP GOING', 'YOU BELONG HERE'];
Object.assign(Game.prototype, {
  ftueState() {
    if (this.ftueMem) return this.ftueMem;
    let v = null; try { v = localStorage.getItem(FTUE_KEY); if (!v) { v = FTUE_LEGACY.some(k => localStorage.getItem(k) != null) ? 'done' : 'new'; localStorage.setItem(FTUE_KEY, v); } } catch (e) { v = 'new'; }
    return (this.ftueMem = v);
  },
  ftueFirst() { return !!this.ftueReplay || this.ftueState() !== 'done'; },
  ftueDone() { this.ftueMem = 'done'; this.ftueReplay = false; try { localStorage.setItem(FTUE_KEY, 'done'); } catch (e) { } },
  ftueHome(kind) {
    // the whole first screen: one big PLAY, about 25 friendly words, choices one tap away but never required
    this.phase = 'title'; this.wkView = false; this.picking = false;
    this.$.card.classList.remove('is-picker', 'is-wk'); this.$.ov.classList.remove('picker');
    const wc = kind === 'wc';
    if (wc) { if (this.opts.worlds) this.root.classList.add('wc-home'); this.root.style.setProperty('--wc-arena', `url('${this.base}assets/art/wc/arena-empty.jpg')`); this.sfx.music('music_weekend'); }
    else this.sfx.music('music_menu');
    const art = wc ? this.base + 'assets/art/wc/keyart-' + ((window.innerHeight || 0) > (window.innerWidth || 0) ? '9x16' : '16x9') + '.jpg' : '';
    this.$.card.innerHTML = `<div class="fbg-ftue-home${wc ? ' wc' : ''}"${art ? ` style="background-image:linear-gradient(180deg, rgba(14,11,22,.1), rgba(14,11,22,.92) 72%), url('${art}')"` : ''}>
      <h2>${wc ? 'WORLD <em>CHAMPIONSHIPS</em>' : 'BOSS <em>RUSH</em>'}</h2>
      <p>${wc ? 'Play dodgeball for Team USA in Bangkok.' : 'Dodgeball, Sin City style.'} Never played? Perfect. We'll show you as you go.</p>
      <button class="fbg-btn fbg-ftue-play" type="button" aria-label="Play now${wc ? ' as Team USA' : ''}">PLAY</button>
      <small class="fbg-ftue-def">${wc ? 'Team USA · Mixed Foam · women and men on one team' : 'FINAL BOSS · a friendly first match'}</small>
      <button class="fbg-btn ghost fbg-ftue-more" type="button">${wc ? 'Choose a division' : 'More ways to play'}</button></div>`;
    const go = this.$.card.querySelector('.fbg-ftue-play');
    go.addEventListener('click', () => {
      this.sfx.ui('select'); if (readSnd() !== 'off' && !this.sfx.on) this.toggleSound(true);
      if (wc) { const div = 'mf'; this.wcEnter(div); this.wcT = this.wcNew(div); wcSave(this.wcT); this.wcStartMatch(); }
      else { this.wkMatch = null; this.quickOppId = 'shellebrities'; this.start(); }   // the friendliest boss team: "would rather sing than sting"
    });
    this.$.card.querySelector('.fbg-ftue-more').addEventListener('click', () => { this.sfx.ui('select'); this.ftueBrowse = true; if (wc) this.wcShowBoard(true); else this.showTitle(); });
    this.$.ov.hidden = false; this.checkRotate();
    try { go.focus({ preventScroll: true }); } catch (e) { }
  },
  ftueBegin() {
    // called from start(): the first match of a first run (or a replayed tutorial) gets the teaching and the assists
    this.ftue = this.ftueFirst() ? { on: true, step: 'move', wf0: -1, shown: '', promptAt: 0, lastGood: 0, throws: 0, hits: 0, catches: 0, catchSetups: 0, lob: null, protect: true, kos0: 0, incB: null, outSeen: false, rotTip: false } : null;
    this.root.classList.toggle('ftue-on', !!this.ftue);
  },
  ftueOn() { return !!(this.ftue && this.ftue.on); },
  ftueSec() { const f = this.ftue; return f && f.wf0 >= 0 ? ((this.wf || 0) - f.wf0) / 60 : 0; },
  ftuePrompt(step, head, line, btn) {
    // one prompt at a time, in its own lane above the controls; the button it names pulses (a ring, not a color), and it stays until the player does it
    let el = this.root.querySelector('.fbg-ftue'); if (!el) { el = document.createElement('div'); el.className = 'fbg-ftue'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); this.$.stage.appendChild(el); }
    const f = this.ftue, key = step + head;
    for (const b of ['move', 'throw', 'catch']) this.root.classList.toggle('ftue-' + b, btn === b);
    if (!head) { el.classList.remove('on'); f.shown = ''; return; }
    if (f.shown === key) return;
    f.shown = key; f.promptAt = performance.now();
    el.innerHTML = `<b>${esc(head)}</b>${line ? `<span>${esc(line)}</span>` : ''}`; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    this.say(head + (line ? '. ' + line : ''));
  },
  ftueCheer(head, sub, big) {
    // a success lands in several ways at once: banner, crowd, a sign wiggle, a haptic tick; the banner never sits on the prompt lane
    const f = this.ftue; if (f) f.lastGood = this.wf || 0;
    // its own lane (never on top of the GO overlay or another banner): a replaced cheer fades out first
    let el = this.root.querySelector('.fbg-ftue-cheer'); if (!el) { el = document.createElement('div'); el.className = 'fbg-ftue-cheer'; el.setAttribute('aria-hidden', 'true'); this.$.stage.appendChild(el); }
    el.className = 'fbg-ftue-cheer' + (big ? ' big' : ''); el.innerHTML = `<b>${esc(head)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`; void el.offsetWidth; el.classList.add('on');
    clearTimeout(this._ftueCheerT); this._ftueCheerT = setTimeout(() => el.classList.remove('on'), big ? 1900 : 1300);
    this.say(head + (sub ? '. ' + sub : ''));
    this.sfx.roar(big ? 0.9 : 0.45); this.cheer('*go'); this.haptic(big ? [20, 30, 40] : 14);
    if (this.signs) for (const sg of this.signs) if (Math.random() < (big ? 0.6 : 0.25)) sg.wig = 1;
  },
  ftueInput(ui) {
    // a newcomer's THROW on a ball that has not cleared the line would be a DEAD BALL and a buzzer: hold the input and point the way instead
    if (!this.ftueOn() || !ui.throw) return ui;
    const u = this.user; if (u && u.held && !u.held.cleared && !ui.pass) { ui.throw = false; this.ftue.shown = ''; this.ftuePrompt('clear', 'RUN BACK FIRST', 'Carry the ball back behind your line, then throw', 'move'); }
    return ui;
  },
  ftueProtect() { const f = this.ftue; return !!(f && f.on && f.protect); },
  ftueTick() {
    const f = this.ftue, u = this.user; if (!f || !f.on || this.phase !== 'play' || this.paused) return;
    if (f.wf0 < 0) { f.wf0 = this.wf || 0; f.lastGood = f.wf0; f.kos0 = this.stats.kos; }
    const sec = this.ftueSec(), touch = this.root.classList.contains('has-touch');
    if (!u || u.role !== 'in') {
      if (!f.outSeen) { f.outSeen = true; this.ftuePrompt('out', '', ''); }
      return;
    }
    if (f.outSeen && u.role === 'in') { f.outSeen = false; this.ftueCheer("YOU'RE STILL IN IT", 'Now you play as #' + u.num); }
    // one prompt per frame, chosen by priority (later wins): run, grab another, run back, throw, catch-ready, catch, dodge
    let want = null;
    const inc = this.incomingFor(u);
    // 1. MOVE + GRAB: run to a ball. After 5 s with no ball, a teammate passes one over (a real pass, the teammate's choice)
    if (!u.held && f.throws === 0) {
      want = ['move', 'RUN TO A BALL', touch ? 'Drag your thumb on the left side' : 'Arrow keys or WASD to run', 'move'];
      if (sec > 5 && !f.passAsked) {
        const mate = this.inPlayers(u.team).find(m => m !== u && m.held && m.held.cleared && this.aiPlays(m));
        if (mate) { f.passAsked = true; mate.ai.plan = { k: 'pass', to: u }; mate.ai.t = 0; mate.ai.delay = 6; this.pop(mate, 'HERE YOU GO!', 'small gold'); }
      }
    }
    if (u.held && !f.gotIt) { f.gotIt = true; this.ftueCheer('GOT IT!', 'You have a ball'); }
    // the throw just left: watch where it went (a miss is "close", never a shame)
    if (f.myBall && f.myBall.state !== 'flight' && f.myBall.state !== 'held') {
      const hit = f.myBall.ftueHit; f.myBall = null;
      if (!hit) this.ftueCheer('CLOSE!', 'Grab another one and try again');
    }
    if (!u.held && f.throws > 0 && f.hits === 0 && !f.myBall) want = ['move2', 'GRAB ANOTHER BALL', 'Any ball on your side', 'move'];
    // 2. CLEAR + THROW, until the first hit
    if (u.held && f.hits === 0) want = u.held.cleared ? ['throw', 'TAP THROW', touch ? 'We aim for you' : 'J or Space. We aim for you', 'throw'] : ['clear', 'RUN BACK', 'Carry it behind your line, then throw', 'move'];
    // 3. CATCH: after the first hit (or 20 s), one opponent lobs a slow, telegraphed throw at you (up to 3 tries)
    if (f.protect && (f.hits > 0 || sec > 20)) f.protect = false;
    if (!f.protect && f.catches === 0 && !f.lob && !f.lobBall && f.catchSetups < 3 && !u.held && this.rushT >= RULES.rushF && (this.wf || 0) > (f.lobWait || 0)) {
      const th = this.inPlayers(1 - u.team).filter(a => a.held && a.held.cleared && a.oob === 0 && this.aiPlays(a)).sort((p, q) => Math.abs(p.z - u.z) - Math.abs(q.z - u.z))[0];
      if (th) { f.lob = th; f.lobT = this.wf || 0; f.catchSetups++; th.ftueLob = true; th.syncTarget = u; th.ai.plan = { k: 'throw' }; th.ai.t = 0; th.ai.delay = 50; this.pop(th, 'HEADS UP!', 'small gold'); }
    }
    if (f.lob && !f.lobBall && (f.lob.role !== 'in' || !f.lob.held || (this.wf || 0) - f.lobT > 300)) { f.lob.ftueLob = false; f.lob.syncTarget = null; f.lob = null; }
    if (f.lob && !f.lobBall && !u.held) want = ['catchwait', 'GET READY TO CATCH', 'A slow ball is coming your way', 'catch'];
    if (inc && inc.ftueSlow) { want = ['catch', 'TAP CATCH!', 'Tap it as the ball reaches you', 'catch']; if (!inc.ftueSlowed && !this.rm) { inc.ftueSlowed = true; this.slowS = Math.max(this.slowS, 0.5); } }
    if (f.lobBall && f.lobBall.state !== 'flight') {
      const caught = f.lobBall.holder === u; f.lobBall = null; f.lob = null; f.lobWait = (this.wf || 0) + 240;
      if (!caught && u.role === 'in') this.ftueCheer('GOOD TRY!', 'Another one is coming soon');
    }
    // 4. DODGE: after the first catch, the next throw at you teaches moving out of the way (catching it is fine too)
    if (inc && !inc.ftueSlow && f.catches > 0 && !f.dodged) { f.incB = inc; want = ['dodge', 'MOVE TO DODGE', 'or tap CATCH', 'move']; }
    if (f.incB && f.incB.state !== 'flight') { const B = f.incB; f.incB = null; if (u.role === 'in' && !B.ftueCaught && B.holder !== u && !f.dodged) { f.dodged = true; this.ftueCheer('DODGED!', 'Quick feet'); } }
    if (want) this.ftuePrompt(want[0], want[1], want[2], want[3]); else this.ftuePrompt('', '');
    // teammates' outs are your team's success too
    if (this.stats.kos > f.kos0) { const n = this.stats.kos - f.kos0; f.kos0 = this.stats.kos; if ((this.wf || 0) - f.lastGood > 90 && n) this.ftueCheer('TEAM HIT!', "That's your team"); }
    // never 10 s without something good: a real cheer for real hustle
    if ((this.wf || 0) - f.lastGood > 420) { f.praise = (f.praise || 0) + 1; this.ftueCheer(FTUE_PRAISE[f.praise % FTUE_PRAISE.length], ''); }
    // the rotate suggestion comes gently, once, after the first catch, as a tip (never a wall) in portrait
    if (!f.rotTip && f.catches > 0 && this.mobile && (window.innerHeight || 0) > (window.innerWidth || 0) * 1.05) { f.rotTip = true; this.pop(u, 'TIP: TURN SIDEWAYS FOR THE WHOLE COURT', 'tiny'); }
  },
  ftueOnRelease(a, B) {
    // the first throws: a sure-shot at a free target (nobody braced or holding a ball); the AI never sees it in time. The rules of the hit are unchanged
    const f = this.ftue; if (!f || !f.on) return;
    if (a === this.user && B.type !== 'pass') {
      f.throws++; f.myBall = B; this.ftuePrompt('', '');
      if (f.hits === 0 && f.throws <= 4) B.ftueSure = true;
    }
    if (a.ftueLob && B.type !== 'pass' && B.target === this.user) { B.ftueSlow = true; B.ftueRel = this.wf || 0; f.lobBall = B; a.ftueLob = false; }
    else if (a.ftueLob) { a.ftueLob = false; if (f.lob === a) f.lob = null; }
  },
  ftueTarget(a, foes) {
    // the user's sure-shot goes at the easiest real target; the AI leaves the newcomer alone in the warm-up seconds
    if (!this.ftueOn()) return null;
    if (a === this.user && this.ftue.hits === 0) { const free = foes.filter(x => !x.held && x.state !== 'catchready'); const pool = free.length ? free : foes; return pool.slice().sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0]; }
    return null;
  },
  ftueCatchAssist(f, B) {
    // the set-up lob: a CATCH tap any time while it is in the air, facing any way, is a clean catch. The catch rule itself (catch = thrower out, teammate back) is unchanged
    if (!B.ftueSlow || f !== this.user || f.held) return false;
    if (f.catchF > 0 && f.catchF >= (B.ftueRel || 0) - 10) { B.ftueCaught = true; this.doCatch(f, B, true); return true; }   // any CATCH tap while the lob is in the air
    return false;
  },
  ftueOnCatch(f, back) {
    const F = this.ftue; if (!F || !F.on || f !== this.user) return;
    F.catches++; this.ftuePrompt('', '');
    if (F.catches === 1) setTimeout(() => { if (this.phase === 'play') this.ftueCheer('CATCH!', back ? 'Your teammate is back in!' : 'The thrower is out!', true); }, this.rm ? 200 : 700);
  },
  ftueOnHit(thrower, B) {
    const F = this.ftue; if (!F || !F.on || thrower !== this.user) return;
    F.hits++; B.ftueHit = true;
    if (F.hits === 1) setTimeout(() => { if (this.phase === 'play') this.ftueCheer('NICE HIT!', "They're out. You did that!", true); }, this.rm ? 150 : 500);
  },
  ftueUserOut() {
    const F = this.ftue; if (!F || !F.on) return;
    this.ftueCheer("YOU'RE OUT", 'It happens to everyone. A catch brings you back');
    if (F.lob) { F.lob.ftueLob = false; F.lob.syncTarget = null; F.lob = null; }
  },
  ftueEnd() {
    // the first match is over: the flag is saved, so a returning player never sees any of this again (Replay tutorial in the pause menu brings it back)
    const F = this.ftue; if (!F || !F.on) return;
    F.on = false; this.ftueLast = { hits: F.hits, catches: F.catches, throws: F.throws }; this.ftueDone();
    this.root.classList.remove('ftue-on', 'ftue-move', 'ftue-throw', 'ftue-catch'); const el = this.root.querySelector('.fbg-ftue'); if (el) el.classList.remove('on');
  },
  ftueResults() {
    // the first result card leads with what you did, kindly, then (in portrait only) a gentle tip to turn the phone
    const L = this.ftueLast; if (!L || this.phase !== 'result') return; this.ftueLast = null;
    const h = this.$.card.querySelector('h2'); if (!h) return;
    if (/TRY/.test(h.textContent)) h.innerHTML = 'GREAT <em>FIRST MATCH</em>';
    const pl = (n, a, b) => n + ' ' + (n === 1 ? a : b);
    const p = document.createElement('p'); p.className = 'fbg-ftue-res';
    p.innerHTML = `<b>Your first match:</b> ${pl(L.hits, 'hit', 'hits')}, ${pl(L.catches, 'catch', 'catches')}. You're a dodgeball player now.`;
    h.insertAdjacentElement('afterend', p);
    if (this.mobile && (window.innerHeight || 0) > (window.innerWidth || 0) * 1.05) { const t = document.createElement('p'); t.className = 'fbg-ftue-rot'; t.textContent = 'Tip: turn your phone sideways to see the whole court.'; p.insertAdjacentElement('afterend', t); }
  },
  ftueSCLineup() {
    // Sin City, first game of a first run: the ro-sham-bo card is skipped and the newcomer's team rushes the 3 balls (a random draw, fixed in their favor once)
    this.rpsWinner = 0; this.placeRushBalls(0);
    this.phase = 'lineup'; this.lineT = 0;
    this.popCenter('READY', 'big', 0.45, 0.75); this.sfx.vo('vo_ready', 2); this.ref('Your team has 3 balls. On GO, run to a ball on your right'); this.showLanes(true);
  },
  ftueReplayNow() { this.ftueReplay = true; this.sfx.ui('select'); this.paused = false; this.start(); },
});
{ const _sr = Game.prototype.showResults; Game.prototype.showResults = function () { _sr.call(this); this.ftueResults(); }; }

// ---------------------------------------------------------------- public API
let G = null;
Object.assign(Game.prototype, {
  // ATHLETIC IDLE (Gordon 12/6: "more athletic variety in their idle animation loops... they seem unnaturally similar").
  // Every player owns a base ready stance picked by role or play style (MOVES.md / TARGETING.md: crouched and set, hands near the knees on the
  // back line, catchers with soft hands out), a second stance they drift into in lulls, their own build jitter, and their own fidgets on their
  // own clock. Weight shifts mix three incommensurate frequencies with a per-player leg bias, so nothing reads as a sine. Visual only:
  // position, hitboxes and timing are untouched (the hip sway is a render offset, like the gaze feet). Reduced motion: half amplitude, fewer fidgets.
  idleInit(a) {
    const H = (k) => hash01(a.key + ':' + a.team + ':' + a.num + ':' + k);
    const role = String((WC.on && a.def && a.def.role) || a.arch || '').toLowerCase();
    const prim = /rush/.test(role) ? 'coiled' : /block/.test(role) ? 'wide' : /catch/.test(role) ? 'hands' : /power|strong/.test(role) ? 'stagger'
      : /clos|command/.test(role) ? 'calm' : /capt/.test(role) ? 'defender' : /dodg/.test(role) ? 'shuffle' : /boss|star/.test(role) ? 'wide'
      : IDLE_STANCES[Math.floor(H('p') * IDLE_STANCES.length)];
    const pool = IDLE_STANCES.filter(s => s !== prim && s !== 'knees'), sec = pool[Math.floor(H('s') * pool.length)];
    let seed = Math.floor(H('r') * 2147483646) + 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;   // per-player, so the idle never touches gameplay randomness
    a.idl = { prim, sec, cur: prim, nxt: prim, mix: 1, hold: 0, rnd, fid: null, fidT: 0, fidNext: 40 + Math.floor(H('f') * 200),
      leg: H('l') < 0.5 ? -1 : 1, knees: H('k') < 0.4, lu: ['coiled', 'stagger', 'wide', 'knees', 'defender'][Math.floor(H('lu') * 5)], hand: H('h') < 0.5 ? 0 : 1, hip: H('hp') < 0.55, depth: 0.88 + 0.24 * H('d'), width: 0.85 + 0.3 * H('w'), arm: (H('a') - 0.5) * 0.24,
      fq: [0.17 + 0.08 * H('f1'), 0.41 + 0.15 * H('f2'), 0.83 + 0.3 * H('f3')], ph: [H('p1') * 6.28, H('p2') * 6.28, H('p3') * 6.28], tempo: 0.85 + 0.3 * H('t'),
      fids: IDLE_FIDGETS.slice().sort((x, y) => H('o' + x) - H('o' + y)).slice(0, 5) };
    return a.idl;
  },
  stancePose(a, name, L, t) {
    const p = this.bp(a), d = L.depth, w = L.width, g = L.leg, r = L.arm;
    const set = (o) => Object.assign(p, o);
    switch (name) {
      case 'wide': set({ hipY: -0.21 * d, kn: [1.35 * d, 1.3 * d], hp: [-0.86 * d, -0.82 * d], spread: [0.36 * w, 0.38 * w], lean: 0.5, sh: [-0.7 + r, 0.5, -0.66 + r, 0.48], el: [-0.85, -0.8], head: -0.32 }); break;
      case 'stagger': { const f = g > 0 ? 1 : 0, b = 1 - f; p.hp = [0, 0]; p.kn = [0, 0]; p.hp[f] = -1.0 * d; p.kn[f] = 1.05 * d; p.hp[b] = -0.2; p.kn[b] = 0.75 * d;
        set({ hipY: -0.12 * d, spread: [0.14 * w, 0.12 * w], lean: 0.36, twist: 0.14 * g, sh: [-0.95 + r, 0.3, -0.55 + r, 0.32], el: [-1.15, -0.75], head: -0.22 }); break; }
      case 'loose': { const b = Math.max(0, Math.sin(t * 6.283 * 1.9 * L.tempo)); set({ hipY: -0.04 + 0.025 * b, kn: [0.42 - 0.12 * b, 0.46 - 0.12 * b], hp: [-0.28, -0.3], spread: [0.16 * w, 0.17 * w], lean: 0.16, sh: [-0.32 + r, 0.22, -0.4 + r, 0.2], el: [-0.85, -1.0], sq: 1 + 0.015 * b, head: -0.05 }); break; }
      case 'knees': set({ hipY: -0.1, kn: [0.78, 0.74], hp: [-0.95, -0.92], spread: [0.2 * w, 0.2 * w], lean: 0.88, sh: [-0.3, 0.2, -0.34, 0.22], el: [-0.28, -0.32], head: -0.55 }); break;   // hands on knees, eyes up
      case 'defender': set({ hipY: -0.15 * d, kn: [1.05 * d, 1.0 * d], hp: [-0.66 * d, -0.64 * d], spread: [0.3 * w, 0.3 * w], lean: 0.38, sh: [-0.55 + r, 1.05, -0.5 + r, 1.0], el: [-0.45, -0.5], head: -0.3 }); break;
      case 'hands': set({ hipY: -0.13 * d, kn: [0.95 * d, 0.92 * d], hp: [-0.6 * d, -0.62 * d], spread: [0.22 * w, 0.22 * w], lean: 0.34, sh: [-1.12 + r, 0.36, -1.08 + r, 0.36], el: [-0.42, -0.46], head: -0.2 }); break;   // soft hands out
      case 'shuffle': { const s = Math.sin(t * 6.283 * 1.6 * L.tempo), u = Math.max(0, s), v = Math.max(0, -s);
        set({ hipY: -0.11 + 0.015 * Math.abs(s), kn: [0.85 + 0.35 * u, 0.85 + 0.35 * v], hp: [-0.55 - 0.25 * u, -0.55 - 0.25 * v], spread: [0.22 * w, 0.22 * w], lean: 0.3, sh: [-0.7 + 0.15 * s, 0.4, -0.7 - 0.15 * s, 0.4], el: [-1.0, -1.0], head: -0.18 });
        a.lifeOffT = (a.lifeOffT || 0) + 0.035 * s; break; }
      case 'coiled': { const f = g > 0 ? 0 : 1, b = 1 - f; p.hp = [0, 0]; p.kn = [0, 0]; p.hp[f] = -1.12 * d; p.kn[f] = 1.35 * d; p.hp[b] = -0.42; p.kn[b] = 1.0 * d;
        set({ hipY: -0.19 * d, spread: [0.12, 0.12], lean: 0.78, sh: f === 0 ? [0.55, 0.15, -0.6, 0.15] : [-0.6, 0.15, 0.55, 0.15], el: [-1.3, -1.3], head: -0.62 }); break; }   // sprinter, eyes on the center line
      case 'calm': set({ hipY: -0.05, kn: [0.48, 0.38], hp: [-0.3, -0.2], spread: [0.15 * w, 0.13 * w], lean: 0.18, side: 0.03 * g, sh: [-0.28 + r, 0.12, -0.24 + r, 0.12], el: [-0.55, -0.6], head: -0.08 }); break;
      case 'hip': set({ hipY: -0.07, kn: [0.62, 0.48], hp: [-0.36, -0.26], spread: [0.17 * w, 0.15 * w], lean: 0.24, side: -0.05, twist: -0.18, sh: [-0.5 + r, 0.28, -0.15, 0.42], el: [-0.9, -1.25], head: -0.12 }); break;   // ball cocked at the hip
      default: Object.assign(p, this.poseIdle(a));
    }
    return p;
  },
  idleTense(team) {
    // an opponent is winding up or a throw is live: everyone on this side sets (cached per frame)
    const c = this._tense || (this._tense = { f: -1, v: [0, 0] });
    if (c.f !== this.frame) { c.f = this.frame; c.v = [0, 1].map(t => this.all.some(o => o.active && o.team !== t && o.role === 'in' && (o.state === 'windup' || o.state === 'pwind' || o.state === 'pump')) || this.balls.some(b => b.state === 'flight' && b.team !== t) ? 1 : 0); }
    return c.v[team];
  },
  lerpPose(p, q, k) {
    for (const key of ['lean', 'twist', 'side', 'head', 'hipY', 'sq']) p[key] += (q[key] - p[key]) * k;
    for (let i = 0; i < 4; i++) p.sh[i] += (q.sh[i] - p.sh[i]) * k;
    for (let i = 0; i < 2; i++) { p.el[i] += (q.el[i] - p.el[i]) * k; p.hp[i] += (q.hp[i] - p.hp[i]) * k; p.kn[i] += (q.kn[i] - p.kn[i]) * k; p.spread[i] += (q.spread[i] - p.spread[i]) * k; }
    return p;
  },
  poseReady(a, ctx) {
    const L = a.idl || this.idleInit(a), t = this.frame / 60, A = this.rm ? 0.5 : 1;
    if ((ctx === 'lineup') !== !!L.inLu) { L.inLu = ctx === 'lineup'; L.hold = 0; if (L.mix < 1) { L.mix = 1; L.cur = L.nxt; } }
    const tense = ctx === 'lineup' ? 0.25 : this.idleTense(a.team), lull = !tense && !this.all.some(o => o.active && o.team !== a.team && o.held);
    // stance schedule: the primary most of the time, the secondary (or hands-on-knees in a lull) for a few seconds, never in sync
    if (--L.hold <= 0 && L.mix >= 1) {
      // the lineup: rushers coil, the rest set in their own ready (MOVES.md rush_pickup: bent over on the back line, hands near the knees)
      const luw = /coiled|wide|stagger|defender/.test(L.prim) ? L.prim : (L.lu === 'knees' && !L.knees ? 'stagger' : L.lu);
      const want = ctx === 'lineup' ? luw
        : L.cur !== L.prim ? L.prim : (lull && L.knees && L.rnd() < 0.35 ? 'knees' : (L.rnd() < 0.55 ? L.sec : L.prim));
      if (want !== L.cur) { L.nxt = want; L.mix = 0; }
      L.hold = Math.floor((want === L.prim ? 240 + 360 * L.rnd() : want === 'knees' ? 100 + 80 * L.rnd() : 120 + 150 * L.rnd()) / L.tempo);
    }
    let name = L.cur;
    if (a.held && L.hip) name = 'hip';
    let p = this.stancePose(a, name, L, t);
    if (L.mix < 1) {   // 0.6 s transition with a small anticipation dip at the midpoint (load, then settle)
      L.mix = Math.min(1, L.mix + 1 / 36); const k = L.mix * L.mix * (3 - 2 * L.mix);
      if (!(a.held && L.hip)) this.lerpPose(p, this.stancePose(a, L.nxt, L, t), k);
      p.hipY -= 0.05 * Math.sin(L.mix * Math.PI) * A; p.kn[0] += 0.18 * Math.sin(L.mix * Math.PI) * A; p.kn[1] += 0.18 * Math.sin(L.mix * Math.PI) * A;
      if (L.mix >= 1) L.cur = L.nxt;
    }
    if (a.held && !L.hip) { p.sh[2] = -0.9; p.sh[3] = 0.35; p.el[1] = -1.5; p.twist -= 0.12; }   // ball at the chest
    // tension: sink and bring the hands up toward set (TARGETING.md: crouched and set when a throw is coming)
    if (tense) { const k = 0.42 * tense; p.hipY -= 0.06 * k; p.kn[0] += 0.3 * k; p.kn[1] += 0.3 * k; p.lean += 0.06 * k; if (!a.held) { p.sh[0] += (-1.05 - p.sh[0]) * k; p.sh[2] += (-1.05 - p.sh[2]) * k; p.el[0] += (-0.5 - p.el[0]) * k; p.el[1] += (-0.5 - p.el[1]) * k; } }
    // weight shift: three mixed frequencies, biased to the player's favorite leg, moving the hips (a render offset) and loading one knee
    const f = L.fq, ph = L.ph, s = Math.sin(t * 6.283 * f[0] + ph[0]) * 0.62 + Math.sin(t * 6.283 * f[1] + ph[1]) * 0.28 + Math.sin(t * 6.283 * f[2] + ph[2]) * 0.1;
    const w = (s + 0.25 * L.leg) * (lull ? 1.25 : tense ? 0.5 : 1) * A, wl = Math.max(-1, Math.min(1, w));
    p.side += 0.055 * wl; p.hipY -= 0.014 * Math.abs(wl); p.kn[0] += 0.16 * Math.max(0, wl); p.kn[1] += 0.16 * Math.max(0, -wl);
    p.spread[0] += 0.04 * wl; p.spread[1] -= 0.04 * wl; a.lifeOffT = (a.lifeOffT || 0) + 0.045 * wl;
    // breathing, slightly faster when tense
    const br = Math.sin(t * 6.283 * (tense ? 0.45 : 0.28) * L.tempo + ph[1]); p.lean += 0.018 * br * A; p.sh[1] += 0.03 * br * A; p.sh[3] += 0.03 * br * A;
    // fidgets: each player has five of the eight, on their own clock; none while tense
    if (L.fid) {
      const F = L.fid, u = Math.min(1, ++L.fidT / F.n);
      if (tense && u < 0.7) L.fidT = Math.max(L.fidT, Math.floor(F.n * 0.7));   // cut it short and settle
      this.idleFidget(a, p, F.k, u, A, L);
      if (u >= 1) { L.fid = null; L.fidNext = Math.floor((lull ? 70 : 150) + (lull ? 160 : 260) * L.rnd() * (this.rm ? 2 : 1)); }
    } else if (!tense && --L.fidNext <= 0 && L.mix >= 1) { const k = L.fids[Math.floor(L.rnd() * L.fids.length)]; L.fid = { k, n: IDLE_FID_N[k] }; L.fidT = 0; }
    return p;
  },
  idleFidget(a, p, k, u, A, L) {
    const e = Math.sin(u * Math.PI) * A, i = a.held ? 0 : L.hand, j = 1 - i;   // envelope: ease in and out; i is the free (or favorite) hand
    switch (k) {
      case 'shoulders': { const c = u * 6.283 * 2; p.sh[1] += 0.18 * Math.cos(c) * e; p.sh[3] += 0.18 * Math.cos(c + 0.6) * e; p.sh[0] += 0.22 * Math.sin(c) * e; if (!a.held) p.sh[2] += 0.22 * Math.sin(c + 0.6) * e; p.head += 0.06 * e; break; }
      case 'wrists': p.sh[i * 2] += 0.55 * e; p.el[i] += (0.55 + 0.25 * Math.sin(u * 6.283 * 4)) * e; p.sh[i * 2 + 1] += 0.1 * Math.sin(u * 6.283 * 4) * e; break;
      case 'toetap': { const g = L.leg > 0 ? 1 : 0, tap = Math.max(0, Math.sin(u * 6.283 * 2)); p.hp[g] -= 0.25 * e; p.kn[g] += 0.45 * tap * e; break; }
      case 'sleeve': if (!a.held) { p.sh[j * 2] += (-1.35 - p.sh[j * 2]) * e; p.sh[j * 2 + 1] += (-0.55 - p.sh[j * 2 + 1]) * e; p.el[j] += (-1.85 - p.el[j]) * e; p.head += 0.12 * e; } break;   // tug the opposite sleeve
      case 'lookback': p.twist += 0.32 * (L.leg > 0 ? 1 : -1) * e; p.head -= 0.08 * e; break;
      case 'reset': { const dip = Math.sin(Math.min(1, u * 1.6) * Math.PI), pop = u > 0.62 ? Math.sin((u - 0.62) / 0.38 * Math.PI) : 0; p.hipY += (-0.11 * dip + 0.025 * pop) * A; p.kn[0] += 0.5 * dip * A; p.kn[1] += 0.5 * dip * A; p.hp[0] -= 0.25 * dip * A; p.hp[1] -= 0.25 * dip * A; break; }
      case 'kneebounce': { const b = Math.abs(Math.sin(u * Math.PI * 3)); p.kn[0] += 0.28 * b * e; p.kn[1] += 0.28 * b * e; p.hipY -= 0.035 * b * e; break; }
      case 'clap': if (!a.held) { const c = Math.abs(Math.sin(u * Math.PI * 2.5)); p.sh[0] += (-1.25 - p.sh[0]) * e; p.sh[2] += (-1.25 - p.sh[2]) * e; p.sh[1] = p.sh[1] * (1 - e) + 0.32 * c * e; p.sh[3] = p.sh[3] * (1 - e) + 0.32 * c * e; p.el[0] += (-0.55 - p.el[0]) * e; p.el[1] += (-0.55 - p.el[1]) * e; } break;
    }
  },
  poseBenchVar(a) {
    // out players: their own sideline stance (hands on hips, clapping, leaning, crouched), switching now and then; a catch still lifts the arms
    const L = a.idl || this.idleInit(a), t = this.frame / 60, A = this.rm ? 0.5 : 1;
    if (L.bench == null || --L.benchHold <= 0) { const opts = ['hips', 'clapper', 'leaner', 'croucher']; const first = L.bench == null; L.bench = first ? opts[Math.floor(hash01(a.key + 'bn' + a.team) * 4)] : (L.rnd() < 0.55 ? L.bench : opts[Math.floor(L.rnd() * 4)]); L.benchHold = 240 + Math.floor(300 * L.rnd()); }
    if (a.cheerT > 0) return this.poseBench(a);
    const p = this.bp(a), s = Math.sin(t * 6.283 * L.fq[0] + L.ph[0]) * 0.7 + Math.sin(t * 6.283 * L.fq[1] + L.ph[1]) * 0.3;
    switch (L.bench) {
      case 'hips': Object.assign(p, { hipY: -0.03, kn: [0.25, 0.12], hp: [-0.15, -0.05], lean: 0.08, side: 0.05 * L.leg, sh: [0.35, 0.75, 0.35, 0.75], el: [-1.75, -1.75], head: 0 }); break;
      case 'clapper': { const c = Math.floor(t * 0.4 + L.ph[2]) % 3 === 0 ? Math.abs(Math.sin(t * 6.283 * 1.8)) : 0.6; Object.assign(p, { hipY: -0.04, kn: [0.3, 0.3], hp: [-0.18, -0.18], lean: 0.12, sh: [-1.15, 0.05 + 0.3 * c * A, -1.15, 0.05 + 0.3 * c * A], el: [-0.95, -0.95] }); break; }
      case 'leaner': Object.assign(p, { hipY: -0.06, kn: [0.6, 0.55], hp: [-0.55, -0.5], lean: 0.6, sh: [-0.45, 0.2, -0.5, 0.2], el: [-0.35, -0.4], head: -0.45 }); break;   // leaning in, hands on the thighs
      case 'croucher': Object.assign(p, { hipY: -0.36, kn: [1.75, 1.7], hp: [-1.35, -1.3], spread: [0.3, 0.3], lean: 0.45, sh: [-0.6, 0.3, -0.6, 0.3], el: [-1.2, -1.2], head: -0.35 }); break;
    }
    p.side += 0.04 * s * A; p.kn[0] += 0.1 * Math.max(0, s) * A; p.kn[1] += 0.1 * Math.max(0, -s) * A;
    return p;
  },
});

const API = {
  version: '2.0.0',
  mount(el, opts) { if (G) G.destroy(); G = new Game(typeof el === 'string' ? document.querySelector(el) : el, opts); return API; },
  setLook(look) { if (!G || G.dead || !look) return; G.applyLook(look); },
  setMode(m) { if (!G || G.dead) return; G.applyMode(m); },
  setSquad(names, control) { if (!G || G.dead) return; const k = rosterKey(control) || rosterKey((names || [])[0]); if (k) { G.controlKey = k; if (G.phase === 'title') { G.resetMatch(); G.showTitle(); } } },
  setPlayer(name) { API.setSquad(null, name); },
  start() { if (G) G.start(); },
  pause() { if (G) G.pause(); },
  resume() { if (G) G.resume(); },
  sound(on) { if (G) G.toggleSound(!!on); },
  state() { return G ? G.snapshot() : null; },
  roster: ROSTER.map(r => ({ name: r.key, num: r.num })),
  rules: RULES,
  get court() { return { HX, HZ, ATK, width: 2 * HZ }; },
  stage(name) { return G && !G.dead ? G.stage(name) : false; },
  destroy() { if (G) { G.destroy(); G = null; } },
  _game() { return G; },
  qa() { return G ? G.qa.slice() : []; },
  weekend() { if (G && !G.dead) { G.showBracket(); return true; } return false; },
  worlds(div, nat) { if (!G || G.dead) return false; if (div && WC_DIVS[div]) { if (nat && WC_NAT[nat] && wcField(div).includes(nat)) wcNatSet(div, nat); G.wcEnter(div); G.wcT = G.wcNew(div); wcSave(G.wcT); } G.wcShowBoard(); return true; },
  wc() { return { on: WC.on, div: WC.div, fmt: WC.fmt, rules: Object.assign({}, RULES), atk: ATK, t: G && G.wcT, s: G && G.wcS, setClock: G && G.setClock, noBlock: G && !!G.noBlock, ctl: G ? [G.ctlTeam, +(G.ctlT || 0).toFixed(2)] : null, playN: G && G.wcPlayN }; },
  fact() { if (!G || G.dead || G.phase === 'fact') return false; G.preloadFact(); G.startFact(); return true; },
  opponent(id) { if (!G || G.dead) return false; G.wkMatch = null; G.setOpponent(id ? wkTeam(id) : null); return G.opp.name; },
};
window.FBGame = API;
window.__bossrush = { state: () => API.state(), start: () => API.start(), stage: (n) => API.stage(n) };
window.dispatchEvent(new CustomEvent('fbgame:ready', { detail: API }));
export default API;
