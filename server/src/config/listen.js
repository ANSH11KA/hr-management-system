import { logger } from "../shared/utils/logger.js";

// The callback for app.listen. Express 5 calls it with the error when the
// server can't listen (e.g. EADDRINUSE: another API already on the port);
// then the API says so and exits instead of logging "API running" while
// nothing listens. Tested in test/listen.test.js.
export const listenCallback = (port, { log = logger, exit = (code) => process.exit(code) } = {}) => (error) => {
  if (error) {
    const message = error.code === "EADDRINUSE"
      ? `Port ${port} is already in use; is another API running? Stopping.`
      : "The API couldn't start listening. Stopping.";
    log.error(message, { port, error });
    exit(1);
    return;
  }
  log.info("API running", { port, logLevel: log.level() });
};
