import { defineChain, stringToHex, hexToString, type Chain, type Hex } from "viem";
import { hardhat } from "viem/chains";
import { deployments, type Deployment } from "./deployment";

/**
 * Elysium — Kinetiq's Arbitrum Orbit L2 that settles to HyperEVM. Gas and stakes are in HYPE.
 * (Not the unrelated Vulcan Forged "Elysium" that viem ships under the same name.)
 * Must match contracts/config/chains.ts.
 */
export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" } },
});

/**
 * Which chain the site talks to. Defaults to Elysium mainnet (99901); set
 * NEXT_PUBLIC_CHAIN_ID=31337 for a local node.
 * Contract addresses come from lib/web3/deployment.ts, written by the deploy script.
 */
const chains: Record<number, Chain> = { 99901: elysium, 31337: hardhat };

export const targetChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 99901);
export const targetChain: Chain = chains[targetChainId] ?? elysium;
/** Symbol of the coin people stake and are paid in ("HYPE" on Elysium). */
export const COIN = targetChain.nativeCurrency.symbol;
export const deployment: Deployment | null = deployments[targetChainId] ?? null;
export const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL || targetChain.rpcUrls.default.http[0];
export const explorerUrl = targetChain.blockExplorers?.default.url ?? null;

export function txUrl(hash: string): string | null {
  return explorerUrl ? `${explorerUrl}/tx/${hash}` : null;
}

export function addressUrl(address: string): string | null {
  return explorerUrl ? `${explorerUrl}/address/${address}` : null;
}

/** On-chain market key: the market id as a left-aligned bytes32 (same as Solidity `bytes32("nvda")`). */
export function marketKey(id: string): Hex {
  return stringToHex(id, { size: 32 });
}

export function marketIdFromKey(key: Hex): string {
  return hexToString(key, { size: 32 });
}
