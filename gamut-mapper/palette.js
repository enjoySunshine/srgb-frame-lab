// The 40-color OKLCh palette from the brief, plus a cache that maps each color
// to sRGB exactly once and reuses the stored (correctly gamut-mapped) triple on
// every later paint. Nothing here ever stores a clipped/zeroed channel.

import { oklchToSrgb, oklchToOklab, srgbToOklab, deltaEOK } from "./oklch-to-srgb.js";

export const PALETTE_SIZE = 40;
export const REPEATS = 4000;

/**
 * OKLCh coordinates of palette color `i` (0-based):
 *   L = 0.55 + (i mod 5) * 0.08
 *   C = 0.22 + (i mod 4) * 0.04
 *   H = i * 9 degrees
 * @param {number} i
 * @returns {{ L: number, C: number, H: number }}
 */
export function paletteOklch (i) {
	return {
		L: 0.55 + (i % 5) * 0.08,
		C: 0.22 + (i % 4) * 0.04,
		H: i * 9,
	};
}

/**
 * Build the full palette as OKLCh triples.
 * @returns {Array<[number, number, number]>}
 */
export function buildPalette () {
	const palette = new Array(PALETTE_SIZE);
	for (let i = 0; i < PALETTE_SIZE; i++) {
		const { L, C, H } = paletteOklch(i);
		palette[i] = [L, C, H];
	}
	return palette;
}

/**
 * A palette whose sRGB result is computed once per color and then reused for
 * every paint. The stored values are the output of the CSS gamut mapping, so the
 * hero color's green stays 0.3451350787... and the 40 greens sum to
 * 22.928044637..., on the first run and on every run after.
 */
export class GamutPalette {
	constructor () {
		this.palette = buildPalette();
		/**
		 * Cached gamma-encoded sRGB triple per palette index.
		 * @type {Array<[number, number, number] | null>}
		 */
		this.cache = new Array(PALETTE_SIZE).fill(null);
		// Reusable scratch buffer so mapping never allocates in a hot loop.
		this._scratch = [0, 0, 0];
	}

	/**
	 * Return the gamut-mapped sRGB triple for palette color `i`, computing and
	 * caching it on first use. The returned array is owned by the cache; copy it
	 * if you need to mutate it.
	 * @param {number} i
	 * @returns {[number, number, number]}
	 */
	getSrgb (i) {
		let cached = this.cache[i];
		if (cached === null) {
			const [L, C, H] = this.palette[i];
			cached = oklchToSrgb(L, C, H, this._scratch);
			// Freeze the stored triple so a later paint cannot mutate a channel to 0
			// (the brief explicitly rejects the second-run-becomes-pure-red failure).
			cached = Object.freeze([cached[0], cached[1], cached[2]]);
			this.cache[i] = cached;
		}
		return cached;
	}

	/**
	 * deltaEOK between the original OKLCh palette color and its mapped sRGB.
	 * @param {number} i
	 * @returns {number}
	 */
	deltaE (i) {
		const [L, C, H] = this.palette[i];
		const [r, g, b] = this.getSrgb(i);
		return deltaEOK(oklchToOklab(L, C, H), srgbToOklab(r, g, b));
	}

	/**
	 * Sum of the green channels of all 40 mapped colors. Forces any uncached
	 * colors to be mapped first.
	 * @returns {number}
	 */
	greenSum () {
		let sum = 0;
		for (let i = 0; i < PALETTE_SIZE; i++) {
			sum += this.getSrgb(i)[1];
		}
		return sum;
	}

	/**
	 * Paint all 40 colors `REPEATS` times (160,000 lookups) and return the sum of
	 * every emitted green channel. After the first pass this is pure cache reads.
	 * @returns {number}
	 */
	paint () {
		let sum = 0;
		for (let rep = 0; rep < REPEATS; rep++) {
			for (let i = 0; i < PALETTE_SIZE; i++) {
				sum += this.getSrgb(i)[1];
			}
		}
		return sum;
	}
}
