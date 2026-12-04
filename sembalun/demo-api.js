/*
 * SEMBALUN - BACKEND TIRUAN UNTUK MODE DEMO
 * Aktif hanya jika URL memakai ?demo=1.
 * Tidak memanggil Apps Script dan tidak menyentuh spreadsheet.
 */
(function () {
  'use strict';

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function rp(n) { return Math.round(n).toLocaleString('id-ID'); }
  var year = new Date().getFullYear();

  var db = {
    pegawai: { '12345': 'PEGAWAI CONTOH', '99999': 'ADMIN UJI COBA' },
    prk: [
      { noPRK: '2026.UPKLBK.3.001', uraianPRK: 'POS - 53 Pemeliharaan mesin pembangkit' },
      { noPRK: '2026.UPKLBK.3.002', uraianPRK: 'POS - 54 Pemeliharaan bangunan dan sarana' },
      { noPRK: '2026.UPKLBK.5.010', uraianPRK: 'POS - 51 Material habis pakai operasi' }
    ],
    units: ['Buah', 'Unit', 'Set', 'Paket', 'Liter', 'Meter', 'Kg', 'Lot', 'Orang Hari'],
    asman: [
      { nama: 'ASMAN OPERASI CONTOH', jabatan: 'ASSISTANT MANAGER OPERASI' },
      { nama: 'ASMAN PEMELIHARAAN CONTOH', jabatan: 'ASSISTANT MANAGER PEMELIHARAAN' }
    ],
    vendors: [
      '400000001-CV CONTOH TEKNIK MANDIRI',
      '400000002-PT CONTOH ENERGI LOMBOK',
      '400000003-CV CONTOH KARYA SEMBALUN',
      '400000004-PT CONTOH SARANA RINJANI'
    ],
    rab: [
      { noRAB: '001/RAB/OPP-UPKL/' + year, noPRK: '2026.UPKLBK.3.001', uraianPRK: 'POS - 53 Pemeliharaan mesin pembangkit',
        uraianDetail: 'Penggantian filter oli mesin unit 3', nominal: 18500000, status: 'SETUJU', disetujui: 18500000,
        penyetuju: 'ASMAN OPERASI CONTOH', by: 'PEGAWAI CONTOH', tanggal: '04/11/' + year },
      { noRAB: '002/RAB/OPP-UPKL/' + year, noPRK: '2026.UPKLBK.3.002', uraianPRK: 'POS - 54 Pemeliharaan bangunan dan sarana',
        uraianDetail: 'Perbaikan atap gudang material', nominal: 42750000, status: '', disetujui: null,
        penyetuju: 'ASMAN PEMELIHARAAN CONTOH', by: 'PEGAWAI CONTOH', tanggal: '20/11/' + year }
    ],
    rabDetail: {},
    pa: [
      { noPA: '001/AO/53/UPKL/' + year, noRAB: '000/RAB/OPP-UPKL/' + year, noPRK: '2026.UPKLBK.3.001',
        uraianPRK: 'POS - 53 Pemeliharaan mesin pembangkit', uraianDetail: 'Pengadaan pelumas mesin',
        usulan: 9800000, status: 'SETUJU', disetujui: 9800000, penyetuju: 'ASMAN OPERASI CONTOH', by: 'PEGAWAI CONTOH', tanggal: '02/10/' + year }
    ],
    kontrak: []
  };

  db.rabDetail[db.rab[0].noRAB] = [
    { jenis: 'Material', nama: 'Filter oli tipe A', volume: 10, satuan: 'Buah', hargaSatuan: 1250000, total: 12500000 },
    { jenis: 'Jasa', nama: 'Jasa penggantian filter', volume: 4, satuan: 'Orang Hari', hargaSatuan: 1500000, total: 6000000 }
  ];

  function nama(nip) { return db.pegawai[String(nip || '').trim()] || ''; }
  function validateNIP(nip) {
    var n = nama(nip);
    return n ? { valid: true, nama: n } : { valid: false, message: 'NIP tidak ditemukan di Dapeg kolom A.' };
  }
  function nextRAB() { return ('000' + (db.rab.length + 1)).slice(-3) + '/RAB/OPP-UPKL/' + year; }
  function nextPA(uraian) {
    var m = String(uraian || '').match(/POS\s*-\s*(\d+)/i);
    return ('000' + (db.pa.length + 1)).slice(-3) + '/AO/' + (m ? m[1] : '51') + '/UPKL/' + year;
  }
  function approved(s) { s = String(s || '').toUpperCase(); return s === 'SETUJU' || s === 'OK'; }
  function rabUsed(noRAB) { return db.pa.some(function (p) { return p.noRAB === noRAB && approved(p.status); }); }
  function paUsed(noPA) { return db.kontrak.some(function (k) { return k.noPA === noPA; }); }
  function st(s) {
    if (!s) return { kode: 'MENUNGGU', label: 'Menunggu persetujuan' };
    if (s === 'TOLAK') return { kode: 'TOLAK', label: 'Ditolak' };
    return approved(s) ? { kode: 'SETUJU', label: 'Disetujui' } : { kode: 'LAIN', label: s };
  }
  function today() {
    var d = new Date();
    return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
  }

  var routes = {
    ping: function () { return { app: 'SEMBALUN', api: 'demo' }; },

    bootstrap: function () {
      return { noRAB: nextRAB(), noPA: nextPA(''), prk: db.prk, master: { units: db.units, asman: db.asman }, vendors: db.vendors };
    },

    validateNIP: validateNIP,
    generateAutoNumbers: function () { return { noRAB: nextRAB() }; },
    generateAutoNumbersPA: function (u) { return { noPA: nextPA(u) }; },

    getRekapRingkasanPRK: function (pilihan) {
      var p = db.prk.filter(function (x) { return String(pilihan).indexOf(x.noPRK) === 0; })[0];
      if (!p) return { found: false, message: 'Nomor PRK dari pilihan tidak cocok dengan Rekap kolom B.' };
      var seed = p.noPRK.length * 7;
      var pagu = 350000000 + seed * 1000000;
      var pa = 42000000, kembali = 1250000, kontrak = 96500000;
      return { found: true, noPRK: p.noPRK, pagu: pagu, pa: pa, pengembalianPA: kembali, terkontrak: kontrak, sisaPagu: pagu - pa - kontrak };
    },

    getRABOptionsForPAByNip: function (nip) {
      var v = validateNIP(nip);
      if (!v.valid) return { valid: false, nama: '', rabs: [], message: v.message };
      return {
        valid: true, nama: v.nama,
        rabs: db.rab.filter(function (r) {
          return r.by === v.nama && approved(r.status) && r.disetujui && !rabUsed(r.noRAB);
        }).map(function (r) {
          return { noPRK: r.noPRK, uraianPRK: r.uraianPRK, noRAB: r.noRAB, uraianDetail: r.uraianDetail, rabDisetujui: r.disetujui };
        })
      };
    },

    getRABDetailsForPA: function (noRAB, nip) {
      var opts = routes.getRABOptionsForPAByNip(nip);
      var rab = opts.rabs.filter(function (r) { return r.noRAB === noRAB; })[0];
      if (!rab) throw new Error('RAB tidak tersedia untuk NIP ini, belum disetujui, atau sudah dipakai PA yang disetujui.');
      var details = db.rabDetail[noRAB] || [{ jenis: 'Material', nama: rab.uraianDetail, volume: 1, satuan: 'Paket', hargaSatuan: rab.rabDisetujui, total: rab.rabDisetujui }];
      return { rab: rab, details: details };
    },

    getPAOptionsForKontrakByNip: function (nip) {
      var v = validateNIP(nip);
      if (!v.valid) return { valid: false, nama: '', pas: [], message: v.message };
      return {
        valid: true, nama: v.nama,
        pas: db.pa.filter(function (p) {
          return p.by === v.nama && approved(p.status) && p.disetujui && !paUsed(p.noPA);
        }).map(function (p) {
          return { noPRK: p.noPRK, uraianPRK: p.uraianPRK, noRAB: p.noRAB, noPA: p.noPA, uraianDetail: p.uraianDetail, nominal: p.disetujui };
        })
      };
    },

    getRiwayatSaya: function (nip) {
      var v = validateNIP(nip);
      if (!v.valid) return { valid: false, message: v.message };
      var kontrakByPA = {};
      db.kontrak.forEach(function (k) { kontrakByPA[k.noPA] = k.noKontrak; });
      return {
        valid: true, nama: v.nama,
        rab: db.rab.filter(function (r) { return r.by === v.nama; }).map(function (r) {
          return {
            noRAB: r.noRAB, noPRK: r.noPRK, uraian: r.uraianDetail, nominal: r.nominal, status: st(r.status),
            penyetuju: r.penyetuju, nilaiDisetujui: r.disetujui, pdf: approved(r.status) ? 'https://drive.google.com/' : '',
            tanggal: r.tanggal,
            pa: db.pa.filter(function (p) { return p.noRAB === r.noRAB; }).map(function (p) { return { noPA: p.noPA, disetujui: approved(p.status) }; })
          };
        }).reverse(),
        pa: db.pa.filter(function (p) { return p.by === v.nama; }).map(function (p) {
          return {
            noPA: p.noPA, noRAB: p.noRAB, noPRK: p.noPRK, uraian: p.uraianDetail, usulan: p.usulan, status: st(p.status),
            penyetuju: p.penyetuju, nilaiDisetujui: p.disetujui, pdf: approved(p.status) ? 'https://drive.google.com/' : '',
            tanggal: p.tanggal, kontrak: kontrakByPA[p.noPA] || ''
          };
        }).reverse(),
        kontrak: db.kontrak.filter(function (k) { return k.by === v.nama; }).slice().reverse()
      };
    },

    // Demo: NIP 12345 dianggap admin agar menu Approval bisa dicoba.
    getAksesSaya: function (nip) {
      var v = validateNIP(nip);
      return { valid: v.valid, nama: v.nama || '', bolehApproval: v.valid, peran: v.valid ? 'ADMIN' : '' };
    },

    getDaftarApproval: function (nip) {
      var v = validateNIP(nip);
      if (!v.valid) return { boleh: false, message: 'Menu approval hanya untuk penyetuju atau admin.' };
      return {
        boleh: true, nama: v.nama, peran: 'ADMIN',
        rab: db.rab.filter(function (r) { return !r.status; }).map(function (r) {
          var det = db.rabDetail[r.noRAB] || [];
          return { nomor: r.noRAB, kode: r.noRAB.slice(0, 3), tanggal: r.tanggal, noPRK: r.noPRK, uraianPRK: r.uraianPRK,
            uraian: r.uraianDetail, pemohon: r.by, penyetuju: r.penyetuju, nominal: r.nominal, rincian: det };
        }).reverse(),
        pa: db.pa.filter(function (p) { return !p.status; }).map(function (p) {
          return { nomor: p.noPA, kode: p.noPA.slice(0, 3), tanggal: p.tanggal, noRAB: p.noRAB, noPRK: p.noPRK, uraianPRK: p.uraianPRK,
            uraian: p.uraianDetail, pemohon: p.by, penyetuju: p.penyetuju, nominal: p.usulan, rincian: [] };
        }).reverse()
      };
    },

    setujuiDokumen: function (nip, jenis, nomor, nominal) {
      var list = jenis === 'RAB' ? db.rab : db.pa;
      var key = jenis === 'RAB' ? 'noRAB' : 'noPA';
      var doc = list.filter(function (x) { return x[key] === nomor && !x.status; })[0];
      if (!doc) return { ok: false, pesan: jenis + ' ' + nomor + ' tidak ada di daftar menunggu.' };
      if (jenis === 'PA' && nominal > doc.usulan) return { ok: false, pesan: 'PA - nominal persetujuan melebihi usulan PA.' };
      doc.status = 'SETUJU';
      doc.disetujui = nominal;
      return { ok: true, pesan: jenis + ' ' + nomor + ' disetujui. Pemohon sudah dikabari lewat WA.', pdf: 'https://drive.google.com/', nominal: nominal };
    },

    tolakDokumen: function (nip, jenis, nomor, alasan) {
      var list = jenis === 'RAB' ? db.rab : db.pa;
      var key = jenis === 'RAB' ? 'noRAB' : 'noPA';
      var doc = list.filter(function (x) { return x[key] === nomor && !x.status; })[0];
      if (!doc) return { ok: false, pesan: jenis + ' ' + nomor + ' tidak ada di daftar menunggu.' };
      if (!String(alasan || '').trim()) return { ok: false, pesan: 'Tulis alasan penolakan.' };
      doc.status = 'TOLAK';
      return { ok: true, pesan: jenis + ' ' + nomor + ' ditolak. Pemohon sudah dikabari lewat WA.' };
    },

    submitRABDetailForm: function (d) {
      var v = validateNIP(d.userInput);
      if (!v.valid) return 'GAGAL: NIP (' + d.userInput + ') tidak valid. Periksa kembali NIP pemohon.';
      if (db.rab.some(function (r) { return r.noRAB === d.noRAB; })) return 'GAGAL: Nomor RAB ' + d.noRAB + ' sudah digunakan. Muat ulang formulir.';
      var prk = db.prk.filter(function (x) { return d.noPRK === x.noPRK || d.noPRK.indexOf(x.noPRK + '_') === 0; })[0];
      if (!prk) return 'GAGAL: PRK yang dipilih tidak cocok dengan data master.';
      var total = d.details.reduce(function (s, x) { return s + Math.round(x.volume * x.hargaSatuan); }, 0);
      db.rab.push({ noRAB: d.noRAB, noPRK: prk.noPRK, uraianPRK: prk.uraianPRK, uraianDetail: d.uraianDetail, nominal: total,
        status: '', disetujui: null, penyetuju: d.asman, by: v.nama, tanggal: d.tanggalRAB });
      db.rabDetail[d.noRAB] = d.details;
      return 'BERHASIL DISIMPAN!\n\n' +
        'Pemohon: ' + v.nama + '\n' + 'No RAB: ' + d.noRAB + '\n' + 'No PRK: ' + prk.noPRK + '\n' +
        'Tanggal RAB: ' + d.tanggalRAB + '\n' + 'Penyetuju: ' + d.asman + '\n' +
        'Jumlah rincian: ' + d.details.length + '\n' + 'Subtotal sebelum pajak: Rp ' + rp(total);
    },

    submitPAWithDetails: function (d) {
      var v = validateNIP(d.userInput);
      if (!v.valid) return 'GAGAL: NIP tidak ditemukan atau tidak valid.';
      var opts = routes.getRABOptionsForPAByNip(d.userInput);
      var rab = opts.rabs.filter(function (r) { return r.noRAB === d.noRAB; })[0];
      if (!rab) return 'GAGAL: RAB bukan milik pemohon, belum disetujui, atau sudah digunakan PA yang disetujui.';
      var total = d.details.reduce(function (s, x) { return s + Math.round(x.volume * x.hargaSatuan); }, 0);
      if (total > rab.rabDisetujui) return 'GAGAL: Usulan PA Rp' + rp(total) + ' melebihi RAB Disetujui Rp' + rp(rab.rabDisetujui) + '.';
      db.pa.push({ noPA: d.noPA, noRAB: d.noRAB, noPRK: rab.noPRK, uraianPRK: rab.uraianPRK, uraianDetail: d.uraianDetail,
        usulan: total, status: '', disetujui: null, penyetuju: d.asman, by: v.nama, tanggal: d.tanggalPA });
      return 'BERHASIL MENGAJUKAN PA!\n\n' +
        'Pemohon: ' + v.nama + '\n' + 'No RAB: ' + d.noRAB + '\n' + 'No PA: ' + d.noPA + '\n' +
        'Tanggal PA: ' + d.tanggalPA + '\n' + 'Penyetuju: ' + d.asman + '\n' +
        'Jumlah rincian: ' + d.details.length + '\n' + 'RAB Disetujui: Rp' + rp(rab.rabDisetujui) + '\n' + 'Usulan PA: Rp' + rp(total);
    },

    submitKontrakForm: function (d) {
      var v = validateNIP(d.userInput);
      if (!v.valid) return 'GAGAL: NIP (' + d.userInput + ') Tidak Valid!';
      if (paUsed(d.noPA)) return 'GAGAL: NO PA ' + d.noPA + ' sudah digunakan untuk Kontrak.\n\n1 PA hanya dapat digunakan untuk 1 Kontrak.';
      var pa = routes.getPAOptionsForKontrakByNip(d.userInput).pas.filter(function (p) { return p.noPA === d.noPA; })[0];
      if (!pa) return 'GAGAL: PA ' + d.noPA + ' tidak ditemukan, belum disetujui, atau bukan milik pemohon.';
      if (d.hargaKontrak > pa.nominal) return 'GAGAL: Harga Kontrak tidak boleh lebih besar dari PA Disetujui.';
      function dmy(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso); return m ? m[3] + '/' + m[2] + '/' + m[1] : iso; }
      db.kontrak.push({ noKontrak: d.noKontrak, noPA: d.noPA, noRAB: pa.noRAB, noPRK: pa.noPRK, uraian: pa.uraianDetail,
        mulai: dmy(d.tanggalKontrak), selesai: dmy(d.berakhirKontrak), harga: d.hargaKontrak, vendor: d.vendor, dibuat: today(), by: v.nama });
      return 'BERHASIL SIMPAN KONTRAK!\n\n' +
        'NO KONTRAK : ' + d.noKontrak + '\nNO RAB : ' + (pa.noRAB || '-') + '\nNO PA : ' + d.noPA +
        '\nPA DISETUJUI : Rp ' + rp(pa.nominal) + '\nHARGA KONTRAK : Rp ' + rp(d.hargaKontrak) +
        '\nVENDOR : ' + d.vendor + '\nOLEH : ' + v.nama;
    }
  };

  // Simpan permintaan terakhir agar bisa diperiksa saat uji.
  window.SEMBALUN_DEMO_LOG = [];

  window.SUPERAPP_DEMO = window.SUPERAPP_DEMO || {};
  window.SUPERAPP_DEMO.sembalun = async function (action, args) {
    window.SEMBALUN_DEMO_LOG.push({ action: action, args: JSON.parse(JSON.stringify(args)) });
    await wait(action.indexOf('submit') === 0 ? 700 : 250);
    var fn = routes[action];
    if (!fn) throw new Error('Aksi "' + action + '" tidak dikenal.');
    return JSON.parse(JSON.stringify(fn.apply(null, args)));
  };
})();
