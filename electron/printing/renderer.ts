/**
 * Agina POS - Print rendering helpers (Electron-side only)
 *
 * Two paths per SOP Section 10:
 * - Raster (primary for Arabic): render HTML in a hidden offscreen window and
 *   capture it as a PNG bitmap at the printer width (576px for 80mm), then send
 *   it to node-thermal-printer as an ESC/POS raster image.
 * - Driver (fallback): print the HTML through the Windows printer driver with
 *   hidden window webContents.print sized for 80mm.
 *
 * Electron APIs are imported lazily so unit tests (plain Node) can import the
 * module without crashing.
 */

import path from 'path';
import fs from 'fs';
import { logger } from '../services/logger';

/** 80mm paper -> 576px at standard ESC/POS density; 58mm -> 384px */
export function paperWidthPx(paperWidth: '80mm' | '58mm'): number {
  return paperWidth === '58mm' ? 384 : 576;
}

function assertElectron(): void {
  // The electron npm package exports a path string when required from plain Node
  let mod: unknown;
  try {
    mod = require('electron');
  } catch {
    mod = undefined;
  }
  if (typeof mod === 'string' || mod === undefined) {
    throw new Error('Electron APIs are not available (are you running inside Electron?)');
  }
}

/**
 * Load HTML into a hidden offscreen window at the printer pixel width.
 */
async function loadHiddenWindow(html: string, widthPx: number): Promise<InstanceType<any>> {
  assertElectron();
  const electron = await import('electron');
  const { BrowserWindow, app } = electron as unknown as typeof import('electron');

  // Bundle Arabic fonts inline so the hidden window never needs the internet
  const asBase64 = (file: string): string => {
    const candidates = [
      path.join(app.getAppPath(), 'assets', 'fonts', file),
      path.join(process.cwd(), 'assets', 'fonts', file),
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) return fs.readFileSync(p).toString('base64');
      } catch {
        // try next
      }
    }
    return '';
  };
  const fullHtml = html
    .replace("url('Cairo-Regular.ttf')", `url(data:font/ttf;base64,${asBase64('Cairo-Regular.ttf')})`)
    .replace("url('Cairo-Bold.ttf')", `url(data:font/ttf;base64,${asBase64('Cairo-Bold.ttf')})`);

  const win = new BrowserWindow({
    show: false,
    width: widthPx + 32,
    height: 200,
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
  // Wait for first paint (or a short settle delay) so fonts/images decode
  const contents = win.webContents;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    contents.once('paint', finish);
    setTimeout(finish, 350);
  });
  return win as unknown as InstanceType<any>;
}

export interface RasterResult {
  pngPath: string;
  heightPx: number;
}

/**
 * Render HTML to a PNG bitmap sized for the printer (raster printing path).
 */
export async function renderHtmlToPngFile(html: string, paperWidth: '80mm' | '58mm'): Promise<RasterResult> {
  const widthPx = paperWidthPx(paperWidth);
  const win: any = await loadHiddenWindow(html, widthPx);
  try {
    // Measure actual rendered document height (webContents.getFullSize does not exist in Electron 45)
    const measuredHeight: number = await win.webContents.executeJavaScript(
      'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, 120))'
    );
    const captureHeight = Math.min(Math.max(measuredHeight + 24, 120), 6000);
    win.setContentSize(widthPx, captureHeight);
    await new Promise((r) => setTimeout(r, 80));

    const image = await win.webContents.capturePage({
      x: 0,
      y: 0,
      width: widthPx,
      height: captureHeight,
    });
    const buffer = image.toPNG();
    const outPath = path.join(
      require('electron').app.getPath('temp'),
      `agina_print_${Date.now()}_${Math.random().toString(36).slice(2)}.png`
    );
    fs.writeFileSync(outPath, buffer);
    return { pngPath: outPath, heightPx: image.getSize().height };
  } finally {
    win.destroy();
  }
}

/**
 * Print HTML via the Windows printer driver (fallback path).
 */
export async function printHtmlViaDriver(
  html: string,
  deviceName: string,
  paperWidth: '80mm' | '58mm'
): Promise<void> {
  const widthPx = paperWidthPx(paperWidth);
  const widthMicrons = paperWidth === '58mm' ? 58000 : 80000;
  const win: any = await loadHiddenWindow(html, widthPx);
  try {
    const measuredHeight: number = await win.webContents.executeJavaScript(
      'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, 120))'
    );
    const heightMicrons = Math.max(Math.round((measuredHeight * widthMicrons) / widthPx) + 10000, 120000);

    await new Promise<void>((resolve, reject) => {
      win.webContents.print(
        {
          silent: true,
          deviceName,
          margins: { marginType: 'custom', top: 0, bottom: 0, left: 0, right: 0 },
          printBackground: true,
          pageSize: { width: widthMicrons, height: heightMicrons },
        },
        (success: boolean, failureReason?: string) => {
          if (success || failureReason === 'print job canceled') resolve();
          else reject(new Error(`Driver print failed: ${failureReason || 'unknown'}`));
        }
      );
    });
    logger.info(`Driver print OK (${deviceName})`);
  } finally {
    win.destroy();
  }
}

/**
 * List Windows printer names (for the settings UI dropdown).
 * Uses Electron's native webContents.getPrintersAsync() which works reliably
 * with X-Printer XP80 and all Windows USB/network printers.
 */
export async function listPrinters(): Promise<string[]> {
  try {
    const electron = await import('electron');
    if (typeof electron !== 'string') {
      const { BrowserWindow } = electron as unknown as typeof import('electron');
      const win = BrowserWindow.getAllWindows()[0];
      if (win && typeof win.webContents.getPrintersAsync === 'function') {
        const list = await win.webContents.getPrintersAsync();
        return list.map((p) => p.name).filter(Boolean);
      }
    }
  } catch (err) {
    logger.warn(`Electron getPrintersAsync failed: ${err}`);
  }
  return [];
}
