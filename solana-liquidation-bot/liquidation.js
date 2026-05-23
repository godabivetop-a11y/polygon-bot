const LENDING_PROGRAMS = [
  {
    name: "Solend",
    programId: "So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo",
  },
  {
    name: "MarginFi",
    programId: "MFv2hWf31Z9kbCa1snEPYctwafyhdvnV7FZnsebVacA",
  },
  {
    name: "Kamino",
    programId: "KLend2g3Ju9j4r6K7Xy6v7F7mP3xjP7nqYw8BzGQ2Qp",
  },
];

function parseLiquidationFromLogs(logs = []) {
  const joined = logs.join(" ").toLowerCase();

  const keywords = [
    "liquidate",
    "liquidation",
    "repay",
    "borrow",
  ];

  return keywords.some((k) => joined.includes(k));
}

async function enrichLiquidation(connection, signature) {
  try {
    const tx =
      await connection.getParsedTransaction(
        signature,
        {
          maxSupportedTransactionVersion: 0,
        }
      );

    if (!tx) return null;

    return {
      signature,
      slot: tx.slot,
      blockTime: tx.blockTime,
      fee: tx.meta?.fee || 0,
    };
  } catch (err) {
    console.error(
      "[Liquidation] enrich error:",
      err.message
    );

    return null;
  }
}

function formatLiquidation(data) {
  if (!data) return "Unknown liquidation";

  return `
Liquidation Found
Signature: ${data.signature}
Slot: ${data.slot}
Fee: ${data.fee}
Time: ${data.blockTime}
`;
}

module.exports = {
  LENDING_PROGRAMS,
  parseLiquidationFromLogs,
  enrichLiquidation,
  formatLiquidation,
};