/**
 * Agina POS - Print rendering helpers (Electron-side only)
 *
 * Three production paths:
 * - windows_driver: hidden NON-offscreen BrowserWindow printed via webContents.print
 *   with exact deviceName, silent: true, printBackground: true, valid 80mm/58mm pageSize.
 * - thermal_raster: hidden offscreen BrowserWindow captured as PNG bitmap (576px for 80mm),
 *   converted to ESC/POS raster buffer via node-thermal-printer, sent RAW via WinSpool.
 * - escpos_raw: same pure ESC/POS RAW bytes sent directly to the Windows print spooler
 *   without falling back to the driver (for direct troubleshooting).
 *
 * Electron APIs are imported lazily so unit tests (plain Node) can import the
 * module without crashing.
 */

import path from 'path';
import fs from 'fs';
import os from 'os';
import { execFile } from 'child_process';
import { logger } from '../services/logger';

/** 80mm paper -> 576px at standard ESC/POS density (203 dpi); 58mm -> 384px */
export function paperWidthPx(paperWidth: '80mm' | '58mm'): number {
  return paperWidth === '58mm' ? 384 : 576;
}

/** 80mm paper -> 80000 microns; 58mm -> 58000 microns */
export function paperWidthMicrons(paperWidth: '80mm' | '58mm'): number {
  return paperWidth === '58mm' ? 58000 : 80000;
}

/** Clamp driver page height microns to a safe thermal range (100mm .. 3000mm) */
export function computePageHeightMicrons(measuredHeightPx: number, widthPx: number, widthMicrons: number): number {
  const safeMeasured = Number.isFinite(measuredHeightPx) && measuredHeightPx > 0 ? measuredHeightPx : 200;
  const raw = Math.round((safeMeasured * widthMicrons) / Math.max(widthPx, 1)) + 15000;
  return Math.min(Math.max(raw, 100000), 3000000);
}

export interface PrinterDetails {
  name: string;
  displayName: string;
  isDefault: boolean;
  status: number;
}

async function getElectronModule(): Promise<typeof import('electron')> {
  const mod = await import('electron');
  if (typeof mod === 'string' || !mod || !(mod as unknown as { BrowserWindow?: unknown }).BrowserWindow) {
    throw new Error('Electron APIs are not available (are you running inside Electron?)');
  }
  return mod as unknown as typeof import('electron');
}

/**
 * Resolve font or local image asset path in both dev and packaged Electron builds.
 */
function findAssetFile(relParts: string[]): string | null {
  const candidates: string[] = [path.join(process.cwd(), ...relParts)];
  try {
    if (typeof process.resourcesPath === 'string' && process.resourcesPath) {
      candidates.unshift(path.join(process.resourcesPath, ...relParts));
      candidates.unshift(path.join(process.resourcesPath, 'app.asar', ...relParts));
    }
  } catch {
    // ignore
  }
  try {
    // __dirname is dist-electron/printing
    candidates.unshift(path.join(__dirname, '..', '..', ...relParts));
  } catch {
    // ignore
  }
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // try next
    }
  }
  return null;
}

function fileToDataUri(filePath: string, mime: string): string | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const base64 = fs.readFileSync(filePath).toString('base64');
    return `data:${mime};base64,${base64}`;
  } catch (err) {
    logger.warn(`[print] Failed to inline asset ${filePath}: ${err}`);
    return null;
  }
}

/**
 * Inline local fonts and local logo image paths into the HTML so a sandboxed
 * data:text/html print window never hits CSP / file:// blocking offline.
 */
async function preparePrintableHtml(html: string): Promise<string> {
  const appPaths: string[] = [];
  try {
    const { app } = await getElectronModule();
    if (app?.getAppPath) appPaths.push(app.getAppPath());
  } catch {
    // plain Node test mode
  }

  const inlineFont = (file: string): string | null => {
    for (const base of appPaths) {
      const candidate = path.join(base, 'assets', 'fonts', file);
      if (fs.existsSync(candidate)) {
        return fileToDataUri(candidate, 'font/ttf');
      }
    }
    const found = findAssetFile(['assets', 'fonts', file]);
    return found ? fileToDataUri(found, 'font/ttf') : null;
  };

  let out = html;
  const regular = inlineFont('Cairo-Regular.ttf');
  const bold = inlineFont('Cairo-Bold.ttf');
  if (regular) {
    out = out.replace("url('Cairo-Regular.ttf')", `url('${regular}')`);
  } else {
    logger.warn('[print] Cairo-Regular.ttf not found; using system Arabic fallback font');
    out = out.replace("src: url('Cairo-Regular.ttf');", "src: local('Segoe UI'), local('Arial');");
  }
  if (bold) {
    out = out.replace("url('Cairo-Bold.ttf')", `url('${bold}')`);
  } else {
    logger.warn('[print] Cairo-Bold.ttf not found; using system Arabic bold fallback font');
    out = out.replace("src: url('Cairo-Bold.ttf');", "src: local('Segoe UI Bold'), local('Arial Bold');");
  }

  // Inline local logo image src="..." if it points to a local file path
  out = out.replace(/<img([^>]*?)src="([^"]+)"([^>]*?)>/gi, (match, before, srcVal, after) => {
    if (/^(data:|https?:)/i.test(srcVal)) return match;
    const unescaped = srcVal.replace(/&amp;/g, '&').replace(/^file:\/\/\/?/i, '');
    const ext = path.extname(unescaped).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    const dataUri = fileToDataUri(unescaped, mime);
    if (!dataUri) {
      logger.warn(`[print] Logo image not readable, omitting from print HTML: ${unescaped}`);
      return '';
    }
    return `<img${before}src="${dataUri}"${after}>`;
  });

  return out;
}

/**
 * Load HTML into a hidden BrowserWindow and wait strictly for did-finish-load,
 * fonts ready, images decoded, and initial layout settle.
 *
 * NOTE: offscreen MUST be false for webContents.print() on Windows.
 * offscreen: true is ONLY used for capturePage() raster rendering.
 */
async function loadHiddenWindow(
  html: string,
  widthPx: number,
  options: { offscreen: boolean }
): Promise<InstanceType<any>> {
  const { BrowserWindow } = await getElectronModule();
  const fullHtml = await preparePrintableHtml(html);

  const win = new BrowserWindow({
    show: false,
    width: widthPx,
    height: 400,
    backgroundColor: '#ffffff',
    webPreferences: {
      offscreen: options.offscreen,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const contents = win.webContents;

  const loadPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('انتهت مهلة تحميل قالب الطباعة (did-finish-load timeout)'));
      }
    }, 10000);

    contents.once('did-finish-load', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve();
      }
    });

    contents.once('did-fail-load', (_e: unknown, errorCode: number, errorDescription: string) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`فشل تحميل قالب الطباعة (${errorCode}): ${errorDescription}`));
      }
    });
  });

  logger.info(`[print] Loading hidden window (offscreen=${options.offscreen}, widthPx=${widthPx}, htmlBytes=${Buffer.byteLength(fullHtml, 'utf8')})`);
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(fullHtml)}`);
    await loadPromise;

    // Wait for fonts & images inside the page so Arabic glyphs and logos render before print/capture
    try {
      await contents.executeJavaScript(`
        (async () => {
          if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
          }
          const imgs = Array.from(document.querySelectorAll('img'));
          await Promise.all(imgs.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise((r) => {
              img.addEventListener('load', r, { once: true });
              img.addEventListener('error', r, { once: true });
              setTimeout(r, 1500);
            });
          }));
        })();
      `);
    } catch (err) {
      logger.warn(`[print] Wait for fonts/images warning: ${err}`);
    }

    if (options.offscreen) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (!done) {
            done = true;
            resolve();
          }
        };
        contents.once('paint', finish);
        setTimeout(finish, 250);
      });
    } else {
      await new Promise((r) => setTimeout(r, 120));
    }

    return win as unknown as InstanceType<any>;
  } catch (err) {
    if (!win.isDestroyed()) win.destroy();
    throw err;
  }
}

/**
 * List detailed Windows printer metadata using Electron getPrintersAsync().
 */
export async function listPrintersDetailed(): Promise<PrinterDetails[]> {
  try {
    const { BrowserWindow } = await getElectronModule();
    const win = BrowserWindow.getAllWindows()[0];
    if (win && typeof win.webContents.getPrintersAsync === 'function') {
      const list = await win.webContents.getPrintersAsync();
      return list
        .filter((p) => Boolean(p.name))
        .map((p) => {
          const meta = p as unknown as { displayName?: string; isDefault?: boolean; status?: number };
          return {
            name: p.name,
            displayName: meta.displayName || p.name,
            isDefault: Boolean(meta.isDefault),
            status: typeof meta.status === 'number' ? meta.status : 0,
          };
        });
    }
  } catch (err) {
    logger.warn(`[print] Electron getPrintersAsync failed: ${err}`);
  }
  return [];
}

/**
 * List Windows printer names (for the settings UI dropdown).
 */
export async function listPrinters(): Promise<string[]> {
  const detailed = await listPrintersDetailed();
  return detailed.map((p) => p.name);
}

/**
 * Verify that the configured printer name matches an installed Electron deviceName.
 * Checks exact match first, then case-insensitive trimmed fallback to avoid stray whitespace bugs.
 */
export async function resolveExactPrinterName(requestedName: string): Promise<string> {
  const printers = await listPrintersDetailed();
  const names = printers.map((p) => p.name);
  logger.info(`[print] Resolving printer "${requestedName}" against available: ${JSON.stringify(names)}`);

  if (names.length === 0) {
    // Could happen briefly before first window exists; pass through trimmed name
    logger.warn('[print] getPrintersAsync returned empty list; passing configured printer name through');
    return requestedName.trim();
  }

  const exact = names.find((n) => n === requestedName);
  if (exact) return exact;

  const trimmed = requestedName.trim();
  const trimmedExact = names.find((n) => n === trimmed);
  if (trimmedExact) {
    logger.warn(`[print] Printer name matched after trimming whitespace: "${requestedName}" -> "${trimmedExact}"`);
    return trimmedExact;
  }

  const ciMatch = names.find((n) => n.trim().toLowerCase() === trimmed.toLowerCase());
  if (ciMatch) {
    logger.warn(`[print] Printer name matched case-insensitively: "${requestedName}" -> "${ciMatch}"`);
    return ciMatch;
  }

  throw new Error(
    `الطابعة "${requestedName}" غير موجودة في قائمة طابعات الويندوز. الطابعات المتاحة: ${names.join('، ')}`
  );
}

export interface RasterResult {
  pngPath: string;
  heightPx: number;
  widthPx: number;
  bytes: number;
}

/**
 * Render HTML to a PNG bitmap sized for the printer (raster printing path).
 */
export async function renderHtmlToPngFile(html: string, paperWidth: '80mm' | '58mm'): Promise<RasterResult> {
  const { app } = await getElectronModule();
  const widthPx = paperWidthPx(paperWidth);
  // Match 96 DPI CSS rendering to 203 DPI thermal dots (576px for 80mm, 384px for 58mm)
  const zoom = paperWidth === '58mm' ? 1.55 : 2.1;
  const win: any = await loadHiddenWindow(html, widthPx, { offscreen: true });
  try {
    win.webContents.setZoomFactor(zoom);
    win.setContentSize(widthPx, 400);
    await new Promise((r) => setTimeout(r, 120));

    const measuredBodyHeight: number = await win.webContents.executeJavaScript(
      'Math.ceil(Math.max(document.body.getBoundingClientRect().height, document.body.scrollHeight, document.body.offsetHeight, 100))'
    );
    const captureHeight = Math.min(Math.max(Math.ceil(measuredBodyHeight * zoom) + 28, 160), 6000);
    win.setContentSize(widthPx, captureHeight);
    await new Promise((r) => setTimeout(r, 140));

    const rawImage = await win.webContents.capturePage({
      x: 0,
      y: 0,
      width: widthPx,
      height: captureHeight,
    });
    // Guarantee exact thermal dot width even when Windows display scaling is 125% / 150%
    const rawSize = rawImage.getSize();
    const image = rawSize.width !== widthPx ? rawImage.resize({ width: widthPx }) : rawImage;
    const buffer = image.toPNG();
    const outPath = path.join(
      app.getPath('temp'),
      `agina_print_${Date.now()}_${Math.random().toString(36).slice(2)}.png`
    );
    fs.writeFileSync(outPath, buffer);
    const size = image.getSize();
    logger.info(`[print] Raster PNG ready: ${outPath} (${size.width}x${size.height}px, zoom=${zoom}, raw=${rawSize.width}x${rawSize.height}, ${buffer.length} bytes)`);
    return { pngPath: outPath, heightPx: size.height, widthPx: size.width, bytes: buffer.length };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

/**
 * Print HTML via the Windows printer driver (non-offscreen hidden window).
 */
export async function printHtmlViaDriver(
  html: string,
  deviceName: string,
  paperWidth: '80mm' | '58mm'
): Promise<void> {
  const exactDevice = await resolveExactPrinterName(deviceName);
  const widthPx = paperWidthPx(paperWidth);
  const widthMicrons = paperWidthMicrons(paperWidth);
  const win: any = await loadHiddenWindow(html, widthPx, { offscreen: false });
  try {
    const measuredHeight: number = await win.webContents.executeJavaScript(
      'Math.ceil(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, 120))'
    );
    const heightMicrons = computePageHeightMicrons(measuredHeight, widthPx, widthMicrons);

    const printOptions = {
      silent: true,
      deviceName: exactDevice,
      margins: { marginType: 'custom' as const, top: 0, bottom: 0, left: 0, right: 0 },
      printBackground: true,
      pageSize: { width: widthMicrons, height: heightMicrons },
    };
    logger.info(`[print] Calling webContents.print options=${JSON.stringify(printOptions)} (measuredHeightPx=${measuredHeight})`);

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('انتهت مهلة انتظار استجابة تعريف الطابعة (30 ثانية)'));
        }
      }, 30000);

      win.webContents.print(printOptions, (success: boolean, failureReason?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        logger.info(`[print] webContents.print callback: success=${success}, failureReason="${failureReason || ''}"`);
        if (success) {
          resolve();
        } else {
          reject(new Error(`Driver print failed: ${failureReason || 'unknown'}`));
        }
      });
    });

    logger.info(`[print] Driver print OK (${exactDevice})`);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

/**
 * Send raw ESC/POS bytes directly to a Windows USB/Spooler printer queue
 * using WinSpool RAW API via PowerShell (no extra native npm addons required).
 * Passes printer name and file path through env vars to avoid any shell injection.
 */
export async function sendRawBytesToWindowsPrinter(buffer: Buffer, deviceName: string): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('الطباعة الخام (ESC/POS Raw) متاحة على نظام Windows فقط');
  }
  const exactDevice = await resolveExactPrinterName(deviceName);
  const tmpFile = path.join(
    os.tmpdir(),
    `agina_raw_${Date.now()}_${Math.random().toString(36).slice(2)}.bin`
  );
  fs.writeFileSync(tmpFile, buffer);

  const psScript = `
$ErrorActionPreference = 'Stop'
$printerName = $env:AGINA_PRINTER_NAME
$filePath = $env:AGINA_RAW_FILE
Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Runtime.InteropServices;

public class AginaRawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO {
    [MarshalAs(UnmanagedType.LPWStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPWStr)] public string pDataType;
  }
  [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", EntryPoint = "StartDocPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, int dwCount, out int dwWritten);

  public static void SendFile(string printerName, string path) {
    byte[] bytes = File.ReadAllBytes(path);
    IntPtr hPrinter;
    if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
      throw new Exception("OpenPrinter failed (code " + Marshal.GetLastWin32Error() + ")");
    }
    try {
      DOCINFO di = new DOCINFO();
      di.pDocName = "Agina POS Receipt";
      di.pDataType = "RAW";
      if (StartDocPrinter(hPrinter, 1, di) == 0) {
        throw new Exception("StartDocPrinter failed (code " + Marshal.GetLastWin32Error() + ")");
      }
      try {
        if (!StartPagePrinter(hPrinter)) {
          throw new Exception("StartPagePrinter failed (code " + Marshal.GetLastWin32Error() + ")");
        }
        try {
          IntPtr pUnmanaged = Marshal.AllocCoTaskMem(bytes.Length);
          try {
            Marshal.Copy(bytes, 0, pUnmanaged, bytes.Length);
            int written;
            if (!WritePrinter(hPrinter, pUnmanaged, bytes.Length, out written)) {
              throw new Exception("WritePrinter failed (code " + Marshal.GetLastWin32Error() + ")");
            }
          } finally {
            Marshal.FreeCoTaskMem(pUnmanaged);
          }
        } finally {
          EndPagePrinter(hPrinter);
        }
      } finally {
        EndDocPrinter(hPrinter);
      }
    } finally {
      ClosePrinter(hPrinter);
    }
  }
}
"@
[AginaRawPrinter]::SendFile($printerName, $filePath)
`;

  logger.info(`[print] Sending ${buffer.length} RAW ESC/POS bytes to "${exactDevice}" via WinSpool`);
  try {
    await new Promise<void>((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
        {
          env: {
            ...process.env,
            AGINA_PRINTER_NAME: exactDevice,
            AGINA_RAW_FILE: tmpFile,
          },
          timeout: 20000,
          windowsHide: true,
        },
        (error, _stdout, stderr) => {
          if (error) {
            const detail = (stderr || error.message || '').trim();
            reject(new Error(`WinSpool RAW print failed: ${detail}`));
          } else {
            resolve();
          }
        }
      );
    });
    logger.info(`[print] WinSpool RAW print OK (${exactDevice}, ${buffer.length} bytes)`);
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
  }
}
