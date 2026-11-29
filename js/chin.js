// chin.js — 🎋清一色タブ：待ち当て（11/29 追加・Naoto依頼）
// 13枚を見て、アガリ牌を1〜9のボタンで全部選ぶ → 答え合わせで、選びそこね・余計を色分け＋待ちごとのアガリの形
var Chin = (function () {
  var C = ChinCore;
  var CHIPS = [['', 'おまかせ'], ['easy', 'やさしい 1〜2面'], ['normal', 'ふつう 3〜4面'], ['hard', 'むずかしい 5面以上']];
  var level = '', q = null, sel = {}, done = false;

  function tileOf(n) { return q.suit * 9 + n - 1; }
  function handTiles() {
    var t = [];
    q.c.forEach(function (k, i) { for (var j = 0; j < k; j++) t.push(tileOf(i + 1)); });
    return t;
  }
  function render() {
    if (!q) { q = C.make(Math.random, level); sel = {}; done = false; }
    var h = '<div class="chips">' + CHIPS.map(function (c) { return '<button data-lv="' + c[0] + '"' + (c[0] === level ? ' class="on"' : '') + '>' + c[1] + '</button>'; }).join('') + '</div>';
    h += '<div class="card"><div class="meta">この手の待ちを全部選ぶ（門前・13枚）</div>';
    h += '<div class="hand-tiles chin-hand">' + Tiles.row(handTiles()) + '</div>';
    h += '<div class="chin-pick">';
    for (var n = 1; n <= 9; n++) {
      var cls = sel[n] ? 'on' : '';
      if (done) {
        var isW = q.waits.indexOf(n) >= 0;
        cls = isW && sel[n] ? 'hit' : isW ? 'miss' : sel[n] ? 'extra' : '';
      }
      h += '<button type="button" data-n="' + n + '" class="' + cls + '">' + Tiles.one(tileOf(n)) + '</button>';
    }
    h += '</div>';
    if (done) h += resultHtml();
    h += '<div class="btns"><button id="cCheck" class="primary"' + (done ? ' disabled' : '') + '>答え合わせ</button><button id="cNext">次の問題</button></div></div>';
    document.getElementById('chinBody').innerHTML = h;
  }
  function resultHtml() {
    var picked = Object.keys(sel).filter(function (k) { return sel[k]; }).map(Number);
    var ok = picked.length === q.waits.length && q.waits.every(function (n) { return sel[n]; });
    var miss = q.waits.filter(function (n) { return !sel[n]; }), extra = picked.filter(function (n) { return q.waits.indexOf(n) < 0; });
    var h = '<div class="verdict">' + (ok ? '○ 正解' : '× ') + (ok ? '' : (miss.length ? '選びそこね ' + miss.length + '枚' : '') + (miss.length && extra.length ? '・' : '') + (extra.length ? '余計 ' + extra.length + '枚' : '')) +
      '<span class="tag">' + q.waits.length + '面待ち</span></div>';
    h += '<p class="small chin-legend"><span class="lg hit">当たり</span><span class="lg miss">選びそこね</span><span class="lg extra">余計</span></p>';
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
    return h + '</div>';
  }
  function check() {
    if (done) return;
    var picked = Object.keys(sel).filter(function (k) { return sel[k]; });
    if (!picked.length) { UI.toast('待ちの牌を選んでください'); return; }
    done = true;
    var ok = picked.length === q.waits.length && q.waits.every(function (n) { return sel[n]; });
    Store.record('chin', ok, q.waits.length >= 5 ? '5面以上' : q.waits.length + '面');
    render();
  }

  document.addEventListener('click', function (e) {
    if (!e.target.closest('#chinBody')) return;
    var lv = e.target.closest('[data-lv]');
    if (lv) { level = lv.dataset.lv; q = null; render(); return; }
    var p = e.target.closest('.chin-pick button');
    if (p && !done) { var n = +p.dataset.n; sel[n] = !sel[n]; p.classList.toggle('on', sel[n]); return; }
    if (e.target.id === 'cCheck') check();
    if (e.target.id === 'cNext') { q = null; render(); window.scrollTo(0, 0); }
  });
  return { render: render };
})();
