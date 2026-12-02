import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

// Load contracts/.env if present (Node ≥ 20.12). Hardhat's configVariable() reads process.env.
try {
  process.loadEnvFile(new URL("./.env", import.meta.url));
} catch {
  // no .env — fine for tests
}

// Elysium (Kinetiq's Arbitrum Orbit L2 on HyperEVM). Gas is HYPE.
// The public RPC is shared and rate-limited; for the deploy, an Alchemy URL in ELYSIUM_RPC_URL is more reliable.
const MAINNET_RPC = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
const MAINNET_EXPLORER = process.env.ELYSIUM_EXPLORER_URL || "https://elysium.kinetiq.xyz/explorer";
const MAINNET_VERIFY_API = process.env.ELYSIUM_VERIFY_API_URL || "https://elysium.kinetiq.xyz/api/verify";
const TESTNET_EXPLORER = "https://test-explorer.elysium.kinetiq.xyz";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: { version: "0.8.34", settings: { evmVersion: "cancun" } },
      production: {
        version: "0.8.34",
        settings: { evmVersion: "cancun", optimizer: { enabled: true, runs: 200 } },
      },
    },
  },
  test: {
    solidity: {
      fuzz: { runs: 512 },
      invariant: { runs: 128, depth: 60, failOnRevert: false },
    },
  },
  chainDescriptors: {
    99901: {
      name: "Elysium",
      chainType: "generic",
      blockExplorers: {
        blockscout: { name: "Elysium Explorer", url: MAINNET_EXPLORER, apiUrl: MAINNET_VERIFY_API },
      },
    },
    99801: {
      name: "Elysium Testnet",
      chainType: "generic",
      blockExplorers: {
        blockscout: { name: "Elysium Testnet Explorer", url: TESTNET_EXPLORER, apiUrl: `${TESTNET_EXPLORER}/api` },
      },
    },
  },
  networks: {
    // A node started with `npx hardhat node` — used to rehearse the full deploy locally.
    localhost: {
      type: "http",
      chainType: "generic",
      url: "http://127.0.0.1:8545",
    },
    elysium: {
      type: "http",
      chainType: "generic",
      url: MAINNET_RPC,
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
    elysiumTestnet: {
      type: "http",
      chainType: "generic",
      url: configVariable("ELYSIUM_TESTNET_RPC_URL"), // from the Elysium docs or your Alchemy dashboard
      accounts: [configVariable("DEPLOYER_PRIVATE_KEY")],
    },
  },
});
