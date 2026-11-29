// sync.js — 成績をスプレッドシートにも自動で保存（11/29〜）
// ・1問解くたびに「解いた記録」へ1行（清一色・何切るは問題と選んだ牌も）＋成績まるごと（戻すとき用）を送る
// ・送るのは最後に解いてから4秒後にまとめて。電波がないときは送れなかった分をスマホにためて、次に送る
// ・🔴合言葉は公開リポジトリに置かない＝最初の1回だけ ?k=合言葉 付きのURLで開く → IndexedDB（mjdrill/kv の 'syncKey'）に保存
// ・新しいスマホ：最初に送る前にシートを見て、シートのほうが多ければ「戻しますか？」と聞く（空の成績で上書きしない）
// ・書き出し（JSONファイル）・読み込みも、ここ（シートが動かないときの保険）
var Sync = (function () {
  var URL = 'https://script.google.com/macros/s/AKfycbwxoH-WRRS6DDLDc36OQlfQuJ0xvl4pwNHbVzGzUESVBfkwM9KRn6yQNaM5ExvR1JIW/exec';
  var key = null, outbox = [], meta = { last: '', err: '', paired: false }, loaded = false;
  var timer = null, busy = false, ver = 0, sentVer = 0;

  function db() {
    return new Promise(function (ok, ng) {
      var rq = indexedDB.open('mjdrill', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { ng(rq.error); };
    });
  }
  function get(name) {
    return db().then(function (d) {
      return new Promise(function (ok, ng) { var rq = d.transaction('kv').objectStore('kv').get(name); rq.onsuccess = function () { ok(rq.result); }; rq.onerror = function () { ng(rq.error); }; });
    });
  }
  function put(name, v) {
    return db().then(function (d) {
      return new Promise(function (ok, ng) {
        var tx = d.transaction('kv', 'readwrite');
        if (v == null) tx.objectStore('kv').delete(name); else tx.objectStore('kv').put(JSON.parse(JSON.stringify(v)), name);
        tx.oncomplete = function () { ok(); }; tx.onerror = function () { ng(tx.error); };
      });
    });
  }
  function keep() { // 送れていない記録と状態を残す（失敗は画面へ）
    put('syncOutbox', outbox).catch(function (e) { UI.toast('送る前の記録を保存できません：' + e); });
    put('syncMeta', meta).catch(function () {});
  }

  function call(body) {
    body.key = key;
    return fetch(URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
      if (!r.ok) throw new Error('通信エラー ' + r.status);
      return r.json();
    }).then(function (res) { if (!res.ok) throw new Error(res.error || '失敗'); return res; });
  }

  // 1問ぶん（Store.record から）。中身（x）はこのあと chinLog などが足すので、保存は少し後で
  function event(ev) { outbox.push(ev); if (outbox.length > 5000) outbox.splice(0, outbox.length - 5000); setTimeout(keep, 0); schedule(4000); }
  function changed() { ver++; schedule(4000); }
  function schedule(ms) { if (!key || !loaded) return; clearTimeout(timer); timer = setTimeout(flush, ms); }

  // 新しいスマホで最初に送る前：シートのほうが成績が多ければ戻すか聞く
  function pair() {
    return call({ action: 'pull' }).then(function (res) {
      var remote = res.stats, rn = remote ? Store.count(remote) : 0, ln = Store.count();
      if (remote && rn > ln && confirm('シートに保存された成績（' + rn + '問）があります。このスマホ（' + ln + '問）に戻しますか？\n\n「キャンセル」なら、このスマホの成績でシートを上書きします。')) {
        Store.replace(remote); UI.toast('シートから成績を戻しました（' + rn + '問）');
        if (window.Home && !document.getElementById('view-home').hidden) Home.render();
      } else if (!remote) {
        // シートが空＝はじめて：今日までスマホにあった「まちがい」を記録として移す（日時は日付だけ）
        var d = Store.dump();
        d.chin.mistakes.slice().reverse().forEach(function (m) { outbox.unshift({ t: m.d, s: 'chin', ok: false, k: m.n + '枚', x: m, mig: 1 }); });
        d.nani.mistakes.slice().reverse().forEach(function (m) { outbox.unshift({ t: m.d, s: 'nani', ok: false, k: m.sh + '向聴', x: m, mig: 1 }); });
      }
      meta.paired = true; ver++; keep();
    });
  }

  function flush() {
    if (!key || busy) return;
    if (navigator.onLine === false) { schedule(30000); return; }
    busy = true;
    var p = meta.paired ? Promise.resolve() : pair();
    p.then(function () {
      var n = outbox.length, v = ver;
      if (!n && v === sentVer) return null;
      return call({ action: 'push', events: outbox.slice(0, n), stats: JSON.stringify(Store.dump()) }).then(function (res) {
        outbox.splice(0, n); sentVer = v; meta.last = res.time; meta.err = ''; keep(); paint();
      });
    }).catch(function (e) {
      meta.err = String(e.message || e); keep(); paint();
      schedule(60000); // 1分後にもう一度
    }).then(function () {
      busy = false;
      if (!meta.err && (outbox.length || ver !== sentVer)) schedule(1500);
    });
  }

  function now() { clearTimeout(timer); flush(); }

  function pull() {
    if (!key) { UI.toast('先に合言葉を入れてください'); return; }
    call({ action: 'pull' }).then(function (res) {
      if (!res.stats) { UI.toast('シートにはまだ成績がありません'); return; }
      var rn = Store.count(res.stats);
      if (!confirm('シートの成績（' + res.time + '・' + rn + '問）で、このスマホの成績（' + Store.count() + '問）を置き換えます。よいですか？')) return;
      Store.replace(res.stats); meta.paired = true; keep();
      UI.toast('戻しました（' + rn + '問）'); if (window.Home) Home.render();
    }).catch(function (e) { UI.toast('戻せませんでした：' + (e.message || e)); });
  }

  function exportFile() {
    var s = JSON.stringify({ app: 'mjdrill', at: new Date().toISOString(), stats: Store.dump() });
    var a = document.createElement('a');
    a.href = window.URL.createObjectURL(new Blob([s], { type: 'application/json' }));
    a.download = '麻雀ドリル_成績_' + Store.today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
  }
  function importFile(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var o = JSON.parse(r.result), st = o.stats || o;
        if (!st.days) throw new Error('麻雀ドリルの成績ファイルではありません');
        if (!confirm('ファイルの成績（' + Store.count(st) + '問）で、このスマホの成績を置き換えます。よいですか？')) return;
        Store.replace(st); UI.toast('読み込みました'); if (window.Home) Home.render();
      } catch (e) { UI.toast('読み込めません：' + e.message); }
    };
    r.readAsText(file);
  }

  function askKey() {
    var k = prompt('シートに保存するための合言葉を入れてください（クロコが渡したもの）', '');
    if (k == null) return;
    k = k.replace(/\s+/g, '');
    if (k.length < 20) { UI.toast('合言葉が短すぎます（' + k.length + '文字）'); return; }
    setKey(k);
  }
  function setKey(k) {
    key = k; meta.paired = false; meta.err = '';
    put('syncKey', k).then(function () {
      keep(); UI.toast('合言葉を保存しました（' + k.slice(0, 3) + '…）'); paint(); now();
    }).catch(function (e) { UI.toast('合言葉を保存できません：' + e); });
  }

  // ホームの下に出す状態と操作
  function statusHtml() {
    var st;
    if (!key) st = '⚠️ 成績はこのスマホの中だけ（シートへの保存は未設定）';
    else if (meta.err) st = '⚠️ シートに送れていません（' + UI.esc(meta.err) + '）' + (outbox.length ? '・待ち ' + outbox.length + '問' : '');
    else st = '☁ シートに自動保存' + (meta.last ? '（最後 ' + meta.last.slice(5, 16) + '）' : '') + (outbox.length ? '・待ち ' + outbox.length + '問' : '');
    return '<div id="syncBox" class="sync-box"><div class="sync-st">' + st + '</div><div class="sync-btns">' +
      (key ? '<button data-sync="now">今すぐ保存</button><button data-sync="pull">シートから戻す</button>' : '<button data-sync="key">合言葉を入れる</button>') +
      '<button data-sync="export">書き出し</button><button data-sync="import">読み込み</button>' +
      '<input type="file" id="syncFile" accept=".json,application/json" hidden></div></div>';
  }
  function paint() { var b = document.getElementById('syncBox'); if (b) b.outerHTML = statusHtml(); }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-sync]');
    if (!b) return;
    var k = b.dataset.sync;
    if (k === 'now') { meta.err = ''; paint(); now(); }
    else if (k === 'pull') pull();
    else if (k === 'key') askKey();
    else if (k === 'export') exportFile();
    else if (k === 'import') document.getElementById('syncFile').click();
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'syncFile' && e.target.files[0]) { importFile(e.target.files[0]); e.target.value = ''; }
  });
  // アプリを閉じる・裏に回すときは、待たずに送る
  document.addEventListener('visibilitychange', function () { if (document.hidden && key && (outbox.length || ver !== sentVer)) now(); });
  window.addEventListener('online', function () { if (key) now(); });

  // 起動：?k= があれば合言葉として保存してURLから消す → 送れていない分があれば送る
  Promise.all([get('syncKey'), get('syncOutbox'), get('syncMeta')]).then(function (r) {
    key = r[0] || null; outbox = (r[1] || []).concat(outbox); meta = Object.assign(meta, r[2] || {});
  }).catch(function (e) { UI.toast('保存の設定が読めません：' + e); }).then(function () {
    Store.whenReady(function () {
      loaded = true;
      var m = location.search.match(/[?&]k=([^&]+)/);
      if (m) { history.replaceState(null, '', location.pathname); setKey(decodeURIComponent(m[1])); }
      else if (key && (outbox.length || !meta.paired)) schedule(2000);
      paint();
    });
  });

  // ほかの画面（ウザク本など）からシートを読む
  function api(body) { return key ? call(body) : Promise.reject(new Error('シートの合言葉が未設定です（ホームの「💾 成績の保存」）')); }
  function cache(name, v) { return v === undefined ? get(name) : put(name, v); }
  return { event: event, changed: changed, statusHtml: statusHtml, now: now, api: api, cache: cache };
})();
