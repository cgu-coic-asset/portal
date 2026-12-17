/**
 * 統一入口：入口清單從空間門禁系統後端讀（portal.list）；連不上時用 portal-rules.js 的預設清單。
 * Admin、Super 按「編輯入口」用 Google 登入後整份編輯（portal.save）。登入資訊和空間門禁系統共用（同網域的 localStorage）。
 */
(function () {
  const TOKEN_KEY = 'space.idToken';
  const LANG_KEY = 'space.lang';
  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (v) => String(v === undefined || v === null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { /* 私密模式 */ } };
  const load = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const state = { config: {}, token: load(TOKEN_KEY), lang: 'zh', entries: [], canEdit: false, editing: null, loggedIn: false, email: '' };

  let toastTimer;
  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = 'toast'; }, bad ? 6000 : 3000);
  }
  const T = (zh, en) => (state.lang === 'en' && en ? en : zh);

  const GUEST_CACHE = 'portal.guestEntries';

  async function api(action, payload) {
    // 後台超過 15 秒沒回應就放棄，改用上次的清單
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
    let r;
    try {
      r = await fetch(state.config.apiUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, idToken: state.token || undefined, payload: payload || {} }), signal: ctrl ? ctrl.signal : undefined });
    } finally { if (timer) clearTimeout(timer); }
    const res = await r.json();
    if (!res.ok) {
      if (res.error.code === 'UNAUTHENTICATED' && state.token) { state.token = ''; store(TOKEN_KEY, ''); }
      throw new Error(res.error.message);
    }
    return res.data;
  }

  // ---------- 顯示入口 ----------
  function renderEntries() {
    const box = $('#entries');
    if (state.failed) {
      box.innerHTML = '<p class="muted">' + esc(T('暫時無法載入系統清單，請稍後重新整理。', 'Unable to load the list of systems. Please reload in a moment.')) + ' <button type="button" class="small" id="retryBtn">' + esc(T('重新載入', 'Reload')) + '</button></p>';
      $('#retryBtn').onclick = () => { box.innerHTML = '<p class="muted">' + esc(T('載入中…', 'Loading…')) + '</p>'; loadEntries().then(renderWho); };
      return;
    }
    const list = publicPortal(state.entries, state.loggedIn);
    box.innerHTML = list.length ? list.map((e) => {
      const name = T(e['名稱'], e['英文名稱']);
      const desc = T(e['說明'], e['英文說明']);
      const tag = T(e['標籤'], e['英文標籤']);
      const inner = '<span class="ic" aria-hidden="true">' + esc(e['圖示'] || '🔗') + '</span><span><h2>' + esc(name) + '</h2><p>' + esc(desc) + '</p>' +
        (tag ? '<span class="chip">' + esc(tag) + '</span> ' : '') +
        (e['狀態'] === PORTAL_LOGIN ? '<span class="chip warn">' + esc(T('測試中，登入才看得到', 'Testing – visible after sign-in')) + '</span> ' : '') +
        (e['狀態'] === PORTAL_PAUSED ? '<span class="chip warn">' + esc(T('暫停使用', 'Unavailable')) + (T(e['暫停說明'], e['暫停說明英文']) ? '：' + esc(T(e['暫停說明'], e['暫停說明英文'])) : '') + '</span>' : '') + '</span>';
      return e['狀態'] === PORTAL_PAUSED
        ? '<div class="entry paused" aria-disabled="true">' + inner + '</div>'
        : '<a class="entry" href="' + esc(e['網址']) + '">' + inner + '</a>';
    }).join('') : '<p class="muted">' + esc(T('目前沒有開放的系統。', 'No systems available.')) + '</p>';
  }

  async function loadEntries() {
    try {
      const d = await api('portal.list', { all: !!state.editing });
      state.entries = d.entries;
      state.canEdit = d.canEdit;
      state.loggedIn = !!d.loggedIn;
      state.email = d.email || '';
      state.failed = false;
      // 只記訪客看到的清單（不含限登入、隱藏），後台連不上時用
      if (!d.loggedIn) store(GUEST_CACHE, JSON.stringify(d.entries));
    } catch (e) {
      // 後台連不上：用這台瀏覽器上次存的訪客清單；沒有就顯示無法載入（不用內建清單，以免露出限登入的系統）
      let cached = null;
      try { cached = JSON.parse(load(GUEST_CACHE) || 'null'); } catch (x) { cached = null; }
      state.entries = Array.isArray(cached) ? cached : [];
      state.loggedIn = false;
      state.failed = !Array.isArray(cached);
    }
    renderEntries();
  }

  // ---------- 登入與編輯 ----------
  function renderWho() {
    const who = $('#who');
    if (state.editing) { who.innerHTML = ''; return; }
    who.innerHTML = '<span class="row">' +
      (state.loggedIn ? '<span class="muted">' + esc(state.email) + '</span><button type="button" class="small" id="outBtn">' + esc(T('登出', 'Sign out')) + '</button>'
        : '<button type="button" class="small" id="inBtn">' + esc(T('登入', 'Sign in')) + '</button>') +
      '<button type="button" class="small" id="editBtn">' + esc(T('編輯入口（管理者）', 'Edit (staff)')) + '</button></span>';
    $('#editBtn').onclick = startEdit;
    if ($('#inBtn')) $('#inBtn').onclick = () => showLogin(false);
    if ($('#outBtn')) $('#outBtn').onclick = () => {
      state.token = ''; store(TOKEN_KEY, '');
      if (window.google && google.accounts) google.accounts.id.disableAutoSelect();
      state.loggedIn = false; state.email = ''; renderWho(); loadEntries();
    };
  }

  async function startEdit() {
    if (!state.token) return showLogin();
    try {
      const d = await api('portal.list', { all: true });
      if (!d.canEdit) { toast(T('這個帳號沒有編輯權限（需要 Admin 或 Super）', 'This account cannot edit (Admin or Super only)'), true); return; }
      state.editing = d.entries.map((e) => Object.assign({}, e));
      renderEditor();
      renderWho();
    } catch (e) {
      if (!state.token) showLogin(); else toast(e.message, true);
    }
  }

  /** forEdit：登入後直接進編輯（管理者）；否則只是登入看限登入的入口（測試人員）。 */
  function showLogin(forEdit = true) {
    const ed = $('#editor');
    ed.hidden = false;
    ed.innerHTML = forEdit
      ? '<h2>' + esc(T('管理者登入', 'Staff sign-in')) + '</h2><p class="muted">' + esc(T('用空間門禁系統的管理帳號登入（Admin、Super 才能編輯）。', 'Sign in with your staff Google account (Admin or Super).')) + '</p><div id="gis"></div>'
      : '<h2>' + esc(T('登入', 'Sign in')) + '</h2><p class="muted">' + esc(T('用 Google 帳號登入後，可以看到還在測試、限登入的系統。', 'Sign in with Google to see systems that are still being tested.')) + '</p><div id="gis"></div>';
    const draw = () => {
      if (!window.google || !google.accounts) return setTimeout(draw, 150);
      google.accounts.id.initialize({ client_id: state.config.clientId, callback: async (r) => {
        state.token = r.credential; store(TOKEN_KEY, r.credential); ed.hidden = true;
        if (forEdit) startEdit(); else { await loadEntries(); renderWho(); }
      } });
      google.accounts.id.renderButton($('#gis'), { theme: 'outline', size: 'large', text: 'signin', shape: 'pill' });
    };
    draw();
  }

  const STATES = [['開放', '開放（可以點）'], ['限登入', '限登入（登入才看得到，測試用）'], ['暫停', '暫停（灰色、不能點）'], ['隱藏', '隱藏（不顯示）']];
  const F = [['名稱', '名稱（中文）'], ['英文名稱', '名稱（英文）'], ['說明', '說明（中文）'], ['英文說明', '說明（英文）'], ['網址', '網址（https://…）'],
    ['圖示', '圖示（一個 emoji，例 🖥️）'], ['標籤', '標籤（中文，例：需登入）'], ['英文標籤', '標籤（英文）'], ['暫停說明', '暫停說明（中文）'], ['暫停說明英文', '暫停說明（英文）']];

  function renderEditor() {
    const ed = $('#editor');
    const list = state.editing;
    ed.hidden = false;
    ed.innerHTML = '<h2>編輯入口</h2><p class="muted">改完按最下面「儲存」才會生效。排序就是畫面上的順序。</p>' +
      list.map((e, i) => '<div class="ed-item' + (e['狀態'] === '隱藏' ? ' hidden-entry' : '') + '" data-i="' + i + '">' +
        '<div class="row" style="justify-content:space-between"><strong>' + (i + 1) + '. ' + esc(e['圖示'] || '🔗') + ' ' + esc(e['名稱'] || '（未命名）') + '</strong><span class="row">' +
        '<label class="visually-hidden" for="st' + i + '">狀態</label><select id="st' + i + '" data-f="狀態" style="width:auto">' + STATES.map((s) => '<option value="' + s[0] + '"' + (e['狀態'] === s[0] ? ' selected' : '') + '>' + s[1] + '</option>').join('') + '</select>' +
        '<button type="button" class="small" data-act="up"' + (i ? '' : ' disabled') + ' aria-label="往上">↑</button><button type="button" class="small" data-act="down"' + (i < list.length - 1 ? '' : ' disabled') + ' aria-label="往下">↓</button>' +
        '<button type="button" class="small" data-act="del">刪除</button></span></div>' +
        '<div class="fields" style="margin-top:8px">' + F.map((f) => '<div><label for="f' + i + f[0] + '">' + esc(f[1]) + '</label><input id="f' + i + f[0] + '" data-f="' + f[0] + '" value="' + esc(e[f[0]]) + '"' +
          (f[0] === '網址' ? ' type="url"' : '') + '></div>').join('') + '</div></div>').join('') +
      '<div class="row" style="margin-top:12px"><button type="button" id="addBtn">＋ 新增入口</button><span class="sp" style="flex:1"></span>' +
      '<button type="button" id="cancelBtn">取消</button><button type="button" class="primary" id="saveBtn">儲存</button></div>' +
      '<div id="edErr"></div>';
    ed.querySelectorAll('.ed-item').forEach((box) => {
      const i = +box.dataset.i;
      box.querySelectorAll('[data-f]').forEach((inp) => { inp.oninput = inp.onchange = () => { state.editing[i][inp.dataset.f] = inp.value; }; });
      box.querySelectorAll('[data-act]').forEach((b) => {
        b.onclick = () => {
          const L = state.editing;
          if (b.dataset.act === 'del') { if (!confirm('刪除「' + (L[i]['名稱'] || '未命名') + '」？（按儲存才會生效）')) return; L.splice(i, 1); }
          if (b.dataset.act === 'up' && i) [L[i - 1], L[i]] = [L[i], L[i - 1]];
          if (b.dataset.act === 'down' && i < L.length - 1) [L[i + 1], L[i]] = [L[i], L[i + 1]];
          renderEditor();
        };
      });
    });
    $('#addBtn').onclick = () => { state.editing.push({ '名稱': '', '網址': 'https://', '圖示': '🔗', '狀態': '開放' }); renderEditor(); const items = document.querySelectorAll('#editor .ed-item'); items[items.length - 1].querySelector('input').focus(); };
    $('#cancelBtn').onclick = () => { state.editing = null; ed.hidden = true; renderWho(); loadEntries(); };
    $('#saveBtn').onclick = async (ev) => {
      ev.target.disabled = true;
      try {
        const d = await api('portal.save', { entries: state.editing });
        state.entries = d.entries;
        state.editing = d.entries.map((e) => Object.assign({}, e));
        toast('已儲存');
        renderEntries(); renderEditor();
      } catch (e) {
        $('#edErr').innerHTML = '<p class="notice bad">' + esc(e.message) + '</p>';
      } finally { ev.target.disabled = false; }
    };
  }

  // ---------- 語言 ----------
  function applyLang() {
    document.documentElement.dataset.lang = state.lang;
    document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-Hant';
    $('#langBtn').textContent = state.lang === 'en' ? '中文' : 'English';
  }

  (async function start() {
    state.lang = load(LANG_KEY) || (/^zh/i.test(navigator.language || '') ? 'zh' : 'en');
    applyLang();
    $('#langBtn').onclick = () => { state.lang = state.lang === 'en' ? 'zh' : 'en'; store(LANG_KEY, state.lang); applyLang(); if (state.entries.length || state.failed) renderEntries(); renderWho(); };
    try { state.config = await (await fetch('config.json', { cache: 'no-store' })).json(); } catch (e) { state.config = {}; }
    // 不先畫內建清單：等後台回來才顯示，避免限登入的系統先閃出來
    renderWho();
    if (state.config.apiUrl) { await loadEntries(); renderWho(); }
    else { state.failed = true; renderEntries(); }
  })();
})();
