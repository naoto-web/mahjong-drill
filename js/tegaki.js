// tegaki.js — 手書き判定（11/29 試作）：カードの手書き欄に指で書く → 画像を Gemini に直接送って字を読ませ、正解と照らして○×
// ・🔴弱点：よく知られた並びは正解に寄せて読むことがある（加横→加槓）＝「AIが読んだ字」を必ず見せて、最後の○×は本人が押す
// ・対象は漢字・人名のカードだけ（穴埋めは答えが長いので今までどおり自己採点）
// ・GAS を通さない＝OKL配信と分け合っている urlfetch の上限を使わない
// ・API キーは公開リポジトリに置かない。スマホで1回入れて IndexedDB（mjdrill/kv の 'geminiKey'）に保存
var Tegaki = (function () {
  // 11/29 試験の経緯：
  //  ・正解を渡して○×を出させると、3.5-flash-lite は正解に寄せて読み、ちがう字を○にした（加横→加槓・労月→撈月）
  //  ・3.5-flash は厳しくて良いが、無料枠は1日20回・1分5回＝53枚を1周できない。3.7・3.8 は20秒超え
  //  ⇒ AIには正解を教えず「書いてある字をそのまま書き起こす」だけを頼み、正解との照らし合わせはここ（compare）でやる
  //    lite でも寄せようがない・無料枠は1日500回・1分15回
  var MODEL = 'gemini-3.5-flash-lite';
  // 別の書き方も正解にするカード（規定の表記）
  var ALT = { k01: ['石並'] };
  var KEY_NAME = 'geminiKey';
  var key = null, strokes = [], cur = null, cv = null, ctx = null;

  function db() {
    return new Promise(function (ok, ng) {
      var rq = indexedDB.open('mjdrill', 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore('kv'); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { ng(rq.error); };
    });
  }
  function loadKey() {
    return db().then(function (d) {
      return new Promise(function (ok, ng) {
        var rq = d.transaction('kv').objectStore('kv').get(KEY_NAME);
        rq.onsuccess = function () { key = rq.result || null; ok(key); };
        rq.onerror = function () { ng(rq.error); };
      });
    });
  }
  function saveKey(k) {
    return db().then(function (d) {
      return new Promise(function (ok, ng) {
        var tx = d.transaction('kv', 'readwrite');
        if (k) tx.objectStore('kv').put(k, KEY_NAME); else tx.objectStore('kv').delete(KEY_NAME);
        tx.oncomplete = function () { key = k || null; ok(); };
        tx.onerror = function () { ng(tx.error); };
      });
    });
  }
  loadKey().catch(function (e) { UI.toast('手書き判定のキーが読めません：' + e); });

  function on(c) { return c.cat === 'kanji' || c.cat === 'jinmei'; }

  function padHtml() {
    return '<div class="tegaki"><canvas id="tgPad"></canvas>' +
      '<div class="tg-btns"><button id="tgUndo" type="button">1画戻す</button><button id="tgClear" type="button">全部消す</button>' +
      '<button id="tgJudge" type="button" class="primary">' + (key ? '✍️ 判定' : '🔑 キーを入れる') + '</button></div>' +
      '<div id="tgRes" class="tg-res" hidden></div>' +
      (key ? '<button id="tgKey" type="button" class="tg-key">キーを入れ直す</button>' : '') + '</div>';
  }

  // 手書き欄を動かす（render のたびに呼ぶ）
  function mount() {
    cv = document.getElementById('tgPad');
    if (!cv) return;
    strokes = []; cur = null;
    var r = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    cv.width = Math.round(w * r); cv.height = Math.round(h * r);
    ctx = cv.getContext('2d');
    ctx.setTransform(r, 0, 0, r, 0, 0);
    redraw();
    function pt(e) { var b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
    cv.addEventListener('pointerdown', function (e) { e.preventDefault(); cv.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); redraw(); });
    cv.addEventListener('pointermove', function (e) { if (!cur) return; e.preventDefault(); cur.push(pt(e)); redraw(); });
    function end() { cur = null; }
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
  }
  function redraw() {
    var w = cv.clientWidth, h = cv.clientHeight;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(3, w / 110); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    strokes.forEach(function (s) {
      ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]);
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1] + 0.1);
      for (var i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]);
      ctx.stroke();
    });
  }
  // 送る画像：横 800px までに縮めた PNG（白地に黒）
  function image() {
    var w = Math.min(800, cv.width), h = Math.round(cv.height * w / cv.width);
    var c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    var x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(cv, 0, 0, w, h);
    return c2.toDataURL('image/png');
  }

  // AIへの頼みごと：正解は渡さない（渡すと正解に寄せて読む）
  var PROMPT = [
    '画像は、スマホの画面に指で書いた手書きの漢字です（麻雀の用語や人名）。',
    '書かれている字を、見えたとおりに1字ずつ書き起こして read に入れてください。',
    '・ありそうな言葉に直さない。たとえば点画やへん・つくりがちがえば、意味の通らない字の並びになっても、書かれた字のまま書く。',
    '・形が崩れていても、どの字かが分かればその字にする。どうしても読めない字は「？」。',
    '・改行や字の間のすき間は無視して、左上から順につなげる。ひらがな・カタカナ・記号もそのまま。'
  ].join('\n');

  // 照らし合わせ：区切り（／・空白・改行）は無視。（ ）の中は別の書き方＝外だけ／中だけ／両方 のどれでも正解
  // 么と幺は形がほぼ同じでAIが見分けられない（11/29 么九牌→幺九牌と読んだ）ので同じ字あつかい
  function norm(s) { return String(s).replace(/[\s／\/・、,，]/g, '').replace(/幺/g, '么'); }
  function answers(c) {
    var a = c.a, list = [];
    var m = a.match(/^(.*)（(.*)）$/);
    if (m) list.push(m[1], m[2], m[1] + m[2]); else list.push(a);
    return list.concat(ALT[c.id] || []).map(norm);
  }
  function compare(c, read) {
    var r = norm(read), cands = answers(c);
    if (cands.indexOf(r) >= 0) return { ok: true, comment: 'OK' };
    var best = cands[0];
    cands.forEach(function (x) { if (Math.abs([...x].length - [...r].length) < Math.abs([...best].length - [...r].length)) best = x; });
    var A = [...best], R = [...r];
    if (A.length === R.length) {
      var diff = [];
      A.forEach(function (ch, i) { if (ch !== R[i]) diff.push((i + 1) + '文字目が「' + R[i] + '」→ 正しくは「' + ch + '」'); });
      return { ok: false, comment: diff.join('／') };
    }
    return { ok: false, comment: '字数がちがいます（書いた字 ' + R.length + '字・正解 ' + A.length + '字）' };
  }

  // 判定：Promise<{ ok, read, comment, img, sec }>
  function judge(c) {
    if (!strokes.length) return Promise.reject(new Error('まだ何も書いていません'));
    return judgeImage(c, image());
  }
  // 画像（dataURL）を判定。検査（クロコが用意した画像で精度を見る）からも呼ぶ
  // 混雑（503）・回数の上限（429）は2秒おいて1回だけやり直す
  function judgeImage(c, img, model) {
    return judgeOnce(c, img, model).catch(function (e) {
      if (!e.retry) throw e;
      return new Promise(function (ok) { setTimeout(ok, 2000); }).then(function () { return judgeOnce(c, img, model); });
    });
  }
  function judgeOnce(c, img, model) {
    if (!key) return Promise.reject(new Error('キーが入っていません'));
    var t0 = Date.now();
    model = model || MODEL;
    var body = {
      contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: 'image/png', data: img.split(',')[1] } }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', properties: { read: { type: 'STRING' } }, required: ['read'] }
      }
    };
    // 20秒で打ち切る（電波が悪いと返事が来ないまま待ち続けるため）
    var ac = new AbortController(), timer = setTimeout(function () { ac.abort(); }, 20000);
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ac.signal
    }).catch(function (e) {
      throw new Error(e.name === 'AbortError' ? '20秒たっても返事がありません（電波を確認してもう一度）' : '通信できません（' + e.message + '）');
    }).finally(function () { clearTimeout(timer); }).then(function (res) {
      return res.json().then(function (j) {
        if (!res.ok) {
          var msg = (j.error && j.error.message) || ('HTTP ' + res.status), err;
          if (res.status === 429) err = new Error('無料枠の回数の上限です。1分ほど待つか、今日はもう使えないかもしれません（' + msg.slice(0, 60) + '）');
          else if (res.status === 503) err = new Error('Gemini が混んでいます。少しおいてもう一度');
          else if (res.status === 400 || res.status === 403) err = new Error('キーが使えません。「キーを入れ直す」から入れ直してください（' + msg.slice(0, 60) + '）');
          else err = new Error(msg);
          err.retry = res.status === 429 || res.status === 503;
          throw err;
        }
        var txt = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
        if (!txt) throw new Error('返事が空でした');
        var read = String(JSON.parse(txt).read || ''), v = compare(c, read);
        return { ok: v.ok, read: read, comment: v.comment, img: img, sec: (Date.now() - t0) / 1000 };
      });
    });
  }

  function resultHtml(r) {
    return '<div class="tg-verdict ' + (r.ok ? 'ok' : 'ng') + '"><img src="' + r.img + '" alt="書いた字">' +
      '<div><b>' + (r.ok ? '○ 書けています' : '× ちがいます') + '</b>' +
      '<p>AIが読んだ字：' + UI.esc(r.read) + '</p>' + (r.ok ? '' : '<p>' + UI.esc(r.comment) + '</p>') +
      '<small>' + r.sec.toFixed(1) + '秒・AIの読みちがいのこともあるので、最後は下の○×で記録</small></div></div>';
  }

  function askKey() {
    var k = window.prompt('Gemini の API キー（AQ. か AIza で始まる文字）を貼ってください。\nこのスマホの中だけに保存します。空にして OK でキーを消します。', '');
    if (k === null) return Promise.resolve(false);
    k = k.replace(/\s/g, ''); // 貼るときに混ざる空白・改行を取る
    // キー一覧の「…」で省略された表示をコピーすると短くなる（11/29 スマホで発生）
    if (k && (k.length < 35 || k.indexOf('…') >= 0 || k.indexOf('...') >= 0)) {
      alert('キーが短すぎるか「…」が入っています（' + k.length + '文字）。省略された表示をコピーしたかもしれません。キーの右のコピーボタンでコピーし直してください。');
      return Promise.resolve(false);
    }
    return saveKey(k).then(function () { UI.toast(k ? 'キーを保存しました（' + k.length + '文字・' + k.slice(0, 4) + '…' + k.slice(-3) + '）' : 'キーを消しました'); return true; })
      .catch(function (e) { alert('キーを保存できませんでした：' + e); return false; });
  }

  document.addEventListener('click', function (e) {
    if (e.target.id === 'tgUndo') { strokes.pop(); redraw(); }
    if (e.target.id === 'tgClear') { strokes = []; redraw(); }
  });

  return { on: on, padHtml: padHtml, mount: mount, judge: judge, judgeImage: judgeImage, resultHtml: resultHtml, askKey: askKey, saveKey: saveKey, hasKey: function () { return !!key; }, _compare: compare };
})();
