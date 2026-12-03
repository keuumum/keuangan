/************************************************************
 * SEMBALUN - JSON API UNTUK FRONTEND GITHUB (keuumum.github.io)
 *
 * File ini DITAMBAHKAN ke project Apps Script yang sudah ada.
 * Semua logika lama (RAB, PA, Kontrak, PDF, WA, Rekap,
 * proteksi) TIDAK diubah. API ini hanya "pintu" agar halaman
 * di GitHub Pages bisa memanggil fungsi yang sama.
 *
 * WAJIB sebelum deploy (lihat README):
 *   1. Code.gs     : ganti  function doGet()      -> function sembalunDoGetHtml_()
 *   2. WA (Fonnte) : ganti  function doPost(e)    -> function waWebhookDoPost_(e)
 *   3. Deploy > Kelola deployment > Edit deployment yang SAMA
 *      > Versi baru. URL /exec dan webhook Fonnte tetap sama.
 *
 * ALUR PERMINTAAN
 *   POST /exec?key=...        -> webhook Fonnte (approval WA, lama)
 *   POST /exec  {api:"sembalun", action, args}
 *                             -> API untuk frontend GitHub
 *   GET  /exec                -> halaman Index.html lama (cadangan)
 *   GET  /exec?action=ping    -> tes koneksi API
 ************************************************************/

var SBLN_API_VERSION = '1.0.0';


/* ==========================================================
   ROUTER WEB APP
   ========================================================== */

function doGet(e) {
  var p = (e && e.parameter) || {};

  if (p.action) {
    var route = SBLN_API_ROUTES_[String(p.action)];

    // Lewat GET hanya aksi baca. Pengajuan wajib lewat POST.
    if (!route || !route.read) {
      return sblnApiOutput_({
        ok: false,
        error: 'Aksi "' + p.action + '" tidak tersedia lewat GET.'
      });
    }

    var args = [];
    if (p.args) {
      try {
        args = JSON.parse(p.args);
      } catch (parseErr) {
        args = [];
      }
    }

    return sblnApiOutput_(sblnApiDispatch_(String(p.action), args));
  }

  // Tanpa parameter: tampilkan form lama agar /exec tetap bisa
  // dipakai sebagai cadangan selama masa peralihan.
  if (typeof sembalunDoGetHtml_ === 'function') {
    return sembalunDoGetHtml_();
  }

  return sblnApiOutput_({
    ok: true,
    data: { app: 'SEMBALUN', api: SBLN_API_VERSION }
  });
}


function doPost(e) {
  var p = (e && e.parameter) || {};

  // 1. Webhook Fonnte selalu membawa ?key=. Teruskan ke handler lama.
  if (p.key) {
    return waWebhookDoPost_(e);
  }

  // 2. Permintaan dari frontend GitHub.
  var body = null;
  try {
    body = JSON.parse(String(e && e.postData && e.postData.contents || ''));
  } catch (parseErr) {
    body = null;
  }

  if (body && body.api === 'sembalun' && body.action) {
    var args = Array.isArray(body.args) ? body.args : [];
    return sblnApiOutput_(sblnApiDispatch_(String(body.action), args));
  }

  // 3. Selain itu, biarkan handler webhook lama yang menolak.
  return waWebhookDoPost_(e);
}


/* ==========================================================
   DAFTAR AKSI YANG DIIZINKAN
   Hanya fungsi di daftar ini yang bisa dipanggil dari luar.
   (Lebih aman daripada google.script.run yang bisa memanggil
   semua fungsi publik.)
   ========================================================== */

var SBLN_API_ROUTES_ = {

  ping: {
    read: true,
    run: function() {
      return {
        app: 'SEMBALUN',
        api: SBLN_API_VERSION,
        waktu: Utilities.formatDate(
          new Date(),
          Session.getScriptTimeZone() || 'Asia/Makassar',
          'dd/MM/yyyy HH:mm:ss'
        )
      };
    }
  },

  // Satu panggilan untuk data awal form (menghemat waktu muat).
  bootstrap: {
    read: true,
    run: function() {
      return {
        noRAB: (generateAutoNumbers() || {}).noRAB || '',
        noPA: (generateAutoNumbersPA('') || {}).noPA || '',
        prk: getPRKMasterData(),
        master: getRABFormMasterData(),
        vendors: getVendorMasterData()
      };
    }
  },

  validateNIP: {
    read: true,
    run: function(nip) { return validateNIP(nip); }
  },

  generateAutoNumbers: {
    read: true,
    run: function() { return generateAutoNumbers(); }
  },

  generateAutoNumbersPA: {
    read: true,
    run: function(uraianParent) { return generateAutoNumbersPA(uraianParent || ''); }
  },

  getPRKMasterData: {
    read: true,
    run: function() { return getPRKMasterData(); }
  },

  getRABFormMasterData: {
    read: true,
    run: function() { return getRABFormMasterData(); }
  },

  getVendorMasterData: {
    read: true,
    run: function() { return getVendorMasterData(); }
  },

  getRekapRingkasanPRK: {
    read: true,
    run: function(pilihan) { return getRekapRingkasanPRK(pilihan); }
  },

  getRABOptionsForPAByNip: {
    read: true,
    run: function(nip) { return getRABOptionsForPAByNip(nip); }
  },

  getRABDetailsForPA: {
    read: true,
    run: function(noRAB, nip) { return getRABDetailsForPA(noRAB, nip); }
  },

  // Pengganti getApprovedPAByNip(nama): sekarang wajib NIP valid.
  getPAOptionsForKontrakByNip: {
    read: true,
    run: function(nip) { return sblnApiPAOptionsForKontrak_(nip); }
  },

  getRiwayatSaya: {
    read: true,
    run: function(nip) { return sblnApiRiwayat_(nip); }
  },

  submitRABDetailForm: {
    read: false,
    run: function(formData) { return submitRABDetailForm(formData); }
  },

  submitPAWithDetails: {
    read: false,
    run: function(formData) { return submitPAWithDetails(formData); }
  },

  submitKontrakForm: {
    read: false,
    run: function(formData) { return sblnApiSubmitKontrak_(formData); }
  }
};


function sblnApiDispatch_(action, args) {
  var route = SBLN_API_ROUTES_[action];

  if (!route) {
    return { ok: false, error: 'Aksi "' + action + '" tidak dikenal.' };
  }

  try {
    var data = route.run.apply(null, Array.isArray(args) ? args : []);
    return { ok: true, data: data };

  } catch (err) {
    console.error(
      'SEMBALUN API ' + action + ' error: ' +
      (err && err.stack ? err.stack : err)
    );

    return {
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    };
  }
}


function sblnApiOutput_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}


/* ==========================================================
   PA UNTUK FORM KONTRAK (berbasis NIP)
   ========================================================== */

function sblnApiPAOptionsForKontrak_(nip) {
  var check = validateNIP(nip);

  if (!check || !check.valid) {
    return {
      valid: false,
      nama: '',
      pas: [],
      message: (check && check.message) || 'NIP tidak ditemukan.'
    };
  }

  return {
    valid: true,
    nama: check.nama,
    pas: getApprovedPAByNip(check.nama) || []
  };
}


/* ==========================================================
   SUBMIT KONTRAK - PEMBUNGKUS
   Aturan sama dengan submitKontrakForm(). Tambahan pengaman:
   - PA harus milik NIP pemohon, SETUJU, dan belum dikontrak.
   - Nilai PA Disetujui & data PA diambil dari sheet,
     bukan dari browser.
   - Vendor harus ada di master VENDOR.
   - Dikunci (LockService) agar 1 PA tidak terpakai 2 kontrak.
   ========================================================== */

function sblnApiSubmitKontrak_(formData) {
  formData = formData || {};

  var nip = String(formData.userInput || '').trim();
  var check = validateNIP(nip);

  if (!check || !check.valid) {
    return 'GAGAL: NIP (' + nip + ') Tidak Valid!';
  }

  var lock = LockService.getScriptLock();

  if (!lock.tryLock(30000)) {
    return 'GAGAL: Sistem sedang memproses pengajuan lain. Silakan coba kembali.';
  }

  try {
    var noPA = String(formData.noPA || '').trim();

    if (!noPA) {
      return 'GAGAL: PA belum dipilih.';
    }

    if (isPAUsedInKontrak(noPA)) {
      return (
        'GAGAL: NO PA ' + noPA +
        ' sudah digunakan untuk Kontrak.\n\n' +
        '1 PA hanya dapat digunakan untuk 1 Kontrak.'
      );
    }

    var list = getApprovedPAByNip(check.nama) || [];
    var pa = null;

    for (var i = 0; i < list.length; i++) {
      if (normalizeText(list[i].noPA) === normalizeText(noPA)) {
        pa = list[i];
        break;
      }
    }

    if (!pa) {
      return 'GAGAL: PA ' + noPA +
        ' tidak ditemukan, belum disetujui, atau bukan milik pemohon.';
    }

    var noKontrak = String(formData.noKontrak || '').trim();

    if (!noKontrak) {
      return 'GAGAL: Nomor Kontrak wajib diisi.';
    }

    var vendor = String(formData.vendor || '').trim();
    var vendors = getVendorMasterData() || [];
    var vendorResmi = '';

    for (var v = 0; v < vendors.length; v++) {
      if (normalizeText(vendors[v]) === normalizeText(vendor)) {
        vendorResmi = vendors[v];
        break;
      }
    }

    if (!vendorResmi) {
      return 'GAGAL: Vendor tidak ditemukan di daftar VENDOR. Pilih vendor dari daftar.';
    }

    return submitKontrakForm({
      userInput: nip,
      noPRK: pa.noPRK,
      uraianPRK: pa.uraianPRK,
      noRAB: pa.noRAB,
      noPA: pa.noPA,
      uraianDetail: pa.uraianDetail,
      noKontrak: noKontrak,
      tanggalKontrak: formData.tanggalKontrak,
      berakhirKontrak: formData.berakhirKontrak,
      nominalPakai: pa.nominal,
      hargaKontrak: formData.hargaKontrak,
      vendor: vendorResmi
    });

  } finally {
    lock.releaseLock();
  }
}


/* ==========================================================
   RIWAYAT PENGAJUAN SAYA (BACA SAJA)
   Menampilkan status RAB, PA, dan Kontrak milik NIP.
   Tidak menulis apa pun ke spreadsheet.
   ========================================================== */

function sblnApiRiwayat_(nip) {
  var check = validateNIP(nip);

  if (!check || !check.valid) {
    return {
      valid: false,
      message: (check && check.message) || 'NIP tidak ditemukan.'
    };
  }

  var LIMIT = 100;
  var target = normalizeText(check.nama);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tz = Session.getScriptTimeZone() || 'Asia/Makassar';

  /* ---------- Kontrak: semua baris, untuk peta PA -> Kontrak ---------- */
  var kontrakByPA = {};
  var kontrakSaya = [];
  var sheetK = ss.getSheetByName('Kontrak');

  if (sheetK && sheetK.getLastRow() >= 2) {
    var kRows = sheetK.getRange(2, 1, sheetK.getLastRow() - 1, 13).getValues();

    for (var k = 0; k < kRows.length; k++) {
      var kPA = normalizeText(kRows[k][4]);
      var kNo = String(kRows[k][6] || '').trim();

      if (kPA) kontrakByPA[kPA] = kNo || '(tanpa nomor)';

      if (normalizeText(kRows[k][11]) === target) {
        kontrakSaya.push({
          noKontrak: kNo,
          noPA: String(kRows[k][4] || '').trim(),
          noRAB: String(kRows[k][3] || '').trim(),
          noPRK: String(kRows[k][1] || '').trim(),
          uraian: String(kRows[k][5] || '').trim(),
          mulai: sblnFormatTanggal_(kRows[k][7], tz),
          selesai: sblnFormatTanggal_(kRows[k][8], tz),
          harga: numberValue(kRows[k][9]),
          vendor: String(kRows[k][10] || '').trim(),
          dibuat: sblnFormatTanggal_(kRows[k][0], tz)
        });
      }
    }
  }

  /* ---------- PA: semua baris, untuk peta RAB -> PA ---------- */
  var paByRAB = {};
  var paSaya = [];
  var sheetPA = ss.getSheetByName('PA');

  if (sheetPA && sheetPA.getLastRow() >= 2) {
    var nPA = sheetPA.getLastRow() - 1;
    var pRows = sheetPA.getRange(2, 1, nPA, 13).getValues();
    var pLinks = sheetPA.getRange(2, 12, nPA, 1).getRichTextValues();

    for (var p = 0; p < pRows.length; p++) {
      var pNo = String(pRows[p][4] || '').trim();
      var pRAB = normalizeText(pRows[p][3]);
      var pStatus = pRows[p][7];

      if (pRAB && pNo) {
        if (!paByRAB[pRAB]) paByRAB[pRAB] = [];
        paByRAB[pRAB].push({
          noPA: pNo,
          disetujui: isApprovedStatus(pStatus)
        });
      }

      if (normalizeText(pRows[p][10]) === target && pNo) {
        paSaya.push({
          noPA: pNo,
          noRAB: String(pRows[p][3] || '').trim(),
          noPRK: String(pRows[p][1] || '').trim(),
          uraian: String(pRows[p][5] || '').trim(),
          usulan: numberValue(pRows[p][6]),
          status: sblnStatus_(pStatus),
          penyetuju: String(pRows[p][8] || '').trim(),
          nilaiDisetujui: pRows[p][9] === '' ? null : numberValue(pRows[p][9]),
          pdf: sblnLink_(pLinks[p][0], pRows[p][11]),
          tanggal: sblnFormatTanggal_(pRows[p][12] || pRows[p][0], tz),
          kontrak: kontrakByPA[normalizeText(pNo)] || ''
        });
      }
    }
  }

  /* ---------- RAB ---------- */
  var rabSaya = [];
  var sheetRAB = ss.getSheetByName('RAB');

  if (sheetRAB && sheetRAB.getLastRow() >= 2) {
    var nRAB = sheetRAB.getLastRow() - 1;
    var rRows = sheetRAB.getRange(2, 1, nRAB, 11).getValues();
    var rLinks = sheetRAB.getRange(2, 11, nRAB, 1).getRichTextValues();

    for (var r = 0; r < rRows.length; r++) {
      var rNo = String(rRows[r][3] || '').trim();

      if (!rNo || normalizeText(rRows[r][9]) !== target) continue;

      rabSaya.push({
        noRAB: rNo,
        noPRK: String(rRows[r][1] || '').trim(),
        uraian: String(rRows[r][4] || '').trim(),
        nominal: numberValue(rRows[r][5]),
        status: sblnStatus_(rRows[r][6]),
        penyetuju: String(rRows[r][7] || '').trim(),
        nilaiDisetujui: rRows[r][8] === '' ? null : numberValue(rRows[r][8]),
        pdf: sblnLink_(rLinks[r][0], rRows[r][10]),
        tanggal: sblnFormatTanggal_(rRows[r][0], tz),
        pa: paByRAB[normalizeText(rNo)] || []
      });
    }
  }

  // Terbaru di atas.
  rabSaya.reverse();
  paSaya.reverse();
  kontrakSaya.reverse();

  return {
    valid: true,
    nama: check.nama,
    rab: rabSaya.slice(0, LIMIT),
    pa: paSaya.slice(0, LIMIT),
    kontrak: kontrakSaya.slice(0, LIMIT)
  };
}


function sblnStatus_(value) {
  var raw = String(value === null || value === undefined ? '' : value).trim();

  if (!raw) return { kode: 'MENUNGGU', label: 'Menunggu persetujuan' };
  if (isApprovedStatus(raw)) return { kode: 'SETUJU', label: 'Disetujui' };

  return { kode: 'LAIN', label: raw };
}


function sblnLink_(richValue, plainValue) {
  try {
    if (richValue) {
      var url = richValue.getLinkUrl();
      if (url) return url;

      var runs = richValue.getRuns();
      for (var i = 0; i < runs.length; i++) {
        if (runs[i].getLinkUrl()) return runs[i].getLinkUrl();
      }
    }
  } catch (err) {
    // abaikan, pakai nilai biasa
  }

  var text = String(plainValue || '').trim();
  return /^https?:\/\//i.test(text) ? text : '';
}


function sblnFormatTanggal_(value, tz) {
  if (!value) return '';

  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, tz, 'dd/MM/yyyy');
  }

  return String(value).trim();
}


/* ==========================================================
   TES MANUAL DARI EDITOR APPS SCRIPT
   Jalankan untuk memastikan API bisa membaca data.
   Tidak menulis apa pun.
   ========================================================== */

function ujiApiSEMBALUN() {
  var hasil = sblnApiDispatch_('bootstrap', []);

  Logger.log('ok: ' + hasil.ok);

  if (!hasil.ok) {
    throw new Error('Bootstrap gagal: ' + hasil.error);
  }

  Logger.log('No RAB berikutnya: ' + hasil.data.noRAB);
  Logger.log('No PA berikutnya : ' + hasil.data.noPA);
  Logger.log('Jumlah PRK       : ' + hasil.data.prk.length);
  Logger.log('Jumlah satuan    : ' + hasil.data.master.units.length);
  Logger.log('Jumlah Asman     : ' + hasil.data.master.asman.length);
  Logger.log('Jumlah vendor    : ' + hasil.data.vendors.length);

  if (typeof sembalunDoGetHtml_ !== 'function') {
    Logger.log('PERINGATAN: sembalunDoGetHtml_ belum ada. Ganti nama doGet() lama di Code.gs.');
  }

  if (typeof waWebhookDoPost_ !== 'function') {
    throw new Error(
      'waWebhookDoPost_ belum ada. Ganti nama doPost(e) lama di file WA menjadi waWebhookDoPost_(e).'
    );
  }

  Logger.log('API SEMBALUN siap.');
  return 'API SEMBALUN siap.';
}
