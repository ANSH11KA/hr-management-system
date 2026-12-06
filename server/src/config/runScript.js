import mongoose from "mongoose";

import { connectDB } from "./db.js";

// How every script in src/scripts (and the seed) runs, so none can hang:
//   - connects with connectDB({ script: true }): no warm pool, timeouts
//     instead of waiting forever on a stalled socket
//   - runs main(); an error prints "<name> failed: <message>" and exit code 1
//   - disconnects (at most 5 seconds), prints "Done. Disconnected." and exits
//     with process.exitCode (0 unless something set it)
//   - timeoutMs: a backstop for the whole run. Past it the script says so
//     and exits 1. null for scripts that wait for you to type (no limit).
//
// Import it after config/dns.js and config/loadEnv.js, like the scripts do.

const DISCONNECT_MS = 5000;

export const finishScript = async () => {
  await Promise.race([
    mongoose.disconnect().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, DISCONNECT_MS).unref()),
  ]);
  console.log("Done. Disconnected.");
  // Exit on its own (output flushed); if anything still holds the process
  // open, force it after a second.
  setTimeout(() => process.exit(process.exitCode ?? 0), 1000).unref();
};

export const runScript = async (name, main, { timeoutMs = 30 * 60 * 1000, connect = true, onTimeout = "" } = {}) => {
  const watchdog =
    timeoutMs &&
    setTimeout(() => {
      console.error(`${name}: stopped after ${Math.round(timeoutMs / 1000)}s without finishing.${onTimeout ? ` ${onTimeout}` : ""}`);
      process.exit(1);
    }, timeoutMs);
  watchdog?.unref?.();

  try {
    if (connect) await connectDB({ script: true });
    await main();
  } catch (error) {
    console.error(`${name} failed: ${error?.message || error}`);
    process.exitCode = 1;
  } finally {
    if (watchdog) clearTimeout(watchdog);
    await finishScript();
  }
};
