/* ============================================================
   game.js — Colour Constancy.
   One coloured light tints a whole mini-scene: the ground, a
   white card, a grey block, an off-hue object, and the patch.
   The scene is composed honestly — reflectance × illuminant per
   channel in LINEAR RGB — so the ground truth matches the
   game's name: the player must discount the light and rebuild
   the patch's true surface colour with HSL sliders on a neutral
   grey field. The reveal switches the light to neutral and the
   cast falls away — the collapse is the lesson. Four items per
   round; scored by ΔE (CIE76). DOM-based: no canvas, the fields
   ARE the artwork, so their generated colours stay identical in
   both themes.
   ============================================================ */
(function () {
  'use strict';

  var SLUG = 'colour-constancy';
  var ITEMS_PER_ROUND = 4;
  /* The honest grey. Fixed in both themes on purpose — it is the
     measuring instrument, not part of the page chrome. */
  var NEUTRAL = { r: 127, g: 127, b: 127 };
  var NEUTRAL_GAINS = { r: 1, g: 1, b: 1 };
  var START_HSL = { h: 180, s: 40, l: 55 };

  /* ============================================================
     pure colour math + scoring — data in, numbers out, no DOM
     ============================================================ */

  function clamp01(v) { return Math.max(0, Math.min(1, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* HSL (h 0–359, s/l 0–100) → sRGB 0–255. Own conversion so the
     bytes we paint and the bytes we score are identical. */
  function hslToRgb(hsl) {
    var s = hsl.s / 100, l = hsl.l / 100;
    var c = (1 - Math.abs(2 * l - 1)) * s;
    var hp = (((hsl.h % 360) + 360) % 360) / 60;
    var x = c * (1 - Math.abs(hp % 2 - 1));
    var r = 0, g = 0, b = 0;
    if (hp < 1) { r = c; g = x; }
    else if (hp < 2) { r = x; g = c; }
    else if (hp < 3) { g = c; b = x; }
    else if (hp < 4) { g = x; b = c; }
    else if (hp < 5) { r = x; b = c; }
    else { r = c; b = x; }
    var m = l - c / 2;
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255),
    };
  }

  /* sRGB byte 0–255 → linear light 0–1, and back. */
  function srgb2lin(u) {
    u /= 255;
    return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
  }
  function lin2srgb(y) {
    var u = y <= 0.0031308 ? y * 12.92 : 1.055 * Math.pow(y, 1 / 2.4) - 0.055;
    return Math.round(clamp01(u) * 255);
  }

  /* A coloured illuminant as linear-RGB gains ≤ 1: a tinted light
     only removes energy relative to neutral, so nothing ever clips.
     amp 0 is neutral light; higher amp = stronger cast. */
  function lightGains(h, amp) {
    var tint = hslToRgb({ h: h, s: 90, l: 60 });
    var r = srgb2lin(tint.r), g = srgb2lin(tint.g), b = srgb2lin(tint.b);
    var m = Math.max(r, g, b) || 1;   /* a black tint would divide by zero */
    return {
      r: (1 - amp) + amp * r / m,
      g: (1 - amp) + amp * g / m,
      b: (1 - amp) + amp * b / m,
    };
  }

  /* A surface reflectance (HSL) seen under the light: reflectance ×
     illuminant per channel in LINEAR RGB — real light math, not a
     screen-space tint. Neutral gains round-trip to the reflectance. */
  function litRgb(hsl, gains) {
    var rgb = hslToRgb(hsl);
    return {
      r: lin2srgb(srgb2lin(rgb.r) * gains.r),
      g: lin2srgb(srgb2lin(rgb.g) * gains.g),
      b: lin2srgb(srgb2lin(rgb.b) * gains.b),
    };
  }

  /* sRGB 0–255 → CIE Lab (D65 white point). */
  function rgbToLab(rgb) {
    var r = srgb2lin(rgb.r), g = srgb2lin(rgb.g), b = srgb2lin(rgb.b);
    var x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
    var y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
    var z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
    function f(t) { return t > 0.008856 ? Math.pow(t, 1 / 3) : 7.787 * t + 16 / 116; }
    var fx = f(x), fy = f(y), fz = f(z);
    return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
  }

  function deltaE76(rgbA, rgbB) {
    var A = rgbToLab(rgbA), B = rgbToLab(rgbB);
    return Math.sqrt(
      (A.L - B.L) * (A.L - B.L) +
      (A.a - B.a) * (A.a - B.a) +
      (A.b - B.b) * (A.b - B.b)
    );
  }

  /* 100 at ΔE 0, linearly down to 0 at ΔE 30. A ballpark match
     (ΔE ~18) still lands ~40; ΔE ≤ 3 is a 90+ painter's eye. */
  function scoreItem(dE) { return 100 * clamp01(1 - dE / 30); }

  function scoreRound(itemScores) {
    var sum = 0;
    for (var i = 0; i < itemScores.length; i++) sum += itemScores[i];
    return itemScores.length ? sum / itemScores.length : 0;
  }

  /* shortest signed hue difference a−b, in [−180, 180) — an exact
     antipode reports −180, since either sign is equally true. */
  function signedHueDiff(a, b) {
    return ((a - b + 540) % 360) - 180;
  }

  /* coarse painter's name for a hue — reveal copy only. */
  function hueName(h) {
    h = ((h % 360) + 360) % 360;
    var stops = [
      [15, 'red'], [45, 'orange'], [70, 'yellow'], [100, 'yellow-green'],
      [160, 'green'], [200, 'teal'], [255, 'blue'], [290, 'violet'],
      [335, 'magenta'], [360, 'red'],
    ];
    for (var i = 0; i < stops.length; i++) if (h < stops[i][0]) return stops[i][1];
    return 'red';
  }

  /* signed delta → '+7', '−3', '±0' (formatting for the reveal). */
  function fmtDelta(d, unit) {
    var r = Math.round(d);
    if (r === 0) return '±0' + unit;
    return (r > 0 ? '+' : '−') + Math.abs(r) + unit;
  }

  /* How far the light must actually move the patch, in ΔE, for the deal
     to be worth playing. A tinted light only REMOVES energy, so some
     pairings barely bite — a yellow light on a patch holding almost no
     blue has nothing to take away, and the patch sits there unchanged.
     Those deals teach nothing and hand a free 95 to "just copy what you
     see", so we re-deal them (bounded; the strongest cast tried wins). */
  var CAST_FLOOR = 6;
  var CAST_TRIES = 12;

  /* One item: true surface colour C (a reflectance) + one coloured
     light over the whole scene. t 0→1 ramps difficulty: the light
     gets stronger (amp) while C loses chroma — a bigger cast to
     discount against a weaker anchor. Integer HSL means an exact
     slider match (and so a 100) is always possible. The light hue
     stays ≥ 55° from C's hue so the cast never masquerades as the
     patch itself. Anchors — a white card, a grey block, one off-hue
     object — share the light: read the light off them, subtract it. */
  function genItem(t, rnd) {
    function ri(lo, hi) { return Math.round(lo + rnd() * (hi - lo)); }
    function candidate() {
      var cH = ri(0, 359);
      var off = ri(lerp(55, 120, t), lerp(120, 175, t));
      var sign = rnd() < 0.5 ? -1 : 1;
      return {
        c: { h: cH, s: ri(lerp(56, 30, t), lerp(68, 42, t)), l: ri(42, 64) },
        light: {
          h: ((cH + sign * off) % 360 + 360) % 360,
          amp: lerp(0.22, 0.46, t) * (0.9 + 0.2 * rnd()),
        },
        bg: { h: ri(0, 359), s: ri(6, 16), l: ri(64, 76) },
        anchors: [
          { h: 0, s: 0, l: ri(93, 97) },                                 /* white card   */
          { h: 0, s: 0, l: ri(48, 60) },                                 /* grey block   */
          { h: (cH + ri(140, 220)) % 360, s: ri(45, 60), l: ri(45, 60) },/* off-hue prop */
        ],
      };
    }
    /* how far this light drags the patch away from its true colour */
    function cast(it) {
      return deltaE76(litRgb(it.c, lightGains(it.light.h, it.light.amp)), hslToRgb(it.c));
    }
    var best = candidate(), bestCast = cast(best);
    for (var i = 0; i < CAST_TRIES && bestCast < CAST_FLOOR; i++) {
      var next = candidate(), nextCast = cast(next);
      if (nextCast > bestCast) { best = next; bestCast = nextCast; }
    }
    return best;
  }

  /* ============================================================
     DOM wiring
     ============================================================ */

  var hint = document.getElementById('hint');
  var toast = document.getElementById('toast');
  var hudRound = document.getElementById('hudRound');
  var hudScore = document.getElementById('hudScore');
  var hudBest = document.getElementById('hudBest');

  var wrap = document.getElementById('ccWrap');
  var ctxField = document.getElementById('ccCtx');
  var neuField = document.getElementById('ccNeu');
  var ctxTrue = document.getElementById('ccCtxTrue');
  var ctxYours = document.getElementById('ccCtxYours');
  var neuYours = document.getElementById('ccNeuYours');
  var neuTrue = document.getElementById('ccNeuTrue');
  var ctxCap = document.getElementById('ccCtxCap');
  var readout = document.getElementById('ccReadout');
  var btnLock = document.getElementById('btnLock');
  var btnRound = document.getElementById('btnRound');
  var slH = document.getElementById('slH');
  var slS = document.getElementById('slS');
  var slL = document.getElementById('slL');
  var vaH = document.getElementById('vaH');
  var vaS = document.getElementById('vaS');
  var vaL = document.getElementById('vaL');
  var sliders = [slH, slS, slL];
  var nudges = document.querySelectorAll('.cc-nudge');
  var anchorEls = [
    document.getElementById('anch0'),
    document.getElementById('anch1'),
    document.getElementById('anch2'),
  ];

  ArtDaily.init({ slug: SLUG });

  function css(rgb) { return 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')'; }

  /* ---- round state ---- */
  var round = 0, itemIdx = 0, items = [], itemScores = [], phase = 'idle';
  var player = { h: START_HSL.h, s: START_HSL.s, l: START_HSL.l };
  var lastDE = 0, lastScore = 0, lastD = null;
  var roundDeltas = [], roundBias = null;

  /* ---- painting (all generated colours applied inline here; theme-
     dependent inks live in css/style.css as tokens, so theme flips
     recolour the chrome without JS) ---- */
  function paint() {
    var it = items[itemIdx];
    var mine = hslToRgb(player);
    var reveal = phase === 'reveal' || phase === 'done';

    neuField.style.background = css(NEUTRAL);
    neuYours.style.background = css(mine);
    if (it) {
      /* the reveal switches the light OFF — every surface repaints
         as pure reflectance and the cast falls away */
      var gains = reveal ? NEUTRAL_GAINS : lightGains(it.light.h, it.light.amp);
      ctxField.style.background = css(litRgb(it.bg, gains));
      ctxTrue.style.background = css(litRgb(it.c, gains));
      ctxYours.style.background = css(mine); /* only shown on reveal, under neutral light */
      for (var ai = 0; ai < anchorEls.length; ai++) {
        anchorEls[ai].style.background = css(litRgb(it.anchors[ai], gains));
      }
      neuTrue.style.background = css(hslToRgb(it.c));
      ctxCap.textContent = reveal
        ? 'the ' + hueName(it.light.h) + ' light switched off — true colours'
        : 'the scene — one coloured light over everything';
    }

    /* slider tracks follow the player's colour so the search is
       honest — including the hue track, at the CURRENT sat/light */
    var hueStops = [];
    for (var h = 0; h <= 360; h += 30) {
      hueStops.push(css(hslToRgb({ h: h, s: player.s, l: player.l })));
    }
    slH.style.background = 'linear-gradient(to right,' + hueStops.join(',') + ')';
    slS.style.background = 'linear-gradient(to right,' +
      css(hslToRgb({ h: player.h, s: 0, l: player.l })) + ',' +
      css(hslToRgb({ h: player.h, s: 100, l: player.l })) + ')';
    slL.style.background = 'linear-gradient(to right,' +
      css(hslToRgb({ h: player.h, s: player.s, l: 0 })) + ',' +
      css(hslToRgb({ h: player.h, s: player.s, l: 50 })) + ',' +
      css(hslToRgb({ h: player.h, s: player.s, l: 100 })) + ')';

    wrap.classList.toggle('is-reveal', reveal);

    if (reveal) {
      readout.hidden = false;
      readout.innerHTML = '';
      var strong = document.createElement('span');
      strong.className = 'cc-de'; /* accent via CSS token — AA on both themes */
      strong.textContent = 'ΔE ' + lastDE.toFixed(1);
      readout.appendChild(strong);
      readout.appendChild(document.createTextNode(
        ' → ' + Math.round(lastScore) + '/100 · hue ' + fmtDelta(lastD.h, '°') +
        ' · sat ' + fmtDelta(lastD.s, '') + ' · light ' + fmtDelta(lastD.l, '')
      ));
      if (phase === 'done' && roundBias) {
        readout.appendChild(document.createElement('br'));
        readout.appendChild(document.createTextNode(
          'round bias: hue ' + fmtDelta(roundBias.h, '°') +
          ' · sat ' + fmtDelta(roundBias.s, '') +
          ' · light ' + fmtDelta(roundBias.l, '') +
          ' — how your eye leans against coloured light'
        ));
      }
    } else {
      readout.hidden = true;
    }
  }

  function syncSliders() {
    slH.value = String(player.h);
    slS.value = String(player.s);
    slL.value = String(player.l);
    vaH.textContent = player.h + '°';
    vaS.textContent = player.s + '%';
    vaL.textContent = player.l + '%';
  }

  function setAdjustEnabled(on) {
    for (var i = 0; i < sliders.length; i++) sliders[i].disabled = !on;
    for (var j = 0; j < nudges.length; j++) nudges[j].disabled = !on;
  }

  /* ---- item / round flow ---- */
  function startItem() {
    phase = 'adjust';
    player = { h: START_HSL.h, s: START_HSL.s, l: START_HSL.l };
    syncSliders();
    setAdjustEnabled(true);
    btnLock.disabled = false;
    btnLock.textContent = 'lock it in';
    hint.textContent = 'colour ' + (itemIdx + 1) + ' of ' + ITEMS_PER_ROUND +
      ' — read the light off the white card, rebuild the patch’s true colour, lock it in.';
    paint();
  }

  function lockItem() {
    phase = 'reveal';
    var it = items[itemIdx];
    lastDE = deltaE76(hslToRgb(player), hslToRgb(it.c));
    lastScore = scoreItem(lastDE);
    lastD = {
      h: signedHueDiff(player.h, it.c.h),
      s: player.s - it.c.s,
      l: player.l - it.c.l,
    };
    itemScores.push(lastScore);
    roundDeltas.push(lastD);
    /* running round average keeps the round legible mid-flight */
    hudScore.textContent = String(Math.round(scoreRound(itemScores)));
    setAdjustEnabled(false);
    btnLock.textContent = (itemIdx + 1 < ITEMS_PER_ROUND) ? 'next colour →' : 'finish round ✓';
    hint.textContent = 'the ' + hueName(it.light.h) +
      ' light is off — same two colours on both fields now.';
    paint();
  }

  function finishRound() {
    phase = 'done';
    btnLock.disabled = true;
    var n = roundDeltas.length, sh = 0, ss = 0, sl = 0;
    for (var i = 0; i < n; i++) { sh += roundDeltas[i].h; ss += roundDeltas[i].s; sl += roundDeltas[i].l; }
    roundBias = n ? { h: sh / n, s: ss / n, l: sl / n } : null;
    var res = ArtDaily.report(scoreRound(itemScores));
    hudScore.textContent = String(res.score);
    hudBest.textContent = res.best === null ? '–' : String(res.best);
    hint.textContent = 'Round done — the bias line under the chips is your eye’s average lean. Press “new round” to go again.';
    btnRound.classList.add('btn-primary');
    showToast((res.isNewBest ? 'new best! ' : 'score ') + res.score + ' / 100', res.isNewBest);
    paint();
  }

  function newRound() {
    round += 1;
    itemIdx = 0;
    itemScores = [];
    roundDeltas = [];
    roundBias = null;
    items = [];
    for (var i = 0; i < ITEMS_PER_ROUND; i++) {
      items.push(genItem(i / (ITEMS_PER_ROUND - 1), Math.random));
    }
    hudRound.textContent = String(round);
    hudScore.textContent = '–';
    /* mid-round, "lock it in" is the only primary action */
    btnRound.classList.remove('btn-primary');
    startItem();
  }

  /* ---- input ---- */
  function onSlide() {
    if (phase !== 'adjust') return;
    player = {
      h: parseInt(slH.value, 10) || 0,
      s: parseInt(slS.value, 10) || 0,
      l: parseInt(slL.value, 10) || 0,
    };
    syncSliders();
    paint();
  }
  for (var si = 0; si < sliders.length; si++) sliders[si].addEventListener('input', onSlide);

  /* ±1 nudge steppers — exact landings without thumb-luck on touch */
  function onNudge(ev) {
    if (phase !== 'adjust') return;
    var k = ev.currentTarget.dataset.k;
    var d = parseInt(ev.currentTarget.dataset.d, 10) || 0;
    if (k === 'h') player.h = ((player.h + d) % 360 + 360) % 360;
    else player[k] = Math.max(0, Math.min(100, player[k] + d));
    syncSliders();
    paint();
  }
  for (var ni = 0; ni < nudges.length; ni++) nudges[ni].addEventListener('click', onNudge);

  btnLock.addEventListener('click', function () {
    if (phase === 'adjust') { lockItem(); return; }
    if (phase !== 'reveal') return;
    if (itemIdx + 1 < ITEMS_PER_ROUND) { itemIdx += 1; startItem(); }
    else { finishRound(); }
  });

  var toastTimer = null;
  function showToast(msg, celebrate) {
    toast.innerHTML = '';
    var s = document.createElement('span');
    s.className = celebrate ? 'toast-accent' : '';
    s.textContent = msg;
    toast.appendChild(s);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 2200);
  }

  /* ---- chrome wiring ---- */
  btnRound.addEventListener('click', function () {
    /* a mid-round misclick must never silently eat locked work */
    if (phase !== 'done' && itemScores.length > 0 &&
        !window.confirm('Abandon this round? ' + itemScores.length + ' locked colour' +
          (itemScores.length === 1 ? '' : 's') + ' will be lost.')) return;
    newRound();
  });

  var btnHow = document.getElementById('btnHow');
  var howTo = document.getElementById('howTo');
  btnHow.addEventListener('click', function () {
    howTo.hidden = !howTo.hidden;
    btnHow.setAttribute('aria-expanded', String(!howTo.hidden));
  });

  ArtDaily.onTheme(paint);
  window.addEventListener('resize', paint);

  /* ---- boot ---- */
  var best = ArtDaily.best();
  hudBest.textContent = best === null ? '–' : String(best);
  newRound();
})();
