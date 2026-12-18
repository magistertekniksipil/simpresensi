/* =====================================================================
 * SIMPRESENSI — frontend (vanilla JS, tanpa build)
 * Magister Teknik Sipil, Universitas Janabadra
 * ===================================================================== */
(function () {
  'use strict';

  var CFG = window.SIMPRESENSI_CONFIG || {};
  var S = {
    token: localStorage.getItem('simpresensi_token') || '',
    user: safeJSON(localStorage.getItem('simpresensi_user')),
    meta: null, poll: null, rekapP: null
  };
  var app = document.getElementById('app');

  // ------------------------------------------------------------ helpers
  function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function $(s, el) { return (el || document).querySelector(s); }
  function $$(s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  function fmt(iso) {
    if (!iso) return '-';
    var d = new Date(iso); if (isNaN(d)) return esc(iso);
    return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function jam(iso) { if (!iso) return ''; var d = new Date(iso); return isNaN(d) ? '' : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); }
  function tgl(ymd, panjang) {
    if (!ymd) return '-';
    var d = new Date(ymd + 'T00:00:00Z'); if (isNaN(d)) return esc(ymd);
    return (panjang ? HARI[d.getUTCDay()] + ', ' : '') + d.getUTCDate() + ' ' + BULAN[d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  }
  function wibNow() { return new Date(Date.now() + 7 * 3600000); }
  function todayYmd() { return wibNow().toISOString().slice(0, 10); }
  function go(h) { if (location.hash === h) router(); else location.hash = h; }
  function opt(list, val, ph) {
    return (ph !== undefined ? '<option value="">' + esc(ph) + '</option>' : '') + list.map(function (x) {
      var v = typeof x === 'object' ? x.v : x, l = typeof x === 'object' ? x.l : x;
      return '<option value="' + esc(v) + '"' + (String(v) === String(val === undefined || val === null ? '' : val) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  }
  function toast(msg, type) {
    var t = $('#toast');
    t.textContent = msg; t.className = 'toast show ' + (type || '');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.className = 'toast'; }, type === 'err' ? 6000 : 3200);
  }
  function busy(btn, fn) {
    if (btn && btn.disabled) return Promise.resolve();
    var html = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ' + (btn.dataset.busy || 'Memproses…'); }
    return Promise.resolve().then(fn).catch(function (e) { toast(e.message || String(e), 'err'); })
      .then(function () { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = html; } });
  }
  function formData(form) {
    var o = {};
    $$('input,select,textarea', form).forEach(function (el) {
      if (!el.name) return;
      if (el.type === 'checkbox') { if (el.dataset.multi) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); } else o[el.name] = el.checked; }
      else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; }
      else o[el.name] = el.value;
    });
    return o;
  }
  function pct(v) { return v === null || v === undefined ? '–' : String(v).replace('.', ',') + '%'; }
  function pctClass(v, min) { return v === null || v === undefined ? '' : v >= (min || 75) ? 'good' : v >= (min || 75) - 15 ? 'mid' : 'low'; }
  function bar(v, min) {
    var w = v === null || v === undefined ? 0 : Math.max(0, Math.min(100, v));
    return '<div class="pbar ' + pctClass(v, min) + '"><span style="width:' + w + '%"></span></div>';
  }

  // ------------------------------------------------------------ API
  function api(action, data) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('GANTI_DENGAN') >= 0)
      return Promise.reject(new Error('API_URL belum diatur. Buka config.js dan isi dengan URL Web App Apps Script SIMPRESENSI.'));
    return fetch(CFG.API_URL, {
      method: 'POST',
      body: JSON.stringify({ action: action, data: data || {}, token: S.token })
    }).catch(function () {
      throw new Error('Tidak dapat terhubung ke server. Periksa koneksi internet atau URL API.');
    }).then(function (res) {
      return res.json().catch(function () {
        throw new Error('Respons server tidak valid. Pastikan Web App di-deploy dengan akses "Siapa saja".');
      });
    }).then(function (j) {
      if (!j.ok) {
        if (j.code === 'AUTH' && action !== 'login') { clearSession(); setTimeout(function () { go('#/login'); }, 0); }
        throw new Error(j.error || 'Terjadi kesalahan.');
      }
      return j.data;
    });
  }
  function saveSession(token, user) {
    S.token = token; S.user = user;
    localStorage.setItem('simpresensi_token', token);
    localStorage.setItem('simpresensi_user', JSON.stringify(user));
  }
  function clearSession() {
    S.token = ''; S.user = null;
    localStorage.removeItem('simpresensi_token'); localStorage.removeItem('simpresensi_user');
  }

  // ------------------------------------------------------------ data
  function M() { return S.meta; }
  function role() { return S.user ? S.user.role : ''; }
  function isAdmin() { return role() === 'admin'; }
  function isDosen() { return role() === 'dosen'; }
  function isMhs() { return role() === 'mahasiswa'; }
  function isStaf() { return ['admin', 'dosen', 'pimpinan'].indexOf(role()) >= 0; }
  function namaKons(k) { if (k === 'MST') return 'MK bersama'; var x = M().konsentrasi.filter(function (c) { return c.k === k; })[0]; return x ? x.nama : k; }
  function kChip(k) { return '<span class="chip nodot k-' + esc(k) + '">' + esc(namaKons(k)) + '</span>'; }
  function dosenBy(un) { return M().dosen.filter(function (d) { return d.username === un; })[0] || null; }
  function dn(un) { var d = dosenBy(un); return d ? d.nama : un; }
  function mkBy(k) { return M().mk.filter(function (m) { return m.kunci === k; })[0] || null; }
  function slotTxt(s) { return s ? s.hari + ', ' + s.mulai + '–' + s.selesai : '-'; }
  function pid(p) { return p[0] + '-' + p[1]; }
  function plabel(p) { if (typeof p === 'string') p = p.split('-').map(Number); return (p[1] === 1 ? 'Gasal ' : 'Genap ') + p[0] + '/' + (p[0] + 1); }
  function nxt(p) { return p[1] === 1 ? [p[0], 2] : [p[0] + 1, 1]; }
  function prv(p) { return p[1] === 2 ? [p[0], 1] : [p[0] - 1, 2]; }
  function perList() { var out = [], p = prv(prv(prv(String(M().periodeTanggal).split('-').map(Number)))); for (var i = 0; i < 6; i++) { out.push({ v: pid(p), l: plabel(p) }); p = nxt(p); } return out; }
  function stChip(st, extra) { return '<span class="ps ps-' + esc(st || 'A') + '" title="' + esc(M().status[st || 'A']) + (extra ? ' · ' + esc(extra) : '') + '">' + esc(st || 'A') + '</span>'; }
  function pengampuTxt(k) {
    if (!k.koordinator) return '<span class="low-t small"><b>Belum diplot</b> di SIMJADWAL</span>';
    return '<b>' + esc(dn(k.koordinator)) + '</b>' + (k.tim && k.tim.length ? '<div class="small muted">' + k.tim.map(dn).map(esc).join(' · ') + '</div>' : '') +
      (k.sumberPengampu === 'kurikulum' ? '<div class="small mid-t">tim kurikulum · belum diplot di SIMJADWAL</div>' : '');
  }
  /** Pilihan dosen pengajar: tim pengampu; admin juga dapat memilih dosen lain (pengganti). */
  function pengajarField(pengampu, sumber, checked, defaultKoord) {
    var me = isDosen() ? S.user.username : '';
    var box = function (un, on) {
      var self = un === me;
      return '<label><input type="checkbox" name="pengajar" data-multi="1" value="' + esc(un) + '"' + (on || self ? ' checked' : '') + (self ? ' disabled' : '') + '> ' + esc(dn(un)) + (self ? ' (Anda)' : '') + '</label>';
    };
    var cek = function (un) { return checked ? checked.indexOf(un) >= 0 : (!isDosen() && un === defaultKoord); };
    var html = '<div class="field"><label class="f">Dosen yang mengajar</label>';
    if (sumber === 'kurikulum') html += '<div class="small mid-t" style="margin-bottom:6px">MK ini belum diplot di SIMJADWAL; daftar diambil dari tim dosen kurikulum.</div>';
    if (pengampu.length) html += '<div class="checks">' + pengampu.map(function (un) { return box(un, cek(un)); }).join('') + '</div>';
    if (isAdmin()) {
      var lain = M().dosen.map(function (d) { return d.username; }).filter(function (un) { return pengampu.indexOf(un) < 0; });
      var adaLain = lain.some(function (un) { return checked && checked.indexOf(un) >= 0; });
      if (!pengampu.length) html += '<div class="alert warn small" style="margin-bottom:8px">MK ini belum diplot dosen di SIMJADWAL dan tidak punya tim kurikulum. Pilih dosen dari daftar di bawah, lalu lengkapi plotting di SIMJADWAL.</div>';
      if (lain.length) html += '<details class="lain"' + (!pengampu.length || adaLain ? ' open' : '') + '><summary>' + (pengampu.length ? 'Dosen lain / pengganti (' + lain.length + ')' : 'Semua dosen (' + lain.length + ')') + '</summary>' +
        '<div class="checks scroll">' + lain.map(function (un) { return box(un, checked && checked.indexOf(un) >= 0); }).join('') + '</div></details>';
    } else if (!pengampu.length) html += '<div class="alert warn small">MK ini belum diplot dosen di SIMJADWAL. Hubungi admin prodi.</div>';
    return html + '</div>';
  }
  function jendela(slot) {
    // apakah sekarang di dalam jendela jadwal (sama dengan aturan server)
    if (!slot) return false;
    var d = wibNow(), mnt = d.getUTCHours() * 60 + d.getUTCMinutes(), set = M().pengaturan;
    var jm = function (s) { var p = String(s).split('.'); return Number(p[0]) * 60 + Number(p[1] || 0); };
    return HARI[d.getUTCDay()] === slot.hari && mnt >= jm(slot.mulai) - Number(set.buka_menit) && mnt <= jm(slot.selesai) + 60;
  }

  // ------------------------------------------------------------ router
  var ROUTES = [
    { re: /^#\/login$/, view: viewLogin, pub: true },
    { re: /^#\/daftar$/, view: viewDaftar, pub: true },
    { re: /^#\/plotting(?:\/([^/?]+))?$/, view: viewPlotting, role: ['admin'] },
    { re: /^(#\/?)?$/, view: viewBeranda },
    { re: /^#\/hadir(?:\/([A-Za-z0-9]+))?$/, view: viewHadir, role: ['mahasiswa'] },
    { re: /^#\/kelas\/([^/?]+)(?:\?p=(\d{4}-[12]))?$/, view: viewKelas },
    { re: /^#\/sesi\/([A-Za-z0-9]+)$/, view: viewSesi, role: ['dosen', 'admin', 'pimpinan'] },
    { re: /^#\/rekap$/, view: viewRekap, role: ['dosen', 'admin', 'pimpinan'] },
    { re: /^#\/laporan(?:\?(.*))?$/, view: viewLaporan, role: ['admin', 'pimpinan'] },
    { re: /^#\/rps(?:\/([^/]+))?$/, view: viewRps },
    { re: /^#\/pengaturan$/, view: viewPengaturan, role: ['admin'] },
    { re: /^#\/akun$/, view: viewAkun }
  ];

  // ------------------------------------------------------------ panduan penggunaan sistem
  // Halaman Masuk: tombol panduan. Setelah masuk: item "Panduan ↗" di menu atas (langsung ke bagian sesuai peran).
  var LINK_PANDUAN = CFG.PANDUAN_URL || 'panduan-simpresensi.html';
  function linkPanduan() {
    if (LINK_PANDUAN.indexOf('#') >= 0) return LINK_PANDUAN;
    return LINK_PANDUAN + ({ mahasiswa: '#mahasiswa', dosen: '#dosen' }[role()] || '');
  }

  function router() {
    var h = location.hash || '#/';
    var r = null, m = null;
    for (var i = 0; i < ROUTES.length; i++) { m = h.match(ROUTES[i].re); if (m) { r = ROUTES[i]; break; } }
    if (!r) { go('#/'); return; }
    if (!r.pub && !S.token) {
      var kh = h.match(/^#\/hadir\/([A-Za-z0-9]+)$/); if (kh) sessionStorage.setItem('simpresensi_kode', kh[1]);
      go('#/login'); return;
    }
    if (r.pub && S.token) { go('#/'); return; }
    if (r.role && r.role.indexOf(role()) < 0) { go('#/'); return; }
    clearInterval(S.poll); S.poll = null;
    app.onclick = null; app.onchange = null; app.onsubmit = null; app.oninput = null;
    renderTopbar(h);
    app.innerHTML = '<div class="loading-page"><div class="spinner"></div></div>';
    window.scrollTo(0, 0);
    loadMeta().then(function () { return r.view.apply(null, m.slice(1)); }).catch(function (e) {
      app.innerHTML = '<div class="card pad" style="max-width:640px;margin:40px auto"><h3>Gagal memuat</h3><p class="muted">' + esc(e.message) +
        '</p><button class="btn primary" onclick="location.reload()">Muat ulang</button></div>';
    });
  }
  function loadMeta(paksa) {
    if (S.meta && !paksa) return Promise.resolve(S.meta);
    var cached = safeJSON(sessionStorage.getItem('simpresensi_meta'));
    return api('meta').then(function (m) { S.meta = m; sessionStorage.setItem('simpresensi_meta', JSON.stringify(m)); return m; })
      .catch(function (e) { if (cached) { S.meta = cached; return cached; } throw e; });
  }

  function renderTopbar(h) {
    var bar = $('#topbar');
    if (h.indexOf('#/login') === 0 || !S.user) { bar.hidden = true; return; }
    bar.hidden = false;
    var items = {
      mahasiswa: [['#/', 'Beranda'], ['#/hadir', 'Isi Presensi'], ['#/rps', 'RPS'], ['#/akun', 'Akun']],
      dosen: [['#/', 'Kelas Saya'], ['#/rekap', 'Rekap'], ['#/rps', 'RPS'], ['#/akun', 'Akun']],
      admin: [['#/', 'Dasbor'], ['#/plotting', 'Plotting Mahasiswa'], ['#/rekap', 'Rekap'], ['#/laporan', 'Laporan'], ['#/rps', 'RPS'], ['#/pengaturan', 'Pengaturan'], ['#/akun', 'Akun']],
      pimpinan: [['#/', 'Dasbor'], ['#/rekap', 'Rekap'], ['#/laporan', 'Laporan'], ['#/rps', 'RPS'], ['#/akun', 'Akun']]
    }[role()] || [['#/', 'Beranda']];
    $('#nav').innerHTML = items.map(function (x) {
      var on = (x[0] === '#/' && (h === '#/' || h === '' || h === '#' || h.indexOf('#/kelas') === 0 || h.indexOf('#/sesi') === 0)) || (x[0] !== '#/' && h.indexOf(x[0]) === 0);
      return '<a href="' + x[0] + '" class="' + (on ? 'on' : '') + '">' + esc(x[1]) + '</a>';
    }).join('') + (LINK_PANDUAN ? '<a href="' + esc(linkPanduan()) + '" target="_blank" rel="noopener" class="nav-guide" title="Panduan penggunaan SIMPRESENSI (tab baru)">Panduan <span aria-hidden="true">↗</span></a>' : '');
    var peran = { admin: 'Admin Prodi', dosen: 'Dosen', pimpinan: 'Pimpinan', mahasiswa: 'Mahasiswa' }[role()] || role();
    $('#who').innerHTML = '<div class="name"><b>' + esc(S.user.nama) + '</b><small>' + esc(peran) + ' · ' + esc(S.user.username) + '</small></div><button id="btnLogout">Keluar</button>';
    $('#btnLogout').onclick = function () { api('logout').catch(function () { }); clearSession(); toast('Anda telah keluar.'); go('#/login'); };
  }

  // ------------------------------------------------------------ login
  function viewLogin() {
    app.innerHTML = '<div class="auth-wrap"><div class="auth-hero">' +
      '<span class="eyebrow">MAGISTER TEKNIK SIPIL · FT UNIVERSITAS JANABADRA</span>' +
      '<h1>Presensi kuliah, <span>tepat jadwal dan sesuai RPS.</span></h1>' +
      '<p>Dosen membuka sesi pada jam kuliah di SIMJADWAL, materi terisi dari RPS pertemuan itu, lalu mahasiswa presensi dengan kode atau QR. Prodi dan pimpinan memantau keaktifan dosen dan mahasiswa secara langsung.</p>' +
      '<div class="flow"><div>Jadwal</div><div>Buka Sesi + RPS</div><div>Kode / QR</div><div>Rekap</div></div>' +
      (LINK_PANDUAN ? '<a class="guide-btn" href="' + esc(LINK_PANDUAN) + '" target="_blank" rel="noopener"><span class="gi" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8 7.5h8M8 11h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>' +
        '<span><b>Panduan penggunaan SIMPRESENSI</b><small>Cara masuk, presensi, membuka sesi kuliah, dan rekap untuk mahasiswa &amp; dosen</small></span><span class="ga" aria-hidden="true">↗</span></a>' : '') +
      '</div><div class="card auth-card">' +
      '<h2>Masuk</h2><p class="sub">Gunakan akun SIMTESIS Anda: username dan password yang sama.</p>' +
      '<form id="fLogin"><div class="field"><label class="f" for="lu">Username / NIM / Email</label><input type="text" id="lu" autocomplete="username" required></div>' +
      '<div class="field"><label class="f" for="lp">Password</label><input type="password" id="lp" autocomplete="current-password" required></div>' +
      '<button class="btn primary block" type="submit" data-busy="Masuk…">Masuk</button></form>' +
      (sessionStorage.getItem('simpresensi_kode') ? '<div class="alert info" style="margin-top:14px">Login dulu, presensi dengan kode <b>' + esc(sessionStorage.getItem('simpresensi_kode')) + '</b> akan langsung dikirim.</div>' : '') +
      '<p class="small muted" style="margin-top:18px">Mahasiswa baru? <a href="#/daftar"><b>Daftar akun</b></a>. Akun ini sama dengan akun SIMTESIS dan berlaku di semua SIM prodi.<br>Akun dosen dibuatkan admin prodi. Lupa password? Hubungi admin prodi.</p></div></div>';
    $('#lu').focus();
    $('#fLogin').onsubmit = function (e) {
      e.preventDefault();
      busy(e.submitter || $('#fLogin button'), function () {
        return api('login', { username: $('#lu').value, password: $('#lp').value }).then(function (r) {
          saveSession(r.token, r.user); toast('Selamat datang, ' + r.user.nama, 'ok');
          var k = sessionStorage.getItem('simpresensi_kode');
          if (k && r.user.role === 'mahasiswa') go('#/hadir/' + k); else { sessionStorage.removeItem('simpresensi_kode'); go('#/'); }
        });
      });
    };
  }

  // ------------------------------------------------------------ BERANDA
  function viewBeranda() {
    return api('beranda').then(function (B) {
      if (isMhs()) return berandaMhs(B);
      if (isDosen()) return berandaDosen(B);
      return berandaPimpinan(B);
    });
  }
  function periodeHead(B, judul, sub) {
    return '<div class="page-head"><div><div class="kicker">' + esc(plabel(B.periode)) + ' · ' + esc(tgl(B.hariIni, true)) + '</div><h1>' + judul + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>';
  }
  function progresKelas(k) {
    var basis = k.seharusnya === null ? k.target : k.seharusnya;
    return '<div class="prog"><div class="row between small"><span><b>' + k.terlaksana + '</b> / ' + k.target + ' pertemuan</span>' +
      (k.tertinggal ? '<span class="chip nodot lag">tertinggal ' + k.tertinggal + '</span>' : k.seharusnya !== null ? '<span class="chip nodot s-SELESAI">sesuai jadwal</span>' : '') + '</div>' +
      '<div class="pbar stack2"><span class="ghost" style="width:' + Math.min(100, basis / k.target * 100) + '%"></span><span style="width:' + Math.min(100, k.terlaksana / k.target * 100) + '%"></span></div></div>';
  }

  // ---- dosen
  function berandaDosen(B) {
    var hariIni = B.kelas.filter(function (k) { return k.hariIni || k.buka; });
    var html = periodeHead(B, 'Kelas saya', 'Mata kuliah yang Anda ampu menurut plotting SIMJADWAL.') + '</div>';
    if (!B.kelas.length) {
      html += '<section class="card"><div class="empty">Anda belum diplot sebagai pengampu mata kuliah pada ' + esc(plabel(B.periode)) + '.<br>Plotting dosen diatur admin prodi di SIMJADWAL.</div></section>';
      app.innerHTML = html; return;
    }
    if (hariIni.length) {
      html += '<div class="section-title">Hari ini (' + esc(B.hari) + ')</div><div class="today-grid">' + hariIni.map(function (k) {
        return '<section class="card today ' + (k.buka ? 'live' : '') + '"><div class="row between"><div><div class="small muted">' + esc(slotTxt(k.slot)) + '</div><h3>' + esc(k.nama) + '</h3></div>' + kChip(k.konsentrasi) + '</div>' +
          (k.buka ? '<div class="live-box"><span class="pulse"></span><div><b>Sesi pertemuan ke-' + k.buka.ke + ' berlangsung</b><div class="small">Kode <b class="mono">' + esc(k.buka.kode || '') + '</b> · berlaku ' + k.buka.sisa_menit + ' menit lagi</div></div><a class="btn primary" href="#/sesi/' + esc(k.buka.id) + '">Buka layar presensi</a></div>'
            : k.berikut ? '<div class="next"><div class="small muted">Pertemuan ke-' + k.berikut + (k.berikutUjian ? ' · <b>Ujian</b>' : '') + ' menurut RPS</div><div class="materi">' + esc(k.berikutMateri || 'RPS pertemuan ini belum diisi') + '</div>' +
              '<button class="btn primary" data-buka="' + esc(k.mk) + '">▶ Mulai kuliah & buat kode</button></div>' : '<div class="alert ok">Semua pertemuan sudah tercatat.</div>') +
          '</section>';
      }).join('') + '</div>';
    }
    html += '<div class="section-title">Semua kelas · ' + esc(plabel(B.periode)) + '</div><div class="kelas-grid">' + B.kelas.map(kartuKelas).join('') + '</div>';
    app.innerHTML = html;
    app.onclick = function (e) {
      var b = e.target.closest('[data-buka]'); if (b) { bukaModal(B.kelas.filter(function (k) { return k.mk === b.dataset.buka; })[0]); }
    };
  }
  function kartuKelas(k) {
    return '<a class="card kelas" href="#/kelas/' + esc(k.mk) + '"><div class="row between"><span class="small muted">' + esc(slotTxt(k.slot)) + '</span>' + (k.buka ? '<span class="chip live-chip">Berlangsung</span>' : kChip(k.konsentrasi)) + '</div>' +
      '<h3>' + esc(k.nama) + '</h3><div class="small muted">' + esc(k.kode) + ' · ' + k.sks + ' SKS · ' + k.jumlahPeserta + ' mahasiswa</div>' +
      progresKelas(k) +
      '<div class="row between small" style="margin-top:8px"><span>Sesuai RPS <b>' + k.sesuaiRps + '/' + k.terlaksana + '</b></span><span>Rata-rata hadir <b>' + pct(k.rataHadir) + '</b></span></div></a>';
  }

  // ---- mahasiswa
  function berandaMhs(B) {
    var buka = B.kelas.filter(function (k) { return k.buka; });
    var html = periodeHead(B, 'Halo, ' + esc(S.user.nama.split(' ')[0]), 'Kehadiran minimal ' + B.minHadir + '% untuk setiap mata kuliah.') + '</div>' +
      '<section class="card pad hadir-cta"><div><h3>Isi presensi</h3><p class="muted small">Masukkan kode 6 karakter yang ditampilkan dosen, atau pindai QR di kelas.</p></div>' +
      '<form id="fKode" class="kode-form"><input name="kode" class="kode-in" maxlength="6" autocomplete="off" autocapitalize="characters" placeholder="KODE" required><button class="btn primary" data-busy="Mengirim…">Hadir</button></form></section>';
    if (buka.length) {
      html += '<div class="section-title">Sesi kuliah yang sedang berlangsung</div>' + buka.map(function (k) {
        var st = k.buka.saya;
        return '<section class="card pad row between live-row"><div><span class="pulse"></span> <b>' + esc(k.nama) + '</b> · pertemuan ke-' + k.buka.ke + '<div class="small muted">' + esc(k.buka.materi) + '</div></div>' +
          (st ? stChip(st) + ' <span class="small muted">sudah tercatat</span>' : '<button class="btn sm" data-izin="' + esc(k.buka.id) + '" data-mk="' + esc(k.mk) + '">Ajukan izin/sakit</button>') + '</section>';
      }).join('');
    }
    html += '<div class="section-title">Mata kuliah · ' + esc(plabel(B.periode)) + '</div>';
    if (!B.kelas.length) html += '<section class="card"><div class="empty">Anda belum diplot pada kelas mana pun pada periode ini. Kelas muncul setelah admin prodi memplot Anda sebagai peserta mata kuliah; bila ada yang kurang, hubungi admin prodi.</div></section>';
    else html += '<div class="kelas-grid">' + B.kelas.map(function (k) {
      var s = k.saya || { H: 0, I: 0, S: 0, A: 0, persen: null };
      return '<a class="card kelas" href="#/kelas/' + esc(k.mk) + '"><div class="row between"><span class="small muted">' + esc(slotTxt(k.slot)) + '</span>' + kChip(k.konsentrasi) + '</div>' +
        '<h3>' + esc(k.nama) + '</h3><div class="small muted">' + esc(dn(k.koordinator)) + '</div>' +
        '<div class="row between" style="margin-top:12px"><span class="big-pct ' + pctClass(s.persen, B.minHadir) + '">' + pct(s.persen) + '</span><span class="small muted">' + k.terlaksana + ' pertemuan berlangsung</span></div>' + bar(s.persen, B.minHadir) +
        '<div class="hisa">' + ['H', 'I', 'S', 'A'].map(function (x) { return '<span>' + stChip(x) + ' ' + s[x] + '</span>'; }).join('') + '</div></a>';
    }).join('') + '</div>';
    app.innerHTML = html;
    $('#fKode').onsubmit = function (e) { e.preventDefault(); kirimKode($('#fKode [name=kode]').value, $('#fKode button')); };
    app.onclick = function (e) { var b = e.target.closest('[data-izin]'); if (b) { e.preventDefault(); izinModal(b.dataset.izin, function () { viewBeranda(); }); } };
  }
  function kirimKode(kode, btn) {
    return busy(btn, function () {
      return api('hadir', { kode: kode }).then(function (r) {
        sessionStorage.removeItem('simpresensi_kode');
        modal('<div class="sukses"><div class="ok-icon">✓</div><h3>' + (r.sudah ? 'Anda sudah tercatat hadir' : 'Presensi tercatat') + '</h3>' +
          '<p><b>' + esc(r.nama) + '</b><br>Pertemuan ke-' + r.ke + ' · ' + esc(tgl(r.tanggal, true)) + '<br><span class="small muted">' + esc(fmt(r.waktu)) + '</span></p>' +
          (r.terlambat ? '<div class="alert warn">Presensi Anda tercatat terlambat.</div>' : '') +
          '<div class="materi" style="text-align:left">' + esc(r.materi) + '</div>' +
          '<form><button class="btn primary block" type="submit">Selesai</button></form></div>', function () { go('#/'); return Promise.resolve(); });
      });
    });
  }
  function izinModal(id, after) {
    modal('<h3>Ajukan izin atau sakit</h3><p class="small muted">Pengajuan tercatat langsung dan dapat ditinjau dosen pengampu. Batas pengajuan ' + esc(M().pengaturan.izin_hari) + ' hari setelah pertemuan.</p>' +
      '<form><div class="field"><label class="f">Jenis</label><div class="seg radio"><label><input type="radio" name="status" value="I" checked> Izin</label><label><input type="radio" name="status" value="S"> Sakit</label></div></div>' +
      '<div class="field"><label class="f">Keterangan</label><textarea name="keterangan" rows="3" required placeholder="mis. dinas luar kota sesuai surat tugas"></textarea></div>' +
      '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Mengirim…">Kirim</button></div></form>',
      function (d) { d.id = id; return api('ajukanIzin', d).then(function () { toast('Pengajuan terkirim.', 'ok'); if (after) after(); }); });
  }

  // ---- admin & pimpinan
  function berandaPimpinan(B) {
    var R = B.ringkas, set = M().pengaturan, adaMulai = !!set['mulai_' + B.periode];
    var html = periodeHead(B, 'Dasbor presensi', 'Keaktifan dosen dan mahasiswa pada periode aktif.') +
      '<div class="row"><a class="btn" href="#/rekap">Rekap lengkap →</a></div></div>' +
      (isAdmin() && B.kelas.some(function (k) { return !k.jumlahPeserta; }) ? '<div class="alert warn" style="margin-bottom:16px"><b>' + B.kelas.filter(function (k) { return !k.jumlahPeserta; }).length + ' kelas belum diplot mahasiswa</b>, sehingga mahasiswa belum bisa presensi di kelas itu. <a href="#/plotting"><b>Buka Plotting Mahasiswa</b></a>.</div>' : '') +
      (isAdmin() && !adaMulai ? '<div class="alert warn" style="margin-bottom:16px">Tanggal mulai kuliah ' + esc(plabel(B.periode)) + ' belum diisi, sehingga sistem belum bisa menghitung pertemuan yang <i>seharusnya</i> sudah berlangsung. <a href="#/pengaturan"><b>Isi di Pengaturan</b></a>.</div>' : '') +
      '<div class="stats">' +
      stat(R.persenTerlaksana === null ? '–' : pct(R.persenTerlaksana), 'Keterlaksanaan perkuliahan', R.pertemuan + ' dari ' + (R.seharusnya === null ? R.target + ' (target)' : R.seharusnya + ' yang seharusnya'), true) +
      stat(pct(R.persenRps), 'Materi sesuai RPS', 'dari ' + R.pertemuan + ' pertemuan') +
      stat(pct(R.rataHadir), 'Rata-rata kehadiran mahasiswa', R.mahasiswa + ' mahasiswa') +
      stat(R.mhsKurang, 'Mahasiswa di bawah ' + B.minHadir + '%', 'pada minimal satu MK') +
      stat(R.dosenTertinggal + ' / ' + R.dosen, 'Dosen tertinggal jadwal', 'pengampu dengan kelas tertinggal') +
      stat(R.sesiBuka, 'Sesi berlangsung', 'saat ini') + '</div>';
    var hariIni = B.kelas.filter(function (k) { return k.hariIni || k.buka; });
    if (hariIni.length) {
      html += '<div class="section-title">Kuliah hari ini (' + esc(B.hari) + ')</div><section class="card table-wrap"><table class="t compact"><thead><tr><th>Jam</th><th>Mata kuliah</th><th>Pengampu</th><th>Status</th>' + (isAdmin() ? '<th></th>' : '') + '</tr></thead><tbody>' +
        hariIni.map(function (k) {
          return '<tr><td>' + esc(k.slot.mulai + '–' + k.slot.selesai) + '</td><td><b>' + esc(k.nama) + '</b><div class="small muted">pertemuan berikut: ' + (k.berikut || '-') + '</div></td><td>' + pengampuTxt(k) + '</td>' +
            '<td>' + (k.buka ? '<span class="chip live-chip">Berlangsung · P' + k.buka.ke + '</span>' : k.terakhir === B.hariIni ? '<span class="chip s-SELESAI">Selesai</span>' : '<span class="chip s-BELUM">Belum dibuka</span>') + '</td>' +
            (isAdmin() ? '<td>' + (k.buka ? '<a class="btn sm" href="#/sesi/' + esc(k.buka.id) + '">Lihat</a>' : '<button class="btn sm" data-buka="' + esc(k.mk) + '">Buka atas nama dosen</button>') + '</td>' : '') + '</tr>';
        }).join('') + '</tbody></table></section>';
    }
    html += '<div class="grid2 gap-lg"><div><div class="section-title">Dosen dengan kelas tertinggal</div><section class="card">' +
      (B.dosenTertinggal.length ? '<table class="t compact"><tbody>' + B.dosenTertinggal.map(function (d) {
        return '<tr><td><b>' + esc(d.nama) + '</b><div class="small muted">' + d.mk.map(esc).join(' · ') + '</div></td><td class="num"><span class="chip nodot lag">−' + d.tertinggal + '</span></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">' + (adaMulai ? 'Semua kelas sesuai jadwal.' : 'Perlu tanggal mulai kuliah.') + '</div>') + '</section></div>' +
      '<div><div class="section-title">Mahasiswa di bawah ' + B.minHadir + '%</div><section class="card">' +
      (B.mhsKurang.length ? '<table class="t compact"><tbody>' + B.mhsKurang.map(function (m) {
        return '<tr><td><b>' + esc(m.nama) + '</b><div class="small muted">' + esc(m.username) + ' · kurang di: ' + m.kurang.map(esc).join(', ') + '</div></td><td class="nowrap" style="text-align:right"><span class="chip nodot lag">' + m.kurang.length + ' MK</span><div class="small muted">total ' + pct(m.persen) + '</div></td></tr>';
      }).join('') + '</tbody></table>' : '<div class="empty">Tidak ada.</div>') + '</section></div></div>';
    html += '<div class="section-title">Semua kelas</div><div class="kelas-grid">' + B.kelas.map(kartuKelas).join('') + '</div>';
    app.innerHTML = html;
    app.onclick = function (e) { var b = e.target.closest('[data-buka]'); if (b) bukaModal(B.kelas.filter(function (k) { return k.mk === b.dataset.buka; })[0]); };
  }
  function bisaIzin(ymd) { return (new Date(todayYmd() + 'T00:00:00Z') - new Date(ymd + 'T00:00:00Z')) / 86400000 <= Number(M().pengaturan.izin_hari); }
  function stat(v, l, sub, hl) { return '<div class="card stat' + (hl ? ' hl' : '') + '"><div class="v">' + esc(v) + '</div><div class="l">' + esc(l) + '</div>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>'; }

  // ------------------------------------------------------------ MULAI KULIAH (modal)
  /** k: ringkasan kelas (dari beranda/kelas). opsi.susulan: input pertemuan lampau. opsi.periode */
  function bukaModal(k, opsi) {
    opsi = opsi || {};
    return api('kelas', { mk: k.mk, periode: opsi.periode }).then(function (K) {
      var dipakai = {}; K.pertemuan.forEach(function (p) { dipakai[p.ke] = 1; });
      var keList = []; for (var n = 1; n <= K.ringkas.target + 4; n++) if (!dipakai[n]) keList.push(n);
      if (!keList.length) { toast('Semua nomor pertemuan sudah tercatat.', 'err'); return; }
      var rpsKe = function (n) { return K.rps.filter(function (r) { return r.ke === Number(n); })[0] || null; };
      var pengampu = [K.ringkas.koordinator].concat(K.ringkas.tim).filter(String);
      var susulan = !!opsi.susulan, diJadwal = jendela(K.ringkas.slot);
      var keAwal = opsi.ke && keList.indexOf(opsi.ke) >= 0 ? opsi.ke : keList[0];
      var tglAwal = opsi.tanggal && opsi.tanggal <= todayYmd() ? opsi.tanggal : todayYmd();
      var minTgl = isAdmin() ? '' : new Date(Date.parse(todayYmd() + 'T00:00:00Z') - Number(M().pengaturan.izin_hari) * 86400000).toISOString().slice(0, 10);
      var html = '<h3>' + (susulan ? 'Isi realisasi pertemuan' : 'Mulai kuliah') + '</h3>' +
        '<div class="small muted" style="margin:-8px 0 12px"><b>' + esc(K.ringkas.nama) + '</b> · ' + esc(slotTxt(K.ringkas.slot)) + '</div>' +
        (susulan ? '<div class="alert info small">Untuk pertemuan yang sudah berlangsung tetapi belum dicatat. Tidak ada kode presensi; kehadiran mahasiswa diisi setelah pertemuan disimpan.' +
          (isAdmin() ? ' <b>Admin dapat mengisi tanggal berapa pun</b>; pertemuan ini ditandai <i>dicatat admin</i> pada rekap dosen.' : ' Dosen dapat mengisi pertemuan paling lama ' + esc(M().pengaturan.izin_hari) + ' hari lalu; selebihnya oleh admin prodi.') + '</div>'
          : diJadwal ? '' : '<div class="alert warn small">Sekarang di luar jam jadwal (' + esc(slotTxt(K.ringkas.slot)) + '). Sesi akan dicatat sebagai <b>kuliah pengganti</b> dan alasan wajib diisi.</div>') +
        '<form><div class="grid2"><div class="field"><label class="f">Pertemuan ke</label><select name="ke">' + opt(keList.map(function (n) { var r = rpsKe(n); return { v: n, l: n + (r && r.ujian ? ' · Ujian' : '') + (K.rencana[n - 1] ? ' · rencana ' + tgl(K.rencana[n - 1]) : '') }; }), keAwal) + '</select></div>' +
        '<div class="field"><label class="f">Metode</label><select name="metode">' + opt(M().metode, 'Luring') + '</select></div></div>' +
        (susulan ? '<div class="field"><label class="f">Tanggal pertemuan</label><input type="date" name="tanggal" max="' + todayYmd() + '"' + (minTgl ? ' min="' + minTgl + '"' : '') + ' value="' + tglAwal + '" required></div>' : '') +
        '<div class="field"><label class="f">Materi menurut RPS</label><div class="materi" id="mRps"></div></div>' +
        '<div class="field"><div class="seg radio"><label><input type="radio" name="sesuai" value="1" checked> Disampaikan sesuai RPS</label><label><input type="radio" name="sesuai" value="0"> Berbeda dari RPS</label></div></div>' +
        '<div id="beda" hidden><div class="field"><label class="f">Materi yang disampaikan</label><textarea name="materi" rows="3"></textarea></div>' +
        '<div class="field"><label class="f">Alasan perbedaan</label><input name="catatan_materi" placeholder="mis. mendahulukan studi kasus karena kunjungan lapangan"></div></div>' +
        '<div class="field" id="fAlasan"' + (susulan || !diJadwal ? '' : ' hidden') + '><label class="f">Alasan kuliah pengganti ' + (susulan ? '(bila tanggal di luar hari jadwal)' : '') + '</label><input name="alasan" placeholder="mis. Jumat libur nasional, diganti Senin malam"></div>' +
        pengajarField(pengampu, K.ringkas.sumberPengampu, null, K.ringkas.koordinator) +
        '<div class="row" style="justify-content:flex-end"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">' + (susulan ? 'Simpan pertemuan' : '▶ Mulai & buat kode') + '</button></div></form>';
      var m = modal(html, function (d) {
        var data = { periode: K.periode, mk: k.mk, ke: Number(d.ke), metode: d.metode, sesuai_rps: d.sesuai === '1', materi: d.materi, catatan_materi: d.catatan_materi,
          alasan: d.alasan, pengajar: (d.pengajar || []).concat(isDosen() ? [S.user.username] : []), susulan: susulan, tanggal: d.tanggal };
        return api('bukaKelas', data).then(function (P) { toast(susulan ? 'Pertemuan tersimpan.' : 'Sesi dibuka. Tampilkan kode kepada mahasiswa.', 'ok'); go('#/sesi/' + P.pertemuan.id); });
      });
      var upd = function () {
        var f = $('form', m), d = formData(f), r = rpsKe(d.ke);
        $('#mRps').innerHTML = r ? esc(r.materi) + '<div class="small muted" style="margin-top:6px">' + [r.cpmk, r.metode, r.penilaian].filter(String).map(esc).join(' · ') + '</div>' : '<i class="muted">RPS pertemuan ini belum diisi. Pilih "Berbeda dari RPS" dan tuliskan materinya.</i>';
        if (!r && d.sesuai === '1') { $('input[name=sesuai][value="0"]', f).checked = true; d.sesuai = '0'; }
        $('#beda').hidden = d.sesuai === '1';
        if (susulan) $('#fAlasan').hidden = !d.tanggal || HARI[new Date(d.tanggal + 'T00:00:00Z').getUTCDay()] === K.ringkas.slot.hari;
      };
      m.onchange = upd; upd();
    });
  }

  // ------------------------------------------------------------ PRESENSI MAHASISWA
  function viewHadir(kode) {
    return api('beranda').then(function (B) {
      var buka = B.kelas.filter(function (k) { return k.buka; });
      app.innerHTML = '<div class="hadir-page"><section class="card pad"><h1>Isi presensi</h1><p class="muted">Masukkan kode 6 karakter dari dosen.</p>' +
        '<form id="fKode" class="kode-form big"><input name="kode" class="kode-in" maxlength="6" autocomplete="off" autocapitalize="characters" placeholder="KODE" value="' + esc(kode || '') + '" required><button class="btn primary" data-busy="Mengirim…">Hadir</button></form>' +
        '<div class="section-title">Sesi berlangsung di kelas Anda</div>' +
        (buka.length ? buka.map(function (k) {
          return '<div class="live-row row between"><div><span class="pulse"></span> <b>' + esc(k.nama) + '</b> · P' + k.buka.ke + '</div>' + (k.buka.saya ? stChip(k.buka.saya) : '<span class="small muted">menunggu kode</span>') + '</div>';
        }).join('') : '<p class="small muted">Tidak ada sesi kuliah yang sedang dibuka untuk kelas Anda.</p>') + '</section></div>';
      $('#fKode').onsubmit = function (e) { e.preventDefault(); kirimKode($('#fKode [name=kode]').value, $('#fKode button')); };
      if (kode) kirimKode(kode, $('#fKode button'));
      else $('#fKode [name=kode]').focus();
    });
  }

  // ------------------------------------------------------------ DETAIL KELAS
  function viewKelas(mk, periode) {
    return api('kelas', { mk: decodeURIComponent(mk), periode: periode }).then(function (K) {
      var k = K.ringkas, staf = !!K.peserta, min = Number(M().pengaturan.min_hadir);
      var maxKe = Math.max(k.target, K.pertemuan.reduce(function (a, p) { return Math.max(a, p.ke); }, 0));
      var byKe = {}; K.pertemuan.forEach(function (p) { byKe[p.ke] = p; });
      var rpsKe = {}; K.rps.forEach(function (r) { rpsKe[r.ke] = r; });
      var html = '<div class="page-head"><div><div class="kicker"><a href="#/">← ' + (isMhs() ? 'Beranda' : isDosen() ? 'Kelas saya' : 'Dasbor') + '</a> · ' + esc(plabel(K.periode)) + '</div>' +
        '<h1>' + esc(k.nama) + '</h1><p>' + esc(k.kode) + ' · ' + k.sks + ' SKS · ' + esc(slotTxt(k.slot)) + ' · ' + kChip(k.konsentrasi) + '</p></div>' +
        '<div class="row">' + (K.bisaKelola ? (k.buka ? '<a class="btn primary" href="#/sesi/' + esc(k.buka.id) + '">Layar presensi (sesi berlangsung)</a>' : '<button class="btn primary" id="btnBuka">▶ Mulai kuliah</button>') +
          '<button class="btn" id="btnSusulan">Isi realisasi (susulan)</button>' : '') + '</div></div>';
      html += '<div class="stats">' + stat(k.terlaksana + ' / ' + k.target, 'Pertemuan terlaksana', k.seharusnya === null ? 'rencana tanggal belum diatur' : 'seharusnya ' + k.seharusnya + ' s.d. hari ini', true) +
        stat(k.sesuaiRps + ' / ' + k.terlaksana, 'Sesuai RPS', k.pengganti ? k.pengganti + ' kuliah pengganti' : 'tanpa kuliah pengganti') +
        (staf ? stat(pct(k.rataHadir), 'Rata-rata kehadiran', k.jumlahPeserta + ' mahasiswa') : stat(pct(k.saya ? k.saya.persen : null), 'Kehadiran Anda', 'minimal ' + min + '%')) +
        '<div class="card stat"><div class="l" style="margin-bottom:4px">Pengampu</div>' + pengampuTxt(k) + '</div></div>';

      html += '<div class="tabs" id="tabs"><button class="on" data-tab="p">Pertemuan & RPS</button>' + (staf ? '<button data-tab="m">Peserta (' + K.peserta.length + ')</button>' : '') + '</div>';
      // tabel pertemuan vs RPS
      var rows = '';
      for (var n = 1; n <= maxKe; n++) {
        var p = byKe[n], r = rpsKe[n];
        var ren = K.rencana[n - 1], lewat = !p && ren && ren < todayYmd();
        var bisaIsi = !p && K.bisaKelola && (isAdmin() || (ren ? bisaIzin(ren) : true)) && (!ren || ren <= todayYmd());
        rows += '<tr class="' + (p ? 'done' : '') + (p && p.status === 'BUKA' ? ' live' : '') + (lewat ? ' miss' : '') + '"><td class="num"><b>' + n + '</b>' + (r && r.ujian ? '<div class="tag-u">Ujian</div>' : '') + '</td>' +
          '<td class="nowrap">' + (p ? '<b>' + esc(tgl(p.tanggal)) + '</b><div class="small muted">' + esc(p.hari) + (p.jam_buka ? ' ' + esc(jam(p.jam_buka)) : '') + '</div>' : ren ? '<span class="muted">' + esc(tgl(ren)) + '</span><div class="small ' + (lewat ? 'low-t' : 'faint') + '">' + (lewat ? 'belum diisi' : 'rencana') + '</div>' : '<span class="faint">–</span>') + '</td>' +
          '<td>' + (r ? esc(r.materi) + '<div class="small muted">' + [r.cpmk, r.metode].filter(String).map(esc).join(' · ') + '</div>' : '<span class="faint">belum ada di RPS</span>') + '</td>' +
          '<td>' + (p ? (p.sesuai_rps ? '<span class="chip s-SELESAI">Sesuai RPS</span>' : '<span class="chip s-REVISI">Berbeda</span><div class="small" style="margin-top:4px">' + esc(p.materi) + '</div><div class="small muted">' + esc(p.catatan_materi) + '</div>') +
            '<div class="small muted" style="margin-top:4px">' + esc(p.metode) + (p.jenis === 'Pengganti' ? ' · <b>pengganti</b>' : '') + (p.susulan ? ' · susulan' : '') + ' · ' + p.pengajar.map(dn).map(esc).join(', ') + (staf && p.diisiAdmin ? ' · <span class="chip nodot s-MENUNGGU">dicatat admin</span>' : '') + '</div>' +
            (p.status === 'BUKA' ? '<span class="chip live-chip" style="margin-top:4px">Berlangsung</span>' : '') : '') + '</td>' +
          '<td class="nowrap">' + (p ? (staf ? ['H', 'I', 'S', 'A'].map(function (x) { return '<span class="cnt">' + stChip(x) + p.jumlah[x] + '</span>'; }).join('') :
            stChip(p.saya.status, p.saya.keterangan) + ((p.saya.status === 'A' || p.saya.cara === 'pengajuan') && K.aktif && p.status !== 'BUKA' && bisaIzin(p.tanggal) ? ' <button class="btn sm link" data-izin="' + esc(p.id) + '">ajukan izin/sakit</button>' : '') +
            (p.saya.keterangan ? '<div class="small muted">' + esc(p.saya.keterangan) + '</div>' : '')) : '') + '</td>' +
          (staf ? '<td class="nowrap">' + (p ? '<a class="btn sm" href="#/sesi/' + esc(p.id) + '">' + (K.bisaKelola ? 'Kelola' : 'Lihat') + '</a>' : bisaIsi ? '<button class="btn sm' + (lewat ? ' primary' : '') + '" data-isi="' + n + '" data-tgl="' + esc(ren || '') + '">Isi realisasi</button>' : '') + '</td>' : '') + '</tr>';
      }
      html += '<section class="card table-wrap" id="tabP"><table class="t rps-t"><thead><tr><th>Ke</th><th>Tanggal</th><th>Materi RPS</th><th>Realisasi</th><th>' + (staf ? 'Kehadiran' : 'Status Anda') + '</th>' + (staf ? '<th></th>' : '') + '</tr></thead><tbody>' + rows + '</tbody></table></section>';
      if (staf) {
        html += '<section class="card" id="tabM" hidden><div class="toolbar"><input type="search" id="qM" placeholder="Cari NIM atau nama…"><span class="grow"></span>' +
          (isAdmin() ? '<a class="btn sm" href="#/plotting/' + esc(k.mk) + '" id="btnPeserta">Atur peserta (plotting)</a>' : '') + '<button class="btn sm" id="btnCsvM">⬇ CSV</button></div><div class="table-wrap"><table class="t compact matrix"><thead><tr><th>NIM</th><th>Nama</th>' +
          K.pertemuan.map(function (p) { return '<th class="c" title="' + esc(tgl(p.tanggal)) + '">' + p.ke + '</th>'; }).join('') + '<th class="c">H</th><th class="c">I</th><th class="c">S</th><th class="c">A</th><th>Hadir</th></tr></thead><tbody>' +
          K.peserta.map(function (m) {
            return '<tr data-q="' + esc((m.username + ' ' + m.nama).toLowerCase()) + '"><td class="mono">' + esc(m.username) + '</td><td class="nowrap"><b>' + esc(m.nama) + '</b>' + '' + '</td>' +
              m.status.map(function (s) { return '<td class="c">' + stChip(s) + '</td>'; }).join('') +
              '<td class="c">' + m.H + '</td><td class="c">' + m.I + '</td><td class="c">' + m.S + '</td><td class="c">' + m.A + '</td><td class="nowrap ' + pctClass(m.persen, min) + '-t"><b>' + pct(m.persen) + '</b></td></tr>';
          }).join('') + '</tbody></table></div>' + (K.peserta.length ? '' : '<div class="empty">Belum ada mahasiswa yang diplot pada kelas ini.' + (isAdmin() ? ' <a href="#/plotting/' + esc(k.mk) + '"><b>Plotting mahasiswa</b></a>' : ' Plotting dilakukan admin prodi.') + '</div>') + '</section>';
      }
      app.innerHTML = html;
      app.onclick = function (e) {
        var t = e.target.closest('[data-tab]');
        if (t) { $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b === t); }); $('#tabP').hidden = t.dataset.tab !== 'p'; if ($('#tabM')) $('#tabM').hidden = t.dataset.tab !== 'm'; return; }
        if (e.target.closest('#btnBuka')) { bukaModal(k, { periode: K.periode }); return; }
        if (e.target.closest('#btnSusulan')) { bukaModal(k, { periode: K.periode, susulan: true }); return; }
        var isi = e.target.closest('[data-isi]'); if (isi) { bukaModal(k, { periode: K.periode, susulan: true, ke: Number(isi.dataset.isi), tanggal: isi.dataset.tgl }); return; }
        if (e.target.closest('#btnPeserta')) { S.plotP = K.periode; return; }
        if (e.target.closest('#btnCsvM')) { csvMatrix(K); return; }
        var iz = e.target.closest('[data-izin]'); if (iz) izinModal(iz.dataset.izin, function () { viewKelas(mk, periode); });
      };
      app.oninput = function (e) {
        if (e.target.id === 'qM') { var q = e.target.value.toLowerCase(); $$('#tabM tbody tr').forEach(function (tr) { tr.hidden = tr.dataset.q.indexOf(q) < 0; }); }
      };
    });
  }
  // ------------------------------------------------------------ PLOTTING MAHASISWA (admin)
  function viewPlotting(mkFokus) {
    var P = S.plotP || M().periodeAktif;
    return api('plotMahasiswa', { periode: P }).then(function (D) { S.plotP = D.periode; renderPlotting(D, mkFokus ? decodeURIComponent(mkFokus) : ''); });
  }
  function renderPlotting(D, mkFokus) {
    var asal = {}, cur = {};
    D.kelas.forEach(function (k) { asal[k.mk] = {}; cur[k.mk] = {}; D.peserta[k.mk].forEach(function (u) { asal[k.mk][u] = 1; cur[k.mk][u] = 1; }); });
    var saran = {}; D.kelas.forEach(function (k) { saran[k.mk] = {}; D.saran[k.mk].forEach(function (u) { saran[k.mk][u] = 1; }); });
    var angk = D.mahasiswa.map(function (m) { return m.angkatan; }).filter(function (a, i, x) { return a && x.indexOf(a) === i; }).sort().reverse();
    var simtesis = (D.simtesisUrl || '').replace(/\/?$/, '/');
    var html = '<div class="page-head"><div><h1>Plotting mahasiswa</h1><p>Centang mahasiswa yang mengikuti setiap mata kuliah. Hanya mahasiswa yang diplot yang dapat presensi dan masuk rekap.</p></div>' +
      '<div class="row"><select id="selPP">' + opt(perList(), D.periode) + '</select></div></div>';
    if (D.pending.length) html += '<div class="alert warn" style="margin-bottom:14px"><b>' + D.pending.length + ' pendaftar baru menunggu verifikasi</b> (' + D.pending.slice(0, 4).map(function (p) { return esc(p.nama) + ' · ' + esc(p.username); }).join(', ') + (D.pending.length > 4 ? ', …' : '') +
      '). Mereka baru muncul di sini setelah akunnya diaktifkan. ' + (simtesis ? '<a href="' + esc(simtesis) + '#/pengguna" target="_blank" rel="noopener"><b>Verifikasi di SIMTESIS ↗</b></a>' : '') + '</div>';
    if (!D.kelas.length) { app.innerHTML = html + '<section class="card"><div class="empty">Belum ada kelas terjadwal di SIMJADWAL untuk ' + esc(plabel(D.periode)) + '.</div></section>'; bindSel(); return; }
    html += '<section class="card plot"><div class="toolbar"><input type="search" id="qPl" placeholder="Cari NIM atau nama…">' +
      '<select id="fKonsP">' + opt([{ v: '', l: 'Semua konsentrasi' }].concat(M().konsentrasi.map(function (k) { return { v: k.k, l: k.nama }; })).concat([{ v: '-', l: 'Konsentrasi belum diisi' }])) + '</select>' +
      '<select id="fAngP">' + opt([{ v: '', l: 'Semua angkatan' }].concat(angk.map(function (a) { return { v: a, l: 'Angkatan ' + a }; }))) + '</select>' +
      '<label class="small row" style="gap:6px"><input type="checkbox" id="fBelum"> belum diplot sama sekali</label><span class="grow"></span>' +
      '<button class="btn sm" id="btnSaranKosong" title="Untuk MK yang belum punya peserta: centang mahasiswa sesuai konsentrasi dan angkatan">Isi saran untuk MK kosong</button></div>' +
      '<div class="table-wrap plot-wrap"><table class="t compact plot-t"><thead><tr><th class="sticky-l">Mahasiswa</th>' + D.kelas.map(function (k) {
        return '<th class="mkcol' + (k.mk === mkFokus ? ' fokus' : '') + '" data-mk="' + esc(k.mk) + '"><div class="mkh"><span class="nm" title="' + esc(k.nama) + '">' + esc(k.nama) + '</span>' +
          '<span class="small muted">' + esc(k.slot ? k.slot.hari.slice(0, 3) + ' ' + k.slot.mulai : '') + '</span>' + kChip(k.konsentrasi) +
          '<b class="cnt-p" data-cnt="' + esc(k.mk) + '"></b><div class="mkact"><button class="btn sm link" data-col="saran" data-mk="' + esc(k.mk) + '" title="Centang sesuai saran (konsentrasi & angkatan) di antara baris yang tampil">saran</button>' +
          '<button class="btn sm link" data-col="semua" data-mk="' + esc(k.mk) + '" title="Centang semua baris yang tampil">semua</button><button class="btn sm link" data-col="kosong" data-mk="' + esc(k.mk) + '" title="Hapus centang baris yang tampil">kosongkan</button></div></div></th>';
      }).join('') + '<th class="c">MK</th></tr></thead><tbody>' + D.mahasiswa.map(function (m) {
        return '<tr data-u="' + esc(m.username) + '" data-k="' + esc(m.k || '-') + '" data-a="' + esc(m.angkatan || '') + '" data-q="' + esc((m.username + ' ' + m.nama).toLowerCase()) + '">' +
          '<td class="sticky-l"><b>' + esc(m.nama) + '</b><div class="small muted"><span class="mono">' + esc(m.username) + '</span> · ' + esc([m.konsentrasi || 'konsentrasi ?', m.angkatan].filter(String).join(' · ')) + '</div></td>' +
          D.kelas.map(function (k) { return '<td class="c cell' + (saran[k.mk][m.username] ? ' sar' : '') + (k.mk === mkFokus ? ' fokus' : '') + '"><input type="checkbox" data-mk="' + esc(k.mk) + '"' + (cur[k.mk][m.username] ? ' checked' : '') + '></td>'; }).join('') +
          '<td class="c"><b class="rowcnt"></b></td></tr>';
      }).join('') + '</tbody></table></div>' + (D.mahasiswa.length ? '' : '<div class="empty">Belum ada akun mahasiswa aktif di SIMTESIS.</div>') +
      '<div class="plot-foot"><span class="small muted"><span class="sar-legend"></span> sel berwarna = saran sesuai konsentrasi dan angkatan (≥ ' + (Number(D.periode.slice(0, 4)) - Number(M().pengaturan.angkatan_selisih)) + ')</span><span class="grow"></span>' +
      '<span id="chgInfo" class="small"></span><button class="btn" id="btnBatalPl">Batalkan perubahan</button><button class="btn primary" id="btnSimpanPl" data-busy="Menyimpan…">Simpan plotting</button></div></section>';
    app.innerHTML = html;
    bindSel();
    var visible = function () { return $$('.plot-t tbody tr').filter(function (tr) { return !tr.hidden; }); };
    var berubah = function () { return D.kelas.filter(function (k) { var a = Object.keys(asal[k.mk]), c = Object.keys(cur[k.mk]); return a.length !== c.length || c.some(function (u) { return !asal[k.mk][u]; }); }); };
    var hitung = function () {
      D.kelas.forEach(function (k) { $('[data-cnt="' + k.mk + '"]').textContent = Object.keys(cur[k.mk]).length + ' peserta'; });
      $$('.plot-t tbody tr').forEach(function (tr) {
        var n = D.kelas.filter(function (k) { return cur[k.mk][tr.dataset.u]; }).length;
        $('.rowcnt', tr).textContent = n; tr.classList.toggle('nol', !n);
        $$('input[data-mk]', tr).forEach(function (cb) { cb.closest('td').classList.toggle('chg', !!cur[cb.dataset.mk][tr.dataset.u] !== !!asal[cb.dataset.mk][tr.dataset.u]); });
      });
      var b = berubah(); S.dirtyPlot = b.length > 0;
      $('#chgInfo').innerHTML = b.length ? '<b>' + b.length + ' MK berubah</b>, belum disimpan' : '<span class="muted">Tidak ada perubahan</span>';
      $('#btnSimpanPl').disabled = !b.length; $('#btnBatalPl').hidden = !b.length;
    };
    var saring = function () {
      var q = $('#qPl').value.toLowerCase(), k = $('#fKonsP').value, a = $('#fAngP').value, belum = $('#fBelum').checked;
      $$('.plot-t tbody tr').forEach(function (tr) {
        tr.hidden = (q && tr.dataset.q.indexOf(q) < 0) || (k && tr.dataset.k !== k) || (a && tr.dataset.a !== a) || (belum && !tr.classList.contains('nol'));
      });
    };
    var setCell = function (mk, u, v) { if (v) cur[mk][u] = 1; else delete cur[mk][u]; var cb = $('.plot-t tr[data-u="' + u + '"] input[data-mk="' + mk + '"]'); if (cb) cb.checked = v; };
    hitung();
    if (mkFokus) { var th = $('th.fokus'); if (th) th.scrollIntoView({ block: 'nearest', inline: 'center' }); }
    app.oninput = function (e) { if (e.target.id === 'qPl') saring(); };
    app.onchange = function (e) {
      if (e.target.id === 'selPP') return;
      if (e.target.matches('input[data-mk]')) { var tr = e.target.closest('tr'); setCell(e.target.dataset.mk, tr.dataset.u, e.target.checked); hitung(); return; }
      saring();
    };
    app.onclick = function (e) {
      var c = e.target.closest('[data-col]');
      if (c) {
        var mk = c.dataset.mk;
        visible().forEach(function (tr) { var u = tr.dataset.u; setCell(mk, u, c.dataset.col === 'semua' ? true : c.dataset.col === 'kosong' ? false : (cur[mk][u] || !!saran[mk][u])); });
        hitung(); return;
      }
      if (e.target.closest('#btnSaranKosong')) {
        var n = 0; D.kelas.forEach(function (k) { if (!Object.keys(cur[k.mk]).length) { D.saran[k.mk].forEach(function (u) { setCell(k.mk, u, true); }); n++; } });
        hitung(); toast(n ? 'Saran diisikan pada ' + n + ' MK. Periksa lalu klik Simpan plotting.' : 'Semua MK sudah punya peserta.', n ? 'ok' : ''); return;
      }
      if (e.target.closest('#btnBatalPl')) { S.dirtyPlot = false; renderPlotting(D, mkFokus); return; }
      if (e.target.closest('#btnSimpanPl')) {
        var ubah = berubah(), keluar = [];
        ubah.forEach(function (k) { var x = Object.keys(asal[k.mk]).filter(function (u) { return !cur[k.mk][u]; }).length; if (x && k.pertemuan) keluar.push(k.nama + ' (' + x + ' mahasiswa)'); });
        if (keluar.length && !confirm('Mahasiswa berikut dikeluarkan dari kelas yang sudah berjalan. Riwayat presensinya tidak lagi dihitung di rekap:\n\n' + keluar.join('\n') + '\n\nLanjutkan?')) return;
        var data = {}; ubah.forEach(function (k) { data[k.mk] = Object.keys(cur[k.mk]); });
        busy(e.target.closest('#btnSimpanPl'), function () {
          return api('simpanPlotMahasiswa', { periode: D.periode, peserta: data }).then(function (N) { S.dirtyPlot = false; toast('Plotting disimpan (' + N.diubah + ' MK).', 'ok'); renderPlotting(N, mkFokus); });
        });
      }
    };
    function bindSel() {
      $('#selPP').onchange = function () {
        if (S.dirtyPlot && !confirm('Perubahan plotting belum disimpan. Pindah periode?')) { this.value = D.periode; return; }
        S.dirtyPlot = false; S.plotP = this.value; router();
      };
    }
  }

  // ------------------------------------------------------------ DAFTAR AKUN (akun bersama SIMTESIS)
  function viewDaftar() {
    return api('daftarMeta').then(function (DM) {
      app.innerHTML = '<div class="auth-wrap"><div class="auth-hero"><span class="eyebrow">AKUN BERSAMA SIM PRODI</span>' +
        '<h1>Satu akun, <span>untuk semua SIM prodi.</span></h1>' +
        '<p>Akun yang Anda buat di sini sama dengan akun SIMTESIS, sehingga berlaku juga di SIMPRESENSI, SIMJADWAL, dan sistem prodi lainnya. Jika sudah pernah mendaftar di salah satunya, tidak perlu mendaftar lagi: langsung masuk.</p>' +
        '<div class="flow"><div>Daftar</div><div>Verifikasi prodi</div><div>Email aktif</div><div>Masuk</div></div></div>' +
        '<div class="card auth-card"><h2>Daftar akun mahasiswa</h2><p class="sub">Gunakan data yang sama dengan data akademik (SIKAP).</p>' +
        '<form id="fReg"><div class="grid2"><div class="field"><label class="f">NIM</label><input type="text" name="username" required autocomplete="username"></div>' +
        '<div class="field"><label class="f">Angkatan</label><input type="text" name="angkatan" placeholder="2026" inputmode="numeric"></div></div>' +
        '<div class="field"><label class="f">Nama lengkap</label><input type="text" name="nama" required></div>' +
        '<div class="grid2"><div class="field"><label class="f">Email</label><input type="email" name="email" required></div>' +
        '<div class="field"><label class="f">No. HP/WA</label><input type="text" name="hp"></div></div>' +
        '<div class="field"><label class="f">Konsentrasi</label><select name="konsentrasi" required>' + opt(DM.konsentrasi, '', '— pilih —') + '</select></div>' +
        '<div class="grid2"><div class="field"><label class="f">Password</label><input type="password" name="password" minlength="8" required autocomplete="new-password"></div>' +
        '<div class="field"><label class="f">Ulangi password</label><input type="password" name="password2" minlength="8" required autocomplete="new-password"></div></div>' +
        '<button class="btn primary block" type="submit" data-busy="Mendaftar…"' + (DM.tersedia ? '' : ' disabled') + '>Daftar</button></form>' +
        (DM.tersedia ? '' : '<div class="alert warn" style="margin-top:12px">Pendaftaran belum dibuka. Hubungi admin prodi.</div>') +
        '<p class="small muted" style="margin-top:16px">Sudah punya akun (SIMTESIS atau SIM prodi lain)? <a href="#/login"><b>Masuk</b></a></p></div></div>';
      $('#fReg').onsubmit = function (e) {
        e.preventDefault();
        var d = formData(e.target);
        if (d.password !== d.password2) { toast('Password tidak sama.', 'err'); return; }
        busy($('#fReg button[type=submit]'), function () {
          return api('register', d).then(function (r) {
            if (!r.perluVerifikasi) {
              return api('login', { username: d.username, password: d.password }).then(function (x) { saveSession(x.token, x.user); toast('Akun dibuat.', 'ok'); go('#/'); });
            }
            $('.auth-card').innerHTML = '<h2>Pendaftaran terkirim</h2><div class="alert ok" style="margin:14px 0"><b>Terima kasih, ' + esc(d.nama) + '.</b> Akun dengan NIM <b>' + esc(d.username) +
              '</b> sedang menunggu <b>verifikasi admin program studi</b>.</div><p class="small muted">Anda akan menerima email di <b>' + esc(d.email) +
              '</b> setelah akun diaktifkan. Setelah itu, login dengan NIM dan password yang baru Anda buat. Akun ini berlaku untuk semua SIM prodi.</p><a class="btn primary block" href="#/login">Kembali ke halaman masuk</a>';
          });
        });
      };
    });
  }

  // ------------------------------------------------------------ SESI (layar presensi & kelola)
  function viewSesi(id) {
    return api('pertemuan', { id: id }).then(function (D) { renderSesi(D); });
  }
  function renderSesi(D) {
    var p = D.pertemuan, k = D.kelas, live = p.status === 'BUKA' && p.kode, edit = D.bisaKelola;
    var link = location.href.split('#')[0] + '#/hadir/' + (p.kode || '');
    var html = '<div class="page-head"><div><div class="kicker"><a href="#/kelas/' + esc(k.mk) + '?p=' + esc(p.periode) + '">← ' + esc(k.nama) + '</a></div>' +
      '<h1>Pertemuan ke-' + p.ke + (D.rps && D.rps.ujian ? ' <span class="chip nodot s-REVISI">Ujian</span>' : '') + '</h1><p>' + esc(tgl(p.tanggal, true)) + ' · jadwal ' + esc(slotTxt(k.slot)) + ' · ' + esc(p.metode) +
      (p.jenis === 'Pengganti' ? ' · <b>kuliah pengganti</b>' : '') + (p.susulan ? ' · input susulan' : '') + '</p></div>' +
      '<div class="row">' + (edit ? '<button class="btn" id="btnEdit">Ubah realisasi</button>' : '') + (live && edit ? '<button class="btn warn" id="btnTutup" data-busy="Menutup…">Tutup sesi</button>' : '') + '</div></div>';
    if (live) {
      html += '<section class="card live-panel"><div class="code-side"><div class="small">Kode presensi</div><div class="code-big" id="kode">' + esc(p.kode) + '</div>' +
        '<div class="small">Buka <b>' + esc(location.host + location.pathname) + '</b> → Isi Presensi, atau pindai QR.</div>' +
        '<div class="small" id="sisa" style="margin-top:8px">Berlaku ' + p.sisa_menit + ' menit lagi</div>' +
        '<button class="btn sm ghost-l" id="btnFull" style="margin-top:12px">⛶ Layar penuh</button></div>' +
        '<div class="qr" id="qr"></div><div class="live-count" id="liveCount"></div></section>';
    }
    html += '<div class="grid2 gap-lg" style="margin-top:16px"><section class="card pad"><div class="section-title mt0">Materi</div>' +
      '<div class="materi">' + esc(p.materi) + '</div>' + (p.sesuai_rps ? '<span class="chip s-SELESAI" style="margin-top:8px">Sesuai RPS</span>' : !p.materi_rps ? '<span class="chip s-REVISI" style="margin-top:8px">RPS pertemuan ini belum diisi</span>' :
        '<span class="chip s-REVISI" style="margin-top:8px">Berbeda dari RPS</span><div class="small muted" style="margin-top:6px">RPS: ' + esc(p.materi_rps || '–') + '<br>Alasan: ' + esc(p.catatan_materi || '–') + '</div>') +
      (p.alasan ? '<div class="small" style="margin-top:8px"><b>Alasan pengganti:</b> ' + esc(p.alasan) + '</div>' : '') + '</section>' +
      '<section class="card pad"><div class="section-title mt0">Dosen mengajar</div>' + p.pengajar.map(function (un) { return '<div><b>' + esc(dn(un)) + '</b></div>'; }).join('') +
      (k.pengampu.indexOf(p.dibuka_oleh) < 0 ? '<div style="margin-top:8px"><span class="chip nodot s-MENUNGGU">Dicatat admin prodi</span></div>' : '') + '<div class="small muted" style="margin-top:8px">Dicatat oleh ' + esc(dn(p.dibuka_oleh)) + (p.jam_buka ? ' · dibuka ' + esc(jam(p.jam_buka)) : '') + (p.jam_tutup ? ' · ditutup ' + esc(jam(p.jam_tutup)) : '') + '</div></section></div>';
    html += '<div class="section-title">Kehadiran mahasiswa</div><section class="card" id="pesertaBox"></section>';
    app.innerHTML = html;
    renderPeserta(D);
    if (live) {
      loadQR().then(function (QR) { $('#qr').innerHTML = ''; new QR($('#qr'), { text: link, width: 220, height: 220, correctLevel: QR.CorrectLevel.M }); }).catch(function () { $('#qr').innerHTML = '<div class="small muted">QR tidak dapat dimuat.<br>Gunakan kode.</div>'; });
      S.poll = setInterval(function () {
        if (!document.body.contains($('#kode'))) { clearInterval(S.poll); return; }
        if (S.dirty) return;
        api('pertemuan', { id: p.id }).then(function (N) {
          if (N.pertemuan.status !== 'BUKA') { renderSesi(N); return; }
          $('#sisa').textContent = 'Berlaku ' + N.pertemuan.sisa_menit + ' menit lagi';
          renderPeserta(N);
        }).catch(function () { });
      }, 8000);
    }
    app.onclick = function (e) {
      if (e.target.closest('#btnTutup')) {
        busy(e.target.closest('#btnTutup'), function () { return api('tutupKelas', { id: p.id }).then(function (N) { toast('Sesi ditutup. Mahasiswa yang belum presensi tercatat alpa.', 'ok'); clearInterval(S.poll); renderSesi(N); }); }); return;
      }
      if (e.target.closest('#btnFull')) { var el = $('.live-panel'); if (el.requestFullscreen) el.requestFullscreen(); return; }
      if (e.target.closest('#btnEdit')) { editModal(D); return; }
      var st = e.target.closest('[data-set]');
      if (st && edit) {
        var tr = st.closest('tr'); $$('[data-set]', tr).forEach(function (b) { b.classList.toggle('on', b === st && !b.classList.contains('on')); });
        tr.classList.add('dirty'); S.dirty = true; $('#btnSimpanP').hidden = false; return;
      }
      if (e.target.closest('#btnSemuaH') && edit) {
        $$('#pesertaBox tbody tr').forEach(function (tr) { if (!$('[data-set].on', tr)) { $('[data-set="H"]', tr).classList.add('on'); tr.classList.add('dirty'); } });
        S.dirty = true; $('#btnSimpanP').hidden = false; return;
      }
      if (e.target.closest('#btnSimpanP')) {
        var items = $$('#pesertaBox tr.dirty').map(function (tr) { var on = $('[data-set].on', tr); return { username: tr.dataset.u, status: on ? on.dataset.set : '', keterangan: $('input', tr).value }; });
        busy(e.target.closest('#btnSimpanP'), function () { return api('setPresensi', { id: p.id, items: items }).then(function (N) { S.dirty = false; toast('Presensi disimpan.', 'ok'); renderPeserta(N); }); });
      }
    };
    app.oninput = function (e) { var tr = e.target.closest('#pesertaBox tr[data-u]'); if (tr && e.target.tagName === 'INPUT') { tr.classList.add('dirty'); S.dirty = true; $('#btnSimpanP').hidden = false; } };
  }
  function renderPeserta(D) {
    var edit = D.bisaKelola, j = D.jumlah;
    if ($('#liveCount')) $('#liveCount').innerHTML = '<div class="lc-v">' + j.H + '<small>/' + D.peserta.length + '</small></div><div class="small">mahasiswa hadir</div>' +
      '<div class="hisa">' + ['I', 'S'].map(function (x) { return '<span>' + stChip(x) + ' ' + j[x] + '</span>'; }).join('') + '</div>';
    S.dirty = false;
    $('#pesertaBox').innerHTML = '<div class="toolbar"><div class="hisa">' + ['H', 'I', 'S', 'A'].map(function (x) { return '<span>' + stChip(x) + ' ' + esc(M().status[x]) + ' <b>' + j[x] + '</b></span>'; }).join('') + '</div><span class="grow"></span>' +
      (edit ? '<button class="btn sm" id="btnSemuaH">Tandai yang kosong: Hadir</button><button class="btn sm primary" id="btnSimpanP" data-busy="Menyimpan…" hidden>Simpan perubahan</button>' : '') + '</div>' +
      '<div class="table-wrap"><table class="t compact"><thead><tr><th>NIM</th><th>Nama</th><th>Status</th><th>Waktu</th><th>Keterangan</th></tr></thead><tbody>' +
      D.peserta.map(function (m) {
        return '<tr data-u="' + esc(m.username) + '"><td class="mono">' + esc(m.username) + '</td><td><b>' + esc(m.nama) + '</b></td><td class="nowrap">' +
          (edit ? '<div class="stset">' + ['H', 'I', 'S', 'A'].map(function (x) { return '<button type="button" class="ps ps-' + x + (m.status === x ? ' on' : '') + '" data-set="' + x + '" title="' + esc(M().status[x]) + '">' + x + '</button>'; }).join('') + '</div>'
            : stChip(m.status || 'A')) + '</td>' +
          '<td class="small nowrap">' + (m.waktu ? esc(jam(m.waktu)) + ' <span class="muted">' + esc({ kode: 'kode', dosen: 'oleh dosen', pengajuan: 'pengajuan' }[m.cara] || '') + '</span>' : '<span class="faint">–</span>') + '</td>' +
          '<td>' + (edit ? '<input class="in-sm" value="' + esc(m.keterangan) + '" placeholder="–">' : '<span class="small">' + esc(m.keterangan) + '</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (D.peserta.length ? '' : '<div class="empty">Belum ada mahasiswa yang diplot pada kelas ini. Plotting dilakukan admin prodi di menu Plotting Mahasiswa.</div>');
  }
  function editModal(D) {
    var p = D.pertemuan, pengampu = D.kelas.pengampu;
    modal('<h3>Ubah realisasi pertemuan</h3><form><div class="grid3"><div class="field"><label class="f">Pertemuan ke</label><input type="number" name="ke" min="1" max="30" value="' + p.ke + '"></div>' +
      '<div class="field"><label class="f">Tanggal</label><input type="date" name="tanggal" max="' + todayYmd() + '" value="' + esc(p.tanggal) + '"' + (p.status === 'BUKA' ? ' disabled' : '') + '></div>' +
      '<div class="field"><label class="f">Metode</label><select name="metode">' + opt(M().metode, p.metode) + '</select></div></div>' +
      '<div class="small muted" style="margin:-6px 0 12px">Tanggal di luar hari jadwal (' + esc(D.kelas.slot.hari) + ') dicatat sebagai kuliah pengganti dan alasannya wajib diisi.' + (isAdmin() ? '' : ' Dosen dapat memakai tanggal paling lama ' + esc(M().pengaturan.izin_hari) + ' hari lalu.') + '</div>' +
      '<div class="field"><div class="seg radio"><label><input type="radio" name="sesuai" value="1"' + (p.sesuai_rps ? ' checked' : '') + '> Sesuai RPS</label><label><input type="radio" name="sesuai" value="0"' + (p.sesuai_rps ? '' : ' checked') + '> Berbeda dari RPS</label></div>' +
      '<div class="hint">Bila nomor pertemuan diubah, materi RPS mengikuti nomor yang baru.</div></div>' +
      '<div class="field"><label class="f">Materi yang disampaikan (bila berbeda)</label><textarea name="materi" rows="3">' + esc(p.sesuai_rps ? '' : p.materi) + '</textarea></div>' +
      '<div class="field"><label class="f">Alasan perbedaan</label><input name="catatan_materi" value="' + esc(p.catatan_materi) + '"></div>' +
      '<div class="field"><label class="f">Alasan kuliah pengganti (bila di luar jadwal)</label><input name="alasan" value="' + esc(p.alasan) + '"></div>' +
      pengajarField(pengampu, D.kelas.sumberPengampu, p.pengajar) +
      '<div class="row between"><button type="submit" class="btn warn" name="aksi" value="hapus" data-busy="Menghapus…">Hapus pertemuan</button><div class="row"><button type="button" class="btn" data-close>Batal</button><button type="submit" class="btn primary" name="aksi" value="simpan" data-busy="Menyimpan…">Simpan</button></div></div></form>',
      function (d, aksi) {
        if (aksi === 'hapus') {
          if (!confirm('Hapus pertemuan ke-' + p.ke + ' beserta seluruh data presensinya? Tindakan ini tidak dapat dibatalkan.')) return Promise.resolve(true);
          return api('hapusPertemuan', { id: p.id }).then(function () { toast('Pertemuan dihapus.', 'ok'); go('#/kelas/' + D.kelas.mk + '?p=' + p.periode); });
        }
        return api('ubahPertemuan', { id: p.id, ke: Number(d.ke), tanggal: d.tanggal, metode: d.metode, sesuai_rps: d.sesuai === '1', materi: d.materi, catatan_materi: d.catatan_materi, alasan: d.alasan, pengajar: d.pengajar })
          .then(function (N) { toast('Pertemuan diperbarui.', 'ok'); renderSesi(N); });
      });
  }
  function loadQR() {
    if (window.QRCode) return Promise.resolve(window.QRCode);
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
      s.onload = function () { window.QRCode ? ok(window.QRCode) : no(new Error('QR')); }; s.onerror = function () { no(new Error('QR')); };
      document.head.appendChild(s);
    });
  }

  // ------------------------------------------------------------ REKAP
  function viewRekap() {
    var P = S.rekapP || M().periodeAktif;
    return api('rekap', { periode: P }).then(function (R) {
      S.R = R; S.rekapP = R.periode;
      var r = R.ringkas, tab = S.rekapTab || 'dosen';
      var html = '<div class="page-head"><div><h1>Rekap presensi</h1><p>' + (R.terbatas ? 'Kelas yang Anda ampu.' : 'Keaktifan dosen dan mahasiswa seluruh kelas.') + '</p></div>' +
        '<div class="row">' + (R.terbatas ? '' : '<a class="btn" href="#/laporan">📄 Laporan bulanan</a>') + '<select id="selP">' + opt(perList(), R.periode) + '</select><button class="btn" id="btnXl" data-busy="Menyiapkan…">⬇ Excel</button><button class="btn" id="btnCsv">⬇ CSV tab ini</button></div></div>';
      if (!R.terbatas) html += '<div class="stats">' + stat(pct(r.persenTerlaksana), 'Keterlaksanaan', r.pertemuan + ' / ' + (r.seharusnya === null ? r.target + ' target' : r.seharusnya + ' seharusnya'), true) +
        stat(pct(r.persenRps), 'Sesuai RPS', r.pertemuan + ' pertemuan') + stat(pct(r.rataHadir), 'Rata-rata kehadiran', r.mahasiswa + ' mahasiswa') +
        stat(r.mhsKurang, 'Mahasiswa < ' + R.minHadir + '%', 'minimal pada satu MK') + '</div>';
      if (!R.adaRencana) html += '<div class="alert info" style="margin-top:14px">Tanggal mulai kuliah ' + esc(plabel(R.periode)) + ' belum diatur, sehingga keterlaksanaan dihitung terhadap target pertemuan (bukan terhadap jadwal sampai hari ini).</div>';
      html += '<div class="tabs" id="tabs" style="margin-top:18px">' + [['dosen', 'Dosen (' + R.dosen.length + ')'], ['mk', 'Mata kuliah (' + R.mk.length + ')'], ['mhs', 'Mahasiswa (' + R.mahasiswa.length + ')']].map(function (t) {
        return '<button data-tab="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + esc(t[1]) + '</button>';
      }).join('') + '</div><section class="card"><div class="toolbar"><input type="search" id="q" placeholder="Cari…"><label class="small row" style="gap:6px"><input type="checkbox" id="fKur"> hanya yang perlu perhatian</label></div><div class="table-wrap" id="tbl"></div></section>';
      app.innerHTML = html;
      var draw = function () {
        var q = ($('#q').value || '').toLowerCase(), kur = $('#fKur').checked, min = R.minHadir, t = S.rekapTab || 'dosen', out = '';
        if (t === 'dosen') {
          var list = R.dosen.filter(function (d) { return (!q || (d.nama + ' ' + d.username).toLowerCase().indexOf(q) >= 0) && (!kur || d.tertinggal > 0 || (d.persenRps !== null && d.persenRps < 80)); });
          out = '<table class="t compact"><thead><tr><th>Dosen</th><th>Mata kuliah diampu</th><th class="c">Mengajar</th><th class="c" title="Pertemuan yang dicatat admin karena dosen belum mengisi">Dicatat admin</th><th class="c">Terlaksana</th><th>Keterlaksanaan</th><th class="c">Tertinggal</th><th class="c">Sesuai RPS</th><th>Terakhir</th></tr></thead><tbody>' +
            list.map(function (d) {
              return '<tr' + (R.terbatas ? '' : ' class="click" title="Buka laporan bulanan dosen ini" data-go="' + esc(urlLaporan(S.lapB || todayYmd().slice(0, 7), d.username)) + '"') + '><td><b>' + esc(d.nama) + '</b><div class="small muted">' + esc(d.username) + (R.terbatas ? '' : ' · <span class="lnk">laporan bulanan ›</span>') + '</div></td><td class="small">' + d.mk.map(esc).join('<br>') + '</td><td class="c"><b>' + d.mengajar + '</b></td><td class="c">' + (d.diisiAdmin ? '<span class="chip nodot s-MENUNGGU">' + d.diisiAdmin + '</span>' : '<span class="faint">0</span>') + '</td>' +
                '<td class="c">' + d.terlaksana + ' / ' + (R.adaRencana ? d.seharusnya : d.target) + '</td><td style="min-width:120px">' + bar(d.persenTerlaksana, 90) + '<small>' + pct(d.persenTerlaksana) + '</small></td>' +
                '<td class="c">' + (d.tertinggal ? '<span class="chip nodot lag">' + d.tertinggal + '</span>' : '<span class="faint">0</span>') + '</td><td class="c">' + pct(d.persenRps) + '</td><td class="small nowrap">' + esc(d.terakhir ? tgl(d.terakhir) : '–') + '</td></tr>';
            }).join('') + '</tbody></table>';
          if (!list.length) out += '<div class="empty">Tidak ada data.</div>';
          out += '<div class="small muted pad-s"><b>Mengajar</b> = pertemuan yang dosen ikut mengajar. <b>Dicatat admin</b> = dari pertemuan itu, yang realisasinya diisi admin karena dosen belum mencatat. <b>Terlaksana</b> = jumlah pertemuan semua MK yang diampu, dibanding ' + (R.adaRencana ? 'pertemuan yang seharusnya sudah berlangsung menurut jadwal' : 'target pertemuan') + '.</div>';
        } else if (t === 'mk') {
          var lm = R.mk.filter(function (m) { return (!q || (m.nama + ' ' + m.kode).toLowerCase().indexOf(q) >= 0) && (!kur || m.tertinggal > 0 || m.kurang > 0 || (m.persenRps !== null && m.persenRps < 80)); });
          out = '<table class="t compact"><thead><tr><th>Mata kuliah</th><th>Jadwal</th><th>Pengampu</th><th class="c">Terlaksana</th><th class="c">Tertinggal</th><th class="c">Sesuai RPS</th><th class="c">Pengganti</th><th>Rata hadir</th><th class="c">Mhs &lt; ' + min + '%</th></tr></thead><tbody>' +
            lm.map(function (m) {
              return '<tr class="click" data-go="#/kelas/' + esc(m.mk) + '?p=' + esc(R.periode) + '"><td><b>' + esc(m.nama) + '</b><div class="small muted">' + esc(m.kode) + ' · ' + esc(namaKons(m.konsentrasi)) + '</div></td><td class="small nowrap">' + esc(slotTxt(m.slot)) + '</td>' +
                '<td class="small">' + pengampuTxt(m) + '</td><td class="c">' + m.terlaksana + ' / ' + m.target + (m.seharusnya !== null ? '<div class="small muted">seharusnya ' + m.seharusnya + '</div>' : '') + '</td>' +
                '<td class="c">' + (m.tertinggal ? '<span class="chip nodot lag">' + m.tertinggal + '</span>' : '<span class="faint">' + (m.tertinggal === null ? '–' : '0') + '</span>') + '</td>' +
                '<td class="c">' + m.sesuaiRps + '/' + m.terlaksana + '</td><td class="c">' + m.pengganti + '</td><td style="min-width:110px">' + bar(m.rataHadir, min) + '<small>' + pct(m.rataHadir) + '</small></td>' +
                '<td class="c">' + (m.kurang ? '<b class="low-t">' + m.kurang + '</b>' : '<span class="faint">0</span>') + '</td></tr>';
            }).join('') + '</tbody></table>' + (lm.length ? '' : '<div class="empty">Tidak ada data.</div>');
        } else {
          var lx = R.mahasiswa.filter(function (m) { return (!q || (m.nama + ' ' + m.username).toLowerCase().indexOf(q) >= 0) && (!kur || m.kurang.length); });
          out = '<table class="t compact"><thead><tr><th>NIM</th><th>Nama</th><th>Per mata kuliah</th><th class="c">H</th><th class="c">I</th><th class="c">S</th><th class="c">A</th><th>Kehadiran</th></tr></thead><tbody>' +
            lx.map(function (m) {
              return '<tr><td class="mono">' + esc(m.username) + '</td><td><b>' + esc(m.nama) + '</b>' + (m.angkatan ? '<div class="small muted">Angkatan ' + esc(m.angkatan) + '</div>' : '') + '</td><td class="small">' +
                m.mk.map(function (x) { return '<div class="mkline"><span>' + esc(x.nama) + '</span><b class="' + pctClass(x.persen, min) + '-t">' + x.H + '/' + x.total + ' · ' + pct(x.persen) + '</b></div>'; }).join('') + '</td>' +
                '<td class="c">' + m.H + '</td><td class="c">' + m.I + '</td><td class="c">' + m.S + '</td><td class="c">' + m.A + '</td><td style="min-width:110px">' + bar(m.persen, min) + '<small class="' + (m.kurang.length ? 'low-t' : '') + '">' + pct(m.persen) + (m.kurang.length ? ' · ' + m.kurang.length + ' MK kurang' : '') + '</small></td></tr>';
            }).join('') + '</tbody></table>' + (lx.length ? '' : '<div class="empty">Tidak ada data.</div>');
        }
        $('#tbl').innerHTML = out;
      };
      draw();
      app.oninput = draw;
      app.onchange = function (e) {
        if (e.target.id === 'selP') { S.rekapP = e.target.value; router(); return; }
        draw();
      };
      app.onclick = function (e) {
        var t = e.target.closest('[data-tab]'); if (t) { S.rekapTab = t.dataset.tab; $$('#tabs button').forEach(function (b) { b.classList.toggle('on', b === t); }); draw(); return; }
        var g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
        if (e.target.closest('#btnCsv')) { csvRekap(R, S.rekapTab || 'dosen'); return; }
        if (e.target.closest('#btnXl')) { busy(e.target.closest('#btnXl'), function () { return xlRekap(R); }); }
      };
    });
  }

  // ------------------------------------------------------------ unduh
  function q(v) { v = String(v === null || v === undefined ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
  function unduh(blob, name) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  function csv(rows, name) { unduh(new Blob(['﻿' + rows.map(function (r) { return r.map(q).join(','); }).join('\r\n')], { type: 'text/csv;charset=utf-8' }), name); }
  function tabelRekap(R, t) {
    if (t === 'dosen') return [['Username', 'Nama dosen', 'Mata kuliah diampu', 'Pertemuan mengajar', 'Dicatat admin', 'Terlaksana (MK diampu)', R.adaRencana ? 'Seharusnya s.d. hari ini' : 'Target', 'Keterlaksanaan (%)', 'Tertinggal', 'Sesuai RPS', 'Sesuai RPS (%)', 'Terakhir mengajar']]
      .concat(R.dosen.map(function (d) { return [d.username, d.nama, d.mk.join('; '), d.mengajar, d.diisiAdmin, d.terlaksana, R.adaRencana ? d.seharusnya : d.target, d.persenTerlaksana, d.tertinggal, d.sesuaiRps, d.persenRps, d.terakhir]; }));
    if (t === 'mk') return [['Kode', 'Mata kuliah', 'Konsentrasi', 'Jadwal', 'Koordinator', 'Tim', 'Target', 'Seharusnya', 'Terlaksana', 'Tertinggal', 'Sesuai RPS', 'Kuliah pengganti', 'Dicatat admin', 'Peserta', 'Rata-rata hadir (%)', 'Mahasiswa < ' + R.minHadir + '%']]
      .concat(R.mk.map(function (m) { return [m.kode, m.nama, namaKons(m.konsentrasi), slotTxt(m.slot), dn(m.koordinator), m.tim.map(dn).join('; '), m.target, m.seharusnya, m.terlaksana, m.tertinggal, m.sesuaiRps, m.pengganti, m.diisiAdmin, m.peserta, m.rataHadir, m.kurang]; }));
    var out = [['NIM', 'Nama', 'Angkatan', 'Mata kuliah', 'Pertemuan', 'Hadir', 'Izin', 'Sakit', 'Alpa', 'Kehadiran (%)', 'Status']];
    R.mahasiswa.forEach(function (m) { m.mk.forEach(function (x) { out.push([m.username, m.nama, m.angkatan, x.nama, x.total, x.H, x.I, x.S, x.A, x.persen, x.total && x.persen < R.minHadir ? 'Di bawah ' + R.minHadir + '%' : 'Memenuhi']); }); });
    return out;
  }
  function csvRekap(R, t) { csv(tabelRekap(R, t), 'rekap-presensi-' + t + '-' + R.periode + '.csv'); }
  function csvMatrix(K) {
    var head = ['NIM', 'Nama'].concat(K.pertemuan.map(function (p) { return 'P' + p.ke + ' (' + p.tanggal + ')'; })).concat(['H', 'I', 'S', 'A', 'Kehadiran (%)']);
    csv([head].concat(K.peserta.map(function (m) { return [m.username, m.nama].concat(m.status).concat([m.H, m.I, m.S, m.A, m.persen]); })), 'presensi-' + K.ringkas.kode + '-' + K.periode + '.csv');
  }
  function loadExcelJS() {
    if (window.ExcelJS) return Promise.resolve(window.ExcelJS);
    return new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
      s.onload = function () { ok(window.ExcelJS); }; s.onerror = function () { no(new Error('Pustaka Excel gagal dimuat. Periksa koneksi internet, atau gunakan tombol CSV.')); };
      document.head.appendChild(s);
    });
  }
  function xlRekap(R) {
    return loadExcelJS().then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook(); wb.creator = 'SIMPRESENSI';
      [['dosen', 'Dosen'], ['mk', 'Mata kuliah'], ['mhs', 'Mahasiswa']].forEach(function (t) {
        var rows = tabelRekap(R, t[0]), ws = wb.addWorksheet(t[1]);
        ws.addRow(['REKAP PRESENSI ' + t[1].toUpperCase() + ' — ' + plabel(R.periode).toUpperCase()]).font = { bold: true, size: 13 };
        ws.addRow(['Magister Teknik Sipil FT Universitas Janabadra · diunduh ' + new Date().toLocaleString('id-ID')]).font = { italic: true, color: { argb: 'FF5D6B7C' } };
        ws.addRow([]);
        var h = ws.addRow(rows[0]); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        h.eachCell(function (c) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3B5F' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
        rows.slice(1).forEach(function (r) { ws.addRow(r); });
        ws.columns.forEach(function (c, i) { c.width = Math.min(48, Math.max(10, rows.reduce(function (a, r) { return Math.max(a, String(r[i] === null || r[i] === undefined ? '' : r[i]).length); }, 0) + 2)); });
        ws.views = [{ state: 'frozen', ySplit: 4 }];
      });
      return wb.xlsx.writeBuffer().then(function (buf) {
        unduh(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'rekap_presensi_' + R.periode + '.xlsx');
      });
    });
  }

  // ------------------------------------------------------------ LAPORAN BULANAN DOSEN (cetak)
  var BULAN_PJG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function bulanTxt(b) { return BULAN_PJG[Number(b.slice(5, 7)) - 1] + ' ' + b.slice(0, 4); }
  function tglPjg(ymd) { var d = new Date(ymd + 'T00:00:00Z'); return d.getUTCDate() + ' ' + BULAN_PJG[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); }
  function akhirBulan(b) { return new Date(Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)), 0)).getUTCDate(); }
  function bulanList() {   // 18 bulan terakhir sampai bulan berjalan
    var t = todayYmd(), y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)), out = [];
    for (var i = 0; i < 18; i++) { var v = y + '-' + ('0' + m).slice(-2); out.push({ v: v, l: bulanTxt(v) }); if (--m < 1) { m = 12; y--; } }
    return out;
  }
  function durasiTxt(menit) { var j = Math.floor(menit / 60), m = menit % 60; return menit ? (j ? j + ' jam' : '') + (m ? (j ? ' ' : '') + m + ' menit' : '') : '–'; }
  function urlLaporan(b, d) { return '#/laporan?b=' + encodeURIComponent(b) + '&d=' + encodeURIComponent(d || ''); }

  function viewLaporan(qs) {
    var prm = {}; String(qs || '').split('&').forEach(function (x) { var p = x.split('='); if (p[0]) prm[p[0]] = decodeURIComponent(p[1] || ''); });
    var bulan = /^\d{4}-\d{2}$/.test(prm.b || '') ? prm.b : (S.lapB || todayYmd().slice(0, 7));
    var dosen = prm.d !== undefined ? prm.d : (S.lapD || '');
    S.lapB = bulan; S.lapD = dosen;
    var bl = bulanList(); if (!bl.some(function (x) { return x.v === bulan; })) bl.push({ v: bulan, l: bulanTxt(bulan) });
    var dl = M().dosen.slice().sort(function (a, b) { return a.nama.localeCompare(b.nama); }).map(function (d) { return { v: d.username, l: d.nama }; });
    if (dosen && !dl.some(function (x) { return x.v === dosen; })) dl.push({ v: dosen, l: dosen });
    app.innerHTML = '<div class="page-head no-print"><div><h1>Laporan bulanan dosen</h1><p>Rekapitulasi kehadiran mengajar per dosen per bulan, siap dicetak atau disimpan sebagai PDF.</p></div></div>' +
      '<section class="card pad no-print lap-ctrl"><div class="lap-pilih"><div class="field"><label class="f" for="lapB">Bulan</label><select id="lapB">' + opt(bl, bulan) + '</select></div>' +
      '<div class="field"><label class="f" for="lapD">Dosen</label><select id="lapD">' + opt(dl, dosen, 'Semua dosen (ringkasan + rincian per dosen)') + '</select></div></div>' +
      '<div class="row lap-aksi"><button class="btn primary" id="btnCetak" disabled>🖨 Cetak / simpan PDF</button><button class="btn" id="btnLapXl" data-busy="Menyiapkan…" disabled>⬇ Excel</button></div></section>' +
      '<div id="lapIsi"><div class="loading-page"><div class="spinner"></div></div></div>';
    app.onchange = function (e) {
      if (e.target.id === 'lapB' || e.target.id === 'lapD') go(urlLaporan($('#lapB').value, $('#lapD').value));
    };
    app.onclick = function (e) {
      if (e.target.closest('#btnCetak')) { window.print(); return; }
      if (e.target.closest('#btnLapXl')) { busy(e.target.closest('#btnLapXl'), function () { return xlLaporan(S.L); }); }
    };
    return api('laporanDosen', { bulan: bulan, dosen: dosen }).then(function (L) {
      S.L = L;
      $('#lapIsi').innerHTML = '<div class="lap-wrap"><div class="kertas lap" id="kertas">' + kertasLaporan(L) + '</div></div>';
      $('#btnCetak').disabled = false; $('#btnLapXl').disabled = false;
      document.title = 'Laporan ' + (L.dosenDipilih && L.dosen[0] ? L.dosen[0].nama : 'dosen') + ' — ' + L.bulanTxt + ' — SIMPRESENSI';
    }).catch(function (e) { $('#lapIsi').innerHTML = '<div class="alert bad">' + esc(e.message) + '</div>'; });
  }

  function kopLaporan(L, judul) {
    var hari = todayYmd();
    return '<header class="kop"><div class="kop-1">PROGRAM STUDI MAGISTER TEKNIK SIPIL</div><div class="kop-2">FAKULTAS TEKNIK · UNIVERSITAS JANABADRA</div>' +
      '<div class="kop-3">Sistem Informasi Presensi Kuliah (SIMPRESENSI)</div></header>' +
      '<div class="lap-judul"><h2>' + esc(judul) + '</h2><div>Bulan ' + esc(L.bulanTxt) + ' · Semester ' + esc(L.periodeTxt) + '</div></div>' +
      (L.selesaiBulan ? '' : '<div class="lap-catatan">Bulan ini belum berakhir: data sampai ' + esc(tglPjg(hari)) + '.</div>');
  }
  function ttdLaporan(L, kiriJudul, kiriNama, kiriNomor) {
    var t = L.ttd || {};
    // kedua kolom setinggi sama; nama selalu di baris bawah agar sejajar
    return '<div class="ttd"><div><div>&nbsp;</div><div>' + kiriJudul + '</div><div class="ttd-ruang"></div><div class="ttd-nama">' + esc(kiriNama || '') + '</div>' +
      '<div class="ttd-no">' + (kiriNomor ? esc(kiriNomor) : '&nbsp;') + '</div></div>' +
      '<div><div>' + esc(t.kota || 'Yogyakarta') + ', ' + esc(tglPjg(todayYmd())) + '</div><div>Mengetahui,<br>' + esc(t.jabatan || 'Ketua Program Studi') + '</div><div class="ttd-ruang"></div>' +
      '<div class="ttd-nama">' + (t.nama ? esc(t.nama) : '<span class="titik">( ........................................ )</span>') + '</div><div class="ttd-no">' + (t.nomor ? esc(t.nomor) : '&nbsp;') + '</div></div></div>';
  }
  function kakiLaporan(L) {
    var w = wibNow();
    return '<footer class="lap-kaki">Dicetak dari SIMPRESENSI · ' + esc(tglPjg(todayYmd())) + ' pukul ' + ('0' + w.getUTCHours()).slice(-2) + '.' + ('0' + w.getUTCMinutes()).slice(-2) + ' WIB · oleh ' + esc(L.dibuatOleh.nama) + '</footer>';
  }
  function ketKurang(x) { return x.total.kurang.map(function (k) { return 'Kurang ' + k.kurang + ' pertemuan: ' + k.nama; }).join('; '); }

  function kertasLaporan(L) {
    var out = '';
    if (!L.dosenDipilih) {
      var tot = L.dosen.reduce(function (a, d) { a.j += d.total.jadwal; a.m += d.total.mengajar; a.r += d.total.sesuaiRps; a.a += d.total.dicatatAdmin; return a; }, { j: 0, m: 0, r: 0, a: 0 });
      out += '<section class="lap-hal">' + kopLaporan(L, 'REKAPITULASI KEHADIRAN MENGAJAR DOSEN') +
        '<table class="lt"><thead><tr><th class="c">No</th><th>Nama dosen</th><th>Mata kuliah</th><th class="c">Jadwal bulan ini</th><th class="c">Mengajar</th><th class="c">Sesuai RPS</th><th class="c">Dicatat admin</th><th>Keterangan</th></tr></thead><tbody>' +
        (L.dosen.length ? L.dosen.map(function (d, i) {
          var ket = [];
          if (d.total.kurang.length) ket.push(ketKurang(d));
          if (d.total.sebagaiPengganti) ket.push(d.total.sebagaiPengganti + '× sebagai dosen pengganti');
          if (d.total.kuliahPengganti) ket.push(d.total.kuliahPengganti + '× kuliah di luar jadwal');
          return '<tr><td class="c">' + (i + 1) + '</td><td><b>' + esc(d.nama) + '</b></td><td>' + d.mk.map(function (m) { return esc(m.nama) + (m.peran === 'Dosen pengganti' ? ' <i>(pengganti)</i>' : ''); }).join('<br>') + '</td>' +
            '<td class="c">' + d.total.jadwal + '</td><td class="c"><b>' + d.total.mengajar + '</b></td><td class="c">' + d.total.sesuaiRps + '</td><td class="c">' + d.total.dicatatAdmin + '</td><td class="ket">' + (ket.length ? esc(ket.join('. ')) : '–') + '</td></tr>';
        }).join('') : '<tr><td colspan="8" class="c">Tidak ada data pengampu atau pertemuan pada bulan ini.</td></tr>') +
        '</tbody><tfoot><tr><td></td><td colspan="2">Jumlah (' + L.dosen.length + ' dosen)</td><td class="c">' + tot.j + '</td><td class="c">' + tot.m + '</td><td class="c">' + tot.r + '</td><td class="c">' + tot.a + '</td><td></td></tr></tfoot></table>' +
        '<div class="lap-ket"><b>Jadwal bulan ini</b> = pertemuan menurut jadwal SIMJADWAL pada MK yang diampu' + (L.adaRencana ? '' : ' (tanggal mulai kuliah belum diatur, sehingga belum dapat dihitung)') + '. <b>Mengajar</b> = pertemuan yang dicatat dengan dosen tersebut sebagai pengajar (termasuk tim teaching dan dosen pengganti). <b>Dicatat admin</b> = realisasi yang diisi admin prodi karena dosen belum mencatat.</div>' +
        ttdLaporan(L, 'Dibuat oleh,<br>' + (L.dibuatOleh.role === 'admin' ? 'Admin Program Studi' : 'Pimpinan'), L.dibuatOleh.nama) + kakiLaporan(L) + '</section>';
    }
    L.dosen.forEach(function (d) {
      var t = d.total, rpsTxt = t.mengajar ? t.sesuaiRps + ' dari ' + t.mengajar + ' (' + pct(t.persenRps) + ')' : '–';
      out += '<section class="lap-hal">' + kopLaporan(L, 'LAPORAN KEHADIRAN MENGAJAR DOSEN') +
        '<table class="lid"><tr><td>Nama dosen</td><td>:</td><td><b>' + esc(d.nama) + '</b></td></tr><tr><td>Username</td><td>:</td><td>' + esc(d.username) + '</td></tr>' +
        '<tr><td>Masa laporan</td><td>:</td><td>1–' + akhirBulan(L.bulan) + ' ' + esc(L.bulanTxt) + '</td></tr></table>' +
        '<h3 class="lap-h">A. Mata kuliah</h3><table class="lt"><thead><tr><th class="c">No</th><th>Kode</th><th>Mata kuliah</th><th class="c">SKS</th><th>Jadwal</th><th>Peran</th><th class="c">Jadwal bulan ini</th><th class="c">Terlaksana (kelas)</th><th class="c">Diajar</th></tr></thead><tbody>' +
        (d.mk.length ? d.mk.map(function (m, i) {
          return '<tr><td class="c">' + (i + 1) + '</td><td class="nowrap">' + esc(m.kode) + '</td><td>' + esc(m.nama) + '</td><td class="c">' + (m.sks || '–') + '</td><td class="nowrap">' + esc(m.slot ? slotTxt(m.slot) : '–') + '</td><td>' + esc(m.peran) + '</td>' +
            '<td class="c">' + (m.peran === 'Dosen pengganti' ? '–' : m.jadwal) + '</td><td class="c">' + (m.peran === 'Dosen pengganti' ? '–' : m.terlaksana) + '</td><td class="c"><b>' + m.diajar + '</b></td></tr>';
        }).join('') : '<tr><td colspan="9" class="c">Tidak ada mata kuliah yang diampu pada semester ini.</td></tr>') + '</tbody></table>' +
        '<h3 class="lap-h">B. Rincian pertemuan</h3><table class="lt rinci"><thead><tr><th class="c">No</th><th>Tanggal</th><th>Mata kuliah</th><th class="c">Ke</th><th>Jam</th><th>Metode</th><th>Materi</th><th class="c">RPS</th><th class="c">Hadir mhs</th><th>Keterangan</th></tr></thead><tbody>' +
        (d.sesi.length ? d.sesi.map(function (s, i) {
          var ket = [];
          if (s.jenis !== 'Terjadwal') ket.push('Di luar jadwal' + (s.alasan ? ': ' + s.alasan : ''));
          if (s.pengganti) ket.push('Dosen pengganti');
          if (s.bersama.length) ket.push('Bersama ' + s.bersama.join(', '));
          if (s.susulan) ket.push('Input susulan');
          if (s.dicatatAdmin) ket.push('Dicatat admin');
          if (!s.sesuaiRps && s.catatan) ket.push('Alasan beda RPS: ' + s.catatan);
          return '<tr><td class="c">' + (i + 1) + '</td><td class="nowrap">' + esc(s.hari) + ',<br>' + esc(tgl(s.tanggal)) + '</td><td>' + esc(s.nama) + '</td><td class="c">' + s.ke + '</td><td class="nowrap">' + esc(s.jam) + '</td><td>' + esc(s.metode || '–') + '</td>' +
            '<td class="materi">' + esc(s.materi) + '</td><td class="c">' + (s.sesuaiRps ? 'Sesuai' : 'Berbeda') + '</td><td class="c nowrap">' + (s.peserta ? s.hadir + '/' + s.peserta : '–') + '</td><td class="ket">' + esc(ket.join('. ') || '–') + '</td></tr>';
        }).join('') : '<tr><td colspan="10" class="c">Belum ada pertemuan yang tercatat pada bulan ini.</td></tr>') + '</tbody></table>' +
        '<h3 class="lap-h">C. Ringkasan</h3><table class="lid ringkas">' +
        '<tr><td>Jumlah pertemuan mengajar</td><td>:</td><td><b>' + t.mengajar + '</b> pertemuan' + (t.mengajar ? ' (sesuai jadwal ' + t.terjadwal + ', di luar jadwal ' + t.kuliahPengganti + (t.sebagaiPengganti ? '; ' + t.sebagaiPengganti + ' sebagai dosen pengganti' : '') + ')' : '') + '</td></tr>' +
        '<tr><td>Jadwal pada MK yang diampu</td><td>:</td><td>' + (L.adaRencana ? t.jadwal + ' pertemuan' : 'belum dapat dihitung (tanggal mulai kuliah belum diatur)') + '</td></tr>' +
        '<tr><td>Durasi tatap muka sesuai jadwal</td><td>:</td><td>' + esc(durasiTxt(t.menit)) + '</td></tr>' +
        '<tr><td>Materi sesuai RPS</td><td>:</td><td>' + esc(rpsTxt) + '</td></tr>' +
        '<tr><td>Rata-rata kehadiran mahasiswa</td><td>:</td><td>' + esc(pct(t.rataHadir)) + '</td></tr>' +
        (t.dicatatAdmin ? '<tr><td>Dicatat oleh admin prodi</td><td>:</td><td>' + t.dicatatAdmin + ' pertemuan</td></tr>' : '') +
        (t.kurang.length ? '<tr><td>Belum terlaksana sesuai jadwal</td><td>:</td><td>' + esc(ketKurang(d)) + '</td></tr>' : '') + '</table>' +
        ttdLaporan(L, 'Dosen yang bersangkutan,', d.nama) + kakiLaporan(L) + '</section>';
    });
    return out;
  }

  function xlLaporan(L) {
    return loadExcelJS().then(function (ExcelJS) {
      var wb = new ExcelJS.Workbook(); wb.creator = 'SIMPRESENSI';
      var sheet = function (nama, judul, rows) {
        var ws = wb.addWorksheet(nama);
        ws.addRow([judul]).font = { bold: true, size: 13 };
        ws.addRow(['Bulan ' + L.bulanTxt + ' · Semester ' + L.periodeTxt + ' · Magister Teknik Sipil FT Universitas Janabadra']).font = { italic: true, color: { argb: 'FF5D6B7C' } };
        ws.addRow([]);
        var h = ws.addRow(rows[0]); h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        h.eachCell(function (c) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F3B5F' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
        rows.slice(1).forEach(function (r) { ws.addRow(r).alignment = { vertical: 'top', wrapText: true }; });
        ws.columns.forEach(function (c, i) { c.width = Math.min(50, Math.max(8, rows.reduce(function (a, r) { return Math.max(a, String(r[i] === null || r[i] === undefined ? '' : r[i]).length); }, 0) + 2)); });
        ws.views = [{ state: 'frozen', ySplit: 4 }];
      };
      sheet('Ringkasan', 'REKAPITULASI KEHADIRAN MENGAJAR DOSEN', [['Username', 'Nama dosen', 'Mata kuliah', 'Jadwal bulan ini', 'Mengajar', 'Sesuai jadwal', 'Di luar jadwal', 'Sebagai pengganti', 'Sesuai RPS', 'Dicatat admin', 'Durasi terjadwal (menit)', 'Rata-rata hadir mhs (%)', 'Keterangan']]
        .concat(L.dosen.map(function (d) { var t = d.total; return [d.username, d.nama, d.mk.map(function (m) { return m.nama + (m.peran === 'Dosen pengganti' ? ' (pengganti)' : ''); }).join('; '), t.jadwal, t.mengajar, t.terjadwal, t.kuliahPengganti, t.sebagaiPengganti, t.sesuaiRps, t.dicatatAdmin, t.menit, t.rataHadir, ketKurang(d)]; })));
      var rinci = [['Username', 'Nama dosen', 'Tanggal', 'Hari', 'Kode MK', 'Mata kuliah', 'SKS', 'Pertemuan ke', 'Jam', 'Jenis', 'Metode', 'Materi', 'Sesuai RPS', 'Hadir', 'Peserta', 'Bersama', 'Dosen pengganti', 'Dicatat admin', 'Keterangan']];
      L.dosen.forEach(function (d) { d.sesi.forEach(function (s) { rinci.push([d.username, d.nama, s.tanggal, s.hari, s.kode, s.nama, s.sks, s.ke, s.jam, s.jenis, s.metode, s.materi, s.sesuaiRps ? 'Ya' : 'Tidak', s.hadir, s.peserta, s.bersama.join(', '), s.pengganti ? 'Ya' : '', s.dicatatAdmin ? 'Ya' : '', [s.alasan, s.catatan].filter(Boolean).join('; ')]); }); });
      sheet('Rincian pertemuan', 'RINCIAN PERTEMUAN PER DOSEN', rinci);
      return wb.xlsx.writeBuffer().then(function (buf) {
        unduh(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'laporan_dosen_' + L.bulan + (L.dosenDipilih ? '_' + L.dosenDipilih : '') + '.xlsx');
      });
    });
  }

  // ------------------------------------------------------------ RPS
  function viewRps(mk) {
    mk = mk ? decodeURIComponent(mk) : '';
    var list = M().mk.filter(function (m) { return m.kuliah; });
    if (!mk && list.length) mk = list[0].kunci;
    return api('rps', { mk: mk }).then(function (R) {
      var m = mkBy(mk) || { nama: mk, kode: mk };
      var bisaUbah = isAdmin() || isDosen();
      var grup = {}; list.forEach(function (x) { (grup[x.konsentrasi] = grup[x.konsentrasi] || []).push(x); });
      var html = '<div class="page-head"><div><h1>Rencana Pembelajaran Semester</h1><p>Materi per pertemuan yang menjadi acuan presensi. Dosen pengampu dan admin dapat memperbarui RPS.</p></div></div>' +
        '<div class="rps-layout"><aside class="card mk-list">' + ['M', 'S', 'T', 'MST'].filter(function (k) { return grup[k]; }).map(function (k) {
          return '<div class="mk-grp">' + esc(namaKons(k)) + '</div>' + grup[k].map(function (x) {
            return '<a class="mk-it' + (x.kunci === mk ? ' on' : '') + '" href="#/rps/' + encodeURIComponent(x.kunci) + '"><span class="nm">' + esc(x.nama) + '</span><span class="st ' + (x.rps ? 'ok' : '') + '">' + (x.rps ? x.rps + ' pertemuan' : 'belum ada RPS') + '</span></a>';
          }).join('');
        }).join('') + '</aside><section class="card"><div class="toolbar"><div><b>' + esc(m.nama) + '</b><div class="small muted">' + esc(m.kode) + ' · ' + R.rows.length + ' pertemuan</div></div><span class="grow"></span>' +
        (bisaUbah ? '<button class="btn sm" id="btnEditRps">Ubah RPS</button>' : '') + '</div><div class="table-wrap" id="rpsBox"></div></section></div>';
      app.innerHTML = html;
      var tampil = function () {
        $('#rpsBox').innerHTML = R.rows.length ? '<table class="t compact"><thead><tr><th>Ke</th><th>CPMK</th><th>Pokok bahasan / materi</th><th>Metode</th><th>Media</th><th>Penilaian</th></tr></thead><tbody>' +
          R.rows.map(function (r) { return '<tr' + (r.ujian ? ' class="ujian"' : '') + '><td class="num"><b>' + r.ke + '</b>' + (r.ujian ? '<div class="tag-u">Ujian</div>' : '') + '</td><td class="small">' + esc(r.cpmk) + '</td><td>' + esc(r.materi) + '</td><td class="small">' + esc(r.metode) + '</td><td class="small">' + esc(r.media) + '</td><td class="small">' + esc(r.penilaian) + '</td></tr>'; }).join('') +
          '</tbody></table>' : '<div class="empty">RPS mata kuliah ini belum diisi.</div>';
      };
      var ubah = function () {
        var rows = R.rows.length ? R.rows : [{ ke: 1, cpmk: '', materi: '', metode: '', media: '', penilaian: '', ujian: false }];
        var baris = function (r) {
          return '<tr><td><input type="number" name="ke" min="1" max="24" value="' + esc(r.ke) + '" class="in-sm" style="width:60px"></td><td><input name="cpmk" class="in-sm" value="' + esc(r.cpmk) + '" style="width:90px"></td>' +
            '<td><textarea name="materi" rows="2" class="in-sm">' + esc(r.materi) + '</textarea></td><td><input name="metode" class="in-sm" value="' + esc(r.metode) + '"></td><td><input name="media" class="in-sm" value="' + esc(r.media) + '"></td>' +
            '<td><input name="penilaian" class="in-sm" value="' + esc(r.penilaian) + '"></td><td class="c"><input type="checkbox" name="ujian"' + (r.ujian ? ' checked' : '') + '></td><td><button type="button" class="btn sm link" data-del>✕</button></td></tr>';
        };
        $('#rpsBox').innerHTML = '<form id="fRps"><table class="t compact rps-edit"><thead><tr><th>Ke</th><th>CPMK</th><th>Materi</th><th>Metode</th><th>Media</th><th>Penilaian</th><th>Ujian</th><th></th></tr></thead><tbody>' + rows.map(baris).join('') + '</tbody></table>' +
          '<div class="row between pad-s"><button type="button" class="btn sm" id="btnAdd">+ Tambah pertemuan</button><div class="row"><button type="button" class="btn" id="btnBatal">Batal</button><button type="submit" class="btn primary" data-busy="Menyimpan…">Simpan RPS</button></div></div></form>';
        $('#btnAdd').onclick = function () { var n = $$('#fRps tbody tr').length + 1; $('#fRps tbody').insertAdjacentHTML('beforeend', baris({ ke: n, cpmk: '', materi: '', metode: '', media: '', penilaian: '', ujian: false })); };
        $('#btnBatal').onclick = tampil;
        $('#fRps').onclick = function (e) { if (e.target.closest('[data-del]')) e.target.closest('tr').remove(); };
        $('#fRps').onsubmit = function (e) {
          e.preventDefault();
          var data = $$('#fRps tbody tr').map(function (tr) {
            var g = function (n) { return $('[name=' + n + ']', tr); };
            return { ke: Number(g('ke').value), cpmk: g('cpmk').value, materi: g('materi').value, metode: g('metode').value, media: g('media').value, penilaian: g('penilaian').value, ujian: g('ujian').checked };
          });
          busy($('#fRps button[type=submit]'), function () {
            return api('simpanRps', { mk: mk, rows: data }).then(function (N) { R = N; toast('RPS disimpan.', 'ok'); return loadMeta(true).then(function () { viewRps(mk); }); });
          });
        };
      };
      tampil();
      if ($('#btnEditRps')) $('#btnEditRps').onclick = ubah;
    });
  }

  // ------------------------------------------------------------ PENGATURAN
  function viewPengaturan() {
    return loadMeta(true).then(function () {
      var st = M().pengaturan, pa = M().periodeAktif;
      var num = function (k, l, h, satuan) { return '<div class="field"><label class="f">' + esc(l) + '</label><div class="row" style="gap:8px;flex-wrap:nowrap"><input type="number" name="' + k + '" value="' + esc(st[k]) + '" style="max-width:120px">' + (satuan ? '<span class="small muted">' + esc(satuan) + '</span>' : '') + '</div>' + (h ? '<div class="hint">' + h + '</div>' : '') + '</div>'; };
      var txt = function (k, l, ph) { return '<div class="field"><label class="f">' + esc(l) + '</label><input type="text" name="' + k + '" value="' + esc(st[k] || '') + '" placeholder="' + esc(ph) + '"></div>'; };
      app.innerHTML = '<div class="page-head"><div><h1>Pengaturan</h1><p>Periode aktif mengikuti SIMJADWAL: <b>' + esc(plabel(pa)) + '</b>.</p></div></div>' +
        '<form id="fSet" class="stack" style="max-width:820px">' +
        '<section class="card pad"><h3>Kalender perkuliahan</h3><p class="small muted">Dipakai untuk menghitung rencana tanggal setiap pertemuan dan jumlah pertemuan yang <i>seharusnya</i> sudah berlangsung (dasar keaktifan dosen).</p>' +
        '<div class="grid2"><div class="field"><label class="f">Periode</label><select name="mulai_periode" id="selMP">' + opt(perList(), pa) + '</select></div>' +
        '<div class="field"><label class="f">Tanggal mulai kuliah</label><input type="date" name="mulai_tanggal" id="inMT" value="' + esc(st['mulai_' + pa] || '') + '"><div class="hint">Pertemuan ke-1 jatuh pada hari jadwal pertama sejak tanggal ini.</div></div></div>' +
        '<div class="field"><label class="f">Tanggal libur (tidak ada kuliah)</label><textarea name="libur" rows="2" placeholder="2026-12-25, 2027-01-01">' + esc(st.libur) + '</textarea><div class="hint">Format TTTT-BB-HH, dipisah koma. Pertemuan pada tanggal ini bergeser ke minggu berikutnya.</div></div></section>' +
        '<section class="card pad"><h3>Aturan presensi</h3><div class="grid2">' +
        num('min_hadir', 'Kehadiran minimal mahasiswa', 'Batas untuk menandai mahasiswa yang kurang hadir.', '%') +
        num('kode_menit', 'Kode presensi berlaku', 'Dihitung sejak dosen membuka sesi. Dosen dapat menutup lebih awal.', 'menit') +
        num('buka_menit', 'Sesi terjadwal boleh dibuka', 'Sebelum jam mulai di SIMJADWAL. Di luar jendela jadwal, sesi tercatat sebagai kuliah pengganti.', 'menit sebelumnya') +
        num('terlambat_menit', 'Mahasiswa dianggap terlambat setelah', '', 'menit') +
        num('izin_hari', 'Batas pengajuan izin dan input susulan', 'Untuk mahasiswa (izin/sakit) dan dosen (pertemuan yang lupa dicatat).', 'hari') +
        num('angkatan_selisih', 'Saran plotting: angkatan ≥ tahun periode −', 'Hanya untuk tombol saran di Plotting Mahasiswa. Mis. 1 → pada 2026/2027 disarankan angkatan 2025 dan 2026.', '') +
        num('target_default', 'Jumlah pertemuan bila MK belum ber-RPS', '', 'pertemuan') +
        '</div></section>' +
        '<section class="card pad"><h3>Tanda tangan laporan bulanan</h3><p class="small muted">Dicetak di bagian bawah laporan kehadiran mengajar dosen (menu Laporan).</p><div class="grid2">' +
        txt('ttd_kota', 'Kota', 'Yogyakarta') + txt('ttd_jabatan', 'Jabatan penanda tangan', 'Ketua Program Studi Magister Teknik Sipil') +
        txt('ttd_nama', 'Nama lengkap dan gelar', 'Kosongkan bila ingin ditulis tangan') + txt('ttd_nomor', 'Nomor induk', 'mis. NIK. 1234567') +
        '</div></section><div class="row" style="justify-content:flex-end"><button class="btn primary" type="submit" data-busy="Menyimpan…">Simpan pengaturan</button></div></form>';
      $('#selMP').onchange = function () { $('#inMT').value = st['mulai_' + this.value] || ''; };
      $('#fSet').onsubmit = function (e) {
        e.preventDefault();
        busy($('#fSet button[type=submit]'), function () {
          return api('simpanPengaturan', formData($('#fSet'))).then(function (m) { S.meta = m; sessionStorage.setItem('simpresensi_meta', JSON.stringify(m)); toast('Pengaturan disimpan.', 'ok'); viewPengaturan(); });
        });
      };
    });
  }

  // ------------------------------------------------------------ AKUN
  function viewAkun() {
    var u = S.user, peran = { admin: 'Admin Prodi', dosen: 'Dosen', pimpinan: 'Pimpinan (pemantauan)', mahasiswa: 'Mahasiswa' }[u.role] || u.role;
    app.innerHTML = '<div class="page-head"><div><h1>Akun</h1><p>Akun SIMPRESENSI sama dengan akun SIMTESIS.</p></div></div>' +
      '<section class="card pad" style="max-width:640px"><dl class="kv"><dt>Nama</dt><dd>' + esc(u.nama) + '</dd><dt>Username</dt><dd>' + esc(u.username) + '</dd>' +
      '<dt>Peran</dt><dd><span class="role-chip ' + esc(u.role) + '">' + esc(peran) + '</span></dd>' + (u.konsentrasi ? '<dt>Konsentrasi</dt><dd>' + esc(u.konsentrasi) + '</dd>' : '') +
      (u.angkatan ? '<dt>Angkatan</dt><dd>' + esc(u.angkatan) + '</dd>' : '') + (u.email ? '<dt>Email</dt><dd>' + esc(u.email) + '</dd>' : '') + '</dl>' +
      '<div class="alert info">Password, nama, konsentrasi, dan angkatan diubah melalui SIMTESIS. Perubahan berlaku di SIMPRESENSI saat login berikutnya.</div>' +
      '<div class="row" style="margin-top:14px">' + (M().simtesisUrl ? '<a class="btn primary" href="' + esc(M().simtesisUrl) + '" target="_blank" rel="noopener">Buka SIMTESIS ↗</a>' : '') +
      (M().simjadwalUrl ? '<a class="btn" href="' + esc(M().simjadwalUrl) + '" target="_blank" rel="noopener">Jadwal kuliah (SIMJADWAL) ↗</a>' : '') + '</div></section>';
  }

  // ------------------------------------------------------------ modal
  function modal(html, onSubmit) {
    var m = $('#modal');
    m.innerHTML = '<div class="card box">' + html + '</div>';
    m.hidden = false;
    var close = function () { m.hidden = true; m.innerHTML = ''; };
    m.onclick = function (e) { if (e.target === m || e.target.closest('[data-close]')) close(); };
    m.onchange = null;
    var f = $('form', m);
    if (f) f.onsubmit = function (e) {
      e.preventDefault();
      var btn = e.submitter && e.submitter.type === 'submit' ? e.submitter : $('button[type=submit]', f);
      busy(btn, function () { return onSubmit(formData(f), btn && btn.value).then(function (keep) { if (keep !== true) close(); }); });
    };
    var first = $('input:not([type=checkbox]):not([type=radio]),select', m); if (first) first.focus();
    return m;
  }

  window.addEventListener('hashchange', router);
  router();
})();
