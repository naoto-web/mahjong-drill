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
    // 何切るの苦手分析（11/29）：roles＝正解の牌の種類ごと[出た回数, 外した]／picked＝まちがえたときに切った牌の種類の回数
    // back＝[まちがい, うち向聴戻し]／loss＝[受け入れ負けの回数, 損した枚数の合計]／byS＝向聴数ごと[解いた, 正解]／mistakes＝まるごと200問
    // 🔜清一色・何切る・（将来の）雀魂の牌譜のまちがいは、どれも { d:日付, …問題, p:選んだもの } の形で mistakes に残す＝あとでまとめて分析できるように
    var nn = data.nani = data.nani || {};
    nn.roles = nn.roles || {}; nn.picked = nn.picked || {}; nn.back = nn.back || [0, 0]; nn.loss = nn.loss || [0, 0]; nn.byS = nn.byS || {}; nn.mistakes = nn.mistakes || [];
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
  // 何切るの1問ぶん：g＝NaniCore.grade の結果、q＝問題、picked＝切った牌（null＝パス）
  function naniLog(g, q, picked, ok) {
    var nn = data.nani;
    Object.keys(g.roles).forEach(function (k) { var a = nn.roles[k] = nn.roles[k] || [0, 0]; a[0] += g.roles[k][0]; a[1] += g.roles[k][1]; });
    var b = nn.byS[q.sh] = nn.byS[q.sh] || [0, 0]; b[0]++; if (ok) b[1]++;
    if (!ok) {
      nn.back[0]++; if (g.back) nn.back[1]++;
      if (g.loss) { nn.loss[0]++; nn.loss[1] += g.loss; }
      var role = picked === null ? null : g.pickedRole;
      if (role) nn.picked[role] = (nn.picked[role] || 0) + 1;
      var hand = []; q.c.forEach(function (k, i) { for (var j = 0; j < k; j++) hand.push(i); });
      nn.mistakes.unshift({ d: today(), sh: q.sh, hand: hand, best: q.best, p: picked, role: role, back: g.back, loss: g.loss });
      if (nn.mistakes.length > 200) nn.mistakes.length = 200;
    }
    save();
  }
  function naniStats() { return data.nani; }
  // タイムアタックの自己ベスト（小さいほど良い）。更新したら true
  function best(key) { return data.best[key] || null; }
  function setBest(key, v) {
    var b = data.best[key];
    if (b && b.v <= v.v) return false;
    data.best[key] = v; save(); return true;
  }
  return { naniLog: naniLog, naniStats: naniStats, chinLog: chinLog, chinStats: chinStats, best: best, setBest: setBest, record: record, day: day, total: total, weak: weak, card: card, cardInfo: cardInfo, isWeakCard: isWeakCard, reset: reset, today: today };
})();
