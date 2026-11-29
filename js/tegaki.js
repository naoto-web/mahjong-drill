// tegaki.js — 手書き判定（11/29 試作）：カードの手書き欄に指で書く → 画像を Gemini に直接送って字を読ませ、正解と照らして○×
// ・🔴弱点：よく知られた並びは正解に寄せて読むことがある（加横→加槓）＝「AIが読んだ字」を必ず見せて、最後の○×は本人が押す
// ・対象：🔄11/30〜 答えが長い文・式のカード以外は全部（漢字・人名・穴埋め・用語）。空欄①②…ごとに手書き欄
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
  var key = null;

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

  // 🔄11/30 Naoto「規定問題を全部書き込み式に」：漢字・人名に加えて、穴埋め・用語も手書き。空欄（①②…）ごとに手書き欄を分ける
  //  ・答えが長い文・式のカード（空欄1つの答えが15字以上）だけは今までどおり頭で答えて裏返す（スマホに長文は書けない・1字ずつの照合ができない）
  //  ・最後の○×は今までどおり毎回本人が押す（Naoto：自分の書いた字がちゃんと読まれたか確かめたい）
  var LONG = 14;
  function blanks(c) { // [{ label:'①', a:'136' }, …]（空欄1つなら label は ''）
    var parts = c.a.split(/(?=[①-⑩])/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length > 1 && parts.every(function (s) { return /^[①-⑩]/.test(s); })) return parts.map(function (s) { return { label: s[0], a: s.slice(1).trim() }; });
    return [{ label: '', a: c.a }];
  }
  function on(c) { return blanks(c).every(function (b) { return [...b.a.replace(/（.*?）/g, '')].length <= LONG; }); }

  var pads = []; // [{ cv, ctx, strokes }]
  function padHtml(c) {
    var bs = blanks(c), multi = bs.length > 1;
    return '<div class="tegaki' + (multi ? ' multi' : '') + '">' + bs.map(function (b, i) {
      return '<div class="tg-pad">' + (multi ? '<span class="tg-lab">' + b.label + '</span>' : '') + '<canvas data-pad="' + i + '"></canvas>' +
        '<button type="button" class="tg-undo" data-undo="' + i + '">1画戻す</button><button type="button" class="tg-clr" data-clr="' + i + '">消す</button></div>';
    }).join('') +
      '<div class="tg-btns"><button id="tgJudge" type="button" class="primary">' + (key ? '✍️ 判定' : '🔑 キーを入れる') + '</button></div>' +
      '<div id="tgRes" class="tg-res" hidden></div>' +
      (key ? '<button id="tgKey" type="button" class="tg-key">キーを入れ直す</button>' : '') + '</div>';
  }

  // 手書き欄を動かす（render のたびに呼ぶ）
  function mount() {
    pads = [];
    document.querySelectorAll('.tegaki canvas[data-pad]').forEach(function (cv) {
      var p = { cv: cv, strokes: [], cur: null };
      var r = window.devicePixelRatio || 1;
      cv.width = Math.round(cv.clientWidth * r); cv.height = Math.round(cv.clientHeight * r);
      p.ctx = cv.getContext('2d'); p.ctx.setTransform(r, 0, 0, r, 0, 0);
      pads.push(p); redraw(p);
      function pt(e) { var b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
      cv.addEventListener('pointerdown', function (e) { e.preventDefault(); cv.setPointerCapture(e.pointerId); p.cur = [pt(e)]; p.strokes.push(p.cur); redraw(p); });
      cv.addEventListener('pointermove', function (e) { if (!p.cur) return; e.preventDefault(); p.cur.push(pt(e)); redraw(p); });
      function end() { p.cur = null; }
      cv.addEventListener('pointerup', end);
      cv.addEventListener('pointercancel', end);
    });
  }
  function redraw(p) {
    var cv = p.cv, ctx = p.ctx, w = cv.clientWidth, h = cv.clientHeight;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(3, Math.min(w, h * 2.2) / 110); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    p.strokes.forEach(function (s) {
      ctx.beginPath(); ctx.moveTo(s[0][0], s[0][1]);
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1] + 0.1);
      for (var i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]);
      ctx.stroke();
    });
  }
  // 送る画像：横 800px までに縮めた PNG（白地に黒）
  function image(p) {
    var cv = p.cv, w = Math.min(800, cv.width), h = Math.round(cv.height * w / cv.width);
    var c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    var x = c2.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(cv, 0, 0, w, h);
    return c2.toDataURL('image/png');
  }

  // AIへの頼みごと：正解は渡さない（渡すと正解に寄せて読む）
  function prompt(n) {
    return [
      '画像は' + (n > 1 ? n + '枚あり、どれも' : '') + '、スマホの画面に指で書いた手書きの字です（麻雀の用語・人名・競技規定の言葉や数字）。',
      '書かれている字を、見えたとおりに1字ずつ書き起こして reads に入れてください（画像1枚につき1つ、画像の順番どおり）。いちばんそう見える読みを read に、ほかに考えられる読み（形の似た別の字など）があれば alts に2つまで（なければ空）。',
      '・ありそうな言葉に直さない。たとえば点画やへん・つくりがちがえば、意味の通らない字の並びになっても、書かれた字のまま書く。',
      '・形が崩れていても、どの字かが分かればその字にする。どうしても読めない字は「？」。何も書いていない画像は空の文字。',
      '・改行や字の間のすき間は無視して、左上から順につなげる。漢字・ひらがな・カタカナ・数字・記号（＋ − △ 〜 ・ など）もそのまま。数字は半角。'
    ].join('\n');
  }

  // 照らし合わせ：区切り（／・空白・改行）は無視。（ ）の中は別の書き方＝外だけ／中だけ／両方 のどれでも正解
  // 么と幺は形がほぼ同じでAIが見分けられない（11/29 么九牌→幺九牌と読んだ）ので同じ字あつかい
  // 数字・記号は全角半角をそろえる（AIは半角、規定の答えは全角のことがある）。マイナスと△はどちらも「減らす」の意味で同じあつかい
  function norm(s) {
    return String(s).replace(/[０-９Ａ-Ｚａ-ｚ]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[＋]/g, '+').replace(/[−ー－‐-]/g,function (ch, i, all) { return /\d/.test(all[i + 1] || '') ? '△' : ch; })
      .replace(/[\s／\/・、,，]/g, '').replace(/幺/g, '么');
  }
  function answers(b, id) {
    var a = b.a, list = [];
    var m = a.match(/^(.*)（(.*)）$/);
    if (m) list.push(m[1], m[2], m[1] + m[2]); else list.push(a);
    return list.concat((id && ALT[id]) || []).map(norm);
  }
  function compare(b, read, id) {
    var r = norm(read), cands = answers(b, id);
    if (!r) return { ok: false, comment: '何も書いていません' };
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

  // 🔄11/30 Naoto「槓を積と読まれた＝精度がまだこんなものか」→ 2つ足した
  //  ①候補：AIに読みの候補（ほかに考えられる読み）を2つまで出させる。1番目がちがっても候補に正解があれば「△ たぶん書けている」
  //    （正解は渡さないので寄せて読む心配はない）
  //  ②読み直し：Lite の読みが正解と合わない欄があれば、その欄だけ Flash（精度が高い・無料は1日20回）でもう一度読む
  //  11/30 PCで測った：Flash は考える量が標準だと45秒たっても返事なし・thinkingLevel minimal なら1.4秒（その1回は「槩」と読みちがい）
  //   ⇒ minimal で12秒まで待つ。返事がなければ Lite の結果のまま（Flash は「もう一人の意見」あつかい）
  var FLASH = 'gemini-3.5-flash';

  // 判定：Promise<{ ok, items:[{ label, a, read, alts, ok, maybe, comment, img, lite }], sec, flash }>
  function judge(c) {
    if (!pads.some(function (p) { return p.strokes.length; })) return Promise.reject(new Error('まだ何も書いていません'));
    return judgeImage(c, pads.map(function (p) { return p.strokes.length ? image(p) : null; }));
  }
  // 画像（dataURL・空欄ごとの配列。何も書いていない欄は null）を判定。検査（クロコが用意した画像で精度を見る）からも呼ぶ
  function judgeImage(c, imgs, model) {
    if (typeof imgs === 'string') imgs = [imgs];
    var t0 = Date.now(), bs = blanks(c);
    function build(reads, idx) { // reads[k] は idx[k] 番目の欄の読み
      return idx.map(function (i, k) {
        var b = bs[i], r = reads[k] || { read: '', alts: [] }, id = bs.length === 1 ? c.id : null;
        var v = compare(b, r.read, id);
        var hit = !v.ok && (r.alts || []).filter(function (a) { return compare(b, a, id).ok; })[0];
        return { label: b.label, a: b.a, read: r.read, alts: r.alts || [], ok: v.ok, maybe: !!hit, comment: v.comment, img: imgs[i] };
      });
    }
    var all = bs.map(function (b, i) { return i; });
    var sent = all.filter(function (i) { return imgs[i]; });
    return withRetry(function () { return readImages(sent.map(function (i) { return imgs[i]; }), model || MODEL); }).then(function (reads) {
      var got = build(reads, sent), items = all.map(function (i) {
        var k = sent.indexOf(i);
        return k >= 0 ? got[k] : { label: bs[i].label, a: bs[i].a, read: '', alts: [], ok: false, maybe: false, comment: '何も書いていません', img: null };
      });
      var redo = sent.filter(function (i) { return !items[i].ok; });
      var res = { items: items, flash: '' };
      if (!redo.length || model) return res; // 検査でモデルを指定したときは読み直さない
      // ② Flash で読み直す（失敗しても Lite の結果は出す）
      return readImages(redo.map(function (i) { return imgs[i]; }), FLASH, 12000).then(function (reads2) {
        var again = build(reads2, redo);
        redo.forEach(function (i, k) { again[k].lite = items[i].read; items[i] = again[k]; });
        res.flash = 'ok';
        return res;
      }).catch(function (e) { res.flash = e.status === 429 ? '今日の Flash の無料回数を使い切りました（Lite の読みのまま）' : 'Flash で読み直せませんでした（' + e.message.slice(0, 40) + '）'; return res; });
    }).then(function (res) {
      res.ok = res.items.every(function (x) { return x.ok; });
      res.sec = (Date.now() - t0) / 1000;
      return res;
    });
  }
  // 混雑（503）・1分の回数の上限（429）は2秒おいて1回だけやり直す
  function withRetry(f) {
    return f().catch(function (e) {
      if (!e.retry) throw e;
      return new Promise(function (ok) { setTimeout(ok, 2000); }).then(f);
    });
  }
  // 画像（1枚以上）を読ませる → Promise<[{ read, alts }]>
  function readImages(imgs, model, limit) {
    if (!key) return Promise.reject(new Error('キーが入っていません'));
    limit = limit || 20000;
    var parts = [{ text: prompt(imgs.length) }];
    imgs.forEach(function (im) { parts.push({ inline_data: { mime_type: 'image/png', data: im.split(',')[1] } }); });
    var body = {
      contents: [{ parts: parts }],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT', required: ['reads'], properties: {
            reads: { type: 'ARRAY', items: { type: 'OBJECT', required: ['read', 'alts'], properties: { read: { type: 'STRING' }, alts: { type: 'ARRAY', items: { type: 'STRING' } } } } }
          }
        }
      }
    };
    if (model === FLASH) body.generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    // 打ち切る（電波が悪いと返事が来ないまま待ち続けるため）＝Lite 20秒・Flash 12秒
    var ac = new AbortController(), timer = setTimeout(function () { ac.abort(); }, limit);
    return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ac.signal
    }).catch(function (e) {
      throw new Error(e.name === 'AbortError' ? (limit / 1000) + '秒たっても返事がありません（電波を確認してもう一度）' : '通信できません（' + e.message + '）');
    }).finally(function () { clearTimeout(timer); }).then(function (res) {
      return res.json().then(function (j) {
        if (!res.ok) {
          var msg = (j.error && j.error.message) || ('HTTP ' + res.status), err;
          if (res.status === 429) err = new Error('無料枠の回数の上限です。1分ほど待つか、今日はもう使えないかもしれません（' + msg.slice(0, 60) + '）');
          else if (res.status === 503) err = new Error('Gemini が混んでいます。少しおいてもう一度');
          else if (res.status === 400 || res.status === 403) err = new Error('キーが使えません。「キーを入れ直す」から入れ直してください（' + msg.slice(0, 60) + '）');
          else err = new Error(msg);
          err.retry = res.status === 429 || res.status === 503;
          err.status = res.status;
          throw err;
        }
        var txt = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts.map(function (p) { return p.text || ''; }).join('');
        if (!txt) throw new Error('返事が空でした');
        return (JSON.parse(txt).reads || []).map(function (r) {
          return typeof r === 'string' ? { read: r, alts: [] } : { read: String(r.read || ''), alts: (r.alts || []).map(String).filter(function (a) { return a && a !== r.read; }).slice(0, 2) };
        });
      });
    });
  }

  // 結果：空欄ごとに「書いた字の画像・AIが読んだ字（候補・Flashの読み直し）・ちがうところ」。最後の○×は本人（kitei.js の下のボタン）
  function resultHtml(r) {
    return r.items.map(function (x) {
      var st = x.ok ? 'ok' : x.maybe ? 'maybe' : 'ng';
      var head = x.ok ? '○ 書けています' : x.maybe ? '△ たぶん書けています（AIは迷った）' : '× ちがいます';
      return '<div class="tg-verdict ' + st + '">' + (x.img ? '<img src="' + x.img + '" alt="書いた字">' : '<div class="tg-noimg">（書いていない）</div>') +
        '<div><b>' + x.label + head + '</b>' +
        '<p>AIが読んだ字：' + UI.esc(x.read || '—') + (x.lite != null && x.lite !== x.read ? '<small>（軽いAIは「' + UI.esc(x.lite) + '」→ Flashで読み直し）</small>' : '') + '</p>' +
        (x.alts.length ? '<p class="tg-alts">ほかの候補：' + x.alts.map(UI.esc).join('・') + '</p>' : '') +
        (x.ok || x.maybe ? '' : '<p>' + UI.esc(x.comment) + '</p>') + '</div></div>';
    }).join('') + (r.flash && r.flash !== 'ok' ? '<p class="tg-note">⚠️ ' + UI.esc(r.flash) + '</p>' : '') +
      '<p class="tg-note">' + r.sec.toFixed(1) + '秒' + (r.flash === 'ok' ? '（Flashで読み直しあり）' : '') + '・AIの読みちがいのこともあるので、自分の字と見比べて下の○×で記録</p>';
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
    var u = e.target.closest('[data-undo]'), c = e.target.closest('[data-clr]');
    if (u && pads[+u.dataset.undo]) { var p = pads[+u.dataset.undo]; p.strokes.pop(); redraw(p); }
    if (c && pads[+c.dataset.clr]) { var q = pads[+c.dataset.clr]; q.strokes = []; redraw(q); }
  });

  return { on: on, blanks: blanks, padHtml: padHtml, mount: mount, judge: judge, judgeImage: judgeImage, resultHtml: resultHtml, askKey: askKey, saveKey: saveKey, hasKey: function () { return !!key; }, _compare: compare };
})();
