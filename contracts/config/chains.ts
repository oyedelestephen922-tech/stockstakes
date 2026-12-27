import type { Chain } from "viem";
import { hardhat, ink, inkSepolia } from "viem/chains";

/**
 * Ink — Kraken's OP Stack L2 on Ethereum. Gas and stakes are in ETH.
 * viem's built-in definitions: chain 57073 (mainnet) and 763373 (Ink Sepolia testnet),
 * public RPC https://rpc-gel.inkonchain.com, explorer https://explorer.inkonchain.com,
 * Multicall3 at 0xcA11bde05977b3631167028862bE2a173976CA11.
 * Docs: https://docs.inkonchain.com
 */
export { ink, inkSepolia };

// 31337 = a local `npx hardhat node`, for rehearsing the deploy, keeper and buyback.
export const chainsById: Record<number, Chain> = { 57073: ink, 763373: inkSepolia, 31337: hardhat };

export const DEFAULT_CHAIN_ID = 57073;

/** RPC override from env (an Alchemy URL is more reliable than the shared public RPC). */
export const rpcFromEnv = () => process.env.RPC_URL || process.env.INK_RPC_URL || undefined;
