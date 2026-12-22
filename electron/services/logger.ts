/**
 * Agina POS - Logging Service
 * 
 * Uses a file-based logger for structured logging.
 * Logs are written to the app's userData directory.
 */

import path from 'path';
import { app } from 'electron';

// Simple logger that works before winston is fully set up
export interface Logger {
  info: (message: string, ...args: unknown[]) => void;
  warn: (message: string, ...args: unknown[]) => void;
  error: (message: string, ...args: unknown[]) => void;
  debug: (message: string, ...args: unknown[]) => void;
}

let logFilePath = '';
let logStream: import('fs').WriteStream | null = null;

function formatMessage(level: string, message: string, args: unknown[]): string {
  const timestamp = new Date().toISOString();
  const argsStr = args.length > 0 ? ' ' + args.map(a => {
    if (a instanceof Error) return a.stack || a.message;
    if (typeof a === 'object') return JSON.stringify(a);
    return String(a);
  }).join(' ') : '';
  return `[${timestamp}] [${level}] ${message}${argsStr}`;
}

export const logger: Logger = {
  info: (message: string, ...args: unknown[]) => {
    const formatted = formatMessage('INFO', message, args);
    console.log(formatted);
    logStream?.write(formatted + '\n');
  },
  warn: (message: string, ...args: unknown[]) => {
    const formatted = formatMessage('WARN', message, args);
    console.warn(formatted);
    logStream?.write(formatted + '\n');
  },
  error: (message: string, ...args: unknown[]) => {
    const formatted = formatMessage('ERROR', message, args);
    console.error(formatted);
    logStream?.write(formatted + '\n');
  },
  debug: (message: string, ...args: unknown[]) => {
    const formatted = formatMessage('DEBUG', message, args);
    console.debug(formatted);
    logStream?.write(formatted + '\n');
  },
};

/**
 * Initialize the file-based logger
 */
export function setupLogger(): void {
  try {
    const fs = require('fs');
    const logsDir = path.join(app.getPath('userData'), 'logs');
    if (!fs.existsSync(logsDir)) {
      fs.mkdirSync(logsDir, { recursive: true });
    }
    logFilePath = path.join(logsDir, `agina-${new Date().toISOString().slice(0, 10)}.log`);
    logStream = fs.createWriteStream(logFilePath, { flags: 'a' });
    logger.info(`Log file: ${logFilePath}`);
  } catch (error) {
    console.error('Failed to setup file logging:', error);
  }
}
