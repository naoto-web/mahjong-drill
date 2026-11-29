// nani_core.js — 何切る（牌効率）の計算（11/29 追加・Naoto依頼）。画面は nani.js・検算は test/nani_test.js を node で
// 牌の番号は tiles.js と同じ：0-8 萬子／9-17 筒子／18-26 索子／27東 28南 29西 30北 31白 32發 33中
// 向聴数は一般手（4面子1雀頭）だけで数える（七対子・国士は入れない＝牌効率の練習の定番）
// 正解＝向聴数が進む（戻らない）切り方のうち、受け入れ枚数（自分の手にある分だけ引いた残り枚数）がいちばん多い牌
var NaniCore = (function () {
  // 1つの色（9種）で取れる [面子数, 塔子数] の組を全部（DFS・重複は消す）
  var suitMemo = {};
  function suitOptions(a) {
    var key = a.join('');
    if (suitMemo[key]) return suitMemo[key];
    var best = {};
    function rec(i, m, t) {
      while (i < 9 && a[i] === 0) i++;
      if (i === 9) { best[m + ',' + t] = 1; return; }
      if (a[i] >= 3) { a[i] -= 3; rec(i, m + 1, t); a[i] += 3; }
      if (i <= 6 && a[i + 1] && a[i + 2]) { a[i]--; a[i + 1]--; a[i + 2]--; rec(i, m + 1, t); a[i]++; a[i + 1]++; a[i + 2]++; }
      if (a[i] >= 2) { a[i] -= 2; rec(i, m, t + 1); a[i] += 2; }
      if (i <= 7 && a[i + 1]) { a[i]--; a[i + 1]--; rec(i, m, t + 1); a[i]++; a[i + 1]++; }
      if (i <= 6 && a[i + 2]) { a[i]--; a[i + 2]--; rec(i, m, t + 1); a[i]++; a[i + 2]++; }
      a[i]--; rec(i, m, t); a[i]++; // 浮き牌として捨てる
    }
    rec(0, 0, 0);
    var opts = Object.keys(best).map(function (k) { return k.split(',').map(Number); });
    // 面子・塔子とも少ないだけの組は消す（パレート最適だけ残す）
    opts = opts.filter(function (o) { return !opts.some(function (p) { return p !== o && p[0] >= o[0] && p[1] >= o[1] && (p[0] > o[0] || p[1] > o[1]); }); });
    suitMemo[key] = opts;
    return opts;
  }
  // 雀頭なしでの最大の 2×面子＋塔子（面子＋塔子は4まで）
  function blocks(c) {
    var m0 = 0, t0 = 0;
    for (var z = 27; z < 34; z++) { if (c[z] >= 3) { m0++; if (c[z] === 4) {} } else if (c[z] === 2) t0++; }
    var combos = [[m0, t0]];
    for (var s = 0; s < 3; s++) {
      var o = suitOptions(c.slice(s * 9, s * 9 + 9)), next = [];
      combos.forEach(function (x) { o.forEach(function (y) { next.push([x[0] + y[0], x[1] + y[1]]); }); });
      combos = next;
    }
    var best = 0;
    combos.forEach(function (x) { var m = Math.min(x[0], 4), t = Math.min(x[1], 4 - m); best = Math.max(best, 2 * m + t); });
    return best;
  }
  // 向聴数（-1＝アガリ・0＝テンパイ）。c＝34種の枚数（13枚か14枚）
  function shanten(c) {
    var best = 8 - blocks(c); // 雀頭なし
    for (var i = 0; i < 34; i++) {
      if (c[i] < 2) continue;
      c[i] -= 2;
      var v = 7 - blocks(c);
      c[i] += 2;
      if (v < best) best = v;
    }
    return best;
  }
  // 13枚の受け入れ：向聴数が1つ進む牌と残り枚数
  function ukeire(c13) {
    var s = shanten(c13), tiles = [], total = 0;
    for (var t = 0; t < 34; t++) {
      if (c13[t] >= 4) continue;
      c13[t]++;
      if (shanten(c13) < s) { tiles.push(t); total += 4 - (c13[t] - 1); }
      c13[t]--;
    }
    return { shanten: s, tiles: tiles, total: total };
  }
  // 14枚の打牌候補を全部：[{ t, shanten, tiles, total }]（向聴数の小さい順→受け入れの多い順）
  function analyze(c14) {
    var out = [];
    for (var t = 0; t < 34; t++) {
      if (!c14[t]) continue;
      c14[t]--;
      var u = ukeire(c14);
      c14[t]++;
      out.push({ t: t, shanten: u.shanten, tiles: u.tiles, total: u.total });
    }
    out.sort(function (a, b) { return a.shanten - b.shanten || b.total - a.total || a.t - b.t; });
    return out;
  }
  function bestSet(cands) {
    var b = cands[0];
    return cands.filter(function (x) { return x.shanten === b.shanten && x.total === b.total; }).map(function (x) { return x.t; });
  }

  // 打牌の「役割」（苦手分析用）：孤立字牌／孤立の1・9／孤立の2・8／孤立の中張牌／対子／塔子・くっつき（ほかの牌とつながっている）
  var ROLES = ['孤立字牌', '孤立1・9', '孤立2・8', '孤立3〜7', '対子', '塔子・連結'];
  function role(c14, t) {
    if (c14[t] >= 2) return '対子';
    if (t >= 27) return '孤立字牌';
    var s = Math.floor(t / 9) * 9, n = t - s, linked = false;
    for (var d = -2; d <= 2; d++) { if (d && n + d >= 0 && n + d <= 8 && c14[s + n + d]) linked = true; }
    if (linked) return '塔子・連結';
    return n === 0 || n === 8 ? '孤立1・9' : n === 1 || n === 7 ? '孤立2・8' : '孤立3〜7';
  }

  // 出題：rand＝0〜1の乱数、sh＝向聴数（1・2・3、0＝おまかせ）
  // 紛らわしい問題は出さない：正解は2種類まで・2番目に良い切り方より受け入れが2枚以上多い（向聴数が同じ場合）
  // 🔄11/29 ランダムに配ると字牌が浮いて「孤立字牌を切るだけ」の簡単な問題ばかりになった
  //   ⇒ 字牌は半分に減らした山から配る・正解が孤立字牌の問題は4回に1回だけ通す
  //   ⇒ おまかせの向聴数は最初に1回だけ決める（毎回引き直すと配りやすい3向聴に偏った）
  function make(rand, sh) {
    var target = sh || [1, 1, 2, 2, 3][Math.floor(rand() * 5)];
    for (var tries = 0; tries < 20000; tries++) {
      var wall = [];
      for (var i = 0; i < 34; i++) for (var k = 0; k < 4; k++) if (i < 27 || rand() < 0.5) wall.push(i);
      var c = new Array(34).fill(0);
      for (var j = 0; j < 14; j++) { var p = Math.floor(rand() * wall.length); c[wall[p]]++; wall.splice(p, 1); }
      if (shanten(c) !== target) continue;
      var cands = analyze(c), best = bestSet(cands);
      if (best.length > 2) continue;
      var second = cands.filter(function (x) { return best.indexOf(x.t) < 0; })[0];
      if (second && second.shanten === cands[0].shanten && cands[0].total - second.total < 2) continue;
      if (best.every(function (t) { return role(c, t) === '孤立字牌'; }) && rand() > 0.25) continue;
      return { c: c, sh: target, cands: cands, best: best };
    }
    return null;
  }
  // 1問の採点を集計の形に（苦手分析）：roles＝正解の牌の役割ごと[出た回数, 外した]・back＝向聴戻し・loss＝受け入れの損
  function grade(q, picked) {
    var mine = q.cands.filter(function (x) { return x.t === picked; })[0];
    var ok = q.best.indexOf(picked) >= 0, r = { ok: ok, roles: {}, back: 0, loss: 0, pickedRole: role(q.c, picked) };
    var rl = role(q.c, q.best[0]);
    r.roles[rl] = [1, ok ? 0 : 1];
    if (!ok && mine) {
      if (mine.shanten > q.cands[0].shanten) r.back = 1;
      else r.loss = q.cands[0].total - mine.total;
    }
    return r;
  }
  function counts(tiles) { var c = new Array(34).fill(0); tiles.forEach(function (t) { c[t]++; }); return c; }
  function list(c) { var t = []; c.forEach(function (k, i) { for (var j = 0; j < k; j++) t.push(i); }); return t; }
  return { shanten: shanten, ukeire: ukeire, analyze: analyze, bestSet: bestSet, role: role, ROLES: ROLES, make: make, grade: grade, counts: counts, list: list };
})();
if (typeof module !== 'undefined') module.exports = NaniCore;
