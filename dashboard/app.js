// Token Radar dashboard: a static page over window.RADAR (data.js, written by main.ts beside it).
// Three views by hash: the board (#/), live tokens (#/live), the model (#/model), and one detail
// view per protocol (#/p/<slug>). Board filters and sort live in the hash too (#/?chain=..&q=..),
// so a filtered view is a link, and a screenshot of it is reproducible.
'use strict';

const R = window.RADAR;
const main = document.getElementById('board');
const bySlug = new Map(R.rows.map((r) => [r.slug, r]));

/* ---------------- formatting ---------------- */
const nf = new Intl.NumberFormat('en-US');
function money(v) {
  if (v === null || v === undefined) return '—';
  if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
  if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
  return '$' + nf.format(Math.round(v));
}
function moneyFull(v) { return v === null || v === undefined ? '—' : '$' + nf.format(Math.round(v)); }
function pct(v) {
  if (v === null || v === undefined) return '<span class="flat">—</span>';
  const cls = v > 0 ? 'pos' : v < 0 ? 'neg' : 'flat';
  return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
}
function age(d) {
  if (d === null || d === undefined) return 'unknown';
  if (d >= 730) return (d / 365).toFixed(1) + ' yrs';
  if (d >= 365) return '1 yr ' + Math.round((d - 365) / 30) + ' mo';
  if (d >= 60) return Math.round(d / 30) + ' mo';
  return d + ' d';
}
function mult(x) { return x.toFixed(2) + 'x'; }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------------- shared chrome ---------------- */
function header(active) {
  const tab = (href, label, key) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
  return `<div class="masthead">
    <div><h1>Token Radar<span class="dot">.</span></h1>
    <p class="tagline">Pre-token protocols, priced before they launch. Every protocol in the snapshot with
    no token yet is ranked by the value its launch would carry — priced from what the market already
    pays for a dollar of TVL in the same kind of protocol.</p></div>
    <div class="stats">
      <div class="stat"><b>${R.board_size}</b><span>protocols ranked</span></div>
      <div class="stat"><b>${R.watchlist_size}/${R.watchlist_size}</b><span>watchlist covered</span></div>
      <div class="stat"><b>${R.early_size}</b><span>early finds</span></div>
      <div class="stat"><b>${esc(R.as_of)}</b><span>snapshot date</span></div>
    </div></div>
  <nav class="tabs">${tab('#/', 'The board', 'board')}${tab('#/live', 'Live tokens (not ranked)', 'live')}${tab('#/model', 'The model', 'model')}</nav>`;
}
function footer() {
  return `<footer><span>Model <b>${esc(R.model_version)}</b> — comparable-market multiples, growth, seasoning, breadth, launch haircut.</span>
  <span>Source: ${esc(R.source)}.</span><span>Implied values are a model's estimate of a launch that has not happened, not a price and not advice.</span></footer>`;
}

/* ---------------- the board ---------------- */
function parseBoardHash() {
  const h = location.hash;
  const q = h.includes('?') ? new URLSearchParams(h.slice(h.indexOf('?') + 1)) : new URLSearchParams();
  return {
    q: q.get('q') || '', chain: q.get('chain') || '', cat: q.get('cat') || '',
    watch: q.get('watch') === '1', sort: q.get('sort') || 'rank', dir: q.get('dir') || 'asc',
  };
}
function boardHash(st) {
  const p = new URLSearchParams();
  if (st.q) p.set('q', st.q);
  if (st.chain) p.set('chain', st.chain);
  if (st.cat) p.set('cat', st.cat);
  if (st.watch) p.set('watch', '1');
  if (st.sort !== 'rank') p.set('sort', st.sort);
  if (st.dir !== 'asc') p.set('dir', st.dir);
  const s = p.toString();
  return '#/' + (s ? '?' + s : '');
}
const SORTS = {
  rank: (r) => r.rank, name: (r) => r.name.toLowerCase(), tvl: (r) => r.tvl_usd,
  change: (r) => (r.change_7d === null ? -Infinity : r.change_7d),
  age: (r) => (r.age_days === null ? -1 : r.age_days),
  mult: (r) => r.category_multiple, implied: (r) => r.implied_value_usd,
};
function viewBoard() {
  const st = parseBoardHash();
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  const cats = [...new Set(R.rows.map((r) => r.category || 'Uncategorised'))].sort();
  const key = SORTS[st.sort] || SORTS.rank;
  const rows = R.rows
    .filter((r) => (!st.watch || r.watchlist)
      && (!st.chain || r.chains.includes(st.chain))
      && (!st.cat || (r.category || 'Uncategorised') === st.cat)
      && (!st.q || (r.name + ' ' + r.slug).toLowerCase().includes(st.q.toLowerCase())))
    .sort((a, b) => {
      const d = (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : a.rank - b.rank);
      return st.dir === 'desc' ? -d : d;
    });
  const head = (label, sort, cls) => {
    const on = st.sort === sort;
    const arrow = on ? (st.dir === 'asc' ? ' ↑' : ' ↓') : '';
    return `<th class="sortable ${cls || ''}" data-sort="${sort}">${label}<span class="arr">${arrow}</span></th>`;
  };
  const body = rows.map((r) => `<tr data-slug="${esc(r.slug)}" class="${r.rank <= 3 ? 'top' : ''}">
    <td class="rank">${r.rank}</td>
    <td class="name">${esc(r.name)}${r.watchlist ? '<span class="badge watch">WATCHLIST</span>' : ''}<span class="slug">${esc(r.slug)}</span></td>
    <td class="hideS"><span class="badge cat">${esc(r.category || 'Uncategorised')}</span></td>
    <td class="chains hideS">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ` +${r.chains.length - 3}` : ''}</td>
    <td class="num">${money(r.tvl_usd)}</td>
    <td class="num">${pct(r.change_7d)}</td>
    <td class="num hideS">${age(r.age_days)}</td>
    <td class="num hideS">${mult(r.category_multiple)}</td>
    <td class="implied">${money(r.implied_value_usd)}</td></tr>`).join('');
  main.innerHTML = header('board') + `
  <div class="controls">
    <input type="search" id="q" placeholder="Search name or slug…" value="${esc(st.q)}" aria-label="Search">
    <select id="chain" aria-label="Chain"><option value="">All chains</option>${chains.map((c) => `<option ${c === st.chain ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <select id="cat" aria-label="Category"><option value="">All categories</option>${cats.map((c) => `<option ${c === st.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="watch" ${st.watch ? 'checked' : ''}> Watchlist only</label>
    <span class="count">${rows.length} of ${R.board_size} shown</span>
  </div>
  <div class="tablewrap"><table><thead><tr>
    ${head('#', 'rank', '')}<th>Protocol</th><th class="hideS">Category</th><th class="hideS">Chains</th>
    ${head('TVL', 'tvl', 'num')}${head('7d', 'change', 'num')}${head('Tokenless age', 'age', 'num hideS')}
    ${head('Comp multiple', 'mult', 'num hideS')}${head('Implied value', 'implied', 'num')}
  </tr></thead><tbody>${body || ''}</tbody></table>
  ${rows.length === 0 ? '<div class="empty">No protocol matches those filters. Loosen one and the radar fills again.</div>' : ''}
  </div>
  <p class="more">Every row opens a detail view: the model's working for that protocol and its full farm plan.
  Implied value = TVL × category multiple × growth × seasoning × breadth × 0.85 launch haircut — see <a href="#/model">the model</a>.</p>`
    + footer();
  const go = (patch) => { try { history.replaceState(null, '', boardHash({ ...parseBoardHash(), ...patch })); } catch (e) { /* file:// */ } viewBoard(); };
  document.getElementById('q').addEventListener('input', (e) => { const v = e.target.value; go({ q: v }); const el = document.getElementById('q'); el.focus(); el.setSelectionRange(v.length, v.length); });
  document.getElementById('chain').addEventListener('change', (e) => go({ chain: e.target.value }));
  document.getElementById('cat').addEventListener('change', (e) => go({ cat: e.target.value }));
  document.getElementById('watch').addEventListener('change', (e) => go({ watch: e.target.checked }));
  main.querySelectorAll('th.sortable').forEach((th) => th.addEventListener('click', () => {
    const s = th.getAttribute('data-sort');
    const cur = parseBoardHash();
    go({ sort: s, dir: cur.sort === s && cur.dir === 'asc' ? 'desc' : 'asc' });
  }));
  main.querySelectorAll('tbody tr').forEach((tr) => tr.addEventListener('click', () => { location.hash = '#/p/' + tr.getAttribute('data-slug'); }));
  main.setAttribute('aria-busy', 'false');
}

/* ---------------- detail ---------------- */
function viewDetail(slug) {
  const r = bySlug.get(slug);
  if (!r) { main.innerHTML = header('board') + '<p class="empty">That protocol is not on the board.</p>' + footer(); return; }
  const tvl = r.tvl_usd;
  const afterMult = tvl * r.category_multiple;
  main.innerHTML = header('board') + `
  <p><a class="back" href="#/">← Back to the board</a></p>
  <div class="detail-head"><h2>${esc(r.name)}</h2><span class="slug">${esc(r.slug)}</span>
  ${r.watchlist ? '<span class="badge watch">WATCHLIST</span>' : '<span class="badge cat">EARLY FIND</span>'}
  <span class="badge cat">${esc(r.category || 'Uncategorised')}</span></div>
  <p class="lede">Rank <b>#${r.rank}</b> of ${R.board_size} pre-token protocols. Tracked by DefiLlama since
  ${r.listed_at ? esc(r.listed_at) : 'an unrecorded date'} — ${age(r.age_days)} with no token.</p>
  <div class="cards">
    <div class="card"><h3>Implied launch value</h3><div class="big">${moneyFull(r.implied_value_usd)}</div>
    <p>What a token launch would be worth if it priced like its category's traded comparables, adjusted below.</p></div>
    <div class="card"><h3>Total value locked</h3><div class="big">${moneyFull(r.tvl_usd)}</div>
    <p>Across ${r.chains.length} chain${r.chains.length === 1 ? '' : 's'}: ${esc(r.chains.join(', ') || 'none recorded')}.</p></div>
    <div class="card"><h3>7-day TVL change</h3><div class="big">${r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%'}</div>
    <p>Growth multiplier applied: ${mult(r.growth_multiplier)}.</p></div>
    <div class="card"><h3>Category multiple</h3><div class="big">${mult(r.category_multiple)}</div>
    <p>Median market cap / TVL of ${r.category_comps} traded ${esc(r.category || 'uncategorised')} comparable${r.category_comps === 1 ? '' : 's'}, shrunk toward the market median of ${mult(R.global_multiple)}.</p></div>
  </div>
  <h2 class="sec">How the model prices ${esc(r.name)}</h2>
  <p class="eq">${moneyFull(tvl)} TVL × ${mult(r.category_multiple)} category × ${mult(r.growth_multiplier)} growth × ${mult(r.seasoning_multiplier)} seasoning × ${mult(r.breadth_multiplier)} breadth × 0.85 launch haircut = <b>${moneyFull(r.implied_value_usd)}</b></p>
  <table class="kv"><tbody>
    <tr><td>TVL (snapshot, ${esc(R.as_of)})</td><td>${moneyFull(tvl)}</td></tr>
    <tr><td>× category multiple (${r.category_comps} comps)</td><td>${mult(r.category_multiple)} → ${moneyFull(afterMult)}</td></tr>
    <tr><td>× growth (${r.change_7d === null ? 'no change recorded' : r.change_7d.toFixed(1) + '% in 7d'})</td><td>${mult(r.growth_multiplier)}</td></tr>
    <tr><td>× seasoning (${age(r.age_days)} tokenless)</td><td>${mult(r.seasoning_multiplier)}</td></tr>
    <tr><td>× breadth (${r.chains.length} chain${r.chains.length === 1 ? '' : 's'})</td><td>${mult(r.breadth_multiplier)}</td></tr>
    <tr><td>× launch haircut</td><td>0.85x</td></tr>
    <tr><td><b>Implied value</b></td><td><b>${moneyFull(r.implied_value_usd)}</b></td></tr>
  </tbody></table>
  <h2 class="sec">The farm plan</h2>
  <p class="lede">Seven steps, written for this protocol's category, chains and size. Costs and durations are part of the plan, not decoration.</p>
  <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
  <div class="note">Farming is a bet on a launch that may never come. The implied value is the model's estimate from one frozen snapshot — it is not a promise, a price, or financial advice.</div>`
    + footer();
  main.setAttribute('aria-busy', 'false');
  window.scrollTo(0, 0);
}

/* ---------------- live tokens ---------------- */
function viewLive() {
  const body = R.live.map((p, i) => `<tr data-slug="">
    <td class="rank">${i + 1}</td>
    <td class="name">${esc(p.name)}<span class="slug">${esc(p.slug)}</span></td>
    <td class="hideS"><span class="badge cat">${esc(p.category || 'Uncategorised')}</span></td>
    <td class="num">${money(p.mcap_usd)}</td>
    <td class="num">${money(p.tvl_usd)}</td>
    <td class="num hideS">${p.ratio === null ? '—' : mult(p.ratio)}</td>
    <td class="num">${pct(p.change_7d)}</td></tr>`).join('');
  main.innerHTML = header('live') + `
  <p class="lede">These protocols already have tokens, so they are <b>not ranked</b> and never mixed into the board.
  The page shows the market's own values for them — and their market-cap-to-TVL ratios are exactly the
  comparables the model prices the pre-token board from. The market median across all traded protocols
  in the snapshot is <b>${mult(R.global_multiple)}</b>.</p>
  <div class="tablewrap"><table><thead><tr><th>#</th><th>Protocol</th><th class="hideS">Category</th>
  <th class="num">Market cap</th><th class="num">TVL</th><th class="num hideS">MCap / TVL</th><th class="num">7d</th></tr></thead>
  <tbody>${body}</tbody></table></div>` + footer();
  main.setAttribute('aria-busy', 'false');
}

/* ---------------- the model ---------------- */
function viewModel() {
  const m = R.model;
  const cats = R.categories.map((c) => `<tr><td class="name">${esc(c.category)}</td><td class="num">${c.comps}</td><td class="num">${mult(c.multiple)}</td></tr>`).join('');
  main.innerHTML = header('model') + `
  <p class="lede">Model <b>${esc(R.model_version)}</b> prices a launch the way the market prices the launches that already
  happened. For every traded protocol in the snapshot it takes market cap ÷ TVL, winsorised to
  [${(m.ratio_floor_milli / 1000).toFixed(2)}x, ${(m.ratio_cap_milli / 1000).toFixed(1)}x]; a category's multiple is the median of its
  ratios, shrunk toward the global median (<b>${mult(R.global_multiple)}</b>) with a prior weight of ${m.shrink_prior} observations,
  so thin categories lean on the market and deep ones speak for themselves.</p>
  <p class="eq">implied = TVL × category multiple × (1 + clamp(7d growth, ${m.growth_floor_pct}%, +${m.growth_cap_pct}%) × ${(m.growth_weight_milli / 1000).toFixed(2)}) × seasoning(${(m.seasoning_base_milli / 1000).toFixed(2)}→${((m.seasoning_base_milli + m.seasoning_range_milli) / 1000).toFixed(2)} over ${m.seasoning_days} tokenless days) × (1 + ${(m.breadth_step_milli / 10).toFixed(0)}% per extra chain, max ${m.breadth_max_steps}) × ${(m.launch_haircut_milli / 1000).toFixed(2)} launch haircut</p>
  <p class="lede">Who is on the board: every protocol the snapshot's watchlist names (TVL at or above ${money(R.floor_usd)} and no
  token), plus every other pre-token protocol that is not an exchange product, not a versioned pool of another
  protocol, and not a wrapped/staked wrapper of a token that already trades — ${R.board_size} in all. Protocols with
  tokens are <a href="#/live">shown separately</a> at the market's own values.</p>
  <h2 class="sec">The comparable multiples</h2>
  <div class="tablewrap"><table><thead><tr><th>Category</th><th class="num">Traded comps</th><th class="num">Multiple used</th></tr></thead>
  <tbody>${cats}</tbody></table></div>` + footer();
  main.setAttribute('aria-busy', 'false');
}

/* ---------------- router ---------------- */
function route() {
  const h = location.hash || '#/';
  if (h.startsWith('#/p/')) viewDetail(decodeURIComponent(h.slice(4)));
  else if (h.startsWith('#/live')) viewLive();
  else if (h.startsWith('#/model')) viewModel();
  else viewBoard();
}
window.addEventListener('hashchange', route);
route();
