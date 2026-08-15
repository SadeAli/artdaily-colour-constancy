# Colour Constancy 🎭

Match what the colour *is*, not what it looks like. One coloured light tints a
whole mini-scene — the ground, a white card, a grey block, an off-hue prop, and
the patch. The scene is composed honestly as reflectance × illuminant per
channel in **linear RGB** (a tinted light only removes energy, so nothing ever
clips); you discount the light and rebuild the patch's true surface colour with
hue/sat/light sliders (plus ±1 nudge buttons for exact landings on touch) on a
neutral grey field, then lock it in. Four colours per round — the light gets
stronger and the patch more muted, so the cast bites harder as you go. A tinted
light can only take energy away, so a deal now and then would barely move the
patch at all (nothing blue to remove under a yellow light); those are re-dealt,
because an item where "copy what you see" already wins teaches nothing.

Scoring: per colour, ΔE (CIE76) between your lock and the true reflectance →
`100 × clamp(1 − ΔE/30, 0, 1)`; the round score is the mean of the four (shown
running in the HUD as you lock). Every reveal switches the light to neutral so
you watch the cast fall away, and prints your signed hue/sat/light misses; the
round ends with your average bias — which way your eye leans against coloured
light.

Run it: `python3 -m http.server 8080` in this folder, open `localhost:8080`.
No build, no deps, no network. Part of [Art Daily](https://artdaily.sadeali.com/),
a [SadeAli](https://sadeali.com/) experiment.
