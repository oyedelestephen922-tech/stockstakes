/**
 * Verifies the deployed contracts on the explorer and checks they are wired correctly.
 * Needs no private key: it only reads the chain and uploads source code.
 *
 *   npx hardhat run --build-profile production scripts/verify.ts --network ink
 *
 * (Also run by the "Verify contracts" GitHub workflow.)
 */
import hre, { network } from "hardhat";
import { verifyContract } from "@nomicfoundation/hardhat-verify/verify";
import { readFileSync, writeFileSync } from "node:fs";
import { getAddress, type Address } from "viem";
import { boardMarkets } from "../config/markets.ts";

const { viem } = await network.connect();
const pub = await viem.getPublicClient();
const chainId = await pub.getChainId();
const file = new URL(`../deployments/${chainId}.json`, import.meta.url);
const fromJson = (t: string) =>
  JSON.parse(t, (_, x) => (x && typeof x === "object" && typeof x.$bigint === "string" ? BigInt(x.$bigint) : x));
const toJson = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? { $bigint: x.toString() } : x), 2);
const state = fromJson(readFileSync(file, "utf8"));
const names = ["StakesBuyback", "StakesAirdrop", "StakesOracle", "StakesRounds"] as const;
const addr = (n: (typeof names)[number]) => getAddress(state[n].address) as Address;

let problems = 0;
const check = (ok: boolean, what: string) => {
  console.log(`  ${ok ? "✓" : "✗"} ${what}`);
  if (!ok) problems++;
};

console.log(`Chain ${chainId}`);
console.log("1/2 On-chain checks");
for (const n of names) check(((await pub.getCode({ address: addr(n) })) ?? "0x").length > 2, `${n} has code at ${addr(n)}`);
const rounds = await viem.getContractAt("StakesRounds", addr("StakesRounds"));
const oracle = await viem.getContractAt("StakesOracle", addr("StakesOracle"));
const buyback = await viem.getContractAt("StakesBuyback", addr("StakesBuyback"));
const airdrop = await viem.getContractAt("StakesAirdrop", addr("StakesAirdrop"));
const same = (a: string, b: string) => getAddress(a) === getAddress(b);
check(same(await rounds.read.feeSink(), addr("StakesBuyback")), "Rounds fees go only to the Buyback");
check(same(await rounds.read.oracle(), addr("StakesOracle")), "Rounds reads prices from the Oracle");
check(same(await rounds.read.owner(), state.owner), `Rounds owner ${state.owner}`);
check(same(await oracle.read.owner(), state.owner), "Oracle owner");
check(same(await oracle.read.keeper(), state.keeper), `Oracle keeper ${state.keeper}`);
check(same(await oracle.read.guardian(), state.guardian), `Oracle guardian ${state.guardian}`);
check(same(await buyback.read.owner(), state.owner), "Buyback owner");
check(same(await buyback.read.operator(), state.keeper), "Buyback operator = keeper");
check(same(await airdrop.read.owner(), state.owner), "Airdrop owner");
check((await rounds.read.paused()) === false, "Rounds open for entries (not paused)");
let listedCount = 0;
for (const m of boardMarkets) if (await rounds.read.listed([m.key])) listedCount++;
check(listedCount === boardMarkets.length, `${listedCount}/${boardMarkets.length} markets listed`);

console.log("2/2 Explorer verification");
const providers = (process.env.VERIFY_PROVIDERS || "blockscout,sourcify").split(",") as ("blockscout" | "sourcify" | "etherscan")[];
for (const n of names) {
  const errors: string[] = [];
  for (const provider of providers) {
    try {
      await verifyContract(
        { address: addr(n), constructorArgs: state[n].constructorArgs, contract: `contracts/${n}.sol:${n}`, provider },
        hre,
      );
      state[n].verified = true;
      console.log(`  ✓ ${n} verified (${provider})`);
      break;
    } catch (err) {
      const msg = (err as Error).message;
      if (/already (been )?verified/i.test(msg)) {
        state[n].verified = true;
        console.log(`  ✓ ${n} already verified (${provider})`);
        break;
      }
      errors.push(`${provider}: ${msg.split("\n").slice(0, 2).join(" | ")}`);
    }
  }
  if (!state[n].verified) {
    problems++;
    console.log(`  ✗ ${n} not verified:\n      ${errors.join("\n      ")}`);
  }
}
writeFileSync(file, toJson(state) + "\n");
console.log(problems ? `\n${problems} problem(s).` : "\nAll good.");
process.exitCode = problems ? 1 : 0;
