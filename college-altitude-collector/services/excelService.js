const ExcelJS = require('exceljs');
const fs = require('fs');
const path = require('path');

const EXPORTS_DIR = path.join(__dirname, '..', 'exports');
const EXCEL_FILENAME = 'College_Altitude_Dataset.xlsx';
const EXCEL_PATH = path.join(EXPORTS_DIR, EXCEL_FILENAME);
const SHEET_NAME = 'Altitude Readings';
const AVERAGES_SHEET_NAME = 'Slot Averages';

const COLUMNS = [
  { header: 'ID', key: 'id', width: 10 },
  { header: 'Date', key: 'collection_date', width: 15 },
  { header: 'Time', key: 'collection_time', width: 14 },
  { header: 'Session', key: 'session', width: 14 },
  { header: 'Floor', key: 'floor', width: 16 },
  { header: 'Position', key: 'position', width: 14 },
  { header: 'Sample', key: 'sample_number', width: 10 },
  { header: 'Altitude (Metres)', key: 'altitude', width: 20 }
];

const AVERAGE_COLUMNS = [
  { header: 'Date', width: 15 },
  { header: 'Session', width: 14 },
  { header: 'Floor', width: 16 },
  { header: 'Position', width: 14 },
  { header: 'Samples Collected', width: 18 },
  { header: 'Average Altitude (Metres)', width: 26 }
];

// Simple in-process mutex queue to prevent concurrent writes from corrupting the workbook
let writeQueue = Promise.resolve();

function enqueue(task) {
  const next = writeQueue.then(task, task);
  writeQueue = next.catch(() => {});
  return next;
}

function ensureExportsDir() {
  if (!fs.existsSync(EXPORTS_DIR)) {
    fs.mkdirSync(EXPORTS_DIR, { recursive: true });
  }
}

function styleHeaderRow(worksheet) {
  const headerRow = worksheet.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' }
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1D4ED8' }
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'center'
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFBFDBFE' } },
      bottom: { style: 'thin', color: { argb: 'FF1E40AF' } },
      left: { style: 'thin', color: { argb: 'FFBFDBFE' } },
      right: { style: 'thin', color: { argb: 'FFBFDBFE' } }
    };
  });

  worksheet.views = [{ state: 'frozen', ySplit: 1 }];
}

function applyColumnWidthsAndFormats(worksheet, cols = COLUMNS) {
  cols.forEach((col, index) => {
    const column = worksheet.getColumn(index + 1);
    column.width = col.width;
    if (cols === COLUMNS) {
      if (index === 0 || index === 6) {
        column.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (index === 7) {
        column.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        column.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    } else {
      if (index === 4) {
        column.alignment = { horizontal: 'center', vertical: 'middle' };
      } else if (index === 5) {
        column.alignment = { horizontal: 'right', vertical: 'middle' };
      } else {
        column.alignment = { horizontal: 'left', vertical: 'middle' };
      }
    }
  });
}

async function loadOrCreateWorkbook() {
  ensureExportsDir();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'College Altitude Data Collector';
  workbook.created = new Date();

  if (fs.existsSync(EXCEL_PATH)) {
    await workbook.xlsx.readFile(EXCEL_PATH);
  }

  let worksheet = workbook.getWorksheet(SHEET_NAME);
  if (!worksheet) {
    worksheet = workbook.addWorksheet(SHEET_NAME);
  }

  if (worksheet.rowCount === 0) {
    worksheet.addRow(COLUMNS.map((c) => c.header));
  }
  styleHeaderRow(worksheet);
  applyColumnWidthsAndFormats(worksheet, COLUMNS);

  return { workbook, worksheet };
}

function formatReadingRow(reading) {
  return [
    Number(reading.id),
    String(reading.collection_date),
    String(reading.collection_time),
    String(reading.session),
    String(reading.floor),
    String(reading.position),
    Number(reading.sample_number || 1),
    Number(Number(reading.altitude).toFixed(3))
  ];
}

function extractExistingRows(worksheet) {
  const rows = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values = row.values.slice(1, 9);
    if (values.length === 0 || values[0] === undefined || values[0] === null) {
      return;
    }
    // Handle legacy 7-column rows if any existed without Sample column
    if (values.length === 7) {
      rows.push([
        values[0],
        values[1],
        values[2],
        values[3],
        values[4],
        values[5],
        1,
        values[6]
      ]);
    } else {
      rows.push(values);
    }
  });
  return rows;
}

function sortRowsChronologically(rows) {
  return rows.sort((a, b) => {
    const dateA = String(a[1] || '');
    const dateB = String(b[1] || '');
    if (dateA !== dateB) return dateA.localeCompare(dateB);

    const timeA = String(a[2] || '');
    const timeB = String(b[2] || '');
    if (timeA !== timeB) return timeA.localeCompare(timeB);

    return Number(a[0] || 0) - Number(b[0] || 0);
  });
}

function rebuildSheets(workbook, rows) {
  const existingMain = workbook.getWorksheet(SHEET_NAME);
  if (existingMain) workbook.removeWorksheet(existingMain.id);

  const existingAvg = workbook.getWorksheet(AVERAGES_SHEET_NAME);
  if (existingAvg) workbook.removeWorksheet(existingAvg.id);

  // 1. Individual readings sheet
  const mainSheet = workbook.addWorksheet(SHEET_NAME);
  mainSheet.addRow(COLUMNS.map((c) => c.header));
  styleHeaderRow(mainSheet);

  for (const rowValues of rows) {
    const addedRow = mainSheet.addRow(rowValues);
    addedRow.height = 20;
    addedRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 11 };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
    });
  }
  applyColumnWidthsAndFormats(mainSheet, COLUMNS);

  // 2. Slot Averages sheet (average altitude of the 1-3 samples per slot)
  const slotMap = new Map();
  for (const r of rows) {
    const key = `${r[1]}|${r[3]}|${r[4]}|${r[5]}`;
    if (!slotMap.has(key)) {
      slotMap.set(key, {
        date: r[1],
        session: r[3],
        floor: r[4],
        position: r[5],
        altitudes: []
      });
    }
    slotMap.get(key).altitudes.push(Number(r[7]));
  }

  const avgSheet = workbook.addWorksheet(AVERAGES_SHEET_NAME);
  avgSheet.addRow(AVERAGE_COLUMNS.map((c) => c.header));
  styleHeaderRow(avgSheet);

  for (const slot of slotMap.values()) {
    const sum = slot.altitudes.reduce((acc, val) => acc + val, 0);
    const avg = Number((sum / slot.altitudes.length).toFixed(3));
    const addedRow = avgSheet.addRow([
      String(slot.date),
      String(slot.session),
      String(slot.floor),
      String(slot.position),
      slot.altitudes.length,
      avg
    ]);
    addedRow.height = 20;
    addedRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 11 };
      cell.border = {
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
    });
  }
  applyColumnWidthsAndFormats(avgSheet, AVERAGE_COLUMNS);
}

async function writeWorkbookSafely(workbook) {
  const tempPath = path.join(EXPORTS_DIR, `${EXCEL_FILENAME}.tmp`);
  await workbook.xlsx.writeFile(tempPath);
  fs.renameSync(tempPath, EXCEL_PATH);
}

/**
 * Ensures the workbook exists on disk with proper headers and formatting.
 */
async function initializeWorkbook() {
  return enqueue(async () => {
    if (!fs.existsSync(EXCEL_PATH)) {
      const { workbook } = await loadOrCreateWorkbook();
      rebuildSheets(workbook, []);
      await writeWorkbookSafely(workbook);
    }
  });
}

/**
 * Appends one or more readings to College_Altitude_Dataset.xlsx in chronological order,
 * preventing duplicates by ID or (Date, Session, Floor, Position, Sample).
 */
async function appendReadings(readings) {
  const items = Array.isArray(readings) ? readings : [readings];
  if (items.length === 0) return { addedIds: [] };

  return enqueue(async () => {
    const { workbook, worksheet } = await loadOrCreateWorkbook();
    const existingRows = extractExistingRows(worksheet);

    const seenIds = new Set(existingRows.map((r) => Number(r[0])));
    const seenKeys = new Set(
      existingRows.map((r) => `${r[1]}|${r[3]}|${r[4]}|${r[5]}|${r[6]}`)
    );

    const addedIds = [];
    for (const reading of items) {
      const id = Number(reading.id);
      const sampleNo = Number(reading.sample_number || 1);
      const uniqueKey = `${reading.collection_date}|${reading.session}|${reading.floor}|${reading.position}|${sampleNo}`;

      if (seenIds.has(id) || seenKeys.has(uniqueKey)) {
        continue;
      }

      existingRows.push(formatReadingRow({ ...reading, sample_number: sampleNo }));
      seenIds.add(id);
      seenKeys.add(uniqueKey);
      addedIds.push(id);
    }

    if (addedIds.length > 0) {
      const sortedRows = sortRowsChronologically(existingRows);
      rebuildSheets(workbook, sortedRows);
      await writeWorkbookSafely(workbook);
    }

    return { addedIds };
  });
}

function getExcelPath() {
  return EXCEL_PATH;
}

/**
 * Removes a reading by ID from College_Altitude_Dataset.xlsx and updates Slot Averages.
 */
async function removeReadingById(id) {
  const targetId = Number(id);
  if (!Number.isInteger(targetId) || targetId <= 0) {
    return { removed: false };
  }

  return enqueue(async () => {
    if (!fs.existsSync(EXCEL_PATH)) {
      return { removed: false };
    }

    const { workbook, worksheet } = await loadOrCreateWorkbook();
    const existingRows = extractExistingRows(worksheet);
    const filteredRows = existingRows.filter((r) => Number(r[0]) !== targetId);

    if (filteredRows.length === existingRows.length) {
      return { removed: false };
    }

    const sortedRows = sortRowsChronologically(filteredRows);
    rebuildSheets(workbook, sortedRows);
    await writeWorkbookSafely(workbook);
    return { removed: true };
  });
}

module.exports = {
  initializeWorkbook,
  appendReadings,
  removeReadingById,
  getExcelPath,
  EXCEL_FILENAME
};
