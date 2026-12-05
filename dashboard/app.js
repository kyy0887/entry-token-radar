// Token Radar's dashboard (radar-2): a dark trading-terminal board. It reads window.RADAR (written
// beside dashboard/ by main.ts) and renders the ranked table, category/chain filters, a search box,
// and a per-protocol detail drawer with the value model's breakdown (liquidity band, growth,
// maturity, confidence, data-quality flags) and the farm plan as cost/time chips. No network.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return '<span class="dim">n/a</span>';
    return '<span class="' + (n >= 0 ? 'up' : 'down') + '">' + (n > 0 ? '+' : '') + n.toFixed(2) + '%</span>';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function chips(list, cls) {
    var wrap = el('div', { class: 'chips' });
    list.forEach(function (c) {
      var kind = cls || '';
      if (c === 'clean record') kind = 'ok';
      else if (c === 'multi-chain') kind = 'ok';
      else if (c.indexOf('no ') === 0 || c === 'below floor' || c === 'age unknown') kind = 'warn';
      wrap.appendChild(el('span', { class: 'chip ' + kind, text: c }));
    });
    return wrap;
  }

  // ── Options gathered from the data itself ──────────────
  var categories = [], chainSet = {};
  DATA.rows.forEach(function (r) {
    if (r.category && categories.indexOf(r.category) < 0) categories.push(r.category);
    (r.chains || []).forEach(function (c) { chainSet[c] = true; });
  });
  categories.sort();
  var chains = Object.keys(chainSet).sort();
  var watchSet = {};
  // The watchlist's slugs are the ones the board must cover; main.ts already guarantees them.
  var rowsBySlug = {};
  DATA.rows.forEach(function (r) { rowsBySlug[r.slug] = r; });

  // ── Filtering / sorting ────────────────────────────────
  function rowsView() {
    var q = state.q.trim().toLowerCase();
    var list = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var dir = state.dir;
    var key = state.sort;
    list.sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); return av < bv ? -dir : av > bv ? dir : 0; }
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -999 : a.change_7d; bv = b.change_7d === null ? -999 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else if (key === 'confidence') { av = a.confidence; bv = b.confidence; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      return (av - bv) * dir;
    });
    return list;
  }

  // ── Rendering ──────────────────────────────────────────
  var sortColumns = [
    ['rank', '#'], ['name', 'Protocol'], ['tvl', 'TVL'], ['growth', '7d'],
    ['age', 'Age'], ['confidence', 'Conf.'], ['implied', 'Implied value'],
  ];

  function render() {
    app.textContent = '';
    app.setAttribute('aria-busy', 'false');

    // Header
    var top = el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('div', { class: 'mark', text: 'TR' }),
        el('div', null,
          el('h1', { text: 'TOKEN RADAR' }),
          el('div', { class: 'sub', text: 'pre-token protocols ranked by implied value · model ' + DATA.model_version + ' · snapshot ' + DATA.as_of })) ));
    var meta = el('div', { class: 'top-meta' },
      statChip('watchlist', DATA.watchlist_size),
      statChip('board rows', DATA.board_size),
      statChip('early finds', DATA.early_size, 'amber'),
      statChip('live tokens', DATA.live_size));
    top.appendChild(meta);
    app.appendChild(top);

    // Model statement
    var m = DATA.model;
    app.appendChild(el('div', { class: 'model-note' },
      el('p', { html:
        '<b>The model, stated:</b> implied value = TVL × <b>liquidity multiple</b> (TVL bands: deeper liquidity is already priced) × ' +
        '<b>category-weighted growth</b> (lending/vault flows weigh 0.6, bridges/perps 0.4) × a <b>maturity curve</b> that peaks at 27 months of tokenless operation ' +
        '(under 6 months is unproven; past 48 the airdrop is largely farmed) × a <b>confidence multiplier</b> from data completeness (0.85–1.00). ' +
        'Every figure comes from the snapshot; no protocol name is special-cased. Already-trading tokens are kept in the <b>Live token</b> view at the market\'s own value, never ranked here.' }),
      el('div', { class: 'formula', html:
        'implied = tvl × liquidity × growth × maturity × conf<br>' +
        '<span class="dim">bands</span> 0.35 / 0.30 / 0.25 / 0.20 / 0.15<br>' +
        '<span class="dim">maturity</span> peak ' + m.maturity_peak.toFixed(2) + ' @ ' + m.maturity_peak_age_months + 'mo<br>' +
        '<span class="dim">conf</span> 0.85 + 0.15 × completeness' })));

    // Controls
    var tabs = el('div', { class: 'tabs' },
      tabBtn('board', 'Pre-token board'),
      tabBtn('live', 'Live tokens (' + DATA.live_size + ')'));
    var search = el('div', { class: 'search' },
      el('input', { type: 'search', placeholder: 'Search protocol, slug, category…', value: state.q,
        oninput: function (e) { state.q = e.target.value; renderTable(); } }));
    var catSel = select('category', ['all'].concat(categories), state.category, function (v) { state.category = v; renderTable(); });
    var chainSel = select('chain', ['all'].concat(chains), state.chain, function (v) { state.chain = v; renderTable(); });
    var count = el('span', { class: 'result-count', id: 'count' });
    var controls = el('div', { class: 'controls' }, tabs, search,
      el('label', { class: 'select' }, catSel), el('label', { class: 'select' }, chainSel), count);
    app.appendChild(controls);

    app.appendChild(el('div', { id: 'view' }));
    renderTable();

    // Drawer + scrim
    var scrim = el('div', { class: 'scrim', id: 'scrim', onclick: closeDrawer });
    var drawer = el('aside', { class: 'drawer', id: 'drawer', 'aria-label': 'Protocol detail' });
    document.body.appendChild(scrim);
    document.body.appendChild(drawer);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeDrawer(); });

    function tabBtn(id, label) {
      return el('button', { text: label, 'aria-pressed': String(state.tab === id),
        onclick: function () { state.tab = id; render(); } });
    }
  }

  function statChip(k, v, extra) {
    return el('div', { class: 'stat-chip' }, el('div', { class: 'k', text: k }),
      el('div', { class: 'v' + (extra ? ' ' + extra : ''), text: String(v) }));
  }
  function select(name, opts, value, on) {
    var s = el('select', { 'aria-label': name, onchange: function (e) { on(e.target.value); } });
    opts.forEach(function (o) {
      var opt = el('option', { value: o, text: o === 'all' ? 'All ' + name + 's' : o });
      if (o === value) opt.selected = true;
      s.appendChild(opt);
    });
    return s;
  }

  function renderTable() {
    var view = document.getElementById('view');
    if (!view) return;
    view.textContent = '';
    if (state.tab === 'live') { renderLive(view); return; }
    var list = rowsView();
    var count = document.getElementById('count');
    if (count) count.textContent = list.length + ' of ' + DATA.rows.length + ' rows';

    var table = el('table', null,
      el('thead', null, headerRow()),
      el('tbody', null, list.map(bodyRow)));
    var wrap = el('div', { class: 'table-wrap' }, table);
    if (list.length === 0) wrap.appendChild(el('div', { class: 'empty', text: 'No protocol matches the current filters.' }));
    view.appendChild(wrap);

    function headerRow() {
      var tr = el('tr');
      sortColumns.forEach(function (col) {
        var th = el('th', {
          class: col[0] === 'rank' || col[0] === 'tvl' || col[0] === 'growth' || col[0] === 'implied' ? 'num' : '',
          text: col[1],
          onclick: function () {
            if (state.sort === col[0]) state.dir = -state.dir;
            else { state.sort = col[0]; state.dir = col[0] === 'name' ? 1 : -1; }
            renderTable();
          } });
        if (state.sort === col[0]) th.appendChild(el('span', { class: 'arrow', text: state.dir < 0 ? '▾' : '▴' }));
        tr.appendChild(th);
      });
      tr.appendChild(el('th', { class: 'hide-sm', text: 'Data quality' }));
      tr.appendChild(el('th', { class: 'hide-sm', text: 'Chains' }));
      return tr;
    }
    function bodyRow(r) {
      var wl = r.rank <= DATA.watchlist_size;
      var tr = el('tr', { onclick: function () { openDrawer(r.slug); } },
        el('td', { class: 'rank' + (r.rank <= 3 ? ' top' : ''), text: String(r.rank) }),
        el('td', { class: 'name' },
          el('b', { text: r.name + (wl ? ' ' : '') }),
          wl ? el('span', { class: 'chip wl', text: 'watchlist' }) : null,
          el('div', { class: 'cat', text: r.category || 'uncategorized' })),
        el('td', { class: 'num tvl', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', html: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        confCell(r.confidence),
        el('td', { class: 'num implied', text: fmtUsd(r.implied_value_usd) }),
        el('td', { class: 'hide-sm' }, chips(r.data_quality)),
        el('td', { class: 'hide-sm' }, chips((r.chains || []).slice(0, 3))));
      if (state.selected === r.slug) tr.classList.add('selected');
      return tr;
    }
    function confCell(c) {
      var bar = el('span', { class: 'bar' }, el('i', { style: 'width:' + Math.round(c * 100) + '%' }));
      return el('td', { class: 'num' }, el('span', { class: 'conf-bar' }, bar, el('span', { text: Math.round(c * 100) + '%' })));
    }
  }

  function renderLive(view) {
    view.appendChild(el('p', { class: 'live-note', html:
      '<b>Live tokens</b> already trade, so the market prices them: this view shows market cap and TVL exactly as the snapshot reports, and the ranked board never mixes them in.' }));
    var table = el('table', null,
      el('thead', null, el('tr', null,
        el('th', { text: 'Protocol' }), el('th', { text: 'Category' }),
        el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }), el('th', { class: 'num', text: '7d' }),
        el('th', { class: 'hide-sm', text: 'Chains' }))),
      el('tbody', null, DATA.live.map(function (r) {
        return el('tr', null,
          el('td', { class: 'name' }, el('b', { text: r.name })),
          el('td', { text: r.category || 'uncategorized' }),
          el('td', { class: 'num tvl', text: fmtUsd(r.tvl_usd) }),
          el('td', { class: 'num implied', text: r.mcap_usd === null ? 'n/a' : fmtUsd(r.mcap_usd) }),
          el('td', { class: 'num', html: fmtPct(r.change_7d) }),
          el('td', { class: 'hide-sm' }, chips((r.chains || []).slice(0, 3))));
      })));
    view.appendChild(el('div', { class: 'table-wrap' }, table));
  }

  // ── Detail drawer ──────────────────────────────────────
  function closeDrawer() {
    var d = document.getElementById('drawer'), s = document.getElementById('scrim');
    if (d) d.classList.remove('open');
    if (s) s.classList.remove('open');
    state.selected = null;
  }
  function openDrawer(slug) {
    var r = rowsBySlug[slug];
    if (!r) return;
    state.selected = slug;
    var d = document.getElementById('drawer'), s = document.getElementById('scrim');
    d.textContent = '';
    var mm = r.model;

    var head = el('div', { class: 'drawer-head' },
      el('div', null,
        el('h2', { text: r.name }),
        el('div', { class: 'sub', style: 'color:var(--muted);font-size:12px;margin-top:2px', text: (r.category || 'uncategorized') + ' · rank #' + r.rank }),
        el('div', { class: 'chips' },
          el('span', { class: 'chip wl', text: 'pre-token' }),
          el('span', { class: 'chip', text: r.liquidity_band }))),
      el('button', { class: 'drawer-close', text: '✕', 'aria-label': 'Close', onclick: closeDrawer }));
    d.appendChild(head);

    var body = el('div', { class: 'drawer-body' });

    // Value model breakdown
    body.appendChild(el('h3', { text: 'Value model breakdown' }));
    var mt = el('div', { class: 'model-table' });
    function mrow(lhsName, lhsDetail, rhs, total) {
      return el('div', { class: 'mrow' + (total ? ' total' : '') },
        el('div', { class: 'lhs' }, el('b', { text: lhsName }), document.createTextNode(' ' + lhsDetail)),
        el('div', { class: 'rhs', text: rhs }));
    }
    mt.appendChild(mrow('Base TVL', fmtUsd(r.tvl_usd) + ' (snapshot)', fmtUsd(r.tvl_usd)));
    mt.appendChild(mrow('Liquidity multiple', r.liquidity_band, '×' + mm.liquidity_multiple.toFixed(2)));
    mt.appendChild(mrow('Growth multiplier', 'clamped ' + mm.growth_pct.toFixed(2) + '% × weight ' + mm.growth_weight.toFixed(2), '×' + mm.growth_multiplier.toFixed(4)));
    mt.appendChild(mrow('Maturity multiplier', 'tokenless age ' + fmtAge(mm.age_days) + ' (peak 27mo)', '×' + mm.maturity_multiplier.toFixed(4)));
    mt.appendChild(mrow('Confidence multiplier', 'completeness ' + Math.round(r.confidence * 100) + '%', '×' + mm.confidence_multiplier.toFixed(4)));
    mt.appendChild(mrow('Implied value', 'the board\'s ranking figure', fmtUsd(r.implied_value_usd), true));
    body.appendChild(mt);

    // Record facts
    body.appendChild(el('h3', { text: 'Record' }));
    body.appendChild(el('div', { class: 'kv-grid' },
      kv('TVL', fmtUsd(r.tvl_usd)), kv('7d change', r.change_7d === null ? 'n/a' : r.change_7d.toFixed(2) + '%'),
      kv('Listed', r.listed_at || 'unknown'), kv('Tokenless age', fmtAge(r.age_days)),
      kv('Chains', (r.chains || []).length ? (r.chains || []).join(', ') : 'none recorded'), kv('Confidence', Math.round(r.confidence * 100) + '%')));

    // Data quality
    body.appendChild(el('h3', { text: 'Data quality flags' }));
    body.appendChild(el('div', { class: 'dq-list' }, r.data_quality.map(function (f) {
      var kind = f === 'clean record' || f === 'multi-chain' ? 'ok' : (f.indexOf('no ') === 0 || f === 'below floor' || f === 'age unknown' ? 'warn' : '');
      return el('span', { class: 'chip ' + kind, text: f });
    })));

    // Farm plan
    body.appendChild(el('h3', { text: 'Farm plan — ' + r.farm_steps.length + ' steps' }));
    var steps = el('div', { class: 'steps' });
    r.farm_steps.forEach(function (st) {
      steps.appendChild(el('div', { class: 'step' },
        el('div', null,
          el('p', { text: st.text }),
          el('div', { class: 'chips' },
            el('span', { class: 'chip', text: '⏱ ' + st.time }),
            el('span', { class: 'chip', text: '💰 ' + st.cost })))));
    });
    body.appendChild(steps);

    d.appendChild(body);
    d.classList.add('open');
    s.classList.add('open');
    renderTable();
  }
  function kv(k, v) {
    return el('div', { class: 'kv' }, el('span', { text: k }), el('b', { text: v }));
  }

  render();
})();
