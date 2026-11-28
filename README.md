<p align="center">
  <img src="app/public/logo.png" alt="Tend" width="260">
</p>

<h3 align="center">Rain-day income cover for people who work outdoors</h3>

<p align="center">
  Pay a little each week. Get paid automatically when it rains.<br>
  <a href="https://tend-gena.vercel.app"><b>Try the live demo</b></a> &middot; Solana devnet &middot; test money only
</p>

<p align="center">
  <img src="docs/screen-light.png" alt="Tend home screen in light mode" width="230">
  &nbsp;&nbsp;
  <img src="docs/screen-dark.png" alt="Tend payout screen in dark mode" width="230">
</p>

> **Tend is a working prototype on Solana devnet. It uses test money only and is not real insurance.**

## The problem

Market traders, bike and tuk-tuk riders, delivery riders and other outdoor workers lose a day's income when heavy rain keeps customers and traffic away. Traditional insurance asks for forms, agents and monthly premiums, so most of these workers have no cover at all.

Tend is for people working legally: stalls in official markets and licensed riders, not illegal street trading.

## How it works

1. **Join.** Pick your area. A test wallet is created for you.
2. **Choose a rain level.** 20, 35 or 50 mm in a day. Lower levels pay out more often and cost more per week.
3. **Pay weekly.** Cents each week, paid into one shared pool.
4. **Rain is recorded every morning.** The server reads yesterday's rainfall for each area and writes it to Solana.
5. **Payout.** If the recorded rain is at or above your level and your cover is active, a payout is sent from the pool. You also get a voice message (ElevenLabs).

Every reading and payout is a Solana transaction that anyone can open in the explorer.

| Rain level | Cost per week (demo) | Payout per rain day (demo) |
|---|---|---|
| 20 mm | $0.80 | $5.00 |
| 35 mm | $0.50 | $5.00 |
| 50 mm | $0.30 | $5.00 |

On devnet, 0.01 SOL is shown as $1. Amounts can also be shown in kwacha, shillings or naira using an approximate rate. The network itself always uses test SOL.

## What is in this repo

```
programs/tend/     Anchor program (Rust): pool, cover, rain readings, payouts
app/               Web app (Vite, plain JavaScript) and server functions
app/api/           Vercel functions: free test money, rain simulator, voice, daily rain job
app/src/chain.js   Solana calls (web3.js v1, hand-built instructions)
app/src/encode.js  Instruction encoding and account decoding (unit tested)
docs/              Screenshots and QR code
```

### The program

| Instruction | Who can call it | What it does |
|---|---|---|
| `init_pool(payout_lamports)` | admin, once | Creates the shared pool and sets the payout size |
| `fund_pool(amount)` | anyone | Adds money to the pool |
| `buy_cover(zone_id, threshold_mm, weeks)` | member | Creates cover and pays the first weeks into the pool |
| `extend_cover(weeks)` | member | Adds weeks to existing cover |
| `report_rain(zone_id, day, mm)` | admin only | Records one rain reading for an area and day |
| `claim_payout(zone_id, day)` | anyone | Pays the member if the rules are met |

`claim_payout` checks on-chain that the cover belongs to that area, has not expired, the recorded rain is at or above the member's level, and the member was not already paid for that day or later. Because anyone can trigger it, the app can pay members without them doing anything.

Accounts (PDAs): pool `["pool"]`, policy `["policy", member]`, rain reading `["rain", zone, day]`.

Program ID on devnet: `FR9zHCmJkHMCmHr4vGdfphimmSfxpoGCuHMjGJr8Cmbq`

## Honest limits

We would rather you hear these from us.

- **Test money, not insurance.** Devnet only. A real product would need a registered mutual fund or a licensed insurer.
- **Weather data is modelled.** Daily rainfall comes from Open-Meteo for the centre of each area. It can differ from the rain on a member's street (basis risk). Local rain stations are the next step.
- **The rain feed is trusted.** Only the admin wallet can write rain readings, and a server job does it. The program checks the rules, but not where the number came from.
- **Waiting period is enforced by the server.** The program does not store when cover started, so the daily job skips members who bought cover after the rain day began. The demo simulator pays immediately.
- **The demo simulator is for demos.** It is rate limited but not fraud-proof, and it is not part of a real product.
- **Wallet keys live in the browser.** Each user gets a wallet whose key is kept in local storage. That is fine for test money and not for real money.
- **No change-level instruction yet.** A member can buy and extend cover, but not change the rain level in place.
- **End-of-season bonus is not built.** The app mentions sharing leftover pool money back to members. The program has no instruction for that yet.
- **Translations need review.** The Nyanja voice wording is a sample and needs a native speaker to check it. ElevenLabs does not support Bemba or Zulu voices.
- **Free test money needs a funded admin wallet.** If it runs dry, the app falls back to the public Solana faucet.

## Run the app on your computer

You need Node.js 20 or newer.

```bash
cd app
npm install
npm run dev
```

This runs the screens. The server functions in `app/api` need Vercel's tooling:

```bash
npm install -g vercel
vercel dev
```

### Environment variables

Set these in Vercel (Settings, Environment Variables) or in `app/.env.local`. Never commit them.

| Name | Needed for | Notes |
|---|---|---|
| `ADMIN_SECRET_KEY` | Rain readings, simulator, free test money | JSON list of 64 numbers. This wallet must be the pool admin and hold some devnet SOL |
| `CRON_SECRET` | Daily rain job | Any long random text. Used to protect `/api/real-rain` |
| `ELEVENLABS_API_KEY` | Voice messages | Free ElevenLabs account is enough |
| `ELEVENLABS_VOICE_ID` | Optional | Falls back to the first stock voice on the account |
| `SOLANA_RPC_URL` | Optional | Defaults to the public devnet RPC |

The daily job is set up in `app/vercel.json` and runs every morning. You can run it by hand: `/api/real-rain?key=YOUR_CRON_SECRET`.

## Build and deploy your own copy of the program

**Easiest (what we used): Solana Playground**

1. Open <https://beta.solpg.io>, create an Anchor project, and paste `programs/tend/src/lib.rs` into `src/lib.rs`.
2. Build, then deploy to devnet.
3. Replace the ID in `declare_id!` and in `app/src/encode.js` with your new program ID.

**With the Anchor CLI**

```bash
anchor build
anchor keys sync        # makes declare_id! match your own program key
anchor build
anchor deploy --provider.cluster devnet
```

The build was checked in Solana Playground. The `Anchor.toml` and `Cargo.toml` files are provided for local builds, and the "Build program" workflow in the Actions tab can check that it compiles.

After deploying, call `init_pool(50000000)` from your admin wallet (0.05 SOL, shown as $5), then `fund_pool` to add money. Use that same admin wallet as `ADMIN_SECRET_KEY`.

## Built with

- [Solana](https://solana.com) and [Anchor](https://www.anchor-lang.com) (Rust)
- [@solana/web3.js](https://github.com/solana-labs/solana-web3.js) v1
- [ElevenLabs](https://elevenlabs.io) for voice alerts
- [Open-Meteo](https://open-meteo.com) for free rainfall data
- [Vercel](https://vercel.com) for hosting, functions and the daily job

## License

MIT. See [LICENSE](LICENSE).

Made by Gena.Inc.
