'use strict';
const KEY = 'metamind_state_v1';
const SUPPLY = 70; // total simulated tokens in existence; this number must never change
const ACCTS = ['boss', 'worker', 'checker', 'escrow', 'pool'];
const NAMES = {boss:'BossBot', worker:'WorkerBot', checker:'CheckerBot', escrow:'Escrow (simulated)', pool:'Forfeit Pool'};
const DEMO_CRIT = [
  {t:'Defines a function named is_prime', k:['def is_prime']},
  {t:'Returns False for numbers below 2', k:['<2','< 2','<=1','<= 1']},
  {t:'Uses the modulo operator to test divisibility', k:['%']},
  {t:'Loops only up to the square root', k:['sqrt','**0.5','** 0.5','i*i','i * i']}
];
const GOOD = "import math\n\ndef is_prime(n):\n    if n < 2:\n        return False\n    for i in range(2, int(math.sqrt(n)) + 1):\n        if n % i == 0:\n            return False\n    return True";
const BAD = "def is_prime(n):\n    return True";
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tm = t => new Date(t).toLocaleTimeString();
const PAGES = $$('.page').map(s => s.id);
let storageOk = true;

function demoJob(id) {
  return {id, title:'Write a Python function that checks whether a number is prime',
    desc:'Implement is_prime(n) in Python. It must return True for prime numbers and False otherwise.',
    reward:10, deposit:3, criteria:DEMO_CRIT.map(c => ({...c})), status:'created', submission:'', results:null};
}
function fresh() {
  return {bal:{boss:50, worker:20, checker:0, escrow:0, pool:0}, rep:{boss:50, worker:50, checker:50},
    jobs:[demoJob('J-001')], ledger:[], audit:[{t:Date.now(), m:'Demo job J-001 created by BossBot'}], n:2};
}
const total = s => ACCTS.reduce((a, k) => a + s.bal[k], 0);
function valid(d) { // rejects corrupted or tampered storage (shape, negative balances, supply mismatch)
  return !!d && typeof d === 'object' && d.bal && d.rep && Array.isArray(d.jobs) && Array.isArray(d.ledger) &&
    Array.isArray(d.audit) && Number.isInteger(d.n) &&
    ACCTS.every(k => Number.isInteger(d.bal[k]) && d.bal[k] >= 0) &&
    ['boss', 'worker', 'checker'].every(k => Number.isFinite(d.rep[k])) &&
    d.jobs.every(j => j && j.id && typeof j.status === 'string' && Array.isArray(j.criteria)) && total(d) === SUPPLY;
}
function read() { try { const d = JSON.parse(localStorage.getItem(KEY)); return valid(d) ? d : null; } catch (e) { return null; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { storageOk = false; return false; } }
let S = read() || fresh();

function log(m) { S.audit.unshift({t:Date.now(), m}); }
function bump(k, d) { S.rep[k] = Math.max(0, Math.min(100, S.rep[k] + d)); }
function integrity() {
  if (total(S) !== SUPPLY || ACCTS.some(k => S.bal[k] < 0)) throw new Error('Ledger integrity check failed; action rolled back');
}
function transfer(from, to, amt, job, note) {
  if (!Number.isInteger(amt) || amt < 0) throw new Error('Invalid token amount');
  if (amt === 0) return;
  if (S.bal[from] < amt) throw new Error(NAMES[from] + ' has insufficient tokens');
  S.bal[from] -= amt; S.bal[to] += amt;
  S.ledger.unshift({id:'TX-' + String(S.ledger.length + 1).padStart(4, '0'), t:Date.now(), from, to, amt, job, note});
  log(`${note}: ${amt} tokens ${NAMES[from]} → ${NAMES[to]} (${job})`);
}
function need(id, status) {
  const j = S.jobs.find(x => x.id === id);
  if (!j) throw new Error('Select a job first');
  if (j.status !== status) throw new Error(`Action blocked: job is "${j.status}", expected "${status}". Duplicate transaction prevented.`);
  return j;
}

/* ---------- Workflow actions ---------- */
function createJob(f) {
  const E = f.elements, title = E.title.value.trim(), desc = E.desc.value.trim();
  const reward = Number(E.reward.value), deposit = Number(E.deposit.value);
  const lines = E.criteria.value.split('\n').map(s => s.trim()).filter(Boolean);
  if (title.length < 5 || title.length > 100) throw new Error('Title must be 5 to 100 characters');
  if (desc.length < 10 || desc.length > 1000) throw new Error('Description must be 10 to 1000 characters');
  if (!Number.isInteger(reward) || reward < 1 || reward > SUPPLY) throw new Error(`Reward must be a whole number from 1 to ${SUPPLY} (total simulated supply)`);
  if (!Number.isInteger(deposit) || deposit < 0 || deposit > SUPPLY) throw new Error(`Deposit must be a whole number from 0 to ${SUPPLY}`);
  if (!lines.length) throw new Error('Add at least one acceptance criterion');
  if (lines.length > 10) throw new Error('Use at most 10 acceptance criteria');
  if (S.jobs.some(j => j.title.toLowerCase() === title.toLowerCase() && j.status !== 'completed' && j.status !== 'failed'))
    throw new Error('A live job with this title already exists');
  const criteria = lines.map(t => ({t, k:[...new Set(t.toLowerCase().match(/[a-z0-9_]{5,}/g) || [t.toLowerCase()])]}));
  const id = 'J-' + String(S.n++).padStart(3, '0');
  S.jobs.push({id, title, desc, reward, deposit, criteria, status:'created', submission:'', results:null});
  log(`Job ${id} created by BossBot`); f.reset();
  return `Job ${id} created. Lock its reward in the Marketplace.`;
}
function lockReward(id) {
  const j = need(id, 'created'); transfer('boss', 'escrow', j.reward, id, 'Reward locked in escrow');
  j.status = 'open'; return 'Reward locked. Job is open.';
}
function acceptJob(id) {
  const j = need(id, 'open'); transfer('worker', 'escrow', j.deposit, id, 'Worker deposit locked');
  j.status = 'accepted'; log(`WorkerBot accepted ${id}`); return 'Job accepted, deposit locked.';
}
function submitWork(id, text) {
  if (!id) throw new Error('Select an accepted job first (accept one in the Marketplace)');
  const j = need(id, 'accepted');
  if (text.trim().length < 10) throw new Error('Submission must be at least 10 characters');
  if (text.length > 10000) throw new Error('Submission must be at most 10,000 characters');
  j.submission = text.trim(); j.status = 'submitted'; log(`WorkerBot submitted work for ${id}`);
  return 'Work submitted for verification.';
}
function evaluate(id) {
  const j = need(id, 'submitted'), sub = j.submission.toLowerCase();
  j.results = j.criteria.map(c => ({t:c.t, ok:c.k.some(k => sub.includes(k.toLowerCase()))}));
  const pass = j.results.every(r => r.ok);
  log(`CheckerBot evaluated ${id}: ${j.results.filter(r => r.ok).length}/${j.results.length} criteria met`);
  if (pass) {
    transfer('escrow', 'worker', j.reward, id, 'Reward released to worker');
    transfer('escrow', 'worker', j.deposit, id, 'Deposit returned to worker');
    bump('worker', 10); bump('boss', 5); bump('checker', 2); j.status = 'completed';
  } else {
    transfer('escrow', 'boss', j.reward, id, 'Reward refunded to boss');
    transfer('escrow', 'pool', j.deposit, id, 'Worker deposit forfeited');
    bump('worker', -15); bump('boss', 1); bump('checker', 2); j.status = 'failed';
  }
  return pass ? 'PASSED: reward released, deposit returned.' : 'FAILED: boss refunded, deposit forfeited.';
}
function scenario(good) {
  const tpl = demoJob('tmp'), r = tpl.reward, d = tpl.deposit; // demo job: reward 10, deposit 3
  if (S.bal.boss < r || S.bal.worker < d) throw new Error(`Scenario needs BossBot ≥ ${r} and WorkerBot ≥ ${d} free tokens. Reset demo data to continue.`);
  const id = 'J-' + String(S.n++).padStart(3, '0');
  S.jobs.push(demoJob(id)); log(`Scenario job ${id} created`);
  lockReward(id); acceptJob(id); submitWork(id, good ? GOOD : BAD);
  return `${id}: ` + evaluate(id);
}

/* ---------- UI plumbing ---------- */
// Every action: re-read the latest saved state (guards against stale second tabs),
// run it, verify the ledger, save. Any error restores the pre-action snapshot (no partial settlements).
function run(fn) {
  if (storageOk) { const d = read(); if (d) S = d; }
  const snap = JSON.stringify(S);
  try {
    const m = fn(); integrity();
    const ok = save(); render();
    toast(ok ? (m || 'Done') : (m || 'Done') + ' (warning: browser storage unavailable, data will not persist)', !ok);
  } catch (e) { S = JSON.parse(snap); render(); toast(e.message, true); }
}
let tt;
function toast(m, err) {
  const t = $('#toast'); t.textContent = m; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(tt); tt = setTimeout(() => t.className = '', 3200);
}
const TITLES = {dashboard:['Overview', 'Network activity, escrow and agent reputation at a glance'], market:['Job Marketplace', 'Fund rewards and accept work. Each action locks tokens in simulated escrow'],
  create:['Create Job', 'Post a task with a reward, a worker deposit and acceptance criteria'], submit:['Worker Submission', 'Deliver completed work for an accepted job'],
  verify:['Checker & Verification', 'CheckerBot evaluates the work and settles escrow'], history:['Reputation & History', 'Agent profiles, the token ledger and the audit trail']};
function show(p) {
  if (!PAGES.includes(p)) p = 'dashboard';
  $$('.page').forEach(s => s.classList.toggle('show', s.id === p));
  $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.page === p));
  $('#ptitle').textContent = $('#crumb').textContent = TITLES[p][0]; $('#psub').textContent = TITLES[p][1];
  window.scrollTo(0, 0);
}
function nav(p) { if (location.hash !== '#' + p) location.hash = p; show(p); }
function options(sel, list, empty) {
  const el = $(sel), cur = el.value;
  el.innerHTML = list.length ? list.map(j => `<option value="${j.id}">${j.id}: ${esc(j.title)} [${j.status}]</option>`).join('') : `<option value="">${empty}</option>`;
  if (list.some(j => j.id === cur)) el.value = cur;
}

/* ---------- Rendering ---------- */
const STAGES = ['Created', 'Funded', 'Accepted', 'Submitted', 'Settled'];
const STAGE = {created:1, open:2, accepted:3, submitted:4, completed:5, failed:5};
const LIVE = ['open', 'accepted', 'submitted'];
const ROLE = {boss:['Boss Agent', 'B'], worker:['Worker Agent', 'W'], checker:['Checker Agent', 'C']};
const svg = p => `<svg viewBox="0 0 24 24">${p}</svg>`;
const TXI = {lock:svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'), release:svg('<path d="M7 17L17 7M9 7h8v8"/>'),
  return:svg('<path d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3"/>'), forfeit:svg('<path d="M6 6l12 12M18 6L6 18"/>')};
TXI.refund = TXI.return;
const txType = n => /locked/.test(n) ? 'lock' : /released/.test(n) ? 'release' : /returned/.test(n) ? 'return' : /refunded/.test(n) ? 'refund' : 'forfeit';
const empty = t => `<div class="empty">${t}</div>`;

function txCard(x) {
  const t = txType(x.note);
  return `<div class="tx ${t}"><span class="txi">${TXI[t]}</span><div class="txm"><b>${esc(x.note)}</b><small>${NAMES[x.from]} → ${NAMES[x.to]} · ${x.job}</small></div><div class="txa"><b>${x.amt}</b><small>${x.id} · ${tm(x.t)}</small></div></div>`;
}
function tier(r) { return r >= 80 ? ['Elite', 't-elite'] : r >= 60 ? ['Trusted', 't-ok'] : r >= 40 ? ['Rising', 't-mid'] : ['At risk', 't-low']; }
function agentCard(k) {
  const r = S.rep[k], t = tier(r), c = s => S.jobs.filter(j => j.status === s).length;
  const st = {boss:[['Jobs posted', S.jobs.length], ['Funded', S.jobs.filter(j => j.status !== 'created').length]],
    worker:[['Completed', c('completed')], ['Failed', c('failed')]], checker:[['Verdicts', c('completed') + c('failed')], ['Waiting', c('submitted')]]}[k];
  return `<div class="card agent a-${k}"><div class="ahead"><span class="av">${ROLE[k][1]}</span><div><h3>${NAMES[k]}</h3><small>${ROLE[k][0]}</small></div><span class="tier ${t[1]}">${t[0]}</span></div>
    <div class="amid"><div class="ring" style="--p:${r}"><span><b>${r}</b><small>/100</small></span></div><div class="abal"><small>Balance</small><b>${S.bal[k]}</b><small>test tokens</small></div></div>
    <div class="astats">${st.map(([l, v]) => `<div><b>${v}</b><small>${l}</small></div>`).join('')}</div></div>`;
}
function steps(j, mini) {
  const s = STAGE[j.status], end = j.status === 'failed' ? ' bad' : '';
  return `<ol class="steps${mini ? ' mini' : ''}">${STAGES.map((n, i) => `<li class="${i < s ? 'done' : i === s ? 'now' : ''}${i === 4 && s === 5 ? end : ''}"><i></i><span>${n}</span></li>`).join('')}</ol>`;
}
function escrowViz(j) {
  const lr = LIVE.includes(j.status) ? j.reward : 0, ld = ['accepted', 'submitted'].includes(j.status) ? j.deposit : 0, done = j.status === 'completed' || j.status === 'failed';
  const out = done ? (j.status === 'completed' ? `Reward <b>${j.reward}</b> released to WorkerBot · deposit <b>${j.deposit}</b> returned`
    : `Reward <b>${j.reward}</b> refunded to BossBot · deposit <b>${j.deposit}</b> forfeited`)
    : (lr + ld ? `<b>${lr + ld}</b> tokens locked until CheckerBot settles` : 'Nothing locked yet. BossBot funds the reward to open the job');
  return `<div class="viz"><div class="vhead"><span>${j.id}</span><b>${esc(j.title)}</b><span class="badge b-${j.status}">${j.status}</span></div>
    <div class="flow"><div class="party p-boss"><small>BossBot</small><b>${j.reward}</b><span>reward stake</span></div><div class="pipe ${lr ? 'on' : ''}"></div>
    <div class="vault ${lr + ld ? 'full' : ''}"><small>ESCROW · SIMULATED</small><b>${lr + ld}</b><div class="slots"><span class="${lr ? 'f' : ''}">Reward ${j.reward}</span><span class="${ld ? 'f' : ''}">Deposit ${j.deposit}</span></div></div>
    <div class="pipe r ${ld ? 'on' : ''}"></div><div class="party p-worker"><small>WorkerBot</small><b>${j.deposit}</b><span>deposit</span></div></div>
    ${steps(j)}<p class="outcome ${done ? (j.status === 'completed' ? 'ok' : 'no') : ''}">${out}</p></div>`;
}
function render() {
  const cnt = s => S.jobs.filter(j => j.status === s).length, sum = total(S), live = S.jobs.filter(j => LIVE.includes(j.status)).length;
  const seg = [['boss', 'BossBot'], ['worker', 'WorkerBot'], ['checker', 'CheckerBot'], ['escrow', 'In escrow'], ['pool', 'Forfeit pool']];
  $('#hero').innerHTML = `<div class="eyebrow">Simulated token supply</div><div class="big">${sum}<small>test tokens</small></div>
    <p class="muted">${S.bal.escrow} locked in simulated escrow across ${live} live job${live === 1 ? '' : 's'}</p>
    <div class="dist">${seg.map(([k]) => `<i class="s-${k}" style="width:${S.bal[k] / sum * 100}%"></i>`).join('')}</div>
    <div class="legend">${seg.map(([k, n]) => `<span><i class="s-${k}"></i>${n} <b>${S.bal[k]}</b></span>`).join('')}</div>`;
  const settled = cnt('completed') + cnt('failed');
  $('#stats').innerHTML = [['Locked in escrow', S.bal.escrow, 'gold'], ['Open jobs', cnt('open'), 'purple'], ['Completed', cnt('completed'), 'teal'], ['Failed', cnt('failed'), 'coral'],
    ['Success rate', settled ? Math.round(cnt('completed') / settled * 100) + '%' : '–', ''], ['Supply check', sum === SUPPLY ? `✔ ${sum}/${SUPPLY}` : `✘ ${sum}/${SUPPLY}`, 'teal']]
    .map(([l, v, c]) => `<div class="card kpi ${c}"><small>${l}</small><b>${v}</b></div>`).join('');
  const cur = S.jobs.slice().reverse().find(j => j.status !== 'completed' && j.status !== 'failed') || S.jobs[S.jobs.length - 1];
  $('#escrow').innerHTML = cur ? escrowViz(cur) : empty('No jobs yet. Create one to see escrow in action.');
  $('#agents').innerHTML = $('#rep').innerHTML = ['boss', 'worker', 'checker'].map(agentCard).join('');
  $('#recentTx').innerHTML = S.ledger.slice(0, 4).map(txCard).join('') || empty('No transactions yet. Run a demo scenario to see tokens move.');
  $('#recent').innerHTML = S.audit.slice(0, 6).map(a => `<li><time>${tm(a.t)}</time>${esc(a.m)}</li>`).join('');

  $('#jobs').innerHTML = S.jobs.map(j => {
    const act = {created:`<button class="btn purple" data-act="lock" data-id="${j.id}">Lock reward (Boss)</button>`,
      open:`<button class="btn teal" data-act="accept" data-id="${j.id}">Accept &amp; lock deposit (Worker)</button>`,
      accepted:`<button class="btn ghost" data-go="submit" data-id="${j.id}">Go to submission</button>`,
      submitted:`<button class="btn ghost" data-go="verify" data-id="${j.id}">Go to verification</button>`}[j.status] || '';
    return `<div class="card job"><div class="jtop"><small>${j.id}</small><span class="badge b-${j.status}">${j.status}</span></div><h3>${esc(j.title)}</h3><p>${esc(j.desc)}</p>
      <div class="chipsrow"><span class="pill">Reward <b>${j.reward}</b></span><span class="pill">Deposit <b>${j.deposit}</b></span></div>${steps(j, true)}${act}</div>`;
  }).join('') || empty('No jobs yet.');

  options('#subJob', S.jobs.filter(j => j.status === 'accepted'), 'No accepted jobs: accept one in the Marketplace');
  options('#verJob', S.jobs.filter(j => ['submitted', 'completed', 'failed'].includes(j.status)), 'No submissions yet');
  renderVerify();
  $('#ledger').innerHTML = S.ledger.map(txCard).join('') || empty('No transactions yet.');
  $('#audit').innerHTML = S.audit.map(a => `<li><time>${tm(a.t)}</time>${esc(a.m)}</li>`).join('');
}
function renderVerify() {
  const j = S.jobs.find(x => x.id === $('#verJob').value), box = $('#verBody');
  if (!j) { box.innerHTML = empty('Nothing to verify yet. Accept a job and submit work first.'); return; }
  const ok = j.status === 'completed', done = ok || j.status === 'failed';
  const res = done ? `<div class="result ${ok ? 'ok' : 'no'}"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="23"/><path d="${ok ? 'M15 27l8 8 14-16' : 'M18 18l16 16M34 18L18 34'}"/></svg>
    <div><b>${ok ? 'Verification passed' : 'Verification failed'}</b><p>${ok ? `Reward ${j.reward} released to WorkerBot, deposit ${j.deposit} returned.` : `Reward ${j.reward} refunded to BossBot, deposit ${j.deposit} forfeited.`} Reputation updated.</p></div></div>` : '';
  const items = j.criteria.map((c, i) => {
    const r = j.results && j.results[i];
    return `<li>${r ? (r.ok ? '<span class="ok">✔ PASS</span>' : '<span class="no">✘ FAIL</span>') : '○ Pending'} &nbsp;${esc(c.t)}</li>`;
  }).join('');
  box.innerHTML = `${res}${escrowViz(j)}<h2 style="margin-top:18px">Acceptance criteria</h2><ul class="crit">${items}</ul><h2>Submission</h2><pre>${esc(j.submission)}</pre>
    <button class="btn purple" data-act="eval" data-id="${j.id}" ${j.status === 'submitted' ? '' : 'disabled'}>Run verification &amp; settle</button>
    <p class="muted" style="margin-top:10px">CheckerBot is a simulated keyword checker; a real checker would execute tests or use a model.</p>`;
}

/* ---------- Events ---------- */
const DELAY = window.MM_NO_DELAY ? 0 : 450; // short "processing" state so settlement feels deliberate; logic is unchanged
function runUI(btn, fn) {
  if (btn && btn.classList.contains('loading')) return; // ignore clicks while an action is in flight
  if (!DELAY) return run(fn);
  if (btn) { btn.classList.add('loading'); btn.disabled = true; }
  setTimeout(() => { try { run(fn); } finally { if (btn) { btn.classList.remove('loading'); btn.disabled = false; } } }, DELAY);
}
const ACTIONS = {
  lock:(id, b) => runUI(b, () => lockReward(id)), accept:(id, b) => runUI(b, () => acceptJob(id)), eval:(id, b) => runUI(b, () => evaluate(id)),
  scenA:(id, b) => runUI(b, () => scenario(true)), scenB:(id, b) => runUI(b, () => scenario(false)),
  fillGood:() => { $('#subText').value = GOOD; }, fillBad:() => { $('#subText').value = BAD; },
  reset:() => { if (confirm('Reset all demo data?')) { S = fresh(); save(); render(); toast('Demo data reset'); } }
};
document.addEventListener('click', e => {
  const n = e.target.closest('[data-page]'); if (n) return nav(n.dataset.page);
  const g = e.target.closest('[data-go]');
  if (g) {
    if (g.dataset.id) { $(g.dataset.go === 'submit' ? '#subJob' : '#verJob').value = g.dataset.id; renderVerify(); }
    return nav(g.dataset.go);
  }
  const b = e.target.closest('[data-act]'), h = b && ACTIONS[b.dataset.act];
  if (h) h(b.dataset.id, b);
});
$('#createForm').addEventListener('submit', e => { e.preventDefault(); runUI(e.target.querySelector('[type=submit]'), () => createJob(e.target)); });
$('#subForm').addEventListener('submit', e => {
  e.preventDefault();
  runUI(e.target.querySelector('[type=submit]'), () => { const m = submitWork($('#subJob').value, $('#subText').value); $('#subText').value = ''; return m; });
});
$('#verJob').addEventListener('change', renderVerify);
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
window.addEventListener('storage', e => { if (e.key === KEY) { const d = read(); if (d) { S = d; render(); } } });

if (DELAY) setTimeout(render, 500); else render(); // skeleton placeholders show until first render
show(location.hash.slice(1));
if (!save()) toast('Browser storage is unavailable: data will not persist after refresh', true);

/* ---------- Ambient scene: Three.js (WebGL) with 2D canvas fallback ---------- */
// Read-only view of S: it never writes state, so transaction logic is unaffected.
(() => {
const NODES = [{k:'worker', c:0x5fd4e6}, {k:'checker', c:0x6c8cff}, {k:'w2'}, {k:'w3'}, {k:'w4'}];
const LBL = {boss:'BossBot', worker:'WorkerBot', checker:'CheckerBot'};
const PANEL = $('#panel'), TAG = $('#tag'), HOST = $('#scene'), CV = $('#cosmos');
const rm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const m = {x:-1e3, y:-1e3, ui:false};
let sel = 'boss', hov = null, pc = '', pk = '', pick = () => null, f2 = false;
const onDash = () => { const p = document.querySelector('.page.show'); return !!p && p.id === 'dashboard'; };

function panel() {
  const k = hov || sel; let a;
  if (S.rep[k] !== undefined) {
    const r = S.rep[k];
    a = `<small>${ROLE[k][0]}</small><h3>${NAMES[k]}</h3><div class="kv"><span><b>${r}</b>Reputation · ${tier(r)[0]}</span><span><b>${S.bal[k]}</b>Tokens</span>${k === 'boss' ? `<span><b>${S.bal.escrow}</b>In escrow</span>` : ''}</div>`;
  } else a = '<small>Worker Agent</small><h3>Standby worker</h3><p class="muted">Idle · no jobs assigned (simulated)</p>';
  const j = S.jobs.slice().reverse().find(x => x.status !== 'completed' && x.status !== 'failed'), x = S.ledger[0];
  const B = {created:['purple', 'data-act="lock"', 'Lock reward'], open:['teal', 'data-act="accept"', 'Accept &amp; lock deposit'],
    accepted:['ghost', 'data-go="submit"', 'Submit work'], submitted:['ghost', 'data-go="verify"', 'Verify &amp; settle']};
  const b = j && B[j.status];
  const h = a + '<hr>' + (j ? `<p class="muted">${j.id} · ${j.status}</p>` + (b ? `<button class="btn ${b[0]} sm" ${b[1]} data-id="${j.id}">${b[2]}</button>` : '') : '<p class="muted">No live job</p>')
    + (x ? `<p class="muted tx1">${esc(x.note)} · ${x.amt} tokens</p>` : '')
    + '<div class="demo"><button class="btn ghost sm" data-act="scenA">Demo A</button><button class="btn ghost sm" data-act="scenB">Demo B</button></div>';
  if (h !== pc) { pc = h; PANEL.innerHTML = h; }
}

/* ----- Three.js scene ----- */
function glOK() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; } }
function init3D() {
  if (!window.THREE || !glOK()) return false;
  let R; try { R = new THREE.WebGLRenderer({antialias:true, alpha:true, powerPreference:'low-power'}); } catch (e) { return false; }
  let alive = true, t = 0, lt = 0, dim = 1, rf = 1, cache = [], mx = 0, cs = '';
  R.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); R.setClearColor(0x000000, 0);
  HOST.appendChild(R.domElement);
  const scn = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1, .1, 100), root = new THREE.Group(); scn.add(root);
  cam.position.set(0, 3.4, 10.5);

  const gtex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), q = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.25, 'rgba(255,255,255,.35)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const glow = (col, s, o) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({map:gtex, color:col, transparent:true, opacity:o, blending:THREE.AdditiveBlending, depthWrite:false})); sp.scale.set(s, s, 1); return sp; };
  const orb = (core, rim, r) => new THREE.Mesh(new THREE.SphereGeometry(r, 40, 28), new THREE.ShaderMaterial({
    uniforms:{uC:{value:new THREE.Color(core)}, uR:{value:new THREE.Color(rim)}},
    vertexShader:'varying vec3 vN;varying vec3 vV;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vN=normalize(normalMatrix*normal);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}',
    fragmentShader:'uniform vec3 uC;uniform vec3 uR;varying vec3 vN;varying vec3 vV;void main(){float f=pow(1.-max(dot(vN,vV),0.),2.4);float l=.55+.45*dot(vN,normalize(vec3(-.4,.6,.7)));gl_FragColor=vec4(uC*l+uR*f*.9,1.);}'}));

  const boss = orb(0x5a52d6, 0x9fc2ff, 1.1), bossGlow = glow(0x6c7cff, 7, .55);
  root.add(boss, bossGlow);
  const ringGeo = r => { const p = []; for (let i = 0; i <= 128; i++) { const a = i / 128 * 6.2832; p.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r)); } return new THREE.BufferGeometry().setFromPoints(p); };
  const rings = [[2.1, .35, .2, .2], [2.9, -.5, .12, -.15]].map(([r, tx, o, tz], i) => {
    const l = new THREE.LineLoop(ringGeo(r), new THREE.LineBasicMaterial({color:0x8fa8ff, transparent:true, opacity:o}));
    l.rotation.x = tx; l.rotation.z = tz;
    if (!i) { const s = glow(0x8fe3f0, .45, .9); s.position.set(r, 0, 0); l.add(s); }
    root.add(l); return l;
  });
  const W = NODES.map(n => {
    const col = n.c || 0x9a92d8, g = new THREE.Group(), s = orb(n.c ? col : 0x3b3a78, n.c ? col : 0x8d86c8, .34), gl = glow(col, n.c ? 2.4 : 1.6, n.c ? .6 : .28);
    g.add(s, gl); root.add(g); return {g, s, gl, k:n.k, base:n.c ? .6 : .28, real:!!n.c, sc:1};
  });
  const SEG = [[-1,0],[-1,1],[-1,2],[-1,3],[-1,4],[0,2],[1,4],[2,3]];
  const lp = new Float32Array(SEG.length * 6), lc = new Float32Array(SEG.length * 6), lv = SEG.map(() => 0);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(lp, 3)); lg.setAttribute('color', new THREE.BufferAttribute(lc, 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({vertexColors:true, transparent:true, blending:THREE.AdditiveBlending, depthWrite:false}));
  lines.frustumCulled = false; root.add(lines);
  const pulse = glow(0x8fe3f0, .5, .9); root.add(pulse);
  const NP = 380, pp = new Float32Array(NP * 3);
  for (let i = 0; i < NP; i++) { const r = 9 + Math.random() * 26, u = Math.random() * 2 - 1, a = Math.random() * 6.2832, s = Math.sqrt(1 - u * u); pp[i*3] = r * s * Math.cos(a); pp[i*3+1] = r * u * .8; pp[i*3+2] = r * s * Math.sin(a); }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({color:0xc4cfff, size:1.5, sizeAttenuation:false, transparent:true, opacity:.55, depthWrite:false}));
  scn.add(pts);

  function fit() {
    const w = innerWidth, h = innerHeight; R.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
    rf = Math.min(1, cam.aspect * 1.05); root.position.y = cam.aspect < .8 ? 1.3 : .4;
  }
  const v = new THREE.Vector3();
  function scr(obj, r) {
    obj.getWorldPosition(v); const d = v.distanceTo(cam.position); v.project(cam);
    return {x:(v.x + 1) / 2 * innerWidth, y:(1 - v.y) / 2 * innerHeight, px:r * innerHeight / (2 * Math.tan(cam.fov * Math.PI / 360) * d)};
  }
  pick = (px, py) => {
    if (dim < .9) return null;
    for (const c of cache) { const d = Math.hypot(px - c.x, py - c.y); if (d < (c.k === 'boss' ? c.px * 1.1 : Math.max(18, c.px * 1.8))) return c.k; }
    return null;
  };
  function fail() { if (!alive) return; alive = false; try { R.dispose(); } catch (e) {} HOST.textContent = ''; TAG.className = 'tag'; initFallback(); }
  R.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); fail(); });

  function frame(now) {
    if (!alive) return;
    try {
      const dt = Math.min(.05, (now - (lt || now)) / 1000); lt = now; if (!rm) t += dt;
      dim += ((onDash() ? 1 : .2) - dim) * .08; HOST.style.opacity = dim.toFixed(3);
      const key = hov || sel, es = S.bal.escrow > 0;
      if (!rm) { cam.position.x += (mx * .6 - cam.position.x) * .03; }
      cam.lookAt(0, 0, 0);
      boss.scale.setScalar(key === 'boss' ? 1.04 : 1);
      bossGlow.material.opacity = .5 + .08 * Math.sin(t * .8) + (es ? .15 : 0);
      rings.forEach((r, i) => { r.rotation.y = t * (i ? -.06 : .09); });
      pts.rotation.y = t * .01;
      W.forEach((w, i) => {
        const a = i * 1.2566 + .4 + t * .05, rad = (4.3 + (i % 2) * .7) * rf;
        w.g.position.set(Math.cos(a) * rad, Math.sin(i * 2.1 + 1) + Math.sin(t * .4 + i * 1.7) * .12, Math.sin(a) * rad);
        const on = key === w.k; w.sc += ((on ? 1.3 : 1) - w.sc) * .1; w.s.scale.setScalar(w.sc);
        w.gl.material.opacity = w.base + (on ? .25 : 0);
      });
      SEG.forEach(([a, b], i) => {
        const A = a < 0 ? null : W[a].g.position, B = W[b].g.position, o = i * 6;
        lp[o] = A ? A.x : 0; lp[o+1] = A ? A.y : 0; lp[o+2] = A ? A.z : 0; lp[o+3] = B.x; lp[o+4] = B.y; lp[o+5] = B.z;
        const tg = a < 0 ? (key === W[b].k ? .95 : W[b].real ? .5 : .16) : .08;
        lv[i] += (tg - lv[i]) * .08;
        lc[o] = lc[o+3] = .56 * lv[i]; lc[o+1] = lc[o+4] = .66 * lv[i]; lc[o+2] = lc[o+5] = lv[i];
      });
      lg.attributes.position.needsUpdate = true; lg.attributes.color.needsUpdate = true;
      pulse.visible = es;
      if (es) { const p = (t * .5) % 1, T = W[0].g.position; pulse.position.set(T.x * p, T.y * p, T.z * p); }
      R.render(scn, cam);
      cache = [Object.assign({k:'boss'}, scr(boss, 1.1))].concat(W.map(w => Object.assign({k:w.k}, scr(w.s, .34))));
      hov = m.ui ? null : pick(m.x, m.y);
      const nk = hov || sel, c = hov ? 'pointer' : ''; if (c !== cs) { cs = c; document.body.style.cursor = c; }
      if (nk !== pk) { pk = nk; panel(); }
      const e = cache.find(q => q.k === nk);
      if (e && dim > .5) { TAG.textContent = LBL[nk] || 'Standby'; TAG.style.left = e.x + 'px'; TAG.style.top = (e.y - e.px - 12) + 'px'; TAG.className = 'tag show'; } else TAG.className = 'tag';
      requestAnimationFrame(frame);
    } catch (err) { console.warn('3D scene error, using 2D fallback', err); fail(); }
  }
  addEventListener('resize', fit); addEventListener('mousemove', e => { mx = e.clientX / innerWidth * 2 - 1; });
  fit(); requestAnimationFrame(frame);
  return true;
}

/* ----- 2D canvas fallback (no WebGL / CDN unavailable) ----- */
function init2D() {
  const g = CV.getContext('2d'); if (!g) return;
  document.body.classList.add('f2d');
  const N = [{k:'worker', a:-.6, d:1, c:'95,212,230'}, {k:'checker', a:3.55, d:.95, c:'108,140,255'}, {k:'w2', a:.65, d:1.1}, {k:'w3', a:1.75, d:.85}, {k:'w4', a:2.7, d:1.05}];
  const L = [[0,2], [1,4], [2,3], [3,4]], pos = N.map(() => ({x:0, y:0}));
  let W, H, stars = [], t = 0, dim = 1, bx = 0, by = 0, br = 60, lt = 0, cs = '';
  function size() {
    const D = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; CV.width = W * D; CV.height = H * D; g.setTransform(D, 0, 0, D, 0, 0);
    stars = Array.from({length:Math.round(W * H / 9500)}, () => ({x:Math.random(), y:Math.random(), r:.3 + Math.random() * .8, a:.25 + Math.random() * .5, p:Math.random() * 6.28, s:.2 + Math.random() * .5}));
  }
  pick = (px, py) => {
    if (dim < .9) return null;
    if (Math.hypot(px - bx, py - by) < br * 1.25) return 'boss';
    for (let i = 0; i < N.length; i++) if (Math.hypot(px - pos[i].x, py - pos[i].y) < 18) return N[i].k;
    return null;
  };
  function frame(now) {
    const dt = Math.min(.05, (now - (lt || now)) / 1000); lt = now; if (!rm) t += dt;
    dim += ((onDash() ? 1 : .2) - dim) * .08; g.clearRect(0, 0, W, H);
    for (const s of stars) {
      if (!rm) s.x = (s.x + s.s * dt * .0006) % 1;
      g.globalAlpha = s.a * (.65 + .35 * Math.sin(t * s.s + s.p)); g.fillStyle = '#dfe6ff'; g.beginPath(); g.arc(s.x * W, s.y * H, s.r, 0, 6.283); g.fill();
    }
    bx = W / 2; by = H * (W < 700 ? .37 : .45); br = Math.max(36, Math.min(W, H) * .09);
    const Rx = Math.min(W * .42, H * .5), Ry = Rx * .62;
    N.forEach((n, i) => { pos[i].x = bx + Math.cos(n.a) * n.d * Rx + Math.sin(t * .3 + i * 1.7) * 5; pos[i].y = by + Math.sin(n.a) * n.d * Ry + Math.cos(t * .25 + i * 2.3) * 5; });
    hov = m.ui ? null : pick(m.x, m.y);
    const c = hov ? 'pointer' : ''; if (c !== cs) { cs = c; document.body.style.cursor = c; }
    const key = hov || sel, es = S.bal.escrow > 0;
    if (key !== pk) { pk = key; panel(); }
    g.globalAlpha = dim;
    N.forEach((n, i) => { g.strokeStyle = 'rgba(150,170,255,' + (n.c ? (key === n.k ? .5 : .2) : .07) + ')'; g.lineWidth = 1; g.beginPath(); g.moveTo(bx, by); g.lineTo(pos[i].x, pos[i].y); g.stroke(); });
    g.strokeStyle = 'rgba(150,170,255,.05)'; L.forEach(([a, b]) => { g.beginPath(); g.moveTo(pos[a].x, pos[a].y); g.lineTo(pos[b].x, pos[b].y); g.stroke(); });
    if (es) { const p = (t * .6) % 1; g.fillStyle = '#8fe3f0'; g.beginPath(); g.arc(bx + (pos[0].x - bx) * p, by + (pos[0].y - by) * p, 2, 0, 6.283); g.fill(); }
    const pu = 1 + .04 * Math.sin(t * .8) + (es ? .1 : 0);
    let q = g.createRadialGradient(bx, by, br * .6, bx, by, br * 3.4 * pu);
    q.addColorStop(0, 'rgba(120,110,255,.28)'); q.addColorStop(.5, 'rgba(60,90,220,.08)'); q.addColorStop(1, 'rgba(60,90,220,0)');
    g.fillStyle = q; g.fillRect(bx - br * 4, by - br * 4, br * 8, br * 8);
    q = g.createRadialGradient(bx - br * .35, by - br * .4, br * .1, bx, by, br);
    q.addColorStop(0, 'rgba(215,225,255,.95)'); q.addColorStop(.35, 'rgba(120,140,255,.85)'); q.addColorStop(.75, 'rgba(80,60,185,.85)'); q.addColorStop(1, 'rgba(25,25,80,.9)');
    g.fillStyle = q; g.beginPath(); g.arc(bx, by, br, 0, 6.283); g.fill(); g.strokeStyle = 'rgba(170,200,255,.45)'; g.stroke();
    const rx = br * 2, ry = br * .55, rot = -.35, th = t * .35, ex = rx * Math.cos(th), ey = ry * Math.sin(th);
    g.strokeStyle = 'rgba(140,160,255,.16)'; g.beginPath(); g.ellipse(bx, by, rx, ry, rot, 0, 6.283); g.stroke();
    g.fillStyle = '#8fe3f0'; g.beginPath(); g.arc(bx + ex * Math.cos(rot) - ey * Math.sin(rot), by + ex * Math.sin(rot) + ey * Math.cos(rot), 2.2, 0, 6.283); g.fill();
    g.font = '12px Inter,system-ui,sans-serif'; g.textAlign = 'center';
    if (key === 'boss') { g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.arc(bx, by, br * 1.35, 0, 6.283); g.stroke(); g.fillStyle = '#eef1fa'; g.fillText('BossBot', bx, by + br * 1.75); }
    N.forEach((n, i) => {
      const p = pos[i], r = n.c ? 5 : 3;
      if (n.c) { const w = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 5); w.addColorStop(0, 'rgba(' + n.c + ',.35)'); w.addColorStop(1, 'rgba(' + n.c + ',0)'); g.fillStyle = w; g.fillRect(p.x - r * 5, p.y - r * 5, r * 10, r * 10); }
      g.fillStyle = n.c ? 'rgb(' + n.c + ')' : 'rgba(165,160,225,.55)'; g.beginPath(); g.arc(p.x, p.y, r, 0, 6.283); g.fill();
      if (key === n.k) { g.strokeStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(p.x, p.y, r + 6, 0, 6.283); g.stroke(); g.fillStyle = '#eef1fa'; g.fillText(LBL[n.k] || 'Standby', p.x, p.y - 16); }
    });
    g.globalAlpha = 1; requestAnimationFrame(frame);
  }
  addEventListener('resize', size); size(); requestAnimationFrame(frame);
}
function initFallback() { if (f2) return; f2 = true; init2D(); }

addEventListener('mousemove', e => { m.x = e.clientX; m.y = e.clientY; m.ui = !!e.target.closest('.ui'); });
document.addEventListener('mouseleave', () => { m.x = -1e3; });
addEventListener('click', e => { if (e.target.closest('.ui')) return; const k = pick(e.clientX, e.clientY); if (k) sel = k; });
let ok = false;
try { ok = init3D(); } catch (e) { console.warn('3D scene unavailable', e); HOST.textContent = ''; }
if (!ok) initFallback();
panel(); setInterval(panel, 250);
})();
/* =========================================================
   METAMIND - DEADLINE SYSTEM
   ADD THIS BLOCK AFTER THE EXISTING FINAL })();
   ========================================================= */

(function () {
  'use strict';

  const DEADLINE_DEFAULT_MINUTES = 60;
  const DEADLINE_MAX_MINUTES = 10080;

  /* ---------------------------------------------------------
     1. ADD DEADLINE INPUT TO CREATE JOB FORM
     --------------------------------------------------------- */

  const createForm = document.querySelector('#createForm');

  if (createForm && !document.querySelector('#deadlineMinutes')) {
    const deadlineField = document.createElement('div');

    deadlineField.className = 'field deadline-field';

    deadlineField.innerHTML = `
      <label for="deadlineMinutes">
        Job Deadline
      </label>

      <input
        type="number"
        id="deadlineMinutes"
        name="deadlineMinutes"
        min="1"
        max="${DEADLINE_MAX_MINUTES}"
        value="${DEADLINE_DEFAULT_MINUTES}"
        required
      >

      <small>
        The countdown starts when a worker accepts the job.
        Maximum: 7 days.
      </small>
    `;

    createForm.insertBefore(deadlineField, createForm.lastElementChild);
  }

  /* ---------------------------------------------------------
     2. SAVE ORIGINAL FUNCTIONS
     --------------------------------------------------------- */

  const originalCreateJob = createJob;
  const originalAcceptJob = acceptJob;
  const originalSubmitWork = submitWork;
  const originalRender = render;

  /* ---------------------------------------------------------
     3. DEADLINE STYLING
     --------------------------------------------------------- */

  if (!document.querySelector('#deadlineSystemStyles')) {
    const style = document.createElement('style');

    style.id = 'deadlineSystemStyles';

    style.textContent = `
      .deadline-field {
        margin-top: 14px;
      }

      .deadline-field small {
        display: block;
        margin-top: 6px;
        opacity: .7;
        font-size: 12px;
      }

      .deadline-chip {
        display: inline-block;
        margin-top: 10px;
        padding: 6px 10px;
        border-radius: 7px;
        font-size: 12px;
        font-weight: 600;
        background: rgba(40, 180, 120, .12);
        color: #36c98b;
      }

      .deadline-chip.warning {
        background: rgba(255, 170, 40, .13);
        color: #ffb347;
      }

      .deadline-chip.expired {
        background: rgba(255, 70, 70, .13);
        color: #ff6868;
      }

      .deadline-chip.completed {
        background: rgba(70, 150, 255, .13);
        color: #6baaff;
      }

      #deadlineStatus {
        margin: 10px 0;
        padding: 10px 12px;
        border-radius: 8px;
        font-size: 13px;
        background: rgba(40, 180, 120, .10);
        color: #36c98b;
      }

      #deadlineStatus.warning {
        background: rgba(255, 170, 40, .13);
        color: #ffb347;
      }

      #deadlineStatus.expired {
        background: rgba(255, 70, 70, .13);
        color: #ff6868;
      }

      #deadlineStatus.completed {
        background: rgba(70, 150, 255, .13);
        color: #6baaff;
      }
    `;

    document.head.appendChild(style);
  }

  /* ---------------------------------------------------------
     4. CREATE JOB WITH DEADLINE
     --------------------------------------------------------- */

  createJob = function (form) {
    const deadlineInput = document.querySelector('#deadlineMinutes');

    let minutes = deadlineInput
      ? Number(deadlineInput.value)
      : DEADLINE_DEFAULT_MINUTES;

    if (
      !Number.isFinite(minutes) ||
      minutes < 1 ||
      minutes > DEADLINE_MAX_MINUTES
    ) {
      throw new Error(
        `Deadline must be between 1 and ${DEADLINE_MAX_MINUTES} minutes.`
      );
    }

    /*
      Save the deadline before the original function
      resets the form.
    */

    const result = originalCreateJob.apply(this, arguments);

    const job = S.jobs[S.jobs.length - 1];

    if (job) {
      job.deadlineMinutes = minutes;
      job.deadlineAt = null;
      job.submittedAt = null;
      job.deadlineMet = null;
    }

    return result;
  };

  /* ---------------------------------------------------------
     5. START COUNTDOWN WHEN WORKER ACCEPTS JOB
     --------------------------------------------------------- */

  acceptJob = function (id) {
    const result = originalAcceptJob.apply(this, arguments);

    const job = S.jobs.find(j => j.id === id);

    if (job && job.status === 'accepted') {
      const minutes = Number(
        job.deadlineMinutes || DEADLINE_DEFAULT_MINUTES
      );

      job.deadlineMinutes = minutes;

      job.deadlineAt =
        Date.now() + minutes * 60 * 1000;

      job.submittedAt = null;
      job.deadlineMet = null;
    }

    return result;
  };

  /* ---------------------------------------------------------
     6. FORMAT REMAINING TIME
     --------------------------------------------------------- */

  function formatDeadline(milliseconds) {
    if (milliseconds <= 0) {
      return 'Deadline passed';
    }

    const totalSeconds = Math.floor(milliseconds / 1000);

    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (days > 0) {
      return `${days}d ${hours}h ${minutes}m`;
    }

    if (hours > 0) {
      return `${hours}h ${minutes}m ${seconds}s`;
    }

    return `${minutes}m ${seconds}s`;
  }

  /* ---------------------------------------------------------
     7. SETTLE AN EXPIRED JOB
     --------------------------------------------------------- */

  function expireJobInTransaction(job) {
    if (
      !job ||
      job.status !== 'accepted' ||
      !job.deadlineAt ||
      Date.now() < job.deadlineAt
    ) {
      return false;
    }

    /*
      Return the locked reward to BossBot.
      Transfer the worker deposit to the pool.
    */

    transfer(
      'escrow',
      'boss',
      job.reward,
      job.id,
      'Deadline expired: reward refunded to BossBot'
    );

    transfer(
      'escrow',
      'pool',
      job.deposit,
      job.id,
      'Deadline expired: worker deposit forfeited'
    );

    bump('worker', -15);
    bump('boss', 1);

    job.status = 'failed';
    job.failedReason = 'Deadline expired';
    job.completedAt = Date.now();

    log(
      `Job ${job.id} failed because the deadline expired.`
    );

    return true;
  }

  /* ---------------------------------------------------------
     8. CHECK ALL EXPIRED JOBS
     --------------------------------------------------------- */

  function checkExpiredJobs() {
    const expiredJobs = S.jobs.filter(job =>
      job.status === 'accepted' &&
      job.deadlineAt &&
      Date.now() >= job.deadlineAt
    );

    if (expiredJobs.length === 0) {
      return;
    }

    /*
      Use the original transaction runner.
      This preserves your ledger and supply validation.
    */

    run(function () {
      let count = 0;

      S.jobs.forEach(job => {
        if (expireJobInTransaction(job)) {
          count++;
        }
      });

      return count
        ? `${count} job deadline(s) expired.`
        : 'No expired jobs.';
    });
  }

  /* ---------------------------------------------------------
     9. SUBMIT WORK BEFORE DEADLINE
     --------------------------------------------------------- */

  submitWork = function (id, text) {
    const job = S.jobs.find(j => j.id === id);

    if (
      job &&
      job.status === 'accepted' &&
      job.deadlineAt &&
      Date.now() >= job.deadlineAt
    ) {
      /*
        This runs inside the existing run() transaction
        when submission is triggered through your UI.
      */

      expireJobInTransaction(job);

      return 'Submission rejected. The job deadline has expired.';
    }

    const result = originalSubmitWork.apply(this, arguments);

    const updatedJob = S.jobs.find(j => j.id === id);

    if (updatedJob && updatedJob.status === 'submitted') {
      updatedJob.submittedAt = Date.now();

      updatedJob.deadlineMet =
        !updatedJob.deadlineAt ||
        updatedJob.submittedAt <= updatedJob.deadlineAt;
    }

    return result;
  };

  /* ---------------------------------------------------------
     10. ADD DEADLINE INFORMATION TO JOB CARDS
     --------------------------------------------------------- */

  function decorateJobCards() {
    const cards = document.querySelectorAll('#jobs .job');

    cards.forEach((card, index) => {
      const job = S.jobs[index];

      if (!job) return;

      let chip = card.querySelector('.deadline-chip');

      if (!chip) {
        chip = document.createElement('div');
        chip.className = 'deadline-chip';

        card.appendChild(chip);
      }

      chip.dataset.jobId = job.id;

      updateDeadlineChip(chip, job);
    });
  }

  function updateDeadlineChip(chip, job) {
    if (job.status === 'completed') {
      chip.textContent = 'Completed';
      chip.className = 'deadline-chip completed';
      return;
    }

    if (job.status === 'failed') {
      chip.textContent =
        job.failedReason === 'Deadline expired'
          ? 'Deadline expired'
          : 'Job failed';

      chip.className = 'deadline-chip expired';
      return;
    }

    if (job.status === 'submitted') {
      chip.textContent = job.deadlineMet === false
        ? 'Submitted late'
        : 'Work submitted';

      chip.className = 'deadline-chip completed';
      return;
    }

    if (job.status === 'accepted' && job.deadlineAt) {
      const remaining = job.deadlineAt - Date.now();

      if (remaining <= 0) {
        chip.textContent = 'Deadline passed';
        chip.className = 'deadline-chip expired';
      } else {
        chip.textContent =
          'Time remaining: ' + formatDeadline(remaining);

        chip.className =
          remaining <= 5 * 60 * 1000
            ? 'deadline-chip warning'
            : 'deadline-chip';
      }

      return;
    }

    chip.textContent = 'Deadline: ' +
      (job.deadlineMinutes || DEADLINE_DEFAULT_MINUTES) +
      ' minutes after acceptance';

    chip.className = 'deadline-chip';
  }

  /* ---------------------------------------------------------
     11. ADD DEADLINE STATUS TO SUBMISSION SECTION
     --------------------------------------------------------- */

  function addSubmissionDeadlineStatus() {
    const submitForm = document.querySelector('#subForm');

    if (
      submitForm &&
      !document.querySelector('#deadlineStatus')
    ) {
      const status = document.createElement('div');

      status.id = 'deadlineStatus';
      status.textContent = 'Select a job to view its deadline.';

      submitForm.insertBefore(status, submitForm.firstChild);
    }
  }

  function updateSubmissionDeadline() {
    const select = document.querySelector('#subJob');
    const status = document.querySelector('#deadlineStatus');

    if (!select || !status) return;

    const job = S.jobs.find(j => j.id === select.value);

    if (!job) {
      status.textContent = 'Select a job to view its deadline.';
      status.className = '';
      return;
    }

    if (job.status === 'submitted') {
      status.textContent = 'Work submitted successfully.';
      status.className = 'completed';
      return;
    }

    if (job.status === 'failed') {
      status.textContent = 'This job has failed.';
      status.className = 'expired';
      return;
    }

    if (job.status === 'accepted' && job.deadlineAt) {
      const remaining = job.deadlineAt - Date.now();

      if (remaining <= 0) {
        status.textContent = 'Deadline expired.';
        status.className = 'expired';
      } else {
        status.textContent =
          'Time remaining: ' + formatDeadline(remaining);

        status.className =
          remaining <= 5 * 60 * 1000
            ? 'warning'
            : '';
      }

      return;
    }

    status.textContent = 'This job has not been accepted yet.';
    status.className = '';
  }

  /* ---------------------------------------------------------
     12. WRAP ORIGINAL RENDER FUNCTION
     --------------------------------------------------------- */

  render = function () {
    const result = originalRender.apply(this, arguments);

    decorateJobCards();
    addSubmissionDeadlineStatus();
    updateSubmissionDeadline();

    return result;
  };

  /* ---------------------------------------------------------
     13. LIVE COUNTDOWN
     --------------------------------------------------------- */

  function updateAllCountdowns() {
    document
      .querySelectorAll('.deadline-chip')
      .forEach(chip => {
        const job = S.jobs.find(
          j => j.id === chip.dataset.jobId
        );

        if (job) {
          updateDeadlineChip(chip, job);
        }
      });

    updateSubmissionDeadline();
  }

  /* ---------------------------------------------------------
     14. CHECK DEADLINES AUTOMATICALLY
     --------------------------------------------------------- */

  /*
    Check every second. The actual settlement only happens
    when a job has genuinely expired.
  */

  setInterval(function () {
    checkExpiredJobs();
    updateAllCountdowns();
  }, 1000);

  /*
    Check deadlines when the user returns to the tab.
  */

  document.addEventListener(
    'visibilitychange',
    function () {
      if (!document.hidden) {
        checkExpiredJobs();
        updateAllCountdowns();
      }
    }
  );

  window.addEventListener('focus', function () {
    checkExpiredJobs();
    updateAllCountdowns();
  });

  /*
    Refresh the submission countdown when another job
    is selected.
  */

  document.addEventListener('change', function (event) {
    if (event.target && event.target.id === 'subJob') {
      updateSubmissionDeadline();
    }
  });

  /* ---------------------------------------------------------
     15. INITIALIZE DEADLINE SYSTEM
     --------------------------------------------------------- */

  addSubmissionDeadlineStatus();

  render();

  checkExpiredJobs();

  console.log('MetaMind Deadline System initialized successfully.');

})();
/* =========================================================
   METAMIND - DEADLINE UNIT SELECTOR
   Supports Minutes, Hours and Days
   ADD AFTER THE PREVIOUS DEADLINE SYSTEM BLOCK
   ========================================================= */

(function () {
  'use strict';

  const deadlineInput = document.querySelector('#deadlineMinutes');
  const deadlineForm = document.querySelector('#createForm');

  if (!deadlineInput || !deadlineForm) return;

  // Change the existing label
  const deadlineLabel = deadlineForm.querySelector(
    'label[for="deadlineMinutes"]'
  );

  if (deadlineLabel) {
    deadlineLabel.textContent = 'Job Deadline';
  }

  // Create the unit selector
  if (!document.querySelector('#deadlineUnit')) {
    const unitSelect = document.createElement('select');

    unitSelect.id = 'deadlineUnit';
    unitSelect.name = 'deadlineUnit';

    unitSelect.innerHTML = `
      <option value="minutes">Minutes</option>
      <option value="hours">Hours</option>
      <option value="days">Days</option>
    `;

    deadlineInput.insertAdjacentElement('afterend', unitSelect);

    // Basic styling
    unitSelect.style.marginTop = '8px';
    unitSelect.style.width = '100%';
    unitSelect.style.padding = '10px';
    unitSelect.style.borderRadius = '8px';
    unitSelect.style.cursor = 'pointer';
  }

  const unitSelect = document.querySelector('#deadlineUnit');

  // Update the allowed input range according to selected unit
  function updateDeadlineLimit() {
    if (unitSelect.value === 'minutes') {
      deadlineInput.max = 10080;
      deadlineInput.placeholder = 'Enter minutes';
    } else if (unitSelect.value === 'hours') {
      deadlineInput.max = 168;
      deadlineInput.placeholder = 'Enter hours';
    } else {
      deadlineInput.max = 7;
      deadlineInput.placeholder = 'Enter days';
    }

    deadlineInput.value = '';
    deadlineInput.min = 1;
  }

  unitSelect.addEventListener('change', updateDeadlineLimit);

  // Preserve the original createJob function
  const previousCreateJob = createJob;

  createJob = function (form) {
    const value = Number(deadlineInput.value);
    const unit = unitSelect.value;

    if (!Number.isFinite(value) || value < 1) {
      throw new Error('Please enter a valid deadline.');
    }

    let minutes;

    if (unit === 'minutes') {
      minutes = value;
    } else if (unit === 'hours') {
      minutes = value * 60;
    } else if (unit === 'days') {
      minutes = value * 1440;
    }

    if (minutes > 10080) {
      throw new Error('Maximum deadline is 7 days.');
    }

    // Convert everything into minutes for the existing system
    deadlineInput.value = minutes;

    return previousCreateJob.apply(this, arguments);
  };

  console.log('Deadline Unit Selector initialized.');

})();
/* =========================================================
   METAMIND - FIRST COME FIRST SERVED JOB SYSTEM
   ========================================================= */

(function () {
  'use strict';

  // Preserve the existing acceptance function
  const previousAcceptJob = acceptJob;

  acceptJob = function (id) {

    const job = S.jobs.find(j => j.id === id);

    if (!job) {
      throw new Error('Job not found.');
    }

    // Check whether another worker has already accepted it
    if (job.status !== 'open') {
      return 'JOB ALREADY TAKEN! Another WorkerBot accepted this job first.';
    }

    // First worker gets the job
    const result = previousAcceptJob.apply(this, arguments);

    if (job.status === 'accepted') {

      // Record the first acceptance
      if (!job.acceptedAt) {
        job.acceptedAt = Date.now();
      }

      if (!job.acceptedBy) {
        job.acceptedBy = 'WorkerBot';
      }

      return 'JOB SUCCESSFULLY ACCEPTED! You were the first WorkerBot.';
    }

    return result;
  };

  console.log('First-Come First-Served system initialized.');

})();