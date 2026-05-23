const { Connection } = require("@solana/web3.js");

const {
  LENDING_PROGRAMS,
  parseLiquidationFromLogs,
  enrichLiquidation,
  formatLiquidation,
} = require("./liquidation");

const ENRICH_CONCURRENCY = 3;

class LiquidationMonitor {
  constructor({ rpcUrl, wsUrl, onLiquidation, logger }) {
    this.rpcUrl = rpcUrl;
    this.wsUrl = wsUrl;
    this.onLiquidation = onLiquidation;
    this.logger = logger ?? console;

    this.connection = null;
    this.subscriptionIds = [];

    this.enrichQueue = [];
    this.enriching = 0;

    this.stats = {
      logsReceived: 0,
      liquidationsFound: 0,
      errors: 0,
      startedAt: new Date().toISOString(),
    };
  }

  async start() {
    this.connection = new Connection(this.rpcUrl, {
      wsEndpoint: this.wsUrl,
      commitment: "confirmed",
    });

    this.logger.log(
      `[Monitor] Starting liquidation monitor at ${new Date().toISOString()}`
    );

    this.subscribePrograms();
  }

  async stop() {
    for (const id of this.subscriptionIds) {
      try {
        await this.connection.removeOnLogsListener(id);
      } catch (_) {}
    }

    this.subscriptionIds = [];
  }

  subscribePrograms() {
    this.logger.log(
      `[Monitor] Watching ${LENDING_PROGRAMS.length} lending programs`
    );

    for (const program of LENDING_PROGRAMS) {
      try {
        const subscriptionId = this.connection.onLogs(
          program.programId,
          async (logs, context) => {
            await this.handleLogs(program, logs, context);
          },
          "confirmed"
        );

        this.subscriptionIds.push(subscriptionId);

        this.logger.log(
          `[Monitor] Subscribed to ${program.name}`
        );
      } catch (err) {
        this.logger.error(
          `[Monitor] Failed subscribing to ${program.name}:`,
          err.message
        );
      }
    }
  }

  async handleLogs(program, logs, context) {
    try {
      this.stats.logsReceived++;

      const parsed = parseLiquidationFromLogs(
        program,
        logs.logs
      );

      if (!parsed) return;

      this.stats.liquidationsFound++;

      this.enrichQueue.push({
        program,
        parsed,
        signature: logs.signature,
        slot: context.slot,
      });

      this.processQueue();
    } catch (err) {
      this.stats.errors++;

      this.logger.error(
        "[Monitor] handleLogs error:",
        err.message
      );
    }
  }

  async processQueue() {
    if (this.enriching >= ENRICH_CONCURRENCY) return;

    const item = this.enrichQueue.shift();

    if (!item) return;

    this.enriching++;

    try {
      const enriched = await enrichLiquidation(
        this.connection,
        item.signature,
        item
      );

      this.logger.log(
        formatLiquidation(enriched)
      );

      if (this.onLiquidation) {
        await this.onLiquidation(enriched);
      }
    } catch (err) {
      this.stats.errors++;

      this.logger.error(
        "[Monitor] enrich error:",
        err.message
      );
    } finally {
      this.enriching--;

      if (this.enrichQueue.length > 0) {
        this.processQueue();
      }
    }
  }

  getStats() {
    return this.stats;
  }
}

module.exports = {
  LiquidationMonitor,
};