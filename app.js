/* TEAMNITY（チームニティ） LIFF画面 */
(function () {
  'use strict';
  const C = window.APP_CONFIG;
  const $app = document.getElementById('app');
  const $title = document.getElementById('title');
  const $team = document.getElementById('teamName');
  const $back = document.getElementById('back');
  let ME = null;
  const TX = {};          // 一覧で読み込んだ取引（編集画面へ渡す）
  const THUMBS = {};      // 写真の縮小版キャッシュ
  let depth = 0;

  /* ---------- 共通 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function yen(n) { return Math.round(Number(n) || 0).toLocaleString('ja-JP') + '円'; }
  function md(d) { return d ? Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)) : ''; }
  function wd(d) { return '日月火水木金土'.charAt(new Date(d + 'T00:00:00+09:00').getDay()); }
  function today() { return ME && ME.today ? ME.today : new Date().toISOString().slice(0, 10); }
  function ym(d) { return (d || today()).slice(0, 7); }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2600);
  }
  function setTitle(t) { $title.textContent = t; document.title = t; }
  function loading() { $app.innerHTML = '<div class="center">読み込み中…</div>'; }
  function showError(e) { $app.innerHTML = '<div class="card"><div class="err">' + esc(e.message || e) + '</div><button class="btn sub" onclick="location.reload()">再読み込み</button></div>'; }
  function q(sel) { return $app.querySelector(sel); }
  function qa(sel) { return Array.from($app.querySelectorAll(sel)); }

  /* ---------- 前回の表示内容の一時保存 ----------
   * 画面ごとに「その画面が読んだデータ」を端末（localStorage）に置き、次に開いたときは先にそれで表示して、
   * 裏で最新を1回の一括取得（batch）で取り直し、違っていれば差し替える。
   * 入力欄のある画面は、古い内容で入力が始まらないよう先出ししない。何かを保存したら一時保存は消す。
   */
  const READ_ACTIONS = ['me', 'balance', 'list', 'pending', 'players', 'dues', 'children', 'reports', 'events', 'event', 'albums', 'album', 'members'];
  const NOT_WRITE = ['photoData', 'receiptImage', 'reportPdf', 'batch'];
  const NO_SWR = { entry: 1, eventEdit: 1, settings: 1, dues: 1, players: 1, children: 1, help: 1 };
  const STORE = 'tp1:';
  let USER_KEY = '';
  function hashStr(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  function skey(name) { return STORE + USER_KEY + ':' + name; }
  function viewKey() { return skey('v' + location.search); }
  function loadStore(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function saveStore(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { clearStore(true); try { localStorage.setItem(k, JSON.stringify(v)); } catch (e2) { /* 置けなくても動く */ } }
  }
  function clearStore(keepMe) {
    try {
      Object.keys(localStorage).filter(k => k.indexOf(STORE + USER_KEY + ':') === 0 && !(keepMe && k === skey('me'))).forEach(k => localStorage.removeItem(k));
    } catch (e) { /* 使えない端末では何もしない */ }
  }
  function callKey(action, params) { return action + ':' + JSON.stringify(params || {}); }
  let PRELOAD = null;   // この描画で使ってよい取得済みデータ {callKey: data}
  let RECORD = null;    // この描画で読んだデータ（一時保存用）

  // 体感時間の計測：各API呼び出しの往復時間を、次の呼び出しに添えて送る（操作名とミリ秒だけ）
  const RTT = [];
  async function post(action, params) {
    const body = Object.assign({ idToken: liff.getIDToken(), action: action }, params || {});
    if (RTT.length) body._rtt = RTT.splice(0, 12);
    const t0 = performance.now();
    const res = await fetch(C.API_URL, { method: 'POST', body: JSON.stringify(body) });
    const j = await res.json();
    if (RTT.length < 24) RTT.push({ a: action, ms: Math.round(performance.now() - t0) });
    if (!j.ok) {
      if (/有効期限/.test(j.error)) { liff.login({ redirectUri: location.href }); }
      throw new Error(j.error);
    }
    return j.data;
  }
  async function api(action, params) {
    const k = callKey(action, params);
    let data;
    if (PRELOAD && Object.prototype.hasOwnProperty.call(PRELOAD, k)) { data = PRELOAD[k]; delete PRELOAD[k]; }
    else {
      data = await post(action, params);
      if (READ_ACTIONS.indexOf(action) < 0 && NOT_WRITE.indexOf(action) < 0) clearStore(true);   // 書き込んだら一時保存は古くなる
      if (action === 'me') saveStore(skey('me'), data);
    }
    if (RECORD && READ_ACTIONS.indexOf(action) >= 0) RECORD.push({ action: action, params: params || {}, data: data });
    return data;
  }
  /** まとめて取る。calls: [{action, params}] → [{ok, data, error}] */
  async function batch(calls) {
    return post('batch', { calls: calls.map(c => Object.assign({ action: c.action }, c.params || {})) });
  }

  async function busy(btn, fn) {
    const label = btn.textContent; btn.disabled = true; btn.textContent = '処理中…';
    try { return await fn(); }
    catch (e) { toast(e.message || e); throw e; }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  function liffUrl(view, extra) {
    let u = 'https://liff.line.me/' + C.LIFF_ID + '?view=' + view;
    Object.keys(extra || {}).forEach(k => { u += '&' + k + '=' + encodeURIComponent(extra[k]); });
    return u;
  }

  /* ---------- 画面遷移 ---------- */
  function go(view, params, replace) {
    const sp = new URLSearchParams(Object.assign({ view: view }, params || {}));
    const url = location.pathname + '?' + sp.toString();
    if (replace) history.replaceState({ d: depth }, '', url);
    else { depth++; history.pushState({ d: depth }, '', url); }
    render();
  }
  window.addEventListener('popstate', e => { depth = e.state && e.state.d ? e.state.d : 0; render(); });
  $back.addEventListener('click', () => { if (depth > 0) history.back(); else liff.closeWindow(); });

  let SEQ = 0, TOUCHED = false;
  ['pointerdown', 'keydown', 'input'].forEach(t => document.addEventListener(t, () => { TOUCHED = true; }, true));

  function currentView() {
    const sp = new URLSearchParams(location.search);
    return { view: sp.get('view') || 'list', p: Object.fromEntries(sp.entries()) };
  }

  /** 初めて開く画面で、最初に読むと分かっているもの（一括取得に混ぜて往復を1回にする） */
  function guessCalls(view, p) {
    const localToday = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    if (view === 'list' && (!p.range || p.range === 'fy')) return [{ action: 'balance' }, { action: 'list', params: { filter: { kind: p.kind || '' } } }];
    if (view === 'events' && p.past !== '1') return [{ action: 'events', params: { from: localToday, to: '9999-12-31' } }];
    if (view === 'event' && p.id) return [{ action: 'event', params: { eventId: p.id } }];
    if (view === 'album' && p.key) return [{ action: 'album', params: { albumKey: p.key } }];
    if (view === 'entry' && p.pending) return [{ action: 'pending', params: { pendingId: p.pending } }];
    if (view === 'dues') return [{ action: 'dues', params: { ym: p.ym || localToday.slice(0, 7) } }];
    const one = { albums: 'albums', reports: 'reports', players: 'players', children: 'children' }[view];
    return one ? [{ action: one }] : [];
  }

  /* ---------- 運営からのお知らせ（画面上部）。閉じたものは端末に覚える。重要なものは閉じられない ---------- */
  const NOTICE_HIDDEN = 'tpn:hidden';
  function drawNotices() {
    const el = document.getElementById('notices');
    if (!el) return;
    let hidden = {};
    try { hidden = JSON.parse(localStorage.getItem(NOTICE_HIDDEN) || '{}') || {}; } catch (e) { hidden = {}; }
    const list = ((ME && ME.notices) || []).filter(n => n.level === 'important' || !hidden[n.noticeId]);
    el.innerHTML = list.map(n => '<div class="notice' + (n.level === 'important' ? ' imp' : '') + '">' +
      '<div class="nt">' + (n.level === 'important' ? '【重要】' : '') + esc(n.title || 'お知らせ') + '</div>' +
      (n.body ? '<div class="nb">' + esc(n.body) + '</div>' : '') +
      (n.level === 'important' ? '' : '<button class="nx" data-nx="' + esc(n.noticeId) + '" aria-label="閉じる">×</button>') + '</div>').join('');
    el.querySelectorAll('[data-nx]').forEach(b => b.onclick = () => {
      hidden[b.dataset.nx] = 1;
      try { localStorage.setItem(NOTICE_HIDDEN, JSON.stringify(hidden)); } catch (e) { /* 覚えられなくても閉じる */ }
      b.parentNode.remove();
    });
  }

  async function draw(view, p, silent) {
    $back.style.display = depth > 0 ? '' : 'none';
    if (!silent) window.scrollTo(0, 0);
    drawNotices();
    if (!ME.joined && view !== 'help') {
      setTitle(C.SERVICE_NAME);
      $app.innerHTML = '<div class="card">まだチームに参加していません。<br>トーク画面で「チームを作る」と送るか、招待コード（6文字）を送ってください。</div><button class="btn" id="close">トークに戻る</button>';
      q('#close').onclick = () => liff.closeWindow();
      return;
    }
    $team.textContent = ME.team.name + '（' + ME.roleLabel + '）';
    const fn = VIEWS[view] || VIEWS.list;
    if (!silent) loading();
    try { await fn(p); } catch (e) { showError(e); }
  }

  /**
   * 画面を描く。first=true は起動直後（ME がまだ最新でない）。
   *  - 前回の内容があれば先にそれで描き、裏で最新を一括取得して、違っていて操作もしていなければ描き直す
   *  - 無ければ、ME と最初に読むものを1回の一括取得でまとめて取ってから描く
   */
  async function render(first) {
    const seq = ++SEQ;
    const { view, p } = currentView();
    const k = viewKey();
    const stored = NO_SWR[view] ? null : loadStore(k);
    const cachedMe = loadStore(skey('me'));
    PRELOAD = null; RECORD = null;

    if (stored && stored.calls && stored.calls.length && (ME || cachedMe)) {
      if (!ME) ME = cachedMe;
      PRELOAD = {};
      stored.calls.forEach(c => { PRELOAD[callKey(c.action, c.params)] = c.data; });
      await draw(view, p, false);
      if (seq !== SEQ) return;
      TOUCHED = false;
      let fresh;
      try { fresh = await batch([{ action: 'me' }].concat(stored.calls)); } catch (e) { return; }
      if (seq !== SEQ) return;
      const meOld = JSON.stringify(ME);
      if (fresh[0] && fresh[0].ok) { ME = fresh[0].data; saveStore(skey('me'), ME); }
      const freshCalls = stored.calls.map((c, i) => ({ action: c.action, params: c.params, ok: fresh[i + 1] && fresh[i + 1].ok, data: fresh[i + 1] && fresh[i + 1].data }));
      const changed = JSON.stringify(ME) !== meOld || freshCalls.some((c, i) => !c.ok || JSON.stringify(c.data) !== JSON.stringify(stored.calls[i].data));
      saveStore(k, { calls: freshCalls.filter(c => c.ok).map(c => ({ action: c.action, params: c.params, data: c.data })) });
      if (changed && !TOUCHED && seq === SEQ) {
        PRELOAD = {};
        freshCalls.filter(c => c.ok).forEach(c => { PRELOAD[callKey(c.action, c.params)] = c.data; });
        RECORD = [];
        await draw(view, p, true);
        if (seq === SEQ && RECORD.length) saveStore(k, { calls: RECORD });
        RECORD = null;
      }
      return;
    }

    const guesses = first || !ME ? guessCalls(view, p) : [];
    if (first || !ME) {
      const res = await batch([{ action: 'me' }].concat(guesses));
      if (!res[0].ok) throw new Error(res[0].error);
      ME = res[0].data; saveStore(skey('me'), ME);
      PRELOAD = {};
      guesses.forEach((c, i) => { if (res[i + 1] && res[i + 1].ok) PRELOAD[callKey(c.action, c.params)] = res[i + 1].data; });
    }
    if (seq !== SEQ) return;
    RECORD = [];
    await draw(view, p, false);
    if (seq === SEQ && RECORD.length && !NO_SWR[view]) saveStore(k, { calls: RECORD });
    RECORD = null;
  }

  /* ---------- 会計：一覧 ---------- */
  const VIEWS = {};

  VIEWS.list = async function (p) {
    setTitle('収支一覧');
    const range = p.range || 'fy';
    const kind = p.kind || '';
    const filter = { kind: kind };
    if (range === 'month') { filter.from = ym() + '-01'; filter.to = ym() + '-31'; }
    if (range === 'last') {
      const d = new Date(today() + 'T00:00:00+09:00'); d.setDate(1); d.setMonth(d.getMonth() - 1);
      const y = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      filter.from = y + '-01'; filter.to = y + '-31';
    }
    const [bal, list] = await Promise.all([api('balance'), api('list', { filter: filter })]);
    let html = '<div class="card"><div class="muted">現在の残高</div><div class="big">' + yen(bal.balance) + '</div>' +
      '<div class="muted" style="margin-top:6px">今月 収入 ' + yen(bal.monthIncome) + '／支出 ' + yen(bal.monthExpense) + '<br>年度開始 ' + esc(bal.fyStartDate) + '・前年度繰越 ' + yen(bal.carryover) + '</div></div>';
    // 確認待ちのレシート（読み取りが返信に間に合わなかったもの・カードのボタンを押していないもの）
    if (list.pendings && list.pendings.length) {
      html += '<div class="card"><div style="font-weight:700">確認待ちのレシート（' + list.pendings.length + '件）</div><div class="muted">読み取り結果を確認して、登録してください。</div>' +
        list.pendings.map(x => '<div class="row" data-pend="' + esc(x.pendingId) + '"><div class="l"><div class="t">' + (x.date ? md(x.date) + '（' + wd(x.date) + '） ' : '') + esc(x.store || '（店名読み取れず）') + '</div>' +
          '<div class="s">' + esc(String(x.createdAt).slice(5, 16).replace('-', '/')) + ' 取込' + (x.mine ? '' : '（ほかの方）') + '</div></div>' +
          '<div class="out">' + (x.amount ? yen(x.amount) : '—') + '</div></div>').join('') + '</div>';
    }
    html += '<div class="tabs">' + [['fy', '今年度'], ['month', '今月'], ['last', '先月']].map(r => '<button data-range="' + r[0] + '" class="' + (r[0] === range ? 'on' : '') + '">' + r[1] + '</button>').join('') +
      [['', 'すべて'], ['income', '収入'], ['expense', '支出']].map(r => '<button data-kind="' + r[0] + '" class="' + (r[0] === kind ? 'on' : '') + '">' + r[1] + '</button>').join('') + '</div>';
    html += '<div class="card">';
    if (!list.items.length) html += '<div class="muted">取引はありません</div>';
    list.items.forEach(t => {
      TX[t.txId] = t;
      html += '<div class="row" data-tx="' + t.txId + '"><div class="l"><div class="t">' + md(t.date) + '（' + wd(t.date) + '） ' + esc(t.category) + (t.hasImage ? ' 📷' : '') + '</div>' +
        '<div class="s">' + esc([t.party, t.memo].filter(Boolean).join(' ')) + '</div></div>' +
        '<div class="' + (t.kind === 'income' ? 'in' : 'out') + '">' + (t.kind === 'income' ? '+' : '−') + yen(t.amount) + '</div></div>';
    });
    html += '</div>';
    if (list.canEdit) html += '<button class="btn" id="add">手入力で登録</button>';
    html += '<button class="btn sub" id="rep">収支報告書</button>';
    $app.innerHTML = html;
    qa('[data-range]').forEach(b => b.onclick = () => go('list', { range: b.dataset.range, kind: kind }, true));
    qa('[data-kind]').forEach(b => b.onclick = () => go('list', { range: range, kind: b.dataset.kind }, true));
    qa('[data-tx]').forEach(r => r.onclick = () => go('tx', { id: r.dataset.tx }));
    qa('[data-pend]').forEach(r => r.onclick = () => go('entry', { pending: r.dataset.pend }));
    if (q('#add')) q('#add').onclick = () => go('entry');
    q('#rep').onclick = () => go('report');
  };

  /* ---------- 会計：取引の詳細 ---------- */
  VIEWS.tx = async function (p) {
    const t = TX[p.id];
    if (!t) return go('list', {}, true);
    setTitle('取引の詳細');
    let html = '<div class="card"><div class="muted">' + esc(t.date) + '（' + wd(t.date) + '）・' + (t.kind === 'income' ? '収入' : '支出') + '</div>' +
      '<div class="big ' + (t.kind === 'income' ? 'in' : 'out') + '">' + yen(t.amount) + '</div>' +
      '<div class="row"><div class="l">費目</div><div>' + esc(t.category) + '</div></div>' +
      '<div class="row"><div class="l">相手・店名</div><div>' + esc(t.party || '—') + '</div></div>' +
      (t.time ? '<div class="row"><div class="l">時刻</div><div>' + esc(t.time) + '</div></div>' : '') +
      (t.receiptNo ? '<div class="row"><div class="l">レシート番号</div><div>' + esc(t.receiptNo) + '</div></div>' : '') +
      '<div class="row"><div class="l">メモ</div><div>' + esc(t.memo || '—') + '</div></div>' +
      '<div class="row"><div class="l">登録方法</div><div>' + ({ photo: 'レシート写真', manual: '手入力', dues: '部費' }[t.method] || '') + '</div></div></div>';
    if (t.hasImage) html += '<button class="btn sub" id="img">レシート画像を見る</button>';
    if (ME.canEdit) html += '<button class="btn" id="edit">修正する</button><button class="btn danger" id="cancel">この取引を取り消す</button>';
    $app.innerHTML = html;
    if (q('#img')) q('#img').onclick = () => openReceipt({ txId: t.txId });
    if (q('#edit')) q('#edit').onclick = () => go('entry', { tx: t.txId });
    if (q('#cancel')) q('#cancel').onclick = e => {
      if (!confirm('この取引を取り消しますか？（記録は履歴に残ります）')) return;
      busy(e.target, async () => { await api('cancelTx', { txId: t.txId }); toast('取り消しました'); history.back(); });
    };
  };

  /* ---------- 会計：手入力・修正・レシート確認 ---------- */
  VIEWS.entry = async function (p) {
    if (!ME.canEdit) throw new Error('登録できるのは会計担当の方だけです');
    let v = { kind: 'expense', date: today(), amount: '', category: '', party: '', memo: '', time: '', receiptNo: '' };
    let mode = 'new', pending = null, blocked = null;
    if (p.tx && TX[p.tx]) { v = Object.assign({ time: '', receiptNo: '' }, TX[p.tx]); mode = 'edit'; }
    else if (p.tx) return go('list', {}, true);
    if (p.pending) {
      pending = await api('pending', { pendingId: p.pending });
      v = { kind: 'expense', date: pending.date || today(), amount: pending.amount || '', category: pending.category || '', party: pending.party || '', memo: '',
        time: pending.time || '', receiptNo: pending.receiptNo || '' };
      mode = 'pending';
    }
    setTitle({ new: '手入力', edit: '取引の修正', pending: 'レシートの確認' }[mode]);
    const cats = () => ME.categories[v.kind];
    const dupText = d => d.date + (d.time ? ' ' + d.time : '') + '・' + (d.party || '（店名なし）') + '・' + yen(d.amount);
    /** 二重登録の判定で止められたときの表示。代表だけが「別の取引として登録」を選べる */
    function dupBox(b) {
      if (b.blocked === 'lock') return '<div class="card" id="dupbox"><div class="err">同じレシートがすでに登録されているため、登録しませんでした。<br>登録済み：' + esc(dupText(b.dup)) + '</div>' +
        '<button class="btn sub" id="tolist">収支一覧を見る</button></div>';
      return '<div class="card" id="dupbox"><div class="err">同じ店・日付・金額の取引がすでにあります（時刻が空欄のため、同じレシートか判断できません）。<br>登録済み：' + esc(dupText(b.dup)) + '</div>' +
        (b.canForce ? '<div class="muted">別のレシートなら「別の取引として登録」を押してください（記録が残ります）。</div><button class="btn" id="force">別の取引として登録</button>'
          : '<div class="muted">時刻がわかれば入力してください。別の取引として登録できるのは代表だけです。</div>') + '</div>';
    }
    function draw() {
      let html = '';
      if (pending) html += '<div class="card"><div class="muted">AIが読み取った内容です。違っていたら直してください。</div>' +
        (pending.dupLevel === 'lock' && pending.dup ? '<div class="err">同じレシートがすでに登録されています（' + esc(dupText(pending.dup)) + '）。このままでは登録できません。</div>'
          : pending.duplicate ? '<div class="err">同じ店・日付・金額の取引がすでにあります' + (pending.dup ? '（' + esc(dupText(pending.dup)) + '）' : '') + '。二重登録にご注意ください。</div>' : '') +
        (pending.hasImage ? '<button class="btn sub" id="img">レシート画像を見る</button>' : '') +
        '<button class="btn danger" id="discard">このレシートは登録しない</button></div>';
      html += '<div class="card">';
      if (mode !== 'pending') html += '<label>区分</label><div class="seg"><button data-k="expense" class="' + (v.kind === 'expense' ? 'on no' : '') + '">支出</button><button data-k="income" class="' + (v.kind === 'income' ? 'on' : '') + '">収入</button></div>';
      html += '<label>日付</label><input type="date" id="date" value="' + esc(v.date) + '">' +
        '<label>金額（円）</label><input type="number" inputmode="numeric" id="amount" value="' + esc(v.amount) + '" placeholder="例 3280">' +
        '<label>費目</label><div class="chips">' + cats().map(c => '<button class="chip ' + (c === v.category ? 'on' : '') + '" data-c="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' +
        '<label>' + (v.kind === 'income' ? '相手（誰から）' : '店名・支払先') + '</label><input id="party" value="' + esc(v.party) + '">' +
        (v.kind === 'expense' ? '<label>時刻（レシートに印字があれば）</label><input type="time" id="time" value="' + esc(v.time) + '">' +
          '<label>レシート番号（任意）</label><input id="receiptNo" value="' + esc(v.receiptNo) + '" placeholder="例 0012">' : '') +
        '<label>メモ</label><input id="memo" value="' + esc(v.memo) + '" placeholder="例 夏季大会のボール">' +
        '<div class="err" id="err"></div><button class="btn" id="save">' + (mode === 'edit' ? '修正を保存' : '登録する') + '</button></div>';
      if (blocked) html += dupBox(blocked);
      $app.innerHTML = html;
      const keep = () => {
        v.date = q('#date').value; v.amount = q('#amount').value; v.party = q('#party').value; v.memo = q('#memo').value;
        if (q('#time')) { v.time = q('#time').value; v.receiptNo = q('#receiptNo').value; }
      };
      qa('[data-k]').forEach(b => b.onclick = () => { keep(); v.kind = b.dataset.k; v.category = ''; blocked = null; draw(); });
      qa('[data-c]').forEach(b => b.onclick = () => { keep(); v.category = b.dataset.c; draw(); });
      // 内容を直し始めたら、前回の判定結果は消す（画面は描き直さない）
      ['#date', '#amount', '#party', '#time', '#receiptNo'].forEach(s => { if (q(s)) q(s).addEventListener('input', () => { blocked = null; if (q('#dupbox')) q('#dupbox').remove(); }); });
      if (q('#img')) q('#img').onclick = () => openReceipt({ pendingId: pending.pendingId });
      if (q('#tolist')) q('#tolist').onclick = () => go('list', {}, true);
      // 確認画面を閉じる：収支一覧から開いたなら一覧へ、トークのカードから開いたならトークへ戻る
      const leave = () => { if (depth > 0) go('list', {}, true); else setTimeout(() => liff.closeWindow(), 900); };
      if (q('#discard')) q('#discard').onclick = e => {
        if (!confirm('このレシートを登録せずに閉じますか？')) return;
        busy(e.target, async () => { await api('discardPending', { pendingId: pending.pendingId }); toast('登録しませんでした'); leave(); });
      };
      const save = (btn, force) => {
        keep();
        if (!v.category) { q('#err').textContent = '費目を選んでください'; return; }
        busy(btn, async () => {
          const exp = v.kind === 'expense';
          const body = { date: v.date, kind: v.kind, category: v.category, amount: v.amount, party: v.party, memo: v.memo, time: exp ? v.time : '', receiptNo: exp ? v.receiptNo : '' };
          let r;
          if (mode === 'edit') r = await api('updateTx', { txId: v.txId, changes: body, force: !!force });
          else r = await api('addTx', Object.assign(body, pending ? { pendingId: pending.pendingId } : {}, { force: !!force }));
          if (r.blocked) {
            blocked = r; draw();
            const box = q('#force') || q('#tolist'); if (box) box.scrollIntoView({ block: 'center' });
            return;
          }
          toast((force ? '別の取引として' : '') + '保存しました。残高 ' + yen(r.balance));
          if (mode === 'pending') { leave(); return; }
          go('list', {}, true);
        }).catch(err => { if (q('#err')) q('#err').textContent = err.message; });
      };
      q('#save').onclick = e => save(e.target, false);
      if (q('#force')) q('#force').onclick = e => save(e.target, true);
    }
    draw();
  };

  /* ---------- 部費 ---------- */
  VIEWS.dues = async function (p) {
    setTitle('部費の納入');
    const month = p.ym || ym();
    const d = await api('dues', { ym: month });
    let html = '<div class="card"><label>対象月</label><input type="month" id="ym" value="' + month + '">' +
      '<div class="muted" style="margin-top:8px">チェックを付けて保存すると、収入「部費」として登録されます（外すと取り消し）。標準の月額：' + yen(d.monthlyFee) + '</div></div>';
    if (!d.items.length) html += '<div class="card">部員が登録されていません。<button class="btn" id="pl">部員名簿を登録</button></div>';
    else {
      const unpaid = d.items.filter(i => !i.paid).length;
      html += '<div class="card"><div class="muted">納入 ' + (d.items.length - unpaid) + '人／未納 ' + unpaid + '人</div>' +
        d.items.map(i => '<label class="check" style="margin:0;color:var(--ink);font-size:15px"><input type="checkbox" data-p="' + i.playerId + '" ' + (i.paid ? 'checked' : '') + '>' +
          '<span style="flex:1">' + esc(i.name) + ' <span class="muted">' + esc(i.grade) + '</span>' + (i.paid ? '<br><span class="muted">' + esc(i.paidDate) + ' 納入</span>' : '') + '</span><span>' + yen(i.paid ? i.amount : i.fee) + '</span></label>').join('') +
        '<label>納入日（新しくチェックした分）</label><input type="date" id="pd" value="' + today() + '">' +
        '<button class="btn" id="save">保存する</button></div>';
      // 未納の案内：公式アカウントからは送らず、会計担当・代表自身のLINEから共有する（通数を使わない）
      const fams = d.families || [], nop = d.noParent || [];
      if (unpaid) {
        html += '<div class="card"><div style="font-weight:700">未納のご案内</div>' +
          '<div class="muted">あなたのLINEから、保護者の方やグループに送ります。保護者ごとの案内には、その家庭のお子さんの名前だけが入ります。</div>' +
          fams.map(f => '<div class="row"><div class="l"><div class="t">' + esc(f.parentName) + ' さん</div><div class="s">' + f.children.map(c => esc(c.name) + 'さん ' + yen(c.fee)).join('・') + '</div></div>' +
            '<button class="chip" data-share="' + esc(f.key) + '">LINEで共有</button></div>').join('') +
          (nop.length ? '<div class="muted" style="margin-top:8px">保護者が「わが子の登録」をしていない未納の部員：' + nop.map(c => esc(c.name)).join('、') + '（全体向けの案内をお使いください）</div>' : '') +
          '<button class="btn sub" id="shareAll">全体向けの案内をLINEで共有（名前なし）</button></div>';
      }
    }
    html += '<button class="btn sub" id="pl2">部員名簿を編集</button>';
    $app.innerHTML = html;
    q('#ym').onchange = e => go('dues', { ym: e.target.value }, true);
    if (q('#pl')) q('#pl').onclick = () => go('players');
    q('#pl2').onclick = () => go('players');
    if (q('#save')) q('#save').onclick = e => busy(e.target, async () => {
      const items = qa('[data-p]').map(c => ({ playerId: c.dataset.p, paid: c.checked }));
      const r = await api('saveDues', { ym: month, items: items, paidDate: q('#pd').value });
      toast('保存しました（登録 ' + r.added + '件・取消 ' + r.removed + '件）');
      go('dues', { ym: month }, true);
    });
    const monthLabel = Number(month.slice(0, 4)) + '年' + Number(month.slice(5, 7)) + '月';
    qa('[data-share]').forEach(b => b.onclick = () => {
      const f = (d.families || []).find(x => x.key === b.dataset.share);
      if (!f) return;
      share([{ type: 'text', text: '【' + ME.team.name + '】' + monthLabel + '分の部費のお知らせ\n' +
        f.children.map(c => '・' + c.name + 'さん ' + yen(c.fee)).join('\n') +
        '\nのお支払いが確認できていません。会計担当までお願いします。\n（行き違いの場合はご容赦ください）' }]);
    });
    if (q('#shareAll')) q('#shareAll').onclick = () => share([{ type: 'text', text: '【' + ME.team.name + '】' + monthLabel + '分の部費について\n' +
      'お支払いをまだ確認できていないご家庭があります。お心当たりの方は、会計担当までお願いします。\n（行き違いの場合はご容赦ください）' }]);
  };

  /* ---------- 部員名簿 ---------- */
  VIEWS.players = async function () {
    setTitle('部員名簿');
    let list = await api('players');
    function draw() {
      let html = '<div class="card"><div class="muted">部費の欄は空欄なら標準の月額（' + yen(ME.team.monthlyFee) + '）。兄弟割引などは個別に入力。</div>';
      list.forEach((pl, i) => {
        html += '<div style="border-bottom:1px solid var(--line);padding:8px 0" data-i="' + i + '">' +
          '<div style="display:flex;gap:6px"><input placeholder="名前" data-f="name" value="' + esc(pl.name) + '" style="flex:2"><input placeholder="学年" data-f="grade" value="' + esc(pl.grade) + '" style="flex:1"></div>' +
          '<div style="display:flex;gap:6px;margin-top:6px;align-items:center"><input placeholder="部費（空欄=標準）" type="number" inputmode="numeric" data-f="fee" value="' + esc(pl.fee) + '" style="flex:2">' +
          '<label style="margin:0;display:flex;align-items:center;gap:4px;flex:1"><input type="checkbox" data-f="active" ' + (pl.active !== false ? 'checked' : '') + ' style="width:20px;height:20px">在籍</label></div>' +
          (pl.parents ? '<div class="muted">保護者登録 ' + pl.parents + '人</div>' : '') + '</div>';
      });
      html += '<button class="btn sub" id="add">＋ 部員を追加</button><button class="btn" id="save">保存する</button></div>';
      $app.innerHTML = html;
      q('#add').onclick = () => { read(); list.push({ name: '', grade: '', fee: '', active: true }); draw(); };
      q('#save').onclick = e => busy(e.target, async () => { read(); list = await api('savePlayers', { players: list }); toast('保存しました'); draw(); });
    }
    function read() {
      qa('[data-i]').forEach(row => {
        const pl = list[Number(row.dataset.i)];
        row.querySelectorAll('[data-f]').forEach(inp => { pl[inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value; });
      });
    }
    if (!ME.isEditor) throw new Error('会計担当の方だけが使えます');
    draw();
  };

  /* ---------- 収支報告書 ---------- */
  VIEWS.report = async function () {
    setTitle('収支報告書');
    const reports = await api('reports');
    const fyStart = ME.team.fyStartDate;
    const fyEndD = new Date(fyStart + 'T00:00:00+09:00'); fyEndD.setFullYear(fyEndD.getFullYear() + 1); fyEndD.setDate(fyEndD.getDate() - 1);
    const fyEnd = fyEndD.getFullYear() + '-' + String(fyEndD.getMonth() + 1).padStart(2, '0') + '-' + String(fyEndD.getDate()).padStart(2, '0');
    const halfD = new Date(fyStart + 'T00:00:00+09:00'); halfD.setMonth(halfD.getMonth() + 6); halfD.setDate(halfD.getDate() - 1);
    const half = halfD.getFullYear() + '-' + String(halfD.getMonth() + 1).padStart(2, '0') + '-' + String(halfD.getDate()).padStart(2, '0');
    let html = '';
    if (ME.isEditor) {
      html += '<div class="card"><label>期間</label><div class="chips"><button class="chip on" data-r="fy">今年度</button><button class="chip" data-r="half">上半期</button><button class="chip" data-r="free">期間を指定</button></div>' +
        '<div class="pair"><div><label>開始</label><input type="date" id="from" value="' + fyStart + '"></div><div><label>終了</label><input type="date" id="to" value="' + fyEnd + '"></div></div>' +
        '<label class="check" style="margin-top:8px;color:var(--ink)"><input type="checkbox" id="detail">取引明細を付ける（2ページ目以降）</label>' +
        '<button class="btn" id="make">PDFを作成</button><div id="result"></div></div>';
    }
    html += '<div class="card"><div class="muted">作成済みの報告書</div>' + (reports.length ? reports.map(r =>
      '<div class="row"><div class="l"><div class="t">' + esc(r.title) + '</div><div class="s">' + esc(r.from) + '〜' + esc(r.to) + '・' + esc(r.createdAt.slice(0, 10)) + '作成</div></div><button class="chip" data-open="' + esc(r.reportId) + '">開く</button></div>').join('') : '<div class="muted">まだありません</div>') + '</div>';
    $app.innerHTML = html;
    qa('[data-open]').forEach(b => b.onclick = () => openReport(b.dataset.open));
    if (!ME.isEditor) return;
    qa('[data-r]').forEach(b => b.onclick = () => {
      qa('[data-r]').forEach(x => x.classList.remove('on')); b.classList.add('on');
      if (b.dataset.r === 'fy') { q('#from').value = fyStart; q('#to').value = fyEnd; }
      if (b.dataset.r === 'half') { q('#from').value = fyStart; q('#to').value = half; }
    });
    q('#make').onclick = e => busy(e.target, async () => {
      const r = await api('createReport', { from: q('#from').value, to: q('#to').value, detail: q('#detail').checked });
      q('#result').innerHTML = '<div class="card" style="margin-top:12px;background:var(--main-weak)"><b>作成しました</b><div class="muted">収入 ' + yen(r.summary.income) + '／支出 ' + yen(r.summary.expense) + '／次期繰越 ' + yen(r.summary.closing) + '</div>' +
        '<button class="btn" id="openR">PDFを開く</button><button class="btn sub" id="shareR">LINEグループに共有</button></div>';
      q('#openR').onclick = () => openReport(r.reportId);
      q('#shareR').onclick = () => share([{ type: 'text', text: '【' + ME.team.name + '】収支報告書を作成しました（' + r.from + '〜' + r.to + '）\nチームのメンバーは、こちらから開けます（LINEでのログインが必要です）\n' + liffUrl('report') }]);
    });
  };

  /* ---------- 非公開ファイルの表示（ドライブは非公開のまま、API経由で中身を受け取る） ---------- */
  function b64Blob(b64, mime) {
    const bin = atob(b64); const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: mime });
  }
  function overlay(inner) {
    const v = document.createElement('div'); v.className = 'viewer';
    v.innerHTML = '<div class="vbody">' + inner + '</div><div class="bar"><button class="btn sub" id="vclose">閉じる</button></div>';
    document.body.appendChild(v);
    v._urls = [];
    v.querySelector('#vclose').onclick = () => { v.remove(); v._urls.forEach(u => URL.revokeObjectURL(u)); };
    return v;
  }
  async function openReceipt(params) {
    const v = overlay('<div class="center" style="color:#fff">読み込み中…</div>');
    const body = v.querySelector('.vbody');
    let shown = false;
    const put = r => { body.innerHTML = '<img alt="レシート画像" src="data:' + esc(r.mime) + ';base64,' + r.data + '">'; shown = true; };
    api('receiptImage', Object.assign({ size: 'thumb' }, params)).then(r => { if (!shown && r.thumb) put(r); }).catch(() => { /* 縮小版が無くても本体を待つ */ });
    try {
      const r = await api('receiptImage', params);
      if (document.body.contains(v)) put(r);
    } catch (e) { if (!shown) { v.remove(); toast(e.message); } }
  }
  let pdfjsReady = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsReady) pdfjsReady = new Promise((ok, ng) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; ok(window.pdfjsLib); };
      s.onerror = () => { pdfjsReady = null; ng(new Error('PDFの表示部品を読み込めませんでした')); };
      document.head.appendChild(s);
    });
    return pdfjsReady;
  }
  async function savePdf(blob, name) {
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function openReport(reportId) {
    const v = overlay('<div class="center" style="color:#fff">読み込み中…</div>');
    try {
      const r = await api('reportPdf', { reportId: reportId });
      const blob = b64Blob(r.data, 'application/pdf');
      const dl = document.createElement('button'); dl.className = 'btn'; dl.id = 'vsave'; dl.textContent = '保存・共有';
      dl.onclick = () => savePdf(blob, r.name || 'report.pdf').catch(e => toast(e.message));
      v.querySelector('.bar').appendChild(dl);
      const body = v.querySelector('.vbody');
      try {
        const pdfjs = await loadPdfJs();
        const doc = await pdfjs.getDocument({ data: atob(r.data) }).promise;
        body.innerHTML = '';
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const w1 = page.getViewport({ scale: 1 }).width;
          const vp = page.getViewport({ scale: Math.min(3, (body.clientWidth || 360) * (window.devicePixelRatio || 1) / w1) });
          const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; c.className = 'pdfpage';
          body.appendChild(c);
          await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        }
      } catch (e) {
        // 表示部品が使えないときは、端末のPDF表示に任せる
        const url = URL.createObjectURL(blob); v._urls.push(url);
        body.innerHTML = '<iframe title="収支報告書" src="' + url + '" style="width:100%;flex:1;border:0;background:#fff"></iframe>';
      }
    } catch (e) { v.remove(); toast(e.message); }
  }

  async function share(messages) {
    if (!liff.isApiAvailable('shareTargetPicker')) { toast('この端末では共有できません。LINEアプリで開いてください'); return; }
    try {
      const res = await liff.shareTargetPicker(messages);
      if (res) toast('共有しました');
    } catch (e) { toast('共有できませんでした：' + e.message); }
  }

  /* ---------- 予定・出欠 ---------- */
  VIEWS.events = async function (p) {
    setTitle('予定・出欠');
    const past = p.past === '1';
    let from = today(), to = '9999-12-31';
    if (past) { const d = new Date(today() + 'T00:00:00+09:00'); d.setMonth(d.getMonth() - 3); from = d.toISOString().slice(0, 10); to = today(); }
    const list = await api('events', { from: from, to: to });
    if (past) list.reverse();
    let html = '<div class="tabs"><button class="' + (past ? '' : 'on') + '" data-past="0">これから</button><button class="' + (past ? 'on' : '') + '" data-past="1">過去3か月</button></div><div class="card">';
    if (!list.length) html += '<div class="muted">予定はありません</div>';
    list.forEach(e => {
      html += '<div class="row" data-e="' + e.eventId + '"><div class="l"><div class="t">' + md(e.date) + '（' + wd(e.date) + '） ' + esc(e.title) + '</div>' +
        '<div class="s"><span class="tag">' + esc(e.type) + '</span>' + esc([e.start && (e.start + (e.end ? '〜' + e.end : '')), e.place].filter(Boolean).join(' ')) + '</div></div>' +
        '<div style="text-align:right;font-size:12px">' + (e.myAnswered === false && !past ? '<span class="tag red">未回答</span><br>' : '') + '<span class="muted">出' + e.count.yes + '・欠' + e.count.no + '</span></div></div>';
    });
    html += '</div>';
    if (ME.isEditor) html += '<button class="btn" id="new">予定を作る</button>';
    $app.innerHTML = html;
    qa('[data-past]').forEach(b => b.onclick = () => go('events', { past: b.dataset.past }, true));
    qa('[data-e]').forEach(r => r.onclick = () => go('event', { id: r.dataset.e }));
    if (q('#new')) q('#new').onclick = () => go('eventEdit');
  };

  VIEWS.eventEdit = async function (p) {
    if (!ME.isEditor) throw new Error('予定を作れるのは会計担当・代表だけです');
    let v = { date: today(), start: '', end: '', type: '練習', title: '', place: '', memo: '', deadline: '' };
    if (p.id) { const d = await api('event', { eventId: p.id }); v = d.event; }
    setTitle(p.id ? '予定の編集' : '予定を作る');
    function draw() {
      $app.innerHTML = '<div class="card"><label>種類</label><div class="chips">' + ME.eventTypes.map(t => '<button class="chip ' + (t === v.type ? 'on' : '') + '" data-t="' + t + '">' + t + '</button>').join('') + '</div>' +
        '<label>予定の名前</label><input id="title" value="' + esc(v.title) + '" placeholder="例 練習試合 vs ○○クラブ">' +
        '<label>日付</label><input type="date" id="date" value="' + esc(v.date) + '">' +
        '<div class="pair"><div><label>開始</label><input type="time" id="start" value="' + esc(v.start) + '"></div><div><label>終了</label><input type="time" id="end" value="' + esc(v.end) + '"></div></div>' +
        '<label>場所</label><input id="place" value="' + esc(v.place) + '">' +
        '<label>連絡事項</label><textarea id="memo" placeholder="持ち物・集合場所など">' + esc(v.memo) + '</textarea>' +
        '<label>出欠の回答期限（任意）</label><input type="date" id="deadline" value="' + esc(v.deadline) + '">' +
        '<div class="err" id="err"></div><button class="btn" id="save">保存する</button>' + (p.id ? '<button class="btn danger" id="del">この予定を削除</button>' : '') + '</div>';
      qa('[data-t]').forEach(b => b.onclick = () => { read(); v.type = b.dataset.t; draw(); });
      q('#save').onclick = e => { read(); busy(e.target, async () => {
        const d = await api('saveEvent', { event: Object.assign({}, v, { eventId: p.id || '' }) });
        toast('保存しました'); go('event', { id: d.event.eventId }, true);
      }).catch(err => { q('#err').textContent = err.message; }); };
      if (q('#del')) q('#del').onclick = e => { if (confirm('この予定を削除しますか？')) busy(e.target, async () => { await api('cancelEvent', { eventId: p.id }); toast('削除しました'); go('events', {}, true); }); };
    }
    function read() { ['title', 'date', 'start', 'end', 'place', 'memo', 'deadline'].forEach(k => { v[k] = q('#' + k).value; }); }
    draw();
  };

  const ST = { yes: '出席', no: '欠席', maybe: '未定', none: '未回答' };

  VIEWS.event = async function (p) {
    const d = await api('event', { eventId: p.id });
    const e = d.event;
    setTitle(e.title);
    let html = '<div class="card"><div class="muted"><span class="tag">' + esc(e.type) + '</span>' + esc(e.date) + '（' + wd(e.date) + '）' + esc(e.start ? ' ' + e.start + (e.end ? '〜' + e.end : '') : '') + '</div>' +
      '<div style="font-size:18px;font-weight:700;margin:6px 0">' + esc(e.title) + '</div>' +
      (e.place ? '<div>📍 ' + esc(e.place) + '</div>' : '') + (e.memo ? '<div style="white-space:pre-wrap;margin-top:8px">' + esc(e.memo) + '</div>' : '') +
      (e.deadline ? '<div class="muted" style="margin-top:8px">回答期限：' + esc(e.deadline) + (d.closed ? '（締切済み）' : '') + '</div>' : '') + '</div>';
    html += '<div class="card"><div class="sum"><div>出席<b>' + d.count.yes + '</b></div><div>欠席<b>' + d.count.no + '</b></div><div>未定<b>' + d.count.maybe + '</b></div><div>未回答<b>' + (d.count.none || 0) + '</b></div></div></div>';
    const answerBlock = (rows, title) => '<div class="card"><div class="muted">' + title + '</div>' + rows.map(r =>
      '<div style="padding:10px 0;border-bottom:1px solid var(--line)" data-pid="' + r.playerId + '"><div>' + esc(r.name) + ' <span class="muted">' + esc(r.grade) + '</span></div>' +
      '<div class="seg">' + ['yes', 'no', 'maybe'].map(s => '<button data-s="' + s + '" class="' + (r.status === s ? 'on ' + s : '') + '">' + ST[s] + '</button>').join('') + '</div>' +
      '<input data-cm placeholder="ひとこと（遅刻・早退など）" value="' + esc(r.comment) + '" style="margin-top:6px"></div>').join('') +
      '<button class="btn" data-save>回答を送る</button></div>';
    if (d.mine.length && !(d.closed && !ME.isEditor)) html += answerBlock(d.mine, 'お子さんの出欠');
    else if (!d.mine.length && !ME.isEditor) html += '<div class="card">出欠を回答するには、先に「わが子の登録」をしてください。<button class="btn sub" id="kids">わが子の登録</button></div>';
    if (d.all) html += answerBlock(d.all, '全員の出欠（会計担当・代表は代わりに回答できます）');
    if (ME.isEditor) html += '<button class="btn" id="share">LINEグループに出欠を依頼</button><button class="btn sub" id="edit">予定を編集</button>';
    html += '<button class="btn sub" id="album">この予定のアルバム</button>';
    $app.innerHTML = html;
    qa('[data-pid]').forEach(row => row.querySelectorAll('[data-s]').forEach(b => b.onclick = () => {
      row.querySelectorAll('[data-s]').forEach(x => x.className = ''); b.className = 'on ' + b.dataset.s; row.dataset.st = b.dataset.s;
    }));
    qa('[data-save]').forEach(btn => btn.onclick = ev => {
      const card = ev.target.closest('.card');
      const answers = Array.from(card.querySelectorAll('[data-pid]')).map(r => {
        const on = r.querySelector('[data-s].on');
        return on ? { playerId: r.dataset.pid, status: on.dataset.s, comment: r.querySelector('[data-cm]').value } : null;
      }).filter(Boolean);
      if (!answers.length) { toast('出席・欠席・未定を選んでください'); return; }
      busy(ev.target, async () => { await api('answer', { eventId: e.eventId, answers: answers }); toast('回答しました'); go('event', { id: e.eventId }, true); });
    });
    if (q('#kids')) q('#kids').onclick = () => go('children');
    if (q('#edit')) q('#edit').onclick = () => go('eventEdit', { id: e.eventId });
    q('#album').onclick = () => go('album', { key: 'E:' + e.eventId });
    if (q('#share')) q('#share').onclick = () => share([eventFlex(e)]);
  };

  function eventFlex(e) {
    const when = e.date.replace(/-/g, '/') + '（' + wd(e.date) + '）' + (e.start ? ' ' + e.start + (e.end ? '〜' + e.end : '') : '');
    const body = [
      { type: 'text', text: ME.team.name, size: 'xs', color: '#888888' },
      { type: 'text', text: e.title, weight: 'bold', size: 'lg', wrap: true, margin: 'sm' },
      { type: 'text', text: '🗓 ' + when, size: 'sm', wrap: true, margin: 'md' },
    ];
    if (e.place) body.push({ type: 'text', text: '📍 ' + e.place, size: 'sm', wrap: true });
    if (e.deadline) body.push({ type: 'text', text: '回答期限：' + e.deadline.replace(/-/g, '/'), size: 'sm', color: '#D93025', margin: 'md' });
    return {
      type: 'flex', altText: '【出欠のお願い】' + e.title + ' ' + when,
      contents: {
        type: 'bubble',
        body: { type: 'box', layout: 'vertical', contents: body },
        footer: { type: 'box', layout: 'vertical', contents: [{ type: 'button', style: 'primary', color: '#06A35A', action: { type: 'uri', label: '出欠を回答する', uri: liffUrl('event', { id: e.eventId }) } }] },
      },
    };
  }

  /* ---------- わが子の登録 ---------- */
  VIEWS.children = async function () {
    setTitle('わが子の登録');
    const d = await api('children');
    let html = '<div class="card"><div class="muted">お子さんを選んで保存してください。出欠の回答と、部費のお知らせに使います。名前がない場合は会計担当の方に名簿への登録を依頼してください。</div>';
    if (!d.all.length) html += '<div class="muted" style="margin-top:10px">まだ部員が登録されていません。</div>';
    d.all.forEach(pl => { html += '<label class="check" style="margin:0;color:var(--ink);font-size:15px"><input type="checkbox" data-p="' + pl.playerId + '" ' + (d.mine.indexOf(pl.playerId) >= 0 ? 'checked' : '') + '>' + esc(pl.name) + ' <span class="muted">' + esc(pl.grade) + '</span></label>'; });
    html += '<button class="btn" id="save">保存する</button></div>';
    $app.innerHTML = html;
    q('#save').onclick = e => busy(e.target, async () => {
      await api('linkChildren', { playerIds: qa('[data-p]').filter(c => c.checked).map(c => c.dataset.p) });
      toast('保存しました');
    });
  };

  /* ---------- 写真・アルバム ---------- */
  /** 縮小版を6枚ずつ、3本まで並行して取り、届いたものから表示する（本体は開いたときに読む） */
  async function loadThumbs(ids) {
    const show = id => qa('[data-ph="' + id + '"]').forEach(el => { if (THUMBS[id]) el.style.backgroundImage = 'url(' + THUMBS[id] + ')'; });
    ids.forEach(show);
    const need = ids.filter(id => !THUMBS[id]);
    const chunks = [];
    for (let i = 0; i < need.length; i += 6) chunks.push(need.slice(i, i + 6));
    const worker = async () => {
      while (chunks.length) {
        const chunk = chunks.shift();
        const res = await api('photoData', { photoIds: chunk, size: 'thumb' });
        res.forEach(r => { THUMBS[r.photoId] = 'data:' + r.mime + ';base64,' + r.data; show(r.photoId); });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  function resizeImage(file, max) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(img.src);
        resolve(cv.toDataURL('image/jpeg', 0.8).split(',')[1]);
      };
      img.onerror = () => reject(new Error('画像を読み込めませんでした'));
      img.src = URL.createObjectURL(file);
    });
  }

  async function uploadFiles(files, date, btn) {
    let done = 0, lastKey = '';
    const label = btn.textContent; btn.disabled = true;
    try {
      for (const f of files) {
        btn.textContent = 'アップ中… ' + (done + 1) + '/' + files.length;
        const data = await resizeImage(f, 1280);  // 送る量を減らす（長辺1280px・画質0.8。スマホの画面で見るには十分）
        const r = await api('uploadPhoto', { data: data, mime: 'image/jpeg', date: date });
        lastKey = r.albumKey; done++;
      }
      toast(done + '枚をアルバムに追加しました');
    } catch (e) { toast((done ? done + '枚追加しました。' : '') + e.message); }
    finally { btn.disabled = false; btn.textContent = label; }
    return lastKey;
  }

  // 残り枚数の表示。limit が null なら上限なし（テスト利用中）
  function leftOf(u) { return !u || u.limit === null || u.limit === undefined ? '上限なし' : u.left + '/' + u.limit + '枚'; }
  function uploadButtonHtml(left) {
    return '<label class="btn" style="text-align:center;margin-top:0">写真をアップする<input type="file" accept="image/*" multiple id="file" style="display:none"></label>' +
      '<div class="muted" style="text-align:center;margin:6px 0 12px">今月の残り ' + (left === null || left === undefined ? '上限なし' : left + '枚') + '</div>';
  }

  VIEWS.albums = async function () {
    setTitle('アルバム');
    const d = await api('albums');
    let html = uploadButtonHtml(d.usage.left) + '<div class="muted" style="margin-bottom:8px">写真は、その日の予定のアルバムに自動で入ります。予定がない日は月ごとのアルバムに入ります。</div>';
    if (!d.albums.length) html += '<div class="center">まだ写真はありません</div>';
    html += '<div class="albums">' + d.albums.map(a => '<div class="album" data-a="' + esc(a.albumKey) + '"><div class="cover" data-ph="' + a.coverId + '"></div><div class="cap">' + esc(a.title) + '<br><span class="muted">' + a.count + '枚</span></div></div>').join('') + '</div>';
    $app.innerHTML = html;
    qa('[data-a]').forEach(el => el.onclick = () => go('album', { key: el.dataset.a }));
    q('#file').onchange = async e => {
      const files = Array.from(e.target.files || []); if (!files.length) return;
      await uploadFiles(files, today(), e.target.parentElement);
      go('albums', {}, true);
    };
    loadThumbs(d.albums.map(a => a.coverId)).catch(() => {});
  };

  VIEWS.album = async function (p) {
    const d = await api('album', { albumKey: p.key });
    setTitle(d.title);
    const usage = ME.usage.photos;
    let date = today();
    if (p.key.indexOf('M:') === 0 && p.key.slice(2) !== ym()) date = p.key.slice(2) + '-01';
    if (p.key.indexOf('E:') === 0 && d.eventDate) date = d.eventDate;
    let html = uploadButtonHtml(usage.left);
    if (!d.photos.length) html += '<div class="center">このアルバムにはまだ写真がありません</div>';
    html += '<div class="grid">' + d.photos.map(ph => '<div class="ph" data-ph="' + ph.photoId + '" data-open="' + ph.photoId + '" data-mine="' + (ph.mine ? 1 : 0) + '"></div>').join('') + '</div>';
    $app.innerHTML = html;
    q('#file').onchange = async e => {
      const files = Array.from(e.target.files || []); if (!files.length) return;
      await uploadFiles(files, date, e.target.parentElement);
      ME = await api('me');
      go('album', { key: p.key }, true);
    };
    qa('[data-open]').forEach(el => el.onclick = () => openPhoto(el.dataset.open, el.dataset.mine === '1' || d.canDeleteAll, p.key));
    loadThumbs(d.photos.map(ph => ph.photoId)).catch(() => {});
  };

  async function openPhoto(id, canDelete, key) {
    const v = document.createElement('div'); v.className = 'viewer';
    v.innerHTML = '<img alt=""><div class="bar"><button class="btn sub" id="vclose">閉じる</button>' + (canDelete ? '<button class="btn danger" id="vdel">削除</button>' : '') + '</div>';
    document.body.appendChild(v);
    const img = v.querySelector('img');
    if (THUMBS[id]) img.src = THUMBS[id];
    v.querySelector('#vclose').onclick = () => v.remove();
    if (canDelete) v.querySelector('#vdel').onclick = async () => {
      if (!confirm('この写真を削除しますか？')) return;
      try { await api('deletePhoto', { photoId: id }); v.remove(); toast('削除しました'); go('album', { key: key }, true); } catch (e) { toast(e.message); }
    };
    try { const r = await api('photoData', { photoIds: [id], size: 'full' }); img.src = 'data:' + r[0].mime + ';base64,' + r[0].data; } catch (e) { toast(e.message); }
  }

  /* ---------- 設定・その他 ---------- */
  VIEWS.settings = async function () {
    setTitle('設定・その他');
    const u = ME.usage;
    let html = '<div class="card"><div style="font-weight:700">' + esc(ME.team.name) + '</div><div class="muted">あなたの役割：' + esc(ME.roleLabel) + '<br>プラン：' + esc(ME.planLabel) + (ME.paidUntil ? '（有料期限 ' + esc(ME.paidUntil) + '）' : '') + '</div>' +
      '<div class="muted" style="margin-top:6px">' + (ME.trialLastDay ? 'お試しは ' + esc(ME.trialLastDay) + ' まで<br>' : '') +
      '今月の残り：レシート ' + leftOf(u.receipts) + '・写真 ' + leftOf(u.photos) + '</div></div>';
    if (ME.teams.length > 1) html += '<div class="card"><div class="muted">チームの切り替え</div>' + ME.teams.map(t => '<div class="row"><div class="l">' + esc(t.name) + '</div>' + (t.teamId === ME.team.teamId ? '<span class="tag green">表示中</span>' : '<button class="chip" data-sw="' + t.teamId + '">切替</button>') + '</div>').join('') + '</div>';
    if (!ME.isEditor) html += '<button class="btn sub" id="kids">わが子の登録</button>';
    if (ME.isOwner) {
      const t = ME.team;
      html += '<div class="card"><div style="font-weight:700">招待コード</div><div class="row"><div class="l">会計担当の方用</div><b>' + esc(t.editorCode) + '</b></div><div class="row"><div class="l">保護者・指導者の方用</div><b>' + esc(t.viewerCode) + '</b></div>' +
        '<button class="btn sub" id="invite">保護者用の招待をグループに送る</button></div>';
      html += '<div class="card"><div style="font-weight:700">チームの設定</div><label>チーム名</label><input id="s_name" value="' + esc(t.name) + '">' +
        '<label>競技</label><input id="s_sport" value="' + esc(t.sport) + '" placeholder="例 少年野球">' +
        '<label>部費の標準月額（円）</label><input type="number" inputmode="numeric" id="s_fee" value="' + t.monthlyFee + '">' +
        '<label>前年度からの繰越金（円）</label><input type="number" inputmode="numeric" id="s_carry" value="' + t.carryover + '">' +
        '<label>年度の開始月</label><select id="s_fy">' + Array.from({ length: 12 }, (_, i) => '<option value="' + (i + 1) + '"' + (t.fyStartMonth === i + 1 ? ' selected' : '') + '>' + (i + 1) + '月</option>').join('') + '</select>' +
        '<div class="muted">現在の年度開始日：' + esc(t.fyStartDate) + '（取引を登録した後は「年度締め」で切り替わります）</div>' +
        '<label>収入の費目（読点で区切る）</label><textarea id="s_inc">' + esc(ME.categories.income.join('、')) + '</textarea>' +
        '<label>支出の費目（読点で区切る）</label><textarea id="s_exp">' + esc(ME.categories.expense.join('、')) + '</textarea>' +
        '<button class="btn" id="s_save">設定を保存</button></div>';
      html += '<div class="card"><div style="font-weight:700">メンバーと役割</div><div id="mem" class="muted">読み込み中…</div></div>';
      html += '<div class="card"><div style="font-weight:700">年度締め</div><div class="muted">年度が終わったら実行します。残高が新年度の繰越金になり、前年度の取引は修正できなくなります。</div><button class="btn danger" id="close">年度を締める</button></div>';
    }
    html += '<button class="btn sub" id="help">使い方</button>';
    $app.innerHTML = html;
    qa('[data-sw]').forEach(b => b.onclick = e => busy(e.target, async () => { ME = await api('switchTeam', { teamId: b.dataset.sw }); toast('切り替えました'); render(); }));
    if (q('#kids')) q('#kids').onclick = () => go('children');
    q('#help').onclick = () => go('help');
    if (!ME.isOwner) return;
    q('#invite').onclick = () => share([{ type: 'text', text: '【' + ME.team.name + '】チームのLINE（会計・予定・出欠・写真）への参加のお願い\n\n1. 下のリンクから友だち追加\n' + 'https://line.me/R/ti/p/' + encodeURIComponent(C.BOT_BASIC_ID) + '\n2. トークで招待コード「' + ME.team.viewerCode + '」を送信\n3. メニューの「わが子の登録」でお子さんを選択' }]);
    q('#s_save').onclick = e => busy(e.target, async () => {
      const split = s => s.split(/[、,，\n]/).map(x => x.trim()).filter(Boolean);
      ME = await api('saveSettings', { name: q('#s_name').value, sport: q('#s_sport').value, monthlyFee: q('#s_fee').value, carryover: q('#s_carry').value, fyStartMonth: q('#s_fy').value, categories: { income: split(q('#s_inc').value), expense: split(q('#s_exp').value) } });
      toast('保存しました'); render();
    });
    q('#close').onclick = e => {
      if (!confirm('年度を締めます。元に戻せません。よろしいですか？')) return;
      busy(e.target, async () => { const r = await api('closeYear'); ME = await api('me'); toast('新年度 ' + r.fyStartDate + '・繰越 ' + yen(r.carryover)); render(); });
    };
    const mem = await api('members');
    q('#mem').innerHTML = mem.map(m => '<div class="row"><div class="l">' + esc(m.displayName || '（名前なし）') + (m.me ? '（あなた）' : '') + '</div>' +
      '<select data-u="' + m.userId + '" style="width:auto">' + [['owner', '代表'], ['editor', '会計'], ['viewer', '閲覧']].map(r => '<option value="' + r[0] + '"' + (m.role === r[0] ? ' selected' : '') + '>' + r[1] + '</option>').join('') + '</select>' +
      (m.me ? '' : '<button class="chip" data-rm="' + m.userId + '">外す</button>') + '</div>').join('');
    qa('[data-u]').forEach(s => s.onchange = async () => { try { await api('setRole', { userId: s.dataset.u, role: s.value }); toast('変更しました'); } catch (e) { toast(e.message); render(); } });
    qa('[data-rm]').forEach(b => b.onclick = async () => { if (!confirm('このメンバーをチームから外しますか？')) return; try { await api('removeMember', { userId: b.dataset.rm }); toast('外しました'); render(); } catch (e) { toast(e.message); } });
  };

  VIEWS.help = async function () {
    setTitle('使い方');
    $app.innerHTML = '<div class="card" style="line-height:1.8">' +
      '<b>会計（会計担当・代表）</b><br>・レシート取込：メニューを押してから撮影 → 内容を確認して登録<br>・部費：月ごとにチェックして保存<br>・部員名簿：「部費」の画面の下にある「部員名簿を編集」から<br>・手入力：レシートのない支出や寄付金など<br>・収支報告書：期間を選んでPDFを作成<br><br>' +
      '<b>予定・出欠</b><br>・会計担当・代表が予定を作り、「LINEグループに出欠を依頼」でチームのグループに投稿<br>・保護者は予定を開いてお子さんの出欠を回答<br><br>' +
      '<b>写真</b><br>・「写真を送る」から送るか、アルバム画面でアップ<br>・その日の予定のアルバムに自動で入ります（予定がない日は月ごと）<br><br>' +
      '<b>料金</b><br>' + (ME.trialMode === '30days' || !ME.priceText ? 'チーム作成から30日間無料、その後は月額500円（税込）。写真の枠は追加料金で増やせます。' : esc(ME.priceText) + '。') + '</div>';
  };

  /* ---------- 起動 ---------- */
  async function boot() {
    try {
      await liff.init({ liffId: C.LIFF_ID });
      if (!liff.isLoggedIn()) { liff.login({ redirectUri: location.href }); return; }
      try { USER_KEY = hashStr(String((liff.getDecodedIDToken() || {}).sub || '')); } catch (e) { USER_KEY = ''; }
      history.replaceState({ d: 0 }, '', location.href);
      await render(true);
    } catch (e) { showError(e); }
  }
  boot();
})();
