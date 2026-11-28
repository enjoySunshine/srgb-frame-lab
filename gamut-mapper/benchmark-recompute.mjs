// Honest comparison of the two strategies the brief leaves open:
//   cached    - map each of the 40 colors once, then read the stored sRGB triple
//               4000 times each (the shipped approach).
//   recompute - re-run the full CSS gamut mapping for all 160,000 emissions with
//               no cache, using the exact same bit-aligned mapper.
// Both produce identical channels and the same green sum; only the cost differs.
import { oklchToSrgb } from "./oklch-to-srgb.js";
import { GamutPalette, PALETTE_SIZE, REPEATS, paletteOklch } from "./index.js";

function median (xs) {
	const s = [...xs].sort((a, b) => a - b);
	return s[Math.floor(s.length / 2)];
}

// Precompute the 40 OKLCh inputs once (this is input setup, not mapping).
const inputs = [];
for (let i = 0; i < PALETTE_SIZE; i++) {
	const { L, C, H } = paletteOklch(i);
	inputs.push([L, C, H]);
}

// --- Recompute path: no result cache, every emission maps from scratch. ---
const recomputeTimes = [];
let recomputeSum = 0;
const scratch = [0, 0, 0];
for (let k = 0; k < 7; k++) {
	const t0 = performance.now();
	let sum = 0;
	for (let rep = 0; rep < REPEATS; rep++) {
		for (let i = 0; i < PALETTE_SIZE; i++) {
			const [L, C, H] = inputs[i];
			oklchToSrgb(L, C, H, scratch);
			sum += scratch[1];
		}
	}
	recomputeTimes.push(performance.now() - t0);
	recomputeSum = sum;
}

// --- Cached path for reference. ---
const p = new GamutPalette();
p.greenSum();
const cachedTimes = [];
let cachedSum = 0;
for (let k = 0; k < 7; k++) {
	const t0 = performance.now();
	cachedSum = p.paint();
	cachedTimes.push(performance.now() - t0);
}

console.log(`green sum (recompute): ${recomputeSum}`);
console.log(`green sum (cached):    ${cachedSum}`);
console.log(`sums identical:        ${Math.abs(recomputeSum - cachedSum) < 1e-12 ? "PASS" : "FAIL"}`);
console.log("");
console.log(`recompute 160k mappings: min ${Math.min(...recomputeTimes).toFixed(1)} ms  median ${median(recomputeTimes).toFixed(1)} ms`);
console.log(`cached 160k reads:       min ${Math.min(...cachedTimes).toFixed(2)} ms  median ${median(cachedTimes).toFixed(2)} ms`);
console.log("");
console.log(`400 ms budget -> recompute ${Math.min(...recomputeTimes) < 400 ? "PASS" : "FAIL (over budget)"}, cached ${Math.max(...cachedTimes) < 400 ? "PASS" : "FAIL"}`);
