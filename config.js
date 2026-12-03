/*
 * KONFIGURASI SEMBALUN
 *
 * apiUrl = URL /exec Web App Apps Script spreadsheet ANGGARAN.
 * URL ini memang terlihat publik; yang bisa dipanggil hanya aksi di Api.gs.
 * JANGAN taruh token Fonnte atau rahasia lain di repo ini.
 */
window.SUPERAPP_CONFIG = window.SUPERAPP_CONFIG || { modules: {} };
window.SUPERAPP_CONFIG.modules = window.SUPERAPP_CONFIG.modules || {};
window.SUPERAPP_CONFIG.modules.sembalun = {
  judul: 'SEMBALUN',
  kepanjangan: 'Sistem Elektronik Manajemen Belanja, Anggaran, Layanan, Usulan & Nota',
  apiUrl: 'https://script.google.com/macros/s/AKfycbwXUOju1p5sM6vBxn1PH8pGxN9gCyQYa4ZyDgI6Vz0PRy654JnjhWouHkUROcATGf_uVQ/exec'
};
