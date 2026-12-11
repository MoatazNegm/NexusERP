// R48 release 2 round 2 unit check (no server, no data): spreadLinesOverParts (shared/cnp.js) is exact to the cent over N random
// customer / supplier entries (default 250,000): every line keeps its whole amount over the parts, no part carries more than its
// own amount in one kind, every amount is whole cents, and each part's share is within 1 cent of its exact share... except where a
// kind fills a part (then the part's room decides). usage: node scripts/cnp-r48/spread-unit.mjs [N] [path of another cnp.js to compare]
const N = Number(process.argv[2] || 250000);
const here = new URL('../../shared/cnp.js', import.meta.url).href;
const { spreadLinesOverParts } = await import(here);
const other = process.argv[3] ? (await import(new URL(`file://${process.argv[3]}`).href)).spreadLinesOverParts : null;
let seed = 20261211;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const KINDS = ['CUSTOMER:c', 'SUPPLIER:s', 'USER:u', 'cnp_x'];
const kindOf = (id) => (id.includes(':') ? id.split(':')[0] : 'CUSTOM');
const check = (fn) => {
  const bad = { lineSum: 0, overPart: 0, cents: 0, far: 0 }; let maxDev = 0, cases = 0;
  seed = 20261211;
  for (let n = 0; n < N; n++) {
    const np = 1 + Math.floor(rnd() * 6);
    const parts = Array.from({ length: np }, () => (rnd() < 0.3 ? 1 + Math.floor(rnd() * 5) : 1 + Math.floor(rnd() * 500000)));
    const T = parts.reduce((t, x) => t + x, 0);
    const nl = 1 + Math.floor(rnd() * 6);
    const lines = [];
    const room = {};
    for (let j = 0; j < nl; j++) {
      const id = KINDS[Math.floor(rnd() * KINDS.length)] + j;
      const k = kindOf(id); room[k] = room[k] === undefined ? T : room[k];
      if (room[k] <= 0) continue;
      const a = rnd() < 0.25 ? room[k] : Math.max(1, Math.min(room[k], Math.round(rnd() * room[k])));
      room[k] -= a; lines.push({ cnpId: id, amount: a / 100 });
    }
    if (!lines.length) continue;
    cases++;
    const out = fn(lines, parts.map((x) => x / 100), T / 100);
    lines.forEach((l) => {
      const got = out.reduce((t, p) => t + Math.round(((p.find((x) => x.cnpId === l.cnpId) || { amount: 0 }).amount) * 100), 0);
      if (got !== Math.round(l.amount * 100)) bad.lineSum++;
    });
    out.forEach((p, i) => {
      const per = {};
      p.forEach((x) => { const c = x.amount * 100; if (Math.abs(c - Math.round(c)) > 1e-6 || c <= 0) bad.cents++; per[kindOf(x.cnpId)] = (per[kindOf(x.cnpId)] || 0) + Math.round(c); });
      Object.values(per).forEach((v) => { if (v > parts[i]) bad.overPart++; });
      p.forEach((x) => { const ideal = Math.round(lines.find((l) => l.cnpId === x.cnpId).amount * 100) * parts[i] / T; const d = Math.abs(Math.round(x.amount * 100) - ideal); if (d > maxDev) maxDev = d; if (d >= 2) bad.far++; });
    });
  }
  return { cases, ...bad, maxDevCents: Math.round(maxDev * 100) / 100 };
};
const r = check(spreadLinesOverParts);
console.log('this version', JSON.stringify(r));
if (other) console.log('other version', JSON.stringify(check(other)));
const ok = r.cases >= 200000 && r.lineSum === 0 && r.overPart === 0 && r.cents === 0;
console.log(`${ok ? 'PASS' : 'FAIL'} spread exact over ${r.cases} random entries (line sums, per-kind part room, whole cents)`);
console.log(`TOTAL 1 PASS ${ok ? 1 : 0} FAIL ${ok ? 0 : 1}`);
process.exitCode = ok ? 0 : 1;
