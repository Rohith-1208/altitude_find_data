# College Altitude Data Collector

A responsive web application for collecting GPS altitude readings across five floors of a college building (2 positions per floor, 3 sessions daily = 30 readings/day) using the Browser Geolocation API, Node.js, Express, MySQL, and ExcelJS.

## Features

- **Main Dashboard**: Displays today's collected readings, expected readings (30), remaining readings, completion percentage, current date, and session progress bars (`Morning`, `Afternoon`, `Evening`).
- **GPS Altitude Collection**: Uses `navigator.geolocation.getCurrentPosition()` with `enableHighAccuracy: true`, `maximumAge: 0`, and `timeout: 30000` ms. Never stores latitude or longitude. Rejects `null` altitude without substituting `0`.
- **Duplicate Prevention**: Enforces a unique constraint on `(collection_date, session, floor, position)` in MySQL.
- **Single Excel Workbook (`College_Altitude_Dataset.xlsx`)**: Appends new readings chronologically to `exports/College_Altitude_Dataset.xlsx` (worksheet `Altitude Readings`), preserves existing rows, prevents duplicates, and provides a retry sync mechanism if an Excel write fails.
- **History & Filtering**: View all historical readings with date and floor filters.

## Project Structure

```text
college-altitude-collector/
  public/
    index.html
    style.css
    app.js
  database/
    db.js
    schema.sql
  services/
    excelService.js
  exports/
    College_Altitude_Dataset.xlsx
  server.js
  package.json
  .env.example
  .gitignore
  README.md
```

## Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- **MySQL Server** (v8.0+ or MariaDB)

## MySQL Configuration

1. Ensure your MySQL server is running.
2. Create the database and table using `database/schema.sql` (or let the server create them automatically on startup):
   ```sql
   mysql -u root -p < database/schema.sql
   ```
3. Copy `.env.example` to `.env` and update your MySQL credentials:
   ```env
   PORT=3000
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=college_altitude
   ```

## Running the Application

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the server:
   ```bash
   npm start
   ```
3. Open `http://localhost:3000` in your browser.

> **Note on Browser Geolocation**: On desktop/mobile browsers, `navigator.geolocation` works on `http://localhost` and over `https://`. If accessing from a mobile phone over your local network IP, use HTTPS (or a secure tunnel) so the browser permits Geolocation access.
