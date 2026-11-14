// បញ្ជីចំណាយកម្មវិធី — សម្រាប់ tab «ចំណាយ» ក្នុងទំព័រ /list-name/
// ទិន្នន័យរក្សាក្នុង Upstash Redis ដដែល (hash "expenses")
// គ្រប់សំណើត្រូវមាន header  x-admin-key: ADMIN_KEY  (ដូច /api/gifts)
//
// GET  /api/expenses                         → {expenses:[...]}
// POST /api/expenses {op:"save", item:{...}} → បន្ថែម ឬកែ (id ដដែល = កែ)
// POST /api/expenses {op:"del",  id}         → លុប

const { redis, hasRedis, checkAdmin, bodyOf, clean } = require('./_lib');

const KEY = 'expenses';
const ID_RE = /^[a-z0-9]{6,32}$/;
const STATUS = ['paid', 'deposit', 'due'];
const PAYER = ['groom', 'bride', 'both'];

function money(v) {
  const n = Math.round(Number(v) * 100) / 100;
  return Number.isFinite(n) && n >= 0 && n < 1e10 ? n : 0;
}

function tidy(x) {
  const amount = money(x.amount);
  const status = STATUS.includes(x.status) ? x.status : 'paid';
  const paid = status === 'paid' ? amount : status === 'due' ? 0 : Math.min(money(x.paid), amount);
  return {
    id: String(x.id || ''),
    cat: clean(x.cat, 60).replace(/\n/g, ' ') || 'ផ្សេងៗ',
    item: clean(x.item, 100).replace(/\n/g, ' '),
    amount,
    cur: x.cur === 'KHR' ? 'KHR' : 'USD',
    status,
    paid,
    payer: PAYER.includes(x.payer) ? x.payer : '',
    note: clean(x.note, 200).replace(/\n/g, ' '),
    by: clean(x.by, 30).replace(/\n/g, ' '),
    t: Number(x.t) > 0 ? Number(x.t) : Date.now(),
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!hasRedis) return res.status(503).json({ ok: false, error: 'storage' });

  const key = String((req.headers || {})['x-admin-key'] || '');
  if (!(await checkAdmin(req, key))) return res.status(403).json({ ok: false, error: 'key' });

  try {
    if (req.method === 'GET') {
      const all = (await redis(['HGETALL', KEY])) || [];
      const expenses = [];
      for (let i = 0; i < all.length; i += 2) { try { expenses.push(JSON.parse(all[i + 1])); } catch {} }
      expenses.sort((a, b) => a.t - b.t);
      return res.status(200).json({ ok: true, expenses });
    }

    if (req.method !== 'POST') return res.status(405).json({ ok: false });
    const b = bodyOf(req);

    if (b.op === 'save') {
      const x = tidy(b.item || {});
      if (!ID_RE.test(x.id)) return res.status(400).json({ ok: false, error: 'id' });
      if (!x.item) return res.status(400).json({ ok: false, error: 'item' });
      if (!x.amount) return res.status(400).json({ ok: false, error: 'amount' });
      x.u = Date.now();
      await redis(['HSET', KEY, x.id, JSON.stringify(x)]);
      return res.status(200).json({ ok: true, item: x });
    }

    if (b.op === 'del') {
      const id = String(b.id || '');
      if (!ID_RE.test(id)) return res.status(400).json({ ok: false, error: 'id' });
      await redis(['HDEL', KEY, id]);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ ok: false });
  } catch (e) {
    return res.status(500).json({ ok: false });
  }
};