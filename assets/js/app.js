/* PFP Flag – everything runs locally in the browser. No network requests except to load our own flag SVGs. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };
  var MAX_PHOTO = 4096, MAX_OVERLAY = 2048, MAX_BYTES = 60 * 1024 * 1024;

  // ---------------------------------------------------------------- state
  var state = {
    photo: null,                       // { src: CanvasImageSource, w, h }
    crop: { zoom: 1, x: 0, y: 0, rot: 0, flip: false },
    shape: 'square',
    mode: 'flag',                      // flag | custom | none
    dragTarget: 'overlay',             // custom mode: overlay | photo
    flag: { id: null, style: 'overlay', opacity: 0.5, ring: 0.12, size: 0.5, fit: 'cut', flip: false, blend: 'source-over', img: null },
    ov: { src: null, w: 0, h: 0, x: 0, y: 0, scale: 1, rot: 0, flip: false, opacity: 1, blend: 'source-over' }
  };
  var STYLE_DEFAULT_OPACITY = { overlay: 0.5, half: 0.85, diag: 0.85, band: 0.9 };

  var canvas = $('canvas'), ctx = canvas.getContext('2d');
  var stage = $('stage');

  // ---------------------------------------------------------------- helpers
  var toastTimer;
  function toast(msg, isErr) {
    var t = $('toast');
    t.textContent = msg; t.className = 'toast show' + (isErr ? ' err' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.className = 'toast'; }, 3200);
  }

  function setupSeg(el, onChange) {
    var btns = Array.prototype.slice.call(el.querySelectorAll('button'));
    function set(v, silent) {
      btns.forEach(function (b) { b.setAttribute('aria-checked', String(b.dataset.v === v)); b.tabIndex = b.dataset.v === v ? 0 : -1; });
      if (!silent) onChange(v);
    }
    btns.forEach(function (b, i) {
      b.addEventListener('click', function () { set(b.dataset.v); });
      b.addEventListener('keydown', function (e) {
        var d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
        if (!d) return;
        e.preventDefault();
        var n = btns[(i + d + btns.length) % btns.length]; n.focus(); set(n.dataset.v);
      });
    });
    var cur = btns.filter(function (b) { return b.getAttribute('aria-checked') === 'true'; })[0];
    if (cur) set(cur.dataset.v, true);
    return { set: set };
  }

  // Draws any decodable image file into a canvas (also fixes EXIF rotation, caps the size).
  function loadFile(file, max) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '') && !/\.(png|jpe?g|webp|gif|avif|svg|bmp|heic)$/i.test(file.name || '')) return reject(new Error('That does not look like an image.'));
      if (file.size > MAX_BYTES) return reject(new Error('That file is too large (60 MB max).'));
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.decoding = 'async';
      img.onload = function () {
        try {
          var w = img.naturalWidth || 1024, h = img.naturalHeight || 1024;
          var k = Math.min(1, max / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
          var cx = c.getContext('2d');
          cx.imageSmoothingQuality = 'high';
          cx.drawImage(img, 0, 0, c.width, c.height);
          resolve({ src: c, w: c.width, h: c.height });
        } catch (e) { reject(new Error('Could not read that image.')); }
        URL.revokeObjectURL(url);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Your browser could not open that image.')); };
      img.src = url;
    });
  }

  // ---------------------------------------------------------------- rendering
  var raf = 0;
  function invalidate() { if (!raf) raf = requestAnimationFrame(function () { raf = 0; render(ctx, canvas.width, canvas); }); }

  function cropLimits() {
    var p = state.photo, c = state.crop, odd = c.rot % 2 === 1;
    var w = odd ? p.h : p.w, h = odd ? p.w : p.h, m = Math.min(w, h);
    return { mx: Math.max(0, (w / m * c.zoom - 1) / 2), my: Math.max(0, (h / m * c.zoom - 1) / 2), w: w, h: h, m: m };
  }
  function clampCrop() {
    if (!state.photo) return;
    var l = cropLimits();
    state.crop.x = clamp(state.crop.x, -l.mx, l.mx); state.crop.y = clamp(state.crop.y, -l.my, l.my);
  }

  function drawPhoto(g, S) {
    var p = state.photo, c = state.crop, l = cropLimits();
    var scale = S / l.m * c.zoom;
    g.save();
    g.translate(S / 2 + clamp(c.x, -l.mx, l.mx) * S, S / 2 + clamp(c.y, -l.my, l.my) * S);
    g.scale(c.flip ? -1 : 1, 1);
    g.rotate(c.rot * Math.PI / 2);
    g.scale(scale, scale);
    g.drawImage(p.src, -p.w / 2, -p.h / 2, p.w, p.h);
    g.restore();
  }

  function flagImage() { return state.flag.id ? state.flag.img : null; }

  function drawFlag(g, S) {
    var f = state.flag, img = flagImage();
    if (!img) return;
    g.save();
    if (f.flip) { g.translate(S, 0); g.scale(-1, 1); }
    g.globalAlpha = f.opacity;
    g.globalCompositeOperation = f.blend;
    if (f.style === 'half') { g.beginPath(); g.rect(0, 0, S * f.size, S); g.clip(); }
    else if (f.style === 'diag') { var L = S * f.size * 2; g.beginPath(); g.moveTo(0, 0); g.lineTo(L, 0); g.lineTo(0, L); g.closePath(); g.clip(); }
    else if (f.style === 'band') { var bh = S * f.size * 0.5; g.beginPath(); g.rect(0, S - bh, S, bh); g.clip(); }
    g.drawImage(img, 0, 0, S, S);
    g.restore();
  }

  function drawOverlay(g, S) {
    var o = state.ov; if (!o.src) return;
    var s = S / Math.max(o.w, o.h) * o.scale;
    g.save();
    g.globalAlpha = o.opacity; g.globalCompositeOperation = o.blend;
    g.translate(S / 2 + o.x * S, S / 2 + o.y * S);
    g.scale(o.flip ? -1 : 1, 1);
    g.rotate(o.rot * Math.PI / 180);
    g.scale(s, s);
    g.drawImage(o.src, -o.w / 2, -o.h / 2, o.w, o.h);
    g.restore();
  }

  function render(g, S, target, opts) {
    opts = opts || {};
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    if (!state.photo) return;
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    if (opts.bg) { g.fillStyle = opts.bg; g.fillRect(0, 0, S, S); }
    g.save();
    if (state.shape === 'round') { g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip(); }
    if (opts.bg && state.shape === 'round') { g.fillStyle = opts.bg; g.fillRect(0, 0, S, S); }

    var f = state.flag;
    if (state.mode === 'flag' && flagImage() && f.style === 'ring') {
      g.save(); if (f.flip) { g.translate(S, 0); g.scale(-1, 1); } g.drawImage(flagImage(), 0, 0, S, S); g.restore();
      var k = 1 - f.ring;
      g.save();
      g.translate(S / 2, S / 2); g.scale(k, k); g.translate(-S / 2, -S / 2);
      g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.clip();
      drawPhoto(g, S);
      g.restore();
    } else {
      drawPhoto(g, S);
      if (state.mode === 'flag') drawFlag(g, S);
    }
    if (state.mode === 'custom') drawOverlay(g, S);
    g.restore();
  }

  function fitCanvas() {
    var r = stage.getBoundingClientRect();
    var px = Math.round(clamp(r.width * (window.devicePixelRatio || 1), 240, 1200));
    if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
    invalidate();
  }
  if (window.ResizeObserver) new ResizeObserver(fitCanvas).observe(stage); else window.addEventListener('resize', fitCanvas);

  // ---------------------------------------------------------------- flags
  var flagCache = {};
  function flagUrl(f, fit) {
    if (f.g === 'pride') return 'assets/flags/pride/' + f.id + '.svg';
    return 'assets/flags/' + (fit === 'cut' ? '1x1' : '4x3') + '/' + f.id + '.svg';
  }
  function loadFlagImage(f, fit) {
    var url = flagUrl(f, fit);
    if (flagCache[url]) return flagCache[url];
    flagCache[url] = fetch(url).then(function (r) {
      if (!r.ok) throw new Error('flag');
      return r.text();
    }).then(function (txt) {
      // Give the SVG a fixed square size so it can be stretched into the square frame in every browser.
      txt = txt.replace(/<svg\b/, '<svg width="1024" height="1024" preserveAspectRatio="none"');
      return new Promise(function (res, rej) {
        var u = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' }));
        var im = new Image();
        im.onload = function () { res(im); };
        im.onerror = function () { rej(new Error('flag')); };
        im.src = u;
      });
    });
    flagCache[url].catch(function () { delete flagCache[url]; });
    return flagCache[url];
  }
  function selectFlag(f) {
    state.flag.id = f.id;
    $('flagName').innerHTML = '<b></b>';
    $('flagName').firstChild.textContent = f.n;
    Array.prototype.forEach.call($('flagGrid').children, function (b) { b.setAttribute('aria-selected', String(b.dataset.id === f.id)); b.tabIndex = b.dataset.id === f.id ? 0 : -1; });
    return refreshFlagImage();
  }
  function refreshFlagImage() {
    var f = window.FLAGS.filter(function (x) { return x.id === state.flag.id; })[0];
    if (!f) { state.flag.img = null; invalidate(); return Promise.resolve(); }
    var want = f.id, fit = state.flag.fit;
    return loadFlagImage(f, fit).then(function (img) {
      if (state.flag.id === want && state.flag.fit === fit) { state.flag.img = img; invalidate(); }
    }, function () { toast('Could not load that flag.', true); });
  }

  var flagBtns = [];
  function buildFlagGrid() {
    var grid = $('flagGrid'), frag = document.createDocumentFragment();
    window.FLAGS.forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'flag-btn'; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', 'false'); b.tabIndex = -1;
      b.dataset.id = f.id; b.dataset.g = f.g; b.title = f.n;
      b._hay = (f.n + ' ' + f.id + ' ' + (f.a || '')).toLowerCase();
      var im = document.createElement('img');
      im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.width = 80; im.height = 60;
      im.src = f.g === 'pride' ? 'assets/flags/pride/' + f.id + '.svg' : 'assets/flags/4x3/' + f.id + '.svg';
      var sp = document.createElement('span'); sp.textContent = f.n;
      b.appendChild(im); b.appendChild(sp);
      b.addEventListener('click', function () { selectFlag(f); });
      frag.appendChild(b); flagBtns.push(b);
    });
    var empty = document.createElement('p'); empty.className = 'empty'; empty.id = 'flagEmpty'; empty.hidden = true; empty.textContent = 'No flags found.';
    frag.appendChild(empty);
    grid.appendChild(frag);
    flagBtns[0].tabIndex = 0;
    grid.addEventListener('keydown', function (e) {
      var vis = flagBtns.filter(function (b) { return !b.hidden; }), i = vis.indexOf(document.activeElement);
      if (i < 0) return;
      var cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length || 1, n = null;
      if (e.key === 'ArrowRight') n = i + 1; else if (e.key === 'ArrowLeft') n = i - 1;
      else if (e.key === 'ArrowDown') n = i + cols; else if (e.key === 'ArrowUp') n = i - cols;
      if (n === null || !vis[n]) return;
      e.preventDefault(); vis[n].tabIndex = 0; document.activeElement.tabIndex = -1; vis[n].focus();
    });
  }
  var filter = 'all';
  function applyFlagFilter() {
    var q = $('flagSearch').value.trim().toLowerCase(), any = false;
    flagBtns.forEach(function (b) {
      var ok = (filter === 'all' || b.dataset.g === filter) && (!q || b._hay.indexOf(q) >= 0);
      b.hidden = !ok; if (ok) any = true;
    });
    $('flagEmpty').hidden = any;
  }

  // ---------------------------------------------------------------- UI sync
  function pct(v) { return Math.round(v * 100) + '%'; }
  function syncUI() {
    var has = !!state.photo;
    stage.classList.toggle('has-img', has);
    $('stageBar').hidden = !has;
    $('clearBtn').disabled = !has; $('dlBtn').disabled = !has; $('copyBtn').disabled = !has;
    $('pickLabel').textContent = has ? 'Change photo' : 'Choose photo';
    ['zoom', 'rotL', 'rotR', 'flipBtn', 'centerBtn'].forEach(function (id) { $(id).disabled = !has; });

    $('zoom').value = Math.round(state.crop.zoom * 100); $('zoomOut').textContent = pct(state.crop.zoom);

    $('flagPane').hidden = state.mode !== 'flag';
    $('customPane').hidden = state.mode !== 'custom';
    var f = state.flag, st = f.style;
    $('flagOpacityField').hidden = st === 'ring';
    $('flagRingField').hidden = st !== 'ring';
    $('flagSizeField').hidden = !(st === 'half' || st === 'diag' || st === 'band');
    $('flagOpacity').value = Math.round(f.opacity * 100); $('flagOpacityOut').textContent = pct(f.opacity);
    $('flagRing').value = Math.round(f.ring * 100); $('flagRingOut').textContent = pct(f.ring);
    $('flagSize').value = Math.round(f.size * 100); $('flagSizeOut').textContent = pct(f.size);
    $('flagFlip').setAttribute('aria-pressed', String(f.flip));

    var o = state.ov, hasOv = !!o.src;
    $('customControls').hidden = !hasOv;
    $('customLabel').textContent = hasOv ? 'Change overlay image' : 'Add an overlay image';
    $('ovScale').value = Math.round(o.scale * 100); $('ovScaleOut').textContent = pct(o.scale);
    $('ovRot').value = Math.round(o.rot); $('ovRotOut').textContent = Math.round(o.rot) + '°';
    $('ovOpacity').value = Math.round(o.opacity * 100); $('ovOpacityOut').textContent = pct(o.opacity);
    $('ovFlip').setAttribute('aria-pressed', String(o.flip));

    var dt = $('dragTarget'); dt.hidden = !(has && state.mode === 'custom' && hasOv);
    $('dragHint').hidden = !dt.hidden;
    invalidate();
  }

  // ---------------------------------------------------------------- photo / overlay loading
  function setPhoto(img) {
    state.photo = img; state.crop = { zoom: 1, x: 0, y: 0, rot: 0, flip: false };
    syncUI(); canvas.focus({ preventScroll: true });
  }
  function setOverlay(img) {
    var o = state.ov;
    o.src = img.src; o.w = img.w; o.h = img.h; o.x = 0; o.y = 0; o.scale = 1; o.rot = 0; o.flip = false; o.opacity = 1; o.blend = 'source-over';
    $('ovBlend').value = 'source-over';
    state.dragTarget = 'overlay'; dragSeg.set('overlay', true);
    syncUI();
  }
  function handleFile(file, kind) {
    loadFile(file, kind === 'overlay' ? MAX_OVERLAY : MAX_PHOTO).then(function (img) {
      if (kind === 'overlay') setOverlay(img); else setPhoto(img);
    }, function (e) { toast(e.message, true); });
  }

  // ---------------------------------------------------------------- interactions
  function target() { return (state.mode === 'custom' && state.ov.src && (state.dragTarget === 'overlay' || !state.photo)) ? 'overlay' : 'photo'; }
  function moveBy(dx, dy) { // in frame units
    if (!state.photo) return;
    if (target() === 'overlay') { state.ov.x = clamp(state.ov.x + dx, -0.7, 0.7); state.ov.y = clamp(state.ov.y + dy, -0.7, 0.7); }
    else { state.crop.x += dx; state.crop.y += dy; clampCrop(); }
    syncUI();
  }
  function zoomBy(mult) {
    if (!state.photo) return;
    if (target() === 'overlay') state.ov.scale = clamp(state.ov.scale * mult, 0.05, 3);
    else { state.crop.zoom = clamp(state.crop.zoom * mult, 1, 5); clampCrop(); }
    syncUI();
  }

  var pointers = {}, pinch0 = 0;
  canvas.addEventListener('pointerdown', function (e) {
    if (!state.photo) return;
    canvas.setPointerCapture(e.pointerId);
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    canvas.classList.add('dragging');
    var ids = Object.keys(pointers);
    if (ids.length === 2) pinch0 = Math.hypot(pointers[ids[0]].x - pointers[ids[1]].x, pointers[ids[0]].y - pointers[ids[1]].y);
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = pointers[e.pointerId]; if (!p) return;
    var r = canvas.getBoundingClientRect(), ids = Object.keys(pointers);
    if (ids.length >= 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0 > 0 && d > 0) zoomBy(d / pinch0);
      pinch0 = d;
      return;
    }
    var dx = (e.clientX - p.x) / r.width, dy = (e.clientY - p.y) / r.height;
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    moveBy(dx, dy);
  });
  function endPointer(e) { delete pointers[e.pointerId]; pinch0 = 0; if (!Object.keys(pointers).length) canvas.classList.remove('dragging'); }
  canvas.addEventListener('pointerup', endPointer); canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', function (e) { if (!state.photo) return; e.preventDefault(); zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015))); }, { passive: false });
  canvas.addEventListener('keydown', function (e) {
    var s = e.shiftKey ? 0.04 : 0.01;
    if (e.key === 'ArrowLeft') moveBy(-s, 0); else if (e.key === 'ArrowRight') moveBy(s, 0);
    else if (e.key === 'ArrowUp') moveBy(0, -s); else if (e.key === 'ArrowDown') moveBy(0, s);
    else if (e.key === '+' || e.key === '=') zoomBy(1.08); else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.08);
    else return;
    e.preventDefault();
  });

  // file pickers + drag & drop + paste
  $('fileInput').addEventListener('change', function (e) { if (e.target.files[0]) handleFile(e.target.files[0], 'photo'); e.target.value = ''; });
  $('overlayInput').addEventListener('change', function (e) { if (e.target.files[0]) handleFile(e.target.files[0], 'overlay'); e.target.value = ''; });
  $('pickBtn').addEventListener('click', function () { $('fileInput').click(); });
  $('clearBtn').addEventListener('click', function () { state.photo = null; syncUI(); });

  function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
  ['dragenter', 'dragover'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { if (!hasFiles(e)) return; e.preventDefault(); var c = $('customDrop'); var onC = c.contains(e.target); stage.classList.toggle('over', !onC); c.classList.toggle('over', onC); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    window.addEventListener(ev, function (e) { if (ev === 'dragleave' && e.relatedTarget) return; stage.classList.remove('over'); $('customDrop').classList.remove('over'); });
  });
  window.addEventListener('drop', function (e) {
    if (!hasFiles(e)) return; e.preventDefault();
    var f = e.dataTransfer.files[0]; if (!f) return;
    handleFile(f, $('customDrop').contains(e.target) ? 'overlay' : 'photo');
  });
  window.addEventListener('paste', function (e) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || '')) return;
    var items = (e.clipboardData && e.clipboardData.files) || [];
    if (items.length && /^image\//.test(items[0].type)) { e.preventDefault(); handleFile(items[0], state.mode === 'custom' && state.photo ? 'overlay' : 'photo'); }
  });

  // crop controls
  $('zoom').addEventListener('input', function () { state.crop.zoom = clamp(this.value / 100, 1, 5); clampCrop(); syncUI(); });
  $('rotL').addEventListener('click', function () { state.crop.rot = (state.crop.rot + 3) % 4; state.crop.x = state.crop.y = 0; syncUI(); });
  $('rotR').addEventListener('click', function () { state.crop.rot = (state.crop.rot + 1) % 4; state.crop.x = state.crop.y = 0; syncUI(); });
  $('flipBtn').addEventListener('click', function () { state.crop.flip = !state.crop.flip; syncUI(); });
  $('centerBtn').addEventListener('click', function () { state.crop = { zoom: 1, x: 0, y: 0, rot: 0, flip: false }; syncUI(); });
  setupSeg($('shape'), function (v) { state.shape = v; syncUI(); });

  // overlay mode
  var dragSeg = setupSeg($('dragTarget'), function (v) { state.dragTarget = v; syncUI(); });
  setupSeg($('mode'), function (v) { state.mode = v; syncUI(); });

  // flag controls
  $('flagSearch').addEventListener('input', applyFlagFilter);
  setupSeg($('flagFilter'), function (v) { filter = v; applyFlagFilter(); });
  setupSeg($('flagStyle'), function (v) {
    state.flag.style = v;
    if (STYLE_DEFAULT_OPACITY[v] !== undefined) state.flag.opacity = STYLE_DEFAULT_OPACITY[v];
    syncUI();
  });
  setupSeg($('flagFit'), function (v) { state.flag.fit = v; refreshFlagImage(); });
  $('flagOpacity').addEventListener('input', function () { state.flag.opacity = this.value / 100; syncUI(); });
  $('flagRing').addEventListener('input', function () { state.flag.ring = this.value / 100; syncUI(); });
  $('flagSize').addEventListener('input', function () { state.flag.size = this.value / 100; syncUI(); });
  $('flagFlip').addEventListener('click', function () { state.flag.flip = !state.flag.flip; syncUI(); });
  $('flagBlend').addEventListener('change', function () { state.flag.blend = this.value; syncUI(); });

  // custom overlay controls
  $('ovScale').addEventListener('input', function () { state.ov.scale = this.value / 100; syncUI(); });
  $('ovRot').addEventListener('input', function () { state.ov.rot = +this.value; syncUI(); });
  $('ovOpacity').addEventListener('input', function () { state.ov.opacity = this.value / 100; syncUI(); });
  $('ovBlend').addEventListener('change', function () { state.ov.blend = this.value; syncUI(); });
  $('ovFlip').addEventListener('click', function () { state.ov.flip = !state.ov.flip; syncUI(); });
  $('ovRemove').addEventListener('click', function () { state.ov.src = null; syncUI(); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-preset]'), function (b) {
    b.addEventListener('click', function () {
      var o = state.ov, v = b.dataset.preset;
      o.rot = 0;
      if (v === 'cover') { o.scale = Math.max(o.w, o.h) / Math.min(o.w, o.h); o.x = o.y = 0; }
      else if (v === 'fit') { o.scale = 1; o.x = o.y = 0; }
      else { o.scale = 0.36; o.x = v.indexOf('l') >= 0 ? -0.29 : 0.29; o.y = v.indexOf('t') >= 0 ? -0.29 : 0.29; }
      syncUI();
    });
  });

  // ---------------------------------------------------------------- export
  function exportCanvas() {
    var sel = $('expSize').value, fmt = $('expFmt').value, S;
    if (sel === 'native') { var l = cropLimits(); S = clamp(Math.round(l.m / state.crop.zoom), 256, 4096); }
    else S = +sel;
    var c = document.createElement('canvas'); c.width = c.height = S;
    render(c.getContext('2d'), S, c, { bg: fmt === 'image/jpeg' ? '#ffffff' : null });
    return { canvas: c, fmt: fmt };
  }
  function toBlob(c, fmt) { return new Promise(function (res) { c.toBlob(res, fmt, 0.93); }); }
  function fileName(fmt) {
    var base = 'pfp';
    if (state.mode === 'flag' && state.flag.id) base += '-' + state.flag.id.replace(/^pride-/, '');
    else if (state.mode === 'custom' && state.ov.src) base += '-custom';
    return base + '.' + (fmt === 'image/jpeg' ? 'jpg' : fmt === 'image/webp' ? 'webp' : 'png');
  }
  $('dlBtn').addEventListener('click', function () {
    if (!state.photo) return;
    var ex = exportCanvas();
    toBlob(ex.canvas, ex.fmt).then(function (blob) {
      if (!blob) return toast('Your browser could not create that file.', true);
      var u = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = u; a.download = fileName(ex.fmt); document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
      toast('Saved ' + a.download + ' ✨');
    });
  });
  $('copyBtn').addEventListener('click', function () {
    if (!state.photo) return;
    if (!(navigator.clipboard && window.ClipboardItem)) return toast('Copying images is not supported here – use Download.', true);
    var save = $('expFmt').value; // clipboard only reliably supports PNG
    var c = exportCanvas().canvas;
    navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob(c, 'image/png') })]).then(function () { toast('Copied to clipboard 📋'); },
      function () { toast('Could not copy – use Download instead.', true); });
  });

  // ---------------------------------------------------------------- theme
  function isDark() {
    var t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches;
  }
  function paintTheme() {
    var b = $('themeBtn'); b.innerHTML = '<i data-icon="' + (isDark() ? 'sun' : 'moon') + '"></i>';
    b.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode');
    window.paintIcons(b);
  }
  $('themeBtn').addEventListener('click', function () {
    var next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('pfpflag-theme', next); } catch (e) {}
    paintTheme();
  });

  // ---------------------------------------------------------------- init
  buildFlagGrid();
  paintTheme();
  fitCanvas();
  syncUI();
  window.__pfp = { state: state, render: render }; // handy for debugging in the console
})();
