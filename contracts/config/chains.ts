import { defineChain, type Chain } from "viem";
import { hardhat } from "viem/chains";

/**
 * Elysium — Kinetiq's Arbitrum Orbit L2 that settles to HyperEVM. Gas is HYPE.
 * (Not the unrelated Vulcan Forged "Elysium", chains 1338/1339, which viem also
 * ships under that name — so it's defined here rather than imported.)
 * Docs: https://elysium.kinetiq.xyz/docs/connecting-to-elysium
 */
export const elysium = defineChain({
  id: 99901,
  name: "Elysium",
  nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.elysium.kinetiq.xyz"] } },
  blockExplorers: { default: { name: "Elysium Explorer", url: "https://elysium.kinetiq.xyz/explorer" } },
  // No multicall3 entry on purpose: its mainnet address isn't published yet, so reads go one by one.
});

// 31337 = a local `npx hardhat node`, for rehearsing the deploy, keeper and buyback.
export const chainsById: Record<number, Chain> = { 99901: elysium, 31337: hardhat };

export const DEFAULT_CHAIN_ID = 99901;

/** RPC override from env (an Alchemy URL is more reliable than the shared public RPC). */
export const rpcFromEnv = () => process.env.RPC_URL || process.env.ELYSIUM_RPC_URL || undefined;
