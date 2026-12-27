# StakeInks contracts

Four contracts on **Ink** (Kraken's OP Stack L2, chain 57073, gas in ETH), plus the hourly price keeper and buyback runner.

| Contract | What it does |
|---|---|
| `StakesRounds` | Takes ETH stakes, splits each market's pool by stake × Brier score, pays claims and refunds. Fees can only ever go to `StakesBuyback` (fixed at deploy). |
| `StakesOracle` | Holds the hourly prices the keeper posts. Makes each wait 1 hour before it is final (the guardian can void it meanwhile), and voids any price not posted within 6 hours. Can check prices against Chainlink feeds; none are attached on Ink. |
| `StakesBuyback` | Receives 100% of protocol fees in ETH, buys $STAKES on a DEX and sends it to the dead address. ETH can only leave it by buying $STAKES — there is no withdraw. Until $STAKES and a DEX are set, fees simply wait here. |
| `StakesAirdrop` | Merkle airdrops of $STAKES to players and holders. Each campaign is a fixed recipient list, fully funded when created; people claim on the site's `/airdrop` page. After a campaign's deadline the owner can take back only that campaign's unclaimed part. |

The rules players see are on the site's `/rules` page (`data/legal.ts`) and match these contracts.

**Not audited.** The contracts have unit, fuzz and invariant tests (`npm test`, 71 passing), but no independent audit. Keep the stake cap low (`maxStakeEth` in `config/params.ts`, default 0.1 ETH) until they have run for a while.

---

## Deploy to Ink (Windows Command Prompt)

### 1. Make two NEW wallets

| Wallet | Role | Needs |
|---|---|---|
| **Deployer** | Deploys and **owns** the contracts (pause entries, change limits, set the buyback's $STAKES + DEX). Also the **guardian** (voids bad prices) unless you set another. | ETH on Ink for gas — about 0.01 ETH. |
| **Keeper** | Posts prices every hour and runs buybacks, from GitHub. Can do nothing else. | ~0.01 ETH on Ink, topped up now and then. |

Create both fresh (e.g. two new accounts in MetaMask or Rabby). The deploy script **refuses** any wallet already used on Elysium or Robinhood Chain (it checks `deployments/archive/`). Get ETH onto Ink with the bridge linked from inkonchain.com, or withdraw ETH from an exchange straight to the Ink network. Never share or paste a private key anywhere except the two places below.

### 2. Check the launch settings

Open `contracts\config\params.ts`. Defaults: fee 3% of profit (all of it to buyback & burn), stakes 0.001–0.1 ETH, entries close 1 minute before the hour, prices final after 1 hour, void if missing after 6 hours, at most 0.5 ETH per buyback with 3% slippage protection. The two price timings are fixed forever at deploy; the rest the owner can change later.

### 3. Install and test

```bat
cd C:\Users\HP\Downloads\dev\stockstakes
git checkout main
git pull
cd contracts
npm install
npm test
```

`npm test` should end with `71 passing`.

### 4. Put the new keys in a fresh .env

First keep a copy of your old Elysium `.env` (its deployer key still owns the Elysium contracts — don't lose it), then start from the template so no Elysium values are left behind:

```bat
copy .env .env.elysium-backup
copy /Y .env.example .env
notepad .env
```

(`.env.elysium-backup` is git-ignored like `.env`. Store it somewhere safe offline.)

Fill in and save:

```
DEPLOYER_PRIVATE_KEY=0x...the NEW deployer wallet's private key...
KEEPER_PRIVATE_KEY=0x...the NEW keeper wallet's private key...
INK_RPC_URL=https://ink-mainnet.g.alchemy.com/v2/...your key...
```

`INK_RPC_URL` is optional but recommended (Alchemy → your app → Networks → enable **Ink Mainnet** → copy the HTTPS URL). Leave `KEEPER_ADDRESS`, `OWNER_ADDRESS`, `GUARDIAN_ADDRESS`, `STAKES_TOKEN_ADDRESS` and `DEX_ROUTER_ADDRESS` empty. `.env` is git-ignored — it never leaves your PC.

Then check everything without sending anything:

```bat
npm run preflight
```

### 5. Deploy

```bat
cd ..
npm run deploy:contracts
```

It prints a summary (check the Deployer and Keeper are your **new** addresses and the chain is **Ink (chain 57073)**) and asks you to **type `DEPLOY`**. Then it:

1. deploys `StakesBuyback`, `StakesAirdrop`, `StakesOracle` and `StakesRounds` (with the buyback fixed as the fee destination)
2. lists all 107 markets
3. points the buyback (and airdrop) at $STAKES + a DEX, if you filled those in
4. verifies all four contracts on the Ink explorer (explorer.inkonchain.com)

**If it stops part-way** (network error, closed window), run `npm run deploy:contracts` again. It reads what is already on-chain and continues — it never deploys twice.

**If verification fails**, the contracts still work. Re-run the same command later, or verify by hand: the script saves `contracts\verify\<Contract>.json` and `.txt`. On https://explorer.inkonchain.com/contract-verification choose *Standard JSON input*, upload the `.json`, and copy the contract name, compiler and constructor arguments from the `.txt`.

It writes three files: `contracts\deployments\57073.json`, `lib\web3\deployment.ts`, `lib\web3\abis.ts`.

### 6. Set up the keeper on GitHub

On github.com → the `stockstakes` repo → **Settings → Secrets and variables → Actions**:

- **Repository secret** `KEEPER_PRIVATE_KEY` → **Update** it to the NEW keeper wallet's private key
- **New secret** `INK_RPC_URL` = your Alchemy Ink URL (optional; the old `RPC_URL` secret is for Elysium and is no longer used — delete it)
- If there is a **variable** `CHAIN_ID`, delete it (the default is now 57073)

Send the new keeper wallet about **0.01 ETH** on Ink.

### 7. Publish

```bat
git add contracts\deployments\57073.json lib\web3\deployment.ts lib\web3\abis.ts
git commit -m "Deploy StakeInks contracts to Ink"
git push
```

Vercel redeploys the site with staking switched on, and the hourly keeper starts posting on the next run.

### 8. Check the keeper

On GitHub → **Actions → Keeper → Run workflow** (leave "Dry run" unticked). In the log you should see `Keeper 0x… on Ink`, then `Posted hour …` lines, then a *Buyback & burn* step that says it is holding fees until $STAKES is set. After that it runs by itself every hour at about :04.

- Stocks only have prices when something traded just before the hour. Outside US trading times, stock rounds refund — that's expected.
- **ETH trades 24/7.** If a run says *"No ETH price for the latest hour"*, the price sources are failing — check the log.
- If a run says *"The RPC is for chain …"*, the `INK_RPC_URL` secret is not an Ink URL.
- GitHub emails you when a run fails.

---

## Turning on buyback & burn

Fees build up in `StakesBuyback` from day one. Once $STAKES has a liquid pool against WETH on an Ink DEX with a **Uniswap-V2-style router**:

1. In `contracts\.env` fill in `STAKES_TOKEN_ADDRESS` (the $STAKES contract on Ink) and `DEX_ROUTER_ADDRESS` (the DEX's router).
2. Run `npm run buyback -- setup` (signed by the deployer/owner). It checks that the token exists and the router can quote a $STAKES/WETH price before saving anything.
3. Watch one hourly run (or run `npm run buyback` yourself). You'll see `buyback & burn` and the total burned.
4. When you're sure the token and DEX are right, `npm run buyback -- lock` makes them permanent. **This cannot be undone.**

`npm run buyback -- status` shows the ETH waiting, total spent and total burned at any time. The site's $STAKES section shows the same numbers live.

---

## Airdrops

`StakesAirdrop` is deployed with the others in step 5.

**Once $STAKES is live:** put its address in `contracts\.env` as `STAKES_TOKEN_ADDRESS`, then:

```bat
npm run airdrop -- set-token
```

This is permanent: the airdrop can only ever pay out that token.

**Each airdrop (a "campaign"):**

1. **Snapshot who qualifies.**
   - Players: `npm run airdrop -- players`, which writes `contracts\airdrop\players.csv` (every wallet and how much ETH it has staked).
   - Holders: `npm run airdrop -- holders --from-block <block $STAKES was created> --min 1000`, which writes `holders.csv` (wallets holding at least 1,000 $STAKES).
   - Contracts (pools, the buyback), the dead address and your team wallets (deployer, keeper, guardian) are left out automatically. Put any other team, treasury or exchange wallets in `contracts\airdrop\exclude.txt`, one per line.
2. **Build the list.** For example, give out 1,000,000 $STAKES, 40% by stake to players and 60% by balance to holders:
   ```bat
   npm run airdrop -- build season-1 --total 1000000 players.csv:40 holders.csv:60
   ```
   Open `contracts\airdrop\season-1.csv` and check it. To set amounts by hand instead, make a CSV of `address,amount` and run `npm run airdrop -- build season-1 my-list.csv`.
3. **Fund and publish it.** The owner wallet must hold the $STAKES for the airdrop:
   ```bat
   npm run airdrop -- create season-1 --days 30
   ```
4. **Push** so people can claim on the site's /airdrop page:
   ```bat
   git add public\airdrop
   git commit -m "Airdrop season-1"
   git push
   ```

`npm run airdrop -- status` shows how much of each campaign has been claimed. After the deadline, `npm run airdrop -- sweep <id>` returns what nobody claimed.

---

## Running it day to day

Once verified, each contract has a **Write contract** tab on the explorer (connect the owner/guardian wallet).

| Task | Contract → function | Who |
|---|---|---|
| Stop new entries (claims keep working) | `StakesRounds.setPaused(true)` | owner |
| Change fee / stake limits | `StakesRounds.setParams(feeBps, entryCutoff, minStake, maxStake)` — stakes in wei | owner |
| Push fees to the buyback | `StakesRounds.sendFees()` (the keeper does this hourly) | anyone |
| Change the buyback size cap | `StakesBuyback.setMaxPerBuyback(wei)` | owner |
| Change who may run buybacks | `StakesBuyback.setOperator(address)` | owner |
| Void a bad price (within 1h of posting) | `StakesOracle.voidPrices(hour, [market keys])` | guardian |
| Change the keeper wallet | `StakesOracle.setKeeper(address)` (and `StakesBuyback.setOperator`) | owner |

A market key is the market id as bytes32, e.g. `nvda` → `0x6e76646100000000000000000000000000000000000000000000000000000000`. An hour is unix time ÷ 3600.

The owner can **never** move players' stakes, and can never send fees anywhere but the buyback.

---

## Earlier deployments

### Elysium (ElyStakes)

The ElyStakes contracts on Elysium (chain 99901) are recorded in `deployments/archive/elysium-99901.json`. The site and keeper no longer use them, so no new prices are posted there: any open Elysium round voids after 6 hours and refunds. Players can claim on the Elysium explorer with `StakesRounds.claim(round, marketKey)` at `0x971e56006ae899663b312767f19c9a37f99838ce`. Fees already in the Elysium `StakesBuyback` (`0x3ad43dddbd0ff64c87b63578a1cae4f3c250cdb1`) can only ever be used to buy $STAKES on Elysium — that contract has no withdraw.

### Robinhood Chain (StockStakes)

The earlier StockStakes contracts on Robinhood Chain are recorded in `deployments/archive/robinhood-4663.json`. The site no longer shows them. Players who still have unclaimed entries there can claim directly on the Robinhood Chain explorer (`StakesRounds.claim(round, marketKey)` at `0xb38724290beeafabab1aaa0611f87ae8ccf8b805`). Its accrued fees can still be withdrawn by its owner with `withdrawFees(to)`.

---

## Developer notes

```bat
npm test                 :: Solidity + keeper tests
npm run typecheck
npm run node             :: local Hardhat node (first window)
npm run deploy:local     :: rehearse the deploy against it (second window)
npm run export:site      :: rewrite lib\web3\deployment.ts and abis.ts
```

- `config/chains.ts` uses viem's built-in `ink` (57073) and `inkSepolia` (763373) definitions.
- `config/markets.ts` reads the market list from the site's `data/markets.ts` — one source of truth. To add markets after launch, add them there and re-run the deploy (it lists only the new ones).
- `config/chainlink.ts` is empty for Ink; add feed addresses there if you want Chainlink sanity checks.
- `keeper/` and `scripts/buyback.ts` are plain TypeScript run with Node 24; `DRY_RUN=1 node keeper/run.ts` fetches prices without sending.
