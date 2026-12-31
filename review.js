'use strict';
// 問題集（TACスピード問題集 2027年度版）の復習。○△×の記録から、次に出す問題を決める。
// 記録は settings の「rv_科目_番号」に「261227o,261228x」の形で置く（o＝○、d＝△、x＝×）。
// 先頭が「p1」なら、記録をつけ始める前に1回解いた印。日程は持たず、毎回記録から計算し直すので、決まりを直すと過去の分にも効く。
(function (root) {
  // 章：[名前, 最初の番号, 最後の番号]
  const BOOKS = {
    e: { name: '企業', last: 114, ch: [['全体概要', 1, 7], ['競争戦略', 8, 15], ['成長戦略', 16, 31], ['技術経営', 32, 38], ['国際経営', 39, 39], ['CSR', 40, 41],
      ['組織構造', 42, 51], ['組織行動', 52, 62], ['人的資源管理', 63, 67], ['労働法規', 68, 75], ['マーケの基礎', 76, 77], ['マーケ戦略', 78, 81], ['リサーチ', 82, 84],
      ['購買行動', 85, 89], ['製品戦略', 90, 101], ['価格戦略', 102, 106], ['チャネル', 107, 109], ['プロモーション', 110, 114]] },
    f: { name: '財務', last: 100, ch: [['財務・会計とは', 1, 1], ['財務諸表', 2, 4], ['経営分析', 5, 10], ['管理会計', 11, 22], ['意思決定会計', 23, 31], ['企業財務論', 32, 48],
      ['証券投資論', 49, 62], ['B/S・P/L作成', 63, 78], ['CF計算書', 79, 82], ['原価計算', 83, 88], ['会計規則', 89, 100]] },
  };
  // 始めるセットの順（科目, 最初, 最後）。企業と財務を交互に
  const SETS = [['f', 49, 55], ['e', 68, 75], ['f', 56, 62], ['e', 52, 62], ['f', 11, 16], ['e', 16, 23], ['f', 17, 22], ['e', 8, 15], ['f', 5, 10], ['e', 24, 31],
    ['f', 1, 4], ['e', 1, 7], ['f', 23, 31], ['e', 32, 41], ['f', 32, 40], ['e', 42, 51], ['f', 41, 48], ['e', 63, 67], ['f', 63, 70], ['e', 76, 84],
    ['f', 71, 78], ['e', 85, 93], ['f', 79, 82], ['e', 94, 101], ['f', 83, 88], ['e', 102, 109], ['f', 89, 94], ['e', 110, 114], ['f', 95, 100]];

  // 過去問（令和の年度ごと）：[最後の問の番号, { 設問に分かれている問: 設問の数 }]。公式の「正解・配点」から写す。
  // 記録は問題集と同じ形で「rv_e6_12」（企業・令和6年度・第12問）、設問は「rv_e6_38-1」
  // order＝解く順。令和8年度（3科目は7も）は、試験前に本番と同じ形で解くので最後
  const MOCKS = {
    e: { name: '企業', s: 2, order: [6, 5, 4, 3, 2, 7, 8], years: {
      6: [40, { 38: 2 }],
      5: [37, { 31: 2, 32: 2, 35: 2, 36: 2 }],
      4: [37, { 4: 2, 29: 2, 32: 2, 34: 2 }],
      3: [38, { 32: 2, 35: 2, 38: 2 }],
      2: [37, { 29: 2, 32: 2, 34: 2, 37: 2 }],
      7: [39, { 29: 2, 32: 2 }],
      8: [41, {}] } },
    f: { name: '財務', s: 0, order: [6, 5, 4, 3, 2, 7, 8], years: {
      6: [24, { 12: 2 }],
      5: [23, { 12: 2, 15: 2 }],
      4: [23, { 12: 2, 13: 2 }],
      3: [23, { 10: 2, 22: 2 }],
      2: [24, { 21: 2 }],
      7: [24, { 20: 2 }],
      8: [24, { 11: 2 }] } },
    k: { name: '経済', s: 1, order: [6, 5, 4, 3, 2, 7, 8], years: {
      6: [22, { 11: 2, 16: 2, 20: 2 }],
      5: [22, { 8: 2, 10: 2, 11: 2 }],
      4: [21, { 6: 2, 7: 2, 15: 2, 16: 2 }],
      3: [23, { 5: 2, 6: 2 }],
      2: [23, { 4: 2, 6: 2 }],
      7: [20, { 7: 2, 10: 2, 11: 2, 15: 2, 18: 2 }],
      8: [25, {}] } },
    u: { name: '運営', s: 3, order: [7, 6, 5, 4, 3, 8], years: {
      7: [41, { 12: 2, 28: 2, 40: 2 }],
      6: [43, { 7: 2 }],
      5: [40, { 15: 2, 28: 2, 29: 2, 38: 2 }],
      4: [41, { 2: 2, 28: 2, 39: 2 }],
      3: [42, { 4: 2, 30: 2 }],
      8: [43, { 18: 2 }] } },
    j: { name: '情報', s: 4, order: [7, 6, 5, 4, 3, 8], years: {
      7: [25, {}],
      6: [24, { 10: 2 }],
      5: [25, {}],
      4: [25, {}],
      3: [25, {}],
      8: [25, {}] } },
    h: { name: '法務', s: 5, order: [7, 6, 5, 4, 3, 8], years: {
      7: [24, { 6: 2 }],
      6: [24, { 7: 2 }],
      5: [21, { 5: 2, 6: 2, 16: 2, 17: 2 }],
      4: [22, { 5: 2, 6: 2, 17: 2 }],
      3: [20, { 7: 2, 16: 2, 17: 2, 18: 2, 20: 2 }],
      8: [24, { 10: 2 }] } },
    c: { name: '中小', s: 6, order: [7, 6, 5, 8], years: {
      7: [30, { 4: 2, 16: 2, 20: 2, 21: 3, 22: 2, 23: 2, 24: 2, 25: 2, 26: 2, 29: 2, 30: 2 }],
      6: [25, { 2: 2, 4: 2, 9: 2, 10: 2, 15: 2, 17: 3, 18: 2, 19: 2, 20: 2, 21: 3, 22: 3, 23: 2, 24: 2, 25: 2 }],
      5: [28, { 10: 2, 12: 2, 18: 2, 19: 3, 20: 2, 21: 2, 22: 2, 23: 2, 24: 2, 25: 2, 26: 2, 27: 2, 28: 2 }],
      8: [32, { 8: 2, 15: 2, 16: 2, 19: 2, 22: 2, 27: 3, 29: 2, 31: 2, 32: 2 }] } },
  };

  // FSRS-4.5 の既定値
  const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
  const FACTOR = 19 / 81;
  const RULE = { target: 0.85, examTarget: 0.9, examFrom: '2027-06-01', max: 60, cap: 15, weak: 3, weakGap: 3, setEvery: 2 };

  const DAY = 86400000;
  const num = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
  const short = s => s.slice(2).replace(/-/g, '');
  const long = s => `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
  const key = (b, n) => `rv_${b}_${n}`;
  const clamp = (x, a, z) => Math.max(a, Math.min(z, x));
  const G = { x: 1, d: 2, o: 3 };

  function parse(str) {
    let prior = 0; const log = [];
    String(str || '').split(',').forEach(t => {
      if (/^p\d+$/.test(t)) prior = +t.slice(1);
      else if (/^\d{6}[odx]$/.test(t)) log.push({ d: long(t), r: t[6] });
    });
    log.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    return { prior, log };
  }
  const format = c => [...(c.prior ? [`p${c.prior}`] : []), ...c.log.map(x => short(x.d) + x.r)].join(',');
  // その日の結果を入れる（同じ日は置き換え。r が '' なら消す）
  function mark(str, date, r) {
    const c = parse(str);
    c.log = c.log.filter(x => x.d !== date);
    if (r) c.log.push({ d: date, r });
    c.log.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
    return format(c);
  }
  // 過去問の直し：解いたのと同じ日に直しても、1回目の結果は消さない
  function remark(str, date, r) {
    const c = parse(str), one = c.log[0];
    if (!one || one.d !== date) return mark(str, date, r);
    c.log = [one, ...(r ? [{ d: date, r }] : [])];
    return format(c);
  }
  function setPrior(str, n) { const c = parse(str); c.prior = n; return format(c); }

  const recall = (t, S) => Math.pow(1 + FACTOR * t / S, -0.5);
  const gap = (r, S) => S / FACTOR * (Math.pow(r, -2) - 1);
  const targetOn = date => (date >= RULE.examFrom ? RULE.examTarget : RULE.target);

  // 1問の今の状態。k は自動調整の倍率
  function state(str, k = 1) {
    const c = parse(str);
    let S = 0, D = 0, last = 0, xs = 0, streak = 0, seen = c.prior;
    const tries = [];   // 3回目以降の結果（自動調整の材料）
    c.log.forEach(e => {
      const g = G[e.r], day = num(e.d);
      if (!S) { S = W[g - 1]; D = clamp(W[4] - (g - 3) * W[5], 1, 10); }
      else {
        if (seen >= 3) tries.push({ d: e.d, ok: e.r === 'o' });
        const R = recall(Math.max(0, day - last), S);
        S = g === 1
          ? Math.min(S, W[11] * Math.pow(D, -W[12]) * (Math.pow(S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R)))
          : S * (1 + Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) * (Math.exp(W[10] * (1 - R)) - 1) * (g === 2 ? W[15] : 1));
        D = clamp(W[7] * W[4] + (1 - W[7]) * (D - W[6] * (g - 3)), 1, 10);
      }
      S = Math.max(S, 0.1);
      last = day; seen++;
      if (e.r === 'x') { xs++; streak = 0; } else if (e.r === 'o') streak++; else streak = 0;
    });
    const weak = xs >= RULE.weak && streak < 3;
    const end = c.log[c.log.length - 1];
    let due = null;
    if (end) {
      let days;
      if (end.r === 'x' || seen <= 2) days = 1;   // ×は翌日。初めての問題は翌日と、その翌日
      else days = clamp(Math.round(gap(targetOn(end.d), S) * k), 1, RULE.max);
      if (weak) days = Math.min(days, RULE.weakGap);
      due = iso(last + days);
    }
    return { prior: c.prior, log: c.log, seen, S, D, due, weak, last: end ? end.d : '', result: end ? end.r : '', tries };
  }

  const cards = rec => Object.entries(BOOKS).flatMap(([b, bk]) => Array.from({ length: bk.last }, (_, i) => ({ b, n: i + 1, str: rec[key(b, i + 1)] || '' })));

  // 自動調整：直近50回の○の割合が80%未満なら間隔を縮め、90%超なら延ばす（30回たまってから）
  function factor(rec) {
    const t = cards(rec).filter(c => c.str).flatMap(c => state(c.str).tries).sort((a, b) => (a.d < b.d ? -1 : 1)).slice(-50);
    if (t.length < 30) return 1;
    const p = t.filter(x => x.ok).length / t.length;
    return p < 0.8 ? 0.8 : p > 0.9 ? 1.25 : 1;
  }

  // 今日出す問題。done＝今日もう解いた分、todo＝これから（上限まで）、over＝あふれた数
  function queue(rec, today) {
    const k = factor(rec), t = num(today);
    const all = cards(rec).map(c => ({ ...c, st: state(c.str, k) }));
    const at = new Map(all.map(c => [key(c.b, c.n), c]));
    const done = all.filter(c => c.st.last === today);
    const due = all.filter(c => c.st.due && c.st.last !== today && num(c.st.due) <= t);
    const R = c => recall(t - num(c.st.last), c.st.S);
    const rank = c => (c.st.result === 'x' ? 0 : c.st.weak ? 1 : 2);
    due.sort((a, b) => rank(a) - rank(b) || R(a) - R(b));
    // まだ記録のないセット：始めたセットの残りを先に出し、新しいセットは2日に1つ
    const sets = SETS.map(([b, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => at.get(key(b, from + i))));
    const started = c => c.st.log.length > 0;
    const first = s => Math.min(...s.filter(started).map(c => num(c.st.log[0].d)));
    const open = sets.filter(s => s.some(started) && s.some(c => !started(c)));
    const fresh = open.flatMap(s => s.filter(c => !started(c)));
    const lastStart = Math.max(-Infinity, ...sets.filter(s => s.some(started)).map(first));
    if (!open.length && t - lastStart >= RULE.setEvery) {
      const next = sets.find(s => !s.some(started));
      if (next) fresh.push(...next);
    }
    const list = [...due, ...fresh];
    const room = Math.max(0, RULE.cap - done.length);
    return { done, todo: list.slice(0, room), over: Math.max(0, list.length - room), k };
  }

  // コマの最中に流す番号：その科目の、今日が期限の分 → まだ記録のない分（セットの順）→ 先の分を早い順に。上限なし
  function stream(rec, today, book, n = 12) {
    const k = factor(rec), t = num(today);
    const all = cards(rec).filter(c => c.b === book).map(c => ({ ...c, st: state(c.str, k) }));
    const at = new Map(all.map(c => [c.n, c]));
    const rank = c => (c.st.result === 'x' ? 0 : c.st.weak ? 1 : 2);
    const R = c => recall(t - num(c.st.last), c.st.S);
    const left = all.filter(c => c.st.last !== today);
    const due = left.filter(c => c.st.due && num(c.st.due) <= t).sort((a, b) => rank(a) - rank(b) || R(a) - R(b));
    const fresh = SETS.filter(s => s[0] === book).flatMap(([, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => at.get(from + i))).filter(c => !c.st.due && c.st.last !== today);
    const later = left.filter(c => c.st.due && num(c.st.due) > t).sort((a, b) => num(a.st.due) - num(b.st.due) || a.n - b.n);
    return { done: all.filter(c => c.st.last === today), next: [...due, ...fresh, ...later].slice(0, n) };
  }

  // ---------- 過去問 ----------
  const mockNos = (b, y) => { const [last, sub] = MOCKS[b].years[y]; return Array.from({ length: last }, (_, i) => i + 1).flatMap(n => (sub[n] ? Array.from({ length: sub[n] }, (_, j) => `${n}-${j + 1}`) : [String(n)])); };
  const mockYears = b => MOCKS[b].order;
  // その年度の全部の問。first＝1回目に○だった数
  function mock(rec, b, y) {
    const list = mockNos(b, y).map(n => ({ b: b + y, n, st: state(rec[key(b + y, n)]) }));
    return { list, left: list.filter(c => !c.st.last), first: list.filter(c => c.st.log.length && c.st.log[0].r === 'o').length };
  }
  // 次に入れる年度：全部は入れ終わっていない、いちばん先の年度
  const mockNext = (rec, b) => { const ys = mockYears(b); return ys.find(y => mock(rec, b, y).left.length) || ys[0]; };
  // 直しのコマに流す番号：1回でも△か×になった問だけ。今日が期限の分（×が先）→ まだ先の分を早い順に
  function mockStream(rec, today, b, n = 12) {
    const all = mockYears(b).flatMap(y => mock(rec, b, y).list).filter(c => c.st.log.some(e => e.r !== 'o'));
    const fixed = c => c.st.log.length > 1 && c.st.last === today, t = num(today);   // 解いた日の○△×は、直しに数えない
    const left = all.filter(c => !fixed(c)), late = c => num(c.st.due) > t && c.st.last !== today;
    left.sort((p, q) => late(p) - late(q) || (late(p) ? num(p.st.due) - num(q.st.due) : (q.st.result === 'x') - (p.st.result === 'x')));
    return { done: all.filter(fixed), next: left.slice(0, n) };
  }

  const api = { BOOKS, MOCKS, mock, mockYears, mockNext, mockStream, SETS, RULE, key, parse, mark, remark, setPrior, state, factor, queue, stream };
  if (typeof module !== 'undefined') module.exports = api; else root.Review = api;
})(this);
