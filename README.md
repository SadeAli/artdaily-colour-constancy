# Colour Constancy 🎭

Match what the colour *is*, not what it looks like. A patch sits on a loud
background that pushes your eye (simultaneous contrast); you rebuild its true
colour with hue/sat/light sliders on a neutral grey field and lock it in.
Four colours per round — backgrounds drift toward the complement and the
patch gets more muted, so the illusion bites harder as you go.

Scoring: per colour, ΔE (CIE76) between your lock and the truth →
`100 × clamp(1 − ΔE/30, 0, 1)`; the round score is the mean of the four.
After every lock the reveal shows both colours side by side on grey *and*
on the vivid background, with the ΔE — the delta is the lesson.

Run it: `python3 -m http.server 8080` in this folder, open `localhost:8080`.
No build, no deps, no network. Part of [Art Daily](https://artdaily.sadeali.com/),
a [SadeAli](https://sadeali.com/) experiment.
