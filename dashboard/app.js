// Token Launch Radar: render the board from window.TOKEN_RADAR (data.js).
// No network, no framework: the table, the filters and the detail view
// are all built from the board the program wrote.

const board = window.TOKEN_RADAR;
const rows = board && Array.isArray(board.rows) ? board.rows : [];

const $ = (id) => document.getElementById(id);
const qInput = $('q');
const chainSel = $('chain');
const catSel = $('category');
const watchBox = $('watch');
const tbody = $('rows');
const shownEl = $('shown');
const detail = $('detail');

function money(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + n;
}

function pct(change) {
  if (change === null || change === undefined) return 'n/a';
  const sign = change > 0 ? '+' : '';
  return sign + change.toFixed(1) + '%';
}

function fillSelect(select, values) {
  values.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = v;
    select.appendChild(opt);
  });
}

const chains = [...new Set(rows.flatMap((r) => r.chains))].sort();
const cats = [...new Set(rows.map((r) => r.category || 'Uncategorised'))].sort();
fillSelect(chainSel, chains);
fillSelect(catSel, cats);
$('counts').textContent =
  rows.length + ' ranked · ' + rows.filter((r) => r.watchlist).length + ' watchlist';

function matches(r) {
  const q = qInput.value.trim().toLowerCase();
  if (q && !(r.name.toLowerCase().includes(q) || r.slug.toLowerCase().includes(q))) return false;
  if (chainSel.value && !r.chains.includes(chainSel.value)) return false;
  if (catSel.value && (r.category || 'Uncategorised') !== catSel.value) return false;
  if (watchBox.checked && !r.watchlist) return false;
  return true;
}

function showDetail(r) {
  detail.hidden = false;
  $('d-name').textContent = '#' + r.rank + ' ' + r.name;
  $('d-facts').textContent =
    (r.category || 'Uncategorised') + ' · ' + r.chains.join(', ') + ' · TVL ' + money(r.tvl_usd) +
    ' · 7d ' + pct(r.change_7d) + ' · implied value ' + money(r.implied_value_usd) +
    (r.watchlist ? ' · on the watchlist' : '') +
    (r.age_days === null ? ' · age unknown' : ' · listed ' + r.age_days + ' days before the snapshot');
  const steps = $('d-steps');
  steps.replaceChildren();
  r.farm_steps.forEach((s) => {
    const li = document.createElement('li');
    li.textContent = s;
    steps.appendChild(li);
  });
  detail.scrollIntoView({ block: 'nearest' });
}

function render() {
  const list = rows.filter(matches);
  tbody.replaceChildren();
  list.forEach((r) => {
    const tr = document.createElement('tr');
    const cells = [
      ['#' + r.rank, 'rank'],
      [r.name, ''],
      [r.category || 'Uncategorised', ''],
      [r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''), ''],
      [money(r.tvl_usd), 'num'],
      [pct(r.change_7d), 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down')],
      [money(r.implied_value_usd), 'num'],
      ['', ''],
    ];
    cells.forEach(([text, cls]) => {
      const td = document.createElement('td');
      td.textContent = text;
      if (cls) td.className = cls;
      tr.appendChild(td);
    });
    if (r.watchlist) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = 'WATCH';
      tr.lastChild.appendChild(badge);
    }
    tr.addEventListener('click', () => {
      tbody.querySelectorAll('tr').forEach((x) => x.classList.remove('active'));
      tr.classList.add('active');
      showDetail(r);
    });
    tbody.appendChild(tr);
  });
  $('empty').hidden = list.length !== 0;
  shownEl.textContent = 'Showing ' + list.length + ' of ' + rows.length;
}

[qInput, chainSel, catSel, watchBox].forEach((el) => el.addEventListener('input', render));
render();
if (rows.length > 0) showDetail(rows[0]);
