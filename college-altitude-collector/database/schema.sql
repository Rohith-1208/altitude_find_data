CREATE DATABASE IF NOT EXISTS college_altitude
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE college_altitude;

CREATE TABLE IF NOT EXISTS altitude_readings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  collection_date DATE NOT NULL,
  collection_time TIME NOT NULL,
  session ENUM('Morning', 'Afternoon', 'Evening') NOT NULL,
  floor ENUM(
    'Ground Floor',
    'First Floor',
    'Second Floor',
    'Third Floor',
    'Fourth Floor'
  ) NOT NULL,
  position ENUM('Position 1', 'Position 2') NOT NULL,
  sample_number TINYINT NOT NULL DEFAULT 1,
  altitude DECIMAL(10, 3) NOT NULL,
  excel_synced TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_daily_reading_sample (collection_date, session, floor, position, sample_number),
  INDEX idx_collection_date (collection_date),
  INDEX idx_floor (floor),
  INDEX idx_excel_synced (excel_synced)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
