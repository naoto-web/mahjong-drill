// nani.js — 🀫何切るタブ：牌効率（11/29 追加・Naoto依頼）
// 14枚から切る牌をタップで選ぶ → 下のボタンで決定。正解＝向聴数が進む切り方のうち受け入れ枚数がいちばん多い牌（一般手で数える）
// 操作は清一色タブと同じ（触れた瞬間に選ぶ・ボタン1つ＝パス／決定／次へ・画面下に固定）。練習／タイムアタック5問・10問／📊分析
var Nani = (function () {
  var C = NaniCore;
  var LEVELS = [[0, 'おまかせ'], [1, '1向聴'], [2, '2向聴'], [3, '3向聴']], PENALTY = 10;
  var sh = 0, mode = 'p', q = null, pick = null, done = false, judgedAt = 0, busy = false;
  var ta = null, timer = null;

  function fmtSec(s) { return s.toFixed(1) + '秒'; }
  function bestKey() { return 'nani_' + sh + '_' + mode; }
  function mainLabel() {
    if (done) return mode !== 'p' && ta.i + 1 >= ta.total ? '結果を見る' : '次へ ▶';
    return pick === null ? 'パス（答えを見る）' : 'これを切る';
  }
  function newQ() { q = C.make(Math.random, sh); pick = null; done = false; }
  function choiceCols(n) { return n <= 8 ? 4 : n <= 12 ? 6 : 7; } // book.js も使う
  function shName(s) { return s === 0 ? 'テンパイ' : s + '向聴'; }

  // 📕ウザク本（11/29）はモードの1つ＝中身は book.js。ウザク本のときは向聴数の選択は出さない
  function chipsHtml() {
    var h = mode === 'b' ? '' : '<div class="chips">' + LEVELS.map(function (l) { return '<button data-sh="' + l[0] + '"' + (l[0] === sh ? ' class="on"' : '') + '>' + l[1] + '</button>'; }).join('') + '</div>';
    h += '<div class="seg chin-mode">' + [['p', '練習'], ['5', '⏱ 5問'], ['10', '⏱ 10問'], ['b', '📕 本'], ['a', '📊 分析']].map(function (m) {
      return '<button data-mode="' + m[0] + '"' + (m[0] === mode ? ' class="on"' : '') + '>' + m[1] + '</button>'; }).join('') + '</div>';
    return h;
  }

  function render() {
    stopTick();
    var root = document.getElementById('naniBody');
    var h = chipsHtml();
    if (mode === 'b') { Book.render(root, h); return; }
    if (mode === 'a') { root.innerHTML = h + Book.analysisHtml() + analysisHtml(); return; }
    if (mode !== 'p' && (!ta || ta.state === 'ready')) { root.innerHTML = h + readyHtml(); return; }
    if (mode !== 'p' && ta.state === 'end') { root.innerHTML = h + endHtml(); return; }
    if (!q) newQ();
    h += '<div class="card nani-card' + (done ? '' : ' mid-q') + '">';
    if (mode !== 'p') h += '<div class="ta-bar"><b>' + (ta.i + 1) + ' / ' + ta.total + '問</b><span id="taTime">' + fmtSec(elapsed()) + '</span></div>';
    h += '<div class="meta">何を切る？（' + q.sh + '向聴・受け入れがいちばん多い牌）</div>';
    // 14枚＝横1列（🔄11/29 Naoto「一列に」・そのまま選ぶ牌）
    h += '<div class="nani-pick">';
    C.list(q.c).forEach(function (t, i) {
      var cls = pick === t ? 'on' : '';
      if (done) cls = q.best.indexOf(t) >= 0 ? (pick === t ? 'hit' : 'miss') : pick === t ? 'extra' : '';
      h += '<button type="button" data-t="' + t + '" data-i="' + i + '" class="' + cls + '">' + Tiles.one(t) + '</button>';
    });
    h += '</div>';
    // 選ぶボタン＝手牌の下・画面のまん中に大きく（🔄11/29 Naoto「選択肢は真ん中のエリアに押しやすいように」）。同じ牌は1つにまとめる
    if (!done) {
      var uniq = C.list(q.c).filter(function (t, i, a) { return a.indexOf(t) === i; });
      h += '<div class="nani-choice" style="--c:' + choiceCols(uniq.length) + '">' + uniq.map(function (t) {
        return '<button type="button" data-t="' + t + '"' + (pick === t ? ' class="on"' : '') + '>' + Tiles.one(t) + '</button>'; }).join('') + '</div>';
    }
    if (done) h += resultHtml();
    h += '</div><div class="chin-bar"><button id="nMain" class="primary chin-main">' + mainLabel() + '</button></div>';
    root.innerHTML = h;
    if (mode !== 'p' && !done) startTick();
  }

  function resultHtml() {
    var ok = pick !== null && q.best.indexOf(pick) >= 0, pass = pick === null;
    var mine = pass ? null : q.cands.filter(function (x) { return x.t === pick; })[0], top = q.cands[0];
    var sub = '';
    if (!ok && mine) sub = mine.shanten > top.shanten ? '向聴戻し（' + shName(mine.shanten) + 'になる）' : '受け入れ ' + (top.total - mine.total) + '枚の損';
    var h = '<div class="chin-judge ' + (ok ? 'ok' : pass ? 'pass' : 'ng') + '"><div class="cj-big">' + (ok ? '⭕ 正解！' : pass ? '⏭ パス' : '❌ 不正解') + '</div>' +
      '<div class="cj-sub">正解 ' + q.best.map(function (t) { return tileName(t); }).join('・') + '切り（' + top.total + '枚）' + (sub ? '　' + sub : '') + '</div></div>';
    // 打牌ごとの向聴数と受け入れ（同じ牌はまとめて1行）
    // 受け入れの牌の一覧は「正解」と「選んだ牌」の行だけ（全部出すと3向聴は20種以上で長すぎる）
    h += '<table class="nani-table"><tr><th>切る牌</th><th>向聴</th><th>受け入れ</th></tr>';
    q.cands.forEach(function (x) {
      var isBest = q.best.indexOf(x.t) >= 0, cls = isBest ? 'best' : x.t === pick ? 'mine' : '', back = x.shanten > top.shanten;
      h += '<tr class="' + cls + '"><td>' + Tiles.one(x.t) + (x.t === pick ? '<small>←選んだ</small>' : '') + '</td>' +
        '<td class="' + (back ? 'back' : '') + '">' + shName(x.shanten) + (back ? '<small>戻る</small>' : '') + '</td>' +
        '<td><b>' + x.tiles.length + '種' + x.total + '枚</b>' + (isBest || x.t === pick ? '<div class="uk-tiles">' + Tiles.row(x.tiles) + '</div>' : '') + '</td></tr>';
    });
    return h + '</table><p class="small">受け入れ＝引くと向聴数が1つ進む牌（自分の手にある分を引いた残り枚数）。一般手（4面子1雀頭）で数えています。</p>';
  }
  var NAMES = ['一萬', '二萬', '三萬', '四萬', '五萬', '六萬', '七萬', '八萬', '九萬'];
  function tileName(t) {
    if (t < 9) return NAMES[t];
    if (t < 18) return '①②③④⑤⑥⑦⑧⑨'[t - 9];
    if (t < 27) return (t - 17) + '索';
    return '東南西北白發中'[t - 27];
  }

  // 📊 苦手分析
  var MIN_N = 3;
  function pct(a) { return a[0] ? Math.round(a[1] / a[0] * 100) : 0; }
  function barRow(label, a, kind, worst) {
    var p = pct(a), enough = a[0] >= MIN_N;
    return '<div class="an-row' + (worst ? ' worst' : '') + '"><span class="an-l">' + label + '</span>' +
      '<span class="an-bar"><i class="' + kind + '" style="width:' + (enough ? p : 0) + '%"></i></span>' +
      '<span class="an-v">' + (enough ? p + '%' : '—') + '<small>' + a[1] + '/' + a[0] + '</small></span></div>';
  }
  function analysisHtml() {
    var s = Store.naniStats();
    var total = Object.keys(s.byS).reduce(function (x, k) { return x + s.byS[k][0]; }, 0);
    if (!total) return '<div class="card"><p>まだ記録がありません。</p><p class="small">練習かタイムアタックで解くと、ここに「外しやすい場面」が出ます。</p></div>';
    var h = '<div class="card an-card"><h3 class="an-h">正解の牌の種類ごとの外し率</h3><p class="small">正解が「孤立字牌」だった問題のうち外した割合、など（' + MIN_N + '回未満は—）</p>';
    var worst = null;
    C.ROLES.forEach(function (r) { var a = s.roles[r]; if (a && a[0] >= MIN_N && a[1] && (!worst || pct(a) > pct(s.roles[worst]))) worst = r; });
    C.ROLES.forEach(function (r) { h += barRow(r, s.roles[r] || [0, 0], 'miss', r === worst); });
    if (worst) h += '<p class="an-msg">🔴 正解が<b>' + worst + '</b>のときに外しやすい（' + pct(s.roles[worst]) + '%）</p>';
    h += '</div>';

    var wrong = s.back[0];
    h += '<div class="card an-card"><h3 class="an-h">まちがえたときの切り方</h3>';
    if (wrong) {
      h += '<p class="small">まちがえた ' + wrong + '問で、実際に切った牌の種類</p>';
      var mx = null;
      C.ROLES.forEach(function (r) { var v = s.picked[r] || 0; if (v && (mx === null || v > (s.picked[mx] || 0))) mx = r; });
      C.ROLES.forEach(function (r) { h += barRow(r, [wrong, s.picked[r] || 0], 'extra', r === mx); });
      h += '<p class="an-msg">向聴戻し：<b>' + s.back[1] + '回</b>（まちがいの' + pct(s.back) + '%）　受け入れの損：平均 <b>' + (s.loss[0] ? (s.loss[1] / s.loss[0]).toFixed(1) : '0') + '枚</b></p>';
    } else h += '<p class="small">まだまちがいがありません</p>';
    h += '</div>';

    h += '<div class="card an-card"><h3 class="an-h">向聴数別の正答率</h3>';
    [1, 2, 3].forEach(function (k) { h += barRow(k + '向聴', s.byS[k] || [0, 0], 'ok', false); });
    h += '</div>';

    var ms = s.mistakes.slice(0, 10);
    if (ms.length) {
      h += '<h3>最近のまちがい（' + ms.length + '問）</h3>';
      ms.forEach(function (m) {
        h += '<div class="card ta-review"><div class="small">' + m.d.slice(5).replace('-', '/') + '・' + m.sh + '向聴' + (m.back ? '・向聴戻し' : m.loss ? '・受け入れ' + m.loss + '枚の損' : '') + '</div>' +
          '<div class="hand-tiles chin-hand" style="--n:14">' + Tiles.row(m.hand) + '</div>' +
          '<div class="tr-row"><span>正解</span>' + Tiles.row(m.best) + '</div>' +
          '<div class="tr-row"><span>切った</span>' + (m.p === null ? '<small>パス</small>' : Tiles.one(m.p) + '<small>' + (m.role || '') + '</small>') + '</div></div>';
      });
    }
    return h;
  }

  // タイムアタック（清一色と同じ決まり）
  function readyHtml() {
    var b = Store.best(bestKey());
    return '<div class="card ta-card"><div class="big-q">⏱ ' + LEVELS.filter(function (l) { return l[0] === sh; })[0][1] + '・' + mode + '問</div>' +
      '<p class="small">タイム＝解いている時間＋まちがい1問につき' + PENALTY + '秒。決定するとすぐ次の問題へ</p>' +
      '<p class="ta-best">自己ベスト：' + (b ? '<b>' + fmtSec(b.v) + '</b>（' + b.date + '）' : 'まだなし') + '</p>' +
      '<div class="btns"><button id="nStart" class="primary">スタート</button></div></div>';
  }
  function endHtml() {
    var okN = ta.results.filter(function (r) { return r.ok; }).length, missN = ta.total - okN;
    var solve = ta.results.reduce(function (a, r) { return a + r.sec; }, 0);
    var h = '<div class="card ta-card"><div class="big-q">' + fmtSec(solve + missN * PENALTY) + '</div>';
    h += '<p class="ta-sum">正解 <b>' + okN + ' / ' + ta.total + '</b>　解いた時間 ' + fmtSec(solve) + (missN ? '＋まちがい ' + missN + '×' + PENALTY + '秒' : '') + '</p>';
    h += ta.newBest ? '<p class="ta-best new">🎉 自己ベスト更新！</p>' : '<p class="ta-best">自己ベスト：' + fmtSec(Store.best(bestKey()).v) + '</p>';
    h += '<ol class="ta-list">' + ta.results.map(function (r) { return '<li>' + (r.ok ? '○' : '×') + ' ' + fmtSec(r.sec) + '<small>（' + r.sh + '向聴）</small></li>'; }).join('') + '</ol>';
    h += '<div class="btns"><button id="nStart" class="primary">もう一回</button><button data-mode="p">練習へ</button></div></div>';
    var wrong = ta.results.filter(function (r) { return !r.ok; });
    if (wrong.length) {
      h += '<h3>まちがえた問題</h3>';
      wrong.forEach(function (r) {
        h += '<div class="card ta-review"><div class="hand-tiles chin-hand" style="--n:14">' + Tiles.row(r.hand) + '</div>' +
          '<div class="tr-row"><span>正解</span>' + Tiles.row(r.best) + '</div>' +
          '<div class="tr-row"><span>切った</span>' + (r.p === null ? '<small>パス</small>' : Tiles.one(r.p)) + '</div></div>';
      });
    }
    return h;
  }
  function elapsed() { return ta ? ta.solve + (ta.t0 ? (Date.now() - ta.t0) / 1000 : 0) : 0; }
  function startTick() {
    ta.t0 = Date.now();
    timer = setInterval(function () { var el = document.getElementById('taTime'); if (el) el.textContent = fmtSec(elapsed()); }, 100);
  }
  function stopTick() { if (timer) { clearInterval(timer); timer = null; } }
  function startTA() { ta = { total: +mode, i: 0, solve: 0, t0: 0, results: [], state: 'run' }; newQ(); render(); }

  function check() {
    if (done || busy) return;
    var g = C.grade(q, pick), ok = pick !== null && g.ok;
    Store.record('nani', ok, q.sh + '向聴');
    Store.naniLog(g, q, pick, ok);
    if (mode !== 'p') {
      var sec = (Date.now() - ta.t0) / 1000; stopTick();
      ta.solve += sec; ta.t0 = 0;
      ta.results.push({ ok: ok, sec: sec, sh: q.sh, hand: C.list(q.c), best: q.best.slice(), p: pick });
      flash(ok ? 'ok' : pick !== null ? 'ng' : 'pass');
      busy = true;
      setTimeout(function () { busy = false; done = true; next(); }, 600);
      return;
    }
    done = true;
    render();
  }
  function flash(kind) {
    var d = document.createElement('div');
    d.className = 'chin-flash ' + kind;
    d.textContent = kind === 'ok' ? '⭕' : kind === 'ng' ? '❌' : '⏭';
    document.body.appendChild(d);
    setTimeout(function () { d.remove(); }, 600);
  }
  function next() {
    if (mode === 'p') { newQ(); render(); window.scrollTo(0, 0); return; }
    if (!done) return;
    if (ta.i + 1 >= ta.total) {
      var missN = ta.results.filter(function (r) { return !r.ok; }).length;
      var score = Math.round((ta.solve + missN * PENALTY) * 10) / 10;
      ta.newBest = Store.setBest(bestKey(), { v: score, date: Store.today().slice(5).replace('-', '/') });
      ta.state = 'end'; q = null; render(); window.scrollTo(0, 0); return;
    }
    ta.i++; newQ(); render(); window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('#naniBody')) return;
    var s = e.target.closest('.chips button[data-sh]');
    if (s) { sh = +s.dataset.sh; q = null; ta = null; render(); return; }
    var m = e.target.closest('[data-mode]');
    if (m) { mode = m.dataset.mode; q = null; ta = null; render(); return; }
    if (mode === 'b') return; // ウザク本の操作は book.js
    if (e.target.id === 'nStart') startTA();
    if (busy) return;
    if (e.target.id === 'nMain') { if (done) { if (Date.now() - judgedAt > 150) next(); } else { judgedAt = Date.now(); check(); } }
  });
  // 牌は触れた瞬間に選ぶ（清一色と同じ）。1枚だけ選べる・同じ牌をもう一度で外す
  document.addEventListener('pointerdown', function (e) {
    var p = e.target.closest && e.target.closest('#naniBody .nani-pick button, #naniBody .nani-choice button');
    if (!p || done || busy || mode === 'b') return;
    e.preventDefault();
    var t = +p.dataset.t;
    pick = pick === t ? null : t;
    document.querySelectorAll('#naniBody .nani-pick button, #naniBody .nani-choice button').forEach(function (b) { b.classList.toggle('on', +b.dataset.t === pick); });
    if (navigator.vibrate) navigator.vibrate(12);
    document.getElementById('nMain').textContent = mainLabel();
  });
  function leave() {
    if (ta && ta.t0) { ta.solve += (Date.now() - ta.t0) / 1000; ta.t0 = 0; }
    stopTick();
  }
  function isBook() { return mode === 'b'; }
  function showBook() { mode = 'b'; q = null; ta = null; }
  return { render: render, leave: leave, isBook: isBook, showBook: showBook, choiceCols: choiceCols };
})();
