/**
 * Agina POS - Electron Main Process
 * 
 * This is the entry point for the Electron application.
 * It creates the main window and sets up IPC handlers.
 * The renderer process (React) communicates with this process
 * through a typed IPC bridge defined in preload.ts.
 */

import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'path';
import { initDatabase, closeDatabase } from './db/connection';
import { runMigrations } from './db/migrations';
import { setupLogger, logger } from './services/logger';
import { registerAllIPC } from './ipc';
import { PrintService } from './printing/print.service';
import { AuditService } from './services/audit.service';
import { ClockService } from './services/clock.service';

let mainWindow: BrowserWindow | null = null;

/**
 * Create the main application window with security hardening
 */
function createWindow(): void {
  // Window icon: dev uses repo assets; packaged builds read from extraResources (real file path)
  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(__dirname, '../assets/icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 700,
    title: 'عجينة POS',
    icon: iconPath,
    webPreferences: {
      // Security: isolate renderer from Node.js
      contextIsolation: true,
      nodeIntegration: false,
      // Expose only the typed API bridge
      preload: path.join(__dirname, 'preload.js'),
      // Security: enable Chromium renderer sandbox (better-sqlite3 runs in main process only)
      sandbox: true,
      devTools: !app.isPackaged,
    },
    // Start maximized for POS use
    show: false,
  });

  // Security: prevent external popups and unexpected top-level navigations
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  if (app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = input.key.toLowerCase();
      if (
        key === 'f12' ||
        key === 'f5' ||
        (input.control && key === 'r') ||
        (input.control && input.shift && key === 'i')
      ) {
        event.preventDefault();
      }
    });
  }
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isDev = !app.isPackaged;
    const allowed = isDev ? url.startsWith('http://localhost:3000') : url.startsWith('file://');
    if (!allowed) {
      event.preventDefault();
      logger.warn(`Blocked navigation to untrusted URL: ${url}`);
    }
  });

  // Show window when ready to avoid white flash
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
    mainWindow?.maximize();
  });

  // Load the app
  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    if (process.env.AGINA_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools();
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/**
 * Enforce single application instance to prevent concurrent SQLite writes
 * and duplicate invoice numbering.
 */
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

/**
 * Application startup sequence
 */
app.whenReady().then(async () => {
  try {
    // 1. Setup logging
    setupLogger();
    logger.info('Application starting...');

    // 2. Initialize database
    const dbPath = path.join(app.getPath('userData'), 'agina-pos.db');
    logger.info(`Database path: ${dbPath}`);
    initDatabase(dbPath);

    // 3. Run migrations
    runMigrations();
    logger.info('Database migrations complete');

    // 3.5 Verify audit hash chain & check system clock
    const auditCheck = new AuditService().verifyAuditChain();
    if (!auditCheck.ok) {
      logger.error(`AUDIT CHAIN BROKEN: ${auditCheck.reason} (seq=${auditCheck.brokenSeq})`);
    }
    ClockService.checkClock();
    setInterval(() => {
      try {
        ClockService.checkClock();
      } catch (err) {
        logger.error('Periodic clock check error:', err);
      }
    }, 60_000).unref();

    // 4. Register IPC handlers
    registerAllIPC();
    logger.info('IPC handlers registered');

    // 4.5 Resume pending/failed print jobs from before a crash
    new PrintService()
      .processQueue()
      .catch((e) => logger.error('Startup print queue error', e));

    // 5. Create window
    createWindow();
    logger.info('Main window created');
  } catch (error) {
    logger.error('Failed to start application:', error);
    app.quit();
  }
});

// Quit when all windows are closed
app.on('window-all-closed', () => {
  closeDatabase();
  app.quit();
});

// macOS: re-create window when dock icon clicked (not primary target but good practice)
app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception:', error);
});

process.on('unhandledRejection', (error) => {
  logger.error('Unhandled rejection:', error);
});
