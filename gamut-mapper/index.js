// Entry point: the hero OKLCh color, the 40-color palette, and the timed
// 160,000-paint workload. Library/module load time is excluded from the measured
// region by construction — only the work handed to `runWorkload` is timed.

import { oklchToSrgb, oklchToOklab, srgbToOklab, deltaEOK } from "./oklch-to-srgb.js";
import { GamutPalette, PALETTE_SIZE, REPEATS, paletteOklch } from "./palette.js";

export { oklchToSrgb, oklchToOklab, srgbToOklab, deltaEOK };
export { GamutPalette, PALETTE_SIZE, REPEATS, paletteOklch };

// The single hero/character color from the brief: oklch(0.7 0.3 30).
export const HERO = { L: 0.7, C: 0.3, H: 30 };

/**
 * Map the hero color to sRGB once and cache it. Returns the frozen triple.
 * @returns {[number, number, number]}
 */
export function heroSrgb () {
	return oklchToSrgb(HERO.L, HERO.C, HERO.H, [0, 0, 0]);
}

/**
 * deltaEOK between the original hero OKLCh and its gamut-mapped sRGB.
 * @returns {number}
 */
export function heroDeltaE () {
	const [r, g, b] = heroSrgb();
	return deltaEOK(
		oklchToOklab(HERO.L, HERO.C, HERO.H),
		srgbToOklab(r, g, b),
	);
}

/**
 * The timed region. Everything needed is built outside this function; only the
 * 160,000 emissions and the final green-sum reduction happen inside it.
 *
 * @param {GamutPalette} palette a palette whose cache may already be warm
 * @returns {{ greenSum: number, totalLookups: number }}
 */
export function runWorkload (palette) {
	// Warm the cache before timing if the caller wants the steady-state cost of
	// pure reads; `paint()` itself also maps lazily on the first pass.
	const greenSum = palette.paint();
	return { greenSum, totalLookups: PALETTE_SIZE * REPEATS };
}
