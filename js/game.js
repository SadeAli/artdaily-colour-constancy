/* ============================================================
   game.js — Colour Constancy.
   A patch sits on a loud background; simultaneous contrast pushes
   the eye. The player rebuilds the patch's TRUE colour with HSL
   sliders on a neutral grey field, locks it in, and the reveal
   shows both colours side by side on both fields — the illusion
   collapsing is the lesson. Four items per round; scored by ΔE
   (CIE76). DOM-based: no canvas, the fields ARE the artwork, so
   their generated colours stay identical in both themes.
   ============================================================ */
(function () {
  'use strict';

  var SLUG = 'colour-constancy';
  var ITEMS_PER_ROUND = 4;
  /* The honest grey. Fixed in both themes on purpose — it is the
     measuring instrument, not part of the page chrome. */
  var NEUTRAL = { r: 127, g: 127, b: 127 };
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

  /* sRGB 0–255 → CIE Lab (D65 white point). */
  function rgbToLab(rgb) {
    function lin(u) { u /= 255; return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4); }
    var r = lin(rgb.r), g = lin(rgb.g), b = lin(rgb.b);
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

  /* One item: true colour C + its lying background. t 0→1 ramps
     difficulty: the bg drifts toward C's complement while C loses
     chroma — a stronger push against a weaker anchor. Integer HSL
     means an exact slider match (and so a 100) is always possible.
     Hue offset ≥ 55° guarantees C never shares the bg hue. */
  function genItem(t, rnd) {
    function ri(lo, hi) { return Math.round(lo + rnd() * (hi - lo)); }
    var cH = ri(0, 359);
    var off = ri(lerp(55, 145, t), lerp(105, 180, t));
    var sign = rnd() < 0.5 ? -1 : 1;
    return {
      c: { h: cH, s: ri(lerp(56, 30, t), lerp(68, 42, t)), l: ri(42, 64) },
      bg: { h: ((cH + sign * off) % 360 + 360) % 360, s: ri(60, 85), l: ri(42, 60) },
    };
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
  var readout = document.getElementById('ccReadout');
  var btnLock = document.getElementById('btnLock');
  var slH = document.getElementById('slH');
  var slS = document.getElementById('slS');
  var slL = document.getElementById('slL');
  var vaH = document.getElementById('vaH');
  var vaS = document.getElementById('vaS');
  var vaL = document.getElementById('vaL');
  var sliders = [slH, slS, slL];

  ArtDaily.init({ slug: SLUG });

  function css(rgb) { return 'rgb(' + rgb.r + ',' + rgb.g + ',' + rgb.b + ')'; }

  /* fixed hue-wheel track, built once */
  var HUE_TRACK = (function () {
    var stops = [];
    for (var h = 0; h <= 360; h += 30) stops.push(css(hslToRgb({ h: h, s: 75, l: 55 })));
    return 'linear-gradient(to right,' + stops.join(',') + ')';
  })();

  /* ---- round state ---- */
  var round = 0, itemIdx = 0, items = [], itemScores = [], phase = 'idle';
  var player = { h: START_HSL.h, s: START_HSL.s, l: START_HSL.l };
  var lastDE = 0, lastScore = 0;

  /* ---- painting (all generated colours applied inline here; theme-
     dependent inks live in css/style.css as tokens, so theme flips
     recolour the chrome without JS) ---- */
  function paint() {
    var it = items[itemIdx];
    var mine = hslToRgb(player);

    neuField.style.background = css(NEUTRAL);
    neuYours.style.background = css(mine);
    if (it) {
      var truth = hslToRgb(it.c);
      ctxField.style.background = css(hslToRgb(it.bg));
      ctxTrue.style.background = css(truth);
      ctxYours.style.background = css(mine);
      neuTrue.style.background = css(truth);
    }

    /* slider tracks follow the player's colour so the search is honest */
    slH.style.background = HUE_TRACK;
    slS.style.background = 'linear-gradient(to right,' +
      css(hslToRgb({ h: player.h, s: 0, l: player.l })) + ',' +
      css(hslToRgb({ h: player.h, s: 100, l: player.l })) + ')';
    slL.style.background = 'linear-gradient(to right,' +
      css(hslToRgb({ h: player.h, s: player.s, l: 0 })) + ',' +
      css(hslToRgb({ h: player.h, s: player.s, l: 50 })) + ',' +
      css(hslToRgb({ h: player.h, s: player.s, l: 100 })) + ')';

    wrap.classList.toggle('is-reveal', phase === 'reveal' || phase === 'done');

    if (phase === 'reveal' || phase === 'done') {
      readout.hidden = false;
      readout.innerHTML = '';
      var strong = document.createElement('span');
      strong.className = 'cc-de'; /* accent via CSS token — AA on both themes */
      strong.textContent = 'ΔE ' + lastDE.toFixed(1);
      readout.appendChild(strong);
      readout.appendChild(document.createTextNode(' → ' + Math.round(lastScore) + '/100'));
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

  /* ---- item / round flow ---- */
  function startItem() {
    phase = 'adjust';
    player = { h: START_HSL.h, s: START_HSL.s, l: START_HSL.l };
    syncSliders();
    for (var i = 0; i < sliders.length; i++) sliders[i].disabled = false;
    btnLock.disabled = false;
    btnLock.textContent = 'lock it in';
    hint.textContent = 'colour ' + (itemIdx + 1) + ' of ' + ITEMS_PER_ROUND +
      ' — rebuild what the patch actually is, then lock it in.';
    paint();
  }

  function lockItem() {
    phase = 'reveal';
    var it = items[itemIdx];
    lastDE = deltaE76(hslToRgb(player), hslToRgb(it.c));
    lastScore = scoreItem(lastDE);
    itemScores.push(lastScore);
    for (var i = 0; i < sliders.length; i++) sliders[i].disabled = true;
    btnLock.textContent = (itemIdx + 1 < ITEMS_PER_ROUND) ? 'next colour →' : 'finish round ✓';
    hint.textContent = 'same two colours on both fields — watch the illusion collapse.';
    paint();
  }

  function finishRound() {
    phase = 'done';
    btnLock.disabled = true;
    var res = ArtDaily.report(scoreRound(itemScores));
    hudScore.textContent = String(res.score);
    hudBest.textContent = res.best === null ? '–' : String(res.best);
    hint.textContent = 'Round done — press “new round” to go again.';
    showToast((res.isNewBest ? 'new best! ' : 'score ') + res.score + ' / 100', res.isNewBest);
    paint();
  }

  function newRound() {
    round += 1;
    itemIdx = 0;
    itemScores = [];
    items = [];
    for (var i = 0; i < ITEMS_PER_ROUND; i++) {
      items.push(genItem(i / (ITEMS_PER_ROUND - 1), Math.random));
    }
    hudRound.textContent = String(round);
    hudScore.textContent = '–';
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
  document.getElementById('btnRound').addEventListener('click', newRound);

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
