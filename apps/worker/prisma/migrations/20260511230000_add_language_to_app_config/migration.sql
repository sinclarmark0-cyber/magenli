-- Add language column to AppConfig table
ALTER TABLE "AppConfig" ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en';
