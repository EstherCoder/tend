// Pure helpers: no network, no libraries. Turns app actions into the bytes the Tend program expects,
// and turns the program's saved accounts back into plain numbers.

export const PROGRAM_ID = 'FR9zHCmJkHMCmHr4vGdfphimmSfxpoGCuHMjGJr8Cmbq';
export const LAMPORTS_PER_DOLLAR = 10_000_000; // 0.01 SOL is shown as $1 (test money)
export const POOL_ACCOUNT_SIZE = 56;           // 8 + 32 + 8 + 4 + 4

// Anchor names every instruction by the first 8 bytes of sha256("global:<name>")
export async function disc(name) {
  const bytes = new TextEncoder().encode('global:' + name);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(hash).slice(0, 8);
}

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const u8 = (n) => Uint8Array.of(n & 255);
const u16 = (n) => { const b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };

export async function encBuyCover(zoneId, thresholdMm, weeks) {
  return join([await disc('buy_cover'), u8(zoneId), u16(thresholdMm), u8(weeks)]);
}
export async function encExtendCover(weeks) {
  return join([await disc('extend_cover'), u8(weeks)]);
}
export async function encReportRain(zoneId, day, mm) {
  return join([await disc('report_rain'), u8(zoneId), u32(day), u16(mm)]);
}
export async function encClaimPayout(zoneId, day) {
  return join([await disc('claim_payout'), u8(zoneId), u32(day)]);
}
export function dayBytes(day) { return u32(day); }

// Pool account: 8 (label) + admin 32 + payout u64 + members u32 + payouts_made u32
export function decodePool(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    payoutLamports: Number(v.getBigUint64(40, true)),
    members: v.getUint32(48, true),
    payoutsMade: v.getUint32(52, true),
  };
}

// Policy account: 8 + owner 32 + zone u8 + threshold u16 + expires i64 + last_paid_day u32 + total_paid u64
export function decodePolicy(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    zoneId: v.getUint8(40),
    thresholdMm: v.getUint16(41, true),
    expiresAt: Number(v.getBigInt64(43, true)),
    lastPaidDay: v.getUint32(51, true),
    totalPaidLamports: Number(v.getBigUint64(55, true)),
  };
}

export function rentMinimum(dataLen) { return (dataLen + 128) * 6960; }

// Rain reading: 8 + zone u8 + day u32 + mm u16
export function decodeRain(data) {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return { zone: v.getUint8(8), day: v.getUint32(9, true), mm: v.getUint16(13, true) };
}