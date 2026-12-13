// store.js — 成績をスマホ内に保存
// 形：{ days: { '2026-11-27': { jouken:[解いた数,正解数], ... } }, kitei: { カードID: { ok, ng, last } }, weak: { 部門: { 種類: [数, 正解] } } }
// 🪤 localStorage は naoto-web.github.io の自作アプリ全部で約5MBを分け合う＝他のアプリでいっぱいだと書けない（11/27 規定の取り込みで発覚）
//    ⇒ 正本は IndexedDB（mjdrill/kv の 'stats'）。起動直後は localStorage の写しで画面を出し、IndexedDB を読んだら差し替える
var Store = (function () {
  var KEY = 'mjdrill_v1';
  // 12/14 1:38までにシート「解いた記録」に残っていたウザク本のまちがい（問題番号:切った牌の番号・古い順）＝fillBookNg が使う（norm より前に置く）
  var OLD_NG = '30:18 17:22 3:22 24:17 5:22 20:18 23:6 37:17 112:14 90:3 116:23 124:4 58:12 117:2 48:19 114:9 101:15 63:23 74:24 61:23 167:5 53:22';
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
    // ウザク本（11/29）：問題番号ごと { n:解いた回数, ok:正解回数, last:'ok'|'ng', d:最後に解いた日, p:最後に切った牌 }
    data.book = data.book || {};
    // ウザク本の自分のメモ（11/30 Naoto）：問題番号ごと { t:本文, d:書いた日時 }。本の赤ペンのメモを直したものもここ。成績と一緒にシートの「まるごと」にも入る（クロコはそこで読める）
    data.bookNote = data.bookNote || {};
    // ウザク本の「消した候補」（12/4 Naoto：さすがにない打牌を選択肢から消す・次に出たときも消えたまま）：問題番号ごと ['4','13r'…]＝牌の番号（0〜33）＋赤5は r
    data.bookHide = data.bookHide || {};
    return fillBookNg();
  }
  // 🆕12/14 Naoto「昔の分も解いた記録のシートから埋めて」：OLD_NG（ファイルの先頭）を使う
  //  埋めるのは「アプリのまちがい回数 − 牌まで残っている回数」の分だけ、古いほうから＝何回動いても二重にならない
  function fillBookNg() {
    var old = {}, changed = false;
    OLD_NG.split(' ').forEach(function (s) { var a = s.split(':'); (old[a[0]] = old[a[0]] || []).push(a[1]); });
    Object.keys(old).forEach(function (no) {
      var b = data.book[no]; if (!b) return;
      var miss = Math.min(old[no].length, b.n - b.ok - (b.ngN || 0));
      if (miss <= 0) return;
      b.ng = b.ng || {};
      old[no].slice(0, miss).forEach(function (k) { b.ng[k] = (b.ng[k] || 0) + 1; });
      b.ngN = (b.ngN || 0) + miss; changed = true;
    });
    return changed;
  }
  function db() {
    return new Promise(function (ok, ng) {
      var rq = indexedDB.open('mjdrill', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { ng(rq.error); };
    });
  }
  // 11/29〜 シートへの自動保存（sync.js）：1問ごとの記録＝ev を Sync へ渡す／save のたびに Sync.changed（まるごとを送る合図）
  var readyFns = [], isReady = false, lastEv = null;
  function setReady() { isReady = true; readyFns.splice(0).forEach(function (f) { f(); }); }
  db().then(function (d) {
    var rq = d.transaction('kv').objectStore('kv').get('stats');
    rq.onsuccess = function () {
      if (rq.result) { data = rq.result; if (norm()) save(); }
      else save(true); // 初回：localStorage にあった記録を IndexedDB へ移す
      if (window.Home && !document.getElementById('view-home').hidden) Home.render();
      setReady();
    };
    rq.onerror = setReady;
  }).catch(function (e) { UI.toast('成績が読めません：' + e); setReady(); });

  function save(quiet) {
    db().then(function (d) { d.transaction('kv', 'readwrite').objectStore('kv').put(JSON.parse(JSON.stringify(data)), 'stats'); })
      .catch(function (e) { UI.toast('成績を保存できません：' + e); });
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} // 写しなので満杯でも構わない
    if (!quiet && window.Sync) Sync.changed();
  }
  function stamp() {
    var d = new Date();
    return today() + ' ' + [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (x) { return String(x).padStart(2, '0'); }).join(':');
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
    lastEv = { t: stamp(), s: sec, ok: !!ok, k: kind || '' }; // 清一色・何切る・規定は、このあと chinLog などが x（中身）や k を足す
    if (window.Sync) Sync.event(lastEv);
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
    if (lastEv) lastEv.k = id;
  }
  function cardInfo(id) { return data.kitei[id] || null; }
  function isWeakCard(id) { var c = data.kitei[id]; return !!c && c.last === 'ng'; }
  function reset() { var notes = data.bookNote, hide = data.bookHide; data = { days: {}, kitei: {}, weak: {}, best: {}, bookNote: notes, bookHide: hide }; norm(); save(); } // ウザク本の問題（syncの写し）と追加メモは消えない＝成績だけ
  // 清一色の1問ぶん：g＝ChinCore.grade の結果、q＝問題、picked＝選んだ牌、ok＝正解か
  function chinLog(g, q, picked, ok) {
    var c = data.chin;
    function add(dst, src) { Object.keys(src).forEach(function (k) { var a = dst[k] = dst[k] || [0, 0]; a[0] += src[k][0]; a[1] += src[k][1]; }); }
    add(c.types, g.types); add(c.held, g.held);
    var wk = q.waits.length >= 4 ? '4面以上' : q.waits.length + '面', b = c.byW[wk] = c.byW[wk] || [0, 0];
    b[0]++; if (ok) b[1]++;
    var mk = { d: today(), n: q.n, c: q.c.join(''), suit: q.suit, w: q.waits, p: picked, m: g.misses };
    if (lastEv && lastEv.s === 'chin') lastEv.x = mk; // シートには正解した問題も残す（スマホにはまちがいだけ）
    if (!ok) {
      c.mistakes.unshift(mk);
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
    var role = picked === null ? null : g.pickedRole;
    var hand = []; q.c.forEach(function (k, i) { for (var j = 0; j < k; j++) hand.push(i); });
    var mk = { d: today(), sh: q.sh, hand: hand, best: q.best, p: picked, role: role, back: g.back, loss: g.loss };
    if (lastEv && lastEv.s === 'nani') lastEv.x = mk;
    if (!ok) {
      nn.back[0]++; if (g.back) nn.back[1]++;
      if (g.loss) { nn.loss[0]++; nn.loss[1] += g.loss; }
      if (role) nn.picked[role] = (nn.picked[role] || 0) + 1;
      nn.mistakes.unshift(mk);
      if (nn.mistakes.length > 200) nn.mistakes.length = 200;
    }
    save();
  }
  function naniStats() { return data.nani; }
  // ウザク本の1問ぶん：no＝問題番号、picked＝切った牌（null＝パス）、ans＝本の正解
  function bookLog(no, picked, ans, ok) {
    record('uzaku', ok);
    // 🔄11/30 シートで読めるように「1s」「8p」の書き方も足す（p・ans は牌の番号0〜33・パスは null）
    function code(t) { return t === null ? 'パス' : (t % 9 + 1) + 'mpsz'[Math.floor(t / 9)]; }
    if (lastEv) { lastEv.k = 'Q' + String(no).padStart(3, '0'); lastEv.x = { no: no, p: picked, ans: ans, pick: code(picked), book: code(ans) }; }
    var b = data.book[no] = data.book[no] || { n: 0, ok: 0 };
    b.n++; if (ok) b.ok++; b.last = ok ? 'ok' : 'ng'; b.d = today(); b.p = picked;
    // 🆕12/14 Naoto「間違いの時は何を選んだのか表示」：まちがえた（パス含む）ときに切った牌の回数＝ng { '牌の番号' or 'pass': 回数 }。この日より前のまちがいは中身が残っていない＝b.ngN との差で出す
    if (!ok) { b.ng = b.ng || {}; var k = picked === null ? 'pass' : String(picked); b.ng[k] = (b.ng[k] || 0) + 1; b.ngN = (b.ngN || 0) + 1; }
    save();
  }
  function bookStats() { return data.book; }
  // 🔄11/30 Naoto「既存のメモを修正できる形に」：本の赤ペンのメモを直したものもここ（null＝まだ直していない→赤ペンのまま・''＝消した）
  function bookNote(no) { var n = data.bookNote[no]; return n ? n.t : null; }
  function setBookNote(no, t) { data.bookNote[no] = { t: String(t || '').trim(), d: stamp() }; save(); }
  function bookHide(no) { return (data.bookHide[no] || []).slice(); }
  function setBookHide(no, list) { if (list.length) data.bookHide[no] = list; else delete data.bookHide[no]; save(); }
  // タイムアタックの自己ベスト（小さいほど良い）。更新したら true
  function best(key) { return data.best[key] || null; }
  function setBest(key, v) {
    var b = data.best[key];
    if (b && b.v <= v.v) return false;
    data.best[key] = v; save(); return true;
  }
  // シートとのやりとり用（sync.js）
  function dump() { return data; }
  function replace(obj) { data = obj || {}; norm(); save(); }
  function count(obj) { var n = 0, ds = (obj || data).days || {}; Object.keys(ds).forEach(function (k) { Object.keys(ds[k]).forEach(function (s) { n += ds[k][s][0] || 0; }); }); return n; }
  function whenReady(f) { if (isReady) f(); else readyFns.push(f); }
  return { bookLog: bookLog, bookStats: bookStats, bookNote: bookNote, setBookNote: setBookNote, bookHide: bookHide, setBookHide: setBookHide, dump: dump, replace: replace, count: count, whenReady: whenReady, naniLog: naniLog, naniStats: naniStats, chinLog: chinLog, chinStats: chinStats, best: best, setBest: setBest, record: record, day: day, total: total, weak: weak, card: card, cardInfo: cardInfo, isWeakCard: isWeakCard, reset: reset, today: today };
})();
