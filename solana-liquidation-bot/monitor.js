const { Connection, PublicKey } = require("@solana/web3.js");
const {
  LENDING_PROGRAMS,
  parseLiquidationFromLogs,
  enrichLiquidation,
  formatLiquidation,
} = require("./liquidation");

const RECONNECT_DELAY_MS = 5000;
const MAX_RECONNECT_ATTEMPTS = 10;
const ENRICH_CONCURRENCY = 3;

class LiquidationMonitor {
  constructor({ rpcUrl, wsUrl, onLiquidation, logger }) {
    this.rpcUrl = rpcUrl;
    this.wsUrl = wsUrl;
    this.onLiquidation = onLiquidation;
    this.logger = logger ?? console;
    this.connection = null;
    this.subscriptionIds = [];
    this.running = false;
    this.reconnectAttempts = 0;
    this.enrichQueue = [];
    this.enriching = 0;
    this.stats = {
      logsReceived: 0,
      liquidationsFound: 0,
      errors: 0,
      startedAt: null,
    };
  }

  _makeConnection() {
    return new Connection(this.rpcUrl, {
      wsEndpoint: this.wsUrl,
      commitment: "confirmed",
      confirmTransactionInitialTimeout: 60000,
    });
  }

  async start() {
    this.running = true;
    this.stats.startedAt = new Date().toISOString();
    this.logger.log(
      `[Monitor] Starting liquidation monitor at ${this.stats.startedAt}`
    );
    this.logger.log(
      `[Monitor] Watching ${Object.keys(LENDING_PROGRAMS).length} lending programs`
    );
    await this._connect();
  }

  async _connect() {
    if (!this.running) return;

    try {
      this.connection = this._makeConnection();
      this.reconnectAttempts = 0;
      await this._subscribe();
    } catch (err) {
      this.logger.error(`[Monitor] Connection error: ${err.message}`);
      await this._scheduleReconnect();
    }
  }

  async _subscribe() {
    this.subscriptionIds = [];

    for (const [address, name] of Object.entries(LENDING_PROGRAMS)) {
      const programId = new PublicKey(address);

      const subId = this.connection.onLogs(
        programId,
        async (logsResult, ctx) => {
          if (logsResult.err) return;
          await this._handleLogs(logsResult, name, address, ctx);
        },
        "confirmed"
      );

      this.subscriptionIds.push(subId);
      this.logger.log(
        `[Monitor] Subscribed to ${name} (${address.slice(0, 8)}...) — subId: ${subId}`
      );
    }

    this.logger.log(
      `[Monitor] Active subscriptions: ${this.subscriptionIds.length}`
    );
  }

  async _handleLogs(logsResult, programName, programAddress, ctx) {
    this.stats.logsReceived++;

    const { signature, logs } = logsResult;
    if (!logs || logs.length === 0) return;

    const parsed = parseLiquidationFromLogs(logs);
    if (!parsed) return;

    this.stats.liquidationsFound++;
    this.logger.log(
      `[Monitor] Liquidation candidate detected — tx: ${signature} | program: ${programName} | tokens: ${parsed.involvedTokens.join(", ")}`
    );

    this._enqueue(signature, parsed);
  }

  _enqueue(signature, parsed) {
    this.enrichQueue.push({ signature, parsed });
    this._drainQueue();
  }

  _drainQueue() {
    while (this.enriching < ENRICH_CONCURRENCY && this.enrichQueue.length > 0) {
      const job = this.enrichQueue.shift();
      this.enriching++;
      this._processJob(job).finally(() => {
        this.enriching--;
        this._drainQueue();
      });
    }
  }

  async _processJob({ signature, parsed }) {
    try {
      const event = await enrichLiquidation(this.connection, signature, parsed);
      const formatted = formatLiquidation(event);
      this.logger.log(formatted);

      if (typeof this.onLiquidation === "function") {
        await this.onLiquidation(event);
      }
    } catch (err) {
      this.stats.errors++;
      this.logger.error(
        `[Monitor] Failed to enrich tx ${signature}: ${err.message}`
      );
    }
  }

  async _scheduleReconnect() {
    if (!this.running) return;

    this.reconnectAttempts++;

    if (this.reconnectAttempts > MAX_RECONNECT_ATTEMPTS) {
      this.logger.error(
        `[Monitor] Max reconnect attempts (${MAX_RECONNECT_ATTEMPTS}) reached. Stopping.`
      );
      this.running = false;
      return;
    }

    const delay = RECONNECT_DELAY_MS * this.reconnectAttempts;
    this.logger.log(
      `[Monitor] Reconnecting in ${delay / 1000}s (attempt ${this.reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})...`
    );
    await new Promise((r) => setTimeout(r, delay));
    await this._connect();
  }

  async stop() {
    this.running = false;
    this.logger.log("[Monitor] Stopping...");

    if (this.connection) {
      for (const subId of this.subscriptionIds) {
        try {
          await this.connection.removeOnLogsListener(subId);
        } catch (_) {}
      }
    }

    this.subscriptionIds = [];
    this.logger.log("[Monitor] Stopped.");
  }

  getStats() {
    return { ...this.stats };
  }
}

module.exports = { LiquidationMonitor };
