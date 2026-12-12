const { config, assertConfig } = require("./src/config");
const { getPool } = require("./src/db");
const app = require("./src/app");

async function start() {
  try {
    assertConfig();
    await getPool();
    console.log(`Connected to SQL Server database "${config.db.database}"`);
  } catch (err) {
    console.error("Failed to start PharmaSys:", err.message);
    process.exit(1);
  }
  app.listen(config.port, () => {
    console.log(`PharmaSys is running at http://localhost:${config.port}`);
  });
}

start();
