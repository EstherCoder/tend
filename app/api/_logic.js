// The rules for each server function. No Solana library is imported here, so the rules can be tested alone.
// The files next to this one (faucet.js, rain.js, voice.js, real-rain.js) hand in the real tools.

// Same order as the area list in the app. Coordinates are approximate city centres.
export const ZONES = [
  { name: 'Lusaka, Kamwala', lat: -15.43, lon: 28.30 },
  { name: 'Lusaka, Soweto Market', lat: -15.41, lon: 28.28 },
  { name: 'Kitwe, Chisokone', lat: -12.80, lon: 28.21 },
  { name: 'Ndola, Masala', lat: -12.97, lon: 28.64 },
  { name: 'Nairobi, Gikomba', lat: -1.285, lon: 36.84 },
  { name: 'Lagos, Balogun', lat: 6.45, lon: 3.39 },
];

const fail = (res, code, error) => res.status(code).json({ ok: false, error });
const recent = new Map();
function tooSoon(key, ms, now) {
  const last = recent.get(key) || 0;
  if (now - last < ms) return true;
  recent.set(key, now);
  return false;
}
export function resetLimits() { recent.clear(); }

export function adminSecretFrom(env) {
  const raw = env.ADMIN_SECRET_KEY;
  if (!raw) throw new Error('ADMIN_SECRET_KEY is not set');
  const a = JSON.parse(raw);
  if (!Array.isArray(a) || a.length !== 64) throw new Error('ADMIN_SECRET_KEY must be a list of 64 numbers');
  return a;
}

function wrap(fn) {
  return async (req, res, deps) => {
    try { return await fn(req, res, deps); }
    catch (e) {
      console.error(e);
      const m = String((e && e.message) || e);
      if (/not set|must be a list/.test(m)) return fail(res, 500, 'The server is not set up yet.');
      if (/Failed to fetch|429|timeout|ECONN|fetch failed/i.test(m)) return fail(res, 503, 'The test network is busy. Try again in a few seconds.');
      const logs = e && e.logs ? e.logs.join(' ') : '';
      const p = (logs + ' ' + m).match(/Error Message: ([^.]+)\./);
      return fail(res, 400, p ? p[1] : 'Something went wrong. Try again.');
    }
  };
}

/* Free test money for a new wallet: 0.1 SOL (shown as $10), once, if the wallet is nearly empty. */
export const faucetHandler = wrap(async (req, res, { chain, env, now = Date.now() }) => {
  if (req.method !== 'POST') return fail(res, 405, 'Use POST.');
  const wallet = req.body && req.body.wallet;
  if (!chain.isWallet(wallet)) return fail(res, 400, 'That wallet address is not valid.');
  const secret = adminSecretFrom(env);
  const st = await chain.readState(wallet);
  if (st.balance >= 50_000_000) return res.status(200).json({ ok: true, already: true });
  if (tooSoon('faucet:' + wallet, 60_000, now)) return fail(res, 429, 'Please wait a minute and try again.');
  if ((await chain.adminBalance(secret)) < 150_000_000) return fail(res, 503, 'The test faucet is empty. Ask the Tend team to refill it.');
  const sig = await chain.sendSol(secret, wallet, 100_000_000);
  return res.status(200).json({ ok: true, sig });
});

/* Demo only: simulate a rain day for this wallet's area. Pays out if the wallet has active cover and enough rain. */
export const rainHandler = wrap(async (req, res, { chain, env, now = Date.now() }) => {
  if (req.method !== 'POST') return fail(res, 405, 'Use POST.');
  const { wallet } = req.body || {};
  const mm = Number(req.body && req.body.mm);
  if (!chain.isWallet(wallet)) return fail(res, 400, 'That wallet address is not valid.');
  if (!Number.isInteger(mm) || mm < 0 || mm > 100) return fail(res, 400, 'Rain must be a whole number from 0 to 100 mm.');
  const secret = adminSecretFrom(env);
  const st = await chain.readState(wallet);
  if (!st.policy) return fail(res, 400, 'Buy cover first, then simulate a rain day.');
  const nowSec = Math.floor(now / 1000);
  if (nowSec - st.policy.lastPaidDay < 120) return fail(res, 429, 'Wait two minutes between simulated payouts.');
  if (tooSoon('rain:' + wallet, 15_000, now)) return fail(res, 429, 'Slow down a little and try again.');
  const eligible = st.policy.expiresAt > nowSec && mm >= st.policy.thresholdMm;
  const r = await chain.adminRain(secret, wallet, st.policy.zoneId, mm, eligible);
  return res.status(200).json({ ok: true, sig: r.sig, paid: eligible });
});

/* Voice message through ElevenLabs. The key stays on the server. */
let cachedVoice = null;
export const voiceHandler = wrap(async (req, res, { env, fetchImpl }) => {
  if (req.method !== 'POST') return fail(res, 405, 'Use POST.');
  const key = env.ELEVENLABS_API_KEY;
  if (!key) return fail(res, 500, 'The server is not set up yet.');
  const text = String((req.body && req.body.text) || '').trim();
  const lang = String((req.body && req.body.lang) || 'en');
  if (!text || text.length > 280) return fail(res, 400, 'The message must be 1 to 280 characters.');
  let voice = env.ELEVENLABS_VOICE_ID || cachedVoice;
  if (!voice) {
    const vr = await fetchImpl('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': key } });
    if (!vr.ok) return fail(res, 502, 'The voice service said no.');
    const list = (await vr.json()).voices || [];
    const pick = list.find((v) => v.category === 'premade') || list[0];
    if (!pick) return fail(res, 502, 'No voice is available on this account.');
    voice = cachedVoice = pick.voice_id;
  }
  // English uses the cheaper fast model. Nyanja, Swahili and others need Eleven v3.
  const model = lang === 'en' ? (env.ELEVENLABS_MODEL_EN || 'eleven_flash_v2_5') : (env.ELEVENLABS_MODEL_LOCAL || 'eleven_v3');
  const r = await fetchImpl('https://api.elevenlabs.io/v1/text-to-speech/' + voice + '?output_format=mp3_44100_64', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text, model_id: model }),
  });
  if (!r.ok) return fail(res, 502, 'The voice service could not make that message.');
  const buf = Buffer.from(await r.arrayBuffer());
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).send(buf);
});

/* Daily job: record yesterday's real rainfall for every area, then pay members who qualify.
   A member only qualifies if their cover was bought before that rain day started. */
export async function realRainRun({ chain, env, fetchImpl, now = Date.now() }) {
  const secret = adminSecretFrom(env);
  const nowSec = Math.floor(now / 1000);
  const day = Math.floor(nowSec / 86400) * 86400 - 86400; // yesterday 00:00 UTC
  const date = new Date(day * 1000).toISOString().slice(0, 10);
  const out = { date, day, zones: [], payouts: [], skipped: [] };
  if ((await chain.adminBalance(secret)) < 20_000_000) { out.error = 'Admin wallet is low on SOL.'; return out; }
  const policies = await chain.listPolicies();
  for (let z = 0; z < ZONES.length; z++) {
    try {
      let mm = await chain.rainMm(z, day);
      let source = 'already recorded';
      if (mm === null) {
        const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + ZONES[z].lat + '&longitude=' + ZONES[z].lon +
          '&daily=precipitation_sum&start_date=' + date + '&end_date=' + date + '&timezone=UTC';
        const r = await fetchImpl(url);
        if (!r.ok) throw new Error('weather service ' + r.status);
        const j = await r.json();
        const v = j && j.daily && j.daily.precipitation_sum && j.daily.precipitation_sum[0];
        mm = Math.max(0, Math.min(1000, Math.round(Number(v) || 0)));
        await chain.reportRainOnly(secret, z, day, mm);
        source = 'Open-Meteo';
      }
      out.zones.push({ zone: z, name: ZONES[z].name, mm, source });
      for (const p of policies.filter((x) => x.zoneId === z)) {
        if (mm < p.thresholdMm) continue;
        if (p.expiresAt <= day) { out.skipped.push({ owner: p.owner, why: 'cover had ended' }); continue; }
        if (p.lastPaidDay >= day) { out.skipped.push({ owner: p.owner, why: 'already paid for this day or later' }); continue; }
        const created = await chain.policyCreatedAt(p.owner);
        if (created === null || created >= day) { out.skipped.push({ owner: p.owner, why: 'cover started after the rain day began' }); continue; }
        try { out.payouts.push({ owner: p.owner, sig: await chain.claimFor(secret, p.owner, z, day) }); }
        catch (e) { out.skipped.push({ owner: p.owner, why: String((e && e.message) || e).slice(0, 80) }); }
      }
    } catch (e) {
      out.zones.push({ zone: z, name: ZONES[z].name, error: String((e && e.message) || e).slice(0, 100) });
    }
  }
  return out;
}

export async function realRainHandler(req, res, { chain, env, fetchImpl, now = Date.now() }) {
  const secret = env.CRON_SECRET;
  const given = (req.headers && req.headers.authorization) || '';
  const key = req.query && req.query.key;
  if (!secret) return fail(res, 500, 'CRON_SECRET is not set.');
  if (given !== 'Bearer ' + secret && key !== secret) return fail(res, 401, 'Not allowed.');
  try { return res.status(200).json({ ok: true, ...(await realRainRun({ chain, env, fetchImpl, now })) }); }
  catch (e) { console.error(e); return fail(res, 500, String((e && e.message) || e).slice(0, 120)); }
}

/* Saves a member's public details (no phone number, no keys) to Supabase so the team can see who joined. */
export const memberHandler = wrap(async (req, res, { chain, env, fetchImpl, now = Date.now() }) => {
  if (req.method !== 'POST') return fail(res, 405, 'Use POST.');
  const b = req.body || {};
  if (!chain.isWallet(b.wallet)) return fail(res, 400, 'That wallet address is not valid.');
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return res.status(200).json({ ok: true, skipped: true });
  if (tooSoon('member:' + b.wallet, 5_000, now)) return fail(res, 429, 'Slow down a little.');
  const clean = (v, n) => String(v == null ? '' : v).slice(0, n);
  const row = { wallet: b.wallet, name: clean(b.name, 60), work: clean(b.work, 60), area: clean(b.area, 60), lang: clean(b.lang, 8), currency: clean(b.currency, 4), updated_at: new Date(now).toISOString() };
  const r = await fetchImpl(env.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/members?on_conflict=wallet', {
    method: 'POST',
    headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(row),
  });
  if (!r.ok) return fail(res, 502, 'Could not save your details.');
  return res.status(200).json({ ok: true });
});