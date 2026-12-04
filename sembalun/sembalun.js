/*
 * SEMBALUN - LOGIKA FRONTEND (GitHub Pages)
 *
 * Diterjemahkan dari Index.html lama (google.script.run).
 * Data yang dikirim ke Apps Script sama persis:
 *   submitRABDetailForm(data)  -> sheet RAB + RAB_Detail + WA
 *   submitPAWithDetails(data)  -> sheet PA + PA_Detail + WA
 *   submitKontrakForm(data)    -> sheet Kontrak
 * Aturan persetujuan (WA / edit spreadsheet) tidak berubah.
 */
(function () {
  'use strict';

  var A = window.SuperApp;
  var MOD = 'sembalun';

  function api(action) {
    var args = Array.prototype.slice.call(arguments, 1);
    return A.call(MOD, action, args);
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var state = {
    nip: '',
    nama: '',
    tab: 'rab',
    units: [],
    asman: [],
    prk: [],
    vendors: [],
    noRAB: '',
    noPA: '',
    rab: { prkValue: '', rekap: null, rekapSeq: 0 },
    pa: { options: [], loaded: false, loading: false, seq: 0, selected: null, rabNominal: 0, ready: false },
    kontrak: { options: [], loaded: false, loading: false, selected: null },
    riwayat: { data: null, loaded: false, filter: 'rab' },
    akses: null,
    approval: { data: null, loaded: false, filter: 'rab' },
    busy: false
  };

  /* ========================================================
     UTIL
     ======================================================== */

  var rp = A.rupiah;

  function hitungPajak(subtotal) {
    // Sama dengan form lama & PDF:
    // DPP = subtotal x 11/12, PPN = DPP x 12%, Total = subtotal + PPN
    var dpp = Math.round(subtotal * 11 / 12);
    var ppn = Math.round(dpp * 0.12);
    return { dpp: dpp, ppn: ppn, grand: subtotal + ppn };
  }

  function setText(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function markInvalid(el) {
    if (!el) return;
    el.classList.add('is-invalid');
    el.focus({ preventScroll: false });
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    var clear = function () {
      el.classList.remove('is-invalid');
      el.removeEventListener('input', clear);
      el.removeEventListener('change', clear);
    };
    el.addEventListener('input', clear);
    el.addEventListener('change', clear);
  }

  // Tanggal dalam bahasa Indonesia di bawah input, karena format
  // bawaan browser bisa bulan/tanggal/tahun.
  function refreshDateHints() {
    $$('[data-datehint]').forEach(function (hint) {
      var input = document.getElementById(hint.dataset.datehint);
      var d = input ? A.isoToDate(input.value) : null;
      hint.textContent = d
        ? d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        : '';
    });
  }

  function fail(message, el) {
    A.toast(message, 'error');
    if (el) markInvalid(el);
    return false;
  }

  // Format uang saat diketik, posisi kursor tetap.
  function bindMoney(input, onChange) {
    input.addEventListener('input', function () {
      var pos = input.selectionStart || 0;
      var digitsBefore = input.value.slice(0, pos).replace(/\D/g, '').length;
      var digits = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
      input.value = digits ? Number(digits).toLocaleString('id-ID') : '';
      var i = 0;
      var seen = 0;
      while (i < input.value.length && seen < digitsBefore) {
        if (/\d/.test(input.value[i])) seen++;
        i++;
      }
      try { input.setSelectionRange(i, i); } catch (e) { /* type tertentu tidak mendukung */ }
      if (onChange) onChange();
    });
  }

  function setBusy(btn, busy, label) {
    if (!btn) return;
    if (busy) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spin" aria-hidden="true"></span> ' + (label || 'Mengirim…');
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }

  function fillAsmanSelect(select, info, emptyInfo) {
    select.innerHTML = '';
    var first = document.createElement('option');
    first.value = '';
    first.textContent = state.asman.length ? 'Pilih Asman penyetuju' : 'Daftar Asman belum diisi di Master_RAB';
    select.appendChild(first);

    state.asman.forEach(function (p) {
      var nama = String(p.nama || p.name || '').trim();
      var jabatan = String(p.jabatan || p.position || '').trim();
      if (!nama) return;
      var opt = document.createElement('option');
      opt.value = nama;
      opt.textContent = jabatan ? nama + ' (' + jabatan + ')' : nama;
      opt.dataset.jabatan = jabatan;
      select.appendChild(opt);
    });

    select.addEventListener('change', function () {
      var opt = select.options[select.selectedIndex];
      var jabatan = opt ? (opt.dataset.jabatan || '') : '';
      info.textContent = jabatan ? 'Jabatan penyetuju: ' + jabatan : emptyInfo;
    });
  }

  /* ========================================================
     COMBOBOX (PRK & VENDOR)
     ======================================================== */

  function Combo(input, list, opts) {
    var self = this;
    this.input = input;
    this.list = list;
    this.opts = opts;
    this.items = [];
    this.shown = [];
    this.active = -1;
    this.selected = null;

    input.addEventListener('focus', function () { self.open(); });
    input.addEventListener('input', function () {
      if (self.selected && input.value !== self.selected.label) {
        self.selected = null;
        if (opts.onClear) opts.onClear();
      }
      self.open();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); self.open(); self.move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); self.move(-1); }
      else if (e.key === 'Enter') {
        if (!list.hidden && self.shown[self.active]) {
          e.preventDefault();
          self.pick(self.shown[self.active]);
        }
      } else if (e.key === 'Escape') { self.close(); }
    });
    input.addEventListener('blur', function () {
      setTimeout(function () { self.close(); }, 150);
    });
    list.addEventListener('mousedown', function (e) {
      var li = e.target.closest('[data-i]');
      if (!li) return;
      e.preventDefault();
      self.pick(self.shown[Number(li.dataset.i)]);
    });
  }

  Combo.prototype.setItems = function (items) {
    this.items = items;
  };

  Combo.prototype.open = function () {
    var q = this.input.value.trim().toLowerCase();
    var terms = q && !(this.selected && this.input.value === this.selected.label)
      ? q.split(/\s+/)
      : [];
    var matches = this.items.filter(function (it) {
      return terms.every(function (t) { return it.search.indexOf(t) !== -1; });
    });
    var max = 80;
    this.shown = matches.slice(0, max);
    this.active = this.shown.length ? 0 : -1;

    var html = this.shown.map(function (it, i) {
      return '<li class="combo__opt" role="option" id="' + this.list.id + '-o' + i + '" data-i="' + i + '" aria-selected="' + (i === 0) + '">' +
        '<b>' + A.esc(it.label) + '</b>' + (it.sub ? '<small>' + A.esc(it.sub) + '</small>' : '') + '</li>';
    }, this).join('');

    if (!this.shown.length) {
      html = '<li class="combo__empty">' + A.esc(this.items.length ? 'Tidak ada yang cocok. Coba kata lain.' : 'Daftar masih kosong.') + '</li>';
    } else if (matches.length > max) {
      html += '<li class="combo__empty">Menampilkan ' + max + ' dari ' + matches.length + '. Ketik lebih spesifik.</li>';
    }

    this.list.innerHTML = html;
    this.list.hidden = false;
    this.input.setAttribute('aria-expanded', 'true');
  };

  Combo.prototype.move = function (d) {
    if (!this.shown.length) return;
    this.active = (this.active + d + this.shown.length) % this.shown.length;
    var self = this;
    $$('.combo__opt', this.list).forEach(function (li, i) {
      li.setAttribute('aria-selected', String(i === self.active));
      if (i === self.active) {
        li.scrollIntoView({ block: 'nearest' });
        self.input.setAttribute('aria-activedescendant', li.id);
      }
    });
  };

  Combo.prototype.pick = function (item) {
    if (!item) return;
    this.selected = item;
    this.input.value = item.label;
    this.close();
    if (this.opts.onPick) this.opts.onPick(item);
  };

  Combo.prototype.close = function () {
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  };

  Combo.prototype.reset = function () {
    this.selected = null;
    this.input.value = '';
    this.close();
  };

  /* ========================================================
     DAFTAR RINCIAN (MATERIAL / JASA)
     ======================================================== */

  var rowCounter = 0;

  function ItemList(root, onChange) {
    this.root = root;
    this.jenis = root.dataset.jenis === 'Jasa' ? 'Jasa' : 'Material';
    this.onChange = onChange;
    root.innerHTML =
      '<div class="items__head" aria-hidden="true">' +
        '<span>No.</span><span>' + (this.jenis === 'Jasa' ? 'Nama jasa' : 'Nama barang') + '</span>' +
        '<span>Volume</span><span>Satuan</span><span>Harga satuan (Rp)</span><span>Jumlah</span><span></span>' +
      '</div>';
  }

  ItemList.prototype.add = function (item, extraUnits) {
    item = item || {};
    var self = this;
    var id = ++rowCounter;
    var label = this.jenis === 'Jasa' ? 'jasa' : 'barang';
    var row = document.createElement('div');
    row.className = 'item';
    row.dataset.row = String(id);

    row.innerHTML =
      '<span class="item__no"></span>' +
      '<label class="item__f item__f--nama"><span class="item__cap">Nama ' + label + '</span>' +
        '<input class="input item__nama" maxlength="250" placeholder="Nama ' + label + '"></label>' +
      '<label class="item__f item__f--vol"><span class="item__cap">Volume</span>' +
        '<input class="input item__vol" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></label>' +
      '<label class="item__f item__f--sat"><span class="item__cap">Satuan</span>' +
        '<select class="select item__sat"></select></label>' +
      '<label class="item__f item__f--harga"><span class="item__cap">Harga satuan (Rp)</span>' +
        '<input class="input input--money item__harga" inputmode="numeric" autocomplete="off" placeholder="0"></label>' +
      '<output class="item__total num">Rp 0</output>' +
      '<button type="button" class="item__del" aria-label="Hapus baris" title="Hapus baris">×</button>';

    var nama = $('.item__nama', row);
    var vol = $('.item__vol', row);
    var sat = $('.item__sat', row);
    var harga = $('.item__harga', row);

    nama.value = String(item.nama || '');
    vol.value = item.volume === null || item.volume === undefined || item.volume === '' ? '' : String(item.volume);
    var price = Number(item.hargaSatuan || 0);
    harga.value = price ? price.toLocaleString('id-ID') : '';

    this.fillUnits(sat, String(item.satuan || '').trim());

    nama.addEventListener('input', function () { self.onChange(); });
    vol.addEventListener('input', function () { self.onChange(); });
    sat.addEventListener('change', function () { self.onChange(); });
    bindMoney(harga, function () { self.onChange(); });
    $('.item__del', row).addEventListener('click', function () {
      row.remove();
      self.renumber();
      self.onChange();
    });

    this.root.appendChild(row);
    this.renumber();
    return row;
  };

  ItemList.prototype.fillUnits = function (select, current) {
    select.innerHTML = '<option value="">Pilih</option>';
    state.units.forEach(function (u) {
      var v = String(u || '').trim();
      if (!v) return;
      var opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      select.appendChild(opt);
    });
    // Sama seperti form PA lama: satuan dari RAB yang tidak ada di master tetap ditampilkan.
    if (current && state.units.indexOf(current) === -1) {
      var extra = document.createElement('option');
      extra.value = current;
      extra.textContent = current;
      select.appendChild(extra);
    }
    select.value = current || '';
  };

  ItemList.prototype.refreshUnits = function () {
    var self = this;
    $$('.item__sat', this.root).forEach(function (sel) { self.fillUnits(sel, sel.value); });
  };

  ItemList.prototype.renumber = function () {
    $$('.item', this.root).forEach(function (row, i) {
      $('.item__no', row).textContent = String(i + 1);
    });
  };

  ItemList.prototype.clear = function () {
    $$('.item', this.root).forEach(function (row) { row.remove(); });
  };

  // Menghitung & mengumpulkan rincian persis seperti form lama.
  ItemList.prototype.collect = function () {
    var jenis = this.jenis;
    var out = { items: [], total: 0, incomplete: false, firstBad: null };

    $$('.item', this.root).forEach(function (row) {
      var namaEl = $('.item__nama', row);
      var volEl = $('.item__vol', row);
      var satEl = $('.item__sat', row);
      var hargaEl = $('.item__harga', row);

      var nama = namaEl.value.trim();
      var volumeRaw = volEl.value;
      var volume = Number(volumeRaw || 0);
      var satuan = satEl.value;
      var hargaRaw = hargaEl.value;
      var harga = A.digitsOnly(hargaRaw);
      var lineTotal = volume > 0 && harga > 0 ? Math.round(volume * harga) : 0;

      $('.item__total', row).textContent = rp(lineTotal);
      out.total += lineTotal;

      if (!nama && !volumeRaw && !satuan && !hargaRaw) return;

      if (!nama || !(volume > 0) || !satuan || !(harga > 0)) {
        out.incomplete = true;
        if (!out.firstBad) {
          out.firstBad = !nama ? namaEl : !(volume > 0) ? volEl : !satuan ? satEl : hargaEl;
        }
      }

      out.items.push({
        jenis: jenis,
        nama: nama,
        volume: volume,
        satuan: satuan,
        hargaSatuan: harga,
        total: Math.round(volume * harga)
      });
    });

    out.total = Math.round(out.total);
    return out;
  };

  ItemList.prototype.hasContent = function () {
    return $$('.item', this.root).some(function (row) {
      return $('.item__nama', row).value.trim() || $('.item__vol', row).value || $('.item__harga', row).value;
    });
  };

  /* ========================================================
     IDENTITAS (NIP)
     ======================================================== */

  function showGate(message) {
    $('#gate').hidden = false;
    $('#main').hidden = true;
    $('#who').hidden = true;
    document.body.classList.remove('has-mbar', 'has-who');
    var err = $('#gate-err');
    if (message) { err.textContent = message; err.hidden = false; }
    else err.hidden = true;
    setTimeout(function () { $('#gate-nip').focus(); }, 50);
  }

  function setIdentity(nip, nama) {
    var changed = state.nip !== nip;
    state.nip = nip;
    state.nama = nama;
    A.store('sembalun:nip', nip);
    A.store('sembalun:nama', nama);

    setText('who-nama', nama);
    setText('who-nip', 'NIP ' + nip);
    setText('who-mini', nama);
    document.body.classList.add('has-who');
    $('#who').hidden = false;
    $('#gate').hidden = true;
    $('#main').hidden = false;

    if (changed) {
      state.pa.loaded = false;
      state.kontrak.loaded = false;
      state.riwayat.loaded = false;
      state.akses = null;
      state.approval.loaded = false;
      resetPA(true);
      resetKontrak(true);
    }
    switchTab(state.tab, true);
    loadAkses();
  }

  function initGate() {
    $('#gate-form').addEventListener('submit', async function (e) {
      e.preventDefault();
      var input = $('#gate-nip');
      var nip = input.value.trim();
      var err = $('#gate-err');
      var btn = $('#gate-btn');

      if (nip.length < 3) {
        err.textContent = 'NIP wajib diisi.';
        err.hidden = false;
        markInvalid(input);
        return;
      }

      setBusy(btn, true, 'Memeriksa NIP…');
      err.hidden = true;

      try {
        var res = await api('validateNIP', nip);
        if (res && res.valid) {
          setIdentity(nip, res.nama);
          A.toast('Masuk sebagai ' + res.nama, 'ok');
        } else {
          err.textContent = 'NIP tidak ditemukan di data pegawai. Periksa kembali angka dan hurufnya.';
          err.hidden = false;
          markInvalid(input);
        }
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
      } finally {
        setBusy(btn, false);
      }
    });

    $('#who-ganti').addEventListener('click', function () {
      if (isDirty() && !window.confirm('Isian yang belum dikirim akan tetap ada, tetapi pengaju berganti. Lanjutkan?')) return;
      A.store('sembalun:nip', null);
      A.store('sembalun:nama', null);
      $('#gate-nip').value = '';
      showGate();
    });
  }

  async function restoreIdentity() {
    var nip = A.store('sembalun:nip');
    var nama = A.store('sembalun:nama');

    if (!nip) {
      showGate();
      return;
    }

    // Tampilkan langsung, lalu pastikan NIP masih valid.
    setIdentity(nip, nama || nip);

    try {
      var res = await api('validateNIP', nip);
      if (res && res.valid) {
        if (res.nama !== state.nama) {
          state.nama = res.nama;
          A.store('sembalun:nama', res.nama);
          setText('who-nama', res.nama);
          setText('who-mini', res.nama);
        }
      } else {
        A.store('sembalun:nip', null);
        showGate('NIP tersimpan sudah tidak ditemukan di data pegawai. Masukkan NIP lagi.');
      }
    } catch (ex) {
      // Koneksi gagal: biarkan identitas lama, banner akan menjelaskan.
    }
  }

  /* ========================================================
     TAB
     ======================================================== */

  function switchTab(tab, silentHash) {
    if (['rab', 'pa', 'kontrak', 'riwayat', 'approval'].indexOf(tab) === -1) tab = 'rab';
    if (tab === 'approval' && state.akses && !state.akses.bolehApproval) {
      A.toast('Menu Approval hanya untuk penyetuju atau admin.', 'error');
      tab = 'rab';
    }
    state.tab = tab;
    document.body.dataset.tab = tab;

    $$('.rail__tab').forEach(function (b) {
      var on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    $$('[data-panel]').forEach(function (p) { p.hidden = p.dataset.panel !== tab; });

    if (!silentHash && location.hash !== '#' + tab) {
      history.replaceState(null, '', '#' + tab);
    }

    if (state.nip) {
      if (tab === 'pa' && !state.pa.loaded) loadPAOptions();
      if (tab === 'kontrak' && !state.kontrak.loaded) loadKontrakOptions();
      if (tab === 'riwayat' && !state.riwayat.loaded) loadRiwayat();
      if (tab === 'approval' && state.akses && state.akses.bolehApproval && !state.approval.loaded) loadApproval();
    }

    updateMobileBar();
  }

  function initTabs() {
    $$('.rail__tab').forEach(function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); window.scrollTo({ top: 0 }); });
      b.addEventListener('keydown', function (e) {
        var tabs = $$('.rail__tab');
        var i = tabs.indexOf(b);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          var next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
          next.focus();
          switchTab(next.dataset.tab);
        }
      });
    });

    var fromHash = (location.hash || '').replace('#', '');
    switchTab(fromHash || 'rab', true);
    window.addEventListener('hashchange', function () {
      switchTab((location.hash || '').replace('#', ''), true);
    });
  }

  /* ========================================================
     DATA AWAL
     ======================================================== */

  async function bootstrap() {
    try {
      var data = await api('bootstrap');
      state.prk = Array.isArray(data.prk) ? data.prk : [];
      state.units = (data.master && Array.isArray(data.master.units)) ? data.master.units : [];
      state.asman = (data.master && Array.isArray(data.master.asman)) ? data.master.asman : [];
      state.vendors = Array.isArray(data.vendors) ? data.vendors : [];
      state.noRAB = data.noRAB || '';
      state.noPA = data.noPA || '';

      setText('rab-no', state.noRAB || 'Belum terbentuk');
      if (!state.pa.selected) setText('pa-no', state.noPA || '–');

      prkCombo.setItems(state.prk.map(function (p) {
        var no = String(p.noPRK || '');
        var ur = String(p.uraianPRK || '');
        return {
          value: no + '_' + ur,       // format nilai sama dengan dropdown lama
          label: no + (ur ? ' — ' + ur : ''),
          sub: '',
          search: (no + ' ' + ur).toLowerCase()
        };
      }));
      var prkInput = $('#rab-prk');
      prkInput.disabled = false;
      prkInput.placeholder = state.prk.length ? 'Cari PRK…' : 'Daftar PRK kosong';

      vendorCombo.setItems(state.vendors.map(function (v) {
        return { value: String(v), label: String(v), sub: '', search: String(v).toLowerCase() };
      }));

      fillAsmanSelect($('#rab-asman'), $('#rab-asman-info'), 'Diambil dari sheet Master_RAB.');
      fillAsmanSelect($('#pa-asman'), $('#pa-asman-info'), 'Pilih penyetuju PA.');

      lists.rabMaterial.refreshUnits();
      lists.rabJasa.refreshUnits();
      lists.paMaterial.refreshUnits();
      lists.paJasa.refreshUnits();

      clearBanner();
    } catch (ex) {
      showBanner('Data awal gagal dimuat: ' + ex.message, true);
      setText('rab-no', 'Gagal dimuat');
      $('#rab-prk').placeholder = 'Gagal memuat PRK';
    }
  }

  function showBanner(message, isError) {
    var slot = $('#banner-slot');
    slot.innerHTML = '';
    var div = document.createElement('div');
    div.className = 'banner' + (isError ? ' banner--error' : '');
    div.textContent = message + ' ';
    if (isError) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn--quiet';
      b.style.setProperty('--btn-accent', 'var(--merah)');
      b.textContent = 'Coba lagi';
      b.addEventListener('click', function () { location.reload(); });
      div.appendChild(b);
    }
    slot.appendChild(div);
  }

  function clearBanner() {
    if (!A.demo) $('#banner-slot').innerHTML = '';
  }

  /* ========================================================
     1. RAB
     ======================================================== */

  var prkCombo;
  var vendorCombo;
  var lists = {};

  function initRAB() {
    prkCombo = new Combo($('#rab-prk'), $('#rab-prk-list'), {
      onPick: function (item) {
        state.rab.prkValue = item.value;
        loadRekap();
      },
      onClear: function () {
        state.rab.prkValue = '';
        state.rab.rekap = null;
        $('#rab-rekap').hidden = true;
        recalcRAB();
      }
    });

    lists.rabMaterial = new ItemList($('#rab-material'), recalcRAB);
    lists.rabJasa = new ItemList($('#rab-jasa'), recalcRAB);
    lists.rabMaterial.add();
    lists.rabJasa.add();

    $('#rab-tanggal').value = A.todayISO();
    $('#rab-submit').addEventListener('click', submitRAB);
    recalcRAB();
  }

  async function loadRekap() {
    var box = $('#rab-rekap');
    var seq = ++state.rab.rekapSeq;
    var pilihan = state.rab.prkValue;

    box.hidden = false;
    $$('[data-k]', box).forEach(function (el) { el.textContent = '…'; });
    setText('rab-rekap-status', 'Memuat data Rekap…');
    state.rab.rekap = null;
    $('.rekap__item--sisa', box).classList.remove('is-minus');

    try {
      var r = await api('getRekapRingkasanPRK', pilihan);
      if (seq !== state.rab.rekapSeq) return;

      if (!r || !r.found) {
        $$('[data-k]', box).forEach(function (el) { el.textContent = '–'; });
        setText('rab-rekap-status', (r && r.message) || 'PRK tidak ditemukan di Rekap.');
      } else {
        state.rab.rekap = r;
        $$('[data-k]', box).forEach(function (el) { el.textContent = rp(r[el.dataset.k]); });
        $('.rekap__item--sisa', box).classList.toggle('is-minus', Number(r.sisaPagu) < 0);
        setText('rab-rekap-status', 'Sesuai sheet Rekap untuk PRK ' + r.noPRK + '.');
      }
    } catch (ex) {
      if (seq !== state.rab.rekapSeq) return;
      $$('[data-k]', box).forEach(function (el) { el.textContent = '–'; });
      setText('rab-rekap-status', 'Gagal membaca Rekap: ' + ex.message);
    }
    recalcRAB();
  }

  function recalcRAB() {
    var mat = lists.rabMaterial.collect();
    var jas = lists.rabJasa.collect();
    var subtotal = mat.total + jas.total;
    var t = hitungPajak(subtotal);

    setText('rab-t-material', rp(mat.total));
    setText('rab-t-jasa', rp(jas.total));
    setText('rab-t-sub', rp(subtotal));
    setText('rab-t-dpp', rp(t.dpp));
    setText('rab-t-ppn', rp(t.ppn));
    setText('rab-t-grand', rp(t.grand));
    setText('rab-note-nominal',
      'Nominal yang diajukan dan disetujui adalah jumlah sebelum pajak: ' + rp(subtotal) + '.');

    var warn = $('#rab-warn-pagu');
    var rk = state.rab.rekap;
    if (rk && subtotal > 0 && subtotal > Number(rk.sisaPagu)) {
      warn.textContent = 'Jumlah RAB melebihi sisa pagu PRK (' + rp(rk.sisaPagu) + '). Pengajuan tetap bisa dikirim.';
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }

    updateMobileBar();
    return { subtotal: subtotal, items: mat.items.concat(jas.items), incomplete: mat.incomplete || jas.incomplete, firstBad: mat.firstBad || jas.firstBad, mat: mat.total, jasa: jas.total, pajak: t };
  }

  async function submitRAB() {
    if (state.busy) return;

    var calc = recalcRAB();
    var tglInput = $('#rab-tanggal');
    var tanggal = A.isoToDMY(tglInput.value);
    var uraian = $('#rab-uraian');
    var asman = $('#rab-asman');

    // Urutan pemeriksaan sama dengan form lama.
    if (!state.nip) return showGate();
    if (!state.rab.prkValue) return fail('Silakan pilih PRK dari daftar.', $('#rab-prk'));
    if (!uraian.value.trim()) return fail('Isi judul uraian penggunaan RAB.', uraian);
    if (!asman.value) return fail('Silakan pilih Asman penyetuju.', asman);
    if (!tanggal || !A.isoToDate(tglInput.value)) return fail('Isi Tanggal RAB dengan tanggal yang valid.', tglInput);
    if (!calc.items.length) return fail('Tambahkan dan lengkapi minimal satu rincian Material atau Jasa.', $('#rab-material .item__nama'));
    if (calc.incomplete) return fail('Lengkapi nama, volume, satuan, dan harga satuan pada setiap rincian yang mulai diisi.', calc.firstBad);
    if (calc.subtotal <= 0) return fail('Subtotal RAB harus lebih dari Rp0.');
    if (!state.noRAB) return fail('Nomor RAB belum terbentuk. Muat ulang halaman.');

    var data = {
      userInput: state.nip,
      noRAB: state.noRAB,
      noPRK: state.rab.prkValue,
      uraianDetail: uraian.value.trim(),
      tanggalRAB: tanggal,
      asman: asman.value,
      nominal: calc.subtotal,
      details: calc.items
    };

    var ok = await A.dialog({
      title: 'Kirim RAB ini?',
      html: reviewHTML([
        ['Pemohon', state.nama],
        ['No RAB', state.noRAB],
        ['PRK', prkCombo.selected ? prkCombo.selected.label : state.rab.prkValue],
        ['Pekerjaan', data.uraianDetail],
        ['Tanggal', tanggal],
        ['Penyetuju', data.asman],
        ['Rincian', calc.items.length + ' item'],
        ['Nominal (sebelum pajak)', rp(calc.subtotal)],
        ['Total RAB + PPN', rp(calc.pajak.grand), true]
      ]),
      buttons: [
        { label: 'Periksa lagi', value: 'cancel' },
        { label: 'Kirim RAB', value: 'ok', primary: true, accent: 'var(--danau)' }
      ]
    });
    if (ok !== 'ok') return;

    var btn = $('#rab-submit');
    state.busy = true;
    setBusy(btn, true);
    setBusy($('#mbar-btn'), true);

    try {
      var response = await api('submitRABDetailForm', data);
      var success = String(response || '').indexOf('BERHASIL') !== -1;
      await showResult('RAB', response, success, true);
      if (success) {
        resetRAB();
        state.riwayat.loaded = false;
        refreshNoRAB();
      }
    } catch (ex) {
      await showResult('RAB', 'Terjadi error:\n\n' + ex.message, false, false);
    } finally {
      state.busy = false;
      setBusy(btn, false);
      setBusy($('#mbar-btn'), false);
    }
  }

  function resetRAB() {
    $('#form-rab').reset();
    prkCombo.reset();
    state.rab.prkValue = '';
    state.rab.rekap = null;
    $('#rab-rekap').hidden = true;
    $('#rab-asman-info').textContent = 'Diambil dari sheet Master_RAB.';
    lists.rabMaterial.clear();
    lists.rabJasa.clear();
    lists.rabMaterial.add();
    lists.rabJasa.add();
    $('#rab-tanggal').value = A.todayISO();
    refreshDateHints();
    recalcRAB();
  }

  async function refreshNoRAB() {
    setText('rab-no', 'Memuat…');
    try {
      var res = await api('generateAutoNumbers');
      state.noRAB = (res && res.noRAB) || '';
      setText('rab-no', state.noRAB || 'Belum terbentuk');
    } catch (ex) {
      setText('rab-no', 'Gagal dimuat');
    }
  }

  /* ========================================================
     2. PA
     ======================================================== */

  function initPA() {
    lists.paMaterial = new ItemList($('#pa-material'), recalcPA);
    lists.paJasa = new ItemList($('#pa-jasa'), recalcPA);
    $('#pa-reload').addEventListener('click', function () { resetPA(true); loadPAOptions(); });
    $('#pa-submit').addEventListener('click', submitPA);
    $('#pa-choices').addEventListener('change', function (e) {
      if (e.target.name === 'pa-rab') selectRAB(Number(e.target.value));
    });
  }

  async function loadPAOptions() {
    var box = $('#pa-choices');
    state.pa.loading = true;
    box.innerHTML = '<div class="state state--load"><span class="spin"></span> Memuat RAB yang disetujui…</div>';

    try {
      var res = await api('getRABOptionsForPAByNip', state.nip);
      if (!res || !res.valid) {
        box.innerHTML = '<div class="state"><b>NIP tidak ditemukan</b>Ganti pengaju lewat tombol Ganti di kanan atas.</div>';
        return;
      }
      state.pa.options = Array.isArray(res.rabs) ? res.rabs : [];
      state.pa.loaded = true;

      if (!state.pa.options.length) {
        box.innerHTML =
          '<div class="state"><b>Belum ada RAB yang bisa dibuat PA</b>' +
          'RAB muncul di sini setelah disetujui (status SETUJU dan nominal disetujui terisi), ' +
          'dan selama belum punya PA yang disetujui. Lihat statusnya di Riwayat saya.</div>';
        return;
      }

      box.innerHTML = state.pa.options.map(function (it, i) {
        return '<label class="choice">' +
          '<input type="radio" name="pa-rab" value="' + i + '">' +
          '<span class="choice__main"><span class="choice__no">' + A.esc(it.noRAB) + '</span>' +
          '<span class="choice__desc">' + A.esc(it.uraianDetail) + '</span></span>' +
          '<span class="choice__amt">' + rp(it.rabDisetujui) + '</span>' +
        '</label>';
      }).join('');
    } catch (ex) {
      box.innerHTML = '<div class="state"><b>Daftar RAB gagal dimuat</b>' + A.esc(ex.message) + '</div>';
    } finally {
      state.pa.loading = false;
    }
  }

  async function selectRAB(index) {
    var item = state.pa.options[index];
    if (!item) return;

    var seq = ++state.pa.seq;
    state.pa.selected = item;
    state.pa.ready = false;
    state.pa.rabNominal = Number(item.rabDisetujui || 0);
    item._noPRK = item.noPRK;
    item._uraianPRK = item.uraianPRK;

    $('#pa-detail').hidden = false;
    renderPAMeta(item);
    lists.paMaterial.clear();
    lists.paJasa.clear();
    $('#pa-material').insertAdjacentHTML('beforeend', '<div class="state state--load" data-tmp><span class="spin"></span> Memuat rincian RAB…</div>');
    $('#pa-submit').disabled = true;
    recalcPA();

    try {
      var res = await api('getRABDetailsForPA', item.noRAB, state.nip);
      if (seq !== state.pa.seq) return;
      $$('[data-tmp]').forEach(function (el) { el.remove(); });

      if (!res || !res.details) {
        A.toast('Rincian RAB gagal dimuat. Silakan pilih RAB kembali.', 'error');
        return;
      }

      var resolved = res.rab || item;
      item._noPRK = resolved.noPRK || item.noPRK || '';
      item._uraianPRK = resolved.uraianPRK || item.uraianPRK || '';
      renderPAMeta(item);

      var mat = res.details.filter(function (x) { return String(x.jenis || '').toUpperCase() === 'MATERIAL'; });
      var jas = res.details.filter(function (x) { return String(x.jenis || '').toUpperCase() === 'JASA'; });
      mat.forEach(function (d) { lists.paMaterial.add(d); });
      jas.forEach(function (d) { lists.paJasa.add(d); });
      if (!mat.length) lists.paMaterial.add();
      if (!jas.length) lists.paJasa.add();

      if (!$('#pa-tanggal').value) $('#pa-tanggal').value = A.todayISO();
      refreshDateHints();

      state.pa.ready = true;
      $('#pa-submit').disabled = false;
      recalcPA();

      setText('pa-no', 'Memuat…');
      try {
        var no = await api('generateAutoNumbersPA', item._uraianPRK || '');
        if (seq !== state.pa.seq) return;
        if (no && no.noPA) state.noPA = no.noPA;
      } catch (e2) { /* tetap pakai nomor sebelumnya */ }
      setText('pa-no', state.noPA || '–');
    } catch (ex) {
      if (seq !== state.pa.seq) return;
      $$('[data-tmp]').forEach(function (el) { el.remove(); });
      A.toast('Gagal memuat rincian RAB: ' + ex.message, 'error');
      $('#pa-submit').disabled = true;
    }
  }

  function renderPAMeta(item) {
    $('#pa-meta').innerHTML =
      '<dt>No RAB</dt><dd>' + A.esc(item.noRAB) + '</dd>' +
      '<dt>No PRK</dt><dd>' + A.esc(item._noPRK || item.noPRK) + '</dd>' +
      '<dt>Uraian PRK</dt><dd>' + A.esc(item._uraianPRK || item.uraianPRK) + '</dd>' +
      '<dt>Pekerjaan</dt><dd>' + A.esc(item.uraianDetail) + '</dd>' +
      '<dt>RAB disetujui</dt><dd>' + rp(item.rabDisetujui) + '</dd>';
  }

  function recalcPA() {
    var mat = lists.paMaterial.collect();
    var jas = lists.paJasa.collect();
    var subtotal = mat.total + jas.total;
    var t = hitungPajak(subtotal);
    var limit = state.pa.rabNominal;

    setText('pa-t-material', rp(mat.total));
    setText('pa-t-jasa', rp(jas.total));
    setText('pa-t-sub', rp(subtotal));
    setText('pa-t-dpp', rp(t.dpp));
    setText('pa-t-ppn', rp(t.ppn));
    setText('pa-t-grand', rp(t.grand));

    var meter = $('#pa-meter');
    var over = state.pa.selected && subtotal > limit;
    if (state.pa.selected && limit > 0) {
      meter.hidden = false;
      meter.classList.toggle('is-over', !!over);
      $('#pa-meter-fill').style.width = Math.min(100, (subtotal / limit) * 100) + '%';
      setText('pa-meter-txt', rp(subtotal) + ' / ' + rp(limit));
    } else {
      meter.hidden = true;
    }
    $('#pa-warn').hidden = !over;

    updateMobileBar();
    return { total: subtotal, items: mat.items.concat(jas.items), incomplete: mat.incomplete || jas.incomplete, firstBad: mat.firstBad || jas.firstBad, pajak: t };
  }

  async function submitPA() {
    if (state.busy) return;

    var calc = recalcPA();
    var item = state.pa.selected;
    var tglInput = $('#pa-tanggal');
    var tanggal = A.isoToDMY(tglInput.value);
    var asman = $('#pa-asman');

    // Urutan pemeriksaan sama dengan form lama.
    if (!state.nip) return showGate();
    if (!item) return fail('Pilih RAB terlebih dahulu.');
    if (!state.pa.ready) return fail('Rincian RAB masih dimuat. Tunggu sebentar.');
    if (!calc.items.length) return fail('Rincian Usulan PA belum terisi.');
    if (calc.incomplete) return fail('Lengkapi nama, volume, satuan, dan harga pada setiap rincian yang diubah atau ditambahkan.', calc.firstBad);
    if (!(calc.total > 0)) return fail('Usulan PA harus lebih besar dari Rp0.');
    if (calc.total > state.pa.rabNominal) return fail('Usulan PA tidak boleh lebih besar dari RAB disetujui (' + rp(state.pa.rabNominal) + ').');
    if (!tanggal || !A.isoToDate(tglInput.value)) return fail('Tanggal PA harus diisi dengan tanggal yang valid.', tglInput);
    if (!asman.value) return fail('Pilih penyetuju (Asman).', asman);

    var data = {
      userInput: state.nip,
      noRAB: item.noRAB,
      noPA: state.noPA,
      noPRK: item._noPRK || item.noPRK || '',
      uraianPRK: item._uraianPRK || item.uraianPRK || '',
      uraianDetail: item.uraianDetail || '',
      rabNominal: state.pa.rabNominal,
      nominal: calc.total,
      tanggalPA: tanggal,
      asman: asman.value,
      details: calc.items
    };

    var ok = await A.dialog({
      title: 'Kirim PA ini?',
      html: reviewHTML([
        ['Pemohon', state.nama],
        ['No PA', data.noPA],
        ['Dari RAB', data.noRAB],
        ['Tanggal', tanggal],
        ['Penyetuju', data.asman],
        ['Rincian', calc.items.length + ' item'],
        ['RAB disetujui', rp(data.rabNominal)],
        ['Usulan PA (sebelum pajak)', rp(calc.total), true]
      ]),
      buttons: [
        { label: 'Periksa lagi', value: 'cancel' },
        { label: 'Kirim PA', value: 'ok', primary: true, accent: 'var(--hijau)' }
      ]
    });
    if (ok !== 'ok') return;

    var btn = $('#pa-submit');
    state.busy = true;
    setBusy(btn, true);
    setBusy($('#mbar-btn'), true);

    try {
      var response = await api('submitPAWithDetails', data);
      var success = String(response || '').indexOf('BERHASIL') !== -1;
      await showResult('PA', response, success, true);
      if (success) {
        resetPA(true);
        state.riwayat.loaded = false;
        loadPAOptions();
        refreshNoPA();
      }
    } catch (ex) {
      await showResult('PA', 'Terjadi error:\n\n' + ex.message, false, false);
    } finally {
      state.busy = false;
      setBusy(btn, false);
      setBusy($('#mbar-btn'), false);
      if (!state.pa.ready) $('#pa-submit').disabled = true;
    }
  }

  function resetPA(keepOptions) {
    state.pa.seq++;
    state.pa.selected = null;
    state.pa.ready = false;
    state.pa.rabNominal = 0;
    if (!keepOptions) state.pa.options = [];
    $$('input[name="pa-rab"]').forEach(function (r) { r.checked = false; });
    $('#pa-detail').hidden = true;
    $('#pa-meta').innerHTML = '';
    if (lists.paMaterial) { lists.paMaterial.clear(); lists.paJasa.clear(); }
    $('#pa-tanggal').value = '';
    $('#pa-asman').value = '';
    $('#pa-asman-info').textContent = 'Pilih penyetuju PA.';
    $('#pa-submit').disabled = true;
    setText('pa-no', state.noPA || '–');
    refreshDateHints();
    if (lists.paMaterial) recalcPA();
  }

  async function refreshNoPA() {
    try {
      var res = await api('generateAutoNumbersPA', '');
      if (res && res.noPA) state.noPA = res.noPA;
    } catch (ex) { /* abaikan */ }
    if (!state.pa.selected) setText('pa-no', state.noPA || '–');
  }

  /* ========================================================
     3. KONTRAK
     ======================================================== */

  function initKontrak() {
    vendorCombo = new Combo($('#kontrak-vendor'), $('#kontrak-vendor-list'), {});
    bindMoney($('#kontrak-harga'), recalcKontrak);
    $('#kontrak-reload').addEventListener('click', function () { resetKontrak(true); loadKontrakOptions(); });
    $('#kontrak-submit').addEventListener('click', submitKontrak);
    $('#kontrak-choices').addEventListener('change', function (e) {
      if (e.target.name === 'k-pa') selectPA(Number(e.target.value));
    });
    $('#kontrak-mulai').addEventListener('change', function () {
      var s = $('#kontrak-selesai');
      s.min = this.value || '';
    });
  }

  async function loadKontrakOptions() {
    var box = $('#kontrak-choices');
    box.innerHTML = '<div class="state state--load"><span class="spin"></span> Memuat PA yang disetujui…</div>';

    try {
      var res = await api('getPAOptionsForKontrakByNip', state.nip);
      if (!res || !res.valid) {
        box.innerHTML = '<div class="state"><b>NIP tidak ditemukan</b>Ganti pengaju lewat tombol Ganti di kanan atas.</div>';
        return;
      }
      state.kontrak.options = Array.isArray(res.pas) ? res.pas : [];
      state.kontrak.loaded = true;

      if (!state.kontrak.options.length) {
        box.innerHTML =
          '<div class="state"><b>Belum ada PA yang bisa dikontrakkan</b>' +
          'PA muncul di sini setelah disetujui (status SETUJU dan nominal disetujui terisi) dan belum dipakai kontrak lain.</div>';
        return;
      }

      box.innerHTML = state.kontrak.options.map(function (it, i) {
        return '<label class="choice">' +
          '<input type="radio" name="k-pa" value="' + i + '">' +
          '<span class="choice__main"><span class="choice__no">' + A.esc(it.noPA) + '</span>' +
          '<span class="choice__desc">' + A.esc(it.uraianDetail) + '</span></span>' +
          '<span class="choice__amt">' + rp(it.nominal) + '</span>' +
        '</label>';
      }).join('');
    } catch (ex) {
      box.innerHTML = '<div class="state"><b>Daftar PA gagal dimuat</b>' + A.esc(ex.message) + '</div>';
    }
  }

  function selectPA(index) {
    var item = state.kontrak.options[index];
    if (!item) return;
    state.kontrak.selected = item;

    $('#kontrak-detail').hidden = false;
    $('#kontrak-meta').innerHTML =
      '<dt>No PA</dt><dd>' + A.esc(item.noPA) + '</dd>' +
      '<dt>No RAB</dt><dd>' + A.esc(item.noRAB || '-') + '</dd>' +
      '<dt>PRK</dt><dd>' + A.esc(item.noPRK) + (item.uraianPRK ? ', ' + A.esc(item.uraianPRK) : '') + '</dd>' +
      '<dt>Pekerjaan</dt><dd>' + A.esc(item.uraianDetail) + '</dd>' +
      '<dt>PA disetujui</dt><dd>' + rp(item.nominal) + '</dd>';

    // Sama seperti form lama: harga kontrak awal = nominal PA.
    $('#kontrak-harga').value = Number(item.nominal || 0).toLocaleString('id-ID');
    $('#kontrak-submit').disabled = false;
    recalcKontrak();
  }

  function recalcKontrak() {
    var item = state.kontrak.selected;
    var pa = item ? Number(item.nominal || 0) : 0;
    var harga = A.digitsOnly($('#kontrak-harga').value);
    var over = item && harga > pa;

    setText('k-t-pa', rp(pa));
    setText('k-t-harga', rp(harga));
    setText('k-t-sisa', rp(Math.max(0, pa - harga)));
    setText('k-t-grand', rp(harga));

    var meter = $('#k-meter');
    if (item && pa > 0) {
      meter.hidden = false;
      meter.classList.toggle('is-over', !!over);
      $('#k-meter-fill').style.width = Math.min(100, (harga / pa) * 100) + '%';
      setText('k-meter-txt', rp(harga) + ' / ' + rp(pa));
    } else {
      meter.hidden = true;
    }
    $('#k-warn').hidden = !over;
    updateMobileBar();
    return { pa: pa, harga: harga };
  }

  async function submitKontrak() {
    if (state.busy) return;

    var item = state.kontrak.selected;
    var calc = recalcKontrak();
    var hargaEl = $('#kontrak-harga');
    var noEl = $('#kontrak-no');
    var mulaiEl = $('#kontrak-mulai');
    var selesaiEl = $('#kontrak-selesai');
    var vendorEl = $('#kontrak-vendor');

    if (!state.nip) return showGate();
    if (!item) return fail('Pilih PA yang disetujui terlebih dahulu.');
    if (!(calc.harga > 0)) return fail('Harga kontrak harus lebih dari Rp0.', hargaEl);
    if (calc.harga > calc.pa) return fail('Harga kontrak tidak boleh lebih besar dari PA disetujui.', hargaEl);
    if (!noEl.value.trim()) return fail('Nomor kontrak wajib diisi.', noEl);

    var dMulai = A.isoToDate(mulaiEl.value);
    var dSelesai = A.isoToDate(selesaiEl.value);
    if (!dMulai) return fail('Isi tanggal mulai kontrak.', mulaiEl);
    if (!dSelesai) return fail('Isi tanggal berakhir kontrak.', selesaiEl);
    if (dMulai > dSelesai) return fail('Tanggal mulai tidak boleh lebih besar dari tanggal berakhir.', selesaiEl);

    var vendor = vendorEl.value.trim();
    var vendorValid = state.vendors.some(function (v) {
      return String(v).trim().toLowerCase() === vendor.toLowerCase();
    });
    if (!vendorValid) return fail('Pilih vendor dari daftar vendor.', vendorEl);

    var data = {
      userInput: state.nip,
      noPRK: item.noPRK || '',
      uraianPRK: item.uraianPRK || '',
      noRAB: item.noRAB || '',
      noPA: item.noPA || '',
      uraianDetail: item.uraianDetail || '',
      noKontrak: noEl.value.trim(),
      tanggalKontrak: mulaiEl.value,      // yyyy-mm-dd, sama dengan form lama
      berakhirKontrak: selesaiEl.value,
      nominalPakai: calc.pa,
      hargaKontrak: calc.harga,
      vendor: vendor
    };

    var ok = await A.dialog({
      title: 'Kirim kontrak ini?',
      html: reviewHTML([
        ['Pemohon', state.nama],
        ['No kontrak', data.noKontrak],
        ['No PA', data.noPA],
        ['Vendor', data.vendor],
        ['Periode', A.isoToDMY(data.tanggalKontrak) + ' s.d. ' + A.isoToDMY(data.berakhirKontrak)],
        ['PA disetujui', rp(data.nominalPakai)],
        ['Harga kontrak', rp(data.hargaKontrak), true]
      ]),
      buttons: [
        { label: 'Periksa lagi', value: 'cancel' },
        { label: 'Kirim kontrak', value: 'ok', primary: true, accent: 'var(--padi)' }
      ]
    });
    if (ok !== 'ok') return;

    var btn = $('#kontrak-submit');
    state.busy = true;
    setBusy(btn, true);
    setBusy($('#mbar-btn'), true);

    try {
      var response = await api('submitKontrakForm', data);
      var success = String(response || '').indexOf('BERHASIL') !== -1;
      await showResult('Kontrak', response, success, false);
      if (success) {
        resetKontrak(true);
        state.riwayat.loaded = false;
        loadKontrakOptions();
      }
    } catch (ex) {
      await showResult('Kontrak', 'Terjadi error:\n\n' + ex.message, false, false);
    } finally {
      state.busy = false;
      setBusy(btn, false);
      setBusy($('#mbar-btn'), false);
      if (!state.kontrak.selected) $('#kontrak-submit').disabled = true;
    }
  }

  function resetKontrak(keepOptions) {
    state.kontrak.selected = null;
    if (!keepOptions) state.kontrak.options = [];
    $('#form-kontrak').reset();
    if (vendorCombo) vendorCombo.reset();
    $('#kontrak-detail').hidden = true;
    $('#kontrak-meta').innerHTML = '';
    $('#kontrak-submit').disabled = true;
    refreshDateHints();
    recalcKontrak();
  }

  /* ========================================================
     RIWAYAT
     ======================================================== */

  function initRiwayat() {
    $('#riwayat-reload').addEventListener('click', loadRiwayat);
    $$('#riwayat-seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.riwayat.filter = b.dataset.f;
        $$('#riwayat-seg button').forEach(function (x) {
          x.setAttribute('aria-selected', String(x === b));
        });
        renderRiwayat();
      });
    });
  }

  async function loadRiwayat() {
    var box = $('#riwayat-list');
    box.innerHTML = '<div class="state state--load"><span class="spin"></span> Membaca spreadsheet…</div>';
    try {
      var res = await api('getRiwayatSaya', state.nip);
      if (!res || !res.valid) {
        box.innerHTML = '<div class="state"><b>NIP tidak ditemukan</b>' + A.esc((res && res.message) || '') + '</div>';
        return;
      }
      state.riwayat.data = res;
      state.riwayat.loaded = true;
      ['rab', 'pa', 'kontrak'].forEach(function (k) {
        var el = $('[data-count="' + k + '"]');
        if (el) el.textContent = String((res[k] || []).length);
      });
      renderRiwayat();
    } catch (ex) {
      box.innerHTML = '<div class="state"><b>Riwayat gagal dimuat</b>' + A.esc(ex.message) + '</div>';
    }
  }

  function statusBadge(st) {
    if (!st) return '';
    var cls = st.kode === 'SETUJU' ? 'badge--ok' : st.kode === 'MENUNGGU' ? 'badge--wait' : 'badge--bad';
    return '<span class="badge ' + cls + '">' + A.esc(st.label) + '</span>';
  }

  function pdfLink(url) {
    return url ? '<a class="hist__pdf" href="' + A.esc(url) + '" target="_blank" rel="noopener">Buka PDF</a>' : '';
  }

  function renderRiwayat() {
    var d = state.riwayat.data;
    var box = $('#riwayat-list');
    if (!d) return;
    var f = state.riwayat.filter;
    var rows = d[f] || [];

    if (!rows.length) {
      var nama = { rab: 'RAB', pa: 'PA', kontrak: 'kontrak' }[f];
      box.innerHTML = '<div class="state"><b>Belum ada ' + nama + ' atas nama ' + A.esc(d.nama) + '</b>' +
        'Pengajuan yang dikirim dari form ini atau form lama akan muncul di sini.</div>';
      return;
    }

    box.innerHTML = rows.map(function (r) {
      if (f === 'rab') {
        var paChain = (r.pa || []).map(function (p) { return p.noPA + (p.disetujui ? ' (disetujui)' : ''); }).join(', ');
        return '<div class="hist__row">' +
          '<div><div class="hist__top"><span class="hist__no">' + A.esc(r.noRAB) + '</span>' + statusBadge(r.status) +
          '<span class="hist__date">' + A.esc(r.tanggal) + '</span></div>' +
          '<p class="hist__desc">' + A.esc(r.uraian) + '</p>' +
          '<p class="hist__chain">PRK ' + A.esc(r.noPRK) + (r.penyetuju ? ', penyetuju ' + A.esc(r.penyetuju) : '') +
          (paChain ? '. PA: ' + A.esc(paChain) : '') + '</p></div>' +
          '<div class="hist__side"><span class="hist__amt">' + rp(r.nilaiDisetujui != null ? r.nilaiDisetujui : r.nominal) +
          '<small>' + (r.nilaiDisetujui != null ? 'disetujui' : 'diajukan') + '</small></span>' + pdfLink(r.pdf) + '</div>' +
        '</div>';
      }
      if (f === 'pa') {
        return '<div class="hist__row">' +
          '<div><div class="hist__top"><span class="hist__no">' + A.esc(r.noPA) + '</span>' + statusBadge(r.status) +
          '<span class="hist__date">' + A.esc(r.tanggal) + '</span></div>' +
          '<p class="hist__desc">' + A.esc(r.uraian) + '</p>' +
          '<p class="hist__chain">Dari RAB ' + A.esc(r.noRAB) + (r.penyetuju ? ', penyetuju ' + A.esc(r.penyetuju) : '') +
          (r.kontrak ? '. Kontrak: ' + A.esc(r.kontrak) : '') + '</p></div>' +
          '<div class="hist__side"><span class="hist__amt">' + rp(r.nilaiDisetujui != null ? r.nilaiDisetujui : r.usulan) +
          '<small>' + (r.nilaiDisetujui != null ? 'disetujui' : 'usulan') + '</small></span>' + pdfLink(r.pdf) + '</div>' +
        '</div>';
      }
      return '<div class="hist__row">' +
        '<div><div class="hist__top"><span class="hist__no">' + A.esc(r.noKontrak || '(tanpa nomor)') + '</span>' +
        '<span class="hist__date">' + A.esc(r.mulai) + ' s.d. ' + A.esc(r.selesai) + '</span></div>' +
        '<p class="hist__desc">' + A.esc(r.uraian) + '</p>' +
        '<p class="hist__chain">PA ' + A.esc(r.noPA) + ', vendor ' + A.esc(r.vendor) + '</p></div>' +
        '<div class="hist__side"><span class="hist__amt">' + rp(r.harga) + '<small>harga kontrak</small></span></div>' +
      '</div>';
    }).join('');
  }

  /* ========================================================
     DIALOG HASIL & RINGKASAN
     ======================================================== */

  function reviewHTML(rows) {
    return '<dl class="review">' + rows.map(function (r) {
      return '<div' + (r[2] ? ' class="review__total"' : '') + '><dt>' + A.esc(r[0]) + '</dt><dd>' + A.esc(r[1]) + '</dd></div>';
    }).join('') + '</dl>';
  }

  function showResult(jenis, response, success, viaWA) {
    var note = success
      ? '<p style="margin-top:12px">Permintaan sudah disubmit. Pantau statusnya di menu Riwayat saya.</p>'
      : '';
    return A.dialog({
      tone: success ? 'ok' : 'error',
      title: success ? jenis + ' tersimpan' : jenis + ' belum tersimpan',
      html: '<pre>' + A.esc(response) + '</pre>' + note,
      buttons: [{ label: success ? 'Selesai' : 'Perbaiki', value: 'close', primary: true }]
    });
  }

  /* ========================================================
     BAR BAWAH (HP)
     ======================================================== */

  function updateMobileBar() {
    var bar = $('#mbar');
    var tab = state.tab;
    var show = !!state.nip && tab !== 'riwayat' && tab !== 'approval' && !$('#main').hidden;
    document.body.classList.toggle('has-mbar', show);
    bar.hidden = !show;
    if (!show) return;

    var accents = { rab: 'var(--danau)', pa: 'var(--hijau)', kontrak: 'var(--padi)' };
    bar.style.setProperty('--btn-accent', accents[tab]);
    bar.style.setProperty('--mbar-accent', accents[tab]);
    $('#mbar-btn').style.setProperty('--btn-accent', accents[tab]);

    if (tab === 'rab') {
      setText('mbar-label', 'Total RAB + PPN');
      setText('mbar-total', $('#rab-t-grand').textContent);
      if (!state.busy) $('#mbar-btn').disabled = false;
    } else if (tab === 'pa') {
      setText('mbar-label', 'Usulan PA');
      setText('mbar-total', $('#pa-t-sub').textContent);
      if (!state.busy) $('#mbar-btn').disabled = $('#pa-submit').disabled;
    } else {
      setText('mbar-label', 'Harga kontrak');
      setText('mbar-total', $('#k-t-harga').textContent);
      if (!state.busy) $('#mbar-btn').disabled = $('#kontrak-submit').disabled;
    }
  }

  function initMobileBar() {
    $('#mbar-btn').addEventListener('click', function () {
      if (state.tab === 'rab') submitRAB();
      else if (state.tab === 'pa') submitPA();
      else if (state.tab === 'kontrak') submitKontrak();
    });
  }

  /* ========================================================
     PERLINDUNGAN ISIAN
     ======================================================== */

  function isDirty() {
    var rab = $('#rab-uraian').value.trim() || (lists.rabMaterial && (lists.rabMaterial.hasContent() || lists.rabJasa.hasContent()));
    return !!(rab || state.pa.selected || state.kontrak.selected);
  }

  window.addEventListener('beforeunload', function (e) {
    if (isDirty()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ========================================================
     APPROVAL (penyetuju & admin)
     ======================================================== */

  async function loadAkses() {
    var nip = state.nip;
    try {
      var a = await api('getAksesSaya', nip);
      if (nip !== state.nip) return;
      state.akses = a || { bolehApproval: false };
    } catch (ex) {
      state.akses = { bolehApproval: false };
    }
    var tab = $('.rail__tab[data-tab="approval"]');
    tab.hidden = !state.akses.bolehApproval;

    if (state.akses.bolehApproval) {
      setText('appr-info', (state.akses.peran === 'ADMIN'
        ? 'Anda admin: semua RAB dan PA yang menunggu persetujuan tampil di sini.'
        : 'RAB dan PA yang menunggu persetujuan Anda.') +
        ' Menyetujui di sini sama dengan membalas di WhatsApp: status, nominal, dan PDF langsung diperbarui.');
      loadApproval();
    }
    if (state.tab === 'approval') switchTab(state.akses.bolehApproval ? 'approval' : 'rab', true);
  }

  function initApproval() {
    $('#appr-reload').addEventListener('click', loadApproval);
    $$('#appr-seg button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.approval.filter = b.dataset.f;
        $$('#appr-seg button').forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
        renderApproval();
      });
    });
    $('#appr-list').addEventListener('input', function (e) {
      if (e.target.classList.contains('appr-nominal')) {
        var digits = e.target.value.replace(/\D/g, '');
        e.target.value = digits ? Number(digits).toLocaleString('id-ID') : '';
      }
    });
    $('#appr-list').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-setujui]');
      if (btn) setujui(btn);
      var tbl = e.target.closest('[data-tolak]');
      if (tbl) tolak(tbl);
    });
  }

  async function loadApproval() {
    var box = $('#appr-list');
    box.innerHTML = '<div class="state state--load"><span class="spin"></span> Membaca RAB dan PA yang menunggu…</div>';
    try {
      var res = await api('getDaftarApproval', state.nip);
      if (!res || !res.boleh) {
        box.innerHTML = '<div class="state"><b>Tidak ada akses</b>' + A.esc((res && res.message) || '') + '</div>';
        return;
      }
      state.approval.data = res;
      state.approval.loaded = true;
      hitungApproval();
      renderApproval();
    } catch (ex) {
      box.innerHTML = '<div class="state"><b>Daftar gagal dimuat</b>' + A.esc(ex.message) + '</div>';
    }
  }

  function hitungApproval() {
    var d = state.approval.data || { rab: [], pa: [] };
    var total = d.rab.length + d.pa.length;
    var c = $('#appr-count');
    c.textContent = String(total);
    c.hidden = !total;
    $('[data-acount="rab"]').textContent = String(d.rab.length);
    $('[data-acount="pa"]').textContent = String(d.pa.length);
  }

  function tabelRincian(rows) {
    if (!rows.length) return '<p class="muted small">Rincian tidak ditemukan.</p>';
    return '<table><thead><tr><th>Jenis</th><th>Nama</th><th class="r">Volume</th><th>Satuan</th><th class="r">Harga</th><th class="r">Jumlah</th></tr></thead><tbody>' +
      rows.map(function (r) {
        return '<tr><td>' + A.esc(r.jenis) + '</td><td>' + A.esc(r.nama) + '</td><td class="r">' +
          Number(r.volume || 0).toLocaleString('id-ID') + '</td><td>' + A.esc(r.satuan) + '</td><td class="r">' +
          rp(r.hargaSatuan) + '</td><td class="r">' + rp(r.total) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function renderApproval() {
    var d = state.approval.data;
    var box = $('#appr-list');
    if (!d) return;
    var f = state.approval.filter;
    var rows = d[f] || [];

    if (!rows.length) {
      box.innerHTML = '<div class="state"><b>Tidak ada ' + (f === 'rab' ? 'RAB' : 'PA') + ' yang menunggu</b>' +
        'Pengajuan baru akan muncul di sini, juga dikabarkan lewat WhatsApp.</div>';
      return;
    }

    box.innerHTML = rows.map(function (r, i) {
      var isRAB = f === 'rab';
      var nominalField = isRAB
        ? '<div class="field"><span class="field__label">Nominal disetujui</span><div class="docno">' + rp(r.nominal) + '</div>' +
          '<span class="field__hint">Sama dengan total rincian RAB.</span></div>'
        : '<div class="field"><label class="field__label" for="appr-n-' + i + '">Nominal PA disetujui (Rp)</label>' +
          '<input class="input input--money appr-nominal" id="appr-n-' + i + '" inputmode="numeric" value="' + Number(r.nominal).toLocaleString('id-ID') + '">' +
          '<span class="field__hint">Maksimal ' + rp(r.nominal) + ' (usulan PA).</span></div>';

      return '<article class="appr" data-i="' + i + '">' +
        '<div class="appr__top"><span class="appr__no">' + A.esc(r.nomor) + '</span><span class="appr__amt">' + rp(r.nominal) + '</span></div>' +
        '<dl class="appr__meta">' +
          '<dt>Pemohon</dt><dd>' + A.esc(r.pemohon) + '</dd>' +
          '<dt>Tanggal</dt><dd>' + A.esc(r.tanggal) + '</dd>' +
          (isRAB ? '' : '<dt>Dari RAB</dt><dd>' + A.esc(r.noRAB) + '</dd>') +
          '<dt>PRK</dt><dd>' + A.esc(r.noPRK) + (r.uraianPRK && r.uraianPRK !== r.noPRK ? ', ' + A.esc(r.uraianPRK) : '') + '</dd>' +
          '<dt>Pekerjaan</dt><dd>' + A.esc(r.uraian) + '</dd>' +
          '<dt>Penyetuju</dt><dd>' + A.esc(r.penyetuju) + '</dd>' +
        '</dl>' +
        '<details><summary>Lihat rincian (' + r.rincian.length + ' item)</summary>' + tabelRincian(r.rincian) + '</details>' +
        '<div class="appr__act">' + nominalField +
          '<div class="appr__btns">' +
            '<button type="button" class="btn btn--ghost btn--tolak" data-tolak="' + i + '">Tolak</button>' +
            '<button type="button" class="btn btn--primary" data-setujui="' + i + '">Setujui &amp; buat PDF</button>' +
          '</div>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  async function setujui(btn) {
    if (state.busy) return;
    var f = state.approval.filter;
    var i = Number(btn.dataset.setujui);
    var doc = (state.approval.data[f] || [])[i];
    if (!doc) return;
    var jenis = f === 'rab' ? 'RAB' : 'PA';
    var nominal = doc.nominal;

    if (jenis === 'PA') {
      var input = $('#appr-n-' + i);
      nominal = A.digitsOnly(input.value);
      if (!(nominal > 0)) return fail('Isi nominal PA disetujui.', input);
      if (nominal > doc.nominal) return fail('Nominal tidak boleh melebihi usulan PA (' + rp(doc.nominal) + ').', input);
    }

    var ok = await A.dialog({
      title: 'Setujui ' + jenis + ' ini?',
      html: reviewHTML([
        ['Nomor', doc.nomor],
        ['Pemohon', doc.pemohon],
        ['Pekerjaan', doc.uraian],
        ['Nominal disetujui', rp(nominal), true]
      ]) + '<p style="margin-top:12px">Status menjadi SETUJU dan PDF dibuat. Pemohon menerima PDF lewat WhatsApp untuk ditandatangani, grup mendapat tembusan.</p>',
      buttons: [
        { label: 'Batal', value: 'cancel' },
        { label: 'Setujui', value: 'ok', primary: true, accent: 'var(--hijau)' }
      ]
    });
    if (ok !== 'ok') return;

    state.busy = true;
    setBusy(btn, true, 'Membuat PDF…');
    try {
      var res = await api('setujuiDokumen', state.nip, jenis, doc.nomor, nominal);
      if (res && res.ok) {
        state.approval.data[f].splice(i, 1);
        hitungApproval();
        renderApproval();
        state.riwayat.loaded = false;
        state.pa.loaded = false;
        state.kontrak.loaded = false;
        await A.dialog({
          tone: 'ok',
          title: jenis + ' disetujui',
          html: '<p>' + A.esc(res.pesan) + '</p>' +
            (res.pdf ? '<p style="margin-top:12px"><a href="' + A.esc(res.pdf) + '" target="_blank" rel="noopener">Buka PDF untuk tanda tangan</a></p>' : ''),
          buttons: [{ label: 'Selesai', value: 'close', primary: true }]
        });
      } else {
        await A.dialog({
          tone: 'error',
          title: jenis + ' belum disetujui',
          html: '<pre>' + A.esc((res && res.pesan) || 'Persetujuan gagal.') + '</pre>',
          buttons: [{ label: 'Tutup', value: 'close', primary: true }]
        });
        loadApproval();
      }
    } catch (ex) {
      await A.dialog({ tone: 'error', title: 'Terjadi error', html: '<pre>' + A.esc(ex.message) + '</pre>' });
    } finally {
      state.busy = false;
      if (document.body.contains(btn)) setBusy(btn, false);
    }
  }

  async function tolak(btn) {
    if (state.busy) return;
    var f = state.approval.filter;
    var i = Number(btn.dataset.tolak);
    var doc = (state.approval.data[f] || [])[i];
    if (!doc) return;
    var jenis = f === 'rab' ? 'RAB' : 'PA';

    // Isi kotak alasan dibaca saat diketik, karena dialog dihapus setelah ditutup.
    var alasan = '';
    function catat(e) { if (e.target && e.target.id === 'tolak-alasan') alasan = e.target.value; }
    document.addEventListener('input', catat);

    var pilih;
    try {
      pilih = await A.dialog({
        title: 'Tolak ' + jenis + ' ini?',
        html: reviewHTML([
          ['Nomor', doc.nomor],
          ['Pemohon', doc.pemohon],
          ['Pekerjaan', doc.uraian],
          ['Nominal', rp(doc.nominal), true]
        ]) +
        '<label class="field__label" for="tolak-alasan" style="display:block;margin-top:14px">Alasan penolakan</label>' +
        '<textarea class="input" id="tolak-alasan" rows="3" style="width:100%;margin-top:6px" placeholder="Contoh: harga satuan filter belum sesuai"></textarea>' +
        '<p class="small muted" style="margin-top:8px">Alasan dikirim ke pemohon lewat WhatsApp. Status menjadi TOLAK dan dokumen tidak bisa dipakai lagi.</p>',
        buttons: [
          { label: 'Batal', value: 'cancel' },
          { label: 'Tolak', value: 'ok', primary: true, accent: 'var(--merah)' }
        ]
      });
    } finally {
      document.removeEventListener('input', catat);
    }
    if (pilih !== 'ok') return;

    alasan = alasan.trim();
    if (!alasan) {
      A.toast('Tulis alasan penolakan agar pemohon tahu yang perlu diperbaiki.', 'error');
      return;
    }

    state.busy = true;
    setBusy(btn, true, 'Menolak…');
    try {
      var res = await api('tolakDokumen', state.nip, jenis, doc.nomor, alasan);
      if (res && res.ok) {
        state.approval.data[f].splice(i, 1);
        hitungApproval();
        renderApproval();
        state.riwayat.loaded = false;
        A.toast(res.pesan, 'ok');
      } else {
        await A.dialog({
          tone: 'error',
          title: jenis + ' belum ditolak',
          html: '<pre>' + A.esc((res && res.pesan) || 'Penolakan gagal.') + '</pre>',
          buttons: [{ label: 'Tutup', value: 'close', primary: true }]
        });
        loadApproval();
      }
    } catch (ex) {
      await A.dialog({ tone: 'error', title: 'Terjadi error', html: '<pre>' + A.esc(ex.message) + '</pre>' });
    } finally {
      state.busy = false;
      if (document.body.contains(btn)) setBusy(btn, false);
    }
  }

  /* ========================================================
     TEMA TERANG / GELAP
     ======================================================== */

  function initTema() {
    var btn = $('#btnTema');
    function terapkan(tema) {
      document.documentElement.dataset.tema = tema;
      var gelap = tema === 'gelap';
      btn.textContent = gelap ? '☀' : '☾';
      btn.setAttribute('aria-label', gelap ? 'Ganti ke mode terang' : 'Ganti ke mode gelap');
    }
    terapkan(document.documentElement.dataset.tema === 'terang' ? 'terang' : 'gelap');
    btn.addEventListener('click', function () {
      var baru = document.documentElement.dataset.tema === 'gelap' ? 'terang' : 'gelap';
      A.store('tema', baru);
      terapkan(baru);
    });
  }

  /* ========================================================
     MULAI
     ======================================================== */

  function init() {
    initTema();

    if (A.demo) {
      showBanner('Mode demo: data contoh, tidak ada yang tersimpan ke spreadsheet.');
    }

    // Catatan: tombol "add-row" dipasang di sini agar bekerja untuk RAB & PA.
    $$('[data-add]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = { 'rab-material': 'rabMaterial', 'rab-jasa': 'rabJasa', 'pa-material': 'paMaterial', 'pa-jasa': 'paJasa' }[b.dataset.add];
        var row = lists[key].add();
        $('.item__nama', row).focus();
        (key.indexOf('rab') === 0 ? recalcRAB : recalcPA)();
      });
    });

    $$('[data-datehint]').forEach(function (hint) {
      var input = document.getElementById(hint.dataset.datehint);
      if (input) {
        input.addEventListener('input', refreshDateHints);
        input.addEventListener('change', refreshDateHints);
      }
    });

    initTabs();
    initGate();
    initRAB();
    initPA();
    initKontrak();
    initRiwayat();
    initApproval();
    initMobileBar();
    refreshDateHints();

    bootstrap();
    restoreIdentity();
  }

  init();
})();
