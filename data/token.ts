import type { TokenInfo } from "@/lib/types";

/**
 * $STAKES token info.
 * `contractAddress` stays null until the token is deployed. The UI shows
 * "CA Coming Soon" wherever it is null — never put a placeholder address here.
 */
export const token: TokenInfo = {
  symbol: "$STAKES",
  name: "ElyStakes",
  contractAddress: null,
  chain: null,
  description: "$STAKES is the native token of ElyStakes. 100% of protocol fees buy it back and burn it.",
};

export const tokenPillars = [
  {
    title: "Ecosystem",
    body: "The native asset of ElyStakes, tied to the platform as it grows.",
  },
  {
    title: "Buyback & burn",
    body: "Every fee is spent buying $STAKES on-chain and sending it to the dead address. Fixed in the contracts.",
  },
  {
    title: "Transparency",
    body: "The official contract address is published here and on @StockStakes. Nowhere else.",
  },
] as const;
