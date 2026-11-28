// Verification against the Color.js reference implementation and every numeric
// target stated in the brief. Run with: node gamut-mapper/verify.mjs
import Color from "../src/index.js";
import {
	oklchToSrgb,
	oklchToOklab,
	srgbToOklab,
	deltaEOK,
	GamutPalette,
	HERO,
	heroSrgb,
	heroDeltaE,
	runWorkload,
	PALETTE_SIZE,
	REPEATS,
	paletteOklch,
} from "./index.js";

let failures = 0;
function check (name, actual, expected, tol = 1e-9) {
	const ok = typeof expected === "number"
		? Math.abs(actual - expected) <= tol
		: actual === expected;
	console.log(
		`${ok ? "PASS" : "FAIL"}  ${name}: got ${actual}${ok ? "" : `, expected ${expected}`}`,
	);
	if (!ok) failures++;
	return ok;
}

// ---- Color.js reference helpers ----
function refSrgb (L, C, H) {
	return new Color(new Color({ space: "oklch", coords: [L, C, H] }))
		.toGamut({ method: "css", space: "srgb" })
		.to("srgb").coords;
}
function refClipSrgb (L, C, H) {
	return new Color(new Color({ space: "oklch", coords: [L, C, H] }))
		.toGamut({ method: "clip", space: "srgb" })
		.to("srgb").coords;
}
function refDeltaE (rgb, L, C, H) {
	const mapped = new Color({ space: "srgb", coords: rgb });
	const origin = new Color({ space: "oklch", coords: [L, C, H] });
	return Color.deltaE(mapped, origin, { method: "ok" });
}

console.log("== Hero color oklch(0.7 0.3 30) ==");
// The raw, out-of-gamut conversion the brief quotes (gamma sRGB).
const raw = new Color({ space: "oklch", coords: [0.7, 0.3, 30] }).to("srgb").coords;
check("raw red (out of gamut)", raw[0], 1.1725378213, 1e-10);
check("raw green (negative)", raw[1], -0.1394774645, 1e-10);
check("raw blue (negative)", raw[2], -0.128338753, 1e-10);

const hero = heroSrgb();
check("hero red", hero[0], 1, 1e-12);
check("hero green", hero[1], 0.3451350787, 1e-10);
check("hero blue", hero[2], 0.2645751123, 1e-10);

// Must match Color.js CSS mapping to floating-point noise.
const refHero = refSrgb(HERO.L, HERO.C, HERO.H);
check("hero matches Color.js (max channel diff)",
	Math.max(Math.abs(hero[0] - refHero[0]), Math.abs(hero[1] - refHero[1]), Math.abs(hero[2] - refHero[2])),
	0, 1e-12);

// Delta E of the correctly mapped color vs the original.
const de = heroDeltaE();
check("hero deltaEOK (mapped)", de, 0.0953174224, 1e-9);
check("hero deltaEOK matches Color.js", de, refDeltaE(refHero, HERO.L, HERO.C, HERO.H), 1e-12);

// The clipped pure-red version is closer in deltaE but wrong (green flattened).
const clip = refClipSrgb(HERO.L, HERO.C, HERO.H);
const deClip = refDeltaE(clip, HERO.L, HERO.C, HERO.H);
check("clipped pure-red deltaEOK", deClip, 0.0836358396, 1e-9);
check("clipped green is ~0 (the rejected version)", clip[1], 0, 1e-7);

console.log("\n== 40-color palette ==");
const palette = new GamutPalette();

// Bit-exact agreement with Color.js for every palette color.
let maxDiff = 0;
for (let i = 0; i < PALETTE_SIZE; i++) {
	const { L, C, H } = paletteOklch(i);
	const mine = oklchToSrgb(L, C, H, [0, 0, 0]);
	const ref = refSrgb(L, C, H);
	maxDiff = Math.max(maxDiff,
		Math.abs(mine[0] - ref[0]), Math.abs(mine[1] - ref[1]), Math.abs(mine[2] - ref[2]));
	// Also confirm the palette formula matches the brief.
	const eL = 0.55 + (i % 5) * 0.08;
	const eC = 0.22 + (i % 4) * 0.04;
	const eH = i * 9;
	if (L !== eL || C !== eC || H !== eH) {
		console.log(`FAIL  palette formula at ${i}`);
		failures++;
	}
}
check("all 40 colors match Color.js (max diff)", maxDiff, 0, 1e-12);

const greenSum = palette.greenSum();
check("sum of 40 green channels (CSS mapped)", greenSum, 22.928044637, 1e-9);

// The rejected clipped sum.
let clipSum = 0;
for (let i = 0; i < PALETTE_SIZE; i++) {
	const { L, C, H } = paletteOklch(i);
	clipSum += refClipSrgb(L, C, H)[1];
}
check("sum of 40 green channels (clip, rejected)", clipSum, 19.8836731934, 1e-9);

console.log("\n== Timed workload (160,000 emissions) ==");
// First pass: includes lazy mapping; second pass: pure cached reads.
const t1Start = performance.now();
const first = runWorkload(palette);
const t1 = performance.now() - t1Start;

const t2Start = performance.now();
const second = runWorkload(palette);
const t2 = performance.now() - t2Start;

check("first pass green sum", first.greenSum, 22.928044637 * REPEATS, 1e-6);
check("second pass green sum", second.greenSum, 22.928044637 * REPEATS, 1e-6);
check("lookup count", first.totalLookups, PALETTE_SIZE * REPEATS, 0);
console.log(`first (cold, includes one-time mapping): ${t1.toFixed(2)} ms`);
console.log(`second (warm cache reads):              ${t2.toFixed(2)} ms`);
check("warm run under 400 ms", t2 < 400 ? 0 : 1, 0, 0);

// Second time painting the same batch must keep the hero green, not turn it to 0.
const heroAgain = heroSrgb();
check("hero green stable on second call", heroAgain[1], 0.3451350787, 1e-10);
check("hero green identical across calls", heroAgain[1], hero[1], 0);
const third = runWorkload(palette);
check("third pass still the mapped green sum", third.greenSum, 22.928044637 * REPEATS, 1e-6);

// Cached triples are frozen, so a stray write cannot zero a channel.
const stored = palette.getSrgb(3);
let threw = false;
try {
	"use strict";
	stored[1] = 0;
}
catch {
	threw = true;
}
check("cached triple is immutable", threw ? 0 : (stored[1] === 0 ? 1 : 0), 0, 0);
check("immutability check left green intact", palette.getSrgb(3)[1] > 0 ? 0 : 1, 0, 0);

// A brand-new palette still produces the correct greens (no shared mutated cache),
// and the colors that are out of gamut keep a positive green instead of being clipped to 0.
const fresh = new GamutPalette();
const outOfGamutKeepsGreen = fresh.getSrgb(3)[1] > 0; // palette index 3 maps out of gamut
check("out-of-gamut color keeps positive green (not clipped)", outOfGamutKeepsGreen ? 0 : 1, 0, 0);
check("fresh palette green sum", fresh.greenSum(), 22.928044637, 1e-9);

console.log(`\n${failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
