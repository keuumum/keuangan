# Keuangan

Bagian Keuangan di **Keu & Umum** (`https://keuumum.github.io/keuangan/`).

| Folder | Isi |
|---|---|
| `index.html` | Halaman bagian Keuangan (daftar aplikasi diambil dari `nav.js` di beranda) |
| `sembalun/` | SEMBALUN: pengajuan RAB, PA, dan Kontrak |
| `sembalun/config.js` | URL `/exec` Apps Script spreadsheet ANGGARAN |
| `apps-script/Api.gs` | File yang ditambahkan ke project Apps Script (bukan untuk GitHub Pages) |

## Cara kerja SEMBALUN

```
 keuumum.github.io/keuangan/sembalun   POST JSON   Apps Script (/exec yang SAMA)
 ┌──────────────────────────────┐ ───────────▶ ┌──────────────────────────────────────┐
 │ form RAB, PA, Kontrak,       │ ◀─────────── │ Api.gs → fungsi lama (tidak diubah)  │
 │ Riwayat saya                 │     JSON     │ WA.gs  → webhook Fonnte (approval)   │
 └──────────────────────────────┘              │ onEdit → PDF otomatis, Rekap         │
                                               └──────────────┬───────────────────────┘
                                                              ▼
                                                  Spreadsheet ANGGARAN (monitoring)
```

Yang **tidak berubah**: sheet dan kolom yang diisi, notifikasi WA untuk RAB dan PA, persetujuan
lewat balasan di grup (`RAB - 007 - SETUJU - 99.999.999`) atau langsung di spreadsheet, dan semua
aturan (RAB milik pemohon, 1 RAB untuk 1 PA disetujui, usulan PA ≤ RAB disetujui, 1 PA untuk
1 kontrak, harga kontrak ≤ PA disetujui).

Yang **baru**: NIP cukup sekali per perangkat, tab Riwayat saya (status + PDF), ringkasan sebelum
kirim, peringatan sisa pagu, pengaman server untuk Kontrak, dan hanya aksi di `Api.gs` yang bisa
dipanggil dari luar.

## Langkah 1: Apps Script (sekitar 5 menit)

Buka project Apps Script yang terhubung ke spreadsheet ANGGARAN.

1. **Tambah file** `Api.gs` (klik + → Skrip, beri nama `Api`), tempel isi `apps-script/Api.gs`.
2. **Ganti nama 2 fungsi lama** (Ctrl+F di editor):
   - di file Code: `function doGet() {` → `function sembalunDoGetHtml_() {`
   - di file WA/Fonnte: `function doPost(e) {` → `function waWebhookDoPost_(e) {`

   Hanya nama fungsi yang diganti, isinya biarkan.
3. **Simpan**, pilih fungsi `ujiApiSEMBALUN` lalu **Jalankan**. Log menampilkan jumlah PRK, satuan, Asman, dan vendor, lalu `API SEMBALUN siap.`
4. **Deploy → Kelola deployment → pilih deployment yang sedang dipakai → ikon pensil (Edit)
   → Versi: Versi baru → Deploy.**
   - Jangan buat "Deployment baru", supaya URL `/exec` dan webhook Fonnte tidak berubah.
   - Pastikan *Jalankan sebagai: Saya* dan *Yang memiliki akses: Siapa saja*.
5. Tes di browser: buka `URL_EXEC?action=ping`. Hasilnya harus JSON seperti
   `{"ok":true,"data":{"app":"SEMBALUN",...}}`.

## Langkah 2: GitHub Pages

Lihat PANDUAN.md di zip. Ringkasnya: repo ini (`keuangan`) → Settings → Pages → `main` / root.
SEMBALUN terbuka di `https://keuumum.github.io/keuangan/sembalun/`
(mode demo: tambahkan `?demo=1`, NIP contoh `12345`).

Gaya, klien API, dan navigasi diambil dari repo `keuumum.github.io` (`/assets/...`), jadi repo itu
harus sudah aktif.

## Keamanan

- **Jangan upload file `.gs` lain ke repo publik.** File WA berisi token Fonnte dan secret webhook,
  dan Code.gs berisi ID spreadsheet Dapeg. Semua itu tetap di Apps Script. `Api.gs` aman karena
  tidak berisi rahasia.
- URL `/exec` di `config.js` memang terlihat publik. Yang bisa dipanggil hanya aksi di `Api.gs`.
- Setelah semua pengguna pindah ke GitHub, halaman `/exec` lama sebaiknya dipensiunkan. Halaman lama
  memakai `google.script.run`, yang bisa memanggil **semua** fungsi publik di project (termasuk
  fungsi proteksi). Ganti isi `sembalunDoGetHtml_()` dengan:

  ```js
  function sembalunDoGetHtml_() {
    return HtmlService.createHtmlOutput(
      '<p>SEMBALUN sudah pindah. Buka ' +
      '<a target="_top" href="https://keuumum.github.io/keuangan/sembalun/">SEMBALUN baru</a>.</p>'
    ).setTitle('SEMBALUN');
  }
  ```

## Catatan dari pembacaan kode lama

- Sheet **Rekap** hanya dihitung ulang oleh trigger `rekapOnEdit`, yang tidak terpicu saat data
  ditulis oleh skrip (persetujuan lewat WA, submit Kontrak). Ringkasan PRK bisa tertinggal sampai ada
  edit manual. Jika ingin selalu segar, tambahkan trigger waktu untuk `updateRekap` (misalnya tiap
  10 menit) di menu Pemicu Apps Script.
- Ada fungsi bernama sama di dua file: `buatPDFRABBarisAktifSekarang` (Code dan RAB_PDF_Detail) dan
  `waNotifyNewPA_` (dua kali di file WA). Apps Script memakai yang terakhir dimuat. Tidak merusak,
  tetapi sebaiknya salah satunya dihapus agar tidak membingungkan.

