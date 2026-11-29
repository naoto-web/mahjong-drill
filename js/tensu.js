// tensu.js — 🀄点数タブ：符と点数（手牌から）／点数表（◯符◯翻→点数）
var Tensu = (function () {
  var T = TensuCore;
  var cur = 'hand', cat = '', q = null, done = false;
  var HANS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], FUS = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];
  var selH = null, selF = null; // タップで選んだ翻・符（13＝役満）
  var CHIPS = [['', 'おまかせ'], ['yaku', '役づくり'], ['kan', '槓'], ['nakitsumo', '鳴きツモ'], ['chiitoi', '七対子'], ['oya', '親'], ['high', '70符以上']];

  function seatLine(x) { return '東場・' + T.SEATS[x.seat]; }
  // 点数の入力欄（ロン／子のツモ＝子/親／親のツモ＝オール）
  function payInputs(x, pre) {
    if (!x.tsumo) return UI.input(pre + 'r', { ph: '点' }) + '<span class="unit">点</span>';
    if (x.seat === 0 || x.oya) return UI.input(pre + 'a', { ph: '点' }) + '<span class="unit">オール</span>';
    return UI.input(pre + 'k', { ph: '子' }) + '<span class="slash">/</span>' + UI.input(pre + 'o', { ph: '親' });
  }
  function payOk(p, pre) {
    function v(id) { return UI.num(document.getElementById(pre + id).value); }
    if (p.ron) return UI.same(v('r'), p.ron);
    if (p.all) return UI.same(v('a'), p.all);
    return UI.same(v('k'), p.ko) && UI.same(v('o'), p.oya);
  }
  // 点数の出し方（第44条）
  function payExplain(fu, han, oya, tsumo, p) {
    var h = '';
    if (p.name) h += '<p><b>' + p.name + '</b>：基本点 ' + UI.fmt(p.basic) + '</p>';
    else h += '<p>基本点＝' + fu + '符 × 2の(' + han + '翻＋場ゾロ2)乗 ＝ ' + fu + ' × ' + Math.pow(2, han + 2) + ' ＝ <b>' + UI.fmt(p.basic) + '</b></p>';
    if (!tsumo) h += '<p>ロン＝基本点 × ' + (oya ? '6（子3人ぶん×2）' : '4（子2人＋親×2）') + ' ＝ ' + UI.fmt(p.basic * (oya ? 6 : 4)) + ' → 100点未満切り上げ <b>' + UI.fmt(p.ron) + '</b></p>';
    else if (oya) h += '<p>親のツモ＝子3人が基本点×2ずつ ＝ ' + UI.fmt(p.basic * 2) + ' → 切り上げ <b>' + UI.fmt(p.all) + 'オール</b></p>';
    else h += '<p>子のツモ＝子は基本点 ' + UI.fmt(p.basic) + '→<b>' + UI.fmt(p.ko) + '</b>、親は×2 ' + UI.fmt(p.basic * 2) + '→<b>' + UI.fmt(p.oya) + '</b>（么二の法則）</p>';
    return h;
  }
  // 役の一覧（第54〜58条）
  function yakuExplain(x) {
    if (!x.yaku) return '';
    var h = '<table class="fu-table yaku-table">';
    x.yaku.forEach(function (y) { h += '<tr><td>' + UI.esc(y[0]) + '</td><td class="r">' + (y[1] >= 13 ? '役満' : y[1] + '翻') + '</td></tr>'; });
    return h + '<tr class="sum"><td>合計</td><td class="r">' + (x.han >= 13 ? (x.han >= 26 ? Math.floor(x.han / 13) + '倍役満' : '役満') : x.han + '翻') + '</td></tr></table>';
  }
  function fuExplain(x) {
    var h = '<table class="fu-table">';
    x.items.forEach(function (it) { h += '<tr><td>' + UI.esc(it[0]) + '</td><td class="r">' + it[1] + '</td></tr>'; });
    h += '<tr class="sum"><td>合計（連底）</td><td class="r">' + x.raw + '</td></tr></table>';
    if (!x.chiitoi) h += '<p>' + (x.raw === x.fu ? x.raw + '符' : x.raw + ' → 1の位を切り上げて <b>' + x.fu + '符</b>') + '</p>';
    if (x.note) h += '<p class="hint">' + UI.esc(x.note) + '</p>';
    if (x.wait && !x.chiitoi) h += '<p class="small">待ちは「' + x.wait + '」で取ると一番高い（高点法）。</p>';
    return h;
  }
  // 牌の絵：手の中 → 鳴いた面子（第31条の並べ方）→ 少し離してアガリ牌
  function handHtml(x) {
    if (!x.tiles) return '<div class="hand">' + UI.esc(x.hand) + ' ' + UI.esc(x.melds) + '</div><div class="win">' + UI.esc(x.win) + '</div>';
    var t = x.tiles;
    return '<div class="hand-tiles"><span class="closed">' + Tiles.row(t.closed) + '</span>' +
      t.melds.map(Tiles.meld).join('') +
      '<span class="agari"><small>' + (x.tsumo ? 'ツモ' : 'ロン') + '</small>' + Tiles.one(t.win, { cls: 'win-tile' }) + '</span></div>';
  }

  function seg() {
    return '<div class="seg"><button data-t="hand"' + (cur === 'hand' ? ' class="on"' : '') + '>符と点数</button><button data-t="table"' + (cur === 'table' ? ' class="on"' : '') + '>点数表</button></div>';
  }
  function render() {
    var root = document.getElementById('tensuBody');
    done = false;
    if (cur === 'table') { renderTable(root); return; }
    if (!q) q = T.make(UI.seed(), cat || undefined);
    var h = seg() + '<div class="chips">' + CHIPS.map(function (c) { return '<button data-c="' + c[0] + '"' + (c[0] === cat ? ' class="on"' : '') + '>' + c[1] + '</button>'; }).join('') + '</div>';
    h += '<div class="card"><div class="meta">' + seatLine(q) + '<span class="small">（リーチなし・ドラなし）</span></div>' + handHtml(q);
    // 翻・符はタップで選ぶ（11/29 Naoto：打ち込みをやめる。点数だけは覚えるので打ち込み）
    selH = null; selF = null;
    h += '<div class="qa-row pick-row"><label>翻</label><div class="pick-grid" id="pickH">' + HANS.map(function (v) {
      return '<button type="button" data-h="' + v + '">' + (v === 13 ? '役満' : v) + '</button>'; }).join('') + '</div></div>';
    h += '<div class="qa-row pick-row"><label>符</label><div class="pick-grid" id="pickF">' + FUS.map(function (v) {
      return '<button type="button" data-f="' + v + '">' + v + '</button>'; }).join('') + '</div></div>';
    h += '<p id="fuNote" class="small fu-note" hidden>満貫以上は符を問わない</p>';
    h += '<div class="qa-row"><label>点数</label>' + payInputs(q, 'tp') + '</div>';
    h += '<div id="tRes" class="res" hidden></div><div class="btns"><button id="tCheck" class="primary">答え合わせ</button><button id="tNext">次の問題</button></div></div>';
    root.innerHTML = h;
  }
  function check() {
    if (done) return;
    done = true;
    var big = q.han >= 5; // 満貫以上は符を問わない（点数は翻だけで決まる）
    var okH = q.han >= 13 ? selH === 13 : selH === q.han;
    var okF = big || selF === q.fu;
    var okP = payOk(q.pay, 'tp');
    Store.record('tensu', okH && okF && okP, q.cat);
    var r = document.getElementById('tRes');
    r.hidden = false;
    r.innerHTML = '<div class="verdict">' + (okH ? '○' : '×') + ' 翻：<b>' + q.han + '翻</b>　' +
      (big ? '－ 符：<b>' + q.fu + '符</b><span class="small">（満貫以上は問わない）</span>　' : (okF ? '○' : '×') + ' 符：<b>' + q.fu + '符</b>　') +
      (okP ? '○' : '×') + ' 点数：<b>' + T.payText(q.pay) + '</b><span class="tag">' + T.CAT_NAME[q.cat] + '</span></div>' +
      '<div class="exp">' + yakuExplain(q) + fuExplain(q) + payExplain(q.fu, q.han, q.seat === 0, q.tsumo, q.pay) + '</div>';
    document.getElementById('tCheck').disabled = true;
  }

  // 点数表
  var tq = null;
  function tableLabel(x) { return (x.oya ? '親' : '子') + '　' + x.fu + '符 ' + x.han + '翻　' + (x.tsumo ? 'ツモ' : 'ロン'); }
  function renderTable(root) {
    if (!tq) tq = T.makeTable(UI.seed());
    root.innerHTML = seg() + '<div class="card"><div class="big-q">' + tableLabel(tq) + '</div>' +
      '<div class="qa-row center">' + payInputs({ tsumo: tq.tsumo, seat: tq.oya ? 0 : 1, oya: tq.oya }, 'bp') + '</div>' +
      '<div id="bRes" class="res" hidden></div><div class="btns"><button id="bCheck" class="primary">答え合わせ</button><button id="bNext">次の問題</button></div>' +
      '<p class="small">覚えどころ：70符は2翻まで（3翻で満貫）＝子ロン2,300・4,500／親ロン3,400・6,800／90符＝40＋50符／110符＝50＋60符</p></div>';
    var first = root.querySelector('input');
    if (first) first.focus();
  }
  function checkTable() {
    if (done) return;
    done = true;
    var ok = payOk(tq.pay, 'bp');
    Store.record('table', ok, tq.fu + '符');
    var r = document.getElementById('bRes');
    r.hidden = false;
    r.innerHTML = '<div class="verdict">' + (ok ? '○' : '×') + ' 正解：<b>' + T.payText(tq.pay) + '</b></div><div class="exp">' + payExplain(tq.fu, tq.han, tq.oya, tq.tsumo, tq.pay) + '</div>';
    document.getElementById('bCheck').disabled = true;
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('#tensuBody')) return;
    var s = e.target.closest('.seg button');
    if (s) { cur = s.dataset.t; q = null; tq = null; render(); return; }
    var c = e.target.closest('.chips button');
    if (c) { cat = c.dataset.c; q = null; render(); return; }
    var ph = e.target.closest('#pickH button, #pickF button');
    if (ph && !done) {
      var isH = !!ph.dataset.h, v = +(ph.dataset.h || ph.dataset.f);
      if (isH) selH = v; else selF = v;
      ph.parentNode.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b === ph); });
      if (isH) { // 5翻以上＝満貫以上は符を問わない
        var big = v >= 5;
        document.getElementById('pickF').classList.toggle('muted', big);
        document.getElementById('fuNote').hidden = !big;
      }
      return;
    }
    if (e.target.id === 'tCheck') check();
    if (e.target.id === 'tNext') { q = null; render(); }
    if (e.target.id === 'bCheck') checkTable();
    if (e.target.id === 'bNext') { tq = null; render(); }
  });
  // 点数表はEnterで答え合わせ→もう一度Enterで次へ（すきま時間に連打できるように）
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || !e.target.closest || !e.target.closest('#tensuBody')) return;
    if (cur === 'table') { if (done) { tq = null; render(); } else checkTable(); }
  });

  return { render: render, yakuExplain: yakuExplain, handHtml: handHtml, fuExplain: fuExplain, payExplain: payExplain, seatLine: seatLine, tableLabel: tableLabel };
})();
