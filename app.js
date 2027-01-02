'use strict';
(() => {
  const KEY = 'shindanshi-plan:v1';
  const N = PLAN.weeks.length;            // 45週
  const SUBJ = PLAN.subjects;             // 8列（最後は「過去問・その他」）
  const STUDY_N = 7;                      // 試験科目の数
  const DAYS = '日月火水木金土';
  const DAYMS = 86400000;
  const OTHER = '過去問・その他';

  // ---------- 保存データ ----------
  function blank() {
    return { v: 1, settings: { start: PLAN.start, exam: PLAN.exam, theme: 'auto', pomo: true, dailyAt: '12:45', gcal: { url: '', token: '', lectures: false, color: '9', read: [], hideLect: true, span: 'sem' } },
      weeks: {}, checks: {}, moves: {}, swept: 0, purged: '', gsync: { hash: {}, last: 0, err: '', clast: 0, cerr: '' }, updatedAt: 0,
      ov: { plan: {}, target: {}, pattern: {}, tt: {}, gantt: {} } };
  }
  function normalize(s) {
    const b = blank();
    if (!s || typeof s !== 'object') return b;
    const ov = s.ov || {};
    return {
      v: 1,
      settings: { ...b.settings, ...(s.settings || {}), gcal: { ...b.settings.gcal, ...((s.settings || {}).gcal || {}) } },
      gsync: { ...b.gsync, ...(s.gsync || {}) },
      updatedAt: Number(s.updatedAt) || 0,
      weeks: s.weeks || {},
      checks: s.checks || {},
      moves: s.moves || {},
      swept: Number(s.swept) || 0,   // 貯めたコマへ振り分け済みの週（この週までは終わっている）
      purged: String(s.purged || ''),   // 2026-12-08 に、前の計画のコマを消した印（いまは消さない。消した分は 12-23 に貯めたコマへ戻した）
      ov: { plan: ov.plan || {}, target: ov.target || {}, pattern: ov.pattern || {}, tt: ov.tt || {}, gantt: ov.gantt || {} },
    };
  }
  function load() {
    try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return blank(); }
  }
  let saveFailed = false;
  // この端末にだけ保存（送信状況など、記録の中身が変わらないとき）
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; }
    catch (e) { if (!saveFailed) toast('この端末に保存できませんでした'); saveFailed = true; }
  }
  // 記録が変わったとき：変えた時刻を付けて保存し、ネット側（Apps Script）にも送る
  function save() {
    S.updatedAt = Date.now();
    persist();
    if (typeof cloudPushSoon === 'function') cloudPushSoon();
  }
  let S = load();

  // ---------- 日付 ----------
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const diff = (a, b) => Math.round((b - a) / DAYMS);
  const md = d => `${d.getMonth() + 1}/${d.getDate()}`;
  const mdw = d => `${md(d)}（${DAYS[d.getDay()]}）`;
  const startD = () => parse(S.settings.start);
  const examD = () => parse(S.settings.exam);
  const rawWeek = d => Math.floor(diff(startD(), d) / 7) + 1;
  const weekOf = d => Math.max(1, Math.min(N, rawWeek(d)));
  const weekStart = w => addDays(startD(), 7 * (w - 1));
  const weekEnd = w => addDays(weekStart(w), 6);
  const examWeek = () => rawWeek(examD());

  // ---------- 計画データ（編集があれば上書き） ----------
  const W = w => PLAN.weeks[w - 1];
  const range = (w, i) => { const k = `${w}-${i}`; return k in S.ov.plan ? S.ov.plan[k] : W(w).s[i]; };
  const target = w => (w in S.ov.target ? S.ov.target[w] : W(w).target);
  const pattern = w => S.ov.pattern[w] || W(w).pattern;
  const patIdx = name => Math.max(0, PLAN.patterns.indexOf(name));
  const ttCell = (r, p) => { const k = `${r}-${p}`; return k in S.ov.tt ? S.ov.tt[k] : PLAN.slots[r].c[p]; };
  const color = name => PLAN.colors[name] || 'var(--border)';

  const SLOTS = PLAN.slots.map((s, i) => {
    const m = /(\d+):(\d+)〜(\d+):(\d+)/.exec(s.time || '');
    const a = m ? +m[1] * 60 + +m[2] : null;
    const b = m ? +m[3] * 60 + +m[4] : null;
    return { ...s, i, a, b, hours: m ? (b - a) / 60 : (s.time === '15分' ? 0.25 : 0) };
  });

  // 時間割の文字列を「科目」と「やること」に分ける（スプレッドシートの判定と同じ考え方）
  function parseTask(text) {
    if (!text) return { type: 'empty', subj: '', task: '' };
    if (text.startsWith('（講義）')) return { type: 'lecture', subj: '講義', task: text.slice(4) };
    if (text.startsWith('休み')) return { type: 'off', subj: '休み', task: text };
    const i = text.indexOf('：');
    if (i >= 0) return { type: 'study', subj: text.slice(0, i), task: text.slice(i + 1) };
    if (text.startsWith('予備')) return { type: 'study', subj: '予備', task: text };
    const s = SUBJ.slice(0, STUDY_N).find(n => text.startsWith(n));
    if (s) return { type: 'study', subj: s, task: text };
    if (/^(振り返り|1週間の|答え合わせ)/.test(text)) return { type: 'study', subj: '振り返り', task: text };
    return { type: 'study', subj: '', task: text };
  }

  // 「今週のメイン科目」「2つ目のメイン科目」を週次計画から決める（△×や維持の列は除く）
  const MAINT = /△|×|^土|^毎日|維持|過去問/;
  function mainSubjects(w) {
    const r = [];
    for (let i = 0; i < STUDY_N; i++) { const t = range(w, i); if (t && !MAINT.test(t)) r.push(i); }
    return r;
  }
  function subjectsFor(subj, w) {
    if (!subj) return [];
    if (subj.startsWith('今週のメイン')) return mainSubjects(w).slice(0, 1);
    if (subj.startsWith('2つ目')) { const m = mainSubjects(w); return m.length > 1 ? [m[1]] : m.slice(0, 1); }
    const r = [];
    if (subj.startsWith('過去問')) { for (let i = 0; i < STUDY_N; i++) if (range(w, i)) r.push(i); return r; }
    for (let i = 0; i < STUDY_N; i++) if (subj.includes(SUBJ[i])) r.push(i);
    return r;
  }
  const isMeta = subj => /^(今週のメイン|2つ目|過去問)/.test(subj);

  // ---------- 勉強時間 ----------
  const wk = w => S.weeks[w] || {};
  // 週のメモ：アプリで書いたものがあればそれ、なければ計画表のメモ
  const weekMemo = w => (typeof wk(w).note === 'string' ? wk(w).note : range(w, 7) || '');
  const memoHtml = (w, empty = 'メモを書く') => { const m = weekMemo(w); return `<button class="wk-memo${m ? '' : ' none'}" type="button" data-action="memo" data-w="${w}" aria-label="この週のメモ${m ? `：${esc(m)}` : ''}（押すと書き直せる）"><span>${esc(m || empty)}</span></button>`; };
  const memoIn = () => document.querySelector('.wk-memo-in');
  let memoLater = false, memoDone = () => {};
  const setWk = (w, patch) => { S.weeks[w] = { ...wk(w), ...patch }; };
  // 記録のキー：時間割の行 "3"、25分に分けたコマ "3.0"〜"3.2"、追加のコマ "p0"…
  const POMO = 25, BREAK = 5;
  const MOCK_MIN = [60, 60, 90, 90, 60, 60, 90];   // 過去問1年分の長さ（本番の試験時間。科目の列の順）
  const unitHours = id => (/^k\d+$/.test(id) ? (PLAN.mocks[id.slice(1)] ? MOCK_MIN[PLAN.mocks[id.slice(1)][2]] / 60 : 0) : /^p|\./.test(id) ? POMO / 60 : (SLOTS[+id] ? SLOTS[+id].hours : 0));
  function dayHours(key) {
    const c = S.checks[key]; let h = 0;
    if (c) for (const id in c) if (c[id]) h += unitHours(id);
    return h;
  }
  function checkedHours(w) {
    const s0 = weekStart(w), e0 = addDays(s0, 7);
    let h = 0;
    for (const key in S.checks) for (const id in S.checks[key]) {
      if (!S.checks[key][id]) continue;
      const m = S.moves[`${key}|${id}`];
      const d = parse(m && m.carry ? m.d : key);   // 持ち越したコマは、置いた先の週で数える
      if (d >= s0 && d < e0) h += unitHours(id);
    }
    return h;
  }
  const actual = w => Math.max(0, checkedHours(w) + (wk(w).adj || 0));
  const hasRecord = w => actual(w) > 0 || !!wk(w).done;
  const sumTo = (f, w) => { let s = 0; for (let i = 1; i <= w; i++) s += f(i); return s; };
  const fmtH = h => { const r = Math.round(h * 100) / 100; return Number.isInteger(r) ? String(r) : r.toFixed(2).replace(/0$/, ''); };
  const fmtGain = h => (h < 1 ? `${Math.round(h * 60)}分` : `${fmtH(h)}h`);   // 「終わった（＋25分）」など
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round(a / b * 100)) : 0);

  // ---------- 画面の状態 ----------
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';   // 開いたときは前の位置でなく、今の時刻（朝7時）へ動かす
  const ui = { tab: 'cal', calOffset: 0, day: null, scrollNow: true, sel: new Set() };   // sel：Shift で選んだコマ（'元の日付|uid'）
  const $view = document.getElementById('view');
  const $nav = document.querySelector('.nav-all');
  const $title = document.getElementById('title');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function render() {
    if (memoIn()) { memoLater = true; return; }   // メモを書いている途中は描き直さない（書き終えたら描き直す）
    sweepStock();
    applyTheme();
    // 左下のボタン：カレンダーでは「チャート」へ、チャートの画面では「カレンダー」へ戻る
    const cal = ui.tab === 'cal', navFrom = navShape();
    document.body.classList.toggle('on-review', ui.tab === 'review');
    $nav.dataset.tab = cal ? 'overview' : 'cal';
    $nav.setAttribute('aria-label', cal ? 'チャートを開く' : 'カレンダーに戻る');
    $nav.querySelector('span').textContent = cal ? 'チャート' : 'カレンダー';
    document.body.classList.toggle('on-all', ui.tab === 'overview');
    const f = { cal: () => (ui.day ? renderDay() : renderCal()), overview: renderOverview, review: renderReview }[ui.tab];
    $view.classList.toggle('wide', ui.tab === 'cal');
    document.body.classList.toggle('on-week', ui.tab === 'cal');   // 週と1日の画面：設定は、一緒に上に残る段の右端に置く
    $view.innerHTML = f();
    if (ui.tab === 'cal' && !ui.day && fitHour()) $view.innerHTML = f();   // 画面の高さに合わせて、1時間の高さを決め直す
    document.body.classList.toggle('on-day', ui.tab === 'cal' && !!ui.day);
    fitEvents();
    placeFlow();
    moveNow();
    markStuck();
    placeTip();
    if (ui.tab === 'cal' && ui.scrollNow) {
      ui.scrollNow = false;
      const el = $view.querySelector('.day-main .nowline, .cal-body .nowline'), wk = $view.querySelector('.wk-area'), body = $view.querySelector('.cal-body');
      const y = e => e.getBoundingClientRect().top + scrollY;
      if (wk && !ui.day) {   // 週：上から順に見せる。下がはみ出すときは、6時台だけ見出しの下に隠して24時まで見せる
        const top = y(wk), over = y(body) + body.offsetHeight + 4 - top - innerHeight;
        const at = top + Math.max(0, Math.min(hpx, over));
        scrollTo(0, el && y(el) - at > innerHeight - 60 ? y(el) - innerHeight * 0.6 : at);   // それでも今の時刻が見えないときだけ、今の時刻まで動かす
      } else if (sideOnly.matches) scrollTo(0, 0);   // まとめだけのときは、上から
      else {    // 1日：今の時刻が見える位置
        const on = $view.querySelector('.col.focusing .ev.study.is-now');
        const hdr = on ? $view.querySelector('.cal-sticky').offsetHeight : 0;
        const first = [...$view.querySelectorAll('.cal-body .col .ev')].sort((p, q) => y(p) - y(q))[0];
        // コマの最中は、いまのコマを画面のまん中に。今日でなければ、その日の最初の予定から
        scrollTo(0, on ? Math.max(0, y(on) + on.offsetHeight / 2 - (innerHeight + hdr) / 2) : el ? Math.max(0, y(el) - innerHeight * 0.4) : first ? Math.max(0, y(first) - $view.querySelector('.cal-sticky').offsetHeight - 40) : 0);
      }
    }
    gcalSchedule();
    if (typeof placeSheet === 'function' && $sheet.open) placeSheet();
    if (ui.tab === 'overview') {
      fitChart(); chartRO.disconnect(); chartRO.observe($view.querySelector('.chart-box'));
      const g = $view.querySelector('.gantt-wrap');
      if (g) g.scrollLeft = Math.max(0, (weekOf(today()) - 4) * 18);
    }
    playMotion(navFrom);
  }

  // ---------- 画面が変わったときの動き ----------
  // 画面・週・日が変わったときだけ動かす。動いている途中で描き直しても（同期など）、続きから動かす
  const SPRING = 'cubic-bezier(.34, 1.56, .64, 1)', GLIDE = 'cubic-bezier(.2, .8, .2, 1)', MOTION_MS = 1500;
  const still = () => document.hidden || !$view.animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = null, mo = null;   // seen：前に出していた画面、mo：いまの動き
  const view = () => ({ tab: ui.tab, day: ui.tab === 'cal' ? ui.day : null, off: ui.calOffset });
  function navShape() {   // 左下のボタンの、切り替える前の形
    if (!seen || seen.tab === ui.tab || still()) return null;
    const c = getComputedStyle($nav), o = { width: c.width, height: c.height, borderRadius: c.borderRadius };
    return c.position === 'fixed' ? { ...o, left: c.left, bottom: c.bottom } : o;
  }
  function playMotion(navFrom) {
    const a = seen, b = seen = view();
    if (!a) return;   // 開いた直後は、すぐ見せる
    if (a.tab !== b.tab) mo = { type: { cal: 'cal', overview: 'chart' }[b.tab] || 'page' };
    else if (b.tab === 'cal' && a.day !== b.day) mo = !a.day ? { type: 'open' } : !b.day ? { type: 'close', col: (parse(a.day).getDay() + 6) % 7 } : { type: 'slide', v: a.day < b.day ? 1 : -1, from: weekOf(parse(a.day)) === weekOf(parse(b.day)) ? (parse(a.day).getDay() + 6) % 7 : null };
    else if (b.tab === 'cal' && !b.day && a.off !== b.off) mo = { type: 'slide', v: a.off < b.off ? 1 : -1 };
    else if (!mo || performance.now() - mo.at > MOTION_MS) return;
    if (still()) { mo = null; return; }
    if (mo.at == null) mo.at = performance.now();
    const past = performance.now() - mo.at;
    const go = (el, from, duration, delay = 0, easing = GLIDE) => {
      if (!el || past >= duration + delay) return;
      const k = el.animate(Array.isArray(from) ? from : [from, {}], { duration, delay, easing, fill: 'backwards' });
      if (past > 1) k.currentTime = past;
    };
    const all = q => [...$view.querySelectorAll(q)];
    if (navFrom) {   // ボタンは、その場で次の形にふくらむ・縮む
      if (getComputedStyle($nav).position !== 'fixed') { delete navFrom.left; delete navFrom.bottom; }
      go($nav, navFrom, 420, 0, SPRING);
      go($nav.querySelector(b.tab === 'cal' ? '.i-all' : '.i-cal'), { opacity: 0, transform: 'scale(.3) rotate(-50deg)' }, 420, 60, SPRING);
      go($nav.querySelector('span'), { opacity: 0, transform: 'translateY(6px)' }, 260, 90);
    }
    if (mo.type === 'chart') return chartMotion(go, all, past);
    if (mo.type === 'page') return all('.rv-card').forEach(e => go(e, { opacity: 0, transform: 'translateY(14px)' }, 300));   // 復習の画面
    // カレンダー：線はそのまま、中の予定だけを列ごとに少しずらして動かす
    const v = mo.v || 0, c0 = mo.type === 'close' ? mo.col : v < 0 ? 6 : 0;
    const from = mo.type === 'slide' ? { opacity: 0, transform: `translateX(${v * 26}px)` } : mo.type === 'open' ? { opacity: 0 } : { opacity: 0, transform: mo.type === 'close' ? 'scale(.92)' : 'translateY(14px)' };
    for (const col of all('[data-col]')) {
      const wait = Math.abs(+col.dataset.col - c0) * 24;
      for (const e of col.querySelectorAll('.ev')) go(e, from, 300, wait);
    }
    if (v) go($view.querySelector('.cal-weekbar :is(.num, .wk-mid)'), { opacity: 0, transform: `translateX(${v * 14}px)` }, 260);
    if (mo.type === 'slide' && !b.day || mo.type === 'cal') all('.cal-head .dh').forEach((e, i) => go(e, from, 280, Math.abs(i - c0) * 24));
    const sel = $view.querySelector('.cal-head .dh.sel');
    if (sel && mo.from != null) {   // 日から日へ：色の面が、前の日から次の日へすべる
      const old = all('.cal-head .dh')[mo.from];
      if (old) go(sel.querySelector('.dbg'), { transform: `translateX(${old.offsetLeft - sel.offsetLeft}px)` }, 340);
    }
    if (sel && mo.type === 'open') {   // 開く：押した日の列の幅から、左右に広がる
      const dv = $view.querySelector('.dayview'), p = dv.getBoundingClientRect(), q = sel.getBoundingClientRect();
      go(dv, [{ clipPath: `inset(0 ${Math.max(0, p.right - q.right)}px 0 ${Math.max(0, q.left - p.left)}px)` }, { clipPath: 'inset(0 0 0 0)' }], 420);
    }
    if (mo.type === 'open') all('.day-side .ring-fg').forEach(e => go(e, { strokeDasharray: '0 208' }, 800, 200));
    if (mo.type === 'open') all('.day-side > *').forEach((e, i) => go(e, { opacity: 0, transform: 'translateY(16px) scale(.97)' }, 380, 60 + i * 60));
  }
  function toNav(e) {   // 左下のボタンへの向きと遠さ
    const n = $nav.getBoundingClientRect(), t = e.getBoundingClientRect();
    const x = n.x + n.width / 2 - t.x - t.width / 2, y = n.y + n.height / 2 - t.y - t.height / 2;
    return { x: x * 0.08, y: Math.max(-60, Math.min(60, y * 0.08)), far: Math.min(1, Math.hypot(x, y) / 1100) };
  }
  // チャート：タイルが左下のボタンから順に広がり、そのあと数字・輪・線・棒が伸びる
  function chartMotion(go, all, past) {
    all('.tile').forEach(e => { const d = toNav(e); go(e, { opacity: 0, transform: `translate(${d.x}px, ${d.y}px) scale(.9)` }, 460, d.far * 220, 'cubic-bezier(.25, 1.25, .4, 1)'); });
    all('.tile .ring-fg').forEach(e => go(e, { strokeDasharray: '0 208' }, 900, 200));
    const line = $view.querySelector('.c-a');
    if (line) { const L = Math.ceil(line.getTotalLength()); go(line, [{ strokeDasharray: `0 ${L}` }, { strokeDasharray: `${L} ${L}` }], 700, 300); }
    go($view.querySelector('.c-t'), { opacity: 0, strokeDashoffset: 70 }, 900, 220);
    go($view.querySelector('.c-dot'), { opacity: 0, transform: 'scale(0)' }, 420, 900, SPRING);
    const wrap = $view.querySelector('.gantt-wrap'), W = wrap.clientWidth, x0 = wrap.scrollLeft;
    // ガントチャートの棒：1本ずつ、枠の中を左からすべらせて出す（形を引きのばさないので、角も線もゆがまない）
    const bars = all('.gbar, .exam-mark').map(e => [e, Math.max(0, Math.min(1, (e.parentNode.offsetLeft - x0) / W)), e.offsetWidth / W]);
    for (const [e, f, len] of bars) {
      if (e.className === 'exam-mark') go(e, { opacity: 0, transform: 'scale(2.2)' }, 420, 1000, SPRING);
      else go(e.firstChild, { transform: 'translateX(-101%)' }, 480 + Math.min(1, len) * 420, 340 + f * 420, 'cubic-bezier(.3, .7, .2, 1)');
    }
    // 数字：試験までは計画の始まりから今日まで減らし、時間は0から増やす
    const t0 = performance.now() - past, left = diff(today(), examD());
    all('.tile .v').forEach(e => {
      const n = e.firstChild, end = n && n.nodeType === 3 ? n.nodeValue : '', to = parseFloat(end);
      if (!(to > 0)) return;
      const exam = !!e.closest('.t-exam'), a = exam ? Math.max(left, diff(startD(), examD())) : 0, dec = (end.split('.')[1] || '').length;
      const step = () => {
        const p = Math.min(1, Math.max(0, (performance.now() - t0 - 160) / 900));
        n.nodeValue = p >= 1 || still() ? end : (a + (to - a) * (1 - (1 - p) ** 3)).toFixed(dec);
        if (p < 1 && e.isConnected && !still()) requestAnimationFrame(step);
      };
      step();
      setTimeout(() => { n.nodeValue = end; }, Math.max(0, 1120 - past));   // 描画が間引かれても、最後は必ず正しい数字にする
    });
  }
  addEventListener('visibilitychange', () => { if (document.hidden && mo && ui.tab === 'overview') { mo = null; render(); } });   // 途中で離れても、数字を途中のまま残さない
  // 終わったコマを、その場でぽんと弾ませる
  function popSlot(uid, key) {
    if (still()) return;
    for (const e of $view.querySelectorAll('.ev.study')) if (e.dataset.u === uid && e.dataset.d === key) e.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.09)' }, { transform: 'scale(1)' }], { duration: 420, easing: SPRING });
  }

  // 週の画面：上に残す段から下の6時〜24時が、画面に収まる1時間の高さにする。変わったら true
  let viewW = 0, viewH = 0;
  function readView() {   // スマホのアドレスバーの出入りくらいの高さの変化では、大きさを変えない
    if (innerWidth === viewW && Math.abs(innerHeight - viewH) <= 100) return false;
    viewW = innerWidth; viewH = innerHeight;
    return true;
  }
  function fitHour() {
    readView();
    const h = q => { const e = $view.querySelector(q); return e ? e.offsetHeight : 0; };
    if (!$view.clientWidth) return false;
    const room = viewH - h('.wk-pin') - h('.cal-sticky') - (ui.adOpen ? 70 : 0) - 10, half = v => Math.floor(v * 2) / 2;
    const all = half(room / (MAX_H - MIN_H));        // 6時〜24時が全部入る大きさ
    const main = half(room / (MAX_H - MIN_H - 1));   // 7時〜24時が入る大きさ
    const px = Math.max(HOUR_MIN, Math.min(HOUR_MAX, Math.max(all, Math.min(HOUR_READ, main))));
    if (px === HOUR_PX) return false;
    HOUR_PX = px;
    return true;
  }
  const chartRO = new ResizeObserver(() => fitChart());   // 全体の画面：タイルの大きさが変わったらグラフを描き直す
  let viewTimer = 0;
  addEventListener('resize', () => { clearTimeout(viewTimer); viewTimer = setTimeout(() => {
    if (ui.tab === 'cal' && !ui.day && !drag && !rz && !$sheet.open && readView() && fitHour()) render();
  }, 200); });

  // 1日の画面：画面の半分くらいまで狭めたら、右側のまとめだけにする（スマホは除く。style.css と同じ条件）
  const sideOnly = matchMedia('(max-width: 660px) and (min-device-width: 700px)');
  sideOnly.addEventListener?.('change', () => {   // 広げて戻ったら、隠れていた予定の文字を測り直して、今の時刻へ
    if (ui.tab === 'cal' && ui.day && !drag && !rz && !sheetOpen() && !$dlg.open) { ui.scrollNow = true; render(); }
  });

  // 短いコマは1行にして上下の真ん中に置く。それでも入らない文字は出さない
  function fitEvents() {
    if (!$view.clientWidth) return;
    const pin = $view.querySelector('.wk-pin');   // 週の画面で上に残す段の高さ（カレンダーの見出しをその下に止める）
    if (pin) document.documentElement.style.setProperty('--wkpin-h', `${pin.offsetHeight}px`);   // 画面が隠れていて幅が0のときは測れないので、見えてからやり直す
    const hdr = ui.day && $view.querySelector('.cal-sticky');   // 1日の画面：右側のまとめを、見出しの下に止める
    if (hdr) document.documentElement.style.setProperty('--dayhdr-h', `${hdr.offsetHeight + (pin ? pin.offsetHeight : 0)}px`);
    $view.classList.add('measuring');   // 長さを変える取っ手は枠から2pxはみ出すので、測る間は外す（はみ出しと数えると、名前がいつも1行に縮む）
    $view.querySelectorAll('.cal-body .col .ev:not(.ghost)').forEach(el => {
      el.classList.remove('fit-1', 'fit-0', 'fit-notm', 'fit-clip');
      el.querySelectorAll('.clip-hide').forEach(x => x.classList.remove('clip-hide'));
      el.querySelectorAll(':scope > :is(span, small, b)').forEach(x => x.style.removeProperty('-webkit-line-clamp'));
      if (el.scrollHeight <= el.clientHeight + 1) return;
      // 入りきらないときは、中身（2行目から）を入るだけの行数で折り返して出す。1行も入らないときだけ中身を消す
      const parts = [...el.querySelectorAll(':scope > :is(span, small)')];
      if (parts.length) {
        el.classList.add('fit-clip');
        const cs = getComputedStyle(el);
        const gap = parseFloat(cs.rowGap) || 0;
        let room = el.clientHeight - (parseFloat(cs.paddingBottom) || 0) - parts[0].offsetTop;
        let shown = 0;
        parts.forEach(x => {
          const ps = getComputedStyle(x);
          const lh = parseFloat(ps.lineHeight) || (parseFloat(ps.fontSize) || 10.5) * 1.3;
          const lines = Math.floor((room + 1) / lh);
          if (lines >= 1) { x.style.setProperty('-webkit-line-clamp', String(lines)); room -= lines * lh + gap; shown++; }
          else { x.classList.add('clip-hide'); room = 0; }
        });
        if (shown && el.scrollHeight <= el.clientHeight + 1) return;
        el.classList.remove('fit-clip');
        el.querySelectorAll('.clip-hide').forEach(x => x.classList.remove('clip-hide'));
        parts.forEach(x => x.style.removeProperty('-webkit-line-clamp'));
      }
      // 中身を消しても名前が入りきらないとき：名前を入るだけの行数で折り返す（2行以上入るなら1行に縮めない）
      const nm = el.querySelector(':scope > b');
      if (nm) {
        parts.forEach(x => x.classList.add('clip-hide'));
        el.classList.add('fit-clip');
        const fitLines = () => {
          const cs = getComputedStyle(el), bs = getComputedStyle(nm);
          const lh = parseFloat(bs.lineHeight) || (parseFloat(bs.fontSize) || 11) * 1.25;
          return Math.floor((el.clientHeight - (parseFloat(cs.paddingBottom) || 0) - nm.offsetTop + 1) / lh);
        };
        let lines = fitLines();
        if (lines < 2 && el.querySelector('.tm')) { el.classList.add('fit-notm'); lines = fitLines(); }   // 時刻を消せば名前が2行入るなら、時刻のほうを消す
        if (lines >= 2) {
          nm.style.setProperty('-webkit-line-clamp', String(lines));
          if (el.scrollHeight <= el.clientHeight + 1) return;
        }
        el.classList.remove('fit-clip', 'fit-notm');
        el.querySelectorAll('.clip-hide').forEach(x => x.classList.remove('clip-hide'));
        nm.style.removeProperty('-webkit-line-clamp');
      }
      el.classList.add('fit-1');
      const b = el.querySelector('b'), over = () => !b || b.scrollWidth > b.clientWidth + 1 || b.offsetHeight > el.clientHeight + 1;
      if (over() && el.querySelector('.tm')) el.classList.add('fit-notm');   // 時刻を消せば教科が入るなら、時刻のほうを消す
      if (!b || b.offsetHeight > el.clientHeight + 1) el.classList.replace('fit-1', 'fit-0');   // 名前が長いだけなら「…」で切って出す。1行も入らない高さのときだけ消す
    });
    $view.classList.remove('measuring');
  }
  // 週の画面：カレンダーの見出しが上に止まっている間の印（画面の上の端のすき間をうめるのに使う）
  function markStuck() {
    const cs = $view.querySelector('.wk-area .cal-sticky');
    if (!cs) return;
    const pin = $view.querySelector('.wk-pin');
    cs.classList.toggle('stuck', cs.parentElement.getBoundingClientRect().top < (pin ? pin.getBoundingClientRect().bottom : 0) - 0.5);
  }
  addEventListener('scroll', markStuck, { passive: true });
  let fitTimer = 0;
  new ResizeObserver(() => { clearTimeout(fitTimer); fitTimer = setTimeout(fitEvents, 150); }).observe($view);
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitEvents, 50); });   // 文字の形が変わったら測り直す

  // ---------- カレンダー（メイン画面） ----------
  const SHORT = { '財務・会計': '財務', '経済学': '経済', '企業経営理論': '企業', '運営管理': '運営', '経営情報システム': '情報', '経営法務': '法務', '中小企業経営・政策': '中小' };
  let HOUR_PX = 40;                     // 週表示の1時間の高さ。6時〜24時が1画面に収まるように fitHour が決める
  const HOUR_MIN = 34, HOUR_MAX = 60;   // これより縮めるとコマの名前が読めない／これより広げても見やすくならない
  const HOUR_READ = 44;                 // 低い画面では、6時台が見出しの下に隠れてもよいので、この高さまでは大きくする
  const DAY_HPX = 144;                  // 日表示の1時間の高さ（25分のコマ＝60px）
  let hpx = HOUR_PX;                    // いま表示中の画面の1時間の高さ（ドラッグで使う）
  const snap = () => (ui.day ? 5 : 10);  // 移動は10分刻み（大学の時限が10分単位なので）。1日の拡大表示では5分刻み
  const TIMED = SLOTS.filter(s => s.a != null);
  const MIN_H = 6;                      // 6時より前は出さない（本人の希望）
  const MAX_H = 24;                     // 夜にも動かせるように24時まで表示
  const APP_VER = 'v188';   // sw.js の VERSION と同じにする
  const hm = m => `${Math.floor(m / 60)}:${pad(m % 60)}`;

  // ---------- 25分×3（間に5分休憩）に分けたコマと、休憩で減った分の追加コマ ----------
  const pomoOn = () => S.settings.pomo !== false;
  // 毎日の財務・会計の計算1問（15分）を置く時間。'' なら時間を決めず「終日」の段に出す。'-' はやらない
  const DAILY_TIMES = [['8:20', '朝 8:20〜'], ['18:00', '夕方 18:00〜'], ['22:00', '夜 22:00〜'], ['', '時間を決めない'], ['-', 'やらない（ほかのコマで補う）']];
  const DAILY_OFF_FROM = '2026-12-10';   // 平日の昼の1問をやめた日。これより前の日は元のまま（12:45）出す
  const dailyAt = we => {
    if (we) return S.settings.dailyAtWE ?? '22:00';   // 土日は昼休みがないので、平日とは別の時間
    const v = S.settings.dailyAt;
    return v == null || v === '12:15' || v === '12:45' ? '-' : v;   // 昼休みの1問は続かなかったのでやめた（前の設定・保管分も置き換え）
  };
  // 帰省・期末など「1問だけ」が最低ラインの週は、やらない設定でも時間を決めずに出す
  const DAILY_KEEP = ['年末年始', '期末試験', '帰省・教習', '教習（仮）'];
  // 戻り値：分（その時間に置く）／null（時間を決めない）／undefined（出さない）
  const dailyMin = d => {
    let t = dailyAt(d.getDay() % 6 === 0);
    if (t === '-') {
      if (ymd(d) < DAILY_OFF_FROM) t = d.getDay() % 6 === 0 ? '22:00' : '12:45';
      else return DAILY_KEEP.includes(pattern(weekOf(d))) ? null : undefined;
    }
    if (!t) return null;
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const pomoCount = s => Math.max(1, Math.floor((s.b - s.a + BREAK) / (POMO + BREAK)));   // 90分→3、70分→2
  const EXTRA_TEXT = '財務・会計：休憩で減った分の演習（すきま時間に置く）';

  // ある日の元の位置のコマ（ユニット）。勉強の時間つきのコマだけ25分に分ける
  function baseUnits(d) {
    const pi = patIdx(pattern(weekOf(d))), dc = DAYS[d.getDay()], out = [];
    SLOTS.forEach(s => {
      if (s.day !== '毎日' && s.day !== dc) return;
      const text = ttCell(s.i, pi);
      if (!text) return;
      if (s.day === '毎日' && dailyMin(d) === undefined) return;   // やらない設定
      if (s.day === '毎日' && dailyMin(d) != null) {   // 毎日の財務1問（15分）は決めた時間に置く
        out.push({ uid: String(s.i), s, a0: dailyMin(d), dur: 15, hours: s.hours });
      } else if (pomoOn() && s.a != null && parseTask(text).type === 'study') {
        const n = pomoCount(s);
        for (let k = 0; k < n; k++) out.push({ uid: `${s.i}.${k}`, s, k, n, a0: s.a + k * (POMO + BREAK), dur: POMO, hours: POMO / 60 });
      } else {
        out.push({ uid: String(s.i), s, a0: s.a, dur: s.a == null ? null : s.b - s.a, hours: s.hours });
      }
    });
    return out;
  }
  // 休憩で減った分を、財務・会計の25分コマとして週に足す（時間は決めず「終日」の段に置く）
  const extraCache = {};
  function weekExtras(w) {
    const ck = `${w}|${pomoOn()}|${JSON.stringify(S.ov.tt)}|${pattern(w)}`;
    if (extraCache[w] && extraCache[w].ck === ck) return extraCache[w].list;
    let lost = 0;
    const days = Array.from({ length: 7 }, (_, k) => addDays(weekStart(w), k));
    if (pomoOn()) days.forEach(d => baseUnits(d).forEach(u => { if (u.k === 0) lost += (u.s.b - u.s.a) - u.n * POMO; }));
    const n = DAILY_KEEP.includes(pattern(w)) ? 0 : Math.round(lost / POMO), list = [];   // 帰省・期末の週は足さない
    const spots = w >= EXTRA_PLACE_FROM ? extraSpots(days) : [];
    for (let j = 0; j < n; j++) {
      const sp = spots[j];
      const d = sp ? sp.d : days[j % 7];
      const a0 = sp ? sp.a : null;
      list.push({ date: ymd(d), u: { uid: `p${j}`, extra: true, flex: !sp, text: EXTRA_TEXT, a0, dur: POMO, hours: POMO / 60,
        s: { i: `p${j}`, day: DAYS[d.getDay()], period: '追加', time: sp ? `${hm(a0)}〜${hm(a0 + POMO)}` : '25分', a: a0, b: a0 == null ? null : a0 + POMO, hours: POMO / 60 } } });
    }
    extraCache[w] = { ck, list };
    return list;
  }
  // 追加コマを置く空き時間。第12週（12/21〜）から、時間を決めて置く（それより前の週は「終日」の段のまま。本人が手で置いたため）
  // 勉強のコマが少ない日から（同じなら日・土・月・水・金・火・木の順に）、1日1つの空いている時限（4限→3限→5限→2限→1限）を選び、25分ずつ3つまで入れる
  const EXTRA_PLACE_FROM = 12;
  const PERIOD_STARTS = [['4限', 14 * 60 + 40], ['3限', 13 * 60], ['5限', 16 * 60 + 20], ['2限', 10 * 60 + 30], ['1限', 8 * 60 + 50]];
  function extraSpots(days) {
    const order = [0, 6, 1, 3, 5, 2, 4], out = [];
    const info = days.map(d => { const us = baseUnits(d).filter(u => u.a0 != null && u.s.day !== '毎日');
      return { d, us, study: us.filter(u => u.k != null).length }; })
      .sort((p, q) => p.study - q.study || order.indexOf(p.d.getDay()) - order.indexOf(q.d.getDay()));
    for (const { d, us } of info) {
      const busy = us.map(u => [u.a0, u.a0 + (u.dur || 0)]);
      const hit = PERIOD_STARTS.find(([, a]) => !busy.some(([p, q]) => p < a + 90 && a < q));
      if (hit) for (let k = 0; k < 3; k++) out.push({ d, a: hit[1] + k * (POMO + BREAK) });
    }
    return out;
  }
  // 過去問のコマ（1年分を本番と同じ長さで）と、その直しのコマ（25分）。時間割とは別に、plan.js の mocks に日付で並べてある
  // 番号（k3、k4.0）は並びの位置で決まり、記録や移動の目印になる。mocks は末尾に足すだけにして、使い始めた行は書き換えない
  function mockUnits(d) {
    const k = ymd(d), out = [];
    PLAN.mocks.forEach(([date, at, i, kind, n], r) => {
      if (date !== k) return;
      const [h, m] = at.split(':').map(Number), exam = kind === 'e', dur = exam ? MOCK_MIN[i] : POMO;
      for (let j = 0; j < (exam ? 1 : n); j++) {
        const a0 = h * 60 + m + j * (POMO + BREAK), uid = exam ? `k${r}` : `k${r}.${j}`;
        out.push({ uid, mock: exam ? 'exam' : 'fix', text: `${SUBJ[i]}：${exam ? '過去問' : '過去問の直し'}`, a0, dur, hours: dur / 60,
          s: { i: uid, day: DAYS[d.getDay()], period: '過去問', time: `${hm(a0)}〜${hm(a0 + dur)}`, a: a0, b: a0 + dur, hours: dur / 60 } });
      }
    });
    return out;
  }
  const inPlan = d => { const w = rawWeek(d); return w >= 1 && w <= N; };   // 計画の前と後の日には、コマを出さない
  const unitsOf = d => !inPlan(d) ? [] : baseUnits(d).concat(weekExtras(weekOf(d)).filter(x => x.date === ymd(d)).map(x => x.u), mockUnits(d));
  const findUnit = (key, uid) => unitsOf(parse(key)).find(u => u.uid === String(uid));

  // 移動したコマ。キーは「元の日付|コマ」。同じ週の中でしか動かせない
  const moveKey = (key, uid) => `${key}|${uid}`;
  function getMove(key, u) {
    let m = S.moves[moveKey(key, u.uid)];
    // 25分に分ける前に90分のコマごと動かしていたら、3つとも同じだけずらす
    if (!m && u.k != null) {
      const old = S.moves[moveKey(key, u.s.i)];
      if (old) m = { d: old.d, a: old.a == null ? null : old.a + u.k * (POMO + BREAK) };
    }
    if (!m) return null;
    if (m.stock || m.drop) return m;   // 貯めたコマ（stock）・消したコマ（drop）は、カレンダーに出さない
    const gap = rawWeek(parse(m.d)) - rawWeek(parse(key));
    return gap === 0 || m.carry ? m : null;   // 貯めたコマから入れたもの（carry）はどの週にでも置ける
  }
  function isDone(key, u) {
    const c = S.checks[key] || {};
    return !!(c[u.uid] || (u.k != null && c[u.s.i]));   // 分ける前に90分ごと「終わった」にしたもの
  }

  // ある日の1コマを表示用にまとめる（date は元の日付）
  function slotInfo(u, date) {
    const s = u.s, w = weekOf(date);
    const text = u.text || ttCell(s.i, patIdx(pattern(w)));
    if (!text) return null;
    const p = parseTask(text);
    const idxs = p.type === 'study' ? subjectsFor(p.subj, w) : [];
    const subjName = isMeta(p.subj) && idxs.length ? idxs.map(i => SUBJ[i]).join('・') : p.subj;
    // コマの短い名前は1科目だけ（過去問のコマは、範囲の科目を並べず「過去問」）
    const short = u.mock ? `${u.mock === 'exam' ? '過去問' : '直し'} ${SHORT[SUBJ[idxs[0]]]}` : p.type === 'lecture' ? p.task : p.subj && p.subj.startsWith('過去問') ? '過去問' : idxs.length ? idxs.map(i => SHORT[SUBJ[i]]).join('・') : (p.subj || p.task);
    const c = p.type === 'study' ? (idxs.length ? color(SUBJ[idxs[0]]) : color(OTHER)) : '';
    const key = ymd(date);
    const mv = getMove(key, u);
    const hidden = !!(mv && (mv.stock || mv.drop));
    const carry = !!(mv && mv.carry), flex = !!u.flex || carry;
    const a = flex ? (mv && mv.a != null ? mv.a : null) : (u.a0 == null ? null : (mv && mv.a != null ? mv.a : u.a0));
    return {
      s, u, uid: u.uid, w, date, key, text, p, idxs, subjName, short, c, flex, carry, hidden, stock: !!(mv && mv.stock),
      // 分ける前に90分ごと記録したものは、実際にやった90分のまま数える（3つで1.5h）
      hours: u.k != null && !(S.checks[key] || {})[u.uid] && (S.checks[key] || {})[s.i] ? s.hours / u.n : u.hours,
      done: isDone(key, u),
      shown: mv && mv.d ? parse(mv.d) : date, a, b: a == null ? null : a + (u.dur || 0), moved: !!mv && !hidden,
    };
  }

  // 1週間ぶんのコマ（移動後の位置で）
  function weekEvents(days) {
    const evs = [];
    days.forEach(d => unitsOf(d).forEach(u => {
      const x = slotInfo(u, d);
      if (x && !x.hidden) { x.col = diff(days[0], x.shown); evs.push(x); }
    }));
    // ほかの週のコマを、貯めたコマからこの週に入れたもの（何週前からでも）
    const lo = ymd(days[0]), hi = ymd(days[days.length - 1]), units = {};
    for (const mk in S.moves) {
      const m = S.moves[mk];
      if (!m || !m.carry || m.d < lo || m.d > hi) continue;
      const i = mk.indexOf('|'), key = mk.slice(0, i), uid = mk.slice(i + 1);
      if (key >= lo && key <= hi) continue;   // この週のコマは上で並べた
      const d = parse(key);
      const u = (units[key] ||= unitsOf(d)).find(v => v.uid === uid);
      if (!u) continue;
      const x = slotInfo(u, d);
      if (!x) continue;
      const col = diff(days[0], x.shown);
      if (col >= 0 && col < days.length) { x.col = col; evs.push(x); }
    }
    return evs;
  }
  // ---------- 貯めたコマ（終わらなかったコマを入れておくフォルダ） ----------
  // 週が終わったら（日曜の夜が明けて月曜0時になったら）、その週に終わらなかった勉強のコマを自動でここへ移す。
  // 次の週へ積み増さないので、1週間あいてもカレンダーはその週の分だけ。やるときはフォルダから日を選んで入れる
  // 入れるのは勉強・未完了のコマ。毎日の財務1問（15分）と、予備・振り返りは入れない（その日かぎりのもの）。貯めたコマから入れた財務1問は、終わらなければ戻す
  const stockable = x => x.p.type === 'study' && !x.done && x.hours > 0 && (x.s.day !== '毎日' || x.carry) && !/^(予備|振り返り)/.test(x.p.subj);
  function stockIt(x) {
    S.moves[moveKey(x.key, x.uid)] = { stock: true, at: ymd(today()) };
  }
  // ネットの記録を読めた直後（2分以内）だけ振り分ける。何日も開いたままだった端末が、古い記録で振り分けないため
  let cloudOkAt = 0, sweepAsk = 0;
  function sweepStock() {
    if (gcalOn() && Date.now() - cloudOkAt > 120000) {
      if ((S.swept || 0) < Math.min(N, rawWeek(today()) - 1) && navigator.onLine && Date.now() - sweepAsk > 60000) { sweepAsk = Date.now(); setTimeout(cloudLoad, 0); }
      return 0;
    }
    return sweepWeeks();
  }
  function sweepWeeks() {
    const to = Math.min(N, rawWeek(today()) - 1);   // 終わった週（今週の前の週）まで
    if ((S.swept || 0) >= to) return 0;
    let n = 0;
    // はじめて振り分けるときは先週の分だけ（それより前の週の終わっていないコマまで入れると、多すぎて開く気がしなくなる）
    for (let w = S.swept ? S.swept + 1 : to; w <= to; w++) {
      const days = Array.from({ length: 7 }, (_, k) => addDays(weekStart(w), k));
      weekEvents(days).forEach(x => {
        if (x.col < 0 || x.col >= 7 || !stockable(x)) return;
        S.moves[moveKey(x.key, x.uid)] = { stock: true, at: ymd(addDays(weekEnd(w), 1)) };
        n++;
      });
    }
    S.swept = to; save();
    if (n) setTimeout(() => toast(`先週までに終わらなかった${n}コマを「貯めたコマ」に入れました`), 600);
    return n;
  }
  // フォルダの中身（元の日付の古い順）
  function stockList() {
    const units = {}, out = [];
    for (const mk in S.moves) {
      const m = S.moves[mk];
      if (!m || !m.stock) continue;
      const i = mk.indexOf('|'), key = mk.slice(0, i), uid = mk.slice(i + 1);
      const u = (units[key] ||= unitsOf(parse(key))).find(v => v.uid === uid);
      const x = u && slotInfo(u, parse(key));
      if (x) out.push(x);
    }
    return out.sort((p, q) => (p.key < q.key ? -1 : p.key > q.key ? 1 : (p.u.a0 ?? 9999) - (q.u.a0 ?? 9999) || String(p.uid).localeCompare(String(q.uid))));
  }
  // その日に貯めたコマを入れられない理由（入れられるなら ''）。今日からあとなら、どの週でもよい（今週だけの決まりは、本人の希望でやめた。2026-12-26）
  function stockNg(d) {
    if (diff(today(), d) < 0) return '過ぎた日には入れられません';
    return isRest(d) ? '休養の日には入れられません' : '';
  }
  // 科目ごとにまとめる。低電力の日は、入れてよい科目を先に並べる
  const stockName = x => (!x.idxs.length ? OTHER : x.u.mock ? `過去問 ${SHORT[SUBJ[x.idxs[0]]]}` : SUBJ[x.idxs[0]]);   // 過去問と直しは、ふだんのコマにまぎれないように別の束にする
  function stockGroups(day) {
    const list = stockList(), groups = [];
    list.forEach(x => {
      const name = stockName(x);
      let g = groups.find(g => g.name === name);
      if (!g) groups.push(g = { name, mock: !!x.u.mock, c: x.idxs.length ? color(SUBJ[x.idxs[0]]) : color(OTHER), i: x.idxs.length ? x.idxs[0] : STUDY_N, items: [] });
      g.items.push(x);
    });
    groups.sort((a, b) => b.mock - a.mock || a.i - b.i);
    const srp = day ? restPlan(day) : null, slv = srp && srp.lv;
    const blocked = nm => slv === 'ultra' || (slv === 'low' && (srp.done >= srp.cap || /^過去問/.test(nm) || nm === FIN_SUBJ || (nm === ECO_SUBJ && !srp.eco) || nm === OTHER));
    if (slv === 'low') groups.sort((a, b) => blocked(a.name) - blocked(b.name) || (a.name === ECO_SUBJ) - (b.name === ECO_SUBJ) || a.i - b.i);
    const low = slv === 'low' || slv === 'ultra';
    const msg = !low ? '' : `<p class="lv-note ${slv}">${lvIcon(slv)}<span>${LEVEL[slv][1]}${slv === 'ultra' ? '' : srp.done >= srp.cap ? '・今日の分は終わり' : srp.need ? `・あと${srp.need}コマ` : '・足さなくてよい'}</span></p>`;
    const tag = nm => (low && blocked(nm) ? `<em class="lv ${slv}">休み</em>` : slv === 'low' && nm === ECO_SUBJ ? '<em class="lv one">1コマまで</em>' : '');
    return { list, groups, msg, tag };
  }
  function openStock() {
    const t = today(), tk0 = ymd(t);
    // 入れる日は、いま開いている週の7日（過ぎた日は選べない）
    const shown = ui.day ? weekDaysOf(parse(ui.day)) : (ui.calDays && ui.calDays.length ? weekDaysOf(ui.calDays[0]) : weekDaysOf(t));
    const dayOpts = shown.map(d => ({ d, v: ymd(d), rest: isRest(d), past: ymd(d) < tk0 || isRest(d) }));   // 休養の日にも入れられない
    const ok = dayOpts.filter(o => !o.past).map(o => o.v);
    if (!ok.includes(ui.stockDay)) ui.stockDay = ui.day && ok.includes(ui.day) ? ui.day : ok[0] || null;
    const { list, groups, msg: lvMsg, tag } = stockGroups(ui.stockDay ? parse(ui.stockDay) : null);
    const sum = list.reduce((a, x) => a + x.hours, 0);
    const dayName = d => { const k = diff(t, d); return k === 0 ? '今日' : k === 1 ? '明日' : md(d); };
    const chips = dayOpts.map(({ d, v, past, rest }) =>
      `<button class="chip" type="button" data-dlg="sday:${v}" aria-pressed="${v === ui.stockDay}"${past ? ' disabled' : ''}>${dayName(d)}<small>（${rest ? '休養' : DAYS[d.getDay()]}）</small></button>`).join('');
    const wk = weekOf(shown[0]);
    const dayHead = `入れる日<small class="faint">（第${wk}週 ${md(shown[0])}〜${md(shown[6])}）</small>`;
    const dayField = ok.length ? `<div class="field"><span>${dayHead}</span><div class="chips stk-days" role="group" aria-label="入れる日">${chips}</div></div>${lvMsg}`
      : `<p class="lv-note rest"><span>この週は入れられる日がありません</span></p>`;
    ui.stockOpen ||= new Set();
    const rows = groups.map(g => `<details class="stk-g" style="--c:${g.c}" data-g="${esc(g.name)}"${ui.stockOpen.has(g.name) ? ' open' : ''}>
        <summary><span class="dot" style="background:${g.c}"></span>${esc(g.name)}${tag(g.name)}<small class="num">${g.items.length}コマ・${fmtH(g.items.reduce((a, x) => a + x.hours, 0))}h</small></summary>
        <ul>${g.items.map(x => { const mk = moveKey(x.key, x.uid);
          return `<li><div class="stk-tx"><b>${mdw(x.date)}</b><small>${x.u.mock === 'fix' ? '直し ' : ''}${fmtGain(x.hours)}</small></div>
            <button class="btn small primary" type="button" data-dlg="put:${esc(mk)}"${ui.stockDay ? '' : ' disabled'}>入れる</button>
            <button class="btn ghost small stk-x" type="button" data-dlg="drop:${esc(mk)}" aria-label="${mdw(x.date)}の${esc(evName(x))}を消す">✕</button></li>`; }).join('')}</ul>
        <div class="btns stk-gx"><button class="btn ghost small" type="button" data-dlg="dropg:${esc(g.name)}">${esc(g.name)}の${g.items.length}コマをまとめて消す</button></div></details>`).join('');
    const html = `<h2 class="sticky-head">貯めたコマ<small class="num">${list.length}コマ・${fmtH(sum)}h</small><button class="btn ghost small" data-dlg="cancel" type="button" aria-label="閉じる">✕</button></h2>
      ${list.length ? `${dayField}${rows}
        <div class="btns stk-all"><button class="btn ghost small" type="button" data-dlg="dropall:">全部消して、空にする</button></div>`
        : '<div class="empty-note">空です</div>'}`;
    const handler = act => {
      $form.querySelectorAll('details.stk-g').forEach(d => { if (d.open) ui.stockOpen.add(d.dataset.g); else ui.stockOpen.delete(d.dataset.g); });
      const i = act.indexOf(':'), op = act.slice(0, i), v = act.slice(i + 1);
      if (op === 'sday') { ui.stockDay = v; openStock(); return false; }
      if (op === 'put' && S.moves[v] && S.moves[v].stock) {
        if (!ui.stockDay) { toast('入れる日を選べません'); return false; }
        S.moves[v] = { d: ui.stockDay, carry: true };
        save(); render(); openStock();
        toast(`${mdw(parse(ui.stockDay))}の「終日」の段に入れました`); return false;
      }
      if (op === 'drop' && S.moves[v] && S.moves[v].stock) {
        if (!confirm('このコマを消します（やらないことにします）。よろしいですか？')) return false;
        S.moves[v] = { drop: true };
        save(); render(); openStock(); toast('消しました'); return false;
      }
      if (op === 'dropg' || op === 'dropall') {
        const targets = list.filter(x => op === 'dropall' || stockName(x) === v);
        if (!targets.length) return false;
        const what = op === 'dropall' ? `貯めたコマ${targets.length}コマを全部` : `${v}の${targets.length}コマを`;
        if (!confirm(`${what}消します（やらないことにします）。よろしいですか？`)) return false;
        targets.forEach(x => { S.moves[moveKey(x.key, x.uid)] = { drop: true }; });
        save(); render(); openStock(); toast(`${targets.length}コマを消しました`); return false;
      }
      return undefined;
    };
    if ($dlg.open && dlgHandler && dlgHandler.stock) { $form.innerHTML = html; dlgHandler = Object.assign(handler, { stock: true }); }
    else openDlg(html, Object.assign(handler, { stock: true }));
  }
  // 選んだコマ（いま表示している週の分）
  function selectedEvs() {
    const days = ui.day ? weekDaysOf(parse(ui.day)) : (ui.calDays || []);
    return weekEvents(days).filter(x => ui.sel.has(`${x.key}|${x.uid}`));
  }
  const selBar = () => !ui.sel.size ? '' : `<div class="selbar" role="toolbar" aria-label="選んだコマ">
      <b class="num">${ui.sel.size}件</b>
      <button class="btn small" data-action="sel-done">終わった</button>
      <button class="btn small" data-action="sel-stock">貯めたコマへ</button>
      <button class="btn ghost small" data-action="sel-clear" aria-label="選ぶのをやめる">✕</button></div>`;

  // 重なったコマを横に並べる（Googleカレンダーと同じ考え方）
  function layoutLanes(evs) {
    evs.sort((p, q) => p.a - q.a || (q.b - q.a) - (p.b - p.a));
    let group = [], end = -Infinity;
    const flush = () => {
      const lanes = [];
      group.forEach(e => {
        let l = lanes.findIndex(x => x <= e.a);
        if (l < 0) { l = lanes.length; lanes.push(0); }
        lanes[l] = e.b; e.lane = l;
      });
      group.forEach(e => { e.lanes = lanes.length; });
      group = [];
    };
    evs.forEach(e => {
      if (group.length && e.a >= end) { flush(); end = -Infinity; }
      group.push(e); end = Math.max(end, e.b);
    });
    if (group.length) flush();
  }

  // コマに出すのは科目名だけ。コマごとの中身（新しい範囲・解き直しなど）と番号は、守れないのでやめた（2026-12-23）。何をやるかは「今週の範囲」を見てその場で決める
  const evName = x => (x.u.mock ? `${x.u.mock === 'exam' ? '過去問' : '過去問の直し'}（${x.subjName}）` : x.p.type === 'lecture' ? x.p.task : /^過去問/.test(x.p.subj || '') ? (x.idxs.length === 1 ? `過去問（${x.subjName}）` : '過去問') : (x.subjName || x.p.task));
  const evRange = x => x.idxs.map(j => range(x.w, j)).filter(Boolean).join(' / ');

  // mode: 'chip'（週表示の終日）／'week'（週表示）／'day'（日表示）
  function evHtml(x, style, isNow, mode = 'week') {
    const movable = x.p.type === 'study';
    const off = !!(ui.skip && ui.skip.has(`${x.key}|${x.uid}`));   // 休養・低電力の日で、やらなくてよいコマ
    const cls = ['ev', x.p.type, x.done ? 'done' : '', isNow ? 'is-now' : '', x.moved ? 'moved' : '', off ? 'rest-off' : '', x.a != null && x.b - x.a <= 15 ? 'tiny' : x.a != null && x.b - x.a <= 30 ? 'short' : '', ui.sel.has(`${x.key}|${x.uid}`) ? 'picked' : ''].join(' ');
    const when = x.a == null ? '' : ` ${hm(x.a)}〜${hm(x.b)}`;
    const label = `${mdw(x.shown)}${when} ${x.short}${x.done ? '（完了）' : ''}${off ? '（この日はやらなくてよい）' : ''}${x.moved ? '（移動済み）' : ''}`;
    let inner = `<b>${esc(x.short)}</b>`;
    if (mode === 'day') {
      inner = `${x.a == null ? '' : `<i class="tm num">${hm(x.a)}〜${hm(x.b)}</i>`}<b>${esc(evName(x))}</b>${x.p.type === 'lecture' ? '<span>講義</span>' : ''}`;
      // コマの最中は、過ぎた分を少し暗くして、その境目を今の時刻の線にする（高さは moveNow で外の線にそろえる）
      if (isNow && movable && !x.done && x.a != null) inner += '<i class="now-in"></i>';
    }
    return `<button class="${cls}" style="${style}${x.c ? `;--c:${x.c}` : ''}" data-action="slot" data-u="${x.uid}" data-d="${x.key}"
      ${movable ? `data-movable="1" data-dur="${x.flex ? (x.u.dur || POMO) : x.a == null ? 0 : x.b - x.a}" data-allday="${x.a == null ? 1 : 0}"${x.flex ? ' data-flex="1"' : ''}` : ''} aria-label="${esc(label)}">${inner}</button>`;
  }

  // ---------- 睡眠と休養（取り決め：claude/睡眠と休養の取り決め.md） ----------
  // 朝に睡眠時間だけ入れると、その日が 低電力／超低電力 かを決まりどおりに判定する。
  // 記録は1日1件、settings の「sleep_日付」に置く（知らない項目を消してしまう古い版でも、settings の中は残る。日ごとに分けて、端末どうしの記録もまとめられる）
  //   h：睡眠時間（SLEEP_H の区切り。4.5 は「5時間未満」）、sick：体調が悪い、mind：極度のメンタル不調（効果は sick と同じ）、hard：前日に代打などがあった、n：入れたときのその日のコマ数
  const slpKey = k => `sleep_${k}`;
  const slpRec = k => S.settings[slpKey(k)] || {};
  // 判定が変わる境目（5・7・7時間半）だけで分ける。h には、その区切りのいちばん短い時間を入れる（前の30分きざみの記録も、同じ区切りに読み替えられる）
  const SLEEP_H = [[4.5, '5時間未満'], [5, '7時間未満'], [7, '7時間半未満'], [7.5, '7時間半以上']];
  const MIND = 'つらくて何も手につかない';   // 「やる気が出ない」では押せない言い方にしておく（怠ける口実にしないため。本人の希望）
  const sleepOf = h => (h ? SLEEP_H.filter(([v], i) => !i || h >= v).pop() : null);
  const LEVEL = { rest: ['休養', '休養の日'], ultra: ['超低電力', '超低電力の日'], low: ['低電力', '低電力の日'] };
  // 電池の絵（残りの量で 超低電力／低電力／がんばる日＝満タン を分ける）と、月の絵（休養の日）
  const lvIcon = l => (l === 'rest'
    ? '<svg class="lv-ic" viewBox="0 0 24 14" aria-hidden="true"><path d="M14.6 1a6 6 0 1 0 3.9 9.6A5 5 0 0 1 14.6 1z" fill="currentColor"/></svg>'
    : `<svg class="lv-ic" viewBox="0 0 24 14" aria-hidden="true"><rect x="1" y="1.5" width="18.5" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><rect x="21" y="4.8" width="2.2" height="4.4" rx="1" fill="currentColor"/><rect x="3.6" y="4.1" width="${{ ultra: 2, low: 5.5 }[l] || 13.3}" height="5.8" rx="1" fill="currentColor"/></svg>`);
  const FIN_SUBJ = '財務・会計', ECO_SUBJ = '経済学';
  function setSlp(k, patch) {
    const o = { ...slpRec(k), ...patch };
    Object.keys(o).forEach(f => { if (!o[f]) delete o[f]; });
    // 上限（半分）の元になるコマ数は、最初に入れたときの数で決めておく（貯めたコマから足しても上限が増えないように）
    if (o.n == null) o.n = realSlots(dayStudy(parse(k))).length;
    if (!o.h && !o.sick && !o.mind && !o.hard) delete S.settings[slpKey(k)]; else S.settings[slpKey(k)] = o;
    save();
  }
  // 休養の日：カレンダーを読めている週は「休養の日」という予定がある日、読めていなければ PLAN.rest の日
  function isRest(d) {
    const c = extOn() && extCache[ymd(weekDaysOf(d)[0])];
    if (!c) return (PLAN.rest || []).includes(ymd(d));
    const d0 = atMin(d, 0), d1 = atMin(addDays(d, 1), 0);
    return c.events.some(e => !e._gone && /^(休養|休み)の日/.test(e.title || '') && e.start < d1 && e.end > d0);
  }
  // 判定の理由（どれか1つでも当てはまればその日になる）
  function lowWhy(d) {
    const r = slpRec(ymd(d)), y = slpRec(ymd(addDays(d, -1)));
    if (r.sick || r.mind || (r.h && r.h < 5)) return { lv: 'ultra', why: [r.sick && '体調が悪い', r.mind && MIND, r.h && r.h < 5 && '睡眠5時間未満'].filter(Boolean) };
    const why = [r.h && r.h < 7 && '睡眠7時間未満', r.h && r.h >= 7 && r.h < 7.5 && y.h && y.h < 7.5 && '2日続けて7時間半未満', r.hard && '前の日の負担が大きかった'].filter(Boolean);
    return { lv: why.length ? 'low' : '', why };
  }
  const levelOf = d => (isRest(d) ? 'rest' : lowWhy(d).lv);
  const levelMark = d => { const l = levelOf(d); return l ? `<em class="lv ${l}">${lvIcon(l)}${LEVEL[l][0]}</em>` : ''; };
  // 日の見出しの中身：dbg は線の内側におさまる色の面、dz は「広げる・たたむ」の印（広い画面だけ）
  const dhBody = (d, open) => `<i class="dbg"></i><span class="dp"><span class="dw">${DAYS[d.getDay()]}</span><span class="dn num">${d.getDate()}</span></span>${levelMark(d)}<svg class="dz" viewBox="0 0 24 24" aria-hidden="true"><path d="${open ? 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7' : 'M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7'}"/></svg>`;
  const dayStudy = d => { const k = ymd(d); return weekEvents(weekDaysOf(d)).filter(x => x.p.type === 'study' && ymd(x.shown) === k); };
  const isUni = x => /^大学の/.test(x.text);   // 期末の週の「大学の期末試験の勉強」は、診断士のコマに数えない
  const isDaily = x => x.s.day === '毎日';   // 毎日の財務1問（15分）。低電力・超低電力の決まりでは無視する（数えない・薄くしない）。休養の日だけ休み
  const realSlots = l => l.filter(x => x.hours > 0 && !isUni(x) && !isDaily(x) && !/^(予備|振り返り)/.test(x.p.subj));
  const hasSubj = (x, name) => x.idxs.some(i => SUBJ[i] === name);
  // その日のコマの分け方
  //   picks：低電力の日にやるコマ（上限までの数だけ）、off：休みにするコマ、skip：薄くするコマ（＝off の印）
  //   no：決まりでやらないコマ（科目や上限で外れたもの。上限の都合で選ばれなかっただけのコマは入れない。そちらは、やれば記録もお知らせもする）
  //   cap：上限、done：終えた数、need：足りずに貯めたコマから選ぶ数
  function restPlan(d, list) {
    const lv = levelOf(d), id = x => `${x.key}|${x.uid}`;
    const study = list || dayStudy(d);
    const rp = { lv, skip: new Set(), no: new Set(), read: new Set(), picks: [], off: [], cap: 0, done: 0, need: 0 };
    if (!lv) return rp;
    if (lv !== 'low') {
      rp.off = study.filter(x => !x.done && !(lv === 'ultra' && (isUni(x) || isDaily(x))));
      rp.off.forEach(x => { rp.skip.add(id(x)); rp.no.add(id(x)); });
      return rp;
    }
    const real = realSlots(study).sort((p, q) => (p.a ?? 9999) - (q.a ?? 9999));
    const n = slpRec(ymd(d)).n ?? real.length;
    rp.cap = n ? Math.min(n, Math.max(2, Math.ceil(n / 2))) : 0;
    rp.done = real.filter(x => x.done).length;
    // 経済は解説を読むだけの1コマまで。もう終えていれば残りは休み
    const ecoDone = real.some(x => x.done && hasSubj(x, ECO_SUBJ));
    const nw = new Date(), nowM = diff(today(), d) === 0 ? nw.getHours() * 60 + nw.getMinutes() : -1, past = x => ((x.b ?? 9999) <= nowM ? 1 : 0);
    const cand = rp.done >= rp.cap ? [] : real.filter(x => !x.done && !hasSubj(x, FIN_SUBJ) && !x.u.mock && !/^過去問/.test(x.p.subj) && !(ecoDone && hasSubj(x, ECO_SUBJ)));
    // 今日は、過ぎたコマよりこれから来るコマを先に選ぶ
    cand.slice().sort((p, q) => past(p) - past(q)).forEach(x => {
      if (rp.picks.length >= rp.cap - rp.done || (hasSubj(x, ECO_SUBJ) && rp.picks.some(y => hasSubj(y, ECO_SUBJ)))) return;
      rp.picks.push(x);
    });
    rp.off = real.filter(x => !x.done && !rp.picks.includes(x));
    rp.off.forEach(x => { rp.skip.add(id(x)); if (!cand.includes(x)) rp.no.add(id(x)); });
    rp.picks.forEach(x => rp.read.add(id(x)));
    rp.need = Math.max(0, rp.cap - rp.done - rp.picks.length);
    rp.eco = !ecoDone && !rp.picks.some(x => hasSubj(x, ECO_SUBJ));   // 経済の1コマ分がまだ空いているか
    return rp;
  }
  const READ_ONLY = '解説を読むだけ';   // 低電力の日のコマの中身
  // 1限があるか：計画の時間割で見る。カレンダーを読めている週は、その時間に授業の予定がなければ「なし」（休講・大学がない日）
  function firstPeriod(d) {
    if (!unitsOf(d).some(u => { const x = slotInfo(u, d); return x && x.p.type === 'lecture' && x.a != null && x.a < 9 * 60; })) return false;
    const wd = weekDaysOf(d);
    if (!extOn() || !extCache[ymd(wd[0])]) return true;
    const l = extEvents(wd).filter(x => x.col === diff(wd[0], d));
    return !l.some(x => /大学(は)?ない/.test(x.e.title || '')) && l.some(x => x.a != null && x.a >= 8 * 60 + 30 && x.a < 9 * 60 && !/^睡眠|期末対策/.test(x.e.title || ''));
  }
  function bedNote(d) {
    const late = extEvents(weekDaysOf(d)).some(x => x.col === diff(weekDaysOf(d)[0], d) && x.b >= 21 * 60 + 30 && /塾|個別|国語|冬季|模試|代打/.test(x.e.title || ''));
    const am = firstPeriod(addDays(d, 1)) ? '明日は1限。7:20に起きる' : '明日は8:30ごろまでに起きる';
    const pm = late ? '今夜は遅くとも0:00に寝る' : firstPeriod(addDays(d, 1)) ? '今夜は23:30に寝るのが目安' : '';
    return `<p class="slp-bed">${pm ? `${pm}<br>` : ''}${am}</p>`;
  }
  // 同じ科目のコマをまとめた札（企業×3 など）
  const subjChips = l => {
    const g = new Map();
    l.forEach(x => { const nm = x.short; const o = g.get(nm) || { n: 0, c: x.c }; o.n++; g.set(nm, o); });
    return [...g].map(([nm, o]) => `<span class="sc" style="--c:${o.c || 'var(--faint)'}">${esc(nm)}<b class="num">×${o.n}</b></span>`).join('');
  };
  // 睡眠の入力と、その日の過ごし方（1日の画面の右側）
  function powerHtml(d, plan) {
    const n = diff(today(), d), k = ymd(d), r = slpRec(k), pl = plan || restPlan(d), lv = pl.lv;
    if (n > 0 && lv !== 'rest') return '';
    const btn = (a, txt, more = '') => `<button class="chip" type="button" data-action="${a}" data-d="${k}"${more}>${txt}</button>`;
    const none = !r.h && !r.sick && !r.mind;
    // 休養の日は判定がいらないので、入力はたたんでおく
    const open = n <= 0 && (ui.slpEdit === k || (n === 0 && none && lv !== 'rest'));
    const form = !open ? '' : `<div class="slp-form">
        <div class="slp-t" role="group" aria-label="当てはまるもの">${btn('slp-t', '体調が悪い', ` data-k="sick" aria-pressed="${!!r.sick}"`)}${btn('slp-t', MIND, ` data-k="mind" aria-pressed="${!!r.mind}"`)}${btn('slp-t', `${n === 0 ? '昨日' : '前の日'}に代打・模試監督などがあった`, ` data-k="hard" aria-pressed="${!!r.hard}"`)}</div>
        <div class="slp-q">何時間寝た？</div>
        <div class="slp-h num" role="group" aria-label="睡眠時間">${SLEEP_H.map(([v, t]) => btn('slp-h', t, ` data-v="${v}" aria-pressed="${!!r.h && sleepOf(r.h)[0] === v}"`)).join('')}</div>
      </div>`;
    const hTxt = r.h ? `睡眠${sleepOf(r.h)[1]}` : '';
    const why = lv === 'rest' || !lv ? [] : lowWhy(d).why;
    const sub = [...why, ...(hTxt && !why.some(x => /^睡眠/.test(x)) ? [hTxt] : [])].join('・');
    const row = (cls, name, inner, note = '') => (inner ? `<div class="${cls}"><dt>${name}</dt><dd>${inner}${note ? `<small>${note}</small>` : ''}</dd></div>` : '');
    const notes = l => { const t = l.filter(Boolean); return t.length ? `<ul class="slp-notes">${t.map(x => `<li>${x}</li>`).join('')}</ul>` : ''; };
    const nap = n === 0 && new Date().getHours() < 15 ? '昼は一人で休む。眠ければ15時までに20分だけ昼寝' : '';
    let main = '';
    if (lv === 'rest') {
      main = `<div class="slp-big">勉強は<b class="num">0</b>コマ</div>${notes(['財務の1問もなし', 'バイトや人との予定も入れない', n === 0 && '今日のうちに次の休養の日（2〜3週後）を決めて、カレンダーに「休養の日」と入れる'])}`;
    } else if (lv === 'ultra') {
      main = n < 0 ? '' : `<div class="slp-big">診断士は<b class="num">0</b>コマ</div>
        ${pl.off.length ? `<dl class="slp-do">${row('no', '休み', subjChips(pl.off))}</dl>` : ''}${notes([nap && '昼も一人で休む'])}`;
    } else if (lv === 'low') {
      const left = Math.max(0, pl.cap - pl.done);
      const pips = !pl.cap ? '' : `<span class="pips" role="img" aria-label="${pl.cap}コマのうち${pl.done}コマ終わり">${Array.from({ length: Math.max(pl.cap, pl.done) }, (_, i) => `<i${i < pl.done ? ' class="on"' : ''}></i>`).join('')}</span>`;
      if (n < 0) main = pl.cap ? `<div class="slp-big sm"><b class="num">${pl.done}</b>コマやった<small>（上限 ${pl.cap}コマ）</small></div>` : '';
      else if (!pl.cap) main = `<div class="slp-big sm">今日は診断士のコマなし</div>${notes([nap])}`;
      else if (!left) main = `<div class="slp-big ok">今日の分は終わり${pips}</div>${notes(['あとは休む', nap])}`;
      else {
        const eco = pl.picks.some(x => hasSubj(x, ECO_SUBJ));
        main = `<div class="slp-big">あと<b class="num">${left}</b>コマ${pips}</div>
          <dl class="slp-do">${row('go', 'やる', subjChips(pl.picks) + (pl.need ? btn('stock', `貯めたコマから${pl.need}つ`) : ''), READ_ONLY + (eco ? '。経済は新しい範囲だけ' : ''))}${row('no', '休み', subjChips(pl.off))}</dl>
          ${notes([nap])}`;
      }
    }
    const head = lv ? LEVEL[lv][1] : none ? (n === 0 ? '昨日の睡眠' : '睡眠の記録なし') : 'がんばる日';
    const edit = n > 0 || (open && none) ? '' : btn('slp-edit', open ? '閉じる' : none ? (lv === 'rest' ? '睡眠を入れる' : '入れる') : '直す');
    const body = `<div class="slp-hd${lv || none ? '' : ' full'}">${lv || !none ? lvIcon(lv) : ''}<b>${head}</b>${edit}</div>${sub ? `<p class="slp-why">${esc(sub)}</p>` : ''}${main ? `<div class="slp-main">${main}</div>` : ''}${form}${n === 0 && !open ? bedNote(d) : ''}`;
    return `<div class="tile side slp ${lv}${lv || open ? ' w2' : ''}">${body}</div>`;
  }
  // 低電力の日の上限に届いたら、「記録しました」に続けて知らせる
  function doneMsg(txt, d) {
    if (diff(today(), d) !== 0) return txt;
    const rp = restPlan(d);
    return rp.lv === 'low' && rp.cap && rp.done >= rp.cap ? `${txt}。今日の分は終わり。あとは休む` : txt;
  }
  // 休養の日へコマを置こうとしたら、一度だけ確かめる（決めるのは本人）
  function okToPlace(key, uid, day) {
    const u = findUnit(key, uid), x = u && slotInfo(u, parse(key));
    if (!x || x.done || diff(x.shown, day) === 0) return true;
    if (isRest(day)) return confirm(`${mdw(day)}は休養の日です。コマを置かない決まりですが、置きますか？`);
    return true;
  }

  // 臨時のお知らせ：帰省前（12/27）までに最低限終わらせること。期限を過ぎたら自動で出なくなる
  const TEMP_GOAL = {
    until: '2026-12-27', split: '2026-12-21',
    title: '帰省前（12/27）までに最低限',
    items: [
      { s: '経済学', t: 'マクロを最後まで', a: 'IS-LMのやり直し・財政金融政策・AD-AS・失業・インフレ', b: '国際マクロ・景気循環・経済成長' },
      { s: '企業経営理論', t: 'マーケティングで1周目を終える', a: '基本・消費者行動 → 製品・価格 → 流通・プロモーション', b: '' },
      { s: '財務・会計', t: 'デリバティブ・リスク管理で1周目を終える', a: '', b: '' },
      { s: OTHER, t: '運営管理の問題集を買う', a: '', b: '' },
    ],
  };
  function goalHtml() {
    const t = ymd(today()), g = TEMP_GOAL;
    if (t > g.until) return '';
    const late = t >= g.split;
    const li = g.items.map(x => { const now = late ? x.b : x.a;
      return `<li style="--c:${color(x.s)}"><b>${x.s === OTHER ? '' : `${esc(x.s)}：`}${esc(x.t)}</b>${now ? `<small>今週：${esc(now)}</small>` : ''}</li>`; }).join('');
    const body = `<ul class="goal-list">${li}</ul>`;
    return `<b class="rl-t">${esc(g.title)}</b>${body}`;
  }

  // 姿勢の4週間：1日1回、あご引き5回をやったか。記録は settings の「pose_日付」。期間が終わると自動で出なくなる
  // 本人と決めたこと：連続日数は出さない（1日抜けてもよい）、期間中は項目を足さない
  const POSE = { from: '2026-12-23', to: '2027-01-20' };
  const poseKey = k => `pose_${k}`, poseIn = k => k >= POSE.from && k <= POSE.to, poseOn = k => !!S.settings[poseKey(k)];
  const POSE_TX = '<b>立ってあご引き5回</b><small>座るときは 奥・足・手</small>';
  function togglePose(k) { if (poseOn(k)) delete S.settings[poseKey(k)]; else S.settings[poseKey(k)] = 1; save(); }
  function poseHtml() {
    const t = ymd(today());
    if (!poseIn(t)) return '';
    const days = weekDaysOf(today()).map(ymd), mine = days.filter(poseIn), on = mine.filter(poseOn).length;
    const dots = days.map((k, i) => { const off = !poseIn(k) || k > t;
      return `<button class="ps-d${k === t ? ' now' : ''}" type="button" data-action="pose" data-d="${k}" aria-pressed="${poseOn(k)}" aria-label="${mdw(parse(k))}"${off ? ' disabled' : ''}><i></i>${'月火水木金土日'[i]}</button>`; }).join('');
    // 日曜の振り返り：週5日（途中から始まる週は同じ割合）できていれば継続
    const sum = t === days[6] ? (on >= Math.ceil(mine.length * 5 / 7) ? '続ける' : 'きっかけの時間を変える') : '';
    return `<button class="ps-go" type="button" data-action="pose" data-d="${t}" aria-pressed="${poseOn(t)}"><i></i><span>${POSE_TX}</span></button>
      <div class="ps-w" role="group" aria-label="今週できた日">${dots}</div>${sum ? `<p class="ps-sum"><b class="num">${on}</b>日 → ${sum}</p>` : ''}`;
  }

  // 勉強を始めた日（計画の初日）から試験日までの日数のうち、今日までに過ぎた割合
  const sinceP = () => Math.max(0, Math.min(100, Math.round(diff(startD(), today()) / Math.max(1, diff(startD(), examD())) * 100)));

  // 週と1日の画面の左のバー（スマホは上の段）：印と短い数字だけ出し、中身はカーソルを合わせる（指ならタップする）と吹き出しで出す
  const RAIL_IC = {
    exam: '<path d="M6 21V4M6 5h11.5l-2.2 3.7 2.2 3.8H6"/>',
    total: '<path d="M4.5 19.5h15M7 16v-4M12 16V6M17 16V9.5"/>',
    review: '<path d="M19 12a7 7 0 1 1-2.1-5M17 3.5V7.2h-3.7"/>',
    pose: '<circle cx="12" cy="5" r="2.6"/><path d="M12 10.5v5.5M7.5 11.5h9M12 16l-3 5M12 16l3 5"/>',
    goal: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.2l2.8 2.8L16 9.5"/>',
  };
  const railIc = n => `<svg class="rl-ic" viewBox="0 0 24 24" aria-hidden="true">${RAIL_IC[n]}</svg>`;
  const GEAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>';
  function railHtml(w, cur) {
    const t = today(), left = diff(t, examD()), ew = examWeek() === w;
    const cumA = sumTo(actual, cur), total = sumTo(target, N), goal = goalHtml();
    const exam = left > 0 ? `<span class="num">${left}</span><small>日</small>` : left === 0 ? '今日' : '終了';
    const item = (k, name, ic, label, body, cls = '') => (!body ? '' : `<div class="rl${cls}${ui.tip && ui.tip.k === k ? ` open${ui.tip.pin ? ' pin' : ''}` : ''}" data-tip="${k}">
        <button class="rl-b" type="button" data-action="tip" aria-label="${name}" aria-expanded="${!!(ui.tip && ui.tip.k === k)}">${ic}<span class="num">${label}</span></button>
        <div class="rl-tip" role="group" aria-label="${name}"><div class="rl-box">${body}</div></div></div>`);
    return `<div class="rail">
      ${item('exam', '試験まで', railIc('exam'), left > 0 ? `${left}日` : left === 0 ? '今日' : '終了', `<div class="stat"><div class="k">試験まで</div><div class="v">${exam}</div>
        <div class="s">${left > 0 ? `${mdw(examD())} · あと約${Math.round(left / 7)}週` : `${md(examD())}・${md(addDays(examD(), 1))}`}</div>${left > 0 ? `<div class="s since">始めてから<b>${sinceP()}%</b></div>` : ''}</div>${ew ? `<p class="rl-p"><b>この週は1次試験</b>　${mdw(examD())}・${mdw(addDays(examD(), 1))}</p>` : ''}`, ew ? ' hot' : '')}
      ${item('total', '累計の勉強時間', railIc('total'), `${pct(cumA, total)}%`, `<div class="stat"><div class="k">累計</div><div class="v num">${fmtH(cumA)}<small>/${fmtH(total)}h</small></div><div class="s since">計画全体の<b>${pct(cumA, total)}%</b></div></div>`)}
      ${item('goal', '最低限の目標', railIc('goal'), '最低限', goal)}
      <div class="rl"><button class="rl-b" type="button" data-action="review" aria-label="問題の復習">${railIc('review')}<span class="num">復習 ${Review.queue(S.settings, ymd(today())).todo.length}</span></button></div>
      ${item('pose', '姿勢', railIc('pose'), '姿勢', poseHtml(), ` act${poseOn(ymd(t)) ? ' lv-full' : ''}`)}
    </div>`;
  }

  // ---------- 問題の復習（決まりと計算は review.js） ----------
  const RV = { o: '○', d: '△', x: '×' };
  const rvName = b => (Review.BOOKS[b] ? Review.BOOKS[b].name : `${Review.MOCKS[b[0]].name} 令和${b.slice(1)}年度`);   // 'e'＝問題集、'e6'＝過去問の令和6年度
  const rvBtns = (b, n, now, fix) => Object.entries(RV).map(([r, t]) =>
    `<button type="button" class="rv-r ${r}" data-action="rvmark" data-b="${b}" data-n="${n}" data-r="${r}"${fix ? ' data-fix="1"' : ''} aria-pressed="${now === r}" aria-label="${rvName(b)} 問${n} ${t}">${t}</button>`).join('');
  // 復習の画面の上の切り替え
  const rvKinds = () => `<div class="rv-tabs rv-kind">${[['book', '問題集'], ['mock', '過去問']].map(([k, t]) => `<button type="button" class="chip" data-action="rvkind" data-k="${k}" aria-pressed="${(ui.rvKind || 'book') === k}">${t}</button>`).join('')}</div>`;
  // 過去問の○△×：科目と年度を選んで、番号の順に押していく。番号を押すと、その問に移って付け直せる
  const mockBook = x => (x && x.u.mock ? Object.keys(Review.MOCKS).find(b => Review.MOCKS[b].s === x.idxs[0]) : null);
  function openMock(b) {
    ui.tab = 'review'; ui.rvKind = 'mock'; ui.mkB = b; ui.mkY = Review.mockNext(S.settings, b); ui.mkN = null;
    window.scrollTo(0, 0); render();
  }
  function renderMock() {
    const t = ymd(today()), b = ui.mkB || 'e';
    if (!Review.MOCKS[b].years[ui.mkY]) ui.mkY = Review.mockNext(S.settings, b);
    const y = ui.mkY, m = Review.mock(S.settings, b, y), cur = m.list.find(c => c.n === ui.mkN) || m.left[0];
    const years = Review.mockYears(b).map(v => { const o = Review.mock(S.settings, b, v), n = o.list.length - o.left.length;
      return `<button type="button" class="chip" data-action="mkyear" data-y="${v}" aria-pressed="${v === y}">令和${v}${n ? `<small class="num">${o.first}/${n}</small>` : ''}</button>`; }).join('');
    const cells = m.list.map(c => `<button type="button" class="rv-n ${c.st.result}${c === cur ? ' on' : ''}" data-action="mkpick" data-n="${c.n}" aria-label="第${c.n}問${c.st.result ? ` ${RV[c.st.result]}` : ''}">${c.n}</button>`).join('');
    const tally = Object.entries(RV).map(([r, s]) => `<span class="rv-t ${r}">${s}<b class="num">${m.list.filter(c => c.st.result === r).length}</b></span>`).join('');
    return `<div class="rv">${rvKinds()}
      <section class="rv-card"><div class="rv-tabs">${Object.entries(Review.MOCKS).map(([k, x]) => `<button type="button" class="chip" data-action="mkbook" data-b="${k}" aria-pressed="${k === b}">${x.name}</button>`).join('')}</div>
        <div class="rv-tabs mk-y">${years}</div>
        <div class="rv-flow"><div class="rv-top"><b class="mk-q">${cur ? `第${cur.n.replace('-', '問 設問')}${cur.n.includes('-') ? '' : '問'}` : `○ ${m.first} / ${m.list.length}`}</b><span>${tally}</span></div>
          ${cur ? `<div class="rv-rs">${rvBtns(b + y, cur.n, cur.st.last === t ? cur.st.result : '')}</div>` : ''}</div>
        <div class="rv-grid">${cells}</div></section>
    </div>`;
  }
  function renderReview() {
    if (ui.rvKind === 'mock') { $title.textContent = '復習'; return renderMock(); }
    const t = ymd(today()), q = Review.queue(S.settings, t), pick = ui.rvPick;
    $title.textContent = '復習';
    // 今日の並びは、解いても動かさない（押した行がその場に残るように）
    if (!ui.rvList || ui.rvDay !== t) { ui.rvDay = t; ui.rvList = []; }
    const now = [...q.done, ...q.todo].map(c => `${c.b}_${c.n}`);
    ui.rvList = [...ui.rvList.filter(x => now.includes(x)), ...now.filter(x => !ui.rvList.includes(x))];
    const rows = ui.rvList.map(x => {
      const [b, n] = x.split('_'), st = Review.state(S.settings[Review.key(b, n)]);
      return `<li class="${st.last === t ? 'done' : ''}"><span class="rv-q"><small>${Review.BOOKS[b].name}</small>問${n}${st.weak ? '<em>苦手</em>' : ''}</span><span class="rv-rs">${rvBtns(b, n, st.last === t ? st.result : '')}</span></li>`;
    }).join('');
    const tab = ui.rvBook || 'e', bk = Review.BOOKS[tab];
    const chapters = bk.ch.map(([name, from, to]) => {
      let fresh = 0;
      const cells = Array.from({ length: to - from + 1 }, (_, i) => {
        const n = from + i, st = Review.state(S.settings[Review.key(tab, n)]);
        if (!st.seen) fresh++;
        return `<button type="button" class="rv-n ${st.result || (st.prior ? 'p' : '')}${pick === `${tab}_${n}` ? ' on' : ''}" data-action="rvpick" data-k="${tab}_${n}" aria-label="問${n}${st.result ? ` 前回${RV[st.result]}` : st.prior ? ' 1回済' : ''}">${n}</button>`;
      }).join('');
      const [pb, pn] = String(pick || '').split('_'), inHere = pb === tab && +pn >= from && +pn <= to;
      const st = inHere ? Review.state(S.settings[Review.key(pb, pn)]) : null;
      return `<section class="rv-ch"><div class="rv-h"><h3>${name}</h3>${fresh ? `<button type="button" class="rv-prior" data-action="rvprior" data-b="${tab}" data-from="${from}" data-to="${to}">1回済にする</button>` : ''}</div>
        <div class="rv-grid">${cells}</div>${inHere ? `<div class="rv-pick"><b>問${pn}</b><span class="rv-rs">${rvBtns(pb, pn, st.last === t ? st.result : '')}</span><small>${st.due ? `次は${md(parse(st.due))}` : ''}</small></div>` : ''}</section>`;
    }).join('');
    return `<div class="rv">${rvKinds()}
      <section class="rv-card"><div class="rv-h"><h2>今日</h2><span class="num">${q.done.length} / ${q.done.length + q.todo.length}</span></div>
        ${rows ? `<ul class="rv-list">${rows}</ul>` : '<p class="rv-none">今日の分はありません</p>'}</section>
      <section class="rv-card"><div class="rv-tabs">${Object.entries(Review.BOOKS).map(([b, x]) => `<button type="button" class="chip" data-action="rvbook" data-b="${b}" aria-pressed="${tab === b}">${x.name}</button>`).join('')}</div>${chapters}</section>
    </div>`;
  }
  function rvSet(b, n, value) {
    const k = Review.key(b, n);
    S.settings[k] = value;   // 消すときも '' で残す（ほかの端末へも伝わるように）
  }

  // コマの最中：その科目の問題番号を「いまのコマ」の四角の中に流す。解いた番号は左へ薄くなって残り、押すと付け直せる
  // 過去問の直しのコマでは、△か×だった問だけを流す
  function rvFlowHtml(x) {
    if (!x || x.p.type !== 'study' || x.u.mock === 'exam' || (!x.u.mock && /^過去問/.test(x.p.subj || ''))) return '';
    const t = ymd(today()), trail = ui.rvTrail || [], fix = !!x.u.mock;
    return (fix ? [[mockBook(x), 0]] : [['f', 0], ['e', 2]].filter(([, i]) => x.idxs.includes(i))).map(([book]) => {
      const s = fix ? Review.mockStream(S.settings, t, book) : Review.stream(S.settings, t, book), id = c => `${c.b}_${c.n}`, at = c => trail.indexOf(id(c));
      const past = [...s.done].sort((p, q) => at(p) - at(q)), [cur, ...rest] = s.next;
      const edit = past.find(c => id(c) === ui.rvEdit), now = edit || cur;
      if (!now) return '';
      const b = now.b, no = c => `<span class="num${String(c.n).length > 3 ? ' lg' : ''}">${c.n}</span>`;
      const done = past.map((c, k) => `<li><button type="button" class="rv-sq past ${c.st.result}${c === edit ? ' now' : ''}" data-action="rvedit" data-k="${id(c)}" style="opacity:${c === edit ? 1 : Math.max(.25, .7 - (past.length - 1 - k) * .12).toFixed(2)}" aria-label="問${c.n} ${RV[c.st.result]}。押すと付け直す">${no(c)}<small>${RV[c.st.result]}</small></button></li>`).join('');
      const next = (cur ? [cur, ...rest] : []).map(c => `<li><span class="rv-sq${c === now ? ' now' : ''}">${c === now ? '<small>問</small>' : ''}${no(c)}</span></li>`).join('');
      const chapter = fix ? `令和${b.slice(1)}年度` : (Review.BOOKS[b].ch.find(([, from, to]) => now.n >= from && now.n <= to) || [''])[0];
      const tally = Object.entries(RV).map(([r, m]) => `<span class="rv-t ${r}">${m}<b class="num">${s.done.filter(c => c.st.result === r).length}</b></span>`).join('');
      return `<div class="rv-flow" data-b="${book}">
        <div class="rv-top"><b>${chapter}</b><span>${tally}</span></div>
        <ol class="rv-line" aria-label="${rvName(b)}の問題番号">${done}${next}</ol>
        <div class="rv-rs">${rvBtns(b, now.n, edit ? edit.st.result : '', fix)}</div>
      </div>`;
    }).join('');
  }
  // 今の番号が、いつも同じ位置（左から3分の1あたり）に来るようにする
  function placeFlow() {
    $view.querySelectorAll('.rv-line').forEach(l => {
      const n = l.querySelector('.now');
      if (n) l.scrollLeft = n.parentNode.offsetLeft - l.clientWidth * .35;
    });
  }

  function renderCal() {
    const t = today(), cur = weekOf(t);
    const w = Math.max(1, Math.min(N, cur + ui.calOffset));
    const days = Array.from({ length: 7 }, (_, k) => addDays(weekStart(w), k));
    ui.calDays = days; hpx = HOUR_PX;
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    const todayCol = days.findIndex(d => diff(t, d) === 0);
    $title.textContent = 'カレンダー';

    const rail = railHtml(w, cur);
    const evs = weekEvents(days).filter(showEv);
    const exts = extEvents(days);
    extEnsure(days);
    const rps = days.map((d, k) => restPlan(d, evs.filter(x => x.col === k && x.p.type === 'study')));
    ui.skip = new Set(rps.flatMap(p => [...p.skip]));

    const head = days.map((d, k) =>
      `<button class="dh${k === todayCol ? ' today' : ''}" data-action="openday" data-d="${ymd(d)}" aria-label="${mdw(d)}${levelOf(d) ? `（${LEVEL[levelOf(d)][0]}）` : ''}の予定を開く">${dhBody(d, true)}</button>`).join('');

    // 終日の段：多い日は AD_LIMIT 件だけ出し、残りは「＋N」にたたむ。押すと全部の日がひらく（プルダウン）
    const AD_LIMIT = 3;
    const adItems = days.map((d, k) => evs.filter(x => x.col === k && x.a == null).map(x => evHtml(x, '', false, 'chip'))
      .concat(exts.filter(x => x.col === k && x.a == null).map(x => extHtml(x, '', 'chip'))));
    const adOver = adItems.some(a => a.length > AD_LIMIT);
    // 終日の段の勉強のコマの並び（Shift で範囲を選ぶときに使う。たたんで見えていない分もふくむ）
    ui.adOrder = days.flatMap((d, k) => evs.filter(x => x.col === k && x.a == null && x.p.type === 'study').map(x => `${x.key}|${x.uid}`));
    const allday = days.map((d, k) => {
      const items = adItems[k];
      const shown = ui.adOpen || items.length <= AD_LIMIT ? items
        : items.slice(0, AD_LIMIT - 1).concat(`<button class="ad-more" data-action="adtoggle" aria-label="${mdw(d)}の終日 ほか${items.length - AD_LIMIT + 1}件を表示">＋${items.length - AD_LIMIT + 1}</button>`);
      const dr = ui.draft && ui.draft.allDay && ui.draft.day === ymd(d) && !shown.join('').includes('data-action="draft"') ? draftHtml(ui.draft, 'week') : '';
      return `<div class="ad" data-col="${k}">${shown.join('')}${dr}</div>`;
    }).join('');
    const adGutter = adOver ? `<button class="ad-tog" data-action="adtoggle" aria-expanded="${!!ui.adOpen}" aria-label="終日の段を${ui.adOpen ? 'たたむ' : 'ひらく'}">終日<i>${ui.adOpen ? '▴' : '▾'}</i></button>` : '終日';

    // 終日の段も、見出しと一緒に上に残す。ひらいて長くなっているときは残さない
    const adRow = `<div class="cal-row cal-allday"><div class="gutter">${adGutter}</div>${allday}</div>`;

    const hours = [];
    for (let h = MIN_H + 1; h < MAX_H; h++) hours.push(`<span class="hl num" style="top:${(h - MIN_H) * HOUR_PX}px">${h}:00</span>`);
    const cols = days.map((_, k) => {
      const mine = evs.filter(x => x.col === k && x.a != null).concat(exts.filter(x => x.col === k && x.a != null));
      layoutLanes(mine);
      const html = mine.map(x => {
        const top = (x.a - MIN_H * 60) / 60 * HOUR_PX, hgt = (x.b - x.a) / 60 * HOUR_PX;
        const lw = 100 / x.lanes;
        const pos = `top:${top.toFixed(1)}px;height:${Math.max(12, hgt - 1.5).toFixed(1)}px;left:calc(${(x.lane * lw).toFixed(3)}% + 2px);width:calc(${lw.toFixed(3)}% - 5px)`;
        return x.ext ? extHtml(x, pos, 'week') : evHtml(x, pos, k === todayCol && nowMin >= x.a && nowMin < x.b);
      }).join('');
      const line = k === todayCol && nowMin >= MIN_H * 60 && nowMin <= MAX_H * 60
        ? `<div class="nowline" style="top:${((nowMin - MIN_H * 60) / 60 * HOUR_PX).toFixed(1)}px"></div>` : '';
      const dr = ui.draft && !ui.draft.allDay && ui.draft.day === ymd(days[k]) && !html.includes('data-action="draft"') ? draftHtml(ui.draft, 'week') : '';
      return `<div class="col${k === todayCol ? ' today' : ''}${rps[k].lv ? ` lv-${rps[k].lv}` : ''}" data-col="${k}">${html}${line}${dr}</div>`;
    }).join('');

    return `
      <div class="wk-area">
      <div class="wk-pin">${rail}<button class="gear" type="button" data-action="settings" aria-label="設定">${GEAR}</button></div>
      <div class="cal" style="--hpx:${HOUR_PX}px">
        <div class="cal-sticky">
          <div class="cal-weekbar">
            <button class="navbtn" data-action="calweek" data-v="-1" ${w <= 1 ? 'disabled' : ''} aria-label="前の週">${icon('back')}</button>
            <div class="wk-mid">${memoHtml(w, '今週のメモを書く'.replace('今週', w === cur ? '今週' : 'この週'))}${w !== cur ? '<button class="wk-now" data-action="calweek" data-v="0">今週に戻る</button>' : ''}</div>
            <button class="navbtn" data-action="calweek" data-v="1" ${w >= N ? 'disabled' : ''} aria-label="次の週">${icon('fwd')}</button>
          </div>
          <div class="cal-row cal-head"><div class="gutter"></div>${head}</div>
          ${ui.adOpen ? '' : adRow}
        </div>
        ${ui.adOpen ? adRow : ''}
        <div class="cal-row cal-body" style="height:${(MAX_H - MIN_H) * HOUR_PX}px"><div class="gutter">${hours.join('')}</div>${cols}</div>
      </div>
      </div>${selBar()}`;
  }

  function toggleCheck(key, uid) {
    const c = S.checks[key] || (S.checks[key] = {});
    const m = /^(\d+)\.\d+$/.exec(uid);
    if (m && c[m[1]]) {   // 分ける前に90分ごと記録していたら、25分のコマ単位に置き直してから付け外す
      delete c[m[1]];
      for (let k = 0; k < pomoCount(SLOTS[+m[1]]); k++) c[`${m[1]}.${k}`] = 1;
    }
    if (c[uid]) delete c[uid]; else c[uid] = 1;
    const on = !!c[uid];
    if (!Object.keys(c).length) delete S.checks[key];
    // 手入力でマイナスしていた分が、チェックを外したあとに残らないようにする
    const mv0 = S.moves[moveKey(key, uid)], w = weekOf(parse(mv0 && mv0.carry ? mv0.d : key)), ch = checkedHours(w);
    if ((wk(w).adj || 0) < -ch) setWk(w, { adj: -ch });
    save();
    if (on && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    return on;
  }

  // カレンダーのコマを、貯めたコマにあるほかの科目と入れ替える（今週からあとのコマだけ。休養の日はのぞく）
  function swapGroups(x) {
    if (x.p.type !== 'study' || x.done || !x.hours || isRest(x.shown) || diff(weekDaysOf(today())[0], x.shown) < 0) return [];
    const own = stockName(x);
    return stockGroups(x.shown).groups.filter(g => g.name !== own && (!(x.u.mock || g.mock) || g.items.some(y => y.u.dur === x.u.dur)));   // 過去問がからむときは、同じ長さどうしだけ
  }
  function openSwap(x) {
    const { tag } = stockGroups(x.shown);
    $form.innerHTML = `<h2>${esc(evName(x))}と入れ替える</h2>
      <p class="small muted">${mdw(x.shown)}${x.a == null ? '' : ` · ${hm(x.a)}〜${hm(x.b)}`}</p>
      <ul class="es-stk">${swapGroups(x).map(g => `<li><i style="--c:${g.c}"></i><b>${esc(g.name)}</b>${tag(g.name)}<small class="num">${g.items.length}コマ</small>
        <button type="button" class="btn small primary" data-dlg="swap:${esc(g.name)}" aria-label="${esc(g.name)}と入れ替える">入れ替える</button></li>`).join('')}</ul>
      <div class="dlg-actions"><button class="btn" data-dlg="cancel" type="button">閉じる</button></div>`;
    dlgHandler = act => {
      const g = swapGroups(x).find(g => `swap:${g.name}` === act);
      if (!g) return;
      const y = g.items.find(v => v.u.dur === x.u.dur) || g.items[0];   // 同じ長さのコマがあれば、いちばん古いもの
      stockIt(x);
      S.moves[moveKey(y.key, y.uid)] = { d: ymd(x.shown), ...(x.a == null ? {} : { a: x.a }), carry: true };
      save(); render(); toast(`「${evName(x)}」を「${evName(y)}」に入れ替えました`);
    };
  }

  function openSlot(uid, key) {
    const u = findUnit(key, uid);
    const x = u && slotInfo(u, parse(key));
    if (!x) return;
    const s = x.s, study = x.p.type === 'study';
    const rng = x.u.mock ? [] : x.idxs.map(j => [j, range(x.w, j)]).filter(([, r]) => r);
    const title = evName(x);
    const when = x.a == null ? (s.day === '毎日' ? '毎日' : x.flex ? `時間未定（${x.u.dur || POMO}分）` : esc(s.time)) : `${hm(x.a)}〜${hm(x.b)}`;
    const rp = study ? restPlan(x.shown) : null, rid = `${x.key}|${x.uid}`;
    const lvNote = rp && rp.skip.has(rid) ? `<p class="lv-note ${rp.lv}">${lvIcon(rp.lv)}<span>${LEVEL[rp.lv][1]}・休み</span></p>` : '';
    openDlg(`<h2>${esc(title)}</h2>
      <p class="small muted">${mdw(x.shown)} · ${when}${x.done ? ' · <span class="pill good">✓ 完了</span>' : ''}</p>
      ${lvNote}
      ${x.p.type === 'lecture' ? '<p class="muted">講義</p>' : ''}
      ${rng.length ? `<div class="field"><span>この週の範囲</span>${rng.map(([j, r]) => `<div class="rg"><span class="dot" style="background:${color(SUBJ[j])}"></span><span>${rng.length > 1 ? `<b>${esc(SUBJ[j])}</b>　` : ''}${esc(r)}</span></div>`).join('')}</div>` : ''}
      ${mockBook(x) ? '<button class="btn mk-go" data-dlg="mock" type="button">○△×を入れる</button>' : ''}
      <div class="dlg-actions">
        ${swapGroups(x).length ? '<button class="btn ghost" data-dlg="swap" type="button">入れ替える</button>' : ''}
        ${study && !x.done && x.hours ? '<button class="btn ghost" data-dlg="stock" type="button">貯めたコマへ</button>' : ''}<span class="spacer"></span>
        <button class="btn" data-dlg="cancel" type="button">閉じる</button>
        ${study ? `<button class="btn${x.done ? '' : ' primary'}" data-dlg="toggle" type="button">${x.done ? '未完了に戻す' : `終わった${x.hours ? `（＋${fmtGain(x.hours)}）` : ''}`}</button>` : ''}
      </div>`, act => {
      if (act === 'stock') { stockIt(x); save(); render(); toast('「貯めたコマ」に入れました'); return; }
      if (act === 'swap') { openSwap(x); return false; }
      if (act === 'mock') { openMock(mockBook(x)); return; }
      if (act !== 'toggle') return;
      const on = toggleCheck(key, uid);
      render(); if (on) popSlot(uid, key);
      toast(on ? doneMsg(`記録しました${x.hours ? `（＋${fmtGain(x.hours)}）` : ''}`, x.shown) : '未完了に戻しました');
    });
  }


  // ---------- 日ごとのページ ----------
  const atMin = (d, m) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, m).getTime();
  const fmtLeft = ms => {
    const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), x = t % 60;
    return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
  };
  const clock = () => { const n = new Date(); return `${n.getHours()}:${pad(n.getMinutes())}`; };
  const weekDaysOf = d => { const s0 = addDays(startD(), 7 * (rawWeek(d) - 1)); return Array.from({ length: 7 }, (_, k) => addDays(s0, k)); };
  function ring(p) {
    const r = 33, c = 2 * Math.PI * r;
    return `<svg class="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="${r}" class="ring-bg"/>${p > 0 ? `<circle cx="40" cy="40" r="${r}" class="ring-fg" stroke-dasharray="${(c * Math.min(1, p)).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 40 40)"/>` : ''}</svg>`;
  }

  function renderDay() {
    const t = today(), d = parse(ui.day);
    const isT = diff(t, d) === 0;
    const w = weekOf(d);
    const days = weekDaysOf(d), col = diff(days[0], d);
    ui.calDays = [d]; hpx = DAY_HPX;
    const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
    $title.textContent = isT ? '今日' : mdw(d);

    const all = weekEvents(days).filter(showEv);
    const evs = all.filter(x => x.col === col);
    const extD = extEvents(days).filter(x => x.col === col);
    extEnsure(days);
    const timed = evs.filter(x => x.a != null), allday = evs.filter(x => x.a == null);
    ui.adOrder = allday.filter(x => x.p.type === 'study').map(x => `${x.key}|${x.uid}`);
    const study = evs.filter(x => x.p.type === 'study');
    const rp = restPlan(d, study), offS = x => rp.skip.has(`${x.key}|${x.uid}`);
    ui.skip = rp.skip;
    // 休養・低電力の日は、やるコマだけで数える。15分の財務1問は、低電力・超低電力の日のコマ数に入れない（やった時間には入れる）
    const todo = study.filter(x => !offS(x) && !(rp.lv && isDaily(x)));
    const doneH = study.filter(x => x.done).reduce((h, x) => h + x.hours, 0);
    const planH = todo.reduce((h, x) => h + x.hours, 0) + (rp.lv ? study.filter(x => x.done && isDaily(x)).reduce((h, x) => h + x.hours, 0) : 0);
    const doneN = todo.filter(x => x.done).length;

    // 曜日の列は、週の画面と同じ場所に同じ形で出す。表示中の日をもう一度押すと、週の表示に戻る
    const head = days.map((x, k) =>
      `<button class="dh${k === col ? ' sel' : ''}${diff(t, x) === 0 ? ' today' : ''}" data-action="${k === col ? 'dayback' : 'dayjump'}" data-d="${ymd(x)}" aria-label="${mdw(x)}${levelOf(x) ? `（${LEVEL[levelOf(x)][0]}）` : ''}${k === col ? '。押すと週の表示に戻る' : ''}"${k === col ? ' aria-current="date"' : ''}>${dhBody(x, k !== col)}</button>`).join('');

    // 今日、勉強のコマ（25分）の最中だけ、そのコマと重なる予定だけ出し、前後の予定（同じひと続きの診断士のコマも）は隠す。
    // 休憩中や、そのコマを「終わった」にしたあとは隠さない
    const focus = isT ? timed.find(x => x.p.type === 'study' && !x.done && !offS(x) && nowMin >= x.a && nowMin < x.b) || null : null;
    const hideOthers = !!focus;
    const lay0 = timed.concat(extD.filter(x => x.a != null));
    const lay = hideOthers ? lay0.filter(x => x.a < focus.b && x.b > focus.a) : lay0;
    layoutLanes(lay);
    // 隠している間は、列の全体に斜線を1枚かぶせる。いまのコマだけ斜線の上に浮かせ、重なる予定は斜線の下に置く。時刻の横線は消し、今の線だけ残す
    const veil = hideOthers ? '<div class="focus-veil"></div>' : '';
    const hours = [];
    for (let h = MIN_H + 1; h < MAX_H; h++) hours.push(`<span class="hl num" style="top:${(h - MIN_H) * DAY_HPX}px">${h}:00</span>`);
    for (let m = MIN_H * 60 + 30; m < MAX_H * 60; m += 60) hours.push(`<span class="hl num q" style="top:${(m - MIN_H * 60) / 60 * DAY_HPX}px">${hm(m)}</span>`);
    const blocks = lay.map(x => {
      const top = (x.a - MIN_H * 60) / 60 * DAY_HPX, hgt = (x.b - x.a) / 60 * DAY_HPX, lw = 100 / x.lanes;
      const pos = `top:${top.toFixed(1)}px;height:${(hgt - 2).toFixed(1)}px;left:calc(${(x.lane * lw).toFixed(3)}% + 3px);width:calc(${lw.toFixed(3)}% - 7px)`;
      // 重なる予定がずっと前に始まっているときは、名前が画面の上に隠れないよう、文字だけ下げる
      const push = hideOthers && x !== focus ? (focus.a - 45 - x.a) / 60 * DAY_HPX : 0;
      return x.ext ? extHtml(x, push > 0 ? `${pos};padding-top:${push.toFixed(1)}px` : pos, 'day') : evHtml(x, pos, isT && nowMin >= x.a && nowMin < x.b, 'day');
    }).join('');
    const line = isT && nowMin >= MIN_H * 60 && nowMin <= MAX_H * 60
      ? `<div class="nowline" style="top:${((nowMin - MIN_H * 60) / 60 * DAY_HPX).toFixed(1)}px"></div>` : '';
    const dHere = ui.draft && ui.draft.day === ymd(d) ? ui.draft : null;
    const adEvs = extD.filter(x => x.a == null).map(x => extHtml(x, '', 'day')).join('');
    const draftAd = dHere && dHere.allDay && !adEvs.includes('data-action="draft"') ? draftHtml(dHere, 'day') : '', draftTm = dHere && !dHere.allDay && !blocks.includes('data-action="draft"') ? draftHtml(dHere, 'day') : '';

    // 右側：今のコマ
    let nowCard;
    const nowKoma = isT ? timed.find(x => x.p.type === 'study' && !offS(x) && nowMin >= x.a && nowMin < x.b) : null;
    const flow = rvFlowHtml(nowKoma);
    const mkGo = x => (x && mockBook(x) ? `<button class="btn small mk-go" data-action="mkopen" data-b="${mockBook(x)}">○△×を入れる</button>` : '');
    if (isT) {
      const live = timed.filter(x => !offS(x));
      const cur = live.filter(x => nowMin >= x.a && nowMin < x.b).sort((p, q) => (q.p.type === 'study') - (p.p.type === 'study'))[0];
      const next = live.filter(x => x.a > nowMin).sort((p, q) => p.a - q.a)[0];
      // 休憩中は、一つ前の勉強のコマをその場で「終わった」にできるようにする
      const prev = timed.filter(x => x.p.type === 'study' && x.b <= nowMin && !rp.no.has(`${x.key}|${x.uid}`)).sort((p, q) => q.b - p.b)[0];
      const prevBox = !prev ? '' : `<div class="prev">
          <div class="pk">前のコマ</div>
          <div class="pn"><span class="dot" style="background:${prev.c}"></span><span>${esc(evName(prev))}</span><span class="faint num">${hm(prev.a)}〜${hm(prev.b)}</span></div>
          ${prev.done ? '<div class="pill good">✓ 記録済み</div>'
            : `<button class="btn primary small" data-action="quickdone" data-u="${prev.uid}" data-d="${prev.key}">終わった（＋${fmtGain(prev.hours)}）</button>`}${mkGo(prev)}
        </div>`;
      if (cur) {
        const s0 = atMin(d, cur.a), e0 = atMin(d, cur.b);
        const btn = cur.p.type !== 'study' ? ''
          : cur.done ? '<div class="pill good">✓ 終わった</div>'
            : `<button class="btn primary small" data-action="quickdone" data-u="${cur.uid}" data-d="${cur.key}">終わった（＋${fmtGain(cur.hours)}）</button>`;
        nowCard = `<div class="tile side now-card w2" style="--c:${cur.c || 'var(--faint)'}">
          <div class="k"><span><span class="live"></span>${cur.p.type === 'lecture' ? '講義中' : 'いまのコマ'}</span><span class="clock num" data-clock>${clock()}</span></div>
          <div class="nm">${esc(evName(cur))}</div>
          <div class="big num"><small>残り</small><span data-cd="${e0}">${fmtLeft(e0 - Date.now())}</span></div>
          <div class="bar thin"><i data-left="${s0},${e0}" style="width:${Math.max(0, (e0 - Date.now()) / (e0 - s0) * 100).toFixed(1)}%"></i></div>
          <div class="s num">${hm(cur.a)}〜${hm(cur.b)}</div>${flow}${btn}${flow ? '' : mkGo(cur)}</div>`;
      } else if (next) {
        const s0 = atMin(d, next.a);
        // 「休憩中」と出すのは、勉強のコマとコマの間だけ。授業や予定の最中はその名前、それ以外は「次のコマ」
        const busy = extD.filter(x => x.a != null && nowMin >= x.a && nowMin < x.b && !/^(睡眠|休養|休み)/.test(x.e.title || '')).sort((p, q) => p.b - q.b)[0];
        const brk = !busy && prev && nowMin - prev.b <= 30 && next.a - prev.b <= 30;
        nowCard = `<div class="tile side now-card idle w2" style="--c:${next.c || 'var(--faint)'}">
          <div class="k"><span>${busy ? `<span class="num">〜${hm(busy.b)}</span> ${esc(busy.e.title)}` : brk ? '休憩中' : '次のコマ'}</span><span class="clock num" data-clock>${clock()}</span></div>
          ${busy || brk ? '<div class="pk" style="margin-top:6px">次のコマ</div>' : ''}
          <div class="nm" style="margin-top:0">${esc(evName(next))}</div>
          <div class="big num"><small>始まるまで</small><span data-cd="${s0}">${fmtLeft(s0 - Date.now())}</span></div>
          <div class="s num">${hm(next.a)}〜${hm(next.b)}</div>${prevBox}</div>`;
      } else {
        const rest0 = todo.filter(x => !x.done && x.hours > 0).length;   // 時間が過ぎただけで、まだ終わっていないコマ
        nowCard = `<div class="tile side now-card idle w2">
          <div class="k"><span>今日のコマ</span><span class="clock num" data-clock>${clock()}</span></div>
          <div class="nm">${rp.need ? '貯めたコマから選ぶ' : rp.lv === 'rest' || rp.lv === 'ultra' ? 'お休み' : rest0 ? `あと${rest0}コマ` : 'おしまい'}</div><div class="s">${rest0 && !rp.need ? '予定の時間は過ぎました。やったコマは、押せば記録できます' : rp.need ? `あと${rp.need}コマ。${READ_ONLY}` : todo.length ? `${doneN} / ${todo.length} コマ終わりました` : rp.skip.size ? '今日は勉強を休む日です' : '今日は勉強のコマがありません'}</div>${prevBox}</div>`;
      }
    } else {
      nowCard = planH || doneH ? '' : `<div class="tile side now-card idle w2"><div class="k"><span>この日のコマ</span></div><div class="nm">${rp.lv === 'rest' || rp.lv === 'ultra' ? 'お休み' : 'なし'}</div></div>`;   // コマがある日は、下の「この日の勉強」で足りる
    }

    // 右側：チャートの画面と同じタイルの並び。左のバーの中身（過ごし方・試験まで・累計・最低限）とメモも、押さずに見えるように出す
    const pw = powerHtml(d, rp), pwBig = !!pw && (!!rp.lv || pw.includes('slp-form'));   // 低電力・休養の日と、睡眠を入れるときは横いっぱい
    const left = diff(t, examD()), cumA = sumTo(actual, weekOf(t)), total = sumTo(target, N), goal = goalHtml();
    const half = [
      planH || doneH ? ['d-sum', `${ring(planH ? doneH / planH : 0)}<div><div class="k">${isT ? '今日' : 'この日'}の勉強</div><div class="v num">${fmtH(doneH)}<small>/${fmtH(planH)}h</small></div><div class="s">${doneN} / ${todo.length} コマ完了</div></div>`] : null,
      pw && !pwBig ? ['', pw] : null,
      ['d-exam', `<div><div class="k">試験まで</div><div class="v num">${left > 0 ? `${left}<small>日</small>` : left === 0 ? '今日' : '終了'}</div><div class="s">${mdw(examD())}${left > 0 ? ` · 始めてから${sinceP()}%` : ''}</div></div>`],
      ['d-cum', `${ring(total ? cumA / total : 0)}<div><div class="k">累計</div><div class="v num">${fmtH(cumA)}<small>/${fmtH(total)}h</small></div><div class="s">計画全体の${pct(cumA, total)}%</div></div>`],
    ].filter(Boolean);
    const pwTop = pwBig && (!flow || rp.lv);   // 問題を流している間は、睡眠の入力欄を下に回す
    const side = `${pwTop ? pw : ''}${nowCard}${pwBig && !pwTop ? pw : ''}
      ${half.map(([c, h], i) => { const w2 = i === half.length - 1 && half.length % 2 ? ' w2' : ''; return c ? `<section class="tile ${c}${w2}">${h}</section>` : h.replace('class="tile side slp', `class="tile side slp${w2}`); }).join('')}
      ${goal ? `<section class="tile side d-goal w2">${goal}</section>` : ''}
      <section class="tile side d-memo w2"><div class="k">${w === weekOf(t) ? '今週' : 'この週'}のメモ</div>${memoHtml(w)}</section>
      <figure class="tile side motto w2">
        <blockquote lang="fr">Allez en avant, et la foi vous viendra.</blockquote>
        <figcaption>前へ進め。確信は後からついてくる。<span>― ダランベール</span></figcaption>
      </figure>`;

    return `
      <div class="wk-area">
      <div class="wk-pin">${railHtml(w, weekOf(t))}<button class="gear" type="button" data-action="settings" aria-label="設定">${GEAR}</button></div>
      <div class="cal day" style="--hpx:${DAY_HPX}px">
        <div class="cal-sticky">
          <div class="cal-weekbar">
            <button class="navbtn" data-action="dayshift" data-v="-1" aria-label="前の日">${icon('back')}</button>
            <span class="num">${mdw(d)}</span>
            <button class="navbtn" data-action="dayshift" data-v="1" aria-label="次の日">${icon('fwd')}</button>
          </div>
          <div class="cal-row cal-head"><div class="gutter"></div>${head}</div>
          <div class="cal-row1 cal-allday"><div class="gutter">終日</div><div class="ad" data-col="0">${allday.map(x => evHtml(x, '', false, 'day')).join('')}${adEvs}${draftAd}</div></div>
        </div>
        <div class="dayview">
          <div class="day-main">
            <div class="cal-row1 cal-body" style="height:${(MAX_H - MIN_H) * DAY_HPX}px"><div class="gutter">${hours.join('')}</div><div class="col${isT ? ' today' : ''}${hideOthers ? ' focusing' : ''}" data-col="0">${veil}${blocks}${line}${draftTm}</div></div>
          </div>
          <aside class="day-side" aria-label="この日のまとめ">${side}</aside>
        </div>
      </div>
      </div>${selBar()}`;
  }

  // 今の時刻の線を、いまの時刻まで動かす（描き直さなくても進む）
  function moveNow() {
    const el = $view.querySelector('.cal-body .nowline');
    if (!el) return;
    const n = new Date(), y = (n.getHours() * 60 + n.getMinutes() - MIN_H * 60) / 60 * hpx;
    el.style.top = `${y.toFixed(1)}px`;
    $view.querySelectorAll('.now-in').forEach(i => i.style.setProperty('--y', `${(y - parseFloat(i.parentElement.style.top)).toFixed(1)}px`));
  }
  // 残り時間と時計を1秒ごとに進める（画面全体は描き直さない）
  setInterval(() => {
    if (!document.hidden && ui.tab === 'cal' && !drag) moveNow();
    if (document.hidden || ui.tab !== 'cal' || !ui.day) return;
    const now = Date.now();
    let expired = false;
    $view.querySelectorAll('[data-cd]').forEach(el => {
      const left = +el.dataset.cd - now;
      if (left <= 0) expired = true; else el.textContent = fmtLeft(left);
    });
    $view.querySelectorAll('[data-left]').forEach(el => {   // 残り時間の割合（だんだん減る）
      const [a, b] = el.dataset.left.split(',').map(Number);
      el.style.width = `${Math.min(100, Math.max(0, (b - now) / (b - a) * 100)).toFixed(2)}%`;
    });
    $view.querySelectorAll('[data-clock]').forEach(el => { el.textContent = clock(); });
    if (expired && !drag && !$dlg.open) render();   // コマが終わった／始まったら切り替える
  }, 1000);

  function backToWeek() {
    const d = parse(ui.day);
    ui.day = null;
    ui.calOffset = weekOf(d) - weekOf(today());
  }


  // ---------- Googleカレンダー連携（Apps Script 経由。アプリ → カレンダーの一方向） ----------
  // 今週・来週・表示中の週について、中身が前回送ったときから変わっていたら1週間分まるごと送る
  // Googleカレンダーの予定の色（番号は Google の決まり。8 グラファイトは「終わった」用）
  const GCAL_COLORS = [['9', 'ブルーベリー'], ['7', 'ピーコック'], ['10', 'バジル'], ['2', 'セージ'], ['3', 'ブドウ'], ['1', 'ラベンダー'], ['4', 'フラミンゴ'], ['11', 'トマト'], ['6', 'ミカン'], ['5', 'バナナ'], ['subject', '科目ごと']];
  const GCOLOR = { '財務・会計': '3', '経済学': '11', '企業経営理論': '9', '運営管理': '7', '経営情報システム': '10', '経営法務': '6', '中小企業経営・政策': '4' };
  const gcalOn = () => !!(S.settings.gcal.url && S.settings.gcal.token);
  const hashStr = str => { let h = 5381; for (let i = 0; i < str.length; i++) h = (h * 33 + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

  function gcalPayload(w) {
    const days = Array.from({ length: 7 }, (_, k) => addDays(weekStart(w), k));
    const lect = S.settings.gcal.lectures;
    const events = weekEvents(days)
      .filter(x => x.a != null && x.col >= 0 && x.col < 7 && (x.p.type === 'study' || (lect && x.p.type === 'lecture')))
      .map(x => {
        const study = x.p.type === 'study', rng = study && !x.u.mock ? evRange(x) : '';
        return {
          id: `${x.key}_${x.uid}`,
          title: study ? `${x.done ? '✓ ' : ''}${evName(x)}` : `${evName(x)}（講義）`,
          start: atMin(x.shown, x.a), end: atMin(x.shown, x.b),
          desc: [rng && `今週の範囲：${rng}`, `第${w}週・${W(w).phase}`, '診断士プランから自動で作成（アプリで動かすと、ここも動きます）'].filter(Boolean).join('\n'),
          color: !study ? '1' : x.done ? '8' : S.settings.gcal.color === 'subject' ? (GCOLOR[SUBJ[x.idxs[0]]] || '8') : S.settings.gcal.color,
        };
      });
    return { from: atMin(days[0], 0), to: atMin(addDays(days[6], 1), 0), events };
  }

  async function gcalPost(body) {
    let res;
    const data = JSON.stringify({ token: S.settings.gcal.token, ...body });
    try {
      // 画面を離れた直後でも届くように（keepalive は64KBまで）
      res = await fetch(S.settings.gcal.url, { method: 'POST', body: data, keepalive: document.hidden && new Blob([data]).size < 60000 });
    } catch (e) {
      // 届かない：URL違い、デプロイの「アクセスできるユーザー」が「全員」でない（大学アカウントなど）、圏外
      throw new Error('届きませんでした。URLと、デプロイの「アクセスできるユーザー：全員」を確認してください');
    }
    let j;
    try { j = await res.json(); } catch (e) { throw new Error('返事が読めません（URLを確認してください）'); }
    if (!j.ok) throw new Error(j.error || 'エラー');
    return j;
  }

  let gTimer = 0, gBusy = false, gAgain = false;
  function gcalSchedule() {
    if (!gcalOn()) return;
    clearTimeout(gTimer);
    gTimer = setTimeout(() => { gTimer = 0; gcalFlush(false); }, 1500);
  }
  // 反映する期間。2セメ（後期）は学年暦で授業が 2/3（水）まで → その週（月〜日）の終わりまで
  const SEM_END = '2027-02-03';
  // 送る期間（settings.gcal.span）：near＝今週と来週だけ、sem＝3月の終わりまで、all＝計画の最後まで
  const SPRING_END = '2027-03-31';   // 「3月の終わりまで」で送る最後の日（前は後期の授業の終わりまでだった）
  const PER_RUN = 60;                    // 1回に変える予定はこのくらいまで（Google の作成回数の制限を避ける。25分コマで1週40件ほど）。変わる数が少ない週は続けて送る
  let gMore = 0, gLeft = 0;

  function gcalWeeks() {
    const cur = weekOf(today()), span = S.settings.gcal.span || 'sem';
    const end = span === 'all' ? N : span === 'near' ? Math.min(N, cur + 1) : Math.max(Math.min(N, cur + 1), weekOf(parse(SPRING_END)));
    const ws = [];
    if (ui.tab === 'cal' && ui.calDays) ws.push(weekOf(ui.calDays[0]));   // 見ている週を先に
    for (let w = cur; w <= end; w++) if (!ws.includes(w)) ws.push(w);
    return ws;
  }

  async function gcalFlush(force) {
    if (!gcalOn() || !cloudReady) return;
    if (!force && Date.now() - cloudOkAt > 180000) { cloudPushSoon(); return; }   // しばらくつないでいない端末は、先に記録を合わせてから送る
    if (gBusy) { gAgain = true; return; }
    if (!navigator.onLine) { S.gsync.err = 'オフライン（つながったら送ります）'; updateSyncNote(); return; }
    gBusy = true;
    clearTimeout(gMore);
    if (force) S.gsync.hash = {};
    let sent = 0, n = 0;
    try {
      const todo = gcalWeeks().map(w => { const body = gcalPayload(w); return { w, body, h: hashStr(JSON.stringify(body)) }; })
        .filter(x => S.gsync.hash[x.w] !== x.h);
      for (const x of todo) {
        const j = await gcalPost(x.body);
        S.gsync.hash[x.w] = x.h; sent++;
        n += j.created == null ? x.body.events.length : j.created + j.updated + j.removed;
        gLeft = todo.length - sent; updateSyncNote();
        if (n >= PER_RUN || gAgain) break;   // 送っている間にコマを動かしたら、そちらを先に送る
      }
      gLeft = Math.max(0, todo.length - sent);
      S.gsync.err = '';
      if (sent || force) S.gsync.last = Date.now();
      if (gLeft) gMore = setTimeout(() => gcalFlush(false), 20000);   // 残りは少し間をあけて送る
    } catch (e) {
      S.gsync.err = String(e.message || e);
    }
    gBusy = false;
    persist(); updateSyncNote();
    if (gAgain) { gAgain = false; gcalSchedule(); }
  }
  function syncNoteText() {
    const g = S.gsync;
    if (g.xerr) return `カレンダーの予定：読めていません（${g.xerr}）`;
    if (g.cerr) return `記録の保管：うまくいっていません（${g.cerr}）`;
    if (g.err) return `Googleカレンダー：送れていません（${g.err}）`;
    if (gLeft) return `Googleカレンダー：反映しています（あと${gLeft}週）`;
    if (!g.last) return 'Googleカレンダー：まだ送っていません';
    const t = new Date(g.last);
    return `Googleカレンダー：${diff(parse(ymd(t)), today()) === 0 ? '' : `${md(t)} `}${hm(t.getHours() * 60 + t.getMinutes())} に反映`;
  }
  function updateSyncNote() {
    document.querySelectorAll('[data-gsync]').forEach(el => { el.textContent = syncNoteText(); el.classList.toggle('warn', !!(S.gsync.err || S.gsync.cerr || S.gsync.xerr)); });
  }

  // ---------- 記録のネット保管（同じ Apps Script に保存。スマホとPCで共有、端末のデータが消えても戻せる） ----------
  // 送る前に必ず読み、この端末で変えた分だけを足す。合言葉と送信状況は端末ごとなので送らない
  let cloudReady = !gcalOn(), cTimer = 0, cBusy = null, cAgain = false;
  function applyCloud(data, updatedAt) {
    const keep = { gcal: S.settings.gcal, gsync: S.gsync };
    S = normalize({ ...data, settings: { ...(data.settings || {}), gcal: keep.gcal }, gsync: keep.gsync, updatedAt });
    persist(); renderFree();
  }
  let freeTimer = 0;
  function renderFree() {   // 何かをつかんでいる間は待ってから描き直す
    clearTimeout(freeTimer);
    if (drag || rz || mk || mv) freeTimer = setTimeout(renderFree, 200); else render();
  }
  function mergeLocal(base, mine) {
    const out = JSON.parse(JSON.stringify(base));
    out.checks = out.checks || {}; out.moves = out.moves || {}; out.weeks = out.weeks || {};
    Object.entries(mine.checks || {}).forEach(([d, c]) => {
      Object.entries(c || {}).forEach(([k, v]) => { if (v) (out.checks[d] = out.checks[d] || {})[k] = v; });
    });
    Object.entries(mine.moves || {}).forEach(([k, v]) => { if (!(k in out.moves)) out.moves[k] = v; });
    out.settings = out.settings || {};
    Object.entries(mine.settings || {}).forEach(([k, v]) => { if (k.startsWith('rv_') && !out.settings[k]) out.settings[k] = v; });
    Object.entries(mine.weeks || {}).forEach(([w, v]) => { out.weeks[w] = { ...(v || {}), ...(out.weeks[w] || {}) }; });
    return out;
  }
  // 前に合わせたときの記録（この端末に取っておく）。ここから変えた分だけを足すので、古い端末が全体を上書きしない
  const BASE_KEY = 'shindanshi-plan:base';
  let base = null;
  try { base = JSON.parse(localStorage.getItem(BASE_KEY)); } catch (e) { base = null; }
  function setBase(data, at) {
    base = data ? { at, data: JSON.parse(JSON.stringify(data)) } : null;
    try { if (base) localStorage.setItem(BASE_KEY, JSON.stringify(base)); else localStorage.removeItem(BASE_KEY); } catch (e) { /* 入らなければ、次は「終わった」だけ足す */ }
  }
  // 比べられる形にそろえる（並び順のちがいは無視する）
  const canon = d => { const { gsync, updatedAt, ...r } = normalize(d); return JSON.parse(JSON.stringify({ ...r, settings: { ...r.settings, gcal: undefined } })); };
  const sorted = v => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v);
  const same = (p, q) => JSON.stringify(sorted(p)) === JSON.stringify(sorted(q));
  // b：前に合わせた記録、m：この端末、t：保管してある記録。この端末で変えたものだけを t に重ねる
  function mergeMap(b = {}, m = {}, t = {}, keepMine) {
    const out = { ...t };
    new Set([...Object.keys(b), ...Object.keys(m)]).forEach(k => {
      if (same(m[k], b[k]) || (keepMine && !keepMine(k, m[k], !same(t[k], b[k])))) return;
      if (m[k] === undefined) delete out[k]; else out[k] = m[k];
    });
    return out;
  }
  function mergeDeep(b = {}, m = {}, t = {}) {
    const out = {};
    new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(t)]).forEach(k => {
      const r = mergeMap(b[k], m[k], t[k]);
      if (Object.keys(r).length || t[k]) out[k] = r;
    });
    return out;
  }
  function merge3(b, m, t) {
    const checks = mergeDeep(b.checks, m.checks, t.checks);
    // 自動の片づけ（stock）は、ほかの端末で動かしたコマや、終わったコマには重ねない
    const moves = mergeMap(b.moves, m.moves, t.moves, (k, v, changed) => {
      if (!v || !v.stock) return true;
      const i = k.indexOf('|');
      return !changed && !(checks[k.slice(0, i)] || {})[k.slice(i + 1)];
    });
    return { ...t, checks, moves, weeks: mergeDeep(b.weeks, m.weeks, t.weeks), ov: mergeDeep(b.ov, m.ov, t.ov),
      settings: mergeMap(b.settings, m.settings, t.settings), swept: Math.max(m.swept || 0, t.swept || 0), purged: m.purged > t.purged ? m.purged : t.purged };
  }
  // 保管してある記録を読み、この端末で変えた分を足し、違いがあれば送る
  async function cloudMerge() {
    const j = await gcalPost({ op: 'load' });
    const mine = canon(S);
    let next = mine, t = null;
    if (j.data) {
      t = canon(j.data);
      if (base) next = j.updatedAt === base.at ? mine : same(mine, base.data) ? t : merge3(base.data, mine, t);
      else {
        // この版で初めて合わせるとき。前につないだあと、ほかの端末が変えていなければこの端末のまま。変えていれば保管してある記録に「終わった」だけ足す
        if (!S.gsync.clast || j.updatedAt > S.gsync.clast) next = canon(mergeLocal(t, S.gsync.clast ? { checks: mine.checks } : mine));
        S.gsync.hash = {};
      }
      setBase(t, j.updatedAt);
    }
    if (!same(next, mine)) { applyCloud(next, j.updatedAt); toast('ほかの端末の記録に合わせました'); }
    if (!t || !same(next, t)) {
      const at = Math.max(Date.now(), (j.updatedAt || 0) + 1);
      const r = await gcalPost({ op: 'save', updatedAt: at, data: next });
      if (r.stale) cAgain = true;   // 送る間にほかの端末が保管した。もう一度読んで足す
      else { setBase(next, at); S.updatedAt = Math.max(S.updatedAt || 0, at); }
    }
    cloudOkAt = Date.now();
  }
  async function cloudSync() {
    if (!navigator.onLine) return false;
    if (cBusy) { cAgain = true; return cBusy; }
    cBusy = cloudMerge().then(() => { S.gsync.cerr = ''; S.gsync.clast = Date.now(); return true; })
      .catch(e => { S.gsync.cerr = String(e.message || e); return false; });
    const ok = await cBusy;
    cBusy = null;
    persist(); updateSyncNote();
    if (ok) { cloudReady = true; gcalSchedule(); }   // 読めていないうちは、カレンダーへの送信も止めておく（古い記録で上書きしないため）
    if (cAgain) { cAgain = false; if (ok) cloudPushSoon(); }
    return ok;
  }
  async function cloudLoad() {
    if (!gcalOn()) { cloudReady = true; return; }
    const ok = await cloudSync();
    if (ok && !$dlg.open) renderFree();   // 片づけと、自分のカレンダーの予定の読み込み
    gcalSchedule();
  }
  function cloudPushSoon() {
    if (!gcalOn() || !cloudReady) return;
    clearTimeout(cTimer);
    cTimer = setTimeout(cloudSync, 2000);
  }
  addEventListener('online', () => { cloudLoad(); });
  // アプリに戻ってきたら（別の窓やアプリから切り替えたときも）、記録もカレンダーの予定もすぐ読み直す
  let wakeAt = Date.now();
  function wake() {
    if (document.hidden || !gcalOn() || Date.now() - wakeAt < 10000) return;
    wakeAt = Date.now();
    if (ui.tab === 'cal' && ui.calDays) extEnsure(weekDaysOf(ui.calDays[0]), 10000);
    cloudLoad();
  }
  addEventListener('focus', wake);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { wake(); return; }
    if (gTimer && !gBusy) { clearTimeout(gTimer); gTimer = 0; gcalFlush(false); }   // 動かしてすぐ離れたときは、待たずに送る
  });


  // ---------- 自分のカレンダーの予定（Apps Script 経由で読むだけ） ----------
  // 1週間（月〜日）ごとに読んで、この端末に少しだけ取っておく。2分たったら読み直す
  const EXT_KEY = 'shindanshi-plan:ext';
  let extCache = {};
  // 祝日カレンダーの説明文（「祭日を非表示にするには…」など）は出さない
  const noHolNote = evs => { evs.forEach(e => { if (/祝日|holiday/i.test(e.cal || '')) e.desc = ''; }); return evs; };
  try { extCache = JSON.parse(localStorage.getItem(EXT_KEY)) || {}; Object.values(extCache).forEach(c => noHolNote(c.events || [])); } catch (e) { extCache = {}; }
  const extOn = () => gcalOn() && (S.settings.gcal.read || []).length > 0;
  const showEv = x => !(x.p.type === 'lecture' && extOn() && S.settings.gcal.hideLect);   // 講義はカレンダー側の予定で見る
  const extBusy = new Set();
  // 読みに行っている間は、画面の上に「読み込み中」を出す（Apps Script は起きるまで数秒〜十数秒かかる）
  const $extLoad = document.createElement('div');
  $extLoad.className = 'ext-load'; $extLoad.hidden = true; $extLoad.setAttribute('role', 'status');
  $extLoad.innerHTML = '<i></i>カレンダーの予定を読み込み中…';
  document.body.appendChild($extLoad);
  const extLoadShow = () => { $extLoad.hidden = ![...extBusy].some(k => !extCache[k]); };   // 前に読んだ分が出ているときは、だまって読み直す
  // 予定をつかんでいる・直している間は、読んだ内容に入れ替えない（何番目の予定かで覚えているので、別の予定を書き換えてしまう）
  const extHold = () => !!(drag || rz || mk || mv || $dlg.open || sheetOpen());
  let extOpN = 0, extGen = 0;   // 書き換えの最中の数と、書き換えた回数。書き換える前に読み始めた内容は使わない
  const msHm = ms => { const d = new Date(ms); return hm(d.getHours() * 60 + d.getMinutes()); };

  function extEnsure(days, ttl = 2 * 60000) {
    if (!extOn()) return;   // 読むだけなので、記録の読み込みを待たなくてよい
    const key = ymd(days[0]), c = extCache[key];
    const sel = S.settings.gcal.read.map(x => x.id).join(',');
    if (c && c.sel === sel && c.labels && Date.now() - c.at < ttl) return;   // 色の名前を持っていない古い分はすぐ読み直す
    if (extBusy.has(key) || !navigator.onLine || (c && (extOpN || extHold()))) return;
    const gen = extGen;
    let again = false;
    extBusy.add(key); extLoadShow();
    gcalPost({ op: 'read', ids: S.settings.gcal.read.map(x => x.id), from: atMin(days[0], 0), to: atMin(addDays(days[6], 1), 0) })
      .then(j => {
        if (gen !== extGen || extOpN) { again = true; return; }
        if (extCache[key] && extHold()) return;   // 終わったあとの描き直しで、もう一度読む
        const before = c && c.sel === sel ? JSON.stringify(c.events) : '';
        extCache[key] = { at: Date.now(), sel, events: noHolNote(j.events || []), labels: j.labels || {} };
        // 取っておくのは6週分まで。読んだのが古い週から捨てる（今読んだ週は捨てない）
        const old = Object.keys(extCache).filter(k => k !== key).sort((p, q) => extCache[p].at - extCache[q].at);
        while (old.length > 5) delete extCache[old.shift()];
        try { localStorage.setItem(EXT_KEY, JSON.stringify(extCache)); } catch (e) { /* 入らなければ取っておかないだけ */ }
        if (before !== JSON.stringify(extCache[key].events) && !drag && !$dlg.open) render();
      })
      .then(() => { if (S.gsync.xerr) { S.gsync.xerr = ''; persist(); updateSyncNote(); } })
      .catch(e => {   // 読めないときは前回の分を出しておき、理由を表示する
        S.gsync.xerr = String(e.message || e); persist(); updateSyncNote();
      })
      .finally(() => { extBusy.delete(key); extLoadShow(); if (again) extEnsure(days, 0); });
  }

  // 「睡眠」「睡眠（7:00起床）」という予定は、アプリには出さない（本人の希望。Googleカレンダーには残る）
  const SLEEP_EV = /^睡眠\s*([（(].*)?$/;
  // 表示用に、日ごと・時刻（分）に切り分ける。6時より前に終わる予定などは出さない
  function extEvents(days) {
    if (!extOn()) return [];
    const key = ymd(days[0]), c = extCache[key];
    if (!c) return [];
    const out = [];
    c.events.forEach((e, n) => days.forEach((d, k) => {
      if (e._gone || SLEEP_EV.test(e.title || '')) return;
      const d0 = atMin(d, 0), d1 = atMin(addDays(d, 1), 0);
      if (e.end <= d0 || e.start >= d1) return;
      if (e.allDay) { out.push({ ext: true, e, key, n, col: k, a: null, b: null }); return; }
      const a = Math.max(MIN_H * 60, Math.round((Math.max(e.start, d0) - d0) / 60000));
      let b = Math.min(MAX_H * 60, Math.round((Math.min(e.end, d1) - d0) / 60000));
      if (b <= MIN_H * 60 || a >= MAX_H * 60) return;
      if (b - a < 15) b = a + 15;
      out.push({ ext: true, e, key, n, col: k, a, b });
    }));
    return out;
  }

  // Googleカレンダーの予定の色（番号 → 色）。番号がなければカレンダーの色
  const GCAL_HEX = { 1: '#7986cb', 2: '#33b679', 3: '#8e24aa', 4: '#e67c73', 5: '#f6bf26', 6: '#f4511e', 7: '#039be5', 8: '#616161', 9: '#3f51b5', 10: '#0b8043', 11: '#d50000' };
  // カレンダーに決めてある色の名前（ラベル）。いちばん新しく読んだ週のものを使う
  const labelsOf = cid => {
    let best = null;
    Object.values(extCache).forEach(c => { if (c.labels && c.labels[cid] && (!best || c.at > best.at)) best = c; });
    return best ? best.labels[cid] : [];
  };
  const labelOf = e => (e.label && labelsOf(e.cid).find(l => l.id === e.label)) || null;
  const extColor = e => {
    const l = labelOf(e);
    if (l && /^#[0-9a-f]{6}$/i.test(l.color)) return l.color;
    return GCAL_HEX[e.color] || (/^#[0-9a-f]{6}$/i.test(e.ccol || '') ? e.ccol : '');
  };
  // 下の端を引っぱって長さを変えられる予定：時間つきで、同じ日のうちに終わるもの
  const resizable = x => x.a != null && canWrite(x.e) && !x.e.allDay && new Date(x.e.start).toDateString() === new Date(x.e.end - 1).toDateString();
  const DRAFT = '.ev.ed';   // 吹き出しが指す予定（書いている途中の新しい予定と、直している予定）
  const RZ_DRAFT = '<i class="rz up" data-rz="draft" data-edge="top"></i><i class="rz" data-rz="draft"></i>';
  // 予定の位置と高さ（週と1日の画面の、ふつうの予定と同じ決め方）
  function draftBox(d, mode) {
    const ph = mode === 'day' ? DAY_HPX : HOUR_PX, a = Math.max(MIN_H * 60, d.a), hgt = (d.b - a) / 60 * ph;
    return `top:${((a - MIN_H * 60) / 60 * ph).toFixed(1)}px;height:${(mode === 'day' ? Math.max(12, hgt - 2) : Math.max(12, hgt - 1.5)).toFixed(1)}px`;
  }
  // 週の表示の短い予定は、勉強のコマと同じように名前を1行で出す（30分まで）
  const shortCls = (len, mode) => (mode === 'day' || len > 30 ? '' : len <= 15 ? 'tiny' : 'short');
  function extHtml(x, style, mode) {
    const col = extColor(x.e);
    if (col) style = `${style};--c:${col}`;
    const e = x.e, when = e.allDay ? '終日' : `${msHm(e.start)}〜${msHm(e.end)}`;
    const shown = ymd(addDays(parse(x.key), x.col));
    const move = canWrite(e) ? `data-movable="1" data-ext="1" data-day="${shown}" data-a="${x.a ?? ''}" data-dur="${x.a == null ? 0 : x.b - x.a}" data-allday="${x.a == null ? 1 : 0}"` : '';
    const d = ui.draft, editing = d && d.mode === 'edit' && d.key === x.key && d.n === x.n;
    const stay = editing && d.day === d.orig.day && d.allDay === d.orig.allDay;   // 日は変えていない：この予定そのものを、形はそのままで色だけ濃くする
    const ed = stay && d.day === shown;
    if (ed) {
      if (x.a != null && (d.a !== d.orig.a || d.b !== d.orig.b)) style = style.replace(/top:[^;]+;height:[^;]+/, draftBox(d, mode));
      const c = draftColor(d);
      style = `${style};--c:${c};--tx:${inkOn(c)}`;
    }
    const sc = x.a == null ? '' : shortCls(ed ? d.b - d.a : x.b - x.a, mode);
    return `<button class="ev ext${col ? ' tint' : ''}${sc && ` ${sc}`}${ed ? ' ed' : editing && !stay ? ' editing' : ''}" style="${style}" ${ed ? `data-action="draft" data-day="${d.day}" data-ad="${d.allDay ? 1 : 0}"` : 'data-action="ext"'} data-k="${x.key}" data-n="${x.n}" ${ed ? '' : move} aria-label="${esc(`${e.title} ${when}（${e.cal}）`)}">
      ${mode === 'day' && !e.allDay ? `<i class="tm num">${ed ? hmLabel(d.a, d.b) : when}</i>` : ''}<b>${esc(ed ? d.title || '（タイトルなし）' : e.title)}</b>${mode === 'day' && (e.loc || e.desc) ? `<span>${esc(e.loc || e.desc)}</span>` : ''}${ed && x.a != null ? RZ_DRAFT : resizable(x) && !editing ? '<i class="rz up" data-rz="ext" data-edge="top"></i><i class="rz" data-rz="ext"></i>' : ''}</button>`;
  }

  // ---------- 自分のカレンダーの予定を書き換える（動かす・名前・削除・追加） ----------
  const hhmm = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  const toMin = str => { const [h, m] = String(str).split(':').map(Number); return h * 60 + m; };
  const monday = d => addDays(d, -((d.getDay() + 6) % 7));

  // 先に画面を変えてから送り、終わったら Google カレンダーから読み直して合わせる
  // 入れたばかりの予定（body.add）は、Google から番号（eid）が返るまで数秒かかる。その間に直したり動かしたりしたら、番号が返ってから続けて送る（body.of）
  const pend = new WeakMap();
  const canWrite = e => !!e.eid || pend.has(e);
  let extQ = Promise.resolve();   // 続けて動かしたとき、前の分が終わってから次を送る（同時に送ると、前の場所に戻ることがある）
  async function extOps(ops, optimistic, okMsg) {
    extOpN++; extGen++;
    const done = [], prev = extQ;
    let free;
    extQ = new Promise(res => { free = res; });
    ops.forEach(b => { if (b.add) pend.set(b.add, new Promise(res => done.push(res))); });
    if (optimistic) { optimistic(); render(); }
    await Promise.race([prev, new Promise(res => { setTimeout(res, 45000); })]);   // 返事が来ないままのときは、待つのをやめて送る
    try {
      for (const { add, of, ...body } of ops) {
        if (of && !of.eid) await pend.get(of);
        if (of) body.eid = of.eid;
        if (of && !body.eid) throw new Error('予定がまだ入っていません');
        const j = await gcalPost(body);
        if (add) { add.eid = j.eid; done.shift()(); }
      }
      if (okMsg) toast(okMsg);
    } catch (e) {
      toast(`うまくいきませんでした：${e.message || e}`);
    }
    done.forEach(res => res());
    free();
    extOpN--; extGen++;
    Object.values(extCache).forEach(c => { c.at = 0; });
    try { localStorage.setItem(EXT_KEY, JSON.stringify(extCache)); } catch (e) { /* 入らなければ取っておかないだけ */ }   // 読み直す前にアプリを開き直しても、入れた予定が消えて見えないように
    if (!$dlg.open) renderFree();
  }

  function openExt(key, n) {
    const e = ((extCache[key] || {}).events || [])[n];
    if (!e) return;
    if (canWrite(e)) { openEdit(key, n); return; }
    extCache[key].at = 0; extEnsure(weekDaysOf(parse(key)));   // 番号のない予定（送れなかったものなど）は、読み直す
  }

  // ---------- 予定を入れる・直す画面（予定の横に出す吹き出し） ----------
  // カレンダーには「下書き」のブロックを出し、時間や色を変えるとその場で動く。
  // 吹き出しを開いたまま空いているところをタップすると、下書きがそこへ動く。下の端を引っぱると長さが変わる
  const $sheet = document.createElement('dialog');
  $sheet.className = 'evsheet';
  $sheet.setAttribute('aria-label', '予定');
  document.body.appendChild($sheet);
  // dialog は透明な入れ物にして、中に「本体（枠線・背景・スクロール）」と「矢印」を兄弟として並べる。
  // 矢印が本体の枠線の上に重なって、つながって見える（Safari は dialog 自身の枠線の上に子を描かないことがあるため）
  const $panel = document.createElement('div');
  $panel.className = 'es-panel';
  $sheet.appendChild($panel);
  const $scroll = document.createElement('div');
  $scroll.className = 'es-scroll';
  $panel.appendChild($scroll);
  // 矢印は SVG で描く。本体の枠線の中心線に根元をそろえ、枠線と同じ太さ・色の線で描くので、継ぎ目なく1本につながる。
  // 上向きの形を1つだけ作り、出る辺に合わせて回す
  const AR_B = 12, AR_L = 11;   // 根元の半分の幅、先までの長さ
  const $arrow = document.createElement('i');
  $arrow.className = 'es-pointer'; $arrow.hidden = true; $arrow.setAttribute('aria-hidden', 'true');
  $arrow.innerHTML = `<svg viewBox="-20 -20 40 40" width="40" height="40">
    <path class="ar-fill" d="M${-AR_B} 4 L${-AR_B} 0 L0 ${-AR_L} L${AR_B} 0 L${AR_B} 4 Z"/>
    <path class="ar-line" d="M${-AR_B - 6} 0 L${-AR_B} 0 L0 ${-AR_L} L${AR_B} 0 L${AR_B + 6} 0"/></svg>`;
  $sheet.appendChild($arrow);
  // 入れ物は本体のまわりに透明な余白を持つ（矢印が入れ物の外にはみ出さないように。はみ出しを切るブラウザがあるため）
  const SHEET_PAD = 16;
  // 矢印を、画面上の点 (ax, ay) に置く（入れ物の左上からの位置に直す）
  const setArrow = (side, ax, ay, left, top) => {
    // 根元は枠線の真ん中の線に置く（外側の縁から枠線の太さの半分だけ内側）
    const h = ($panel.clientLeft || 1) / 2;
    const dx = side === 'right' ? h : side === 'left' ? -h : 0, dy = side === 'below' ? h : side === 'above' ? -h : 0;
    $sheet.dataset.side = side; $arrow.dataset.side = side;
    $arrow.style.left = `${ax - left + SHEET_PAD + dx}px`; $arrow.style.top = `${ay - top + SHEET_PAD + dy}px`;
  };
  const sheetOpen = () => $sheet.open;
  const DUR_CHIPS = [[POMO, '25分'], [50, '50分'], [60, '1時間'], [80, '80分'], [90, '1.5時間']];
  // くり返しの選択肢（その日の曜日・日付に合わせて書く）
  const repeatOpts = day => [['daily', '毎日'], ['weekly', '毎週'], ['biweekly', '2週間ごと'], ['weekdays', '平日'], ['monthly', `毎月${day.getDate()}日`], ['yearly', '毎年']];
  const byWeekday = d => d.repeat === 'weekly' || d.repeat === 'biweekly';
  const WD_ORDER = [1, 2, 3, 4, 5, 6, 0];
  // くり返しの最初の日（選んだ曜日ごとに1つ）。曜日で決めないくり返しは、その日だけ
  const repeatStarts = d => {
    const day = parse(d.day);
    if (!byWeekday(d) || !(d.rdays || []).length) return [day];
    return Array.from({ length: 7 }, (_, i) => addDays(day, i)).filter(x => d.rdays.includes(x.getDay()));
  };
  const repeatName = d => (!d.repeat ? '' : repeatOpts(parse(d.day)).find(([v]) => v === d.repeat)[1] + (byWeekday(d) ? ` ${WD_ORDER.filter(x => (d.rdays || []).includes(x)).map(x => DAYS[x]).join('・')}曜` : ''));

  const ICON = {
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    fwd: '<path d="M9.5 5.5 16 12l-6.5 6.5"/>',
    stock: '<path d="M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/>',
    clock: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8.5"/>',
    cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    color: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.8-.8 1.8-1.7 0-1.4-1.2-1.6-1.2-2.9 0-1 .8-1.6 1.9-1.6h2.2c2.3 0 3.8-1.6 3.8-3.6C20.5 6.8 16.7 3.5 12 3.5Z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.5" cy="7.6" r="1"/><circle cx="14.8" cy="7.6" r="1"/>',
    pin: '<path d="M12 21s6.5-5.6 6.5-11a6.5 6.5 0 1 0-13 0c0 5.4 6.5 11 6.5 11Z"/><circle cx="12" cy="10" r="2.3"/>',
    note: '<path d="M5 6.5h14M5 11.5h14M5 16.5h9"/>',
    repeat: '<path d="M17 3.5l3 3-3 3"/><path d="M4 11.5v-1a4 4 0 0 1 4-4h12"/><path d="M7 20.5l-3-3 3-3"/><path d="M20 12.5v1a4 4 0 0 1-4 4H4"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    days: '<rect x="3.5" y="7" width="13.5" height="13.5" rx="2.5"/><path d="M7.5 3.5H18A2.5 2.5 0 0 1 20.5 6v10.5M10.2 10.8v6M7.2 13.8h6"/>',
  };
  const icon = n => `<svg class="es-ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const calColor = cid => {
    for (const c of Object.values(extCache)) for (const e of c.events || []) if (e.cid === cid && /^#[0-9a-f]{6}$/i.test(e.ccol || '')) return e.ccol;
    return '';
  };
  const draftColor = d => {
    const l = d.label && labelsOf(d.cid).find(x => x.id === d.label);
    return (l && l.color) || GCAL_HEX[d.color] || calColor(d.cid) || 'var(--accent)';
  };
  const hmLabel = (a, b) => `${hm(a)}〜${hm(b)}`;
  // 色の上に乗せる文字の色（明るい色には黒、暗い色には白）
  const inkOn = c => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '');
    if (!m) return '#fff';
    const [r, g, b] = m.slice(1).map(h => parseInt(h, 16) / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#1b1f24' : '#fff';
  };
  const nextHalf = () => { const n = new Date(); return Math.ceil((n.getHours() * 60 + n.getMinutes() + 1) / 30) * 30; };
  const clampDay = (a, b) => {   // 1日の中におさめる（time 入力は 24:00 を持てないので 23:55 まで）
    const len = Math.max(15, b - a);
    a = Math.max(0, Math.min(24 * 60 - 20, a));
    return [a, Math.min(24 * 60 - 5, a + len)];
  };

  // 今までの予定から、よく使う名前を候補にする（色・カレンダー・いつもの時間もいっしょに）
  function pastTitles() {
    const by = new Map();
    Object.values(extCache).forEach(c => (c.events || []).forEach(e => {
      const t = String(e.title || '').trim();
      if (!t || e._gone || SLEEP_EV.test(t) || /祝日|holiday/i.test(e.cal || '')) return;
      const s = by.get(t) || { title: t, n: 0, durs: {}, at: {}, last: 0 };
      s.n++;
      if (!e.allDay) {
        const len = Math.round((e.end - e.start) / 60000), d0 = new Date(e.start), a = d0.getHours() * 60 + d0.getMinutes();
        s.durs[len] = (s.durs[len] || 0) + 1; s.at[a] = (s.at[a] || 0) + 1;
      }
      if (e.start > s.last) Object.assign(s, { last: e.start, cid: e.cid, label: e.label || '', color: e.color || '', allDay: e.allDay });
      by.set(t, s);
    }));
    return [...by.values()];
  }
  function suggestions(q) {
    const k = q.trim(), top = o => { const x = Object.entries(o).sort((p, q2) => q2[1] - p[1])[0]; return x ? +x[0] : null; };
    let list = pastTitles();
    if (k) list = list.filter(s => s.title !== k && s.title.toLowerCase().includes(k.toLowerCase()));
    list.sort((p, q2) => q2.n - p.n || q2.last - p.last);
    return list.slice(0, k ? 4 : 5).map(s => ({ ...s, dur: top(s.durs) || 60, usual: top(s.at) }));
  }
  function colorRow(d) {
    const ls = labelsOf(d.cid);
    if (ls.length) {
      const named = ls.filter(l => l.name), plain = ls.filter(l => !l.name);
      const cur = d.label || '';
      const chip = l => `<button type="button" class="es-chip${cur === l.id ? ' on' : ''}" data-es="label" data-v="${esc(l.id)}" style="--c:${esc(l.color)}"><i></i>${esc(l.name)}</button>`;
      const dot = l => `<button type="button" class="es-dot${cur === l.id ? ' on' : ''}" data-es="label" data-v="${esc(l.id)}" style="--c:${esc(l.color)}" aria-label="${esc(l.color)}"></button>`;
      // 名前のない色は選ばせない（すでにその色の予定だけ、今の色として丸を1つ出す）
      const curPlain = plain.find(l => l.id === cur);
      return `<div class="es-chips">${curPlain ? dot(curPlain) : ''}${named.map(chip).join('')}</div>`;
    }
    const cur = d.color || '';
    return `<div class="es-dots">${!cur ? `<button type="button" class="es-dot on" style="--c:${calColor(d.cid) || 'var(--border)'}" aria-label="カレンダーの色"></button>` : ''}${GCAL_COLORS.filter(([v]) => GCAL_HEX[v]).map(([v, nm]) => `<button type="button" class="es-dot${cur === v ? ' on' : ''}" data-es="color" data-v="${v}" style="--c:${GCAL_HEX[v]}" aria-label="${nm}"></button>`).join('')}</div>`;
  }

  const suggHtml = d => {
    const l = d.mode === 'edit' || d.picked ? [] : suggestions(d.title || '');
    return !l.length ? '' : `<span class="es-cap">${(d.title || '').trim() ? '前の予定から' : 'よく使う'}</span><div class="es-chips">${l.map(s => `<button type="button" class="es-chip sugg" data-es="sugg" data-v="${esc(s.title)}" style="--c:${esc(draftColor(s))}"><i></i><span>${esc(s.title)}</span></button>`).join('')}</div>`;
  };
  // ほかの日にも同じ予定を入れる：小さいカレンダーで日を選ぶ
  function daysHtml(d) {
    const m0 = parse(`${d.mon || d.day.slice(0, 7)}-01`), first = addDays(m0, -((m0.getDay() + 6) % 7));
    const n = Math.ceil((((m0.getDay() + 6) % 7) + new Date(m0.getFullYear(), m0.getMonth() + 1, 0).getDate()) / 7) * 7;
    const cells = Array.from({ length: n }, (_, i) => addDays(first, i)).map(x => {
      const k = ymd(x), main = k === d.day, on = d.more.includes(k);
      return `<button type="button" data-es="${main ? '' : 'day'}" data-v="${k}" class="${main ? 'main' : on ? 'on' : ''}${x.getMonth() !== m0.getMonth() ? ' out' : ''}${diff(today(), x) === 0 ? ' now' : ''}" aria-pressed="${main || on}" aria-label="${mdw(x)}" ${main ? 'disabled' : ''}>${x.getDate()}</button>`;
    }).join('');
    return `<div class="es-days"><div class="es-mon"><button type="button" data-es="mon" data-v="-1" aria-label="前の月">‹</button><b class="num">${m0.getMonth() + 1}月</b><button type="button" data-es="mon" data-v="1" aria-label="次の月">›</button></div>
      <div class="es-grid num">${WD_ORDER.map(x => `<i>${DAYS[x]}</i>`).join('')}${cells}</div></div>`;
  }
  const shortCal = n => String(n || '').replace(/^[^@]+@(.+)$/, (m, h) => `${h}（${m.split('@')[0]}）`);
  const saveLabel = d => (d.more.length ? (d.mode === 'edit' ? `保存（ほか${d.more.length}日にも）` : `${d.more.length + 1}日分を保存`) : '保存');

  // 名前の欄より下（書いている途中でも、ここだけ描き直せる）
  function restHtml() {
    const d = ui.draft, cals = (S.settings.gcal.read || []).filter(c => !/祝日|holiday/i.test(c.name));
    const day = parse(d.day), edit = d.mode === 'edit', op = d.open, len = d.b - d.a;
    const more = [
      !edit && !op.rep && !op.days && ['rep', 'repeat', 'くり返し'],
      !op.rep && !op.days && ['days', 'days', edit ? 'ほかの日にもコピー' : 'ほかの日にも'],
      !op.loc && ['loc', 'pin', '場所'], !op.desc && ['desc', 'note', 'メモ'],
    ].filter(Boolean);
    const xBtn = (k, t) => `<button type="button" class="es-x" data-es="fold" data-v="${k}" aria-label="${t}">${icon('close')}</button>`;
    return `
        <div class="es-sec es-kind">${colorRow(d)}</div>
        <div class="es-sec">
          <div class="es-row es-when">
            <label class="es-date"><span>${mdw(day)}</span><input type="date" data-es="date" value="${d.day}" aria-label="日付"></label>
            <span class="es-times"><input type="time" step="600" data-es="start" value="${hhmm(d.a)}" aria-label="開始"><span class="es-arrow">→</span><input type="time" step="600" data-es="end" value="${hhmm(d.b)}" aria-label="終了"></span>
            <label class="es-allday"><span class="es-lbl">終日</span>
              <span class="es-switch"><input type="checkbox" role="switch" aria-checked="${d.allDay}" aria-label="終日" data-es="allday" ${d.allDay ? 'checked' : ''}><span class="trk"><span class="knob"></span></span></span></label>
          </div>
          <div class="es-col"><div class="es-col-in">
            <div class="es-row es-durs"><div class="es-chips">${DUR_CHIPS.map(([m, t]) => `<button type="button" class="es-chip${len === m ? ' on' : ''}" data-es="dur" data-v="${m}">${t}</button>`).join('')}</div></div>
          </div></div>
          ${edit && d.rec ? '<p class="es-note">変更・削除は、この回だけ</p>' : ''}
        </div>
        ${op.rep ? `<div class="es-sec es-box"><div class="es-bh">${icon('repeat')}<b>くり返し</b>${xBtn('rep', 'くり返しをやめる')}</div>
          <div class="es-chips">${repeatOpts(day).map(([v, t]) => `<button type="button" class="es-chip${d.repeat === v ? ' on' : ''}" data-es="freq" data-v="${v}">${t}</button>`).join('')}</div>
          ${byWeekday(d) ? `<div class="es-wd" role="group" aria-label="曜日（いくつでも）">${WD_ORDER.map(x => `<button type="button" class="${d.rdays.includes(x) ? 'on' : ''}" data-es="wd" data-v="${x}" aria-pressed="${d.rdays.includes(x)}">${DAYS[x]}</button>`).join('')}</div>` : ''}
          <div class="es-row es-until"><span class="es-lbl2">終わり</span>
            <label class="es-sel"><select data-es="repeatend" aria-label="くり返しの終わり">
              <option value="" ${!d.repeatEnd ? 'selected' : ''}>なし（ずっと）</option>
              <option value="sem" ${d.repeatEnd === 'sem' ? 'selected' : ''}>後期の授業が終わるまで（${md(parse(SEM_END))}）</option>
              <option value="date" ${d.repeatEnd === 'date' ? 'selected' : ''}>日付を決める</option></select></label>
            ${d.repeatEnd === 'date' ? `<label class="es-date"><span>${mdw(parse(d.repeatUntil || SEM_END))}</span><input type="date" data-es="repeatuntil" value="${d.repeatUntil || SEM_END}" min="${d.day}" aria-label="終わりの日"></label>` : ''}</div></div>` : ''}
        ${op.days ? `<div class="es-sec es-box"><div class="es-bh">${icon('days')}<b>${edit ? 'ほかの日にもコピー' : 'ほかの日にも入れる'}</b><small>${d.more.length ? `ほか${d.more.length}日` : '日を押して選ぶ'}</small>${xBtn('days', 'ほかの日に入れるのをやめる')}</div>${daysHtml(d)}</div>` : ''}
        ${op.loc || op.desc ? `<div class="es-sec">
          ${op.loc ? `<div class="es-row">${icon('pin')}<input class="es-in" data-es="loc" placeholder="場所" aria-label="場所" value="${esc(d.loc || '')}" autocomplete="off"></div>` : ''}
          ${op.desc ? `<div class="es-row es-top-al">${icon('note')}<textarea class="es-in" data-es="desc" rows="2" placeholder="メモ" aria-label="メモ">${esc(d.desc || '')}</textarea></div>` : ''}</div>` : ''}
        ${more.length ? `<div class="es-more">${more.map(([k, ic, t]) => `<button type="button" data-es="open" data-v="${k}">${icon(ic)}${t}</button>`).join('')}</div>` : ''}
        <div class="es-calrow">${icon('cal')}${edit
          ? `<span class="es-calname"><i style="--c:${calColor(d.cid) || 'var(--border)'}"></i>${esc(shortCal(d.cal))}</span><button type="button" class="es-del" data-es="delete">この予定を削除</button>`
          : `<label class="es-sel"><i style="--c:${calColor(d.cid) || 'var(--border)'}"></i><select data-es="cal" aria-label="入れるカレンダー">${cals.map(c => `<option value="${esc(c.id)}" ${c.id === d.cid ? 'selected' : ''}>${esc(shortCal(c.name))}</option>`).join('')}</select></label>`}</div>`;
  }
  // 予定の吹き出しのいちばん上に、貯めたコマの科目を並べる。押すとその日時に入り、続けて押すと次の時間（休憩5分のあと）へ入る
  const stkCount = () => stockList().length;
  function stkHtml(d) {
    const day = parse(d.day);
    if (d.mode === 'edit' || diff(today(), day) < 0) return '';
    const ng = stockNg(day), { groups, msg, tag } = stockGroups(day);
    if (!groups.length) return '';
    return ng ? `<p class="es-note">${ng}</p>` : `${msg}<div class="es-stkq" role="group" aria-label="貯めたコマを入れる">${groups.map(g =>
      `<button type="button" data-es="stkput" data-v="${esc(g.name)}" style="--c:${g.c}" aria-label="${esc(g.name)}のコマを入れる（残り${g.items.length}コマ）">${esc(SHORT[g.name] || g.name)}<small class="num">${g.items.length}</small>${tag(g.name)}</button>`).join('')}</div>`;
  }
  function sheetHtml() {
    const d = ui.draft, edit = d.mode === 'edit';
    return `<div class="es-top">
        <button type="button" class="icon-btn" data-es="close" aria-label="閉じる">${icon('close')}</button>
        <span class="es-h">${edit ? '予定を編集' : '予定を追加'}</span>
        <button type="button" class="btn primary" data-es="save">${saveLabel(d)}</button>
      </div>
      <div class="es-body">
        <div class="es-stkbox">${stkHtml(d)}</div>
        <input class="es-title" name="es-title" aria-label="名前" placeholder="名前" value="${esc(d.title || '')}" autocomplete="off" enterkeyhint="done">
        <div class="es-sugg">${suggHtml(d)}</div>
        <div class="es-rest">${restHtml()}</div>
      </div>`;
  }

  let drawnFor = null;
  function drawSheet() {
    const scroll = $scroll.scrollTop, d = ui.draft;
    if (drawnFor === d && $scroll.querySelector('.es-rest')) {   // 名前の欄は作り直さない（書いている途中の文字や変換を消さない）
      const ti = $scroll.querySelector('.es-title'), v = d.title || '';
      if (ti.value !== v) ti.value = v;
      $scroll.querySelector('.es-stkbox').innerHTML = stkHtml(d);
      $scroll.querySelector('.es-sugg').innerHTML = suggHtml(d);
      $scroll.querySelector('.es-rest').innerHTML = restHtml();
      $scroll.querySelector('[data-es=save]').textContent = saveLabel(d);
    } else { $scroll.innerHTML = sheetHtml(); drawnFor = d; }
    $sheet.classList.toggle('is-allday', !!(d && d.allDay));   // 終日なら時刻の欄・長さボタンをたたむ
    $scroll.scrollTop = scroll;
    placeSoon(true);
  }

  // 日を変えたとき：「ほかの日」と、くり返す曜日を合わせる
  function dayMoved(d) {
    d.more = d.more.filter(x => x !== d.day);
    if (byWeekday(d)) d.rdays = d.rdays.length > 1 ? [...new Set([...d.rdays, parse(d.day).getDay()])] : [parse(d.day).getDay()];
  }

  // カレンダーの上の下書きを、描き直さずに動かす（日や終日が変わったときだけ描き直す）
  // 新しい予定も、ふつうの予定と同じ形で描く（違うのは色の濃さだけ）
  const draftName = d => d.title || '（タイトルなし）';
  // 縁を引っぱっている間・引っぱって新しく作っている間・つかんで動かしている間だけ、中に時刻を出す
  const pulling = () => !!((rz && rz.kind === 'draft' && rz.moved) || (mk && mk.active) || (mv && mv.active));
  function draftHtml(d, mode) {
    const c = draftColor(d), pos = d.allDay ? '' : `${draftBox(d, mode)};${mode === 'day' ? 'left:3px;width:calc(100% - 7px)' : 'left:2px;width:calc(100% - 5px)'};`;
    const tm = d.allDay ? '' : mode === 'day' ? `<i class="tm num">${hmLabel(d.a, d.b)}</i>` : pulling() ? `<i class="gt num">${hmLabel(d.a, d.b)}</i>` : '';
    const sc = d.allDay ? '' : shortCls(d.b - d.a, mode);
    return `<div class="ev ext tint ed${sc && ` ${sc}`}" data-action="draft" data-day="${d.day}" data-ad="${d.allDay ? 1 : 0}" style="${pos}--c:${c};--tx:${inkOn(c)}" aria-hidden="true">${tm}<b>${esc(draftName(d))}</b>${d.allDay ? '' : RZ_DRAFT}</div>`;
  }
  function updateDraft() {
    const d = ui.draft;
    if (!d || ui.tab !== 'cal') return;
    const shown = (ui.calDays || []).some(x => ymd(x) === d.day);
    if (!shown) {   // 日付を変えて、表示中の週（日）の外に出たら、その週（日）へ移る
      if (ui.day) ui.day = d.day;
      else ui.calOffset = weekOf(parse(d.day)) - weekOf(today());
      render(); return;
    }
    const el = $view.querySelector(DRAFT);
    // 日や終日が変わって下書きが別の段に移ったら描き直し、画面の外に出ていたら見える所までスクロールする（吹き出しの矢印が指せるように）
    if (!el || el.dataset.day !== d.day || el.dataset.ad !== (d.allDay ? '1' : '0')) { render(); showDraft(); placeSheet(); return; }
    // 重なりの幅も文字の大きさもそのままで、位置・色・名前だけ合わせる
    const mode = ui.day ? 'day' : 'week', c = draftColor(d), tm = el.querySelector(':scope > .tm'), nm = el.querySelector(':scope > b');
    if (!d.allDay) draftBox(d, mode).split(';').forEach(p => { const [k, v] = p.split(':'); el.style.setProperty(k, v); });
    el.style.setProperty('--c', c); el.style.setProperty('--tx', inkOn(c));
    const sc = d.allDay ? '' : shortCls(d.b - d.a, mode);
    ['short', 'tiny'].forEach(k => el.classList.toggle(k, sc === k));
    if (tm) tm.textContent = hmLabel(d.a, d.b);
    if (nm) nm.textContent = draftName(d);
    let gt = el.querySelector(':scope > .gt');
    if (!tm && !d.allDay && pulling()) {
      if (!gt) { gt = document.createElement('i'); gt.className = 'gt num'; el.prepend(gt); }
      gt.textContent = hmLabel(d.a, d.b);
    } else if (gt) gt.remove();
    fitEvents(); syncTimes(); placeSheet();
  }
  // 時刻を打っている途中（「16」の「1」など）は欄を作り直さず、手が止まるか欄を離れたら、下書きと重なりの表示に反映する
  let timeTimer = 0;
  function timeDone(left) {
    clearTimeout(timeTimer); timeTimer = 0;
    const d = ui.draft;
    if (!d) return;
    if (left) left.value = hhmm(left.dataset.es === 'start' ? d.a : d.b);
    updateDraft();
    placeSheet(); revealDraft();
  }
  // 吹き出しの時刻の欄と長さのボタンを、下書きに合わせる（引っぱっている間もその場で変わる）
  function syncTimes() {
    const d = ui.draft;
    if (!d || !sheetOpen() || d.allDay) return;
    const st = $sheet.querySelector('[data-es=start]'), en = $sheet.querySelector('[data-es=end]');
    if (st && document.activeElement !== st) st.value = hhmm(d.a);
    if (en && document.activeElement !== en) en.value = hhmm(d.b);
    $sheet.querySelectorAll('[data-es=dur]').forEach(c => c.classList.toggle('on', +c.dataset.v === d.b - d.a));
  }

  // 吹き出しを、下書き（予定）のとなりに置く。横に入らなければ上か下。矢印で予定を指す
  // たたんでいる間（と描き直したあと）、スイッチが同じ高さにいるよう吹き出しの位置を少しずつ直す
  let keepTimer = 0;
  function keepSwitch(y0) {
    clearTimeout(keepTimer);
    let n = 0;
    const tick = () => {
      const el = $sheet.querySelector('.es-switch'), d = ui.draft;
      if (!el || !d || !d.pin || !sheetOpen()) return;
      const dy = y0 - el.getBoundingClientRect().top;
      if (Math.abs(dy) > 0.5) { d.pin.top += dy; placeSheet(); }
      if (++n < 40) keepTimer = setTimeout(tick, 16);
    };
    tick();
  }
  const EDGE = 36;   // 吹き出しの角（丸み20px）から矢印までの最小の距離
  function placeSheet(glide) {
    if (!sheetOpen()) { $arrow.hidden = true; return; }
    // 中身が変わって位置が変わるときはすべらせて動かす。スクロールについていくときはそのまま
    $sheet.classList.toggle('glide', !!glide);
    const anchor = $view.querySelector(DRAFT);
    const vw = document.documentElement.clientWidth, vh = window.visualViewport ? visualViewport.height : innerHeight;
    const bw = $panel.clientLeft || 0;
    const W = Math.min(404, vw - 16), H = $scroll.scrollHeight + bw * 2, gap = 15;   // 矢印の先が予定に触れない間隔
    const fit = (left, top, h) => { Object.assign($sheet.style, { left: `${left - SHEET_PAD}px`, top: `${top - SHEET_PAD}px` }); $scroll.style.maxHeight = `${Math.max(120, h - bw * 2)}px`; };
    const topLim = 8, botLim = vh - 8;
    $sheet.style.width = `${W + SHEET_PAD * 2}px`;
    if (!anchor) {   // 予定が画面にないときは真ん中
      const h = Math.min(H, botLim - topLim);
      fit((vw - W) / 2, Math.max(topLim, (vh - h) / 2), h);
      $arrow.hidden = true; return;
    }
    const r = anchor.getBoundingClientRect();
    const pin = ui.draft && ui.draft.pin;
    if (pin) {   // 位置を止めてあるときは動かさず、矢印だけ、予定に向けられる辺に出す
      const left = Math.max(8, Math.min(vw - W - 8, pin.left)), top = Math.max(topLim - 200, Math.min(botLim - 160, pin.top));
      const h = Math.min(H, botLim - top), bottom = top + Math.min(H, h);
      fit(left, top, h);
      const cx = Math.max(left + EDGE, Math.min(left + W - EDGE, r.left + r.width / 2)), cy = Math.max(top + EDGE, Math.min(bottom - EDGE, r.top + Math.min(r.height, 32) / 2));
      let sd = '', ax = 0, ay = 0;
      if (r.bottom <= top && r.right > left && r.left < left + W) { sd = 'below'; ax = cx; ay = top; }
      else if (r.top >= bottom && r.right > left && r.left < left + W) { sd = 'above'; ax = cx; ay = bottom; }
      else if (r.right <= left) { sd = 'right'; ax = left; ay = cy; }
      else if (r.left >= left + W) { sd = 'left'; ax = left + W; ay = cy; }
      $arrow.hidden = !sd || r.bottom < 0 || r.top > vh;
      if (sd) setArrow(sd, ax, ay, left, top);
      return;
    }
    let side;
    if (vw - r.right - gap >= W + 8) side = 'right';
    else if (r.left - gap >= W + 8) side = 'left';
    else side = (botLim - r.bottom) >= Math.min(H, 360) || (botLim - r.bottom) >= (r.top - topLim) ? 'below' : 'above';
    let left, top, h, ax, ay;
    if (side === 'right' || side === 'left') {
      h = Math.min(H, botLim - topLim);
      left = side === 'right' ? r.right + gap : r.left - gap - W;
      top = Math.max(topLim, Math.min(botLim - h, r.top - EDGE + 8));
      // 矢印は角の丸みにかからない所に置く（吹き出しの外に浮かないように、吹き出しの上下の範囲に収める）
      ay = Math.max(top + EDGE, Math.min(top + h - EDGE, Math.max(r.top, Math.min(r.bottom, r.top + 16)))); ax = side === 'right' ? left : left + W;
    } else {
      h = Math.min(H, side === 'below' ? botLim - r.bottom - gap : r.top - gap - topLim);
      h = Math.max(h, 160);
      left = Math.max(8, Math.min(vw - W - 8, r.left + r.width / 2 - W / 2));
      top = side === 'below' ? Math.min(r.bottom + gap, botLim - h) : Math.max(topLim, r.top - gap - h);
      ax = Math.max(left + EDGE, Math.min(left + W - EDGE, r.left + r.width / 2)); ay = side === 'below' ? top : top + h;
    }
    fit(left, top, h);
    setArrow(side, ax, ay, left, top);
    $arrow.hidden = false;
  }
  let placeRaf = 0;
  const placeSoon = glide => { cancelAnimationFrame(placeRaf); placeRaf = requestAnimationFrame(() => placeSheet(glide)); };
  addEventListener('scroll', () => { if (sheetOpen()) placeSoon(false); }, { passive: true });
  addEventListener('resize', () => { if (sheetOpen()) placeSoon(false); });
  // 予定が隠れていたら（画面の外・上のヘッダーの下）、見える位置までスクロールする
  // 自前のなめらかなスクロール（ブラウザごとの差をなくす）。始めは速く、終わりはゆっくり止まる
  let glideRaf = 0;
  function glideScroll(dy) {
    cancelAnimationFrame(glideRaf);
    const y0 = scrollY, y1 = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, y0 + dy));
    if (Math.abs(y1 - y0) < 1) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { scrollTo(0, y1); return; }
    const t0 = performance.now(), dur = Math.min(520, 260 + Math.abs(y1 - y0) * 0.25);
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3;
      scrollTo(0, y0 + (y1 - y0) * e);
      if (k < 1) glideRaf = requestAnimationFrame(step);
    };
    glideRaf = requestAnimationFrame(step);
  }
  addEventListener('wheel', () => cancelAnimationFrame(glideRaf), { passive: true });
  addEventListener('touchstart', () => cancelAnimationFrame(glideRaf), { passive: true });
  function showDraft() {
    const el = $view.querySelector(DRAFT);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const head = Math.max(60, (document.querySelector('.cal-sticky')?.getBoundingClientRect().bottom || 60));
    const vh = window.visualViewport ? visualViewport.height : innerHeight;
    if (r.top >= head + 8 && r.top <= vh - 160) return;
    // なめらかにスクロールし、その間も吹き出しは予定について動く（scroll のたびに置き直す）
    glideScroll(r.top - head - Math.min(120, vh * 0.15));
    placeSheet();
  }
  // 下書きが、シートに隠れない位置に来るようにスクロールする
  function revealDraft() {
    placeSoon(); return;   // 吹き出しは予定のとなりに出るので、スクロールで避けなくてよい
    requestAnimationFrame(() => {
      const el = $view.querySelector(DRAFT);
      if (!el || !sheetOpen()) return;
      // シートは出てくる途中で動いているので、置き終わった位置で計算する
      const r = el.getBoundingClientRect(), top = (window.visualViewport ? visualViewport.height : innerHeight) - $sheet.offsetHeight;
      const headH = 64 + (document.querySelector('.cal-sticky')?.getBoundingClientRect().height || 0) + (document.querySelector('.wk-pin')?.offsetHeight || 0);
      if (r.bottom > top - 12) scrollBy({ top: Math.min(r.bottom - top + 40, r.top - headH - 10), behavior: 'smooth' });
      else if (r.top < headH) scrollBy({ top: r.top - headH - 20, behavior: 'smooth' });
    });
  }

  function openSheet(d) {
    ui.draft = d;
    document.body.classList.add('sheet-open');
    drawSheet();
    if (!sheetOpen()) $sheet.show();
    render();
    showDraft(); placeSheet();
    if (matchMedia('(pointer: fine)').matches && d.mode === 'add') $sheet.querySelector('.es-title')?.focus();
  }
  function closeSheet(force) {
    if (!sheetOpen()) return true;
    const d = ui.draft;
    if (!force && d && d.mode === 'add' && (d.title || d.loc || d.desc) && !confirm('この予定は保存されていません。破棄しますか？')) return false;
    ui.draft = null; drawnFor = null;
    $sheet.close();
    $arrow.hidden = true;
    document.body.classList.remove('sheet-open');
    render();
    return true;
  }

  function newDraft(day, a, b, allDay) {
    const cals = (S.settings.gcal.read || []).filter(c => !/祝日|holiday/i.test(c.name));
    if (!cals.length) return null;
    const pick = cals.find(c => c.id === S.settings.gcal.addCal) || cals.find(c => labelsOf(c.id).some(l => l.name)) || cals[0];
    [a, b] = clampDay(a, b);
    return { mode: 'add', day: ymd(day), a, b, allDay: !!allDay, title: '', cid: pick.id, label: '', color: '', loc: '', desc: '', more: [], open: {} };
  }
  function openAdd(day, a, allDay, b) {
    // シートを開いたまま別の場所をタップしたら、長さはそのままで下書きを動かす
    if (sheetOpen() && ui.draft && ui.draft.mode === 'add') {
      const d = ui.draft, len = d.b - d.a;
      delete d.pin;   // 別の場所に動かしたら、吹き出しもそこへついていく
      d.day = ymd(day); d.allDay = !!allDay;
      if (!allDay) [d.a, d.b] = clampDay(a, a + (b != null ? b - a : len));
      drawSheet(); updateDraft(); revealDraft();
      return;
    }
    if (sheetOpen() && !closeSheet()) return;
    const d = newDraft(day, a, b != null ? b : a + POMO, allDay);   // タップで出る長さは25分（本人の希望）
    if (d) openSheet(d);
  }
  function openEdit(key, n) {
    const e = ((extCache[key] || {}).events || [])[n];
    if (!e) return;
    if (sheetOpen() && !closeSheet()) return;
    const s0 = new Date(e.start);
    // 終日の予定は、終日をやめたときに使う時刻（9:00から1時間）を入れておく
    const a = e.allDay ? 9 * 60 : s0.getHours() * 60 + s0.getMinutes(), b = e.allDay ? a + 60 : Math.min(24 * 60 - 5, a + Math.round((e.end - e.start) / 60000));
    openSheet({
      mode: 'edit', key, n, day: ymd(s0), a, b, allDay: !!e.allDay,
      title: e.title, cid: e.cid, cal: e.cal, label: e.label || '', color: e.color || '', loc: e.loc || '', desc: e.desc || '', rec: e.rec, more: [], open: { loc: !!e.loc, desc: !!e.desc },
      orig: { day: ymd(s0), a, b, allDay: !!e.allDay, title: e.title, loc: e.loc || '', desc: e.desc || '', label: e.label || '', color: e.color || '' },
    });
  }

  // その科目のいちばん古いコマを、吹き出しの日時に入れる
  function putStock(d, name) {
    const day = parse(d.day), g = stockGroups(null).groups.find(x => x.name === name), x = g && g.items[0];
    if (!x || stockNg(day)) return;
    S.moves[moveKey(x.key, x.uid)] = d.allDay ? { d: d.day, carry: true } : { d: d.day, a: d.a, carry: true };
    save();
    toast(`${mdw(day)}${d.allDay ? 'の「終日」の段' : ` ${hm(d.a)}`} に「${evName(x)}」を入れました`);
    const next = d.a + (x.u.dur || POMO) + 5, len = d.b - d.a;
    if (!stkCount() || (!d.allDay && next + POMO > 24 * 60 - 5)) { if (d.title) { render(); drawSheet(); } else closeSheet(true); return; }
    if (!d.allDay) [d.a, d.b] = [next, Math.min(next + len, 24 * 60 - 5)];
    render(); drawSheet(); updateDraft();
  }
  function saveSheet() {
    const d = ui.draft;
    if (!d) return;
    const title = (d.title || '').trim();
    if (d.mode === 'add' && !title) { toast('名前を入れてください'); $sheet.querySelector('.es-title')?.focus(); return; }
    if (!d.allDay && !(d.b > d.a)) { toast('終わりは始まりより後にしてください'); return; }
    const e = d.mode === 'edit' ? ((extCache[d.key] || {}).events || [])[d.n] : null, o = d.orig;
    // 直している予定が、欄に収まらない長さ（何日も続く終日の予定、24時より後に終わる予定）なら、長さを自分で変えないかぎり元の長さのまま
    const days0 = e && d.allDay && o.allDay ? Math.max(1, Math.round((e.end - e.start) / DAYMS)) : 1;
    const long = e && !d.allDay && !o.allDay && e.end - e.start > (o.b - o.a) * 60000 && (d.b - d.a === o.b - o.a || d.b === o.b);
    const span = x => (d.allDay ? { start: atMin(x, 0), end: atMin(addDays(x, days0), 0) } : { start: atMin(x, d.a), end: !long ? atMin(x, d.b) : d.b === o.b ? atMin(x, 0) + e.end - atMin(parse(o.day), 0) : atMin(x, d.a) + e.end - e.start });
    const { start, end } = span(parse(d.day));
    const data = { cid: d.cid, title, allDay: d.allDay, color: d.color, label: d.label, loc: d.loc, desc: d.desc };
    const cal = (S.settings.gcal.read || []).find(c => c.id === d.cid);
    const newEv = x => ({ ...data, ...span(x), cal: cal ? cal.name : '', ccol: calColor(d.cid) });
    const put = evs => evs.forEach(e => { const c = extCache[ymd(monday(new Date(e.start)))]; if (c) c.events.push(e); });   // 送る前に、画面の上に先に出しておく
    if (d.mode === 'add') {
      S.settings.gcal.addCal = d.cid; persist();
      // くり返し：終わりの日はその日の終わりまで含める
      const untilDay = d.repeatEnd === 'sem' ? SEM_END : d.repeatEnd === 'date' ? d.repeatUntil : '';
      const repeat = d.repeat ? { freq: d.repeat, until: untilDay ? atMin(parse(untilDay), 24 * 60 - 1) : null } : null;
      const days = repeat ? repeatStarts(d) : [d.day, ...d.more].sort().map(parse);
      const note = repeat ? `（${repeatName(d)}${untilDay ? `、${md(parse(untilDay))}まで` : ''}）` : days.length > 1 ? `（${days.length}日分）` : `（${mdw(days[0])}${d.allDay ? '' : ` ${hm(d.a)}`}）`;
      closeSheet(true);
      const evs = days.map(newEv);
      extOps(days.map((x, i) => ({ op: 'xadd', ...data, ...span(x), repeat, add: evs[i] })), () => put(evs), `「${title}」を追加しました${note}`);
      return;
    }
    if (!e) { closeSheet(true); return; }
    const ops = [], edit = { cid: e.cid, of: e, start: e.start };
    const tt = title || e.title, ch = {};
    if (tt !== o.title) ch.title = tt;
    if ((d.loc || '') !== o.loc) ch.loc = d.loc || '';
    if ((d.desc || '') !== o.desc) ch.desc = d.desc || '';
    if (Object.keys(ch).length) ops.push({ op: 'xedit', ...edit, ...ch });
    if (d.label && d.label !== o.label) ops.push({ op: 'xlabel', ...edit, label: d.label });
    else if (d.color && d.color !== o.color) ops.push({ op: 'xcolor', ...edit, color: d.color });
    const moved = d.day !== o.day || d.allDay !== o.allDay || (!d.allDay && (d.a !== o.a || d.b !== o.b));   // 日時を変えたときだけ送る
    if (moved) ops.push({ op: 'xmove', ...edit, newStart: start, newEnd: end, allDay: d.allDay });
    const copies = [...d.more].sort().map(parse);
    const evs = copies.map(x => ({ ...newEv(x), title: tt }));
    copies.forEach((x, i) => ops.push({ op: 'xadd', ...data, title: tt, ...span(x), repeat: null, add: evs[i] }));
    closeSheet(true);
    if (!ops.length) return;
    extOps(ops, () => {
      put(evs);
      Object.assign(e, { title: tt, loc: d.loc, desc: d.desc }, moved && { start, end, allDay: d.allDay });
      if (d.label) e.label = d.label; else if (d.color) e.color = d.color;
    }, copies.length ? `保存して、ほか${copies.length}日にもコピーしました` : '変更しました');
  }

  $sheet.addEventListener('click', ev => {
    const b = ev.target.closest('[data-es]');
    if (!b) return;
    const d = ui.draft, k = b.dataset.es;
    if (!d) return;
    if (k === 'close') { closeSheet(); return; }
    if (k === 'save') { saveSheet(); return; }
    if (k === 'stkput') { putStock(d, b.dataset.v); return; }
    if (k === 'delete') {
      const e = ((extCache[d.key] || {}).events || [])[d.n];
      if (!e || !confirm(`「${e.title}」を Google カレンダーから削除します。`)) return;
      closeSheet(true);
      extOps([{ op: 'xdel', cid: e.cid, of: e, start: e.start }], () => { e._gone = true; }, '削除しました');
      return;
    }
    const v = b.dataset.v;
    if (k === 'dur') { [d.a, d.b] = clampDay(d.a, d.a + +v); d.tset = true; }
    else if (k === 'label') { d.label = d.label === v && d.mode === 'add' ? '' : v; d.color = ''; }
    else if (k === 'color') { d.color = v; d.label = ''; }
    else if (k === 'open') {
      d.open[v] = true;
      if (v === 'rep') { d.repeat = 'weekly'; d.rdays = [parse(d.day).getDay()]; }
      if (v === 'days') d.mon = d.day.slice(0, 7);
      drawSheet(); updateDraft(); revealDraft();
      if (v === 'loc' || v === 'desc') $sheet.querySelector(`.es-in[data-es=${v}]`)?.focus();
      return;
    }
    else if (k === 'fold') { d.open[v] = false; if (v === 'rep') { d.repeat = ''; d.repeatEnd = ''; } else d.more = []; }
    else if (k === 'freq') { d.repeat = v; if (byWeekday(d) && !(d.rdays || []).length) d.rdays = [parse(d.day).getDay()]; }
    else if (k === 'wd') {
      const x = +v, on = d.rdays.includes(x);
      if (on && d.rdays.length === 1) return;   // 1つは残す
      d.rdays = on ? d.rdays.filter(y => y !== x) : [...d.rdays, x];
      d.day = ymd(repeatStarts(d)[0]);
    }
    else if (k === 'mon') { const m = parse(`${d.mon || d.day.slice(0, 7)}-01`); d.mon = ymd(new Date(m.getFullYear(), m.getMonth() + +v, 1)).slice(0, 7); }
    else if (k === 'day') d.more = d.more.includes(v) ? d.more.filter(x => x !== v) : [...d.more, v];
    else if (k === 'sugg') {
      const s = suggestions(d.title || '').concat(pastTitles()).find(x => x.title === v);
      if (!s) return;
      d.title = s.title; d.picked = true;
      if ((S.settings.gcal.read || []).some(c => c.id === s.cid)) d.cid = s.cid;
      d.label = s.cid === d.cid ? s.label : ''; d.color = s.cid === d.cid ? s.color : '';
      if (!d.tset) {   // 時間を自分で決めていなければ、いつもの長さ（始まりが近ければ、いつもの時刻）にする
        d.allDay = !!s.allDay;
        const a = s.usual != null && Math.abs(s.usual - d.a) <= 45 ? s.usual : d.a;
        if (!d.allDay) [d.a, d.b] = clampDay(a, a + (s.dur || 60));
      }
    } else return;
    drawSheet(); updateDraft(); revealDraft();
  });
  $sheet.addEventListener('input', ev => {
    const t = ev.target, d = ui.draft;
    if (!d) return;
    if (t.classList.contains('es-title')) {
      d.title = t.value; d.picked = false;
      updateDraft();
      if (!ev.isComposing) suggNow();
    } else if (t.dataset.es === 'loc') d.loc = t.value;
    else if (t.dataset.es === 'desc') d.desc = t.value;
  });
  $sheet.addEventListener('compositionend', ev => { if (ev.target.classList.contains('es-title')) suggNow(); });
  function suggNow() {   // 書いた名前に合わせて、前の予定の候補だけ入れ替える
    const d = ui.draft, el = $scroll.querySelector('.es-sugg');
    if (!d || !el) return;
    const h = suggHtml(d);
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; placeSoon(true); }
  }
  $sheet.addEventListener('focusout', ev => { if (timeTimer && /^(start|end)$/.test(ev.target.dataset.es || '')) timeDone(ev.target); });
  $sheet.addEventListener('change', ev => {
    const t = ev.target, d = ui.draft, k = t.dataset.es;
    if (!d || !k) return;
    if (k === 'allday') {
      // 吹き出しの上端をその場に止め（スイッチが指から離れないように）、時刻の欄・長さボタンを下からなめらかにたたむ
      d.pin = d.pin || { top: (parseFloat($sheet.style.top) || 0) + SHEET_PAD, left: (parseFloat($sheet.style.left) || 0) + SHEET_PAD };   // 置いた位置（出てくる動きの途中の見た目ではなく）
      const sw0 = $sheet.querySelector('.es-switch').getBoundingClientRect().top;
      d.allDay = t.checked; t.setAttribute('aria-checked', String(t.checked));
      $sheet.classList.toggle('is-allday', d.allDay);
      keepSwitch(sw0);
      updateDraft();
      setTimeout(() => { if (ui.draft === d) { drawSheet(); updateDraft(); } }, 320);   // つまみ・たたむ動きが終わってから描き直す
      return;
    }
    if (k === 'date') { if (!t.value) return; d.day = t.value; dayMoved(d); }
    else if (k === 'start') { if (!t.value) return; [d.a, d.b] = clampDay(toMin(t.value), toMin(t.value) + (d.b - d.a)); d.tset = true; }   // 長さはそのまま
    else if (k === 'end') { if (!t.value) return; const e1 = toMin(t.value); d.b = e1 > d.a ? e1 : Math.min(24 * 60 - 5, d.a + 30); d.tset = true; }
    if (k === 'start' || k === 'end') { clearTimeout(timeTimer); timeTimer = setTimeout(timeDone, 700); return; }
    if (k === 'cal') { d.cid = t.value; d.label = ''; d.color = ''; }
    else if (k === 'repeatend') { d.repeatEnd = t.value; if (t.value === 'date' && !d.repeatUntil) d.repeatUntil = SEM_END < d.day ? d.day : SEM_END; }
    else if (k === 'repeatuntil') { if (!t.value) return; d.repeatUntil = t.value < d.day ? d.day : t.value; }
    else if (k !== 'date') return;
    drawSheet(); updateDraft(); revealDraft();
  });
  $sheet.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { ev.preventDefault(); closeSheet(); }
    // 名前の欄で Enter なら保存（変換を決める Enter では保存しない）。ほかの欄では ⌘/Ctrl＋Enter
    if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229 && (ev.target.classList.contains('es-title') || ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); saveSheet(); }
  });
  $sheet.addEventListener('cancel', ev => { ev.preventDefault(); closeSheet(); });
  // 吹き出しが出ているときに外を触ったら、吹き出しを閉じるだけにする（下の予定・空き時間・タブなどの操作はしない）。
  // ただしカレンダー上の下書き（端を引っぱって長さを変える・タップでタイトルへ）はそのまま使える
  let swallowUntil = 0, tapOpenAt = 0;
  document.addEventListener('pointerdown', ev => {
    if (!sheetOpen()) { swallowUntil = 0; return; }   // 閉じたあとの次のタップは、ふつうに効く
    if ($sheet.contains(ev.target) || ev.target.closest(DRAFT)) return;
    ev.stopPropagation(); ev.preventDefault();
    swallowUntil = Date.now() + 700;   // このあと来る click も止める
    if (Date.now() - tapOpenAt < 450) return;   // 前のくせでダブルタップしても、開いたばかりの吹き出しは閉じない
    closeSheet();
  }, true);
  document.addEventListener('click', ev => {
    if (Date.now() > swallowUntil || $sheet.contains(ev.target)) return;
    ev.stopPropagation(); ev.preventDefault();
    swallowUntil = 0;
  }, true);
  // コマを選んでいるときに、ほかの場所をクリック（タップ）したら選択をやめるだけにする（そこの操作はしない）。
  // 下の帯のボタンと、選んだコマをドラッグしたあとのクリックは除く
  document.addEventListener('click', ev => {
    if (!ui.sel.size || ev.shiftKey || ev.metaKey || ev.ctrlKey) return;
    if (Date.now() - dragEndedAt < 400 || ev.target.closest('.selbar')) return;
    ev.stopPropagation(); ev.preventDefault();
    ui.sel.clear(); render();
  }, true);
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && sheetOpen() && !$sheet.contains(ev.target)) closeSheet();
    else if (ev.key === 'Escape' && ui.sel.size && !$dlg.open) { ui.sel.clear(); render(); }
  });
  // キーボードが出たら、その上にシートを持ち上げる
  if (window.visualViewport) {
    const vv = window.visualViewport;
    const fit = () => {
      document.documentElement.style.setProperty('--kb', `${Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`);
      document.documentElement.style.setProperty('--vvh', `${vv.height}px`);
    };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
  }

  // 空いているところを長押し（マウスは押したまま）して上下に動かすと、その長さで予定を作る
  let mk = null;
  function mkStart() {
    if (!mk || mk.active) return;
    clearTimeout(mk.timer);
    mk.active = true;
    if (navigator.vibrate) navigator.vibrate(10);
    if (sheetOpen() && ui.draft && ui.draft.mode !== 'add' && !closeSheet()) { mk = null; return; }
    const day = ui.calDays[mk.col];
    if (sheetOpen() && ui.draft) {
      delete ui.draft.pin;
      Object.assign(ui.draft, { day: ymd(day), allDay: false, a: mk.a0, b: mk.a0 + 30 });
      updateDraft();
    } else {
      ui.draft = newDraft(day, mk.a0, mk.a0 + 30, false);
      if (!ui.draft) { mk = null; return; }
      render();
    }
  }
  function mkMinute(y) {
    const cell = $view.querySelectorAll('.cal-body .col')[ui.day ? 0 : mk.col];
    if (!cell) return mk.a0;
    return MIN_H * 60 + (y - cell.getBoundingClientRect().top) / hpx * 60;
  }


  // ---------- コマが終わったら、音なしで目立たせる（画面全体のお知らせ・振動・タブ名の点滅） ----------
  // 一度出した「おつかれさま」は、開き直しても出さない（その日の分だけ端末に覚えておく）
  const FIN_KEY = 'shindanshi-plan:finShown';
  const finishShown = new Set((() => {
    try { const j = JSON.parse(localStorage.getItem(FIN_KEY) || '{}'); return j.d === ymd(today()) ? j.keys : []; } catch (e) { return []; }
  })());
  const rememberFinish = k => {
    finishShown.add(k);
    try { localStorage.setItem(FIN_KEY, JSON.stringify({ d: ymd(today()), keys: [...finishShown] })); } catch (e) { /* 覚えられなくても動く */ }
  };
  // アプリを閉じている間に終わったコマも、30分以内なら開いたときに知らせる
  const FIN_BACK = 30 * 60000;
  let lastFinishCheck = Date.now() - FIN_BACK, finWait = Date.now() + 12000, titleBlink = 0;

  // 今日の勉強のコマ（時間つき・今日に置いてあるもの）
  function todayStudy() {
    const t = today(), days = weekDaysOf(t);
    const skip = restPlan(t).no;   // 決まりでやらないコマは、終わっても知らせない
    return weekEvents(days).filter(x => x.p.type === 'study' && x.a != null && diff(t, x.shown) === 0 && !skip.has(`${x.key}|${x.uid}`))
      .sort((p, q) => p.a - q.a);
  }

  function checkFinished() {
    if (document.hidden) return;
    if (cBusy && Date.now() < finWait) return;   // 開いた直後は記録を読み終わるまで待つ（ほかの端末で「終わった」にしたコマを知らせないため）
    if ($dlg.open || sheetOpen() || drag || document.querySelector('.finish')) return;   // 閉じたあとに知らせる（時刻は進めない）
    const now = Date.now(), since = Math.max(lastFinishCheck, now - FIN_BACK);
    lastFinishCheck = now;
    const t = today();
    const ended = todayStudy().filter(x => {
      const end = atMin(t, x.b);
      return end > since && end <= now && !x.done && !finishShown.has(`${x.key}|${x.uid}`);
    });
    if (ended.length) showFinish(ended[ended.length - 1]);   // 一番最近終わったもの
  }

  const POP_CONFETTI = ['accent', 'sun', 'lavender', 'lime', 'orange', 'sky'];
  function showFinish(x) {
    rememberFinish(`${x.key}|${x.uid}`);
    const t = today(), nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    // 低電力の日：これで上限に届くなら、次のコマは出さない
    const rp = restPlan(t), last = rp.lv === 'low' && !isDaily(x) && rp.cap - rp.done <= 1;
    const next = last ? null : todayStudy().find(y => y.a >= nowMin && !y.done && !(y.uid === x.uid && y.key === x.key) && !rp.skip.has(`${y.key}|${y.uid}`));
    const mins = Math.round(x.hours * 60);
    const confetti = Array.from({ length: 28 }, (_, i) =>
      `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 7) * 0.12}s;--r:${(i * 53) % 360}deg;--h:${(i * 47) % 360};--pc:var(--${POP_CONFETTI[i % POP_CONFETTI.length]})"></i>`).join('');
    const wrap = document.createElement('div');
    wrap.className = 'finish';
    wrap.style.setProperty('--c', x.c || 'var(--accent)');
    wrap.setAttribute('role', 'alertdialog');
    wrap.setAttribute('aria-label', 'コマが終わりました');
    wrap.innerHTML = `<div class="fin-flash"></div><div class="fin-confetti" aria-hidden="true">${confetti}</div>
      <div class="fin-card">
        <div class="fin-big">✓</div>
        <h2>${mins}分おつかれさま！</h2>
        <p class="fin-what">${esc(evName(x))}　<span class="num">${hm(x.a)}〜${hm(x.b)}</span></p>
        ${next ? `<p class="fin-next">${next.a - nowMin <= 5 ? '5分休憩' : '休憩'} → 次は <b>${esc(evName(next))}</b>（<span class="num">${hm(next.a)}〜</span>）<br>あと <b class="num" data-cd="${atMin(t, next.a)}">${fmtLeft(atMin(t, next.a) - Date.now())}</b></p>` : `<p class="fin-next">${last ? '低電力の日なので、今日はこれで終わり。あとは休む' : '今日のコマはこれで最後です'}</p>`}
        ${poseIn(ymd(t)) ? `<button class="ps-go fin-pose" type="button" data-fin="pose" aria-pressed="${poseOn(ymd(t))}"><i></i><span>${POSE_TX}</span></button>` : ''}
        <div class="fin-btns">
          <button class="btn fin-later" type="button" data-fin="close">やってない</button>
          ${x.hours ? '<button class="btn fin-carry" type="button" data-fin="stock">貯めたコマへ</button>' : ''}
          <button class="btn primary" type="button" data-fin="done">終わった（＋${fmtGain(x.hours)}）</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    wrap.querySelector('[data-fin="done"]').focus();
    if (navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 500]);
    const base = document.title;
    let on = false;
    clearInterval(titleBlink);
    titleBlink = setInterval(() => { on = !on; document.title = on ? '⏰ コマ終了' : base; }, 1000);
    const tick = setInterval(() => {
      wrap.querySelectorAll('[data-cd]').forEach(el => { el.textContent = fmtLeft(+el.dataset.cd - Date.now()); });
    }, 1000);
    const close = () => {
      clearInterval(titleBlink); clearInterval(tick); document.title = base;
      wrap.classList.add('out');
      setTimeout(() => wrap.remove(), 250);
    };
    wrap.addEventListener('click', e => {
      const b = e.target.closest('[data-fin]');
      if (!b) return;
      if (b.dataset.fin === 'pose') { togglePose(ymd(today())); b.setAttribute('aria-pressed', poseOn(ymd(today()))); render(); return; }   // 画面は閉じない
      if (b.dataset.fin === 'done') {
        if (!isDone(x.key, x.u)) toggleCheck(x.key, x.uid);
        render(); toast(doneMsg(`記録しました（＋${fmtGain(x.hours)}）`, today()));
      } else if (b.dataset.fin === 'stock') {
        stockIt(x); save(); render(); toast('「貯めたコマ」に入れました');
      }
      close();
    });
  }

  setTimeout(() => setInterval(checkFinished, 1000), 1500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) finWait = Date.now() + 12000; });

  // ---------- 左右のスワイプで週・日を切り替える（Googleカレンダーと同じ） ----------
  let swipe = null;
  $view.addEventListener('touchstart', e => {
    if (ui.tab !== 'cal' || e.touches.length !== 1 || !e.target.closest('.cal, .dayview') || e.target.closest('.rv-line')) { swipe = null; return; }
    const t = e.touches[0];
    swipe = { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  $view.addEventListener('touchend', e => {
    if (!swipe || (drag && drag.active) || (mk && mk.active) || rz || $dlg.open || sheetOpen()) { swipe = null; return; }
    const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    const quick = Date.now() - swipe.at < 700;
    swipe = null;
    if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;   // 縦のスクロールは無視
    const v = dx < 0 ? 1 : -1;   // 左へスワイプ → 次
    ui.sel.clear();
    if (ui.day) { ui.day = ymd(addDays(parse(ui.day), v)); render(); return; }
    const w = weekOf(ui.calDays ? ui.calDays[0] : today());
    if ((v < 0 && w <= 1) || (v > 0 && w >= N)) return;
    ui.calOffset += v; render();
    toast(v > 0 ? '次の週' : '前の週');
  }, { passive: true });

  // ---------- ドラッグで移動（同じ週の中だけ） ----------
  // マウスは押して動かすとすぐ、タッチは長押ししてから動かす（普通のスクロールと区別するため）
  let drag = null;
  let dragEndedAt = 0;
  const LONG_PRESS = 350;

  // ---------- 下の端を引っぱって長さを変える（Googleカレンダーと同じ） ----------
  let rz = null;
  $view.addEventListener('pointerdown', e => {
    let h = e.target.closest('.rz');
    if (!h && e.target.closest(DRAFT)) {   // 枠線の上（取っ手の外側）をつかんだときも、長さを変える
      const d0 = e.target.closest(DRAFT), r = d0.getBoundingClientRect();
      h = d0.querySelector(e.clientY >= r.bottom - 3 ? '.rz:not(.up)' : e.clientY <= r.top + 3 ? '.rz.up' : '.none');
      if (h && !h.offsetHeight) h = null;
    }
    if (!h || e.button > 0) return;
    const el = h.closest('.ev'), cell = el && el.closest('.col');
    if (!el || !cell) return;
    e.stopImmediatePropagation(); e.preventDefault();
    let a, b, ev2 = null;
    if (h.dataset.rz === 'draft') { if (!ui.draft) return; a = ui.draft.a; b = ui.draft.b; }
    else {
      ev2 = ((extCache[el.dataset.k] || {}).events || [])[+el.dataset.n];
      if (!ev2) return;
      const s0 = new Date(ev2.start); a = s0.getHours() * 60 + s0.getMinutes(); b = a + Math.round((ev2.end - ev2.start) / 60000);
    }
    rz = { id: e.pointerId, el, cell, kind: h.dataset.rz, top: h.dataset.edge === 'top', ev: ev2, a0: a, a, b0: b, b, moved: false };
    el.classList.add('resizing');
    try { h.setPointerCapture(e.pointerId); } catch (err) { /* 古いブラウザ */ }
  });
  addEventListener('pointermove', e => {
    if (!rz || e.pointerId !== rz.id) return;
    e.preventDefault();
    const m = Math.round((MIN_H * 60 + (e.clientY - rz.cell.getBoundingClientRect().top) / hpx * 60) / snap()) * snap();
    // 上の端は始まり、下の端は終わりを動かす（10分刻み、10分より短くはしない）
    const a = rz.top ? Math.max(MIN_H * 60, Math.min(rz.b - snap(), m)) : rz.a;
    const b = rz.top ? rz.b : Math.max(rz.a + snap(), Math.min(24 * 60 - 5, m));
    if (a === rz.a && b === rz.b) return;
    rz.a = a; rz.b = b; rz.moved = true;
    if (rz.kind === 'draft') { ui.draft.a = a; ui.draft.b = b; updateDraft(); return; }
    const top = Math.max(MIN_H * 60, a);
    rz.el.style.top = `${((top - MIN_H * 60) / 60 * hpx).toFixed(1)}px`;
    rz.el.style.height = `${((b - top) / 60 * hpx - 2).toFixed(1)}px`;
    let tip = rz.el.querySelector('.gt');
    if (!tip) { tip = document.createElement('i'); tip.className = 'gt'; rz.el.prepend(tip); }
    tip.textContent = `${hm(a)}〜${hm(b)}`;
  }, { passive: false });
  const endResize = (e, ok) => {
    if (!rz || e.pointerId !== rz.id) return;
    const r = rz; rz = null;
    r.el.classList.remove('resizing');
    if (!r.moved) return;
    dragEndedAt = Date.now();
    if (ui.sel.size) { ui.sel.clear(); setTimeout(render, 0); }   // 何か操作したら選択はやめる
    if (r.kind === 'draft') { if (ok) drawSheet(); updateDraft(); return; }
    if (!ok || (r.a === r.a0 && r.b === r.b0)) { render(); return; }
    const e2 = r.ev, ns = e2.start + (r.a - r.a0) * 60000, ne = e2.start + (r.b - r.a0) * 60000;
    extOps([{ op: 'xmove', cid: e2.cid, of: e2, start: e2.start, newStart: ns, newEnd: ne }], () => { e2.start = ns; e2.end = ne; }, `「${e2.title}」を ${hm(r.a)}〜${hm(r.b)} にしました`);
  };
  addEventListener('pointerup', e => endResize(e, true));
  addEventListener('pointercancel', e => endResize(e, false));

  // ---------- 吹き出しが出ている予定（新しい予定・直している予定）をつかんで、別の時刻・日・終日の段へ動かす ----------
  // 色も形もそのままの本物を動かす。動かしている間は吹き出しを隠し、離したら新しい場所のとなりに出す
  let mv = null;
  $view.addEventListener('pointerdown', e => {
    if (!e.target.closest(DRAFT) || e.button > 0 || !ui.draft || !sheetOpen()) return;
    e.preventDefault();   // 名前を書いている途中なら、そのまま書き続けられるように
    mv = { id: e.pointerId, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
  });
  function mvStart() {
    const d = ui.draft, cell = $view.querySelector('.cal-body .col');
    if (!d || !cell) { mv = null; return; }
    mv.active = true;
    mv.from = { day: d.day, a: d.a, b: d.b, allDay: d.allDay };
    mv.len = d.allDay && d.b - d.a > 12 * 60 ? 60 : d.b - d.a;   // 終日の予定を時間の欄へ出したら1時間
    mv.off = d.allDay ? 8 / hpx * 60 : MIN_H * 60 + (mv.y0 - cell.getBoundingClientRect().top) / hpx * 60 - d.a;
    delete d.pin;
    cancelAnimationFrame(glideRaf);
    document.body.classList.add('dragging', 'moving-ed');
    mv.raf = requestAnimationFrame(mvScroll);
  }
  const mvTop = () => {   // 時間の欄の上の端（見出しに隠れている分は除く）。これより上は終日の段
    const body = $view.querySelector('.cal-body'), head = $view.querySelector('.cal-sticky');
    return Math.max(body ? body.getBoundingClientRect().top : 0, head ? head.getBoundingClientRect().bottom : 0);
  };
  function mvPlace() {
    const d = ui.draft, el = $view.querySelector(DRAFT);
    if (!d || !el) return;
    const allDay = mv.y < mvTop(), cells = [...$view.querySelectorAll(allDay ? '.cal-allday .ad' : '.cal-body .col')];
    if (!cells.length) return;
    let k = cells.findIndex(c => mv.x < c.getBoundingClientRect().right);
    if (k < 0) k = cells.length - 1;
    const cell = cells[k], day = ymd(ui.calDays[k]);
    let { a, b } = mv.from;
    if (!allDay) {
      a = MIN_H * 60 + (mv.y - cell.getBoundingClientRect().top) / hpx * 60 - mv.off;
      a = Math.max(MIN_H * 60, Math.min(24 * 60 - 5 - mv.len, Math.round(a / snap()) * snap()));
      b = a + mv.len;
    }
    if (d.day === day && d.allDay === allDay && (allDay || (d.a === a && d.b === b))) return;
    Object.assign(d, { day, allDay, a, b });
    if (el.parentNode !== cell) {   // 描き直さずに、つかんでいる枠そのものを別の日・段へ移す
      ['top', 'height', 'left', 'width'].forEach(p => el.style.removeProperty(p));
      if (!allDay) { el.style.left = ui.day ? '3px' : '2px'; el.style.width = `calc(100% - ${ui.day ? 7 : 5}px)`; }
      el.dataset.day = day; el.dataset.ad = allDay ? '1' : '0';
      cell.appendChild(el);
    }
    updateDraft();
  }
  // 時間の欄の上下の端に近づいたら自動でスクロール
  function mvScroll() {
    if (!mv || !mv.active) return;
    const top = mvTop(), lo = top + 28, hi = innerHeight - 50;
    const dy = mv.y >= top && mv.y < lo ? -Math.min(12, (lo - mv.y) / 3) : mv.y > hi ? Math.min(12, (mv.y - hi) / 3) : 0;
    if (dy) { scrollBy(0, dy); mvPlace(); }
    mv.raf = requestAnimationFrame(mvScroll);
  }
  addEventListener('pointermove', e => {
    if (!mv || e.pointerId !== mv.id) return;
    mv.x = e.clientX; mv.y = e.clientY;
    if (!mv.active) {
      if (Math.hypot(mv.x - mv.x0, mv.y - mv.y0) <= (mv.mouse ? 4 : 8)) return;
      mvStart();
      if (!mv) return;
    }
    e.preventDefault();
    mvPlace();
  }, { passive: false });
  const mvEnd = (e, ok) => {
    if (!mv || e.pointerId !== mv.id) return;
    const { active, from, raf } = mv, d = ui.draft;
    mv = null;
    if (!active) return;
    cancelAnimationFrame(raf);
    document.body.classList.remove('dragging', 'moving-ed');
    dragEndedAt = Date.now();
    if (!d) return;
    if (!ok) Object.assign(d, from);
    else {
      if (d.day !== from.day) dayMoved(d);
      if (d.a !== from.a || d.allDay !== from.allDay) d.tset = true;
    }
    render(); drawSheet(); updateDraft();
  };
  addEventListener('pointerup', e => mvEnd(e, true));
  addEventListener('pointercancel', e => mvEnd(e, false));

  $view.addEventListener('pointerdown', e => {
    if (!e.target.closest('.ev') && e.button <= 0 && ui.tab === 'cal' && ui.calDays && extOn()) {
      const cell = e.target.closest('.cal-body .col');
      if (cell) {
        const m = MIN_H * 60 + (e.clientY - cell.getBoundingClientRect().top) / hpx * 60;
        mk = { id: e.pointerId, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY, col: +cell.dataset.col, a0: Math.floor(m / 10) * 10, active: false };
        if (!mk.mouse) mk.timer = setTimeout(mkStart, LONG_PRESS);
        return;
      }
    }
    const el = e.target.closest('.ev[data-movable]');
    if (!el || e.button > 0 || ui.tab !== 'cal') return;
    drag = { el, id: e.pointerId, mouse: e.pointerType === 'mouse', x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, active: false };
    if (!drag.mouse) drag.timer = setTimeout(startDrag, LONG_PRESS);
  });
  addEventListener('pointermove', e => {
    if (mk && e.pointerId === mk.id) {
      if (!mk.active) {
        const dist = Math.hypot(e.clientX - mk.x0, e.clientY - mk.y0);
        if (mk.mouse && dist > 4) mkStart();
        else if (!mk.mouse && dist > 8) { clearTimeout(mk.timer); mk = null; }   // 長押し前に動いた＝スクロール
        if (!mk || !mk.active) return;
      }
      e.preventDefault();
      const s10 = Math.max(MIN_H * 60, Math.min(24 * 60 - 10, Math.round(mkMinute(e.clientY) / 10) * 10));
      const [a, b] = s10 >= mk.a0 ? [mk.a0, Math.max(mk.a0 + 10, s10)] : [s10, mk.a0 + 10];
      if (ui.draft && (ui.draft.a !== a || ui.draft.b !== b)) { ui.draft.a = a; ui.draft.b = b; updateDraft(); }
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    drag.x = e.clientX; drag.y = e.clientY;
    if (!drag.active) {
      const dist = Math.hypot(drag.x - drag.x0, drag.y - drag.y0);
      if (drag.mouse && dist > 4) startDrag();
      else if (!drag.mouse && dist > 8) cancelPress();   // 長押し前に指が動いた＝スクロール
      return;
    }
    e.preventDefault();
    placeGhost();
  }, { passive: false });
  addEventListener('pointerup', e => {
    if (mk && e.pointerId === mk.id) {
      clearTimeout(mk.timer);
      const was = mk.active; mk = null;
      if (!was || !ui.draft) return;
      dragEndedAt = Date.now();
      if (ui.sel.size) ui.sel.clear();
      if (sheetOpen()) { drawSheet(); updateDraft(); revealDraft(); } else openSheet(ui.draft);
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.active) endDrag(true); else cancelPress();
  });
  addEventListener('pointercancel', e => {
    if (mk && e.pointerId === mk.id) {
      clearTimeout(mk.timer);
      if (mk.active && !sheetOpen()) { ui.draft = null; render(); }
      mk = null; return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.active) endDrag(false); else cancelPress();
  });
  // ドラッグ中は画面がスクロールしないように
  addEventListener('touchmove', e => { if ((drag && drag.active) || (mk && mk.active) || rz || mv) e.preventDefault(); }, { passive: false });
  $view.addEventListener('contextmenu', e => { if (e.target.closest('.ev')) e.preventDefault(); });

  function cancelPress() {
    if (drag) clearTimeout(drag.timer);
    drag = null;
  }

  function startDrag() {
    if (!drag || drag.active) return;
    clearTimeout(drag.timer);
    const el = drag.el, r = el.getBoundingClientRect();
    drag.active = true;
    drag.allDay = el.dataset.allday === '1';
    drag.flex = el.dataset.flex === '1';
    drag.dur = +el.dataset.dur;
    drag.grabY = drag.flex && drag.allDay ? 8 : drag.y0 - r.top;
    drag.cvar = el.style.getPropertyValue('--c');
    const g = el.cloneNode(true);
    g.classList.add('ghost');
    g.removeAttribute('data-action');
    g.setAttribute('aria-hidden', 'true');
    g.insertAdjacentHTML('afterbegin', '<i class="gt"></i>');
    drag.ghost = g;
    el.classList.add('drag-src');
    // 選んだコマが複数あって、そのうち1つをつかんだら、ほかの選んだコマもいっしょに動いて見えるようにする
    drag.group = [];
    const colOf = e => { const c = e.closest('.col, .ad'); return c ? +c.dataset.col : 0; };
    const minOf = e => MIN_H * 60 + parseFloat(e.style.top || 0) / hpx * 60;
    if (el.classList.contains('picked') && ui.sel.size > 1) {
      drag.me = { col: colOf(el), a: el.closest('.col') ? minOf(el) : null };
      $view.querySelectorAll('.ev.picked').forEach(o => {
        if (o === el) return;
        const timed = !!o.closest('.col');
        const fg = o.cloneNode(true);
        fg.classList.add('ghost', 'follower'); fg.removeAttribute('data-action'); fg.setAttribute('aria-hidden', 'true');
        o.classList.add('drag-src');
        drag.group.push({ o, fg, col: colOf(o), a: timed ? minOf(o) : null, dur: +o.dataset.dur || POMO });
      });
    }
    document.body.classList.add('dragging');
    try { el.setPointerCapture(drag.id); } catch (err) { /* 古いブラウザ */ }
    if (navigator.vibrate) navigator.vibrate(10);
    placeGhost();
    drag.raf = requestAnimationFrame(autoScroll);
  }

  // 指（マウス）の位置から、置き先の曜日と時刻を決める
  function placeGhost() {
    let allDay = drag.allDay;
    if (drag.flex) {   // 時間の欄の上に来たら時間つき、それより上なら「終日」
      const body = $view.querySelector('.cal-body');
      const head = $view.querySelector('.cal-sticky');   // 終日の段は見出しと一緒に上に残るので、その下の端で分ける
      allDay = !body || drag.y < Math.max(body.getBoundingClientRect().top, head ? head.getBoundingClientRect().bottom : 0);
    }
    if (drag.flex && drag.ghost.dataset.zone !== String(allDay)) {
      drag.ghost.dataset.zone = String(allDay);
      drag.ghost.style.cssText = drag.cvar ? `--c:${drag.cvar}` : '';
    }
    const sel = allDay ? '.cal-allday .ad' : '.cal-body .col';
    const cells = [...$view.querySelectorAll(sel)];
    if (!cells.length) return;
    let k = cells.findIndex(c => { const r = c.getBoundingClientRect(); return drag.x >= r.left && drag.x < r.right; });
    if (k < 0) k = drag.x < cells[0].getBoundingClientRect().left ? 0 : cells.length - 1;
    const cell = cells[k], g = drag.ghost;
    if (allDay) {
      drag.target = { col: k, a: null };
      g.querySelector('.gt').textContent = '';
      if (g.parentNode !== cell) cell.appendChild(g);
      placeFollowers();
      return;
    }
    const r = cell.getBoundingClientRect();
    let a = MIN_H * 60 + (drag.y - drag.grabY - r.top) / hpx * 60;
    a = Math.round(a / snap()) * snap();
    a = Math.max(MIN_H * 60, Math.min(MAX_H * 60 - drag.dur, a));
    drag.target = { col: k, a };
    g.style.top = `${((a - MIN_H * 60) / 60 * hpx).toFixed(1)}px`;
    g.style.height = `${(drag.dur / 60 * hpx - 2).toFixed(1)}px`;
    g.style.left = '2px'; g.style.width = 'calc(100% - 5px)';
    g.querySelector('.gt').textContent = `${hm(a)}〜${hm(a + drag.dur)}`;
    if (g.parentNode !== cell) cell.appendChild(g);
    placeFollowers();
  }
  // いっしょに動くコマ：つかんだコマと同じだけ、曜日と時刻をずらして置く。
  // 終日の段にあったコマを時間の欄へ入れるときは、つかんだコマのうしろに5分ずつあけて順に並べる
  function placeFollowers() {
    if (!drag.group || !drag.group.length || !drag.target) return;
    const T = drag.target, dc = T.col - drag.me.col;
    const dm = T.a != null && drag.me.a != null ? T.a - drag.me.a : 0;
    let cursor = T.a != null ? T.a + drag.dur + 5 : 0;
    drag.group.forEach(f => {
      let col, a = null;
      if (T.a != null && f.a == null) { col = T.col; a = cursor; cursor += f.dur + 5; }   // 終日 → 時間の欄：順に並べる
      else { col = f.col + dc; if (T.a != null) a = f.a + dm; }
      if (a != null) a = Math.max(MIN_H * 60, Math.min(MAX_H * 60 - f.dur, a));
      const cells = [...$view.querySelectorAll(a == null ? '.cal-allday .ad' : '.cal-body .col')];
      const cell = cells[col];
      if (!cell || (ui.day && col !== 0)) { f.t = null; f.fg.remove(); return; }   // 表示の外（週をまたぐ）は動かさない
      f.t = { col, a };
      if (a == null) f.fg.style.cssText = f.o.style.getPropertyValue('--c') ? `--c:${f.o.style.getPropertyValue('--c')}` : '';
      else {
        f.fg.style.top = `${((a - MIN_H * 60) / 60 * hpx).toFixed(1)}px`;
        f.fg.style.height = `${(f.dur / 60 * hpx - 2).toFixed(1)}px`;
        f.fg.style.left = '2px'; f.fg.style.width = 'calc(100% - 5px)';
      }
      if (f.fg.parentNode !== cell) cell.appendChild(f.fg);
    });
  }


  // 画面の上下の端に近づいたら自動でスクロール
  function autoScroll() {
    if (!drag || !drag.active) return;
    const topEdge = 110, bottomEdge = innerHeight - 90;
    let dy = 0;
    if (drag.y < topEdge) dy = -Math.min(14, (topEdge - drag.y) / 4);
    else if (drag.y > bottomEdge) dy = Math.min(14, (drag.y - bottomEdge) / 4);
    if (dy) { scrollBy(0, dy); placeGhost(); }
    drag.raf = requestAnimationFrame(autoScroll);
  }

  function endDrag(commit) {
    const { el, ghost, target, group } = drag;
    // 動かしたら、選んでいたコマの選択はやめる（いっしょに動かす分は group に取ってある）
    if (commit && ui.sel.size) { ui.sel.clear(); setTimeout(render, 0); }
    cancelAnimationFrame(drag.raf);
    ghost.remove();
    el.classList.remove('drag-src');
    (drag.group || []).forEach(f => { f.fg.remove(); f.o.classList.remove('drag-src'); });
    document.body.classList.remove('dragging');
    dragEndedAt = Date.now();
    drag = null;
    if (!commit || !target || !ui.calDays) return;
    if (el.dataset.ext) {
      const e = ((extCache[el.dataset.k] || {}).events || [])[+el.dataset.n];
      if (!e) return;
      const day = ui.calDays[target.col], from = parse(el.dataset.day);
      const delta = atMin(day, target.a ?? 0) - atMin(from, el.dataset.a === '' ? 0 : +el.dataset.a);
      if (!delta) return;
      const ns = e.start + delta, ne = e.end + delta;
      const when = e.allDay ? mdw(new Date(ns)) : `${mdw(new Date(ns))} ${msHm(ns)}`;
      extOps([{ op: 'xmove', cid: e.cid, of: e, start: e.start, newStart: ns, newEnd: ne }], () => { e.start = ns; e.end = ne; }, `「${e.title}」を ${when} に動かしました`);
      return;
    }
    const key = el.dataset.d, uid = el.dataset.u;
    if (!findUnit(key, uid)) return;
    const day = ui.calDays[target.col], nk = ymd(day);
    if (!okToPlace(key, uid, day)) return;
    const gRest = (group || []).find(f => f.t && ui.calDays[f.t.col] && !isRest(day) && isRest(ui.calDays[f.t.col]));
    if (gRest && !okToPlace(gRest.o.dataset.d, gRest.o.dataset.u, ui.calDays[gRest.t.col])) return;
    // Shift で選んだコマをまとめて動かす：ドラッグ中に見せた位置（placeFollowers が決めた位置）へ置く
    if (group && group.length) {
      let n = placeUnit(key, uid, nk, target.a) ? 1 : 0;
      group.forEach(f => {
        if (!f.t) return;
        const d = ui.calDays[f.t.col];
        if (d && placeUnit(f.o.dataset.d, f.o.dataset.u, ymd(d), f.t.a)) n++;
      });
      if (!n) return;
      save(); render();
      toast(`${n}件をまとめて動かしました`);
      return;
    }
    if (!placeUnit(key, uid, nk, target.a)) return;
    save(); render();
    const k = moveKey(key, uid);
    toast(S.moves[k] ? `${mdw(day)}${target.a == null ? '' : ` ${hm(target.a)}`} に移動しました` : '元の時間に戻しました');
  }

  // コマ1つを、nk の日の a 分（null なら終日の段）へ置く。変わったら true
  function placeUnit(key, uid, nk, a) {
    const u = findUnit(key, uid);
    if (!u) return false;
    const k = moveKey(key, uid), before = S.moves[k];
    if (u.k != null && !before && S.moves[moveKey(key, u.s.i)]) {
      // 分ける前に90分ごと動かしていたら、残りの2つの位置を固定してから、このコマだけ動かす
      unitsOf(parse(key)).filter(v => v.k != null && v.s.i === u.s.i && v.uid !== uid).forEach(v => {
        const m = getMove(key, v); if (m) S.moves[moveKey(key, v.uid)] = m;
      });
      delete S.moves[moveKey(key, u.s.i)];
    }
    const same = u.flex ? a == null : (u.a0 == null || a === u.a0);
    if (before && before.carry) S.moves[k] = a == null ? { d: nk, carry: true } : { d: nk, a, carry: true };
    else if (nk === key && same) delete S.moves[k];
    else S.moves[k] = (u.a0 == null && !u.flex) || a == null ? { d: nk } : { d: nk, a };
    return JSON.stringify(before) !== JSON.stringify(S.moves[k]);
  }

  // ---------- 全体 ----------
  function renderOverview() {
    const t = today(), cur = weekOf(t);
    $title.textContent = 'チャート';
    const left = diff(t, examD());
    const cumA = sumTo(actual, cur), cumT = sumTo(target, cur), total = sumTo(target, N);
    const p1 = pct(cumA, cumT), p2 = pct(sumTo(actual, N), total);
    // ウィジェットのように、大きさの違うタイルをすき間なく並べる。並べ方は画面の幅ごとに CSS（.bento）で決める
    return `<div class="bento">
      <section class="tile t-exam"><div class="k">試験まで</div><div class="v num">${left > 0 ? `${left}<small>日</small>` : left === 0 ? '今日' : '終了'}</div><div class="s">${mdw(examD())} 1日目</div></section>
      <section class="tile t-chart"><div class="t-h"><h2>累計の勉強時間</h2><div class="legend"><span><i></i>実績</span><span><i class="t"></i>目標</span></div></div><div class="chart-box"></div></section>
      <section class="tile t-all">${ring(p2 / 100)}<div><div class="k">計画全体</div><div class="v num">${fmtH(sumTo(actual, N))}<small>/${fmtH(total)}h</small></div><div class="s">第${cur}週 / 全${N}週</div></div></section>
      <section class="tile t-cum">${ring(p1 / 100)}<div><div class="k">累計</div><div class="v num">${fmtH(cumA)}<small>/${fmtH(cumT)}h</small></div><div class="s">目標の ${p1}%</div></div></section>
      <section class="tile t-gantt">${ganttHtml(cur)}</section>
    </div>`;
  }

  // グラフは、タイルの大きさに合わせて描く（文字の大きさは変えない）
  function fitChart() {
    const box = ui.tab === 'overview' && $view.querySelector('.chart-box');
    if (!box || !box.clientWidth) return;
    const k = `${box.clientWidth}x${box.clientHeight}`;
    if (box.dataset.k !== k) { box.dataset.k = k; box.innerHTML = chartSvg(weekOf(today()), box.clientWidth, box.clientHeight); }
  }

  function chartSvg(cur, Wd, H) {
    const pl = 34, pr = 8, pt = 8, pb = 20;
    const cumA = [0], total = Math.max(sumTo(target, N), 1);
    for (let w = 1; w <= N; w++) cumA.push(cumA[w - 1] + actual(w));
    const top = Math.max(total, cumA[N]);   // 目標は、左下の0から右上の計画全体（872h）までの直線
    const x = w => pl + (w / N) * (Wd - pl - pr);
    const y = v => pt + (1 - v / top) * (H - pt - pb);
    const grid = [];
    const ticks = [0];
    for (let v = 250; v < top - 60; v += 250) ticks.push(v);
    ticks.push(Math.round(top));
    for (const v of ticks) {
      grid.push(`<line x1="${pl}" x2="${Wd - pr}" y1="${y(v)}" y2="${y(v)}" style="stroke:var(--border);stroke-width:1"/>`);
      grid.push(`<text x="${pl - 6}" y="${y(v) + 3.5}" text-anchor="end" style="fill:var(--faint);font-size:9.5px">${v}</text>`);
    }
    const months = [];
    let last = -1;
    for (let w = 1; w <= N; w++) {
      const m = weekStart(w).getMonth();
      if (m !== last) { months.push(`<text x="${x(w - 1)}" y="${H - 5}" style="fill:var(--faint);font-size:9.5px">${m + 1}月</text>`); last = m; }
    }
    const lt = `${x(0).toFixed(1)},${y(0).toFixed(1)} ${x(N).toFixed(1)},${y(total).toFixed(1)}`;
    const la = cumA.slice(0, cur + 1).map((v, w) => `${x(w).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const ew = examWeek();
    return `<svg viewBox="0 0 ${Wd} ${H}" width="${Wd}" height="${H}" role="img" aria-label="累計の勉強時間。今週まで実績 ${fmtH(cumA[cur])} 時間、目標は計画全体の ${fmtH(total)} 時間まで直線">
        ${grid.join('')}${months.slice(0, 12).join('')}
        <line x1="${x(cur - 0.5)}" x2="${x(cur - 0.5)}" y1="${pt}" y2="${H - pb}" style="stroke:var(--accent);stroke-width:1;stroke-dasharray:2 3;opacity:.6"/>
        ${ew >= 1 && ew <= N ? `<line x1="${x(ew - 0.5)}" x2="${x(ew - 0.5)}" y1="${pt}" y2="${H - pb}" style="stroke:var(--now);stroke-width:1.5;opacity:.7"/>` : ''}
        <polyline points="${lt}" class="c-t" style="fill:none;stroke:var(--faint);stroke-width:1.75;stroke-dasharray:4 3"/>
        <polyline points="${la}" class="c-a" style="fill:none;stroke:var(--accent);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round"/>
        <circle class="c-dot" cx="${x(cur)}" cy="${y(cumA[cur])}" r="3.5" style="fill:var(--accent)"/>
      </svg>`;
  }

  function ganttHtml(cur) {
    const ew = examWeek();
    const cats = [];
    PLAN.gantt.forEach((g, i) => {
      let c = cats.find(x => x.name === g.cat);
      if (!c) cats.push(c = { name: g.cat, rows: [] });
      c.rows.push(i);
    });
    const monthStart = new Set();
    let last = -1;
    const mrow = [];
    for (let w = 1; w <= N; w++) {
      const m = weekStart(w).getMonth();
      if (m !== last) { monthStart.add(w); last = m; mrow.push(`<div class="hd m">${m + 1}月</div>`); }
      else mrow.push('<div class="hd"></div>');
    }
    const cellCls = w => `cell${w === cur ? ' cur' : ''}${monthStart.has(w) ? ' month' : ''}`;
    let html = `<div class="lbl hdl"></div>${mrow.join('')}<div class="lbl hdl">週</div>`;
    for (let w = 1; w <= N; w++) html += `<div class="hd num" style="${w === cur ? 'color:var(--accent);font-weight:700;background:var(--today-col)' : w === ew ? 'color:var(--now);font-weight:700' : ''}">${w}</div>`;
    cats.forEach(c => {
      // 科目名は左に色の帯つきで1回だけ出し、その科目の行をまとめる
      html += `<div class="lbl cat" style="--c:${color(c.name)};grid-row:span ${c.rows.length}"><span>${esc(c.name).replace('情報シ', '情報<wbr>シ').replace('経営・', '経営・<wbr>')}</span></div>`;
      let first = ' g1';
      c.rows.forEach(i => {
        const g = PLAN.gantt[i], s0 = Math.max(1, g.start);   // 棒は、始まりの週のマスから終わりの週まで1本でかく
        html += `<div class="lbl${first}" title="${esc(g.cat)}：${esc(g.label)}（${g.start}〜${g.end}週）"><span>${esc(g.label)}</span></div>`;
        for (let w = 1; w <= N; w++) {
          html += `<div class="${cellCls(w)}${first}">${w === s0 && g.end >= s0 ? `<i class="gbar" style="--c:${color(g.cat)};--n:${Math.min(N, g.end) - s0 + 1}"><b></b></i>` : ''}${g.cat === '大学・試験' && w === ew && /1次/.test(g.label) ? '<i class="exam-mark"></i>' : ''}</div>`;
        }
        first = '';
      });
    });
    return `<div class="t-h"><h2>科目別ガントチャート（目安）</h2></div>
      <div class="gantt-wrap"><div class="gantt">${html}</div></div>`;
  }

  // ---------- ダイアログ ----------
  const $dlg = document.getElementById('dlg');
  const $form = document.getElementById('dlg-form');
  let dlgHandler = null;
  function openDlg(html, handler, cls = '') {
    $dlg.className = cls;
    $form.innerHTML = html;
    dlgHandler = handler;
    $dlg.showModal();
  }
  $form.addEventListener('submit', e => {
    e.preventDefault();
    if (!dlgHandler || dlgHandler('save') !== false) $dlg.close();
  });
  $form.addEventListener('click', e => {
    const b = e.target.closest('[data-dlg]');
    if (!b) return;
    e.preventDefault();
    const act = b.dataset.dlg;
    if (act === 'cancel') { $dlg.close(); return; }
    if (!dlgHandler || dlgHandler(act) !== false) $dlg.close();
  });
  $dlg.addEventListener('click', e => { if (e.target === $dlg) $dlg.close(); });
  const fval = name => $form.elements[name]?.value ?? '';

  function setOv(map, key, value, original) {
    if (value === original) delete map[key]; else map[key] = value;
  }

  function showSetTab(k, focus) {
    $form.querySelectorAll('[data-settab]').forEach(b => {
      const on = b.dataset.settab === k;
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus();
      document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
    });
    $form.querySelector('.set-main').scrollTop = 0;
  }
  $form.addEventListener('click', e => { const b = e.target.closest('[data-settab]'); if (b) showSetTab(b.dataset.settab); });
  $form.addEventListener('keydown', e => {
    const b = e.target.closest('[data-settab]'), step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!b || !step) return;
    e.preventDefault();
    const l = [...$form.querySelectorAll('[data-settab]')];
    showSetTab(l[(l.indexOf(b) + step + l.length) % l.length].dataset.settab, true);
  });

  function openSettings() {
    const st = S.settings;
    const editedN = Object.values(S.ov).reduce((n, m) => n + Object.keys(m).length, 0);
    const isPlace = m => !m.stock && !m.drop;   // 貯めたコマ・消したコマは「移動」に数えない（元に戻すでも消さない）
    const movesN = Object.values(S.moves).filter(isPlace).length;
    // いま表示している週の、動かしたコマ（持ち越しは除く。持ち越しはコマの画面の「持ち越しをやめる」で戻す）
    const wkDays = ui.day ? weekDaysOf(parse(ui.day)) : (ui.calDays && ui.calDays.length === 7 ? ui.calDays : weekDaysOf(today()));
    const wkKeys = new Set(wkDays.map(ymd));
    const wkMoves = Object.keys(S.moves).filter(k => wkKeys.has(k.split('|')[0]) && !S.moves[k].carry && isPlace(S.moves[k]));
    // 設定は「基本・カレンダー・同期・データ」の4つに分ける。隠れている欄も同じフォームの中にあるので、保存はまとめて1回
    const row = (label, sub, ctl, cls = '') => `<label class="set-row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span>${ctl}</label>`;
    const rowBtn = (label, sub, act, txt, cls = '') => `<div class="set-row"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><button class="btn small ${cls}" type="button" data-dlg="${act}" aria-label="${label}">${txt}</button></div>`;
    const sel = (name, list, cur) => `<select name="${name}">${list.map(([v, n]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    const seg = (name, label, list, cur) => `<div class="set-row"><span>${label}</span><div class="set-seg" role="radiogroup" aria-label="${label}">${list.map(([v, n]) => `<label><input type="radio" name="${name}" value="${v}" ${v === cur ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></div>`;
    const swc = (name, on) => `<input class="set-sw" type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}>`;
    const card = (title, body, extra = '') => `<section class="set-card">${title ? `<h3>${title}${extra}</h3>` : ''}${body}</section>`;
    const calRow = (c, on) => `<label class="set-row"><span>${esc(c.name)}</span><input class="set-sw" type="checkbox" role="switch" name="rcal" value="${esc(c.id)}" data-name="${esc(c.name)}" ${on ? 'checked' : ''}></label>`;
    const gerr = !!(S.gsync.err || S.gsync.cerr || S.gsync.xerr);
    const tabs = [
      ['base', '基本', '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'],
      ['cal', 'カレンダー', '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'],
      ['sync', '同期', '<path d="M20 11a8 8 0 0 0-14.3-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.3 4L20 15M20 20v-5h-5"/>'],
      ['data', 'データ', '<ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/>'],
    ];
    const panes = {
      base: card('見た目', seg('design', 'デザイン', [['pop', 'ポップ'], ['std', 'シンプル']], st.design === 'std' ? 'std' : 'pop')
          + seg('theme', '明るさ', [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']], ['light', 'dark'].includes(st.theme) ? st.theme : 'auto'))
        + card('計画', row('学習開始日', '月曜日にする', `<input name="start" type="date" value="${esc(st.start)}">`)
          + row('試験日（1日目）', '', `<input name="exam" type="date" value="${esc(st.exam)}">`)
          + row('90分のコマを25分×3に分ける', '', swc('pomo', st.pomo !== false)))
        + card('財務1問（15分）', row('平日', '', sel('daily', DAILY_TIMES, dailyAt(false))) + row('土日', '', sel('dailyWE', DAILY_TIMES, dailyAt(true)))),
      cal: card('アプリに出すカレンダー', `<div id="calpick">${(st.gcal.read || []).map(c => calRow(c, true)).join('') || '<p class="set-note">まだ選んでいません</p>'}</div>`
          + row('時間割の講義を出さない', '', swc('ghide', st.gcal.hideLect)), '<button class="btn small" type="button" data-dlg="gcals">一覧を読み込む</button>'),
      sync: card('', `<div class="set-stat">${gcalOn() ? `<p class="${gerr ? 'warn' : ''}" data-gsync>${esc(syncNoteText())}</p><button class="btn small" type="button" data-dlg="gsync">今すぐ反映</button>` : '<p class="off">まだつながっていません</p>'}</div>`)
        + `<details class="set-card" ${gcalOn() ? '' : 'open'}><summary>つなぎ先（URLと合言葉）</summary>
          <label class="field"><span>ウェブアプリのURL</span><input name="gurl" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(st.gcal.url)}"></label>
          <label class="field"><span>合言葉</span><input name="gtoken" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(st.gcal.token)}"></label>
          <button class="btn small" type="button" data-dlg="gtest">接続テスト</button></details>
        <details class="set-card"><summary>はじめての準備（パソコンで5分くらい）</summary>
          <ol class="steps">
          <li>連携用スクリプトをコピーする <button class="btn small" type="button" data-dlg="gcopy">スクリプトをコピー</button></li>
          <li><a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">script.google.com</a> で新しいプロジェクトを作り、最初からあるコードを消して貼り付け、保存する</li>
          <li>上の「実行する関数」で <b>setup</b> を選んで「実行」→ 権限を許可する（「確認されていません」と出たら「詳細」→「移動」）。実行ログの<b>合言葉</b>を控える。カレンダー「診断士プラン」もここで作られる</li>
          <li>「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」、実行ユーザー「自分」、アクセス「全員」でデプロイし、<b>URL</b>を控える</li>
          <li>上の「つなぎ先」に URL と合言葉を入れて「接続テスト」→「保存」</li>
        </ol></details>`,
      data: card('バックアップ', rowBtn('記録を書き出す', gcalOn() ? '' : '記録はこの端末の中だけにあります', 'export', '書き出す')
          + rowBtn('記録を読み込む', 'いまの記録と入れ替わる', 'import', '読み込む'))
        + (editedN || movesN ? card('元に戻す', (wkMoves.length ? rowBtn(`${md(wkDays[0])}〜${md(wkDays[6])}に動かしたコマ`, `${wkMoves.length}件`, 'reset-week-moves', '戻す') : '')
          + (movesN ? rowBtn('動かしたコマすべて', `${movesN}件`, 'reset-moves', '戻す') : '')
          + (editedN ? rowBtn('計画の編集', `${editedN}件`, 'reset-ov', '戻す') : '')) : '')
        + card('', rowBtn('記録をすべて消す', '元に戻せません。先に書き出しておくと安全', 'wipe', '消す', 'danger'))
        + `<p class="set-ver">診断士プラン ${APP_VER}</p>`,
    };
    openDlg(`<h2 class="set-h">設定</h2>
      <div class="set-tabs" role="tablist" aria-label="設定の種類">${tabs.map(([k, n, ic], i) => `<button type="button" role="tab" id="set-t-${k}" aria-controls="set-p-${k}" aria-selected="${!i}" tabindex="${i ? -1 : 0}" data-settab="${k}"><svg viewBox="0 0 24 24" aria-hidden="true">${ic}</svg><span>${n}</span>${k === 'sync' && gerr ? '<i class="set-dot" aria-label="うまくいっていません"></i>' : ''}</button>`).join('')}</div>
      <div class="set-main">${tabs.map(([k], i) => `<div class="set-pane" role="tabpanel" id="set-p-${k}" aria-labelledby="set-t-${k}" ${i ? 'hidden' : ''}>${panes[k]}</div>`).join('')}</div>
      <div class="set-foot"><button class="btn" data-dlg="cancel" type="button">キャンセル</button><button class="btn primary" type="submit">保存</button></div>`, act => {
      if (act === 'export') { exportData(); return false; }
      if (act === 'gcopy') {
        fetch('gas/Code.gs', { cache: 'no-cache' }).then(r => r.text())
          .then(t => navigator.clipboard.writeText(t)).then(() => toast('スクリプトをコピーしました'))
          .catch(() => toast('コピーできませんでした'));
        return false;
      }
      if (act === 'gcals') {
        const url = fval('gurl').trim(), token = fval('gtoken').trim();
        if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url) || !token) { showSetTab('sync'); $form.querySelector('[name=gurl]').closest('details').open = true; toast('URL（https://script.google.com/…）と合言葉を入れてください'); return false; }
        const prev = S.settings.gcal;
        const checked = new Set([...$form.querySelectorAll('[name=rcal]:checked')].map(i => i.value));
        S.settings.gcal = { ...prev, url, token };
        toast('読み込んでいます…');
        gcalPost({ op: 'cals' })
          .then(j => {
            if (!j.cals) throw new Error('スクリプトを最新にしてください');
            $form.querySelector('#calpick').innerHTML = j.cals.map(c => calRow(c, checked.has(c.id))).join('') || '<p class="set-note">カレンダーが見つかりません</p>';
            toast('出したいカレンダーをオンにして「保存」');
          })
          .catch(e => toast(`読み込めません：${e.message || e}`))
          .finally(() => { S.settings.gcal = prev; });
        return false;
      }
      if (act === 'gtest' || act === 'gsync') {
        const url = fval('gurl').trim(), token = fval('gtoken').trim();
        if (!/^https:\/\/script\.google(usercontent)?\.com\//.test(url) || !token) { showSetTab('sync'); $form.querySelector('[name=gurl]').closest('details').open = true; toast('URL（https://script.google.com/…）と合言葉を入れてください'); return false; }
        const prev = S.settings.gcal;
        S.settings.gcal = { ...prev, url, token };
        if (act === 'gtest') {
          gcalPost({ ping: true })
            .then(j => toast(`つながりました（カレンダー「${j.calendar}」）`))
            .catch(e => toast(`つながりません：${e.message || e}`))
            .finally(() => { S.settings.gcal = prev; });
        } else {
          persist(); toast('反映しています…');
          cloudLoad().then(() => gcalFlush(true)).then(() => {
            const err = S.gsync.cerr || S.gsync.err;
            toast(err ? `うまくいきませんでした：${err}` : 'Googleカレンダーに反映しました');
          });
        }
        return false;
      }
      if (act === 'import') { importData(); return false; }
      if (act === 'reset-ov') {
        if (!confirm('計画・時間割・ガントチャートの編集を、スプレッドシートの内容に戻します。勉強時間の記録とメモは残ります。')) return false;
        S.ov = blank().ov; save(); render(); toast('元に戻しました'); return;
      }
      if (act === 'reset-week-moves') {
        wkMoves.forEach(k => { delete S.moves[k]; });
        save(); render(); toast(`${md(wkDays[0])}〜${md(wkDays[6])}の移動を元に戻しました`); return;
      }
      if (act === 'reset-moves') {
        if (!confirm('カレンダーで動かしたコマを、すべて時間割どおりの位置に戻します。')) return false;
        Object.keys(S.moves).forEach(k => { if (isPlace(S.moves[k])) delete S.moves[k]; }); save(); render(); toast('元に戻しました'); return;
      }
      if (act === 'wipe') {
        if (!confirm(`勉強時間、チェック、メモ、編集、カレンダーの移動をすべて消します。${gcalOn() ? 'Googleに保管している記録も消えます。' : ''}元に戻せません。先に書き出しておくと安全です。`)) return false;
        const gcal = S.settings.gcal;
        S = blank(); S.settings.gcal = gcal; save(); render(); toast('消しました'); return;
      }
      const start = fval('start'), exam = fval('exam');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(exam)) { showSetTab('base'); toast('日付を入れてください'); return false; }
      const gcal = {
        ...st.gcal,   // 送る期間・コマの色・講義を送るかは設定画面に出さない。入っている値をそのまま使う
        url: fval('gurl').trim(), token: fval('gtoken').trim(),
        read: [...$form.querySelectorAll('[name=rcal]:checked')].map(i => ({ id: i.value, name: i.dataset.name })),
        hideLect: !!$form.elements.ghide.checked,
      };
      // 設定を開いている間に届いた、ほかの端末の記録（睡眠・復習など）を消さないよう、いまの記録に重ねる
      const reconnect = gcal.url !== st.gcal.url || gcal.token !== st.gcal.token;
      S.settings = { ...S.settings, start, exam, theme: fval('theme'), design: fval('design'), pomo: !!$form.elements.pomo.checked, dailyAt: fval('daily'), dailyAtWE: fval('dailyWE'), gcal };
      if (reconnect) {
        // つなぎ先が変わったら、まず保管してある記録を読み込む（空の記録で上書きしないため）。カレンダーは全部送り直す
        S.gsync = { hash: {}, last: 0, err: '', clast: 0, cerr: '' };
        cloudReady = false; cloudOkAt = 0; setBase(null);
        persist(); render(); cloudLoad();
      } else {
        save(); render();
      }
      toast(parse(start).getDay() === 1 ? '保存しました' : '保存しました（開始日が月曜ではありません）');
    }, 'set-dlg');
    const $s = $form.elements.start, $h = $form.querySelector('[name=start]').closest('.set-row').querySelector('small');
    const chk = () => { const bad = $s.value && parse($s.value).getDay() !== 1; $h.classList.toggle('warn', !!bad); };
    $s.addEventListener('input', chk); chk();
  }

  async function exportData() {
    const name = `shindanshi-plan-${ymd(today()).replace(/-/g, '')}.json`;
    const out = { ...S, gsync: undefined, settings: { ...S.settings, gcal: { ...S.settings.gcal, token: '' } } };
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
    try {
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) {
        await navigator.share({ files: [file], title: name });
        return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('書き出しました');
  }

  function importData() {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'application/json,.json';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data || data.v !== 1 || !data.settings) throw new Error('format');
        if (!confirm('今の記録を、読み込んだファイルの内容で置き換えます。')) return;
        const gcal = S.settings.gcal, on = gcalOn();
        S = normalize(data);
        if (on) S.settings.gcal = gcal;   // 書き出したファイルに合言葉は入っていないので、この端末のつなぎ先はそのまま使う
        save(); $dlg.close(); render(); toast('読み込みました');
      } catch (e) { toast('このファイルは読み込めませんでした'); }
    };
    inp.click();
  }

  // ---------- 操作 ----------
  let toastTimer = 0;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  function applyTheme() {
    const th = S.settings.theme;
    if (th === 'light' || th === 'dark') document.documentElement.dataset.theme = th;
    else delete document.documentElement.dataset.theme;
    document.documentElement.dataset.design = S.settings.design === 'std' ? 'std' : 'pop';   // 見た目：ポップ（標準）／シンプル
  }

  $view.addEventListener('mouseover', e => {
    const h = e.target.closest('.dh[data-action="openday"]'), hc = h && matchMedia('(hover: hover)').matches ? [...h.parentNode.querySelectorAll('.dh')].indexOf(h) : -1;
    $view.querySelectorAll('.cal:not(.day) [data-col]').forEach(c => c.classList.toggle('peek', +c.dataset.col === hc));   // 日の見出しに乗せたら、広がる列をうすく光らせる
  });
  $view.addEventListener('mouseleave', () => $view.querySelectorAll('.peek').forEach(c => c.classList.remove('peek')));
  let leaving = null;
  $nav.addEventListener('click', () => {
    if (!closeSheet()) return;
    const to = $nav.dataset.tab, sw = () => { ui.tab = to; ui.scrollNow = to === 'cal'; window.scrollTo(0, 0); render(); };
    if (still()) return sw();
    if (leaving) return;
    // いまの画面を、左下のボタンのほうへ短く引っこめてから切り替える
    const out = { duration: 110, easing: 'ease-in', fill: 'forwards' };
    leaving = ui.tab === 'overview'
      ? [...$view.querySelectorAll('.tile')].map(e => { const d = toNav(e); return e.animate([{}, { opacity: 0, transform: `translate(${d.x}px, ${d.y}px) scale(.94)` }], out); })
      : [$view.animate([{}, { opacity: 0 }], out)];
    setTimeout(() => { const l = leaving; leaving = null; sw(); l.forEach(k => k.cancel()); }, 110);
  });

  // 左のバーの吹き出し。カーソルならアイコンに乗っている間だけ出す（中にボタンがあるものは、吹き出しに乗っている間も）。
  // 押しても出したままにしない。指でタップしたときは、3秒で自分から消える
  const TIP_MS = 3000;
  let tipTimer = 0, tipMouse = false;
  function setTip(k, pin = false) {
    clearTimeout(tipTimer);
    if (k && pin) tipTimer = setTimeout(() => setTip(null), TIP_MS);
    ui.tip = k ? { k, pin } : null;
    $view.querySelectorAll('.rl').forEach(x => {
      const on = x.dataset.tip === k;
      x.classList.toggle('open', on); x.classList.toggle('pin', on && pin);
      x.querySelector('.rl-b').setAttribute('aria-expanded', String(on));
    });
    placeTip();
  }
  function placeTip() {   // 画面の下からはみ出す分だけ上にずらす
    const b = $view.querySelector('.rl.open .rl-tip');
    if (!b) return;
    b.style.setProperty('--up', '0px');
    const rc = b.getBoundingClientRect();
    const over = rc.bottom + 8 - innerHeight;
    b.style.setProperty('--up', `${Math.max(0, Math.min(over, rc.top - 8)).toFixed(0)}px`);
  }
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || drag || rz || mv) return;
    if (ui.tip && ui.tip.pin) return;
    const it = e.target.closest?.('.rl-b') || e.target.closest?.('.rl.act.open');
    if (!it) { if (ui.tip) setTip(null); return; }
    if (e.relatedTarget && it.contains(e.relatedTarget)) return;   // アイコンの中で動いただけ
    setTip(it.closest('.rl').dataset.tip);
  });
  document.documentElement.addEventListener('mouseleave', () => { if (ui.tip && !ui.tip.pin) setTip(null); });
  let tipClosedAt = 0;   // 指で出した吹き出しを閉じるためのタップでは、予定を入れない
  document.addEventListener('pointerdown', e => { tipMouse = e.pointerType === 'mouse'; }, true);
  document.addEventListener('pointerdown', e => { if (ui.tip && !e.target.closest?.('.rl')) { if (ui.tip.pin) tipClosedAt = Date.now(); setTip(null); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.tip) setTip(null); });

  function onAction(el) {
    const a = el.dataset.action;
    if (a === 'tip') {
      if (tipMouse) return;   // カーソルなら、乗せるだけで出ている
      const k = el.closest('.rl').dataset.tip; setTip(ui.tip && ui.tip.k === k && ui.tip.pin ? null : k, true); return;
    }
    if (ui.tip) setTip(a === 'pose' ? ui.tip.k : null, ui.tip.pin);
    if (a === 'draft') { $sheet.querySelector('.es-title')?.focus(); return; }
    if (sheetOpen() && !closeSheet()) return;   // ほかの操作をしたら、シートは閉じる
    switch (a) {
      case 'review': ui.tab = 'review'; ui.rvList = null; window.scrollTo(0, 0); render(); break;
      case 'rvmark': {
        const { b, n, r } = el.dataset, t = ymd(today()), k = Review.key(b, n), st = Review.state(S.settings[k]);
        const fix = !!el.dataset.fix, same = st.last === t && st.result === r && (!fix || st.log.length > 1);
        rvSet(b, n, (fix ? Review.remark : Review.mark)(S.settings[k], t, same ? '' : r));   // もう一度押すと取り消し
        const answered = !same;
        if (ui.tab === 'review') ui.mkN = null;   // 過去問の画面は、まだ付けていない次の問へ
        const editing = ui.rvEdit === `${b}_${n}`, x = `${b}_${n}`;
        ui.rvTrail = [...(ui.rvTrail || []).filter(y => y !== x || editing), ...(answered && !editing ? [x] : [])];
        ui.rvEdit = null;
        save(); render();
        if (answered && !editing && !still()) $view.querySelectorAll(`.rv-flow[data-b="${b[0]}"] .rv-line li`).forEach(li =>   // 次の番号が流れてくる
          li.animate([{ transform: 'translateX(52px)' }, {}], { duration: 320, easing: 'cubic-bezier(.2, .9, .2, 1)' }));
        break;
      }
      case 'rvedit': ui.rvEdit = ui.rvEdit === el.dataset.k ? null : el.dataset.k; render(); break;
      case 'rvpick': ui.rvPick = ui.rvPick === el.dataset.k ? null : el.dataset.k; render(); break;
      case 'rvbook': ui.rvBook = el.dataset.b; ui.rvPick = null; render(); break;
      case 'rvkind': ui.rvKind = el.dataset.k; ui.mkN = null; render(); break;
      case 'mkopen': openMock(el.dataset.b); break;
      case 'mkbook': ui.mkB = el.dataset.b; ui.mkY = Review.mockNext(S.settings, ui.mkB); ui.mkN = null; render(); break;
      case 'mkyear': ui.mkY = +el.dataset.y; ui.mkN = null; render(); break;
      case 'mkpick': ui.mkN = ui.mkN === el.dataset.n ? null : el.dataset.n; render(); break;
      case 'rvprior': {
        const { b, from, to } = el.dataset;
        for (let n = +from; n <= +to; n++) {
          const k = Review.key(b, n);
          if (!Review.state(S.settings[k]).seen) rvSet(b, n, Review.setPrior(S.settings[k], 1));
        }
        save(); render(); break;
      }
      case 'calweek': {
        const v = +el.dataset.v; ui.calOffset = v === 0 ? 0 : ui.calOffset + v; ui.sel.clear(); render(); break;
      }
      case 'slot': openSlot(el.dataset.u, el.dataset.d); break;
      case 'ext': openExt(el.dataset.k, +el.dataset.n); break;
      case 'memo': editMemo(el); break;
      case 'openday': case 'dayjump': ui.day = el.dataset.d; ui.scrollNow = true; render(); break;
      case 'dayshift': ui.day = ymd(addDays(parse(ui.day), +el.dataset.v)); ui.scrollNow = true; render(); break;
      case 'dayback': backToWeek(); ui.scrollNow = true; render(); break;
      case 'quickdone': {
        const uid = el.dataset.u, on = toggleCheck(el.dataset.d, uid);
        render(); if (on) popSlot(uid, el.dataset.d); toast(on ? doneMsg(`記録しました（＋${fmtGain(unitHours(uid))}）`, today()) : '未完了に戻しました'); break;
      }
      case 'slp-h': setSlp(el.dataset.d, { h: +el.dataset.v }); ui.slpEdit = null; render(); break;
      case 'slp-t': ui.slpEdit = el.dataset.d; setSlp(el.dataset.d, { [el.dataset.k]: slpRec(el.dataset.d)[el.dataset.k] ? 0 : 1 }); render(); break;
      case 'pose': togglePose(el.dataset.d); render(); break;
      case 'slp-edit': ui.slpEdit = ui.slpEdit === el.dataset.d ? null : el.dataset.d; render(); break;
      case 'sel-clear': ui.sel.clear(); render(); break;
      case 'sel-done': case 'sel-stock': {
        const list = selectedEvs();
        let n = 0, h = 0;
        list.forEach(x => {
          if (a === 'sel-done' && !x.done) { toggleCheck(x.key, x.uid); n++; h += x.hours; }
          if (a === 'sel-stock' && !x.done && x.hours) { stockIt(x); n++; }
        });
        ui.sel.clear(); save(); render();
        toast(!n ? '変えられるコマがありませんでした' : a === 'sel-done' ? `${n}件を「終わった」にしました（＋${fmtGain(h)}）` : `${n}件を「貯めたコマ」に入れました`);
        break;
      }
      case 'adtoggle': ui.adOpen = !ui.adOpen; render(); break;
      case 'settings': openSettings(); break;
      case 'stock': openStock(); break;
      case 'unmove-week': {
        const keys = new Set((ui.calDays || []).map(ymd));
        Object.keys(S.moves).forEach(k => { if (keys.has(k.split('|')[0]) && !S.moves[k].stock && !S.moves[k].drop) delete S.moves[k]; });
        save(); render(); toast('この週の移動を元に戻しました'); break;
      }
    }
  }
  // 週のメモをその場で書き直す。Enter か、ほかの場所を押すと保存。Esc で取り消し
  function editMemo(btn) {
    const w = +btn.dataset.w, bar = !!btn.closest('.cal-weekbar'), old = weekMemo(w);
    const f = document.createElement(bar ? 'input' : 'textarea');
    f.className = 'wk-memo-in'; f.value = old; f.placeholder = 'メモ'; f.autocomplete = 'off'; f.enterKeyHint = 'done';
    f.setAttribute('aria-label', 'この週のメモ');
    if (!bar) f.rows = 3;
    btn.replaceWith(f); f.focus(); f.setSelectionRange(f.value.length, f.value.length);
    let over = false;
    const finish = keep => {
      if (over) return;
      over = true;
      const v = f.value.trim();
      if (keep && v !== old) { setWk(w, { note: v }); save(); toast('メモを保存しました'); }
      const box = document.createElement('div'); box.innerHTML = memoHtml(w, btn.classList.contains('none') ? btn.textContent : undefined);
      f.replaceWith(box.firstElementChild);
      if (memoLater || !bar || v !== old) { memoLater = false; setTimeout(render, 300); }   // 押した所の操作が終わってから描き直す
    };
    memoDone = () => finish(true);
    f.addEventListener('blur', memoDone);
    f.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); finish(false); }
      else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); finish(true); }
    });
  }
  // iPad などでは、ほかの場所を押しても欄から離れないので、ここで書き終わりにする（そのタップで予定は入れない）
  document.addEventListener('pointerdown', e => { const f = memoIn(); if (f && e.target !== f) { tipClosedAt = Date.now(); memoDone(); } }, true);
  $view.addEventListener('click', e => {
    if (Date.now() - dragEndedAt < 400) return;   // ドラッグを離したときのクリックは無視
    const el = e.target.closest('[data-action]');
    if (el && $view.contains(el) && el.dataset.action === 'slot' && el.closest('.ev.study') && (e.shiftKey || e.metaKey || e.ctrlKey)) {
      // Shift（または ⌘・Ctrl）を押しながらクリック：コマを選ぶ・外す
      const id = `${el.dataset.d}|${el.dataset.u}`;
      const order = ui.adOrder || [], i = order.indexOf(id), j = order.indexOf(ui.selAnchor);
      if (e.shiftKey && i >= 0 && j >= 0 && i !== j && ui.sel.has(ui.selAnchor)) {
        // 終日の段：前に選んだコマから今のコマまで、あいだを全部選ぶ
        order.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(x => ui.sel.add(x));
      } else if (ui.sel.has(id)) ui.sel.delete(id); else ui.sel.add(id);
      ui.selAnchor = id;
      render(); return;
    }
    if (el && $view.contains(el) && el.dataset.action === 'slot' && ui.sel.size) { ui.sel.clear(); }   // ふつうのクリックで選択はやめる
    if (el && $view.contains(el)) { onAction(el); return; }
    const cell = e.target.closest('.cal-body .col, .cal-allday .ad');
    if (cell && ui.tab === 'cal' && ui.calDays && Date.now() - tipClosedAt > 600) {
      // 空いているところを1回タップ（クリック）すると、その30分の枠から25分で新しい予定の吹き出しを出す
      const day = ui.calDays[+cell.dataset.col];
      if (!day) return;
      if (!extOn()) { if (stkCount()) openStock(); return; }   // Google カレンダーをつないでいないときは、貯めたコマだけ入れられる
      tapOpenAt = Date.now();
      if (cell.classList.contains('ad')) { openAdd(day, 9 * 60, true); return; }
      const m = MIN_H * 60 + (e.clientY - cell.getBoundingClientRect().top) / hpx * 60;
      openAdd(day, Math.floor(m / 30) * 30, false);
    }
  });
  $view.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-action]')) { e.preventDefault(); onAction(e.target); }
  });



  // 下へ読み進める（指を上にはらう）と左下のボタンを隠し（スマホだけ）、少しでも戻る（指を下にはらう）と出す。いちばん上・いちばん下では出しておく
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY, dy = y - lastY;
    if (Math.abs(dy) < 6) return;
    const atEdge = y < 40 || y + innerHeight >= document.documentElement.scrollHeight - 4;
    document.body.classList.toggle('bar-hidden', dy > 0 && !atEdge && !sheetOpen() && !$dlg.open);
    lastY = y;
  }, { passive: true });

  // 開きっぱなしでも「今」のコマと日付が進むように
  let lastDay = ymd(today());
  function tick() {
    if (document.hidden || $dlg.open || drag || rz || mv || mk || memoIn() || document.activeElement?.matches('textarea')) return;
    const d = ymd(today());
    if (d !== lastDay && sheetOpen()) return;   // 予定を書いている途中なら、書き終わってから
    if (d !== lastDay && ui.day === lastDay) { ui.day = d; ui.scrollNow = true; }   // 開きっぱなしの「今日」は、日付が変わったら新しい今日へ
    if (ui.tab === 'cal' || d !== lastDay) { lastDay = d; render(); }
  }
  setInterval(tick, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  addEventListener('storage', e => {
    if (e.key === BASE_KEY) { try { base = JSON.parse(e.newValue); } catch (err) { base = null; } }   // 前に合わせた記録も、もう1つの窓とそろえる（ずれると、消した印が戻る）
    if (e.key === KEY && !drag) { S = load(); render(); }
  });

  render();
  if (gcalOn()) cloudLoad();

  // 新しい版が出ていたら、開いたとき・アプリに戻ったときに取りに行き、入れ替わったら読み込み直す
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadCtrl = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadCtrl || reloaded) return;
      reloaded = true;
      // 予定やメモを書いている途中なら、終わるまで待つ
      const go = () => { if (drag || rz || mk || mv || $dlg.open || sheetOpen() || memoIn() || document.querySelector('.finish') || extOpN || cBusy) setTimeout(go, 1000); else location.reload(); };
      go();
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .then(reg => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); }))
      .catch(() => {});
  }
})();
