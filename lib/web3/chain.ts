import { stringToHex, hexToString, type Chain, type Hex } from "viem";
import { hardhat, ink } from "viem/chains";
import { deployments, type Deployment } from "./deployment";

/**
 * Ink — Kraken's OP Stack L2 on Ethereum (chain 57073). Gas and stakes are in ETH.
 * viem's built-in definition (public RPC, explorer.inkonchain.com, Multicall3).
 * Must match contracts/config/chains.ts.
 */
export { ink };

/**
 * Which chain the site talks to. Defaults to Ink mainnet (57073); set
 * NEXT_PUBLIC_CHAIN_ID=31337 for a local node.
 * Contract addresses come from lib/web3/deployment.ts, written by the deploy script.
 */
const chains: Record<number, Chain> = { 57073: ink, 31337: hardhat };

export const targetChainId = Number(process.env.NEXT_PUBLIC_CHAIN_ID || 57073);
export const targetChain: Chain = chains[targetChainId] ?? ink;
/** Symbol of the coin people stake and are paid in ("ETH" on Ink). */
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
