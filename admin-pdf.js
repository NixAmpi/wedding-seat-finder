/* Editor tab "Export PDF": options, page-1 preview, downloads. The PDFs themselves are made by pdf.js. */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var X = window.SeatPDF, panel = $('panel-pdf');
  if (!X || !panel || !window.SeatEditor) return;

  var OPT_KEY = 'findYourSeat.pdfOptions';
  var state = { opts: {}, selected: {}, preview: 'poster', base: null, baseKey: '', busy: false };
  var k;
  for (k in X.DEFAULTS) state.opts[k] = X.DEFAULTS[k];
  X.DOCS.forEach(function (d) { state.selected[d.id] = true; });
  try {
    var saved = JSON.parse(localStorage.getItem(OPT_KEY) || 'null');
    if (saved && saved.opts) for (k in saved.opts) if (k in X.DEFAULTS) state.opts[k] = saved.opts[k];
    if (saved && saved.selected) for (k in saved.selected) if (k in state.selected) state.selected[k] = !!saved.selected[k];
    if (saved && saved.preview && state.selected[saved.preview] !== undefined) state.preview = saved.preview;
  } catch (e) { /* ignore */ }
  function persist() { try { localStorage.setItem(OPT_KEY, JSON.stringify({ opts: state.opts, selected: state.selected, preview: state.preview })); } catch (e) { /* ignore */ } }

  function status(t, isError) { $('pdfStatus').textContent = t || ''; $('pdfStatus').classList.toggle('is-warn', !!isError); }

  /* ---------- controls ---------- */
  function syncControls() {
    panel.querySelectorAll('[data-pdf-opt]').forEach(function (n) {
      var v = state.opts[n.getAttribute('data-pdf-opt')];
      if (n.type === 'checkbox') n.checked = !!v; else n.value = String(v);
    });
    panel.querySelectorAll('[data-pdf-select]').forEach(function (n) { n.checked = !!state.selected[n.getAttribute('data-pdf-select')]; });
    panel.querySelectorAll('.pdf-doc').forEach(function (d) {
      var on = d.getAttribute('data-doc') === state.preview;
      d.classList.toggle('is-previewed', on);
      d.classList.toggle('is-off', !state.selected[d.getAttribute('data-doc')]);
      var b = d.querySelector('.pdf-show');
      b.textContent = on ? 'In preview' : 'Preview';
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var n = selectedIds().length;
    $('pdfExportAll').disabled = !n;
    $('pdfExportAll').textContent = n > 1 ? 'Export ' + n + ' PDFs (.zip)' : n === 1 ? 'Export PDF' : 'Select a document';
  }
  function selectedIds() { return X.DOCS.filter(function (d) { return state.selected[d.id]; }).map(function (d) { return d.id; }); }

  panel.querySelectorAll('[data-pdf-opt]').forEach(function (n) {
    n.addEventListener('change', function () {
      var key = n.getAttribute('data-pdf-opt');
      state.opts[key] = n.type === 'checkbox' ? n.checked : key === 'perPage' ? +n.value : n.value;
      persist(); syncControls();
      var doc = n.closest('.pdf-doc');
      if (doc) state.preview = doc.getAttribute('data-doc'); // changing a document's option shows it
      syncControls();
      refresh();
    });
  });
  panel.querySelectorAll('[data-pdf-select]').forEach(function (n) {
    n.addEventListener('change', function () { state.selected[n.getAttribute('data-pdf-select')] = n.checked; persist(); syncControls(); });
  });
  panel.querySelectorAll('[data-pdf-preview]').forEach(function (b) {
    b.addEventListener('click', function () { state.preview = b.getAttribute('data-pdf-preview'); persist(); syncControls(); refresh(); });
  });

  /* ---------- data from the editor (the autosaved draft) ---------- */
  function ensureBase() {
    var data = window.SeatEditor.data();
    var key = JSON.stringify(data);
    if (state.base && state.baseKey === key) return Promise.resolve(state.base);
    status('Loading fonts…');
    return X.prepare(data).then(function (b) { state.base = b; state.baseKey = key; status(''); return b; });
  }

  /* ---------- preview of page 1 ---------- */
  var seq = 0;
  function refresh() {
    if (panel.hidden) return;
    var my = ++seq, id = state.preview, info = X.DOCS.filter(function (d) { return d.id === id; })[0];
    $('pdfPreviewName').textContent = info.name;
    $('pdfDownloadOne').textContent = 'Download ' + info.name + ' (PDF)';
    return ensureBase().then(function (b) {
      if (my !== seq) return;
      var res = X.layout(id, b, state.opts);
      var pg = res.pages[0];
      var box = $('pdfPreview');
      box.innerHTML = X.svg(pg, b.F);
      box.style.setProperty('--ratio', (pg.w / pg.h).toFixed(4));
      box.classList.toggle('is-landscape', pg.w > pg.h);
      var sizeTxt = Math.round(pg.w / 72 * 25.4) + ' × ' + Math.round(pg.h / 72 * 25.4) + ' mm';
      $('pdfPreviewInfo').textContent = res.pages.length + (res.pages.length === 1 ? ' page' : ' pages') + ' · ' + sizeTxt + (res.notes.length ? ' · ' + res.notes.join(' ') : '');
      $('pdfPreviewInfo').classList.toggle('is-warn', !!res.notes.length);
    }).catch(function (e) {
      if (my !== seq) return;
      $('pdfPreview').innerHTML = '<p class="pdf-loading">Could not prepare the preview: ' + String(e && e.message || e).replace(/</g, '&lt;') + '</p>';
    });
  }
  var refreshTimer;
  window.addEventListener('editordraft', function () { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 500); });
  window.addEventListener('pdftab', function () { syncControls(); refresh(); });

  /* ---------- downloads ---------- */
  function lock(on) {
    state.busy = on;
    ['pdfExportAll', 'pdfDownloadOne', 'pdfPrintBtn'].forEach(function (id) { $(id).disabled = on || (id === 'pdfExportAll' && !selectedIds().length); });
  }
  function fail(e) {
    lock(false);
    status('PDF export failed: ' + (e && e.message || e) + ' Try "Print instead".', true);
  }
  function makeOne(id, b) {
    var res = X.layout(id, b, state.opts);
    return X.pdfBlob(res, b).then(function (blob) { return { name: X.fileName(b, id), blob: blob, pages: res.pages.length }; });
  }
  $('pdfDownloadOne').addEventListener('click', function () {
    if (state.busy) return;
    lock(true); status('Making the PDF…');
    ensureBase().then(function (b) { return makeOne(state.preview, b); }).then(function (f) {
      window.SeatEditor.download(f.name, f.blob, 'application/pdf');
      lock(false); status('Downloaded ' + f.name + ' (' + f.pages + (f.pages === 1 ? ' page)' : ' pages)'));
    }, fail);
  });
  $('pdfExportAll').addEventListener('click', function () {
    var ids = selectedIds();
    if (state.busy || !ids.length) return;
    lock(true);
    ensureBase().then(function (b) {
      var files = [], chain = Promise.resolve();
      ids.forEach(function (id, i) {
        chain = chain.then(function () {
          status('Making PDF ' + (i + 1) + ' of ' + ids.length + '…');
          return makeOne(id, b).then(function (f) { files.push(f); });
        });
      });
      return chain.then(function () {
        if (files.length === 1) return { name: files[0].name, blob: files[0].blob, type: 'application/pdf', n: 1 };
        status('Zipping…');
        return X.zip(files).then(function (z) { return { name: X.fileName(b, 'all', 'zip'), blob: z, type: 'application/zip', n: files.length }; });
      });
    }).then(function (out) {
      window.SeatEditor.download(out.name, out.blob, out.type);
      lock(false); status('Downloaded ' + out.name + (out.n > 1 ? ' (' + out.n + ' PDFs)' : ''));
    }, fail);
  });
  $('pdfPrintBtn').addEventListener('click', function () {
    if (state.busy) return;
    ensureBase().then(function (b) { X.print(X.layout(state.preview, b, state.opts), b); }, fail);
  });

  syncControls();
  window.SeatEditorPDF = { state: state, refresh: refresh };
})();
