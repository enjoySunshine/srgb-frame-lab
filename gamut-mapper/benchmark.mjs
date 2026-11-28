// Benchmark for the timed region. Timing convention follows the brief:
// module/library load is not counted; the clock wraps only the work from
// handing over the 160,000 emissions until the 40-green sum is produced.
//
// Two regimes are reported:
//   cold - a brand-new palette with an empty cache: the 40 colors are mapped
//          once (lazily, on first touch) and then read 4000 times each.
//   warm - a palette whose cache is already populated: pure cached reads.
import { GamutPalette, PALETTE_SIZE, REPEATS } from "./index.js";

const TARGET_GREEN_SUM = 22.928044637;
const BUDGET_MS = 400;

function median (xs) {
	const s = [...xs].sort((a, b) => a - b);
	return s[Math.floor(s.length / 2)];
}

// ---- Warm: pre-build and pre-warm one palette, then time pure reads. ----
const warmPalette = new GamutPalette();
warmPalette.greenSum(); // force all 40 mappings before any timing

const warmTimes = [];
let warmSum = 0;
for (let k = 0; k < 20; k++) {
	const t0 = performance.now();
	warmSum = warmPalette.paint();
	warmTimes.push(performance.now() - t0);
}

// ---- Cold: a fresh, empty-cache palette every trial, mapping inside timing. ----
const coldTimes = [];
let coldSum = 0;
for (let k = 0; k < 20; k++) {
	const fresh = new GamutPalette(); // cache starts empty
	const t0 = performance.now();
	coldSum = fresh.paint(); // first touches map all 40, then 160k reads
	coldTimes.push(performance.now() - t0);
}

const perPaintGreenSum = TARGET_GREEN_SUM;
const expectedTotal = perPaintGreenSum * REPEATS;

console.log(`lookups per run: ${PALETTE_SIZE * REPEATS} (${PALETTE_SIZE} colors x ${REPEATS})`);
console.log(`40-green sum per palette: ${perPaintGreenSum}`);
console.log(`expected total green sum:  ${expectedTotal}`);
console.log(`cold run green sum:        ${coldSum}`);
console.log(`warm run green sum:        ${warmSum}`);
console.log("");
console.log("cold (empty cache -> map 40 + 160k reads)");
console.log(`  min ${Math.min(...coldTimes).toFixed(3)} ms  median ${median(coldTimes).toFixed(3)} ms  max ${Math.max(...coldTimes).toFixed(3)} ms`);
console.log("warm (cached reads only)");
console.log(`  min ${Math.min(...warmTimes).toFixed(3)} ms  median ${median(warmTimes).toFixed(3)} ms  max ${Math.max(...warmTimes).toFixed(3)} ms`);
console.log("");
const coldOk = Math.max(...coldTimes) < BUDGET_MS;
const warmOk = Math.max(...warmTimes) < BUDGET_MS;
const sumOk = Math.abs(coldSum - expectedTotal) < 1e-6 && Math.abs(warmSum - expectedTotal) < 1e-6;
console.log(`budget: ${BUDGET_MS} ms`);
console.log(`cold under budget (even worst case): ${coldOk ? "PASS" : "FAIL"}`);
console.log(`warm under budget:                   ${warmOk ? "PASS" : "FAIL"}`);
console.log(`green sums correct:                  ${sumOk ? "PASS" : "FAIL"}`);
process.exit(coldOk && warmOk && sumOk ? 0 : 1);
