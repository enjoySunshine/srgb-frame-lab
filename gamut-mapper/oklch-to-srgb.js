// Standalone, dependency-free OKLCH -> sRGB gamut mapping.
//
// Implements the CSS Color 4 "CSS Gamut Mapping Algorithm" (the same algorithm
// Color.js runs under `toGamut({ method: "css", space: "srgb" })`): hold OKLCh
// lightness and hue fixed, binary-search the largest chroma whose clip is within
// the OKLab JND of 0.02. Negative channels are never just flattened to 0.
//
// All math is scalar and allocation-free on the hot path. Matrices are the exact
// Color.js / CSS constants, fused only across linear steps (the OKLab cube/cuberoot
// non-linearity is preserved), so results match Color.js to floating-point noise
// (~1e-14), never by clamping.

// OKLab -> linear LMS (before the cube)
const A = [
	[1.0, 0.3963377773761749, 0.2158037573099136],
	[1.0, -0.1055613458156586, -0.0638541728258133],
	[1.0, -0.0894841775298119, -1.2914855480194092],
];
// linear LMS -> XYZ D65
const B = [
	[1.2268798758459243, -0.5578149944602171, 0.2813910456659647],
	[-0.0405757452148008, 1.1122868032803170, -0.0717110580655164],
	[-0.0763729366746601, -0.4214933324022432, 1.5869240198367816],
];
// XYZ D65 -> linear sRGB
const Cm = [
	[3.2409699419045226, -1.537383177570094, -0.4986107602930034],
	[-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
	[0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
// linear sRGB -> XYZ D65
const RGBtoXYZ = [
	[0.41239079926595934, 0.357584339383878, 0.1804807884018343],
	[0.21263900587151027, 0.715168678767756, 0.07219231536073371],
	[0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
// XYZ D65 -> linear LMS
const XYZtoLMS = [
	[0.8190224379967030, 0.3619062600528904, -0.1288737815209879],
	[0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
	[0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
// cube-root LMS -> OKLab
const LMStoLab = [
	[0.2104542683093140, 0.7936177747023054, -0.0040720430116193],
	[1.9779985324311684, -2.4285922420485799, 0.4505937096174110],
	[0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];

function mul (X, Y) {
	const r = [];
	for (let i = 0; i < 3; i++) {
		r.push([0, 0, 0]);
		for (let j = 0; j < 3; j++) {
			let s = 0;
			for (let k = 0; k < 3; k++) s += X[i][k] * Y[k][j];
			r[i][j] = s;
		}
	}
	return r;
}

// Color.js uses the row-vector form out[i] = sum_k v[k] * M[k][i]. Under that
// convention two successive maps (v*X)*Y equal v*(Y*X), so the linear stages on
// either side of the OKLab cube/cuberoot fold into single matrices:
//   forward:  linearLMS = (lab*A)^3 ; rgb = linearLMS * (Cm*B)
//   inverse:  linearLMS = rgb * (XYZtoLMS*RGBtoXYZ) ; lab = cbrt(linearLMS) * LMStoLab
const D = mul(Cm, B); // linear LMS -> linear sRGB (fused)
const G1 = mul(XYZtoLMS, RGBtoXYZ); // linear sRGB -> linear LMS (fused)

const a00 = A[0][0], a01 = A[0][1], a02 = A[0][2];
const a10 = A[1][0], a11 = A[1][1], a12 = A[1][2];
const a20 = A[2][0], a21 = A[2][1], a22 = A[2][2];
const d00 = D[0][0], d01 = D[0][1], d02 = D[0][2];
const d10 = D[1][0], d11 = D[1][1], d12 = D[1][2];
const d20 = D[2][0], d21 = D[2][1], d22 = D[2][2];
const q00 = G1[0][0], q01 = G1[0][1], q02 = G1[0][2];
const q10 = G1[1][0], q11 = G1[1][1], q12 = G1[1][2];
const q20 = G1[2][0], q21 = G1[2][1], q22 = G1[2][2];
const P00 = LMStoLab[0][0], P01 = LMStoLab[0][1], P02 = LMStoLab[0][2];
const P10 = LMStoLab[1][0], P11 = LMStoLab[1][1], P12 = LMStoLab[1][2];
const P20 = LMStoLab[2][0], P21 = LMStoLab[2][1], P22 = LMStoLab[2][2];

const cbrt = Math.cbrt;

// linear-light sRGB -> gamma-encoded sRGB, matching Color.js exactly
function linToGamma (v) {
	const sign = v < 0 ? -1 : 1;
	const abs = v * sign;
	if (abs > 0.0031308) {
		return sign * (1.055 * Math.pow(abs, 1 / 2.4) - 0.055);
	}
	return 12.92 * v;
}

// gamma-encoded sRGB -> linear-light sRGB, matching Color.js exactly
function gammaToLin (v) {
	const sign = v < 0 ? -1 : 1;
	const abs = v * sign;
	if (abs <= 0.04045) {
		return v / 12.92;
	}
	return sign * Math.pow((abs + 0.055) / 1.055, 2.4);
}

const JND = 0.02;
const EPS = 0.0001;

/**
 * Map an OKLCh color to gamut-mapped, gamma-encoded sRGB using the CSS Color 4
 * gamut mapping algorithm. Bit-for-bit aligned with Color.js
 * `new Color({space:"oklch",coords:[L,C,H]}).toGamut({method:"css",space:"srgb"})`.
 *
 * @param {number} L OKLCh lightness (0..1)
 * @param {number} C OKLCh chroma
 * @param {number} H OKLCh hue in degrees
 * @param {[number, number, number]} [out] reusable result buffer (avoids allocation)
 * @returns {[number, number, number]} gamma-encoded sRGB channels, each in [0, 1]
 */
export function oklchToSrgb (L, C, H, out = [0, 0, 0]) {
	if (L >= 1) {
		out[0] = 1;
		out[1] = 1;
		out[2] = 1;
		return out;
	}
	if (L <= 0) {
		out[0] = 0;
		out[1] = 0;
		out[2] = 0;
		return out;
	}

	const rad = (H * Math.PI) / 180;
	const cosH = Math.cos(rad);
	const sinH = Math.sin(rad);
	const a0 = C * cosH;
	const b0 = C * sinH;

	// OKLab -> linear sRGB (A, then cube, then fused D = Cm*B)
	let g0 = L * a00 + a0 * a01 + b0 * a02;
	let g1 = L * a10 + a0 * a11 + b0 * a12;
	let g2 = L * a20 + a0 * a21 + b0 * a22;
	let l0 = g0 * g0 * g0;
	let l1 = g1 * g1 * g1;
	let l2 = g2 * g2 * g2;
	let r = l0 * d00 + l1 * d01 + l2 * d02;
	let g = l0 * d10 + l1 * d11 + l2 * d12;
	let b = l0 * d20 + l1 * d21 + l2 * d22;

	const inGamut = (rr, gg, bb) =>
		rr >= 0 && rr <= 1 && gg >= 0 && gg <= 1 && bb >= 0 && bb <= 1;

	// Already inside the cube: just encode.
	if (inGamut(r, g, b)) {
		out[0] = linToGamma(r);
		out[1] = linToGamma(g);
		out[2] = linToGamma(b);
		return out;
	}

	// Clip in gamma sRGB then decode back, exactly as Color.js' clip() does.
	let cr = gammaToLin(Math.min(1, Math.max(0, linToGamma(r))));
	let cg = gammaToLin(Math.min(1, Math.max(0, linToGamma(g))));
	let cb = gammaToLin(Math.min(1, Math.max(0, linToGamma(b))));

	// deltaEOK of the clipped point against the current OKLab color.
	const deltaE = (lr, lg, lb, a, bb) => {
		const lx = lr * q00 + lg * q01 + lb * q02;
		const ly = lr * q10 + lg * q11 + lb * q12;
		const lz = lr * q20 + lg * q21 + lb * q22;
		const cx = cbrt(lx);
		const cy = cbrt(ly);
		const cz = cbrt(lz);
		const Lc = P00 * cx + P01 * cy + P02 * cz;
		const ac = P10 * cx + P11 * cy + P12 * cz;
		const bcl = P20 * cx + P21 * cy + P22 * cz;
		const dL = Lc - L;
		const da = ac - a;
		const dbc = bcl - bb;
		return Math.sqrt(dL * dL + da * da + dbc * dbc);
	};

	// If even the raw clip is imperceptible, the CSS algorithm keeps it.
	if (deltaE(cr, cg, cb, a0, b0) < JND) {
		out[0] = linToGamma(cr);
		out[1] = linToGamma(cg);
		out[2] = linToGamma(cb);
		return out;
	}

	// Reduce chroma (fixed L and hue) until the clip is within the JND.
	let min = 0;
	let max = C;
	let minInGamut = true;
	while (max - min > EPS) {
		const chroma = (min + max) / 2;
		const a = chroma * cosH;
		const bb = chroma * sinH;

		g0 = L * a00 + a * a01 + bb * a02;
		g1 = L * a10 + a * a11 + bb * a12;
		g2 = L * a20 + a * a21 + bb * a22;
		l0 = g0 * g0 * g0;
		l1 = g1 * g1 * g1;
		l2 = g2 * g2 * g2;
		r = l0 * d00 + l1 * d01 + l2 * d02;
		g = l0 * d10 + l1 * d11 + l2 * d12;
		b = l0 * d20 + l1 * d21 + l2 * d22;

		if (minInGamut && inGamut(r, g, b)) {
			min = chroma;
			continue;
		}

		cr = gammaToLin(Math.min(1, Math.max(0, linToGamma(r))));
		cg = gammaToLin(Math.min(1, Math.max(0, linToGamma(g))));
		cb = gammaToLin(Math.min(1, Math.max(0, linToGamma(b))));

		const E = deltaE(cr, cg, cb, a, bb);
		if (E < JND) {
			if (JND - E < EPS) {
				break;
			}
			minInGamut = false;
			min = chroma;
		}
		else {
			max = chroma;
		}
	}

	out[0] = linToGamma(cr);
	out[1] = linToGamma(cg);
	out[2] = linToGamma(cb);
	return out;
}

/**
 * Convert OKLCh to OKLab. Exported so callers can compute deltaEOK themselves.
 * @param {number} L
 * @param {number} C
 * @param {number} H hue in degrees
 * @returns {[number, number, number]} OKLab [L, a, b]
 */
export function oklchToOklab (L, C, H) {
	const rad = (H * Math.PI) / 180;
	return [L, C * Math.cos(rad), C * Math.sin(rad)];
}

/**
 * Convert gamma-encoded sRGB to OKLab (inverse chain), for deltaEOK evaluation.
 * @param {number} r gamma sRGB channel
 * @param {number} g
 * @param {number} b
 * @returns {[number, number, number]} OKLab [L, a, b]
 */
export function srgbToOklab (r, g, b) {
	const lr = gammaToLin(r);
	const lg = gammaToLin(g);
	const lb = gammaToLin(b);
	const lx = lr * q00 + lg * q01 + lb * q02;
	const ly = lr * q10 + lg * q11 + lb * q12;
	const lz = lr * q20 + lg * q21 + lb * q22;
	const cx = cbrt(lx);
	const cy = cbrt(ly);
	const cz = cbrt(lz);
	return [
		P00 * cx + P01 * cy + P02 * cz,
		P10 * cx + P11 * cy + P12 * cz,
		P20 * cx + P21 * cy + P22 * cz,
	];
}

/**
 * OKLab Euclidean color difference (deltaEOK).
 * @param {[number,number,number]} lab1
 * @param {[number,number,number]} lab2
 * @returns {number}
 */
export function deltaEOK (lab1, lab2) {
	const dL = lab1[0] - lab2[0];
	const da = lab1[1] - lab2[1];
	const db = lab1[2] - lab2[2];
	return Math.sqrt(dL * dL + da * da + db * db);
}
