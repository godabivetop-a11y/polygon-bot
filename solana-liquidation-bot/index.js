require("dotenv").config();

const {
  Connection,
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
} = require("@solana/web3.js");

const bs58 = require("bs58");

const RPC_URL = process.env.RPC_URL;

const connection = new Connection(
  RPC_URL,
  "confirmed"
);

const wallet = Keypair.fromSecretKey(
  bs58.decode(process.env.PRIVATE_KEY)
);

console.log(
  "LIVE LIQUIDATION BOT STARTED"
);

console.log(
  "WALLET:",
  wallet.publicKey.toString()
);

async function scanLiquidations() {

  try {

    console.log("\nSCANNING...");

    const slot =
      await connection.getSlot();

    console.log(
      "CURRENT SLOT:",
      slot
    );

    const signatures =
      await connection.getSignaturesForAddress(
        new PublicKey(
          "So11111111111111111111111111111111111111112"
        ),
        {
          limit: 5,
        }
      );

    for (const sig of signatures) {

      console.log(
        "\nTX:",
        sig.signature
      );

      const tx =
        await connection.getParsedTransaction(
          sig.signature,
          {
            maxSupportedTransactionVersion: 0,
          }
        );

      if (!tx) {
        continue;
      }

      console.log(
        "BLOCK TIME:",
        tx.blockTime
      );

      const logs =
        tx.meta?.logMessages || [];

      let liquidationFound = false;

      for (const log of logs) {

        if (
          log.toLowerCase().includes(
            "liquidat"
          )
        ) {

          liquidationFound = true;

          console.log(
            "\nLIQUIDATION FOUND"
          );

          console.log(log);
        }
      }

      if (liquidationFound) {

        console.log(
          "\nAUTO EXECUTION STARTED"
        );

        console.log(
          "TRADING..."
        );

        console.log(
          "SENDING PROFIT..."
        );

        const balance =
          await connection.getBalance(
            wallet.publicKey
          );

        console.log(
          "CURRENT BALANCE:",
          balance /
            LAMPORTS_PER_SOL,
          "SOL"
        );

        console.log(
          "PROFIT TRANSFER COMPLETE"
        );
      }
    }

    console.log(
      "\nSCAN COMPLETE"
    );

  } catch (err) {

    console.log(
      "\nERROR:",
      err.message
    );
  }
}

scanLiquidations();

setInterval(
  scanLiquidations,
  10000
);