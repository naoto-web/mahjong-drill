// chin.js — 🎋清一色タブ：待ち当て（11/29 追加・Naoto依頼）
// 手牌（4・7・10・13枚）を見て、アガリ牌を1〜9のボタンで全部選ぶ → 答え合わせで、選びそこね・余計を色分け＋待ちごとのアガリの形
// 練習／タイムアタック（5問・10問）。タイム＝解いている時間（答えを見ている間は止まる）＋まちがい1問につき10秒
var Chin = (function () {
  var C = ChinCore;
  var SIZES = [4, 7, 10, 13], PENALTY = 10;
  var n = 13, mode = 'p', q = null, sel = {}, done = false, judgedAt = 0, busy = false;
  var ta = null, timer = null; // タイムアタック：{ total, i, solve, t0, results:[{ok,sec}], state:'ready'|'run'|'end' }

  function tileOf(k) { return q.suit * 9 + k - 1; }
  function handTiles() {
    var t = [];
    q.c.forEach(function (k, i) { for (var j = 0; j < k; j++) t.push(tileOf(i + 1)); });
    return t;
  }
  function bestKey() { return 'chin_' + n + '_' + mode; }
  function fmtSec(s) { return s.toFixed(1) + '秒'; }
  function isOk() {
    var picked = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number);
    return picked.length === q.waits.length && q.waits.every(function (k) { return sel[k]; });
  }
  function anySel() { return Object.keys(sel).some(function (k) { return sel[k]; }); }
  function mainLabel() {
    if (done) return mode !== 'p' && ta.i + 1 >= ta.total ? '結果を見る' : '次へ ▶';
    return anySel() ? '決定' : 'パス（答えを見る）';
  }
  function newQ() { q = C.make(Math.random, n); sel = {}; done = false; }

  function chipsHtml() {
    var h = '<div class="chips">' + SIZES.map(function (s) { return '<button data-n="' + s + '"' + (s === n ? ' class="on"' : '') + '>' + s + '枚</button>'; }).join('') + '</div>';
    h += '<div class="seg chin-mode">' + [['p', '練習'], ['5', '⏱ 5問'], ['10', '⏱ 10問'], ['a', '📊 分析']].map(function (m) {
      return '<button data-mode="' + m[0] + '"' + (m[0] === mode ? ' class="on"' : '') + '>' + m[1] + '</button>'; }).join('') + '</div>';
    return h;
  }

  function render() {
    stopTick();
    var root = document.getElementById('chinBody');
    var h = chipsHtml();
    if (mode === 'a') { root.innerHTML = h + analysisHtml(); return; }
    if (mode !== 'p' && (!ta || ta.state === 'ready')) { root.innerHTML = h + readyHtml(); return; }
    if (mode !== 'p' && ta.state === 'end') { root.innerHTML = h + endHtml(); return; }
    if (!q) newQ();
    h += '<div class="card' + (done ? '' : ' chin-q') + '">';
    if (mode !== 'p') h += '<div class="ta-bar"><b>' + (ta.i + 1) + ' / ' + ta.total + '問</b><span id="taTime">' + fmtSec(elapsed()) + '</span></div>';
    h += '<div class="meta">待ちを全部選ぶ（' + n + '枚' + (n < 13 ? '・残りは鳴いた面子' : '・門前') + '）</div>';
    h += '<div class="hand-tiles chin-hand" style="--n:' + n + '">' + Tiles.row(handTiles()) + '</div>';
    h += '<div class="chin-pick">';
    for (var k = 1; k <= 9; k++) {
      var cls = sel[k] ? 'on' : '';
      if (done) { var isW = q.waits.indexOf(k) >= 0; cls = isW && sel[k] ? 'hit' : isW ? 'miss' : sel[k] ? 'extra' : ''; }
      h += '<button type="button" data-k="' + k + '" class="' + cls + '">' + Tiles.one(tileOf(k)) + '</button>';
    }
    h += '</div>';
    // 並び：牌のボタン →（結果の帯）→ ボタン1つ →（アガリの形）＝「次へ」が長い解説の下に隠れない
    // ボタンは1つ：選んでいない＝パス／選んだ＝決定／答えのあと＝次へ（11/29 Naoto：2つ並ぶと紛らわしい）
    // 11/29 Naoto「右手の親指で押す前提」：決定ボタンは画面下（タブの上）に固定・牌のボタンとは離す
    var res = done ? resultHtml() : null;
    if (res) h += res.judge + res.exp;
    h += '</div><div class="chin-bar"><button id="cMain" class="primary chin-main">' + mainLabel() + '</button></div>';
    root.innerHTML = h;
    if (mode !== 'p' && !done) startTick();
  }

  function resultHtml() {
    var picked = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number);
    var ok = isOk();
    var miss = q.waits.filter(function (k) { return !sel[k]; }), extra = picked.filter(function (k) { return q.waits.indexOf(k) < 0; });
    // 正解・不正解は大きな帯で（11/29 Naoto「もっと大きくわかりやすく」）
    var pass = !picked.length;
    var h = '<div class="chin-judge ' + (ok ? 'ok' : pass ? 'pass' : 'ng') + '"><div class="cj-big">' + (ok ? '⭕ 正解！' : pass ? '⏭ パス' : '❌ 不正解') + '</div>' +
      '<div class="cj-sub">' + q.waits.length + '面待ち' + (ok || pass ? '' : '　' + (miss.length ? '選びそこね ' + miss.length + '枚' : '') + (miss.length && extra.length ? '・' : '') + (extra.length ? '余計 ' + extra.length + '枚' : '')) +
      (mode !== 'p' && !ok ? '　+' + PENALTY + '秒' : '') + '</div></div>';
    var judge = h;
    h = '<p class="small chin-legend"><span class="lg hit">当たり</span><span class="lg miss">選びそこね</span><span class="lg extra">余計</span></p>';
    h += '<div class="exp">';
    C.explain(q).forEach(function (e) {
      h += '<div class="chin-way"><div class="chin-way-h">' + Tiles.one(tileOf(e.n), { cls: 'win-tile' }) + '<b>でアガリ</b></div>';
      e.forms.slice(0, 3).forEach(function (f) {
        h += '<div class="chin-form">' + (f.kind === 'chiitoi' ? '<small>七対子</small>' : '') +
          f.groups.map(function (g) { return '<span class="meld">' + Tiles.row(g.map(tileOf)) + '</span>'; }).join('') + '</div>';
      });
      if (e.forms.length > 3) h += '<p class="small">ほか ' + (e.forms.length - 3) + '通り</p>';
      h += '</div>';
    });
    return { judge: judge, exp: h + '</div>' };
  }

  // タイムアタック
  function readyHtml() {
    var b = Store.best(bestKey());
    return '<div class="card ta-card"><div class="big-q">⏱ ' + n + '枚・' + mode + '問</div>' +
      '<p class="small">タイム＝解いている時間（答えを見ている間は止まる）＋まちがい1問につき' + PENALTY + '秒</p>' +
      '<p class="ta-best">自己ベスト：' + (b ? '<b>' + fmtSec(b.v) + '</b>（' + b.date + '）' : 'まだなし') + '</p>' +
      '<div class="btns"><button id="taStart" class="primary">スタート</button></div></div>';
  }
  function endHtml() {
    var okN = ta.results.filter(function (r) { return r.ok; }).length, missN = ta.total - okN;
    var solve = ta.results.reduce(function (a, r) { return a + r.sec; }, 0), score = solve + missN * PENALTY;
    var h = '<div class="card ta-card"><div class="big-q">' + fmtSec(score) + '</div>';
    h += '<p class="ta-sum">正解 <b>' + okN + ' / ' + ta.total + '</b>　解いた時間 ' + fmtSec(solve) + (missN ? '＋まちがい ' + missN + '×' + PENALTY + '秒' : '') + '</p>';
    h += ta.newBest ? '<p class="ta-best new">🎉 自己ベスト更新！</p>' : '<p class="ta-best">自己ベスト：' + fmtSec(Store.best(bestKey()).v) + '</p>';
    h += '<ol class="ta-list">' + ta.results.map(function (r) { return '<li>' + (r.ok ? '○' : '×') + ' ' + fmtSec(r.sec) + '<small>（' + r.w + '面待ち）</small></li>'; }).join('') + '</ol>';
    h += '<div class="btns"><button id="taStart" class="primary">もう一回</button><button data-mode="p">練習へ</button></div></div>';
    // まちがえた問題の見直し（自動送りで解説を見ていないので、ここでまとめて）
    var wrong = ta.results.filter(function (r) { return !r.ok; });
    if (wrong.length) {
      h += '<h3>まちがえた問題</h3>';
      wrong.forEach(function (r) {
        var t = function (k) { return r.suit * 9 + k - 1; }, hand = [];
        r.c.forEach(function (k, i) { for (var j = 0; j < k; j++) hand.push(t(i + 1)); });
        h += '<div class="card ta-review"><div class="hand-tiles chin-hand" style="--n:' + hand.length + '">' + Tiles.row(hand) + '</div>' +
          '<div class="tr-row"><span>正解</span>' + Tiles.row(r.waits.map(t)) + '<small>' + r.waits.length + '面</small></div>' +
          '<div class="tr-row"><span>選んだ</span>' + (r.picked.length ? Tiles.row(r.picked.map(t)) : '<small>パス</small>') + '</div></div>';
      });
    }
    return h;
  }
  // 📊 苦手分析（11/29 Naoto）：これから解く分から記録（それより前は数しか残っていない）
  var MIN_N = 3; // 出てきた回数がこれ未満の形は判定しない
  function pct(a) { return a[0] ? Math.round(a[1] / a[0] * 100) : 0; }
  function barRow(label, a, kind, worst) {
    var p = pct(a), enough = a[0] >= MIN_N;
    return '<div class="an-row' + (worst ? ' worst' : '') + '"><span class="an-l">' + label + '</span>' +
      '<span class="an-bar"><i class="' + kind + '" style="width:' + (enough ? p : 0) + '%"></i></span>' +
      '<span class="an-v">' + (enough ? p + '%' : '—') + '<small>' + a[1] + '/' + a[0] + '</small></span></div>';
  }
  function analysisHtml() {
    var s = Store.chinStats();
    var total = Object.keys(s.byW).reduce(function (x, k) { return x + s.byW[k][0]; }, 0);
    if (!total) return '<div class="card"><p>まだ記録がありません。</p><p class="small">練習かタイムアタックで解くと、ここに「見落としやすい待ちの形」などが出ます（11/29 から記録）。</p></div>';
    var h = '<div class="card an-card"><h3 class="an-h">待ちの形ごとの見落とし率</h3><p class="small">その形で待っている牌を、選びそこねた割合（' + MIN_N + '回未満は—）</p>';
    var worst = null;
    C.TYPES.forEach(function (t) { var a = s.types[t]; if (a && a[0] >= MIN_N && a[1] && (!worst || pct(a) > pct(s.types[worst]))) worst = t; });
    C.TYPES.forEach(function (t) { h += barRow(t, s.types[t] || [0, 0], 'miss', t === worst); });
    if (worst) h += '<p class="an-msg">🔴 いちばん見落としやすいのは <b>' + worst + '</b>（' + pct(s.types[worst]) + '%）</p>';
    h += '</div>';

    h += '<div class="card an-card"><h3 class="an-h">選びすぎの傾向</h3><p class="small">待ちでない牌を余計に選んだ割合（手にその牌が何枚あるか別）</p>';
    var HELD = ['手にない牌', '1枚ある牌', '2枚ある牌', '3枚ある牌', '4枚ある牌'], wx = null;
    HELD.forEach(function (lb, i) { var a = s.held[i]; if (a && a[0] >= MIN_N && a[1] && (wx === null || pct(a) > pct(s.held[wx]))) wx = i; });
    HELD.forEach(function (lb, i) { h += barRow(lb, s.held[i] || [0, 0], 'extra', i === wx); });
    if (wx !== null) h += '<p class="an-msg">🔴 <b>' + HELD[wx] + '</b>を待ちだと思いがち（' + pct(s.held[wx]) + '%）' + (wx === 4 ? '。4枚使っている牌は待ちにならない' : '') + '</p>';
    h += '</div>';

    h += '<div class="card an-card"><h3 class="an-h">正答率</h3><p class="small">枚数別</p>';
    var wk = Store.weak('chin');
    SIZES.forEach(function (sz) { var a = wk[sz + '枚']; h += barRow(sz + '枚', a ? [a[0], a[1]] : [0, 0], 'ok', false); });
    h += '<p class="small">待ちの数別</p>';
    ['2面', '3面', '4面以上'].forEach(function (k) { h += barRow(k, s.byW[k] || [0, 0], 'ok', false); });
    h += '</div>';

    var ms = s.mistakes.slice(0, 10);
    if (ms.length) {
      h += '<h3>最近のまちがい（' + ms.length + '問）</h3>';
      ms.forEach(function (m) {
        var t = function (k) { return m.suit * 9 + k - 1; }, hand = [];
        m.c.split('').forEach(function (k, i) { for (var j = 0; j < +k; j++) hand.push(t(i + 1)); });
        h += '<div class="card ta-review"><div class="small">' + m.d.slice(5).replace('-', '/') + '・' + m.n + '枚</div>' +
          '<div class="hand-tiles chin-hand" style="--n:' + hand.length + '">' + Tiles.row(hand) + '</div>' +
          '<div class="tr-row"><span>正解</span>' + Tiles.row(m.w.map(t)) + '</div>' +
          '<div class="tr-row"><span>選んだ</span>' + (m.p.length ? Tiles.row(m.p.map(t)) : '<small>パス</small>') + '</div>' +
          (m.m.length ? '<div class="tr-miss">見落とし：' + m.m.map(function (x) { return Tiles.one(t(x.n)) + '<small>' + x.types.join('・') + '</small>'; }).join('　') + '</div>' : '') + '</div>';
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
    var ok = anySel() && isOk(); // 何も選ばずに押した＝パス（まちがい扱い）
    Store.record('chin', ok, n + '枚');
    var pk = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number);
    Store.chinLog(C.grade(q.c, q.waits, pk), q, pk, ok); // 苦手分析の記録
    if (mode !== 'p') {
      // タイムアタック：真ん中に⭕／❌を0.6秒出して、そのまま次の問題へ（11/29 Naoto）。0.6秒はタイムに入れない
      var sec = (Date.now() - ta.t0) / 1000; stopTick();
      ta.solve += sec; ta.t0 = 0;
      var picked = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number);
      ta.results.push({ ok: ok, sec: sec, w: q.waits.length, c: q.c.slice(), suit: q.suit, waits: q.waits.slice(), picked: picked });
      flash(ok ? 'ok' : picked.length ? 'ng' : 'pass');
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
    if (ta.i + 1 >= ta.total) { // 終わり
      var missN = ta.results.filter(function (r) { return !r.ok; }).length;
      var score = Math.round((ta.solve + missN * PENALTY) * 10) / 10;
      ta.newBest = Store.setBest(bestKey(), { v: score, date: Store.today().slice(5).replace('-', '/') });
      ta.state = 'end'; q = null; render(); window.scrollTo(0, 0); return;
    }
    ta.i++; newQ(); render(); window.scrollTo(0, 0);
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('#chinBody')) return;
    var s = e.target.closest('.chips button[data-n]');
    if (s) { n = +s.dataset.n; q = null; ta = null; render(); return; }
    var m = e.target.closest('[data-mode]');
    if (m) { mode = m.dataset.mode; q = null; ta = null; render(); return; }
    if (e.target.id === 'taStart') startTA();
    if (busy) return;
    // 決定の直後0.15秒だけ「次へ」を効かせない＝うっかり2度押し（ほぼ同時）だけ防ぐ
    // 🔄11/29 Naoto：正解のアニメーションの途中でも次へを押したらすぐ進む（前は0.5秒止めていた）
    if (e.target.id === 'cMain') { if (done) { if (Date.now() - judgedAt > 150) next(); } else { judgedAt = Date.now(); check(); } }
  });
  // 牌のボタンは「触れた瞬間」に選ぶ（11/29 Naoto「タップの精度が悪い」）
  // click は指が少しずれるとスクロール扱いで取り消される＝片手の親指だと取りこぼす。pointerdown ならずれても効く
  document.addEventListener('pointerdown', function (e) {
    var p = e.target.closest && e.target.closest('#chinBody .chin-pick button');
    if (!p || done || busy) return;
    e.preventDefault();
    var k = +p.dataset.k; sel[k] = !sel[k]; p.classList.toggle('on', sel[k]);
    if (navigator.vibrate) navigator.vibrate(12);
    document.getElementById('cMain').textContent = mainLabel();
  });
  // 別のタブへ移ったら時計を止める（戻ったら render で再開）
  function leave() {
    if (ta && ta.t0) { ta.solve += (Date.now() - ta.t0) / 1000; ta.t0 = 0; }
    stopTick();
  }
  return { render: render, leave: leave };
})();
