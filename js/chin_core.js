// chin_core.js — 清一色の待ち当て（11/29 追加）：計算だけ（画面は chin.js・検算は test/chin_test.js を node で）
// 手は1つの色の牌の枚数 c[0..8]（1〜9）で持つ。13枚でテンパイの手を作り、待ちと「どう分けるとアガれるか」を出す
var ChinCore = (function () {
  // 4面子1雀頭の分け方を全部（重複なし）。groups は [[1,1,1],[2,3,4],…] の形（数字は1〜9）
  function stdForms(c) {
    var out = [];
    function rec(c, i, groups, pairDone) {
      while (i < 9 && c[i] === 0) i++;
      if (i === 9) { if (pairDone) out.push(groups.slice()); return; }
      var n = i + 1;
      if (!pairDone && c[i] >= 2) { c[i] -= 2; groups.push([n, n]); rec(c, i, groups, true); groups.pop(); c[i] += 2; }
      if (c[i] >= 3) { c[i] -= 3; groups.push([n, n, n]); rec(c, i, groups, pairDone); groups.pop(); c[i] += 3; }
      if (i <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; groups.push([n, n + 1, n + 2]); rec(c, i, groups, pairDone); groups.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
      }
    }
    rec(c.slice(), 0, [], false);
    // 同じ分け方の重複を消す
    var seen = {};
    return out.filter(function (g) {
      var k = g.map(function (x) { return x.join(''); }).sort().join('|');
      if (seen[k]) return false; seen[k] = 1; return true;
    });
  }
  // 七対子：7種類の対子（同じ牌4枚を2対子とは数えない）
  function isChiitoi(c) {
    var pairs = 0;
    for (var i = 0; i < 9; i++) { if (c[i] === 2) pairs++; else if (c[i] !== 0) return false; }
    return pairs === 7;
  }
  // 14枚のアガリの形：[{ kind:'std'|'chiitoi', groups }]
  function forms(c14) {
    var f = stdForms(c14).map(function (g) { return { kind: 'std', groups: g }; });
    if (isChiitoi(c14)) {
      var g = [];
      for (var i = 0; i < 9; i++) if (c14[i] === 2) g.push([i + 1, i + 1]);
      f.push({ kind: 'chiitoi', groups: g });
    }
    return f;
  }
  // 待ち（数字1〜9）。手の中に4枚ある牌は待ちにならない
  function waits(c13) {
    var w = [];
    for (var i = 0; i < 9; i++) {
      if (c13[i] >= 4) continue;
      var c = c13.slice(); c[i]++;
      if (forms(c).length) w.push(i + 1);
    }
    return w;
  }
  // 「5枚目を待つ」形（4枚持っている牌がもう1枚あればアガリ）＝紛らわしいので出題しない
  function hasFifth(c13) {
    for (var i = 0; i < 9; i++) {
      if (c13[i] !== 4) continue;
      var c = c13.slice(); c[i]++;
      if (stdForms(c).length) return true;
    }
    return false;
  }
  // 出題：rand＝0〜1の乱数を返す関数、n＝手牌の枚数（4・7・10・13。11/29 Naoto：待ちの数でなく枚数で難しさを選ぶ）
  // 1面待ちは簡単すぎるので、4・7枚は3割だけ通す／10・13枚は2面以上
  function make(rand, n) {
    n = n || 13;
    for (var tries = 0; tries < 200000; tries++) {
      var pool = [];
      for (var i = 0; i < 9; i++) for (var k = 0; k < 4; k++) pool.push(i);
      var c = [0, 0, 0, 0, 0, 0, 0, 0, 0];
      for (var j = 0; j < n; j++) { var p = Math.floor(rand() * pool.length); c[pool[p]]++; pool.splice(p, 1); }
      var w = waits(c);
      if (!w.length || hasFifth(c)) continue;
      if (w.length === 1 && (n >= 10 || rand() > 0.3)) continue;
      if (w.length === 2 && n >= 10 && rand() > 0.5) continue; // 多面張の練習なので2面は半分だけ
      return { c: c, n: n, waits: w, suit: Math.floor(rand() * 3) };
    }
    return null;
  }
  // 待ちごとのアガリの形（説明用）
  function explain(q) {
    return q.waits.map(function (n) {
      var c = q.c.slice(); c[n - 1]++;
      return { n: n, forms: forms(c) };
    });
  }
  // 待ち n の「形」（苦手分析用・11/29）：n を足した14枚の分け方で、n が入った面子から決める
  // 雀頭＝単騎／刻子＝シャンポン／順子の真ん中＝カンチャン／順子の端＝両面（12に3・89に7だけペンチャン）／七対子
  // 1つの牌が2つの形で待ちになっていれば両方
  var TYPES = ['単騎', 'シャンポン', '両面', 'カンチャン', 'ペンチャン', '七対子'];
  function waitTypes(c13, n) {
    var c = c13.slice(); c[n - 1]++;
    var set = {};
    forms(c).forEach(function (f) {
      if (f.kind === 'chiitoi') { set['七対子'] = 1; return; }
      f.groups.forEach(function (g) {
        if (g.indexOf(n) < 0) return;
        if (g.length === 2) set['単騎'] = 1;
        else if (g[0] === g[1]) set['シャンポン'] = 1;
        else if (g[1] === n) set['カンチャン'] = 1;
        else if ((g[0] === n && g[2] === 9) || (g[2] === n && g[0] === 1)) set['ペンチャン'] = 1;
        else set['両面'] = 1;
      });
    });
    return TYPES.filter(function (t) { return set[t]; });
  }
  // 1問の採点を集計の形に：types＝形ごと[出た回数, 見落とし]・held＝待ちでない牌を手の枚数ごと[出た回数, 余計に選んだ]・misses＝見落とした牌と形
  function grade(c13, waits, picked) {
    var r = { types: {}, held: {}, misses: [] };
    waits.forEach(function (n) {
      var ts = waitTypes(c13, n), miss = picked.indexOf(n) < 0;
      ts.forEach(function (t) { var a = r.types[t] = r.types[t] || [0, 0]; a[0]++; if (miss) a[1]++; });
      if (miss) r.misses.push({ n: n, types: ts });
    });
    for (var k = 1; k <= 9; k++) {
      if (waits.indexOf(k) >= 0) continue;
      var h = c13[k - 1], b = r.held[h] = r.held[h] || [0, 0];
      b[0]++; if (picked.indexOf(k) >= 0) b[1]++;
    }
    return r;
  }
  return { waitTypes: waitTypes, grade: grade, TYPES: TYPES, stdForms: stdForms, forms: forms, waits: waits, hasFifth: hasFifth, make: make, explain: explain };
})();
if (typeof module !== 'undefined') module.exports = ChinCore;
