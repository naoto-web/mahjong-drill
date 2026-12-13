// book.js — 📕ウザク本（11/29・何切るタブの中のモード）
// ・🔴問題はこの公開リポジトリに置かない：成績シートの「ウザク本」タブ（クロコが書き起こして入れる）を、シートの合言葉で読む → スマホ（IndexedDB 'uzakuBook'）に写しておく＝電波がなくても解ける
// ・正解＝本の答え（受け入れ最大とはかぎらない＝打点・良形も込み）。答えのあとに本の受け入れ一覧と、Naotoの赤ペンのメモ
// ・🔄12/14 本の1回目・2回目の○×もアプリの成績と区別せず合算（Naoto「統一して」・stat()）。11/29の「本の結果は実力に数えない」はやめた
// ・出す順（おまかせ）：最後にまちがえた問題 → 1回も解いていない問題 → あとは最後に解いたのが古い順（同じ組の中はランダム）
//   「まちがいだけ」：最後の結果が×の問題（アプリで解いていなければ本の最後の結果）
var Book = (function () {
  var probs = null, fetched = false, loading = false, err = '';
  var sel = 'auto', q = null, hand = [], pick = null, done = false, judgedAt = 0;
  // 🆕12/4 消した候補（Naoto：さすがにない打牌を自分で消す・次にその問題が出たときも消えたまま）
  //  「🗑 候補を消す」を押してから選択肢をタップ＝消える。手牌の列では薄く・選べない。下の「消した候補」から戻せる
  //  本の答えを消していたら、答えのあとに自動で戻して知らせる（消す前に止めると答えがばれる）
  var hideMode = false, restored = false;
  function hidden() { return q ? Store.bookHide(q.no) : []; }

  function parse(s) { // "123m406p" → [{t, red}]（並んでいる順・0＝赤5）
    var out = [], buf = [];
    s.split('').forEach(function (ch) {
      if (/\d/.test(ch)) buf.push(ch);
      else { var base = { m: 0, p: 9, s: 18, z: 27 }[ch]; buf.forEach(function (d) { out.push({ t: base + (d === '0' ? 4 : +d - 1), red: d === '0' }); }); buf = []; }
    });
    return out;
  }
  function tileOf(s) { return parse(s)[0]; }
  var NAMES = ['一萬', '二萬', '三萬', '四萬', '五萬', '六萬', '七萬', '八萬', '九萬'];
  function tileName(t) { if (t < 9) return NAMES[t]; if (t < 18) return '①②③④⑤⑥⑦⑧⑨'[t - 9]; if (t < 27) return (t - 17) + '索'; return '東南西北白發中'[t - 27]; }
  function key(x) { return x.t + (x.red ? 'r' : ''); }
  function pad(n) { return 'Q' + String(n).padStart(3, '0'); }

  function load() {
    if (loading) return;
    loading = true;
    var first = probs === null;
    (probs === null ? Sync.cache('uzakuBook') : Promise.resolve(probs)).then(function (c) {
      if (c && probs === null) { probs = c; paint(); }
      if (fetched) return;
      return Sync.api({ action: 'book' }).then(function (res) {
        fetched = true; fetchedAt = Date.now(); err = '';
        var changed = !probs || probs.length !== res.rows.length || JSON.stringify(probs) !== JSON.stringify(res.rows);
        probs = res.rows.sort(function (a, b) { return a.no - b.no; });
        if (changed) {
          Sync.cache('uzakuBook', probs).catch(function (e) { UI.toast('ウザク本をスマホに保存できません：' + e); });
          // 🔄11/30 解いている問題も新しい中身に差し替える（解説を足したのに古い写しのまま出ていた）
          if (q) { var nq = probs.filter(function (p) { return p.no === q.no; })[0]; if (nq) q = nq; }
          paint();
        }
      });
    }).catch(function (e) { fetched = true; err = String(e.message || e); paint(); }) // 失敗しても次にアプリを開くまで取り直さない（描き直しのたびに通信しない）
      .then(function () { loading = false; });
  }
  function paint() { if (Nani.isBook() && !editing) Nani.render(); } // メモを書いている途中は描き直さない（書きかけが消える）
  // アプリを開きっぱなしでも、画面に戻ってきたとき（前回の取得から10分以上）にシートを読み直す＝クロコが足した問題・解説が届く
  var fetchedAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && fetched && Date.now() - fetchedAt > 600000) { fetched = false; if (Nani.isBook()) load(); }
  });

  // 🔄12/14 Naoto「本の間違いとアプリ上での間違い区別しなくていい・統一して」：本の1回目・2回目の○×もアプリの成績と合算する
  //  本の分は切った牌の記録がない＝回数と○×だけ。最後の結果はアプリで解いていればアプリ、まだなら本の最後（2回目があれば2回目）
  function stat(p) {
    var s = Store.bookStats()[p.no], n = 0, ok = 0, last = '';
    [p.mine, p.mine2].forEach(function (m) { if (m === '○' || m === '×') { n++; if (m === '○') ok++; last = m === '○' ? 'ok' : 'ng'; } });
    var bookN = n;
    if (s) { n += s.n; ok += s.ok; last = s.last; }
    return n ? { n: n, ok: ok, last: last, d: s ? s.d || '' : '', ng: s ? s.ng : null, ngKnown: s ? s.ngN || 0 : 0 } : null;
  }

  // 次の問題：まちがい（最後が×）→ まだ1回も解いていない → あとは最後に解いたのが古い順（本だけの問題がいちばん古い扱い）
  function pickNext() {
    var list = probs.slice();
    if (sel === 'ng') list = list.filter(function (p) { var s = stat(p); return s && s.last === 'ng'; });
    if (!list.length) return null;
    var st = {}; list.forEach(function (p) { st[p.no] = stat(p); });
    function rank(p) { var s = st[p.no]; if (!s) return 1; return s.last === 'ng' ? 0 : 3; }
    // 🔄11/29 Naoto「スタートがランダムになってない」：同じ組の中は番号順でなくランダム（番号順だと毎回Q00xから＝本の並びを覚えてしまう）
    var rnd = {}; list.forEach(function (p) { rnd[p.no] = Math.random(); });
    list.sort(function (a, b) {
      var ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb;
      if (ra === 3) { var da = st[a.no].d || '', db = st[b.no].d || ''; if (da !== db) return da < db ? -1 : 1; }
      return rnd[a.no] - rnd[b.no];
    });
    // 同じ問題が続かないように。アプリを開き直したときも前回最後に出した問題からは始めない（🔄11/30 Naoto「毎回同じ問題スタートな気がする」）
    var last = q ? q.no : lastNo();
    if (list.length > 1 && list[0].no === last) return list[1];
    return list[0];
  }
  function lastNo() { try { return +localStorage.getItem('mjdrill_bookLast') || 0; } catch (e) { return 0; } }
  function setLastNo(n) { try { localStorage.setItem('mjdrill_bookLast', String(n)); } catch (e) {} } // 小さい印だけ＝保存できなくても困らない
  // 🆕12/4 番号で選ぶ（Naoto：一覧から番号でも選びたい）：sel==='list'。一覧でタップした問題を出し、「次へ」は次の番号へ。最後の番号のあとは一覧に戻る
  function nextInList() {
    if (!q) return null;
    var i = probs.map(function (p) { return p.no; }).indexOf(q.no);
    return i >= 0 && i + 1 < probs.length ? probs[i + 1] : null;
  }
  function newQ() { setQ(sel === 'list' ? nextInList() : pickNext()); }
  function setQ(p) {
    q = p; pick = null; done = false; hideMode = false; restored = false;
    if (!q) return;
    setLastNo(q.no);
    var all = parse(q.hand), d = tileOf(q.draw), i;
    all.sort(function (a, b) { return a.t - b.t || (a.red ? -1 : 1); });
    for (i = all.length - 1; i >= 0; i--) if (all[i].t === d.t && all[i].red === d.red) break; // ツモった牌は右端に（本と同じ）
    if (i >= 0) { all.splice(i, 1); all.push(d); }
    hand = all;
  }

  function headHtml() {
    return '<div class="chips">' + [['auto', 'おまかせ'], ['ng', 'まちがいだけ'], ['list', '番号で選ぶ']].map(function (x) {
      return '<button data-bsel="' + x[0] + '"' + (x[0] === sel ? ' class="on"' : '') + '>' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function render(root, top) {
    if (probs === null) { root.innerHTML = top + headHtml() + '<div class="card"><p>' + (err ? '⚠️ ' + UI.esc(err) : '読み込み中…') + '</p></div>'; load(); return; }
    load();
    if (!probs.length) { root.innerHTML = top + headHtml() + '<div class="card"><p>まだ問題がありません。</p><p class="small">ウザク本の写真をクロコへ送ると、文字にしてここに入ります。</p></div>'; return; }
    if (sel === 'list' && !q) { root.innerHTML = top + headHtml() + listHtml(); return; }
    if (!q) newQ();
    if (!q) { root.innerHTML = top + headHtml() + '<div class="card"><p>🎉 まちがえている問題はありません。</p><p class="small">「おまかせ」で続きを解けます。</p></div>'; return; }
    // 🔄11/29 Naoto：解く前は問題番号・前回の○×を見せない（答えを覚えてしまう）＝答えのあとに出す。手牌は上のほう・1列。ドラは王牌7枚（左から3枚目が表示牌）
    var ind = tileOf(q.ind), wall = '';
    for (var w = 0; w < 7; w++) wall += w === 2 ? Tiles.one(ind.t, { red: ind.red }) : Tiles.one(0, { back: true });
    var h = top + headHtml() + '<div class="card nani-card book' + (done ? '' : ' mid-q') + '" id="bookBox">';
    h += '<div class="book-meta">' + (sel === 'list' ? '<b>' + pad(q.no) + '</b> ' : '') + UI.esc(q.kyoku + ' ' + q.seat + ' ' + q.jun + '巡目') +
      '<span class="book-wall">ドラ表示<span class="wall">' + wall + '</span></span></div>';
    var hid = hidden();
    h += '<div class="nani-pick">';
    hand.forEach(function (x, i) {
      var cls = pick === i ? 'on' : hid.indexOf(key(x)) >= 0 ? 'gone' : '';
      if (done) { var a = tileOf(q.ans).t; cls = x.t === a ? (pick !== null && hand[pick].t === a ? 'hit' : 'miss') : pick === i ? 'extra' : ''; }
      h += '<button type="button" data-bi="' + i + '" class="' + cls + (i === hand.length - 1 ? ' draw' : '') + '">' + Tiles.one(x.t, { red: x.red }) + '</button>';
    });
    h += '</div>';
    // 🆕12/5 鳴いたメンツ（q.naki＝"111z"・複数は空白区切り）＝手牌の下に表示だけ（選べない）
    if (q.naki) h += '<div class="book-naki"><span class="small">鳴き</span> ' + q.naki.split(/\s+/).map(function (m) { return tilesHtml(m); }).join(' ') + '</div>';
    // 選ぶボタン＝画面のまん中に大きく（何切ると同じ・同じ牌は1つ＝赤5は別）
    if (!done) {
      var seen = {}, ch = [];
      hand.forEach(function (x, i) { var k = key(x); if (!(k in seen) && hid.indexOf(k) < 0) { seen[k] = i; ch.push(i); } });
      ch.sort(function (a, b) { return hand[a].t - hand[b].t || (hand[a].red ? 1 : -1); });
      h += '<div class="nani-choice' + (hideMode ? ' hiding' : '') + '" style="--c:' + Nani.choiceCols(ch.length) + '">' + ch.map(function (i) {
        return '<button type="button" data-bi="' + i + '"' + (pick !== null && key(hand[pick]) === key(hand[i]) ? ' class="on"' : '') + '>' + Tiles.one(hand[i].t, { red: hand[i].red }) + '</button>'; }).join('') + '</div>';
      h += hideBarHtml(hid);
    }
    if (done) h += resultHtml();
    h += '</div><div class="chin-bar"><button id="bMain" class="primary chin-main">' + mainLabel() + '</button></div>';
    root.innerHTML = h;
  }
  // 番号の一覧：アプリで最後に○＝緑・×＝赤・まだ＝白（本の1回目が×だった問題は小さく「本×」）
  function listHtml() {
    var h = '<div class="card"><p class="small">番号をタップ → その問題へ。「次へ」で次の番号に進みます。<br>🟢 最後に正解　🔴 最後にまちがい　⚪ まだ解いていない（本で解いた分も含む）</p><div class="book-list">';
    probs.forEach(function (p) {
      var s = stat(p), cls = s ? (s.last === 'ng' ? 'ng' : 'ok') : 'new';
      h += '<button data-bno="' + p.no + '" class="' + cls + '">' + p.no + '</button>';
    });
    return h + '</div></div>';
  }
  function mainLabel() { return done ? '次へ ▶' : pick === null ? 'パス（答えを見る）' : 'これを切る'; }
  function hideBarHtml(hid) {
    var h = '<div class="book-hide">';
    h += hideMode ? '<p class="bh-msg">消す牌をタップ <button data-hide="mode" class="primary">終わる</button></p>'
      : '<button data-hide="mode" class="bh-btn">🗑 候補を消す</button>';
    if (hid.length) {
      h += '<span class="bh-list">消した候補 ' + hid.map(function (k) {
        return '<button data-unhide="' + k + '" title="戻す">' + Tiles.one(parseInt(k, 10), { red: /r$/.test(k) }) + '</button>'; }).join('') +
        ' <button data-hide="all" class="link">全部戻す</button></span>';
    }
    return h + '</div>';
  }
  function setHidden(list) { Store.setBookHide(q.no, list); }

  function resultHtml() {
    var a = tileOf(q.ans).t, pt = pick === null ? null : hand[pick].t, ok = pt === a, pass = pt === null;
    var st = stat(q);
    var h = '<div class="book-after"><b>' + pad(q.no) + '</b></div>';
    // 🔄12/14 Naoto：判定の枠に正解の牌を大きく
    var at = tileOf(q.ans);
    h += '<div class="chin-judge ' + (ok ? 'ok' : pass ? 'pass' : 'ng') + '"><div class="cj-big">' + (ok ? '⭕ 正解！' : pass ? '⏭ パス' : '❌ 不正解') + '</div>' +
      '<div class="cj-ans">' + Tiles.one(at.t, { red: at.red }) + '<span>' + tileName(a) + '切り</span></div></div>';
    h += historyHtml(st);
    if (q.exp) h += '<div class="book-exp"><div class="be-h">📖 本の解説</div>' + expHtml(q.exp) + '</div>';
    if (restored) h += '<p class="book-restored">🗑 本の答え（' + tileName(a) + '）を候補から消していたので戻しました</p>';
    else { var hid = hidden(); if (hid.length) h += '<p class="small">この問題で消している候補：' + hid.map(function (k) { return tileName(parseInt(k, 10)); }).join('・') + '（解くときの下の欄から戻せます）</p>'; }
    h += noteHtml();
    h += '<table class="nani-table"><tr><th>切る牌</th><th>受け入れ（本・' + q.sh + 'シャンテン）</th></tr>';
    var inList = false;
    (q.list || []).forEach(function (l) {
      var t = tileOf(l[0]).t, cls = t === a ? 'best' : t === pt ? 'mine' : '';
      if (t === pt) inList = true;
      h += '<tr class="' + cls + '"><td>' + Tiles.one(t) + (typeof l[2] === 'number' ? '<small>' + (l[2] === 0 ? 'テンパイ' : l[2] + 'シャンテン') + '</small>' : l[2] ? '<small>' + UI.esc(l[2]) + '</small>' : '') + (t === pt ? '<small>←選んだ</small>' : '') + (t === a ? '<small class="ans">本の答え</small>' : '') + '</td><td><b>' + l[1] + '枚</b></td></tr>';
    });
    if (pt !== null && !inList) h += '<tr class="mine"><td>' + Tiles.one(pt) + '<small>←選んだ</small></td><td><small>本の一覧にない（受け入れが少ない）</small></td></tr>';
    return h + '</table>' + (q.exp ? '' : '<p class="small">本の答えは受け入れ枚数だけでなく、打点・良形への変化も込みで決まっています。</p>');
  }
  // 🆕12/14 この問題の成績：解いた回数・正解・まちがい＋まちがえたときに選んだ牌（多い順）
  function historyHtml(st) {
    if (!st) return '';
    var ngN = st.n - st.ok;
    var h = '<div class="book-hist"><div class="bh-nums"><b>' + st.n + '回</b>解いて　<span class="okc">⭕ ' + st.ok + '回</span>　<span class="ngc">❌ ' + ngN + '回</span></div>';
    if (ngN) {
      var ng = st.ng || {}, ks = Object.keys(ng).sort(function (x, y) { return ng[y] - ng[x]; });
      var old = ngN - st.ngKnown; // 本の分・12/14より前の分＝切った牌が残っていない
      h += '<div class="bh-ng"><span class="small">まちがえたときに選んだ牌</span><div class="bh-tiles">' + ks.map(function (k) {
        return '<span class="bh-item">' + (k === 'pass' ? '<small>パス</small>' : Tiles.one(+k)) + '<small>×' + ng[k] + '</small></span>'; }).join('') +
        (old > 0 ? '<span class="bh-item"><small>牌の記録なし ' + old + '回</small></span>' : '') + '</div></div>';
    }
    return h + '</div>';
  }
  // 牌の入った文（本の解説・赤ペン・追加メモ）。牌の書き方：
  //  ・[ ] の中＝牌（[5m] [123p] [四] [⑧] [中] [四五六] など・漢数字＝萬子、丸数字＝筒子、東南西北白發中）
  //  ・かっこなしでも牌にする＝「数字＋m/p/s/z」（4m 8p 3s 0s＝赤5）と丸数字（⑧）。漢数字はかっこの中だけ（「一通」「一番」と区別できないため）
  //  ・**太字**
  var KAN = '一二三四五六七八九', MARU = '①②③④⑤⑥⑦⑧⑨', JI = '東南西北白發中';
  function toCode(inner) { // かっこの中 → "4m8p7z"（牌でなければ null）
    var out = '', s = inner.replace(/\s+/g, '').replace(/発/g, '發'), m;
    while (s) {
      if ((m = /^\d+[mpsz]/.exec(s))) { out += m[0]; s = s.slice(m[0].length); continue; }
      var ch = s[0];
      if (KAN.indexOf(ch) >= 0) out += (KAN.indexOf(ch) + 1) + 'm';
      else if (MARU.indexOf(ch) >= 0) out += (MARU.indexOf(ch) + 1) + 'p';
      else if (JI.indexOf(ch) >= 0) out += (JI.indexOf(ch) + 1) + 'z';
      else return null;
      s = s.slice(1);
    }
    return out || null;
  }
  function tilesHtml(code) { return '<span class="be-t">' + parse(code).map(function (x) { return Tiles.one(x.t, { red: x.red }); }).join('') + '</span>'; }
  function richText(s) {
    return UI.esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/\[([^\]\n]{1,30})\]/g, function (m, inner) { var c = toCode(inner); return c ? tilesHtml(c) : m; })
      .replace(/(^|[^0-9A-Za-z])((?:\d+[mpsz])+)(?![0-9A-Za-z])/g, function (m, pre, code) { return pre + tilesHtml(code); })
      .replace(/[①-⑨]+/g, function (m) { return tilesHtml(toCode(m)); })
      .replace(/[東南西北白發発中]+/g, honor)
      .replace(/\n/g, '<br>');
  }
  // 🆕12/14 Naoto「メモの東とかって牌の画像として表示されないの？」：かっこなしの字牌も、牌の話のときだけ絵にする
  //  前＝漢字でない（「打」はOK）・「ん」でない（真ん中）／後ろ＝牌の話で続く文字（を・ポン・トイツ・引き・切り…）／東家・東1局・途中・中途・心中・一発などは前後が漢字か数字なので絵にしない
  //  それでもまちがえる言い回しは HONOR_NG に足す。必ず絵にしたいときは [中] とかっこで
  var HONOR_NEXT = 'をのポトカ単引切暗対待受シとやはがも・、。，）) \n<', HONOR_NG = ['中を切れ', '真ん中', '中ぶく', 'この中', 'その中', 'の中から'];
  function honor(m, off, s) {
    var prev = s[off - 1] || '', next = s[off + m.length] || '';
    var strong = next && 'ポトカ暗単'.indexOf(next) >= 0; // 東ポン・南トイツ・白暗刻など＝前が漢字でも牌（一応東ポン）
    if (prev && /[0-9０-９]/.test(prev)) return m;
    if (!strong && prev && /[一-鿿々]/.test(prev) && prev !== '打') return m;
    if (prev === 'ん') return m;
    if (next && HONOR_NEXT.indexOf(next) < 0) return m;
    for (var i = 0; i < HONOR_NG.length; i++) { var w = HONOR_NG[i], j = s.lastIndexOf(w, off + m.length); if (j >= 0 && j <= off && off < j + w.length) return m; }
    return tilesHtml(toCode(m));
  }
  // 本の解説（11/29）：1文ずつ改行して読みやすく（🔄11/30 Naoto「改行がなく読みづらい」）。「」（）の中の。では切らない
  function expHtml(s) {
    var lines = [], cur = '', depth = 0, bold = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '\n') { if (cur.trim()) lines.push(cur.trim()); cur = ''; continue; }
      if (s.slice(i, i + 2) === '**') { cur += '**'; i++; bold = !bold; continue; } // 太字の途中では切らない
      cur += ch;
      if ('「（'.indexOf(ch) >= 0) depth++;
      else if ('」）'.indexOf(ch) >= 0) depth = Math.max(0, depth - 1);
      else if ('。？'.indexOf(ch) >= 0 && depth === 0 && !bold) { lines.push(cur.trim()); cur = ''; }
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines.map(function (l) { return '<p class="be-s">' + richText(l) + '</p>'; }).join('');
  }
  // 📝 自分のメモ（🔄11/30 Naoto「追加ではなく既存のメモを修正できる形に」）：最初は本の赤ペンのメモ → 「直す」で書きかえ・書き足し。牌の書き方は richText と同じ
  var editing = false;
  function noteText() { var n = Store.bookNote(q.no); return n === null ? (q.memo || '') : n; }
  function noteHtml() {
    var t = noteText();
    if (editing) {
      return '<div class="book-memo edit"><b>📝 自分のメモ</b><textarea id="bNoteTx" rows="4" placeholder="例：4mより7pを残す。[中]のポンも考える">' + UI.esc(t) + '</textarea>' +
        '<p class="small">牌の書き方：<b>4m 8p 3s</b>（数字＋m萬子・p筒子・s索子／0＝赤5）→ 牌の絵になります。①〜⑨もピンズの絵に。漢字は [四] [中] のようにかっこで。</p>' +
        '<div class="bn-btns"><button data-note="save" class="primary">保存</button><button data-note="cancel">やめる</button></div></div>';
    }
    if (t) return '<div class="book-memo"><div class="bn-h"><b>📝 自分のメモ</b><button data-note="edit" class="link">✏️ 直す</button></div>' + richText(t) + '</div>';
    return '<button data-note="edit" class="book-note-add">📝 メモを書く</button>';
  }

  function check() {
    if (done) return;
    var a = tileOf(q.ans).t, pt = pick === null ? null : hand[pick].t;
    Store.bookLog(q.no, pt, a, pt === a);
    var hid = hidden(), left = hid.filter(function (k) { return parseInt(k, 10) !== a; });
    restored = left.length !== hid.length;
    if (restored) setHidden(left);
    hideMode = false; done = true; Nani.render();
  }

  // 📊 分析の欄（何切るの分析の上に出す）
  function analysisHtml() {
    if (!probs || !probs.length) return '';
    var seen = 0, n = 0, ok = 0, ngs = [];
    probs.forEach(function (p) {
      var s = stat(p); if (!s) return;
      seen++; n += s.n; ok += s.ok;
      if (s.last === 'ng') ngs.push(p.no);
    });
    var h = '<div class="card an-card"><h3 class="an-h">📕 ウザク本</h3>';
    if (!seen) return h + '<p class="small">まだ解いていません（' + probs.length + '問 入っています）</p></div>';
    h += '<p>解いた問題 <b>' + seen + ' / ' + probs.length + '問</b>　正答率 <b>' + Math.round(ok / n * 100) + '%</b><small>（' + ok + '/' + n + '回・本で解いた分も含む）</small></p>';
    h += ngs.length ? '<p class="an-msg">🔴 いま×の問題：' + ngs.map(pad).join('・') + '</p>' : '<p class="small">いま×の問題はありません</p>';
    return h + '</div>';
  }

  document.addEventListener('click', function (e) {
    if (!Nani.isBook() || !e.target.closest('#naniBody')) return;
    var s = e.target.closest('[data-bsel]');
    if (s) { sel = s.dataset.bsel; q = null; editing = false; Nani.render(); return; }
    var lb = e.target.closest('[data-bno]');
    if (lb && probs) { setQ(probs.filter(function (p) { return p.no === +lb.dataset.bno; })[0] || null); Nani.render(); window.scrollTo(0, 0); return; }
    var hb = e.target.closest('[data-hide]'), ub = e.target.closest('[data-unhide]');
    if ((hb || ub) && q && !done) {
      if (ub) setHidden(hidden().filter(function (k) { return k !== ub.dataset.unhide; }));
      else if (hb.dataset.hide === 'all') setHidden([]);
      else hideMode = !hideMode;
      var y0 = window.scrollY; Nani.render(); window.scrollTo(0, y0);
      return;
    }
    var nb = e.target.closest('[data-note]');
    if (nb && q) {
      var act = nb.dataset.note;
      if (act === 'save') Store.setBookNote(q.no, document.getElementById('bNoteTx').value);
      editing = act === 'edit';
      var y = window.scrollY; Nani.render(); window.scrollTo(0, y);
      if (editing) { var tx = document.getElementById('bNoteTx'); tx.focus(); tx.setSelectionRange(tx.value.length, tx.value.length); }
      if (act === 'save') UI.toast('メモを保存しました');
      return;
    }
    if (e.target.id === 'bMain') {
      if (done) {
        if (Date.now() - judgedAt <= 150) return;
        var tx = document.getElementById('bNoteTx');
        if (editing && tx && tx.value.trim() !== noteText().trim() &&!confirm('書きかけのメモを保存せずに次へ進みますか？')) return;
        editing = false; newQ(); Nani.render(); window.scrollTo(0, 0);
      }
      else { judgedAt = Date.now(); check(); }
    }
  });
  // 牌は触れた瞬間に選ぶ（何切ると同じ）
  document.addEventListener('pointerdown', function (e) {
    var p = e.target.closest && e.target.closest('#bookBox .nani-pick button, #bookBox .nani-choice button');
    if (!p || done) return;
    e.preventDefault();
    var i = +p.dataset.bi;
    if (p.classList.contains('gone')) return; // 消した候補は手牌の列からも選べない
    if (hideMode && p.closest('.nani-choice')) { // 消すモード：タップした牌を候補から消す
      var k = key(hand[i]), hid = hidden();
      if (hid.indexOf(k) < 0) hid.push(k);
      setHidden(hid);
      if (pick !== null && key(hand[pick]) === k) pick = null;
      if (navigator.vibrate) navigator.vibrate(12);
      var y0 = window.scrollY; Nani.render(); window.scrollTo(0, y0);
      return;
    }
    pick = pick !== null && key(hand[pick]) === key(hand[i]) ? null : i;
    document.querySelectorAll('#bookBox .nani-pick button').forEach(function (b) { b.classList.toggle('on', +b.dataset.bi === pick); });
    document.querySelectorAll('#bookBox .nani-choice button').forEach(function (b) { b.classList.toggle('on', pick !== null && key(hand[+b.dataset.bi]) === key(hand[pick])); });
    if (navigator.vibrate) navigator.vibrate(12);
    document.getElementById('bMain').textContent = mainLabel();
  });

  return { render: render, analysisHtml: analysisHtml, _parse: parse };
})();
