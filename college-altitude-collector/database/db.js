const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const DB_CONFIG = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'college_altitude',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  dateStrings: true
};

const pool = mysql.createPool(DB_CONFIG);

/**
 * Ensures the college_altitude database, altitude_readings table,
 * and 3-sample-per-slot schema exist.
 */
async function initializeDatabase() {
  const { database, ...serverConfig } = DB_CONFIG;
  const connection = await mysql.createConnection(serverConfig);

  try {
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
    await connection.query(`USE \`${database}\``);

    const schemaPath = path.join(__dirname, 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');

    const createTableMatch = schemaSql.match(/CREATE TABLE IF NOT EXISTS[\s\S]*?;/i);
    if (createTableMatch) {
      await connection.query(createTableMatch[0]);
    }

    // Migrate existing table if sample_number column or new unique index is missing
    const [colRows] = await connection.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'altitude_readings' AND COLUMN_NAME = 'sample_number'`,
      [database]
    );
    if (colRows.length === 0) {
      await connection.query(
        `ALTER TABLE altitude_readings ADD COLUMN sample_number TINYINT NOT NULL DEFAULT 1 AFTER position`
      );
    }

    const [oldIdxRows] = await connection.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'altitude_readings' AND INDEX_NAME = 'uq_daily_reading'`,
      [database]
    );
    if (oldIdxRows.length > 0) {
      await connection.query(`ALTER TABLE altitude_readings DROP INDEX uq_daily_reading`);
    }

    const [newIdxRows] = await connection.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'altitude_readings' AND INDEX_NAME = 'uq_daily_reading_sample'`,
      [database]
    );
    if (newIdxRows.length === 0) {
      await connection.query(
        `ALTER TABLE altitude_readings ADD UNIQUE KEY uq_daily_reading_sample (collection_date, session, floor, position, sample_number)`
      );
    }
  } finally {
    await connection.end();
  }
}

module.exports = {
  pool,
  initializeDatabase
};
