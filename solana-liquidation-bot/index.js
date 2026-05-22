require("dotenv").config();

const { LiquidationMonitor } = require("./monitor");

function validateEnv() {
  const required = ["HELIUS_API_KEY"];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(`[Config] Missing required environment variables: ${missing.join(", ")}`);
    console.error(`[Config] Copy .env.example to .env and fill in your values.`);
    process.exit(1);
  }
}

function buildUrls() {
  const apiKey = process.env.HELIUS_API_KEY;
  const network = process.env.SOLANA_NETWORK ?? "mainnet-beta";

  const subdomain = network === "mainnet-beta" ? "mainnet" : network;

  const rpcUrl =
    process.env.HELIUS_RPC_URL ??
    `https://${subdomain}.helius-rpc.com/?api-key=${apiKey}`;

  const wsUrl =
    process.env.HELIUS_WS_URL ??
    `wss://${subdomain}.helius-rpc.com/?api-key=${apiKey}`;

  return { rpcUrl, wsUrl, network };
}

async function onLiquidation(event) {
  // Custom handler — extend this to post to Discord, Telegram, a database, etc.
  //
  // Example:
  //   await fetch(process.env.DISCORD_WEBHOOK_URL, {
  //     method: "POST",
  //     headers: { "Content-Type": "application/json" },
  //     body: JSON.stringify({ content: `Liquidation: ${event.signature}` }),
  //   });
}

async function main() {
  validateEnv();

  const { rpcUrl, wsUrl, network } = buildUrls();

  console.log(`[Config] Network  : ${network}`);
  console.log(`[Config] RPC URL  : ${rpcUrl.replace(/api-key=\S+/, "api-key=<hidden>")}`);
  console.log(`[Config] WS URL   : ${wsUrl.replace(/api-key=\S+/, "api-key=<hidden>")}`);

  const monitor = new LiquidationMonitor({
    rpcUrl,
    wsUrl,
    onLiquidation,
    logger: console,
  });

  process.on("SIGINT", async () => {
    console.log("\n[Main] Caught SIGINT — shutting down...");
    await monitor.stop();
    console.log("[Main] Final stats:", monitor.getStats());
    process.exit(0);
  });

  process.on("SIGTERM", async () => {
    console.log("[Main] Caught SIGTERM — shutting down...");
    await monitor.stop();
    process.exit(0);
  });

  process.on("unhandledRejection", (reason) => {
    console.error("[Main] Unhandled rejection:", reason);
  });

  const statsIntervalMs = parseInt(process.env.STATS_INTERVAL_MS ?? "60000", 10);
  setInterval(() => {
    const stats = monitor.getStats();
    console.log(
      `[Stats] logs received: ${stats.logsReceived} | liquidations found: ${stats.liquidationsFound} | errors: ${stats.errors} | uptime since: ${stats.startedAt}`
    );
  }, statsIntervalMs);

  await monitor.start();
}

main().catch((err) => {
  console.error("[Main] Fatal error:", err);
  process.exit(1);
});
