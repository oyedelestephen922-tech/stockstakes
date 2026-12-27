/**
 * $STAKES airdrops (StakesAirdrop, Merkle claims).
 *
 *   npm run airdrop -- players                         snapshot StakeInks players → airdrop/players.csv
 *   npm run airdrop -- holders [--min 1000]            snapshot $STAKES holders  → airdrop/holders.csv
 *   npm run airdrop -- build <name> --total 1000000 players.csv:40 holders.csv:60
 *                                                      split 1,000,000 $STAKES: 40% by players' stake,
 *                                                      60% by holders' balance → public/airdrop/<name>.json
 *   npm run airdrop -- build <name> exact.csv          use the amounts in the file as they are
 *   npm run airdrop -- set-token                       point the airdrop at STAKES_TOKEN_ADDRESS (once)
 *   npm run airdrop -- create <name> --days 30         fund + publish the campaign on-chain
 *   npm run airdrop -- status                          list campaigns
 *   npm run airdrop -- sweep <id> [to]                 after the deadline, reclaim what nobody claimed
 *
 * CSV files are `address,value` per line (a header line is fine). In weighted
 * mode the value is a weight (stake, balance…); in exact mode it is the
 * $STAKES amount in whole tokens (decimals allowed).
 *
 * Always left out: contracts (pools, the buyback, the airdrop itself), the dead
 * address, and the team's wallets (deployer/owner, keeper, guardian). Add any
 * other team, treasury or exchange wallets to contracts/airdrop/exclude.txt
 * (one address per line) before building.
 *
 * Env (contracts/.env): DEPLOYER_PRIVATE_KEY (owner; for set-token/create/sweep),
 * STAKES_TOKEN_ADDRESS, INK_RPC_URL, CHAIN_ID (default 57073).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  createPublicClient,
  createWalletClient,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseAbiItem,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { deployments } from "../../lib/web3/deployment.ts";
import { stakesAirdropAbi } from "../../lib/web3/abis.ts";
import { chainsById, DEFAULT_CHAIN_ID, rpcFromEnv } from "../config/chains.ts";

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // no .env
}

const DEAD = "0x000000000000000000000000000000000000dEaD";
const DECIMALS = 18;
const dataDir = new URL("../airdrop/", import.meta.url);
const publicDir = new URL("../../public/airdrop/", import.meta.url);
mkdirSync(dataDir, { recursive: true });

const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith("--") && !(i > 0 && all[i - 1].startsWith("--")));

const chainId = Number(process.env.CHAIN_ID || DEFAULT_CHAIN_ID);
const chain = chainsById[chainId];
if (!chain) throw new Error(`Unsupported CHAIN_ID ${chainId}`);
const d = deployments[chainId];
const transport = http(rpcFromEnv(), { retryCount: 5, retryDelay: 1500 });
const pub = createPublicClient({ chain, transport });

// Stop if the RPC belongs to a different chain (e.g. an old RPC_URL secret left over from Elysium).
if (cmd !== "build" && cmd !== undefined && cmd !== "help") {
  const rpcChainId = await pub.getChainId();
  if (rpcChainId !== chainId) {
    throw new Error(`The RPC is for chain ${rpcChainId}, but this runs on chain ${chainId} (${chain.name}). Fix RPC_URL / INK_RPC_URL.`);
  }
}
const erc20 = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
]);

function need<T>(v: T | undefined | null, msg: string): T {
  if (v === undefined || v === null || v === "") throw new Error(msg);
  return v;
}
const airdropAddress = () => {
  const a = d?.stakesAirdrop;
  if (!a || a === zeroAddress) throw new Error(`StakesAirdrop isn't deployed on chain ${chainId}. Run npm run deploy:contracts first.`);
  return a;
};
function owner() {
  const k = need(process.env.DEPLOYER_PRIVATE_KEY?.trim(), "DEPLOYER_PRIVATE_KEY is not set in contracts/.env.");
  return createWalletClient({ account: privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex), chain, transport });
}
async function confirm(hash: Hex, what: string) {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 180_000 });
  if (r.status !== "success") throw new Error(`${what} failed: ${hash}`);
  console.log(`✓ ${what} (${hash})`);
  return r;
}

/** eth_getLogs over a long range, in chunks that shrink when the RPC complains. */
async function getLogsChunked<T>(fetch: (from: bigint, to: bigint) => Promise<T[]>, from: bigint, to: bigint) {
  const out: T[] = [];
  let step = 50_000n;
  for (let start = from; start <= to; ) {
    const end = start + step - 1n > to ? to : start + step - 1n;
    try {
      out.push(...(await fetch(start, end)));
      start = end + 1n;
      process.stdout.write(`\r  scanned to block ${end} of ${to}`);
    } catch (err) {
      if (step <= 500n) throw err;
      step /= 4n;
    }
  }
  process.stdout.write("\n");
  return out;
}

async function isContract(a: Address) {
  const code = await pub.getCode({ address: a });
  return !!code && code !== "0x";
}

function readExcludes(): Set<string> {
  const f = new URL("exclude.txt", dataDir);
  const s = new Set<string>([DEAD.toLowerCase(), zeroAddress]);
  if (existsSync(f)) {
    for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
      const a = line.trim().split(/[,\s]/)[0];
      if (a && isAddress(a)) s.add(a.toLowerCase());
    }
  }
  // The team's own wallets (deployer/owner, keeper, guardian) never get airdrops.
  for (const f of [`${chainId}.json`, `local-${chainId}.json`]) {
    const u = new URL(`../deployments/${f}`, import.meta.url);
    if (!existsSync(u)) continue;
    const dep = JSON.parse(readFileSync(u, "utf8"));
    for (const k of ["deployer", "owner", "keeper", "guardian"]) if (dep[k] && isAddress(dep[k])) s.add(dep[k].toLowerCase());
  }
  for (const k of ["stakesRounds", "stakesOracle", "stakesBuyback", "stakesAirdrop"] as const) {
    const a = d?.[k as keyof typeof d] as string | undefined;
    if (a) s.add(a.toLowerCase());
  }
  return s;
}

function writeCsv(file: string, rows: [string, string][], header: string) {
  writeFileSync(new URL(file, dataDir), [header, ...rows.map((r) => r.join(","))].join("\n") + "\n");
  console.log(`✓ wrote contracts/airdrop/${file} (${rows.length} addresses)`);
}

function readCsv(file: string): Map<Address, string> {
  const url = existsSync(new URL(file, dataDir)) ? new URL(file, dataDir) : new URL(file, `file://${process.cwd()}/`);
  const m = new Map<Address, string>();
  for (const line of readFileSync(url, "utf8").split(/\r?\n/)) {
    const [a, v] = line.split(",").map((x) => x?.trim());
    if (!a || !isAddress(a) || !v) continue; // skips the header
    const key = getAddress(a);
    m.set(key, m.has(key) ? (Number(m.get(key)) + Number(v)).toString() : v);
  }
  return m;
}

// ------------------------------------------------------------------ players
async function snapshotPlayers() {
  if (!d) throw new Error(`StakeInks isn't deployed on chain ${chainId}.`);
  const event = parseAbiItem("event Entered(uint64 indexed round, bytes32 indexed market, address indexed player, uint256 stake, uint16 yesBps)");
  const from = BigInt(flag("from-block") ?? d.deployBlock ?? 0);
  const to = await pub.getBlockNumber();
  console.log(`Reading every stake on StakesRounds ${d.stakesRounds} (blocks ${from}–${to})…`);
  const logs = await getLogsChunked((a, b) => pub.getLogs({ address: d.stakesRounds, event, fromBlock: a, toBlock: b }), from, to);
  const totals = new Map<Address, bigint>();
  for (const l of logs) totals.set(l.args.player!, (totals.get(l.args.player!) ?? 0n) + l.args.stake!);
  const ex = readExcludes();
  const rows = [...totals]
    .filter(([a]) => !ex.has(a.toLowerCase()))
    .sort((x, y) => (y[1] > x[1] ? 1 : -1))
    .map(([a, v]) => [a, formatUnits(v, 18)] as [string, string]);
  console.log(`${logs.length} stakes from ${rows.length} players.`);
  writeCsv("players.csv", rows, "address,total_staked_eth");
}

// ------------------------------------------------------------------ holders
async function snapshotHolders() {
  const token = need(process.env.STAKES_TOKEN_ADDRESS?.trim(), "Set STAKES_TOKEN_ADDRESS in contracts/.env.") as Address;
  const min = parseUnits(flag("min") ?? "0", DECIMALS);
  const event = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
  const from = BigInt(need(flag("from-block"), "Pass --from-block <block $STAKES was created in> (see the token on the explorer)."));
  const to = await pub.getBlockNumber();
  console.log(`Reading every $STAKES transfer (blocks ${from}–${to})…`);
  const logs = await getLogsChunked((a, b) => pub.getLogs({ address: token, event, fromBlock: a, toBlock: b }), from, to);
  const bal = new Map<Address, bigint>();
  for (const l of logs) {
    const { from: f, to: t, value: v } = l.args as { from: Address; to: Address; value: bigint };
    if (f !== zeroAddress) bal.set(f, (bal.get(f) ?? 0n) - v);
    bal.set(t, (bal.get(t) ?? 0n) + v);
  }
  const ex = readExcludes();
  let candidates = [...bal].filter(([a, v]) => v > 0n && v >= min && !ex.has(a.toLowerCase()));
  // Pools, routers and other contracts don't get airdrops.
  const keep: [Address, bigint][] = [];
  for (const [a, v] of candidates) if (!(await isContract(a))) keep.push([a, v]);
  // Cross-check the reconstruction against live balances for the largest holders.
  for (const [a, v] of keep.slice(0, 5)) {
    const live = await pub.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [a] });
    if (live !== v) console.log(`  ! ${a}: logs say ${formatUnits(v, 18)}, chain says ${formatUnits(live, 18)} — check --from-block`);
  }
  candidates = keep.sort((x, y) => (y[1] > x[1] ? 1 : -1));
  writeCsv("holders.csv", candidates.map(([a, v]) => [a, formatUnits(v, DECIMALS)]), "address,balance");
}

// ------------------------------------------------------------------ build
function build() {
  const name = need(positional[0], "Usage: npm run airdrop -- build <name> [--total N] file.csv[:share] …");
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error("Use a simple name like season-1 (lowercase, digits, dashes).");
  const sources = positional.slice(1);
  if (!sources.length) throw new Error("Give at least one CSV file.");
  const ex = readExcludes();
  const amounts = new Map<Address, bigint>();
  const add = (a: Address, v: bigint) => {
    if (v > 0n && !ex.has(a.toLowerCase())) amounts.set(a, (amounts.get(a) ?? 0n) + v);
  };

  const totalFlag = flag("total");
  if (!totalFlag) {
    // exact mode
    for (const src of sources) for (const [a, v] of readCsv(src.split(":")[0])) add(a, parseUnits(v, DECIMALS));
  } else {
    const total = parseUnits(totalFlag, DECIMALS);
    const parts = sources.map((s) => {
      const [file, share] = s.split(":");
      return { file, share: Number(share ?? 100) };
    });
    const shareSum = parts.reduce((x, p) => x + p.share, 0);
    if (Math.abs(shareSum - 100) > 1e-9) throw new Error(`Shares must add up to 100 (got ${shareSum}).`);
    for (const p of parts) {
      const pot = (total * BigInt(Math.round(p.share * 100))) / 10_000n;
      const weights = [...readCsv(p.file)].map(([a, v]) => [a, parseUnits(v, 18)] as [Address, bigint]).filter(([a, w]) => w > 0n && !ex.has(a.toLowerCase()));
      const wsum = weights.reduce((x, [, w]) => x + w, 0n);
      if (wsum === 0n) throw new Error(`${p.file} has no weights.`);
      for (const [a, w] of weights) add(a, (pot * w) / wsum);
      console.log(`  ${p.file}: ${p.share}% = ${formatUnits(pot, DECIMALS)} $STAKES over ${weights.length} wallets`);
    }
  }

  const entries = [...amounts].sort((x, y) => (y[1] > x[1] ? 1 : -1));
  const values = entries.map(([a, v], i) => [i.toString(), a, v.toString()]);
  const tree = StandardMerkleTree.of(values, ["uint256", "address", "uint256"]);
  const total = entries.reduce((x, [, v]) => x + v, 0n);

  const claims: Record<string, { index: number; amount: string; proof: string[] }> = {};
  for (const [i, v] of tree.entries()) claims[(v[1] as string).toLowerCase()] = { index: Number(v[0]), amount: v[2] as string, proof: tree.getProof(i) };

  mkdirSync(publicDir, { recursive: true });
  const out = { name, chainId, root: tree.root, total: total.toString(), recipients: entries.length, campaignId: null as number | null, deadline: null as number | null, createdAt: new Date().toISOString(), claims };
  writeFileSync(new URL(`${name}.json`, publicDir), JSON.stringify(out));
  writeFileSync(new URL(`${name}.csv`, dataDir), ["address,amount", ...entries.map(([a, v]) => `${a},${formatUnits(v, DECIMALS)}`)].join("\n") + "\n");
  console.log(`
✓ ${name}: ${entries.length} wallets, ${formatUnits(total, DECIMALS)} $STAKES
  root   ${tree.root}
  list   contracts/airdrop/${name}.csv   ← check this before creating the campaign
  proofs public/airdrop/${name}.json     ← the site reads this to let people claim
Next: npm run airdrop -- create ${name} --days 30`);
}

// ------------------------------------------------------------------ on-chain
async function setToken() {
  const token = getAddress(need(process.env.STAKES_TOKEN_ADDRESS?.trim(), "Set STAKES_TOKEN_ADDRESS in contracts/.env."));
  const sym = await pub.readContract({ address: token, abi: erc20, functionName: "symbol" });
  const dec = await pub.readContract({ address: token, abi: erc20, functionName: "decimals" });
  if (dec !== DECIMALS) throw new Error(`${sym} has ${dec} decimals; these scripts assume 18.`);
  const w = owner();
  await confirm(await w.writeContract({ address: airdropAddress(), abi: stakesAirdropAbi, functionName: "setToken", args: [token] }), `airdrop token → ${sym} ${token} (permanent)`);
}

async function create() {
  const name = need(positional[0], "Usage: npm run airdrop -- create <name> --days 30");
  const file = new URL(`${name}.json`, publicDir);
  const j = JSON.parse(readFileSync(file, "utf8"));
  if (j.campaignId !== null) throw new Error(`${name} is already campaign #${j.campaignId}.`);
  const days = Number(flag("days") ?? 30);
  const deadline = BigInt(Math.floor(Date.now() / 1000) + Math.round(days * 86400));
  const address = airdropAddress();
  const token = getAddress(await pub.readContract({ address, abi: stakesAirdropAbi, functionName: "token" }));
  if (token === zeroAddress) throw new Error("Set the token first: npm run airdrop -- set-token");
  const w = owner();
  const total = BigInt(j.total);
  const bal = await pub.readContract({ address: token, abi: erc20, functionName: "balanceOf", args: [w.account.address] });
  if (bal < total) throw new Error(`The owner wallet holds ${formatUnits(bal, DECIMALS)} $STAKES; this campaign needs ${formatUnits(total, DECIMALS)}.`);
  const uri = `https://www.elystakes.lol/airdrop/${name}.json`;
  console.log(`Creating "${name}": ${j.recipients} wallets, ${formatUnits(total, DECIMALS)} $STAKES, claims open for ${days} days.`);
  await confirm(await w.writeContract({ address: token, abi: erc20, functionName: "approve", args: [address, total] }), "approve");
  const r = await confirm(
    await w.writeContract({ address, abi: stakesAirdropAbi, functionName: "createCampaign", args: [j.root, total, deadline, uri] }),
    "createCampaign",
  );
  const count = await pub.readContract({ address, abi: stakesAirdropAbi, functionName: "campaignCount", blockNumber: r.blockNumber });
  j.campaignId = Number(count) - 1;
  j.deadline = Number(deadline);
  writeFileSync(file, JSON.stringify(j));
  const idx = new URL("index.json", publicDir);
  const list = existsSync(idx) ? JSON.parse(readFileSync(idx, "utf8")) : [];
  list.push({ name, campaignId: j.campaignId, deadline: j.deadline, total: j.total, recipients: j.recipients });
  writeFileSync(idx, JSON.stringify(list, null, 2) + "\n");
  console.log(`
✓ Campaign #${j.campaignId} is live until ${new Date(Number(deadline) * 1000).toUTCString()}.
Publish it so people can claim on the site:
  git add public/airdrop
  git commit -m "Airdrop ${name}"
  git push`);
}

async function status() {
  const address = airdropAddress();
  const [token, count] = await Promise.all([
    pub.readContract({ address, abi: stakesAirdropAbi, functionName: "token" }),
    pub.readContract({ address, abi: stakesAirdropAbi, functionName: "campaignCount" }),
  ]);
  console.log(`StakesAirdrop ${address}\n  token ${token === zeroAddress ? "not set" : token}\n  campaigns ${count}`);
  for (let i = 0n; i < count; i++) {
    const c = await pub.readContract({ address, abi: stakesAirdropAbi, functionName: "campaign", args: [i] });
    console.log(`  #${i}  claimed ${formatUnits(c.claimed, DECIMALS)} / ${formatUnits(c.total, DECIMALS)}  until ${new Date(Number(c.deadline) * 1000).toUTCString()}${c.swept ? "  (swept)" : ""}`);
  }
}

async function sweep() {
  const id = BigInt(need(positional[0], "Usage: npm run airdrop -- sweep <campaignId> [to]"));
  const w = owner();
  const to = positional[1] ? getAddress(positional[1]) : w.account.address;
  await confirm(await w.writeContract({ address: airdropAddress(), abi: stakesAirdropAbi, functionName: "sweep", args: [id, to] }), `sweep #${id} → ${to}`);
}

const commands: Record<string, () => unknown> = { players: snapshotPlayers, holders: snapshotHolders, build, "set-token": setToken, create, status, sweep };
const run = commands[cmd ?? ""];
if (!run) {
  console.log(readFileSync(new URL(import.meta.url), "utf8").split("*/")[0]);
  process.exit(cmd ? 1 : 0);
}
await run();
