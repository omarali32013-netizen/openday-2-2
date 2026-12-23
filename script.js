'use strict';

/* =========================================================================
   🔥 إعدادات Firebase (مربوطة بمشروعك openday-2-2 مجاناً بدون Storage)
   ========================================================================= */
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA8bjjVMwfkrhetz89GkKL_cxY5Lip1QGg",
  authDomain: "openday-2-2.firebaseapp.com",
  projectId: "openday-2-2",
  storageBucket: "openday-2-2.firebasestorage.app",
  messagingSenderId: "1094356387776",
  appId: "1:1094356387776:web:9a13f4e382abf4cf7c2a25",
  measurementId: "G-8VET14NXQJ"
};

let isLive = false, db = null, dbErrorShown = false;
try {
  if (FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.apiKey !== "PASTE_HERE" && window.firebase && firebase.firestore) {
    firebase.initializeApp(FIREBASE_CONFIG);
    db = firebase.firestore();
    isLive = true;
  }
} catch (e) { console.warn("Firebase init skipped:", e); }

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const shuffle = a => [...a].sort(() => Math.random() - .5);
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const cleanText = s => String(s || '').trim().replace(/\s+/g, ' ');
const safeMediaUrl = u => {
  const s = String(u || '').trim();
  return /^(https?:\/\/|data:(image|video)\/)/i.test(s) ? s : '';
};
const safeHttpUrl = u => {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
};

function getDeviceId() {
  let id = store.get('od_device_id', '');
  if (!id) {
    id = 'd_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
    store.set('od_device_id', id);
  }
  return id;
}

function getVisitorName() {
  return cleanText(store.get('od_visitor_name', ''));
}

function fmtTime(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('ar-EG', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch (e) { return '—'; }
}

function toast(msg) {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3000);
}

/* ===== ضغط الصور تلقائياً عشان تتحفظ مجاناً جوه Firestore (أقل من 1 MiB) ===== */
const FIRESTORE_SAFE_DATA_URL_MAX = 720000; // ~703 KiB (أقل بكثير من حد 1 MiB في Firestore)
const MAX_TINY_VIDEO_BYTES = 500 * 1024;    // 500 KB للرفع المباشر كفيديو

function readFileAsDataUrl(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => rej(fr.error || new Error('read_failed'));
    fr.readAsDataURL(file);
  });
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('image_load_failed'));
    img.src = src;
  });
}

async function compressImageToDataURL(file, maxBytes = FIRESTORE_SAFE_DATA_URL_MAX) {
  const rawUrl = await readFileAsDataUrl(file);
  // لو الصورة صغيرة أصلاً ومناسبة (أقل من ~450KB كـ dataURL) ممكن نخليها، لكن نحولها JPEG لضمان التوافق
  const img = await loadImage(rawUrl);
  const attempts = [
    [1080, 0.78],
    [960, 0.70],
    [840, 0.62],
    [720, 0.54],
    [600, 0.46],
    [480, 0.40]
  ];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  let lastUrl = rawUrl;

  for (const [maxDim, quality] of attempts) {
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (w > maxDim || h > maxDim) {
      if (w >= h) { h = Math.round((h * maxDim) / w); w = maxDim; }
      else { w = Math.round((w * maxDim) / h); h = maxDim; }
    }
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    lastUrl = canvas.toDataURL('image/jpeg', quality);
    if (lastUrl.length <= maxBytes) return lastUrl;
  }
  if (lastUrl.length > 900000) throw new Error('image_too_large');
  return lastUrl;
}

/* تحويل روابط YouTube / Google Drive إلى embed إن أمكن */
function parseExternalVideo(url) {
  const safe = safeHttpUrl(url);
  if (!safe) return null;
  // YouTube
  let m = safe.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{11})/);
  if (m) return { type: 'iframe', embedUrl: `https://www.youtube.com/embed/${m[1]}`, openUrl: safe };
  // Google Drive
  m = safe.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/);
  if (m) return { type: 'iframe', embedUrl: `https://drive.google.com/file/d/${m[1]}/preview`, openUrl: safe };
  return { type: 'link', openUrl: safe };
}

function handleFirestoreError(err, context) {
  console.warn(`Firestore error (${context}):`, err);
  const code = err && err.code ? err.code : '';
  if (code === 'permission-denied' || code === 'not-found') {
    const pill = $('#liveStatusPill');
    if (pill) { pill.className = 'live-pill err'; pill.textContent = 'فعّل Firestore!'; }
    if (!dbErrorShown && $('main')) {
      dbErrorShown = true;
      $('main').insertAdjacentHTML('afterbegin', `
        <div class="db-banner" role="alert">
          ⚠️ قاعدة البيانات لسه مش مفعّلة أو الصلاحيات مقفولة في Firebase!
          افتح <strong>console.firebase.google.com</strong> ← مشروع <strong>openday-2-2</strong> ←
          <strong>Databases &amp; Storage</strong> ← <strong>Firestore</strong> ← <strong>Add database</strong> ← اختار <strong>Test mode</strong> واضغط <strong>Create</strong>.
        </div>`);
    }
  }
}

function friendlyErrMsg(err) {
  const code = err && err.code ? err.code : '';
  if (code === 'permission-denied') return 'تأكد إنك فعّلت Firestore Database على Test mode في Firebase!';
  if (code === 'not-found') return 'لسه ما أنشأتش Firestore Database في مشروعك على Firebase!';
  if (err && err.message === 'image_too_large') return 'حجم الصورة كبير جداً، جرب صورة تانية أصغر شوية.';
  if (err && err.message === 'image_load_failed') return 'المتصفح ما قدرش يقرأ الصورة دي (لو هي HEIC حولها JPG/PNG).';
  return 'حصل خطأ في الحفظ، اتأكد من الإنترنت وتفعيل Firestore على Test mode.';
}

/* ===== الحالة المشتركة للكشف والعداد ===== */
const liveState = { visitors: [], bringing: [], totalVisits: 0 };
const stateListeners = [];
const notifyState = () => stateListeners.forEach(fn => fn());

function buildRoster() {
  const byKey = new Map();
  const findOrCreate = (key, name) => {
    const k = key || ('n_' + cleanText(name).toLowerCase());
    if (!byKey.has(k)) {
      byKey.set(k, { key: k, name: cleanText(name) || 'بدون اسم', items: [], visitsCount: 0, lastSeen: 0 });
    }
    return byKey.get(k);
  };

  liveState.visitors.forEach(v => {
    const nm = cleanText(v.name);
    if (!nm) return;
    const key = v.deviceId || v.id || ('n_' + nm.toLowerCase());
    const row = findOrCreate(key, nm);
    row.name = nm;
    row.visitsCount = Math.max(row.visitsCount, Number(v.visitsCount) || 1);
    row.lastSeen = Math.max(row.lastSeen, Number(v.lastSeen || v.firstSeen) || 0);
    if (cleanText(v.item)) {
      const entryTxt = `${cleanText(v.item)}${v.cat ? ` (${cleanText(v.cat)})` : ''}`;
      if (!row.items.includes(entryTxt)) row.items.push(entryTxt);
    }
  });

  liveState.bringing.forEach(b => {
    const nm = cleanText(b.name), it = cleanText(b.item);
    if (!nm || !it) return;
    let target = null;
    if (b.deviceId && byKey.has(b.deviceId)) target = byKey.get(b.deviceId);
    if (!target) {
      for (const r of byKey.values()) {
        if (cleanText(r.name).toLowerCase() === nm.toLowerCase()) { target = r; break; }
      }
    }
    if (!target) {
      target = findOrCreate(b.deviceId || ('n_' + nm.toLowerCase()), nm);
      target.visitsCount = Math.max(target.visitsCount, 1);
    }
    const entryTxt = `${it}${b.cat ? ` (${cleanText(b.cat)})` : ''}`;
    if (!target.items.includes(entryTxt)) target.items.push(entryTxt);
    target.lastSeen = Math.max(target.lastSeen, Number(b.createdAt) || 0);
  });

  return [...byKey.values()].sort((a, b) => {
    if ((b.items.length > 0) !== (a.items.length > 0)) return b.items.length - a.items.length;
    return (b.lastSeen || 0) - (a.lastSeen || 0);
  });
}

function updateStatCounters() {
  const roster = buildRoster();
  const reg = roster.length;
  const confirmed = roster.filter(r => r.items.length > 0).length;
  const pending = reg - confirmed;
  const itemsCount = liveState.bringing.length || roster.reduce((s, r) => s + r.items.length, 0);
  const visits = Math.max(liveState.totalVisits, reg);

  if ($('#statRegistered')) $('#statRegistered').textContent = reg;
  if ($('#statVisits')) $('#statVisits').textContent = visits;
  if ($('#statConfirmed')) $('#statConfirmed').textContent = confirmed;
  if ($('#statPending')) $('#statPending').textContent = pending;
  if ($('#statItems')) $('#statItems').textContent = itemsCount;
}
stateListeners.push(updateStatCounters);

/* ===== مزامنة البيانات (Firestore مجاناً أو localStorage) ===== */
function initSharedData() {
  if (isLive) {
    db.collection('visitors').onSnapshot(snap => {
      liveState.visitors = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      notifyState();
    }, err => handleFirestoreError(err, 'visitors'));

    db.collection('bringing').orderBy('createdAt', 'desc').onSnapshot(snap => {
      liveState.bringing = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      notifyState();
    }, err => handleFirestoreError(err, 'bringing'));

    db.collection('stats').doc('visits').onSnapshot(snap => {
      liveState.totalVisits = snap.exists ? (Number(snap.data().count) || 0) : 0;
      notifyState();
    }, err => handleFirestoreError(err, 'stats'));
  } else {
    liveState.visitors = store.get('od_visitors', []);
    liveState.bringing = store.get('od_bringing', []);
    liveState.totalVisits = Number(store.get('od_total_visits', 0)) || 0;
    notifyState();
  }
}

async function registerVisitor(name, item = '', cat = '🍔 أكل', isNewSession = true) {
  const cleanName = cleanText(name);
  const cleanItem = cleanText(item);
  if (!cleanName) return;

  const deviceId = getDeviceId();
  const now = Date.now();
  store.set('od_visitor_name', cleanName);
  updateUserPill();
  autofillNameInputs();

  if (isLive) {
    const vRef = db.collection('visitors').doc(deviceId);
    const payload = {
      name: cleanName,
      deviceId,
      lastSeen: now
    };
    if (!store.get('od_first_seen_saved', false)) {
      payload.firstSeen = now;
      store.set('od_first_seen_saved', true);
    }
    if (isNewSession) payload.visitsCount = firebase.firestore.FieldValue.increment(1);
    if (cleanItem) { payload.item = cleanItem; payload.cat = cat; }
    await vRef.set(payload, { merge: true });

    if (cleanItem) {
      const dup = liveState.bringing.some(b =>
        cleanText(b.item).toLowerCase() === cleanItem.toLowerCase() &&
        (b.deviceId === deviceId || cleanText(b.name).toLowerCase() === cleanName.toLowerCase())
      );
      if (!dup) {
        await db.collection('bringing').add({ name: cleanName, item: cleanItem, cat, deviceId, createdAt: now });
      }
    }
  } else {
    const visitors = store.get('od_visitors', []);
    let existing = visitors.find(v => v.deviceId === deviceId);
    if (existing) {
      existing.name = cleanName;
      existing.lastSeen = now;
      if (isNewSession) existing.visitsCount = (existing.visitsCount || 1) + 1;
      if (cleanItem) { existing.item = cleanItem; existing.cat = cat; }
    } else {
      existing = { deviceId, name: cleanName, item: cleanItem, cat, firstSeen: now, lastSeen: now, visitsCount: 1 };
      visitors.unshift(existing);
    }
    store.set('od_visitors', visitors);
    liveState.visitors = visitors;

    if (cleanItem) {
      const bringing = store.get('od_bringing', []);
      const dup = bringing.some(b =>
        cleanText(b.item).toLowerCase() === cleanItem.toLowerCase() &&
        (b.deviceId === deviceId || cleanText(b.name).toLowerCase() === cleanName.toLowerCase())
      );
      if (!dup) {
        bringing.unshift({ name: cleanName, item: cleanItem, cat, deviceId, createdAt: now });
        store.set('od_bringing', bringing);
        liveState.bringing = bringing;
      }
    }
    notifyState();
  }
}

async function trackSessionVisit() {
  if (sessionStorage.getItem('od_session_counted')) return;
  sessionStorage.setItem('od_session_counted', '1');
  if (isLive) {
    try {
      await db.collection('stats').doc('visits').set(
        { count: firebase.firestore.FieldValue.increment(1), updatedAt: Date.now() },
        { merge: true }
      );
    } catch (e) { handleFirestoreError(e, 'trackSessionVisit'); }
  } else {
    const next = (Number(store.get('od_total_visits', 0)) || 0) + 1;
    store.set('od_total_visits', next);
    liveState.totalVisits = next;
    notifyState();
  }
  const savedName = getVisitorName();
  if (savedName) {
    try { await registerVisitor(savedName, '', '🍔 أكل', true); } catch (e) {}
  }
}

function autofillNameInputs() {
  const name = getVisitorName();
  if (!name) return;
  ['#bName', '#eName'].forEach(sel => {
    const el = $(sel);
    if (el && !el.value.trim()) el.value = name;
  });
}

/* ===== 1) الإطار المشترك ===== */
const PAGES = [
  ['index.html', 'الرئيسية'],
  ['roster.html', 'الكشف والعدد 📋'],
  ['contest.html', 'مسابقة الأكل 🏆'],
  ['quiz.html', 'أسئلة الأكل'],
  ['builder.html', 'ابني أكلتك'],
  ['gallery.html', 'ألبوم الصور']
];

function updateUserPill() {
  const pill = $('#userPill');
  if (!pill) return;
  const name = getVisitorName();
  pill.innerHTML = name
    ? `<i class="fa-solid fa-user"></i> ${esc(name)}`
    : `<i class="fa-solid fa-user-plus"></i> سجّل اسمك`;
}

function buildChrome() {
  const cur = location.pathname.split('/').pop() || 'index.html';
  const links = PAGES.map(([h, t]) => `<a href="${h}"${h === cur ? ' class="active"' : ''}>${t}</a>`).join('');
  const statusBadge = isLive
    ? `<span class="live-pill" id="liveStatusPill">● متصل لايف</span>`
    : `<span class="live-pill local" id="liveStatusPill" title="وضع محلي للتجربة">وضع محلي</span>`;

  document.body.insertAdjacentHTML('afterbegin', `
  <header class="navbar">
    <a class="brand" href="index.html"><i class="fa-solid fa-champagne-glasses"></i><span>Open Day — 2/2</span></a>
    <button class="icon-btn nav-toggle" id="navToggle" type="button" aria-label="القائمة"><i class="fa-solid fa-bars"></i></button>
    <nav class="nav-links" id="navLinks">${links}
      <span class="tools">
        <button class="user-pill" id="userPill" type="button" title="اضغط لتعديل اسمك أو إضافة الصنف"></button>
        ${statusBadge}
        <button class="icon-btn" id="btnTheme" type="button" title="الوضع الليلي"><i class="fa-solid fa-moon"></i></button>
      </span>
    </nav>
  </header>`);
  document.body.insertAdjacentHTML('beforeend', `
  <footer class="footer">حفلة وأوبن داي فصل 2/2 🎉 | بخطوط ثمانية — يوم كله ضحك وأكل وذكريات حلوة!</footer>`);
  updateUserPill();
}

function initTheme() {
  const apply = t => { document.documentElement.dataset.theme = t; $('#btnTheme i').className = 'fa-solid ' + (t === 'dark' ? 'fa-sun' : 'fa-moon'); };
  apply(store.get('od_theme', 'dark'));
  $('#btnTheme').addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    store.set('od_theme', t); apply(t);
  });
}

/* ===== نافذة الترحيب وتسجيل الاسم (تظهر أول مرة فقط أو عند تعديل الاسم) ===== */
function initWelcomeModal() {
  document.body.insertAdjacentHTML('beforeend', `
  <div class="modal" id="welcomeModal" role="dialog" aria-modal="true" aria-labelledby="welcomeTitle">
    <div class="glass welcome-card">
      <div style="text-align:center">
        <span class="badge"><i class="fa-solid fa-hand-peace"></i> أهلاً بك في فصل 2/2</span>
        <h2 id="welcomeTitle">سجّل اسمك قبل ما تدخل 🎉</h2>
        <p class="sub">عشان نجمع أسماء اللي دخلوا والعدد، ونعرف كل واحد هيجيب معاه إيه بكرة.</p>
      </div>
      <form class="welcome-form" id="welcomeForm">
        <label for="wName">اسمك (مطلوب) *</label>
        <input class="field" id="wName" placeholder="مثال: عمر علي" required maxlength="35" autocomplete="name">
        <label for="wItem">هتجيب معاك إيه بكرة؟ (اختياري)</label>
        <input class="field" id="wItem" placeholder="مثال: بيتزا / بيبسي / دونات / لسه بفكر..." maxlength="60">
        <label for="wCat">التصنيف</label>
        <select id="wCat">
          <option value="🍔 أكل">🍔 أكل</option>
          <option value="🍩 حلويات">🍩 حلويات</option>
          <option value="🥤 مشروبات">🥤 مشروبات</option>
          <option value="🍟 سناكس">🍟 سناكس</option>
        </select>
        <button class="btn hot" type="submit" id="wSubmit"><i class="fa-solid fa-door-open"></i> احفظ وادخل للموقع</button>
      </form>
      <p class="welcome-hint">تقدر تغيّر اسمك أو تضيف صنف تاني في أي وقت من الشريط فوق.</p>
    </div>
  </div>`);

  const modal = $('#welcomeModal');
  const openModal = (prefill = false) => {
    if (prefill) $('#wName').value = getVisitorName();
    modal.classList.add('open');
    setTimeout(() => $('#wName').focus(), 80);
  };

  $('#userPill').addEventListener('click', () => openModal(true));

  modal.addEventListener('click', e => {
    if (e.target === modal && getVisitorName()) modal.classList.remove('open');
  });

  $('#welcomeForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = cleanText($('#wName').value);
    const item = cleanText($('#wItem').value);
    const cat = $('#wCat').value;
    if (!name) { toast('اكتب اسمك الأول عشان نكمّل 😊'); return; }
    const btn = $('#wSubmit'), old = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'جارٍ التسجيل...';
    try {
      const alreadyHadName = !!getVisitorName();
      await registerVisitor(name, item, cat, !alreadyHadName);
      $('#wItem').value = '';
      modal.classList.remove('open');
      toast(item ? `أهلاً يا ${name}! اتسجلت إنت و"${item}" 🎉` : `أهلاً بيك يا ${name}! منوّر Open Day 🎉`);
    } catch (err) {
      handleFirestoreError(err, 'welcomeForm');
      toast(friendlyErrMsg(err));
    } finally {
      btn.disabled = false; btn.innerHTML = old;
    }
  });

  if (!getVisitorName()) openModal(false);
}

/* ===== 2) العداد التنازلي (بكرة الخميس 24 ديسمبر 2026 الساعة 8:00 ص بتوقيت السعودية) ===== */
function initCountdown() {
  const target = new Date('2026-12-24T08:00:00+03:00');
  const tick = () => {
    const diff = target - new Date();
    if (diff <= 0) {
      $('#cdDays').textContent = '00'; $('#cdHours').textContent = '00';
      $('#cdMins').textContent = '00'; $('#cdSecs').textContent = '00';
      $('#cdStatus').textContent = 'الحفلة بدأت! انطلقوا يا أبطال 2/2 🎉';
      return;
    }
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    $('#cdDays').textContent = String(d).padStart(2, '0');
    $('#cdHours').textContent = String(h).padStart(2, '0');
    $('#cdMins').textContent = String(m).padStart(2, '0');
    $('#cdSecs').textContent = String(s).padStart(2, '0');
  };
  tick(); setInterval(tick, 1000);
}

/* ===== 3) قسم "مين هيجيب إيه؟" (لايف عبر Firestore) ===== */
function initBringList() {
  const listEl = $('#bringList');
  autofillNameInputs();

  const render = () => {
    const items = liveState.bringing;
    if (!items.length) {
      listEl.innerHTML = `<div class="glass empty-state" style="grid-column:1/-1;padding:24px"><p>لسه مفيش حد سجّل هيجيب إيه.. كن أول واحد! 🍔</p></div>`;
      return;
    }
    listEl.innerHTML = items.map(it => `
      <article class="glass bring-item">
        <span class="tag">${esc(it.cat)}</span>
        <h4>${esc(it.name)}</h4>
        <p>${esc(it.item)}</p>
      </article>`).join('');
  };

  stateListeners.push(render);
  render();

  $('#bringForm').addEventListener('submit', async e => {
    e.preventDefault();
    const name = cleanText($('#bName').value), item = cleanText($('#bItem').value), cat = $('#bCat').value;
    if (!name || !item) return;
    const btn = $('#bSubmit'); btn.disabled = true;
    try {
      await registerVisitor(name, item, cat, false);
      $('#bItem').value = '';
      $('#bName').value = name;
      toast('تمت الإضافة بنجاح! الكل شايفها في الكشف دلوقتي 🎉');
    } catch (err) {
      handleFirestoreError(err, 'bringForm');
      toast(friendlyErrMsg(err));
    } finally { btn.disabled = false; }
  });
}

/* ===== 3-ب) صفحة الكشف والعدد (roster.html) ===== */
function initRosterPage() {
  let filter = 'all';
  const body = $('#rosterBody'), empty = $('#rosterEmpty');

  const getFiltered = () => {
    const q = cleanText($('#rosterSearch').value).toLowerCase();
    return buildRoster().filter(r => {
      if (filter === 'ready' && !r.items.length) return false;
      if (filter === 'pending' && r.items.length > 0) return false;
      if (q) {
        const hay = (r.name + ' ' + r.items.join(' ')).toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  };

  const render = () => {
    const rows = getFiltered();
    empty.hidden = rows.length > 0;
    body.innerHTML = rows.map((r, i) => `
      <tr>
        <td><strong>${i + 1}</strong></td>
        <td><strong>${esc(r.name)}</strong></td>
        <td>${r.items.length ? esc(r.items.join(' + ')) : '<span style="color:var(--muted)">لسه ما حددش</span>'}</td>
        <td>${r.items.length ? '<span class="status-ok">✅ جاهز</span>' : '<span class="status-pending">⏳ لم يحدد</span>'}</td>
        <td>${r.visitsCount || 1}</td>
        <td style="color:var(--muted);font-size:.86rem">${esc(fmtTime(r.lastSeen))}</td>
      </tr>`).join('');
  };

  stateListeners.push(render);
  render();

  $('#rosterFilterTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-filter]'); if (!b) return;
    $$('#rosterFilterTabs .chipf').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    filter = b.dataset.filter;
    render();
  });

  $('#rosterSearch').addEventListener('input', render);

  $('#copyWhatsappBtn').addEventListener('click', async () => {
    const roster = buildRoster();
    const confirmed = roster.filter(r => r.items.length > 0).length;
    const lines = [
      '📋 *كشف Open Day — فصل 2/2*',
      `👥 إجمالي المسجلين: ${roster.length} | ✅ حددوا هيجيبوا إيه: ${confirmed} | 👀 الزيارات: ${Math.max(liveState.totalVisits, roster.length)}`,
      ''
    ];
    roster.forEach((r, i) => {
      lines.push(`${i + 1}. *${r.name}* — ${r.items.length ? r.items.join(' + ') : 'لسه ما حددش'}`);
    });
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('تم نسخ الكشف! الصقه على واتساب دلوقتي ✅');
    } catch (e) {
      const ta = document.createElement('textarea'); ta.value = text;
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      toast('تم نسخ الكشف لواتساب ✅');
    }
  });

  $('#exportCsvBtn').addEventListener('click', () => {
    const roster = buildRoster();
    const csvCell = v => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const header = ['م', 'الاسم', 'هيجيب إيه', 'الحالة', 'عدد مرات الدخول', 'آخر دخول'];
    const csvRows = [header.map(csvCell).join(',')];
    roster.forEach((r, i) => {
      csvRows.push([
        i + 1,
        r.name,
        r.items.length ? r.items.join(' + ') : 'لسه ما حددش',
        r.items.length ? 'جاهز' : 'لم يحدد',
        r.visitsCount || 1,
        fmtTime(r.lastSeen)
      ].map(csvCell).join(','));
    });
    const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'كشف-اوبن-داي-2-2.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('تم تحميل ملف Excel بنجاح! 📊');
  });

  $('#printRosterBtn').addEventListener('click', () => window.print());
}

/* ===== 4) مسابقة أكتر واحد أكل (مجاناً جوه Firestore بدون Storage!) ===== */
function openLocalDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open('OpenDayLocalMediaDB', 2);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains('photos')) idb.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
      if (!idb.objectStoreNames.contains('contest')) idb.createObjectStore('contest', { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}

async function initContest() {
  autofillNameInputs();
  const myDeviceId = getDeviceId();
  const grid = $('#contestGrid'), empty = $('#contestEmpty'), errBox = $('#eError');
  const idb = isLive ? null : await openLocalDB();

  const showErr = msg => {
    if (!errBox) return;
    if (!msg) { errBox.hidden = true; errBox.textContent = ''; }
    else { errBox.hidden = false; errBox.textContent = msg; }
  };

  const renderMedia = en => {
    if (en.mediaType === 'external_video' && en.externalUrl) {
      const parsed = parseExternalVideo(en.externalUrl);
      if (parsed && parsed.type === 'iframe') {
        return `<div class="embed-wrap"><iframe src="${esc(parsed.embedUrl)}" allowfullscreen loading="lazy" allow="autoplay; encrypted-media"></iframe></div>`;
      }
      if (parsed && parsed.openUrl) {
        return `<a class="video-link-box" href="${esc(parsed.openUrl)}" target="_blank" rel="noopener noreferrer">
          <i class="fa-solid fa-circle-play"></i>
          <strong>مشاهدة فيديو الإثبات 🎬</strong>
          <span class="tag" style="background:rgba(255,255,255,.18);color:#fff">افتح الرابط</span>
        </a>`;
      }
    }
    const src = safeMediaUrl(en.mediaUrl);
    if (en.isVideo) {
      return `<video src="${esc(src)}" controls playsinline></video>`;
    }
    return `<img src="${esc(src)}" alt="إثبات ${esc(en.name)}">`;
  };

  const render = entries => {
    empty.hidden = entries.length > 0;
    grid.innerHTML = entries.map(en => {
      const canDel = en.deviceId && en.deviceId === myDeviceId;
      const openLinkBtn = (en.mediaType === 'external_video' && safeHttpUrl(en.externalUrl))
        ? `<a href="${esc(safeHttpUrl(en.externalUrl))}" target="_blank" rel="noopener noreferrer" class="tag" style="width:fit-content">🔗 فتح رابط الفيديو</a>`
        : '';
      return `
        <article class="glass entry-card">
          <div class="entry-media">${renderMedia(en)}</div>
          <div class="entry-body">
            <span class="tag">متسابق 2/2 🏆</span>
            <h3>${esc(en.name)}</h3>
            <p style="color:var(--muted)">${esc(en.desc)}</p>
            ${openLinkBtn}
            <div class="entry-foot">
              <button class="vote-btn" type="button" data-vote="${esc(en.id)}">🔥 تصويت (<span>${Number(en.votes) || 0}</span>)</button>
              ${canDel ? `<button class="del-mini" type="button" data-del-entry="${esc(en.id)}" title="حذف مشاركتك"><i class="fa-solid fa-trash"></i> حذف</button>` : ''}
            </div>
          </div>
        </article>`;
    }).join('');
  };

  const loadLocal = () => new Promise(res => {
    const req = idb.transaction('contest', 'readonly').objectStore('contest').getAll();
    req.onsuccess = () => res((req.result || []).sort((a, b) => (b.votes || 0) - (a.votes || 0)));
  });

  if (isLive) {
    db.collection('contest').orderBy('votes', 'desc').onSnapshot(snap => {
      render(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, err => handleFirestoreError(err, 'contest'));
  } else {
    render(await loadLocal());
  }

  $('#contestForm').addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const name = cleanText($('#eName').value), desc = cleanText($('#eDesc').value);
    const file = $('#eFile').files[0];
    const videoUrl = cleanText($('#eVideoUrl').value);

    if (!name || !desc) { showErr('اكتب اسمك وأكلت إيه الأول.'); return; }
    if (!file && !videoUrl) { showErr('اختار صورة إثبات أو الصق رابط فيديو عشان تشارك في المسابقة!'); return; }
    if (videoUrl && !safeHttpUrl(videoUrl)) { showErr('رابط الفيديو لازم يبدأ بـ https:// أو http://'); return; }

    const btn = $('#eSubmit'), oldTxt = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'جارٍ التجهيز والحفظ...';

    try {
      let entryData = { name, desc, votes: 0, deviceId: myDeviceId, createdAt: Date.now() };

      if (file) {
        if (file.type.startsWith('image/')) {
          btn.textContent = 'جارٍ ضغط الصورة وحفظها...';
          const compressed = await compressImageToDataURL(file);
          entryData.mediaUrl = compressed;
          entryData.mediaType = 'image';
          entryData.isVideo = false;
        } else if (file.type.startsWith('video/')) {
          if (isLive && file.size > MAX_TINY_VIDEO_BYTES) {
            showErr('الفيديو ده أكبر من 500KB وقاعدة البيانات المجانية بتحفظ الصور والفيديوهات الصغيرة جداً بس. ارفعه على Google Drive أو YouTube والصق الرابط فوق، أو اختار صورة! 😊');
            return;
          }
          const rawVideo = await readFileAsDataUrl(file);
          if (isLive && rawVideo.length > 760000) {
            showErr('حجم الفيديو بعد التحويل أكبر من الحد المجاني. الصق رابط YouTube أو Google Drive في الخانة التانية أو اختار صورة.');
            return;
          }
          entryData.mediaUrl = rawVideo;
          entryData.mediaType = 'video';
          entryData.isVideo = true;
        } else {
          showErr('نوع الملف غير مدعوم. اختار صورة أو فيديو.');
          return;
        }
      } else {
        entryData.externalUrl = videoUrl;
        entryData.mediaType = 'external_video';
        entryData.isVideo = true;
      }

      await registerVisitor(name, '', '🍔 أكل', false);
      if (isLive) {
        await db.collection('contest').add(entryData);
      } else {
        await new Promise(r => {
          const tx = idb.transaction('contest', 'readwrite');
          tx.objectStore('contest').add(entryData);
          tx.oncomplete = r;
        });
        render(await loadLocal());
      }
      $('#eDesc').value = ''; $('#eFile').value = ''; $('#eVideoUrl').value = '';
      toast('تم رفع إثباتك بنجاح! بالتوفيق في الجائزة 🏆');
    } catch (err) {
      handleFirestoreError(err, 'contestSubmit');
      showErr(friendlyErrMsg(err));
      toast(friendlyErrMsg(err));
    } finally {
      btn.disabled = false; btn.innerHTML = oldTxt;
    }
  });

  grid.addEventListener('click', async e => {
    const del = e.target.closest('[data-del-entry]');
    if (del) {
      const id = del.dataset.delEntry;
      if (!confirm('متأكد إنك عايز تحذف مشاركتك من المسابقة؟')) return;
      try {
        if (isLive) await db.collection('contest').doc(id).delete();
        else {
          await new Promise(r => {
            const tx = idb.transaction('contest', 'readwrite');
            tx.objectStore('contest').delete(Number(id));
            tx.oncomplete = r;
          });
          render(await loadLocal());
        }
        toast('تم حذف المشاركة');
      } catch (err) { toast(friendlyErrMsg(err)); }
      return;
    }

    const b = e.target.closest('[data-vote]'); if (!b) return;
    const id = b.dataset.vote;
    const votedKey = 'voted_' + id;
    if (store.get(votedKey, false)) { toast('إنت صوّت للمتسابق ده قبل كده! 😄'); return; }
    try {
      if (isLive) {
        await db.collection('contest').doc(id).update({ votes: firebase.firestore.FieldValue.increment(1) });
      } else {
        const tx = idb.transaction('contest', 'readwrite');
        const st = tx.objectStore('contest');
        const req = st.get(Number(id));
        req.onsuccess = () => { if (req.result) { req.result.votes = (req.result.votes || 0) + 1; st.put(req.result); } };
        tx.oncomplete = async () => render(await loadLocal());
      }
      store.set(votedKey, true);
      toast('تم تسجيل صوتك! 🔥');
    } catch (err) {
      toast(friendlyErrMsg(err));
    }
  });
}

/* ===== 5) بنك أسئلة الأكل (34 سؤال) ===== */
const Q_GUESS = [
  { e:'🍲', q:'أرز + مكرونة + عدس + حمص + بصل مقرمش + صلصة ودقة.. إيه الأكلة دي؟', a:'الكشري', opts:['الكشري','الكبسة','البرياني','المقلوبة'] },
  { e:'🥙', q:'شرائح لحم أو دجاج مشوية على سيخ دوّار، بتتلف في عيش مع ثومية ومخلل؟', a:'الشاورما', opts:['الشاورما','الكباب','البرجر','التاكو'] },
  { e:'🍗', q:'دجاج متبل ومقلي مقرمش جداً، مشهور جداً في السعودية خصوصاً جدة ومكة؟', a:'البيك (البروستد)', opts:['البيك (البروستد)','المندي','المظبي','الشيش طاووق'] },
  { e:'🍕', q:'عجينة مفرودة عليها صلصة طماطم وجبنة موتزاريلا سايحة ومخبوزة في الفرن؟', a:'البيتزا', opts:['البيتزا','الفطير المشلتت','المناقيش','اللازانيا'] },
  { e:'🍣', q:'أرز متبل بالخل ملفوف في ورق أعشاب بحرية مع سمك أو خضار وبيتأكل بعيدان؟', a:'السوشي', opts:['السوشي','النودلز','الرامن','الدمبلنج'] },
  { e:'🥘', q:'أرز بسمتي مع لحم أو دجاج وبهارات وزبيب ومكسرات، وبتتقدم في صينية كبيرة؟', a:'الكبسة', opts:['الكبسة','المحشي','المسقعة','الكشري'] },
  { e:'🧆', q:'أقراص مقرمشة من الفول أو الحمص المطحون مع بقدونس وكزبرة وسمسم؟', a:'الطعمية (الفلافل)', opts:['الطعمية (الفلافل)','الكفتة','السمبوسة','الكبة'] },
  { e:'🌮', q:'عيش تورتيلا مقرمش أو طري محشي لحم مفروم وجبنة وخس وصلصة حارة؟', a:'التاكو', opts:['التاكو','الكريب','الفاهيتا','الشاورما'] },
  { e:'🥐', q:'مخبوزات فرنسية هشة على شكل هلال، بتتأكل الصبح مع شاي أو قهوة؟', a:'الكرواسون', opts:['الكرواسون','الدونات','الباتيه','البان كيك'] },
  { e:'🥣', q:'أكلة مصرية خضراء بتتعمل من أوراق مفرومة مع طشة ثوم وكزبرة؟', a:'الملوخية', opts:['الملوخية','البامية','السبانخ','البسلة'] },
  { e:'🧇', q:'عجينة مقرمشة فيها مربعات صغيرة، بيتحط عليها نوتيلا أو عسل أو آيس كريم؟', a:'الوافل', opts:['الوافل','البان كيك','الكريب','الكنافة'] },
  { e:'🍩', q:'حلوى مقلية دائرية مفرغة من النص ومغطاة بالسكر أو الشوكولاتة؟', a:'الدونات', opts:['الدونات','الزلابية','الكوكيز','المافن'] }
];
const Q_ORIGIN = [
  { e:'🍕', q:'ما هو الموطن الأصلي لأكلة «البيتزا»؟', a:'إيطاليا', opts:['إيطاليا','أمريكا','فرنسا','إسبانيا'] },
  { e:'🍲', q:'ما هو الموطن الأصلي لأكلة «الكشري»؟', a:'مصر', opts:['مصر','لبنان','السعودية','تونس'] },
  { e:'🥘', q:'ما هو الموطن الأصلي لأكلة «الكبسة»؟', a:'السعودية', opts:['السعودية','الهند','المغرب','الأردن'] },
  { e:'🍣', q:'ما هو الموطن الأصلي لأكلة «السوشي»؟', a:'اليابان', opts:['اليابان','الصين','كوريا','تايلاند'] },
  { e:'🌮', q:'ما هو الموطن الأصلي لأكلة «التاكو»؟', a:'المكسيك', opts:['المكسيك','البرازيل','إسبانيا','الأرجنتين'] },
  { e:'🍛', q:'ما هو الموطن الأصلي لأكلة «البرياني»؟', a:'الهند', opts:['الهند','تركيا','إندونيسيا','مصر'] },
  { e:'🥐', q:'بأي دولة اشتهر «الكرواسون» عالمياً؟', a:'فرنسا', opts:['فرنسا','بلجيكا','سويسرا','إيطاليا'] },
  { e:'🧇', q:'ما هو الموطن الأشهر لـ «الوافل»؟', a:'بلجيكا', opts:['بلجيكا','ألمانيا','بريطانيا','هولندا'] },
  { e:'🍖', q:'ما هو الموطن الأصلي لأكلة «المنسف»؟', a:'الأردن', opts:['الأردن','سوريا','اليمن','عمان'] },
  { e:'🍲', q:'ما هو الموطن الأصلي لأكلة «المندي»؟', a:'اليمن', opts:['اليمن','الكويت','العراق','لبنان'] },
  { e:'🥟', q:'ما هو الموطن الأصلي لـ «الكبة» والتبولة؟', a:'بلاد الشام (لبنان وسوريا)', opts:['بلاد الشام (لبنان وسوريا)','المغرب','تركيا','اليونان'] },
  { e:'🍟', q:'ما هو الموطن الأصلي للبطاطس المقلية (French Fries)؟', a:'بلجيكا', opts:['بلجيكا','فرنسا','أمريكا','بريطانيا'] }
];
const Q_TRIVIA = [
  { e:'🍯', q:'ما هو الطعام الوحيد الذي لا يفسد أبداً حتى بعد آلاف السنين؟', a:'العسل الطبيعي', opts:['العسل الطبيعي','الأرز','المكرونة','الشوكولاتة'] },
  { e:'🍅', q:'علمياً، هل الطماطم تُعتبر فاكهة أم خضار؟', a:'فاكهة', opts:['فاكهة','خضار','بقوليات','مكسرات'] },
  { e:'🌶️', q:'ما المادة التي تجعل الفلفل الحار "حراق"؟', a:'الكابسيسين', opts:['الكابسيسين','الكافيين','الجلوتين','السكرين'] },
  { e:'🍫', q:'من أي شجرة تُصنع الشوكولاتة؟', a:'شجرة الكاكاو', opts:['شجرة الكاكاو','شجرة البن','شجرة جوز الهند','شجرة الفانيليا'] },
  { e:'🧀', q:'ما هي الجبنة الأساسية المستخدمة في بيتزا المارجريتا؟', a:'الموتزاريلا', opts:['الموتزاريلا','الشيدر','الرومي','الفيتا'] },
  { e:'🍓', q:'أي فاكهة توجد بذورها على سطحها من الخارج؟', a:'الفراولة', opts:['الفراولة','الكيوي','التفاح','المانجو'] },
  { e:'🧅', q:'لماذا نبكي عند تقطيع البصل؟', a:'بسبب غاز كبريتي يهيج العين', opts:['بسبب غاز كبريتي يهيج العين','لأن البصل حار جداً','بسبب رائحة الثوم','لأنه صعب التقطيع'] },
  { e:'🍿', q:'ما هو المكون الأساسي لصنع الفشار؟', a:'حبوب الذرة', opts:['حبوب الذرة','القمح','الشوفان','الشعير'] },
  { e:'🥑', q:'ما المكون الرئيسي في صلصة «الجواكامولي» المكسيكية؟', a:'الأفوكادو', opts:['الأفوكادو','الطماطم','الجبنة','البطاطس'] },
  { e:'🍦', q:'أي دولة هي الأشهر في اختراع الآيس كريم الحديث (الجيلاتو)؟', a:'إيطاليا', opts:['إيطاليا','روسيا','مصر','البرازيل'] }
];

function initQuiz() {
  let mode = 'guess';
  const getPool = m => m === 'guess' ? shuffle(Q_GUESS) : m === 'origin' ? shuffle(Q_ORIGIN) : m === 'trivia' ? shuffle(Q_TRIVIA) : shuffle([...Q_GUESS, ...Q_ORIGIN, ...Q_TRIVIA]);
  const start = () => {
    const rounds = getPool(mode);
    let i = 0, score = 0;
    const card = $('#quizCard');
    const draw = () => {
      const r = rounds[i], opts = shuffle(r.opts);
      card.innerHTML = `
        <div class="quiz-head"><span class="tag">سؤال ${i + 1} من ${rounds.length}</span><strong>النقاط: ${score} 🏆</strong></div>
        <div class="clue-box"><span class="clue-emoji">${r.e}</span><p class="clue-text">${r.q}</p></div>
        <div class="opts"></div><p class="fb" id="qFb"></p>`;
      const box = $('.opts', card);
      opts.forEach(o => {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'opt'; b.textContent = o;
        b.addEventListener('click', () => {
          const ok = o === r.a; if (ok) score++;
          $$('.opt', card).forEach(x => { x.disabled = true; if (x.textContent === r.a) x.classList.add('ok'); });
          if (!ok) b.classList.add('bad');
          $('#qFb', card).textContent = ok ? 'صح يا معلم! إجابة ممتازة 🔥' : `غلط! الإجابة الصح هي: ${r.a}`;
          const next = document.createElement('button'); next.type = 'button'; next.className = 'btn gold';
          next.textContent = i + 1 < rounds.length ? 'السؤال التالي ←' : 'عرض النتيجة النهائية 🏆';
          next.addEventListener('click', () => {
            i++;
            if (i < rounds.length) draw();
            else {
              const pct = Math.round((score / rounds.length) * 100);
              const title = pct >= 85 ? 'شيف عالمي وذوّيق أكل! 👨‍🍳🔥' : pct >= 60 ? 'أكّيل محترم وتفهم في الأكل! 🍔' : 'محتاج تاكل أكتر في الأوبن داي بكرة! 😂';
              card.innerHTML = `<div style="text-align:center;padding:18px 0"><div style="font-size:3.5rem">🏆</div><h2>نتيجتك: ${score} من ${rounds.length} (${pct}%)</h2><p class="lead" style="margin-top:8px">${title}</p><button class="btn hot" type="button" id="qReplay"><i class="fa-solid fa-rotate-right"></i> العب تاني</button></div>`;
              $('#qReplay', card).addEventListener('click', start);
            }
          });
          card.appendChild(next);
        });
        box.appendChild(b);
      });
    };
    draw();
  };
  $('#quizTabs').addEventListener('click', e => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    $$('#quizTabs .chipf').forEach(x => x.classList.remove('active'));
    b.classList.add('active'); mode = b.dataset.mode; start();
  });
  start();
}

/* ===== 6) لعبة ابني أكلتك ===== */
const ING_GROUPS = [
  { title: '🍞 القاعدة (الأساس)', items: [
    { id:'bread', name:'عيش فينو', e:'🥖', chaos:0 }, { id:'rice', name:'أرز بسمتي', e:'🍚', chaos:0 },
    { id:'pasta', name:'مكرونة', e:'🍝', chaos:0 }, { id:'crepe', name:'عجينة كريب', e:'🥞', chaos:1 },
    { id:'indomie', name:'إندومي', e:'🍜', chaos:2 }
  ]},
  { title: '🍖 البروتين والحشو', items: [
    { id:'shawarma', name:'شاورما فراخ', e:'🥙', chaos:0 }, { id:'burger', name:'لحمة برجر', e:'🍔', chaos:0 },
    { id:'falafel', name:'طعمية سخنة', e:'🧆', chaos:1 }, { id:'cheese', name:'جبنة سايحة', e:'🧀', chaos:0 },
    { id:'sausage', name:'سجق بلدي', e:'🌭', chaos:1 }
  ]},
  { title: '🧪 صوصات وإضافات مجنونة', items: [
    { id:'nutella', name:'نوتيلا', e:'🍫', chaos:4 }, { id:'pickles', name:'مخلل خيار', e:'🥒', chaos:2 },
    { id:'hot', name:'شطة نار', e:'🌶️', chaos:3 }, { id:'garlic', name:'ثومية', e:'🧄', chaos:1 },
    { id:'icecream', name:'آيس كريم فانيليا', e:'🍦', chaos:5 }, { id:'chips', name:'شيبسي بطاطس', e:'🍟', chaos:2 },
    { id:'honey', name:'عسل أبيض', e:'🍯', chaos:3 }, { id:'ketchup', name:'كاتشب', e:'🍅', chaos:1 }
  ]}
];
const ALL_INGS = ING_GROUPS.flatMap(g => g.items);
const FUNNY_PREFIXES = ['قنبلة', 'اختراع', 'صاروخ', 'كارثة', 'تورتة', 'ملحمة', 'ساندوتش'];
const FUNNY_SUFFIXES = ['المستحيل', 'آخر الليل', 'الفسحة الكبرى', 'الشيف المجنون', 'المعدة الحديدية', 'أوبن داي 2/2'];

function initBuilder() {
  let picked = [], lastDish = null;
  const renderPanel = () => {
    $('#ingPanel').innerHTML = ING_GROUPS.map(g => `<div class="ing-group"><h3>${g.title}</h3><div class="ing-grid">${g.items.map(it => `<button type="button" class="ing-btn${picked.includes(it.id) ? ' picked' : ''}" data-id="${it.id}">${it.e} ${it.name}</button>`).join('')}</div></div>`).join('');
  };
  const renderPot = () => {
    $('#pickCount').textContent = picked.length;
    $('#potStage').innerHTML = picked.length
      ? picked.map(id => { const it = ALL_INGS.find(x => x.id === id); return `<span class="picked-pill">${it.e} ${it.name}</span>`; }).join('')
      : '<span style="color:var(--muted)">اضغط على المكونات عشان تضيفها هنا...</span>';
  };
  const cook = () => {
    if (picked.length < 2) { toast('اختار مكونين على الأقل عشان تطبخ!'); return; }
    const items = picked.map(id => ALL_INGS.find(x => x.id === id));
    const chaosScore = Math.min(100, items.reduce((s, x) => s + x.chaos * 14, 15));
    const hasSweet = picked.some(id => ['nutella','icecream','honey'].includes(id));
    const hasSavory = picked.some(id => ['shawarma','burger','falafel','garlic','pickles','sausage'].includes(id));
    let name, verdict, rating;
    if (hasSweet && hasSavory) {
      name = `${FUNNY_PREFIXES[Math.floor(Math.random()*FUNNY_PREFIXES.length)]} ${items[0].name} بـ ${items[items.length-1].name} (${FUNNY_SUFFIXES[Math.floor(Math.random()*FUNNY_SUFFIXES.length)]})`;
      verdict = '🚨 تحذير طبي! إنت خلطت الحلو مع الحادق.. الشيف أغمى عليه والإسعاف في الطريق، بس بصراحة جريء! 😂';
      rating = '10/10 في الجنان — 2/10 في الهضم';
    } else if (chaosScore >= 60) {
      name = `اختراع ${items[0].name} الناري ${items.map(x=>x.e).join('')}`;
      verdict = '🔥 وجبة خارقة للي عايز يصحى من النوم! طعمها غريب بس هتعمل قلق في الحفلة!';
      rating = '8.5/10 في القرمشة والضحك';
    } else {
      name = `سبيشال 2/2: ${items.map(x => x.name).slice(0,2).join(' مع ')}`;
      verdict = '👨‍🍳 واو! دي فعلاً أكلة تتاكل بجد وتفتح بيها مطعم جنب المدرسة! تسلم إيدك يا شيف!';
      rating = '9.8/10 — معتمدة من الشيف';
    }
    lastDish = { name, verdict, rating, chaosScore, emojis: items.map(x => x.e).join(' '), list: items.map(x => x.name).join(' + ') };
    const box = $('#dishResult'); box.hidden = false;
    box.innerHTML = `<div style="font-size:2.4rem;margin-bottom:4px">${lastDish.emojis}</div><h3>${esc(lastDish.name)}</h3><p style="font-weight:700;margin-bottom:8px">${esc(lastDish.verdict)}</p><p class="tag">${esc(lastDish.rating)}</p><div style="margin-top:10px;font-size:.85rem;font-weight:700">مؤشر الجنان: ${chaosScore}%</div><div class="meter"><div class="meter-fill" style="width:${chaosScore}%"></div></div><button class="btn gold sm" type="button" id="dlDishBtn"><i class="fa-solid fa-download"></i> حمّل بطاقة الاختراع PNG</button>`;
    $('#dlDishBtn').addEventListener('click', () => downloadDishPNG(lastDish));
  };
  $('#ingPanel').addEventListener('click', e => {
    const b = e.target.closest('[data-id]'); if (!b) return;
    const id = b.dataset.id;
    if (picked.includes(id)) picked = picked.filter(x => x !== id);
    else if (picked.length >= 6) { toast('كفاية 6 مكونات عشان الطبق ما ينفجرش!'); return; }
    else picked.push(id);
    renderPanel(); renderPot();
  });
  $('#cookBtn').addEventListener('click', cook);
  $('#randomBtn').addEventListener('click', () => { picked = shuffle(ALL_INGS).slice(0, 4).map(x => x.id); renderPanel(); renderPot(); cook(); });
  $('#clearPotBtn').addEventListener('click', () => { picked = []; $('#dishResult').hidden = true; renderPanel(); renderPot(); });
  renderPanel(); renderPot();
}

function downloadDishPNG(d) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, '#1e1633'); g.addColorStop(1, '#5a1e38');
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  x.strokeStyle = '#ffb703'; x.lineWidth = 12; x.strokeRect(45, 45, 990, 990);
  x.direction = 'rtl'; x.textAlign = 'center';
  x.fillStyle = '#ffb703'; x.font = '900 54px ThmanyahSans, sans-serif'; x.fillText('مطبخ Open Day — فصل 2/2', 540, 165);
  x.fillStyle = '#fff'; x.font = '900 56px ThmanyahSans, sans-serif'; x.fillText(d.name.slice(0, 38), 540, 320);
  x.font = '700 36px ThmanyahSans, sans-serif'; x.fillStyle = '#ffd166'; x.fillText('المكونات: ' + d.list.slice(0, 52), 540, 420);
  x.fillStyle = '#fff'; x.font = '700 42px ThmanyahSans, sans-serif';
  let line = '', y = 550;
  d.verdict.split(/\s+/).forEach(w => {
    const t = line ? line + ' ' + w : w;
    if (x.measureText(t).width > 840 && line) { x.fillText(line, 540, y); y += 66; line = w; } else line = t;
  });
  x.fillText(line, 540, y);
  x.fillStyle = '#ffb703'; x.font = '900 44px ThmanyahSans, sans-serif'; x.fillText(d.rating, 540, 880);
  x.fillStyle = '#d6cde8'; x.font = '700 34px ThmanyahSans, sans-serif'; x.fillText(`مؤشر الجنان: ${d.chaosScore}%`, 540, 945);
  c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'اختراع-اكلتي.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); });
}

/* ===== 7) ألبوم صور الحفلة (مجاناً جوه Firestore مع ضغط تلقائي!) ===== */
async function initGallery() {
  const myDeviceId = getDeviceId();
  const statusEl = $('#albumStatus');
  const setStatus = txt => {
    if (!statusEl) return;
    if (!txt) { statusEl.hidden = true; statusEl.textContent = ''; }
    else { statusEl.hidden = false; statusEl.textContent = txt; }
  };

  const idb = isLive ? null : await openLocalDB();
  const loadLocal = () => new Promise(res => {
    const req = idb.transaction('photos', 'readonly').objectStore('photos').getAll();
    req.onsuccess = () => res((req.result || []).reverse());
  });
  const render = photos => {
    $('#albumEmpty').hidden = photos.length > 0;
    $('#albumGrid').innerHTML = photos.map(p => {
      const canDel = p.deviceId && p.deviceId === myDeviceId;
      return `
      <article class="glass photo-card">
        <img src="${esc(safeMediaUrl(p.data))}" alt="${esc(p.caption || 'صورة من الحفلة')}" loading="lazy">
        <div class="photo-body">
          <div class="photo-body-row">
            <span style="font-weight:700">${esc(p.caption || 'ذكرى من Open Day 🎉')}</span>
            ${canDel ? `<button class="del-mini" type="button" data-del-photo="${esc(p.id)}" title="حذف الصورة"><i class="fa-solid fa-trash"></i></button>` : ''}
          </div>
          ${p.byName ? `<span style="font-size:.8rem;color:var(--muted)">بواسطة: ${esc(p.byName)}</span>` : ''}
        </div>
      </article>`;
    }).join('');
  };

  if (isLive) {
    db.collection('album').orderBy('createdAt', 'desc').onSnapshot(snap => {
      render(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, err => handleFirestoreError(err, 'album'));
  } else {
    render(await loadLocal());
  }

  $('#pickPhotoBtn').addEventListener('click', () => $('#photoInput').click());
  $('#photoInput').addEventListener('change', async e => {
    const files = [...e.target.files]; if (!files.length) return;
    const cap = cleanText($('#photoCaption').value);
    const byName = getVisitorName();
    const btn = $('#pickPhotoBtn'), old = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'جارٍ الضغط والرفع...';
    let uploaded = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setStatus(`جارٍ ضغط ورفع صورة ${i + 1} من ${files.length}...`);
        const data = await compressImageToDataURL(f);
        const doc = { data, caption: cap, byName, deviceId: myDeviceId, createdAt: Date.now() };
        if (isLive) {
          await db.collection('album').add(doc);
        } else {
          await new Promise(r => {
            const tx = idb.transaction('photos', 'readwrite');
            tx.objectStore('photos').add(doc);
            tx.oncomplete = r;
          });
        }
        uploaded++;
      }
      if (!isLive) render(await loadLocal());
      $('#photoCaption').value = ''; e.target.value = '';
      toast(`تم رفع ${uploaded} صورة للألبوم! 📸`);
    } catch (err) {
      handleFirestoreError(err, 'albumUpload');
      toast(friendlyErrMsg(err));
    } finally {
      setStatus('');
      btn.disabled = false; btn.innerHTML = old;
    }
  });

  $('#albumGrid').addEventListener('click', async e => {
    const del = e.target.closest('[data-del-photo]');
    if (del) {
      const id = del.dataset.delPhoto;
      if (!confirm('متأكد إنك عايز تحذف الصورة دي؟')) return;
      try {
        if (isLive) await db.collection('album').doc(id).delete();
        else {
          await new Promise(r => {
            const tx = idb.transaction('photos', 'readwrite');
            tx.objectStore('photos').delete(Number(id));
            tx.oncomplete = r;
          });
          render(await loadLocal());
        }
        toast('تم حذف الصورة');
      } catch (err) { toast(friendlyErrMsg(err)); }
      return;
    }
    const img = e.target.closest('img');
    if (img) { $('#lbImg').src = img.src; $('#lightbox').classList.add('open'); }
  });
  $('#lightbox').addEventListener('click', () => $('#lightbox').classList.remove('open'));
}

/* ===== التشغيل ===== */
buildChrome(); initTheme(); initSharedData(); initWelcomeModal(); trackSessionVisit();
$('#navToggle').addEventListener('click', () => $('#navLinks').classList.toggle('open'));
const page = document.body.dataset.page;
if (page === 'home') { initCountdown(); initBringList(); }
if (page === 'roster') initRosterPage();
if (page === 'contest') initContest();
if (page === 'quiz') initQuiz();
if (page === 'builder') initBuilder();
if (page === 'gallery') initGallery();


/* =========================================================================
   🛡️ لوحة تحكم المطور المستقلة (آمنة 100% ولا تتعارض مع أي كود)
   ========================================================================= */
(function() {
  const ADMIN_PASS = "omar2026"; // 👈 كلمة السر الخاصة بك
  const BANNED_WORDS = ["مياو", "قطط", "فتسك", "بستك", "كلب", "حمار"];
  let isAdmin = sessionStorage.getItem('od_is_admin') === '1';
  let isSiteLocked = false;
  let siteAnnouncement = "";

  // 1. مراقبة إعدادات المطور من Firestore
  function initAdminListener() {
    if (typeof isLive !== 'undefined' && isLive && typeof db !== 'undefined' && db) {
      db.collection('stats').doc('control').onSnapshot(snap => {
        const data = snap.exists ? snap.data() : {};
        isSiteLocked = !!data.locked;
        siteAnnouncement = data.announcement || "";
        applyAdminUI();
      });
    }
  }

  function applyAdminUI() {
    // شريط الإعلان العاجل
    let banner = document.getElementById('adminAnnouncementBanner');
    if (siteAnnouncement) {
      if (!banner) {
        banner = document.createElement('div');
        banner.id = 'adminAnnouncementBanner';
        banner.style.cssText = 'background:linear-gradient(90deg,#ff4757,#ff6b81);color:#fff;text-align:center;padding:10px 15px;font-weight:bold;font-size:0.95rem;position:sticky;top:0;z-index:9999;box-shadow:0 2px 10px rgba(0,0,0,0.3);';
        document.body.prepend(banner);
      }
      banner.textContent = "📢 تنبيه من المنظم: " + siteAnnouncement;
    } else if (banner) {
      banner.remove();
    }

    // قفل التسجيل على الطلاب
    if (isSiteLocked && !isAdmin) {
      const pill = document.getElementById('userPill');
      const form = document.getElementById('bringForm');
      const wForm = document.getElementById('welcomeForm');
      if (pill) pill.style.display = 'none';
      if (form) form.innerHTML = '<div style="padding:15px;text-align:center;color:#ff6b6b;font-weight:bold;">🔒 تم إغلاق التسجيل والتعديل بواسطة المطور!</div>';
      if (wForm) wForm.innerHTML = '<p style="text-align:center;color:#ff6b6b;font-weight:bold;padding:20px;">🔒 التسجيل مقفول حالياً، تقدر تتفرج على الموقع فقط.</p>';
    }
  }

  // 2. فلتر منع الكلمات السخيفة قبل الإرسال
  document.addEventListener('submit', e => {
    if (isAdmin) return;
    const inputs = e.target.querySelectorAll('input');
    for (const inp of inputs) {
      const val = (inp.value || '').toLowerCase();
      if (BANNED_WORDS.some(w => val.includes(w))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        alert("🚫 عذراً، هذا الاسم أو النص غير مسموح به! اكتب اسمك الحقيقي.");
        return false;
      }
    }
  }, true);

  // 3. زر لوحة المطور العائم
  function createAdminButton() {
    if (document.getElementById('btnAdminFloating')) return;
    const btn = document.createElement('button');
    btn.id = 'btnAdminFloating';
    btn.type = 'button';
    btn.innerHTML = isAdmin ? '🛡️ لوحة المطور' : '🛡️';
    btn.style.cssText = 'position:fixed;bottom:20px;left:20px;z-index:99999;background:#ff4757;color:#fff;border:none;border-radius:50px;padding:12px 18px;font-family:inherit;font-weight:bold;cursor:pointer;box-shadow:0 4px 15px rgba(0,0,0,0.4);';

    btn.onclick = async () => {
      if (!isAdmin) {
        const pass = prompt("🔐 أدخل كلمة سر المطور:");
        if (pass === ADMIN_PASS) {
          sessionStorage.setItem('od_is_admin', '1');
          location.reload();
        } else if (pass !== null) {
          alert("❌ كلمة السر غير صحيحة!");
        }
        return;
      }

      const choice = prompt(
        `🛡️ لوحة تحكم المطور (2/2):\n\n` +
        `1 - ${isSiteLocked ? '🔓 فتح التسجيل للطلاب' : '🔒 إيقاف التسجيل عن الجميع'}\n` +
        `2 - 📢 نشر / مسح إعلان عاجل أعلى الموقع\n` +
        `3 - ➕ إضافة طالب وأكلته يدوياً\n` +
        `4 - 🗑️ مسح جميع البطاقات والبيانات (تصفير)\n` +
        `5 - 🚪 تسجيل الخروج من وضع المطور\n\n` +
        `اكتب رقم الأمر (1 إلى 5):`
      );

      if (typeof isLive === 'undefined' || !isLive || !db) {
        return alert("⚠️ الموقع يعمل في الوضع المحلي حالياً.");
      }

      if (choice === '1') {
        await db.collection('stats').doc('control').set({ locked: !isSiteLocked }, { merge: true });
        alert(!isSiteLocked ? "🔒 تم قفل التسجيل عن الجميع!" : "🔓 تم فتح التسجيل!");
      } 
      else if (choice === '2') {
        const msg = prompt("اكتب نص الإعلان العاجل (اتركه فارغاً لمسح الإعلان الحالي):", siteAnnouncement);
        if (msg !== null) {
          await db.collection('stats').doc('control').set({ announcement: msg.trim() }, { merge: true });
          alert(msg.trim() ? "✅ تم نشر الإعلان للجميع!" : "🗑️ تم إزالة الإعلان.");
        }
      }
      else if (choice === '3') {
        const sName = prompt("اسم الطالب:");
        const sItem = prompt("الأكلة / المشروب:");
        if (sName && sItem) {
          await db.collection('bringing').add({
            name: sName.trim(),
            item: sItem.trim(),
            cat: "🍔 أكل",
            deviceId: "admin_" + Date.now(),
            createdAt: Date.now()
          });
          alert("✅ تمت إضافة الطالب بنجاح!");
        }
      }
      else if (choice === '4') {
        if (confirm("⚠️ تحذير: سيتم حذف جميع الأسماء والأكلات المسجلة نهائياً! هل أنت متأكد؟")) {
          const snap1 = await db.collection('bringing').get();
          const snap2 = await db.collection('visitors').get();
          snap1.forEach(d => d.ref.delete());
          snap2.forEach(d => d.ref.delete());
          alert("🧹 تم تصفير الموقع بالكامل!");
        }
      }
      else if (choice === '5') {
        sessionStorage.removeItem('od_is_admin');
        location.reload();
      }
    };

    document.body.appendChild(btn);
  }

  // 4. أزرار التعديل (✏️) والحذف (✖) على بطاقات الأكل والمسابقة في وضع المطور
  function startAdminCardControls() {
    if (!isAdmin) return;
    setInterval(() => {
      // بطاقات الرئيسية
      document.querySelectorAll('.bring-item').forEach((card, idx) => {
        if (card.querySelector('.admin-controls')) return;
        const itemData = (typeof liveState !== 'undefined' && liveState.bringing) ? liveState.bringing[idx] : null;
        if (!itemData || !itemData.id) return;

        card.style.position = 'relative';
        const box = document.createElement('div');
        box.className = 'admin-controls';
        box.style.cssText = 'position:absolute;top:8px;left:8px;display:flex;gap:5px;z-index:100;';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = '✏️';
        editBtn.title = 'تعديل الاسم أو الأكلة';
        editBtn.style.cssText = 'background:#ffa502;color:#fff;border:none;border-radius:50%;width:28px;height:28px;cursor:pointer;font-size:12px;';
        editBtn.onclick = async () => {
          const newName = prompt("تعديل اسم الطالب:", itemData.name);
          const newItem = prompt("تعديل الصنف:", itemData.item);
          if (newName && newItem && db) {
            await db.collection('bringing').doc(itemData.id).update({ name: newName.trim(), item: newItem.trim() });
          }
        };

        const xBtn = document.createElement('button');
        xBtn.type = 'button';
        xBtn.textContent = '✖';
        xBtn.title = 'حذف';
        xBtn.style.cssText = 'background:#ff4757;color:#fff;border:none;border-radius:50%;width:28px;height:28px;cursor:pointer;font-weight:bold;';
        xBtn.onclick = async () => {
          if (confirm(`حذف "${itemData.name} - ${itemData.item}"؟`) && db) {
            await db.collection('bringing').doc(itemData.id).delete();
            if (itemData.deviceId) await db.collection('visitors').doc(itemData.deviceId).delete().catch(()=>{});
          }
        };

        box.appendChild(editBtn);
        box.appendChild(xBtn);
        card.appendChild(box);
      });

      // بطاقات مسابقة الأكل (contest.html)
      document.querySelectorAll('.entry-card').forEach(card => {
        if (card.querySelector('.admin-del-contest')) return;
        const voteBtn = card.querySelector('[data-vote]');
        if (!voteBtn) return;
        const entryId = voteBtn.getAttribute('data-vote');

        card.style.position = 'relative';
        const xBtn = document.createElement('button');
        xBtn.type = 'button';
        xBtn.className = 'admin-del-contest';
        xBtn.textContent = '✖';
        xBtn.title = 'حذف من المسابقة';
        xBtn.style.cssText = 'position:absolute;top:10px;left:10px;background:#ff4757;color:#fff;border:none;border-radius:50%;width:30px;height:30px;cursor:pointer;font-weight:bold;z-index:100;';
        xBtn.onclick = async () => {
          if (confirm('حذف هذه المشاركة من المسابقة نهائياً؟') && db) {
            await db.collection('contest').doc(entryId).delete();
          }
        };
        card.appendChild(xBtn);
      });
    }, 800);
  }

  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
      initAdminListener();
      createAdminButton();
      startAdminCardControls();
    }, 500);
  });
})();
