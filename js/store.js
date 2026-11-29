// store.js — 成績をスマホ内に保存
// 形：{ days: { '2026-11-27': { jouken:[解いた数,正解数], ... } }, kitei: { カードID: { ok, ng, last } }, weak: { 部門: { 種類: [数, 正解] } } }
// 🪤 localStorage は naoto-web.github.io の自作アプリ全部で約5MBを分け合う＝他のアプリでいっぱいだと書けない（11/27 規定の取り込みで発覚）
//    ⇒ 正本は IndexedDB（mjdrill/kv の 'stats'）。起動直後は localStorage の写しで画面を出し、IndexedDB を読んだら差し替える
var Store = (function () {
  var KEY = 'mjdrill_v1';
  var data;
  try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { data = {}; }
  norm();

  function norm() { data.days = data.days || {}; data.kitei = data.kitei || {}; data.weak = data.weak || {}; data.best = data.best || {};
    // 清一色の苦手分析（11/29）：types＝待ちの形ごと[出た回数, 見落とし]／held＝待ちでない牌を手の枚数ごと[出た回数, 余計に選んだ]
    // byW＝待ちの数ごと[解いた, 正解]／mistakes＝まちがえた問題まるごと（新しい順・200問まで）。正解した問題は回数だけ（11/29 Naoto）
    var c = data.chin = data.chin || {};
    c.types = c.types || {}; c.held = c.held || {}; c.byW = c.byW || {}; c.mistakes = c.mistakes || [];
  }
  function db() {
    return new Promise(function (ok, ng) {
      var rq = indexedDB.open('mjdrill', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { ng(rq.error); };
    });
  }
  db().then(function (d) {
    var rq = d.transaction('kv').objectStore('kv').get('stats');
    rq.onsuccess = function () {
      if (rq.result) { data = rq.result; norm(); }
      else save(); // 初回：localStorage にあった記録を IndexedDB へ移す
      if (window.Home && !document.getElementById('view-home').hidden) Home.render();
    };
  }).catch(function () {});

  function save() {
    db().then(function (d) { d.transaction('kv', 'readwrite').objectStore('kv').put(JSON.parse(JSON.stringify(data)), 'stats'); }).catch(function () {});
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // 1問ぶんの記録。sec＝jouken/sheet/tensu/table/kitei、kind＝苦手を数える種類（任意）
  function record(sec, ok, kind) {
    var d = data.days[today()] = data.days[today()] || {};
    var a = d[sec] = d[sec] || [0, 0];
    a[0]++; if (ok) a[1]++;
    if (kind) {
      var w = data.weak[sec] = data.weak[sec] || {};
      var b = w[kind] = w[kind] || [0, 0];
      b[0]++; if (ok) b[1]++;
    }
    save();
  }
  function day(sec, date) { var d = data.days[date || today()]; return (d && d[sec]) || [0, 0]; }
  function total(sec) {
    var s = [0, 0];
    Object.keys(data.days).forEach(function (k) { var a = data.days[k][sec]; if (a) { s[0] += a[0]; s[1] += a[1]; } });
    return s;
  }
  function weak(sec) { return data.weak[sec] || {}; }
  function card(id, ok) {
    var c = data.kitei[id] = data.kitei[id] || { ok: 0, ng: 0, last: '' };
    if (ok) c.ok++; else c.ng++;
    c.last = ok ? 'ok' : 'ng';
    record('kitei', ok);
  }
  function cardInfo(id) { return data.kitei[id] || null; }
  function isWeakCard(id) { var c = data.kitei[id]; return !!c && c.last === 'ng'; }
  function reset() { data = { days: {}, kitei: {}, weak: {}, best: {} }; norm(); save(); }
  // 清一色の1問ぶん：g＝ChinCore.grade の結果、q＝問題、picked＝選んだ牌、ok＝正解か
  function chinLog(g, q, picked, ok) {
    var c = data.chin;
    function add(dst, src) { Object.keys(src).forEach(function (k) { var a = dst[k] = dst[k] || [0, 0]; a[0] += src[k][0]; a[1] += src[k][1]; }); }
    add(c.types, g.types); add(c.held, g.held);
    var wk = q.waits.length >= 4 ? '4面以上' : q.waits.length + '面', b = c.byW[wk] = c.byW[wk] || [0, 0];
    b[0]++; if (ok) b[1]++;
    if (!ok) {
      c.mistakes.unshift({ d: today(), n: q.n, c: q.c.join(''), suit: q.suit, w: q.waits, p: picked, m: g.misses });
      if (c.mistakes.length > 200) c.mistakes.length = 200;
    }
    save();
  }
  function chinStats() { return data.chin; }
  // タイムアタックの自己ベスト（小さいほど良い）。更新したら true
  function best(key) { return data.best[key] || null; }
  function setBest(key, v) {
    var b = data.best[key];
    if (b && b.v <= v.v) return false;
    data.best[key] = v; save(); return true;
  }
  return { chinLog: chinLog, chinStats: chinStats, best: best, setBest: setBest, record: record, day: day, total: total, weak: weak, card: card, cardInfo: cardInfo, isWeakCard: isWeakCard, reset: reset, today: today };
})();
