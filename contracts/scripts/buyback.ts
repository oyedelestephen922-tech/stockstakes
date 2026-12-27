/**
 * Buyback & burn for $STAKES.
 *
 *   npm run buyback                 push fees from StakesRounds, then buy $STAKES and burn it
 *   npm run buyback -- status       show balances and settings, send nothing
 *   npm run buyback -- setup        point the buyback at STAKES_TOKEN_ADDRESS + DEX_ROUTER_ADDRESS (owner key)
 *   npm run buyback -- lock         make token + router permanent (owner key, cannot be undone)
 *
 * Runs hourly from GitHub after the keeper, signed by the keeper key (the
 * buyback's operator). Until $STAKES and a DEX are set it only pushes fees and
 * exits quietly. Each buyback spends at most maxPerBuyback and refuses a price
 * worse than params.buybackSlippageBps below the router's own quote.
 *
 * Env: KEEPER_PRIVATE_KEY (run) or DEPLOYER_PRIVATE_KEY (setup / lock),
 *      RPC_URL / INK_RPC_URL, CHAIN_ID (default 57073).
 */
import { createPublicClient, createWalletClient, formatEther, getAddress, http, isAddress, parseAbi, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deployments } from "../../lib/web3/deployment.ts";
import { stakesBuybackAbi, stakesRoundsAbi } from "../../lib/web3/abis.ts";
import { chainsById, DEFAULT_CHAIN_ID, rpcFromEnv } from "../config/chains.ts";
import { params } from "../config/params.ts";

try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // no .env — fine on GitHub
}

const cmd = process.argv[2] ?? "run";
const chainId = Number(process.env.CHAIN_ID || DEFAULT_CHAIN_ID);
const chain = chainsById[chainId];
if (!chain) throw new Error(`Unsupported CHAIN_ID ${chainId}`);
const d = deployments[chainId];
if (!d || !d.stakesBuyback || d.stakesBuyback === zeroAddress) {
  console.log(`StakeInks isn't deployed on chain ${chainId} yet. Nothing to do.`);
  process.exit(0);
}

const transport = http(rpcFromEnv(), { retryCount: 5, retryDelay: 1500 });
const pub = createPublicClient({ chain, transport });

// Stop if the RPC belongs to a different chain (e.g. an old RPC_URL secret left over from Elysium).
{
  const rpcChainId = await pub.getChainId();
  if (rpcChainId !== chainId) {
    throw new Error(`The RPC is for chain ${rpcChainId}, but this runs on chain ${chainId} (${chain.name}). Fix RPC_URL / INK_RPC_URL.`);
  }
}
const routerAbi = parseAbi([
  "function WETH() view returns (address)",
  "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)",
]);
const erc20Abi = parseAbi(["function symbol() view returns (string)", "function balanceOf(address) view returns (uint256)"]);
const buyback = d.stakesBuyback;
const eth = (wei: bigint) => `${formatEther(wei)} ETH`;

function walletFrom(envName: string) {
  const k = process.env[envName]?.trim();
  if (!k) throw new Error(`${envName} is not set.`);
  const account = privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex);
  return createWalletClient({ account, chain, transport });
}

async function read() {
  const [token, router, balance, maxPer, locked, spent, burned, operator, owner, accrued] = await Promise.all([
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "token" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "router" }),
    pub.getBalance({ address: buyback }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "maxPerBuyback" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "configLocked" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "totalSpent" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "totalBurned" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "operator" }),
    pub.readContract({ address: buyback, abi: stakesBuybackAbi, functionName: "owner" }),
    pub.readContract({ address: d.stakesRounds, abi: stakesRoundsAbi, functionName: "feesAccrued" }),
  ]);
  return { token: getAddress(token), router: getAddress(router), balance, maxPer, locked, spent, burned, operator, owner, accrued };
}

async function confirm(hash: Hex, what: string) {
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== "success") throw new Error(`${what} failed: ${hash}`);
  console.log(`✓ ${what} (${hash})`);
}

const s = await read();
console.log(`StakesBuyback ${buyback} on ${chain.name}
  balance       ${eth(s.balance)}   (+ ${eth(s.accrued)} waiting in StakesRounds)
  $STAKES       ${s.token === zeroAddress ? "not set" : s.token}
  DEX router    ${s.router === zeroAddress ? "not set" : s.router}${s.locked ? "   (locked)" : ""}
  per buyback   up to ${eth(s.maxPer)}
  so far        spent ${eth(s.spent)}, burned ${formatEther(s.burned)} $STAKES
  owner ${s.owner}, operator ${s.operator}
`);

if (cmd === "status") process.exit(0);

if (cmd === "setup" || cmd === "lock") {
  const w = walletFrom("DEPLOYER_PRIVATE_KEY");
  if (getAddress(w.account.address) !== getAddress(s.owner)) throw new Error(`DEPLOYER_PRIVATE_KEY is not the owner (${s.owner}).`);
  if (cmd === "setup") {
    const tok = process.env.STAKES_TOKEN_ADDRESS?.trim();
    const rtr = process.env.DEX_ROUTER_ADDRESS?.trim();
    if (!tok || !isAddress(tok) || !rtr || !isAddress(rtr)) {
      throw new Error("Set STAKES_TOKEN_ADDRESS and DEX_ROUTER_ADDRESS in contracts/.env first.");
    }
    // Sanity-check both before pointing real fees at them.
    const sym = await pub.readContract({ address: tok as Address, abi: erc20Abi, functionName: "symbol" });
    const weth = await pub.readContract({ address: rtr as Address, abi: routerAbi, functionName: "WETH" });
    await pub
      .readContract({ address: rtr as Address, abi: routerAbi, functionName: "getAmountsOut", args: [10n ** 15n, [weth, tok as Address]] })
      .catch(() => {
        throw new Error(`The router has no ${sym} / WETH pool to quote from. Is liquidity live on this DEX?`);
      });
    console.log(`Token ${tok} is ${sym}; router ${rtr} quotes it against ${weth}.`);
    if (getAddress(tok) !== s.token) await confirm(await w.writeContract({ address: buyback, abi: stakesBuybackAbi, functionName: "setToken", args: [getAddress(tok)] }), "setToken");
    if (getAddress(rtr) !== s.router) await confirm(await w.writeContract({ address: buyback, abi: stakesBuybackAbi, functionName: "setRouter", args: [getAddress(rtr)] }), "setRouter");
    console.log("Done. Buybacks start on the next hourly run. When you're sure, `npm run buyback -- lock` makes this permanent.");
  } else {
    await confirm(await w.writeContract({ address: buyback, abi: stakesBuybackAbi, functionName: "lockConfig" }), "lockConfig");
  }
  process.exit(0);
}

// ------------------------------------------------------------------ run
const w = walletFrom(process.env.KEEPER_PRIVATE_KEY ? "KEEPER_PRIVATE_KEY" : "DEPLOYER_PRIVATE_KEY");

// 1. Push accrued fees to the buyback (anyone may; the destination is fixed on-chain).
if (s.accrued > 0n) {
  await confirm(await w.writeContract({ address: d.stakesRounds, abi: stakesRoundsAbi, functionName: "sendFees" }), `sent ${eth(s.accrued)} of fees to the buyback`);
}

// 2. Buy and burn, if configured.
if (s.token === zeroAddress || s.router === zeroAddress) {
  console.log("Buyback not configured yet ($STAKES or DEX router unset) — fees are held until it is.");
  process.exit(0);
}
const balance = await pub.getBalance({ address: buyback });
const amountIn = balance < s.maxPer ? balance : s.maxPer;
if (amountIn < 10n ** 15n) {
  console.log("Less than 0.001 ETH to spend — skipping this run.");
  process.exit(0);
}
const weth = await pub.readContract({ address: s.router, abi: routerAbi, functionName: "WETH" });
const amounts = await pub.readContract({ address: s.router, abi: routerAbi, functionName: "getAmountsOut", args: [amountIn, [weth, s.token]] });
const quote = amounts[amounts.length - 1];
const minOut = (quote * BigInt(10_000 - params.buybackSlippageBps)) / 10_000n;
console.log(`Buying with ${eth(amountIn)}: quote ${formatEther(quote)} $STAKES, accepting no less than ${formatEther(minOut)}.`);
await confirm(
  await w.writeContract({ address: buyback, abi: stakesBuybackAbi, functionName: "buybackAndBurn", args: [amountIn, minOut] }),
  "buyback & burn",
);
const after = await read();
console.log(`Total burned so far: ${formatEther(after.burned)} $STAKES`);
