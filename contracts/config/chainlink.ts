/**
 * Chainlink price feeds used by StakesOracle to sanity-check the keeper's prices,
 * keyed by chain ID, then by market symbol.
 *
 * None are attached on Ink (57073) for now, so the oracle relies on its challenge
 * window (the guardian can void a bad price). Add addresses here if you want feed
 * checks; the deploy script checks each one on-chain (code + description) before using it.
 */
export const chainlinkFeeds: Record<number, Record<string, `0x${string}`>> = {
  57073: {},
};
