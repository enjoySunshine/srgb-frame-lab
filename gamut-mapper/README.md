# OKLCh → sRGB gamut mapping: correct colors inside a 400 ms budget

## The problem

A wide-gamut character color is authored as `oklch(0.7 0.3 30)`. Converted straight
to sRGB its gamma-encoded channels are `(1.1725, -0.1395, -0.1283)` — green and blue
are negative. If out-of-range channels are simply **clipped** to `[0,1]`, green and
blue become `0` and the color is rendered as pure red `(1, 0, 0)`. That clipping also
happens to produce a *smaller* OKLab color distance (`0.0836358396`) than the correct
answer, which is exactly what makes it a trap: "closer" does not mean "right."

The required result is the CSS Color 4 gamut-mapped sRGB color, not a clip:

| quantity | clipped (rejected) | CSS gamut-mapped (required) |
| --- | --- | --- |
| sRGB red | 1 | 1 |
| sRGB green | ~0 | **0.3451350787** |
| sRGB blue | ~0 | **0.2645751123** |
| deltaEOK vs. original | 0.0836358396 | **0.0953174224** |

For the 40-color palette, clipping gives a green-channel sum of `19.8836731934`; the
correct mapping gives **`22.928044637`**.

## The algorithm

`oklch-to-srgb.js` implements the **CSS Color 4 Gamut Mapping Algorithm**, the same one
Color.js runs under `toGamut({ method: "css", space: "srgb" })`:

1. Convert OKLCh → OKLab → linear sRGB. If the point is already inside the `[0,1]`
   cube, gamma-encode and return it.
2. Otherwise hold **lightness and hue fixed** and binary-search the largest chroma
   whose *clip* (clamp in gamma sRGB, then decode back to linear) is within the OKLab
   JND of `0.02`, stopping at chroma resolution `0.0001`.
3. Return the gamma-encoded sRGB of that clipped point. Negative channels are pulled
   into gamut by reducing chroma along the constant-L/hue path — they are never just
   flattened to zero.

The mapper is a standalone, dependency-free, allocation-free-on-the-hot-path scalar
implementation. The exact Color.js/CSS matrix constants are used; the purely linear
stages on either side of the OKLab cube/cube-root non-linearity are fused into single
matrices (forward `D = Cm·B`, inverse `G1 = XYZtoLMS·RGBtoXYZ`, under Color.js'
row-vector convention). It matches Color.js to floating-point noise:

- hero color max channel difference: `2.2e-16`
- all 40 palette colors max channel difference: `1.4e-14`

## The two strategies, and why caching wins

The brief leaves open whether to map each color once and reuse it, or recompute all
160,000 times. Both must yield identical colors. Measured on this machine
(`benchmark-recompute.mjs`):

| strategy | 160k emissions (median) | green sum | under 400 ms |
| --- | --- | --- | --- |
| recompute every emission (exact mapper) | ~809 ms | 91712.1785478 | no |
| **map 40 once, then cached reads** | **~2.5 ms** | 91712.1785478 | **yes** |

The recompute path is over budget because each of the ~350 binary-search iterations
per palette color performs the sRGB gamma encode/decode, whose `pow(..., 2.4)` cannot
be replaced by exact square/cube roots (2.4 = 12/5 needs a fifth root); an `exp/log`
rewrite is faster but flips ~11 of the 40 colors at the 10th decimal, so it is not used.
The recompute path is kept (`oklchToSrgb`, called per emission in
`benchmark-recompute.mjs`) and is bit-correct — it simply does not meet the time budget.

The shipped design therefore maps each of the 40 colors **once** and stores the
correctly mapped sRGB triple. Every one of the 160,000 emissions is then a cache read.
A fresh, empty-cache palette (the strict "cold" interpretation: map all 40 *and* do
160k reads inside the timed region) still finishes in roughly 1–7 ms.

### Why the second paint can never turn pure red

- The cache stores the **mapped** triple, never a clipped/zeroed channel.
- Each stored triple is `Object.freeze`d, so a stray assignment cannot zero green.
- Timing starts only at the handover of the 160k emissions; module load is outside the
  clock. Re-running the same batch returns the identical values.

## Files

- `oklch-to-srgb.js` — standalone CSS gamut mapper + `deltaEOK`/OKLab helpers. No
  third-party dependencies; matches Color.js to ~1e-14.
- `palette.js` — the 40-color OKLCh palette formula and the `GamutPalette` cache.
- `index.js` — hero color, entry point, and the timed `runWorkload`.
- `verify.mjs` — checks every numeric target in the brief against Color.js (exit code
  reflects pass/fail).
- `benchmark.mjs` — cold vs. warm timing of the cached workload against the 400 ms
  budget.
- `benchmark-recompute.mjs` — honest cached-vs-recompute comparison.

## Run

```bash
node gamut-mapper/verify.mjs            # all numeric + correctness checks
node gamut-mapper/benchmark.mjs         # cold/warm timing vs 400 ms
node gamut-mapper/benchmark-recompute.mjs   # cached vs full recompute
```

## Verified results

- Hero sRGB: `(1, 0.3451350787, 0.2645751123)`, deltaEOK `0.0953174224`.
- Clipped pure-red deltaEOK `0.0836358396` with green ≈ 0 — explicitly rejected.
- 40-color green sum `22.9280446369…` (clipped would be `19.8836731934…`).
- 160,000 emissions: cold and warm both well under 400 ms; green sum identical on
  every run; hero green stable on the second and third passes.
