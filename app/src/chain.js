// Talks to Solana devnet. Uses @solana/web3.js version 1.
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
} from '@solana/web3.js';
import {
  PROGRAM_ID, POOL_ACCOUNT_SIZE, dayBytes, rentMinimum,
  encBuyCover, encExtendCover, encReportRain, encClaimPayout, decodePool, decodePolicy, decodeRain,
} from './encode.js';

const programId = new PublicKey(PROGRAM_ID);
const RPC = (typeof process !== 'undefined' && process.env && process.env.SOLANA_RPC_URL) || 'https://api.devnet.solana.com';
const conn = new Connection(RPC, 'confirmed');

const poolPda = () => PublicKey.findProgramAddressSync([new TextEncoder().encode('pool')], programId)[0];
const policyPda = (owner) =>
  PublicKey.findProgramAddressSync([new TextEncoder().encode('policy'), owner.toBytes()], programId)[0];
const rainPda = (zoneId, day) =>
  PublicKey.findProgramAddressSync([new TextEncoder().encode('rain'), Uint8Array.of(zoneId), dayBytes(day)], programId)[0];

const keypair = (secret) => Keypair.fromSecretKey(Uint8Array.from(secret));
const meta = (pubkey, isSigner, isWritable) => ({ pubkey, isSigner, isWritable });

export function newWallet() {
  const kp = Keypair.generate();
  return { address: kp.publicKey.toBase58(), secret: Array.from(kp.secretKey) };
}
export function addressFromSecret(secret) { return keypair(secret).publicKey.toBase58(); }
export const explorer = (sig) => 'https://explorer.solana.com/tx/' + sig + '?cluster=devnet';

export async function airdrop(address, sol) {
  const sig = await conn.requestAirdrop(new PublicKey(address), Math.round(sol * 1e9));
  const latest = await conn.getLatestBlockhash('confirmed');
  await conn.confirmTransaction({ signature: sig, ...latest }, 'confirmed');
  return sig;
}

// Everything the screens need, in one call.
export async function readState(address) {
  const owner = new PublicKey(address);
  const [balance, infos] = await Promise.all([
    conn.getBalance(owner, 'confirmed'),
    conn.getMultipleAccountsInfo([poolPda(), policyPda(owner)], 'confirmed'),
  ]);
  const [poolInfo, policyInfo] = infos;
  const pool = poolInfo ? decodePool(poolInfo.data) : null;
  const policy = policyInfo ? decodePolicy(policyInfo.data) : null;
  const poolSpendable = poolInfo ? Math.max(0, poolInfo.lamports - rentMinimum(POOL_ACCOUNT_SIZE)) : 0;
  return { balance, pool, policy, poolSpendable };
}

async function send(ixs, signer) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = signer.publicKey;
  const latest = await conn.getLatestBlockhash('confirmed');
  tx.recentBlockhash = latest.blockhash;
  tx.sign(signer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, ...latest }, 'confirmed');
  if (res.value.err) throw new Error('Transaction failed: ' + JSON.stringify(res.value.err));
  return sig;
}

// A member buys cover (first time) or adds weeks (cover already exists).
export async function buyCover(secret, zoneId, thresholdMm, weeks, alreadyHasCover) {
  const member = keypair(secret);
  const pool = poolPda(), policy = policyPda(member.publicKey);
  let ix;
  if (alreadyHasCover) {
    ix = new TransactionInstruction({
      programId, data: await encExtendCover(weeks),
      keys: [meta(pool, false, true), meta(policy, false, true), meta(member.publicKey, false, false),
        meta(member.publicKey, true, true), meta(SystemProgram.programId, false, false)],
    });
  } else {
    ix = new TransactionInstruction({
      programId, data: await encBuyCover(zoneId, thresholdMm, weeks),
      keys: [meta(pool, false, true), meta(policy, false, true), meta(member.publicKey, true, true),
        meta(SystemProgram.programId, false, false)],
    });
  }
  return send([ix], member);
}

// Admin records the rain reading. If the member qualifies, the payout is sent in the same transaction.
export async function adminRain(adminSecret, memberAddress, zoneId, mm, withPayout) {
  const admin = keypair(adminSecret);
  const member = new PublicKey(memberAddress);
  const day = Math.floor(Date.now() / 1000); // a new reading number every time
  const pool = poolPda(), policy = policyPda(member), rain = rainPda(zoneId, day);
  const ixs = [new TransactionInstruction({
    programId, data: await encReportRain(zoneId, day, mm),
    keys: [meta(pool, false, false), meta(rain, false, true), meta(admin.publicKey, true, true),
      meta(SystemProgram.programId, false, false)],
  })];
  if (withPayout) {
    ixs.push(new TransactionInstruction({
      programId, data: await encClaimPayout(zoneId, day),
      keys: [meta(pool, false, true), meta(policy, false, true), meta(rain, false, false),
        meta(member, false, true), meta(admin.publicKey, true, false)],
    }));
  }
  const sig = await send(ixs, admin);
  return { sig, day };
}

// Turn technical errors into plain sentences.
export function friendly(e) {
  const text = String((e && e.message) || e);
  const logs = (e && e.logs) ? e.logs.join(' ') : '';
  const m = (logs + ' ' + text).match(/Error Message: ([^.]+)\./);
  if (m) return m[1];
  if (/insufficient|0x1\b|custom program error: 0x1/.test(text)) return 'Not enough test money in the wallet.';
  if (/Failed to fetch|NetworkError|429|timeout/i.test(text)) return 'The test network is busy. Try again in a few seconds.';
  return 'Something went wrong. Try again.';
}

/* ---------- server-side helpers (used by the /api functions) ---------- */

export function isWallet(s) { try { new PublicKey(s); return typeof s === 'string' && s.length <= 44; } catch (e) { return false; } }

export async function adminBalance(adminSecret) { return conn.getBalance(keypair(adminSecret).publicKey, 'confirmed'); }

export async function sendSol(adminSecret, toAddress, lamports) {
  const admin = keypair(adminSecret);
  return send([SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: new PublicKey(toAddress), lamports })], admin);
}

// On-chain reading for a zone and day, or null if none was recorded.
export async function rainMm(zoneId, day) {
  const info = await conn.getAccountInfo(rainPda(zoneId, day), 'confirmed');
  return info ? decodeRain(info.data).mm : null;
}

export async function reportRainOnly(adminSecret, zoneId, day, mm) {
  const admin = keypair(adminSecret);
  const ix = new TransactionInstruction({
    programId, data: await encReportRain(zoneId, day, mm),
    keys: [meta(poolPda(), false, false), meta(rainPda(zoneId, day), false, true), meta(admin.publicKey, true, true),
      meta(SystemProgram.programId, false, false)],
  });
  return send([ix], admin);
}

export async function claimFor(adminSecret, memberAddress, zoneId, day) {
  const admin = keypair(adminSecret);
  const member = new PublicKey(memberAddress);
  const ix = new TransactionInstruction({
    programId, data: await encClaimPayout(zoneId, day),
    keys: [meta(poolPda(), false, true), meta(policyPda(member), false, true), meta(rainPda(zoneId, day), false, false),
      meta(member, false, true), meta(admin.publicKey, true, false)],
  });
  return send([ix], admin);
}

// Every policy saved by the program (a Policy account is 63 bytes).
export async function listPolicies() {
  const accts = await conn.getProgramAccounts(programId, { commitment: 'confirmed', filters: [{ dataSize: 63 }] });
  return accts.map((a) => ({ owner: new PublicKey(a.account.data.slice(8, 40)).toBase58(), ...decodePolicy(a.account.data) }));
}

// When the member's policy account was first created (unix seconds), or null if unknown.
export async function policyCreatedAt(memberAddress) {
  const sigs = await conn.getSignaturesForAddress(policyPda(new PublicKey(memberAddress)), { limit: 1000 }, 'confirmed');
  const oldest = sigs[sigs.length - 1];
  return oldest && oldest.blockTime ? oldest.blockTime : null;
}

// Latest rain readings from all areas (a RainReport account is 15 bytes), newest first.
export async function listReadings(limit) {
  const accts = await conn.getProgramAccounts(programId, { commitment: 'confirmed', filters: [{ dataSize: 15 }] });
  return accts.map((a) => decodeRain(a.account.data)).sort((a, b) => b.day - a.day).slice(0, limit || 20);
}