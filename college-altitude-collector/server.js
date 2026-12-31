const express = require('express');
const path = require('path');
require('dotenv').config();

const { pool, initializeDatabase } = require('./database/db');
const excelService = require('./services/excelService');

const app = express();
const PORT = Number(process.env.PORT) || 5013;

const VALID_FLOORS = [
  'Ground Floor',
  'First Floor',
  'Second Floor',
  'Third Floor',
  'Fourth Floor'
];
const VALID_POSITIONS = ['Position 1', 'Position 2'];
const VALID_SESSIONS = ['Morning', 'Afternoon', 'Evening'];

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const TIME_REGEX = /^\d{2}:\d{2}(:\d{2})?$/;

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function normalizeTime(timeStr) {
  if (/^\d{2}:\d{2}$/.test(timeStr)) {
    return `${timeStr}:00`;
  }
  return timeStr;
}

function validateReadingPayload(body) {
  const errors = [];

  if (!body || typeof body !== 'object') {
    return { valid: false, errors: ['Invalid request payload.'] };
  }

  const {
    collection_date,
    collection_time,
    session,
    floor,
    position,
    altitude
  } = body;

  if (!collection_date || !DATE_REGEX.test(String(collection_date))) {
    errors.push('Valid collection_date (YYYY-MM-DD) is required.');
  }

  if (!collection_time || !TIME_REGEX.test(String(collection_time))) {
    errors.push('Valid collection_time (HH:MM:SS) is required.');
  }

  if (!VALID_SESSIONS.includes(session)) {
    errors.push(`Invalid session. Must be one of: ${VALID_SESSIONS.join(', ')}.`);
  }

  if (!VALID_FLOORS.includes(floor)) {
    errors.push(`Invalid floor. Must be one of: ${VALID_FLOORS.join(', ')}.`);
  }

  if (!VALID_POSITIONS.includes(position)) {
    errors.push(`Invalid position. Must be one of: ${VALID_POSITIONS.join(', ')}.`);
  }

  if (altitude === null || altitude === undefined || altitude === '') {
    errors.push('Altitude reading is required and cannot be null.');
  } else {
    const parsedAlt = Number(altitude);
    if (!Number.isFinite(parsedAlt)) {
      errors.push('Altitude must be a valid finite number.');
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    data: {
      collection_date: String(collection_date),
      collection_time: normalizeTime(String(collection_time)),
      session,
      floor,
      position,
      altitude: Number(Number(altitude).toFixed(3))
    }
  };
}

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    res.status(503).json({
      status: 'error',
      database: 'disconnected',
      message: err.message
    });
  }
});

// Dashboard summary for a given date (defaults to today)
app.get('/api/dashboard', async (req, res) => {
  const targetDate = req.query.date || getTodayDateString();
  if (!DATE_REGEX.test(targetDate)) {
    return res.status(400).json({ error: 'Invalid date format. Use YYYY-MM-DD.' });
  }

  try {
    const [sessionRows] = await pool.query(
      `SELECT session, COUNT(*) AS count
       FROM altitude_readings
       WHERE collection_date = ?
       GROUP BY session`,
      [targetDate]
    );

    const [slotRows] = await pool.query(
      `SELECT session, floor, position, COUNT(*) AS count, ROUND(AVG(altitude), 3) AS avgAltitude
       FROM altitude_readings
       WHERE collection_date = ?
       GROUP BY session, floor, position`,
      [targetDate]
    );

    const [pendingRows] = await pool.query(
      `SELECT COUNT(*) AS pendingCount
       FROM altitude_readings
       WHERE excel_synced = 0`
    );

    const sessions = {
      Morning: { collected: 0, expected: 30 },
      Afternoon: { collected: 0, expected: 30 },
      Evening: { collected: 0, expected: 30 }
    };

    let collectedTotal = 0;
    for (const row of sessionRows) {
      if (sessions[row.session]) {
        sessions[row.session].collected = Number(row.count);
        collectedTotal += Number(row.count);
      }
    }

    const expectedTotal = 90;
    const remaining = Math.max(0, expectedTotal - collectedTotal);
    const completionPercentage = Math.round((collectedTotal / expectedTotal) * 100);

    res.json({
      date: targetDate,
      expectedTotal,
      collectedTotal,
      remaining,
      completionPercentage,
      sessions,
      slotSummaries: slotRows.map((r) => ({
        session: r.session,
        floor: r.floor,
        position: r.position,
        count: Number(r.count),
        avgAltitude: Number(r.avgAltitude)
      })),
      pendingExcelSyncCount: Number(pendingRows[0]?.pendingCount || 0)
    });
  } catch (err) {
    console.error('Error fetching dashboard data:', err);
    res.status(500).json({ error: 'Failed to load dashboard summary.' });
  }
});

// Get historical readings with optional date and floor filters
app.get('/api/readings', async (req, res) => {
  const { date, floor } = req.query;

  const conditions = [];
  const params = [];

  if (date) {
    if (!DATE_REGEX.test(date)) {
      return res.status(400).json({ error: 'Invalid date filter. Use YYYY-MM-DD.' });
    }
    conditions.push('collection_date = ?');
    params.push(date);
  }

  if (floor && floor !== 'All') {
    if (!VALID_FLOORS.includes(floor)) {
      return res.status(400).json({ error: 'Invalid floor filter.' });
    }
    conditions.push('floor = ?');
    params.push(floor);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const [rows] = await pool.query(
      `SELECT id, collection_date, collection_time, session, floor, position,
              sample_number, altitude, excel_synced, created_at
       FROM altitude_readings
       ${whereClause}
       ORDER BY collection_date DESC, collection_time DESC, id DESC`,
      params
    );

    const [avgRows] = await pool.query(
      `SELECT collection_date, session, floor, position,
              COUNT(*) AS sample_count,
              ROUND(AVG(altitude), 3) AS avg_altitude
       FROM altitude_readings
       ${whereClause}
       GROUP BY collection_date, session, floor, position
       ORDER BY collection_date DESC,
                FIELD(session, 'Morning', 'Afternoon', 'Evening'),
                FIELD(floor, 'Ground Floor', 'First Floor', 'Second Floor', 'Third Floor', 'Fourth Floor'),
                position ASC`,
      params
    );

    res.json({ readings: rows, averages: avgRows });
  } catch (err) {
    console.error('Error fetching readings:', err);
    res.status(500).json({ error: 'Failed to fetch altitude readings.' });
  }
});

// Save a new altitude reading
app.post('/api/readings', async (req, res) => {
  const validation = validateReadingPayload(req.body);
  if (!validation.valid) {
    return res.status(400).json({
      error: validation.errors.join(' '),
      details: validation.errors
    });
  }

  const {
    collection_date,
    collection_time,
    session,
    floor,
    position,
    altitude
  } = validation.data;

  try {
    const [existingSamples] = await pool.query(
      `SELECT sample_number
       FROM altitude_readings
       WHERE collection_date = ? AND session = ? AND floor = ? AND position = ?
       ORDER BY sample_number ASC`,
      [collection_date, session, floor, position]
    );

    const usedSamples = new Set(existingSamples.map((r) => Number(r.sample_number)));
    const nextSample = [1, 2, 3].find((n) => !usedSamples.has(n));

    if (!nextSample) {
      return res.status(409).json({
        error: `All 3 samples for ${floor} (${position}) in ${session} on ${collection_date} have already been recorded.`
      });
    }

    const [result] = await pool.query(
      `INSERT INTO altitude_readings
        (collection_date, collection_time, session, floor, position, sample_number, altitude, excel_synced)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        collection_date,
        collection_time,
        session,
        floor,
        position,
        nextSample,
        altitude
      ]
    );

    const insertedReading = {
      id: result.insertId,
      collection_date,
      collection_time,
      session,
      floor,
      position,
      sample_number: nextSample,
      altitude,
      excel_synced: 0
    };

    // Attempt to update the single Excel workbook
    try {
      await excelService.appendReadings(insertedReading);
      await pool.query(
        'UPDATE altitude_readings SET excel_synced = 1 WHERE id = ?',
        [insertedReading.id]
      );
      insertedReading.excel_synced = 1;

      return res.status(201).json({
        success: true,
        excelSynced: true,
        message: 'Reading saved to database and Excel workbook updated.',
        reading: insertedReading
      });
    } catch (excelErr) {
      console.error('Excel update failed after DB save:', excelErr);
      return res.status(201).json({
        success: true,
        excelSynced: false,
        message:
          'Reading saved to database, but Excel workbook update failed. Please use "Retry Excel Sync".',
        reading: insertedReading
      });
    }
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        error: `Duplicate reading: ${floor} (${position}) for ${session} on ${collection_date} has already been recorded.`
      });
    }
    console.error('Error saving reading:', err);
    res.status(500).json({ error: 'Database error while saving reading.' });
  }
});

// Delete an individual reading by ID
app.delete('/api/readings/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid reading ID.' });
  }

  try {
    const [result] = await pool.query(
      'DELETE FROM altitude_readings WHERE id = ?',
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Reading not found.' });
    }

    try {
      await excelService.removeReadingById(id);
    } catch (excelErr) {
      console.error('Excel removal failed after DB delete:', excelErr);
    }

    return res.json({
      success: true,
      message: 'Reading deleted successfully.'
    });
  } catch (err) {
    console.error('Error deleting reading:', err);
    return res.status(500).json({ error: 'Database error while deleting reading.' });
  }
});

// Retry syncing any unsynced database readings to Excel
app.post('/api/excel/retry-sync', async (req, res) => {
  try {
    const [unsyncedRows] = await pool.query(
      `SELECT id, collection_date, collection_time, session, floor, position, sample_number, altitude
       FROM altitude_readings
       WHERE excel_synced = 0
       ORDER BY collection_date ASC, collection_time ASC, id ASC`
    );

    if (unsyncedRows.length === 0) {
      return res.json({
        success: true,
        syncedCount: 0,
        message: 'All database readings are already synced with Excel.'
      });
    }

    await excelService.appendReadings(unsyncedRows);

    const ids = unsyncedRows.map((r) => r.id);
    await pool.query(
      `UPDATE altitude_readings SET excel_synced = 1 WHERE id IN (?)`,
      [ids]
    );

    return res.json({
      success: true,
      syncedCount: ids.length,
      message: `Successfully synced ${ids.length} reading(s) to ${excelService.EXCEL_FILENAME}.`
    });
  } catch (err) {
    console.error('Retry Excel sync failed:', err);
    res.status(500).json({
      error: 'Failed to sync pending readings to Excel workbook.',
      details: err.message
    });
  }
});

// Download the latest Excel workbook
app.get('/api/excel/download', async (req, res) => {
  try {
    await excelService.initializeWorkbook();
    const excelPath = excelService.getExcelPath();
    res.download(excelPath, excelService.EXCEL_FILENAME);
  } catch (err) {
    console.error('Error downloading Excel workbook:', err);
    res.status(500).json({ error: 'Failed to prepare Excel workbook for download.' });
  }
});

// Ensure any unknown /api/* route returns JSON instead of HTML
app.use('/api', (req, res) => {
  res.status(404).json({ error: `API route not found: ${req.method} ${req.originalUrl}` });
});

async function startServer() {
  try {
    await initializeDatabase();
    console.log('MySQL database and altitude_readings table verified.');
  } catch (err) {
    console.warn(
      'Warning: Could not initialize MySQL on startup. Check .env credentials and MySQL service:',
      err.message
    );
  }

  try {
    await excelService.initializeWorkbook();
    console.log(`Excel workbook ready at exports/${excelService.EXCEL_FILENAME}`);
  } catch (err) {
    console.error('Warning: Could not initialize Excel workbook:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`College Altitude Data Collector running at http://localhost:${PORT}`);
  });
}

if (require.main === module) {
  startServer();
}

module.exports = { app, validateReadingPayload };
