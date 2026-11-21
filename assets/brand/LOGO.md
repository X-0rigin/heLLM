# heLLM logo: specification

Source of truth for the mark and lockup. Files in this folder are production-ready SVG. The console serves copies from `dashboard/public/brand/` and the extension from `extension/brand/`; change the files here first, then copy them.

## Files

| File | Use |
|---|---|
| hellm-mark-light.svg | Mark alone on white or light surfaces (ink shapes, green #1F7A4A asterisk) |
| hellm-mark-dark.svg | Mark alone on dark surfaces (white shapes, green #2EB76A asterisk) |
| hellm-mark-mono.svg | Single colour; inherits `currentColor`, for print and partner pages |
| hellm-tile.svg | App icon and favicon: ink tile, radius 14 on a 64 grid, dark mark inside |
| hellm-lockup-light.svg | Mark plus wordmark, light surfaces |
| hellm-lockup-dark.svg | Mark plus wordmark, dark surfaces |

## Mark geometry (64 unit grid)

Reading order is dot, bar, asterisk: ".\*". The bar leans left; the dot-to-asterisk line crosses it at a steeper angle to the right; the two flanking shapes are mirror images about the bar's centre.

- Bar: 10 by 44, corner radius 5, centred at (32, 32), rotated 20 degrees anticlockwise (top to the left). The length matters: the dot must sit beside the bar's lower third and the asterisk beside its upper third, not beyond its ends, or they read as separate objects.
- Dot: circle, centre (20.5, 45.7), radius 6. Left of the bar, against its lower-middle section.
- Asterisk: six arms through centre (43.5, 18.3), span 13, stroke 3.2, round caps, arms at 0, 60 and 120 degrees. Right of the bar, against its upper-middle section.
- Dot and asterisk centres lie on one straight line through (32, 32), leaning 40 degrees clockwise (top to the right). Each centre is 18 units from the bar's centre. This keeps both shapes beside the bar's middle, not at its ends; the mark must never read as three objects.
- Clearance from the bar is about 4.5 units (just under half a bar width) for both shapes. Keep it equal: unequal clearance is what reads as misalignment.
- Clear space around the mark: one dot diameter (12 units) on every side.
- Minimum size: 16 px for the tile, 20 px for the bare mark.

## Colours

| Token | Value | Where |
|---|---|---|
| ink | #15201A | shapes on light, tile fill |
| white | #FFFFFF | shapes on dark |
| green-light | #1F7A4A | asterisk on light surfaces, matches the console accent |
| green-dark | #2EB76A | asterisk on dark surfaces and inside the tile |

Never recolour the bar or dot green, and never place the light mark on a photo or gradient. Use the tile there.

## Wordmark

- Text: heLLM, exactly this casing.
- Typeface: Inter Semibold (600). Letter-spacing -0.035em. One weight, one colour.
- Colour: ink on light, white on dark. The green appears only in the asterisk.
- Do not set LLM in a second weight or colour in product UI.

## Lockup rules

- Mark height = wordmark cap height plus 20 percent. At a 36 px wordmark the mark is 56 px tall on its 64 grid (scale 0.875).
- Gap between mark and wordmark = 0.4 times the mark height.
- Vertical alignment: the mark's optical centre sits on the wordmark's x-height midpoint. In CSS use a flex row with `align-items: center`.
- Stacked version: mark centred above the wordmark, gap 10 px at 28 px wordmark size. Use only in square slots.

## In the console

- Sidebar header: tile at 32 px, wordmark 16 px / 600 / -0.03em, workspace name 11 px below.
- Dark panels (sign-in, extension popup): bare dark mark at 28 px, wordmark white.
- Favicon: hellm-tile.svg; export 16, 32, 48 and 180 px PNGs for platforms that cannot take SVG.
- CSS tokens already exist in the design handoff; the green values here are the same ones.
