const { PublicKey } = require("@solana/web3.js");

const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
const USDT_MINT = new PublicKey("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB");

const MONITORED_MINTS = {
  [USDC_MINT.toBase58()]: "USDC",
  [USDT_MINT.toBase58()]: "USDT",
};

const LENDING_PROGRAMS = {
  So1endDq2YkqhipRh3WViPa8hdiSpxWy6z3Z6tMCpAo: "Solend",
  MFv2hWf31Z9kbCa1snEPdcdriqRh7bFy61FmNHzqLUPw: "MarginFi",
  KLend2g3cZ51Tefefas99HR4LBkFVMd1BnxcLJrMNjFk: "Kamino",
};

const LIQUIDATION_LOG_KEYWORDS = [
  "liquidat",
  "Liquidat",
  "LIQUIDAT",
  "liquidation",
  "Liquidation",
];

function isLiquidationLog(log) {
  return LIQUIDATION_LOG_KEYWORDS.some((kw) => log.includes(kw));
}

function detectLendingProgram(logs) {
  for (const log of logs) {
    for (const [address, name] of Object.entries(LENDING_PROGRAMS)) {
      if (log.includes(address)) {
        return { address, name };
      }
    }
  }
  return null;
}

function parseLiquidationFromLogs(logs) {
  const hasLiquidation = logs.some(isLiquidationLog);
  if (!hasLiquidation) return null;

  const program = detectLendingProgram(logs);

  const mintMatches = [];
  for (const log of logs) {
    for (const [mint, symbol] of Object.entries(MONITORED_MINTS)) {
      if (log.includes(mint) && !mintMatches.includes(symbol)) {
        mintMatches.push(symbol);
      }
    }
  }

  if (mintMatches.length === 0) return null;

  return {
    involvedTokens: mintMatches,
    program: program ? program.name : "Unknown Program",
    programAddress: program ? program.address : null,
    raw: logs.filter(isLiquidationLog),
  };
}

async function enrichLiquidation(connection, signature, parsed) {
  try {
    const tx = await connection.getParsedTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });

    if (!tx) return { ...parsed, signature, enriched: false };

    const preBalances = tx.meta?.preTokenBalances ?? [];
    const postBalances = tx.meta?.postTokenBalances ?? [];

    const relevantAccounts = [];

    for (const post of postBalances) {
      const mint = post.mint;
      const symbol = MONITORED_MINTS[mint];
      if (!symbol) continue;

      const pre = preBalances.find(
        (b) => b.accountIndex === post.accountIndex && b.mint === mint
      );

      const preAmount = parseFloat(pre?.uiTokenAmount?.uiAmount ?? 0);
      const postAmount = parseFloat(post.uiTokenAmount?.uiAmount ?? 0);
      const delta = postAmount - preAmount;

      if (Math.abs(delta) > 0) {
        relevantAccounts.push({
          mint,
          symbol,
          owner: post.owner ?? "unknown",
          preAmount,
          postAmount,
          delta: delta.toFixed(6),
        });
      }
    }

    const blockTime = tx.blockTime
      ? new Date(tx.blockTime * 1000).toISOString()
      : null;
    const fee = tx.meta?.fee ?? null;

    return {
      ...parsed,
      signature,
      blockTime,
      fee,
      tokenDeltas: relevantAccounts,
      enriched: true,
    };
  } catch (err) {
    return { ...parsed, signature, enriched: false, enrichError: err.message };
  }
}

function formatLiquidation(event) {
  const lines = [
    `\n${"─".repeat(60)}`,
    `🔴 LIQUIDATION DETECTED`,
    `   Signature : ${event.signature}`,
    `   Protocol  : ${event.program}`,
    `   Tokens    : ${event.involvedTokens.join(", ")}`,
    `   Time      : ${event.blockTime ?? "unknown"}`,
    `   Fee (lamports): ${event.fee ?? "unknown"}`,
  ];

  if (event.tokenDeltas && event.tokenDeltas.length > 0) {
    lines.push(`   Token Movements:`);
    for (const td of event.tokenDeltas) {
      const dir = parseFloat(td.delta) >= 0 ? "+" : "";
      lines.push(
        `     ${td.symbol} (${td.mint.slice(0, 6)}...): ${dir}${td.delta}  [owner: ${td.owner.slice(0, 8)}...]`
      );
    }
  }

  if (event.raw && event.raw.length > 0) {
    lines.push(`   Log excerpt: ${event.raw[0].slice(0, 120)}`);
  }

  lines.push(`${"─".repeat(60)}`);
  return lines.join("\n");
}

module.exports = {
  USDC_MINT,
  USDT_MINT,
  MONITORED_MINTS,
  LENDING_PROGRAMS,
  parseLiquidationFromLogs,
  enrichLiquidation,
  formatLiquidation,
};
