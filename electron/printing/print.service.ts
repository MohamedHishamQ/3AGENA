/**
 * Agina POS - Print Service (queue, retry, diagnostics, ESC/POS raw/raster + driver)
 *
 * Printing must never block taking orders (SOP 10.4):
 * - Every print is a row in `print_jobs` processed asynchronously.
 * - Failed jobs stay failed with an attempts count and Arabic error translation.
 * - Old failed/pending jobs can be ignored via `print_jobs_ignored_before` setting
 *   WITHOUT deleting or modifying any historical rows.
 * - Three selectable transports:
 *   1. thermal_raster: HTML -> PNG raster -> ESC/POS bytes -> WinSpool RAW (falls back to Windows driver).
 *   2. escpos_raw: HTML -> PNG raster -> ESC/POS bytes -> WinSpool RAW (strict, no fallback masking).
 *   3. windows_driver: hidden non-offscreen window -> webContents.print.
 * - Cash drawer pulse sends pure ESC/POS bytes via WinSpool RAW (no missing native `printer` driver crash).
 *
 * `executeJob` can be injected in unit tests to stub the physical send.
 */

import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import { getDb } from '../db/connection';
import { SettingsService } from '../services/settings.service';
import { logger } from '../services/logger';
import {
  PrintDocType,
  renderReceiptHtml,
  renderKitchenHtml,
  renderDeliverySlipHtml,
  renderShiftReportHtml,
  renderTestHtml,
  renderDrawerSlipHtml,
  ReceiptData,
  RestaurantInfo,
} from './templates';
import {
  renderHtmlToPngFile,
  printHtmlViaDriver,
  sendRawBytesToWindowsPrinter,
  listPrintersDetailed,
  PrinterDetails,
} from './renderer';

export type PrintMethod = 'thermal_raster' | 'windows_driver' | 'escpos_raw';

export interface PrintConfig {
  receipt_printer: string;
  kitchen_printer: string;
  paper_width: '80mm' | '58mm';
  print_method: PrintMethod;
  auto_print_receipt: boolean;
  auto_print_kitchen: boolean;
  cash_drawer_on_cash: boolean;
  receipt_digits: 'western' | 'arabic_indic';
}

export interface PrintJobRow {
  id: string;
  type: PrintDocType;
  order_id: string | null;
  data_json: string;
  status: 'pending' | 'printing' | 'done' | 'failed';
  attempts: number;
  last_error: string | null;
  created_at: string;
  error_ar?: string | null;
}

export interface TestPrintResult {
  success: boolean;
  jobId: string;
  status: 'done' | 'failed';
  error: string | null;
  errorAr: string | null;
  deviceName: string;
  method: PrintMethod;
  durationMs: number;
}

export interface PrintDiagnostics {
  config: PrintConfig;
  availablePrinters: PrinterDetails[];
  savedReceiptPrinterFound: boolean;
  savedKitchenPrinterFound: boolean;
  failedCount: number;
  totalFailedAllTime: number;
  pendingCount: number;
  ignoredBefore: string | null;
  lastError: string | null;
  lastErrorAr: string | null;
  recentJobs: PrintJobRow[];
}

const IGNORED_BEFORE_KEY = 'print_jobs_ignored_before';

/** Translate technical print errors into clear Arabic messages for the diagnostics panel */
export function translatePrintError(rawError: string | null | undefined): string {
  const msg = String(rawError ?? '').trim();
  if (!msg) return 'سبب غير معروف';
  const low = msg.toLowerCase();

  if (low.includes('no driver set')) {
    return 'مكتبة node-thermal-printer غير مهيأة لتعريف Windows (No driver set) — استخدم أسلوب WinSpool RAW أو Windows Driver المحدّث.';
  }
  if (low.includes('لا توجد طابعة') || low.includes('غير موجودة')) {
    return msg;
  }
  if (low.includes('openprinter failed')) {
    return `تعذّر فتح الطابعة في الويندوز — تأكد من توصيل USB وتشغيل الطابعة ومطابقة الاسم (${msg}).`;
  }
  if (low.includes('writeprinter failed') || low.includes('startdocprinter failed')) {
    return `تعذّر إرسال البيانات إلى قائمة طباعة الويندوز — افحص حالة الطابعة أو أعد تشغيل خدمة Print Spooler (${msg}).`;
  }
  if (low.includes('print job canceled')) {
    return 'تم إلغاء أمر الطباعة من الويندوز أو تعريف الطابعة (print job canceled).';
  }
  if (low.includes('invalid printer') || low.includes('no printer')) {
    return `اسم الطابعة غير صالح أو غير متصل (${msg}).`;
  }
  if (low.includes('driver print failed')) {
    return `فشلت الطباعة عبر تعريف الويندوز: ${msg.replace(/^driver print failed:\s*/i, '')}`;
  }
  if (low.includes('did-finish-load timeout') || low.includes('فشل تحميل قالب الطباعة')) {
    return msg;
  }
  if (low.includes('electron apis are not available')) {
    return 'الطباعة متاحة فقط داخل تطبيق سطح المكتب (Electron).';
  }
  if (low.includes('windows فقط')) {
    return msg;
  }
  return msg;
}

export class PrintService {
  private settings = new SettingsService();
  private processing = false;
  private processingPromise: Promise<void> | null = null;
  private rerunRequested = false;

  /** Injected by tests to stub the physical send */
  executeJob?: (
    job: PrintJobRow,
    html: string,
    deviceName: string,
    config: PrintConfig
  ) => Promise<void>;

  // ---------------- Config ----------------
  getConfig(): PrintConfig {
    const rawPaper = String(this.settings.get('paper_width') ?? '80mm').trim().toLowerCase();
    const paper_width: '80mm' | '58mm' = rawPaper === '58' || rawPaper === '58mm' ? '58mm' : '80mm';

    const rawMethod = String(this.settings.get('print_method') ?? 'thermal_raster').trim().toLowerCase();
    let print_method: PrintMethod = 'thermal_raster';
    if (rawMethod === 'windows_driver') print_method = 'windows_driver';
    else if (rawMethod === 'escpos_raw' || rawMethod === 'raw') print_method = 'escpos_raw';
    else print_method = 'thermal_raster';

    return {
      receipt_printer: String(this.settings.get('receipt_printer') ?? ''),
      kitchen_printer: String(this.settings.get('kitchen_printer') ?? ''),
      paper_width,
      print_method,
      auto_print_receipt: Boolean(this.settings.get('auto_print_receipt') ?? true),
      auto_print_kitchen: Boolean(this.settings.get('auto_print_kitchen') ?? true),
      cash_drawer_on_cash: Boolean(this.settings.get('cash_drawer_on_cash') ?? false),
      receipt_digits: (this.settings.get('receipt_digits') as 'western' | 'arabic_indic') ?? 'western',
    };
  }

  getRestaurantInfo(): RestaurantInfo {
    return {
      name: String(this.settings.get('restaurant_name') ?? 'عجينة'),
      address: String(this.settings.get('restaurant_address') ?? ''),
      phone: String(this.settings.get('restaurant_phone') ?? ''),
      tax_number: String(this.settings.get('tax_number') ?? this.settings.get('restaurant_tax_number') ?? ''),
      header_text: String(this.settings.get('receipt_header') ?? ''),
      footer_text: String(this.settings.get('receipt_footer') ?? 'شكراً لزيارتكم!'),
    };
  }

  getIgnoredBefore(): string | null {
    const val = this.settings.get(IGNORED_BEFORE_KEY);
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  }

  // ---------------- Queue ----------------
  enqueue(type: PrintDocType, orderId: string | null, data: unknown): PrintJobRow {
    const db = getDb();
    const id = uuidv4();
    db.prepare(
      "INSERT INTO print_jobs (id, type, order_id, data_json, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, datetime('now'), datetime('now'))"
    ).run(id, type, orderId, JSON.stringify(data ?? {}));
    logger.info(`[print] Job queued: ${type} (${id})`);
    // Fire-and-forget processing: never block the order flow
    setTimeout(() => this.processQueue().catch((e) => logger.error('[print] Queue error', e)), 0);
    return this.getJob(id)!;
  }

  getJob(id: string): PrintJobRow | null {
    const db = getDb();
    const row = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as PrintJobRow | undefined;
    if (!row) return null;
    return {
      ...row,
      error_ar: row.last_error ? translatePrintError(row.last_error) : null,
    };
  }

  listJobs(limit = 30): PrintJobRow[] {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM print_jobs ORDER BY created_at DESC LIMIT ?')
      .all(limit) as PrintJobRow[];
    return rows.map((row) => ({
      ...row,
      error_ar: row.last_error ? translatePrintError(row.last_error) : null,
    }));
  }

  /**
   * Count active failed/pending jobs newer than `print_jobs_ignored_before`.
   * Historical rows are never deleted.
   */
  countFailed(): number {
    const db = getDb();
    const ignoredBefore = this.getIgnoredBefore();
    const row = ignoredBefore
      ? (db
          .prepare(
            "SELECT COUNT(*) as c FROM print_jobs WHERE status IN ('pending','failed') AND created_at > ?"
          )
          .get(ignoredBefore) as { c: number })
      : (db
          .prepare("SELECT COUNT(*) as c FROM print_jobs WHERE status IN ('pending','failed')")
          .get() as { c: number });
    return row.c;
  }

  /**
   * Non-destructively dismiss old failed/pending jobs from the counter AND
   * prevent stale pending jobs from suddenly burst-printing when the printer works.
   * Never deletes or modifies historical print_jobs rows.
   */
  clearFailedJobs(): { ignoredBefore: string; clearedCount: number } {
    const db = getDb();
    const clearedCount = this.countFailed();
    const row = db.prepare("SELECT datetime('now') as now_ts").get() as { now_ts: string };
    // Store timestamp so rows created at or before now are ignored;
    // also bump by ensuring future jobs in the same second get created_at >= ignoredBefore?
    // Wait: SQLite datetime('now') has 1-second resolution; to be safe, store 1s earlier?
    // No — better: exclude strictly by saving the current MAX(created_at) among existing pending/failed rows!
    const maxRow = db
      .prepare("SELECT MAX(created_at) as max_ts FROM print_jobs WHERE status IN ('pending','failed')")
      .get() as { max_ts: string | null };
    const cutoff = maxRow?.max_ts || row.now_ts;
    this.settings.set(IGNORED_BEFORE_KEY, cutoff);
    logger.info(`[print] Ignored ${clearedCount} old failed/pending jobs up to ${cutoff} (no rows deleted)`);
    return { ignoredBefore: cutoff, clearedCount };
  }

  /** Manually reprint / retry a specific job (ignores cutoff since user clicked it explicitly) */
  async retryJob(id: string): Promise<PrintJobRow | null> {
    const db = getDb();
    db.prepare(
      "UPDATE print_jobs SET status = 'pending', updated_at = datetime('now') WHERE id = ?"
    ).run(id);
    await this.processQueue({ includeJobId: id });
    return this.getJob(id);
  }

  /**
   * Process every pending job FIFO (skipping stale jobs <= print_jobs_ignored_before
   * so old queued jobs never suddenly burst-print when the printer recovers).
   * Concurrent calls wait on the active run and re-drain cleanly.
   */
  async processQueue(options?: { includeJobId?: string }): Promise<void> {
    if (this.processing) {
      this.rerunRequested = true;
      await this.processingPromise;
      if (this.rerunRequested) {
        this.rerunRequested = false;
        return this.processQueue(options);
      }
      return;
    }

    this.processing = true;
    const run = async () => {
      const db = getDb();
      try {
        for (;;) {
          const ignoredBefore = this.getIgnoredBefore();
          const job = options?.includeJobId
            ? ((db
                .prepare("SELECT * FROM print_jobs WHERE status = 'pending' AND id = ? LIMIT 1")
                .get(options.includeJobId) as PrintJobRow | undefined) ||
              (ignoredBefore
                ? (db
                    .prepare(
                      "SELECT * FROM print_jobs WHERE status = 'pending' AND created_at > ? ORDER BY created_at LIMIT 1"
                    )
                    .get(ignoredBefore) as PrintJobRow | undefined)
                : (db
                    .prepare("SELECT * FROM print_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 1")
                    .get() as PrintJobRow | undefined)))
            : ignoredBefore
            ? (db
                .prepare(
                  "SELECT * FROM print_jobs WHERE status = 'pending' AND created_at > ? ORDER BY created_at LIMIT 1"
                )
                .get(ignoredBefore) as PrintJobRow | undefined)
            : (db
                .prepare("SELECT * FROM print_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 1")
                .get() as PrintJobRow | undefined);

          if (!job) break;

          db.prepare(
            "UPDATE print_jobs SET status = 'printing', updated_at = datetime('now') WHERE id = ?"
          ).run(job.id);
          logger.info(`[print] Processing job ${job.id} (type=${job.type}, attempt=${job.attempts + 1})`);

          try {
            const html = this.buildHtml(job.type, JSON.parse(job.data_json));
            const config = this.getConfig();
            const device =
              job.type === 'kitchen'
                ? config.kitchen_printer || config.receipt_printer
                : config.receipt_printer;
            if (!device) throw new Error('لا توجد طابعة مضبوطة في الإعدادات');

            logger.info(`[print] Dispatching job ${job.id} -> device="${device}", method=${config.print_method}, paper=${config.paper_width}`);

            if (this.executeJob) {
              await this.executeJob(job, html, device, config);
            } else {
              await this.sendToPrinter(job, html, device, config);
            }

            db.prepare(
              "UPDATE print_jobs SET status = 'done', last_error = NULL, updated_at = datetime('now') WHERE id = ?"
            ).run(job.id);
            logger.info(`[print] Job DONE: ${job.type} (${job.id})`);
          } catch (err) {
            const attempts = job.attempts + 1;
            const msg = err instanceof Error ? err.message : String(err);
            db.prepare(
              "UPDATE print_jobs SET status = 'failed', attempts = ?, last_error = ?, updated_at = datetime('now') WHERE id = ?"
            ).run(attempts, msg, job.id);
            logger.error(`[print] Job FAILED (${job.id}): ${msg}`);
            this.notifyRenderer('print:failed', {
              jobId: job.id,
              type: job.type,
              error: msg,
              errorAr: translatePrintError(msg),
            });
          }
        }
      } finally {
        this.processing = false;
        this.processingPromise = null;
      }
    };

    this.processingPromise = run();
    await this.processingPromise;
    if (this.rerunRequested) {
      this.rerunRequested = false;
      await this.processQueue(options);
    }
  }

  // ---------------- Physical send ----------------
  /**
   * Build ESC/POS raster buffer using node-thermal-printer without needing the
   * missing native `printer` npm package, then send via Windows WinSpool RAW.
   */
  private async sendEscPosRaster(html: string, deviceName: string, config: PrintConfig): Promise<void> {
    const { ThermalPrinter, PrinterTypes } = await import('node-thermal-printer');
    const raster = await renderHtmlToPngFile(html, config.paper_width);
    try {
      // Use dummy file interface ONLY to generate the pure ESC/POS binary buffer
      const printer = new ThermalPrinter({
        type: PrinterTypes.EPSON,
        interface: 'file://./__agina_buffer_only__',
        width: config.paper_width === '58mm' ? 32 : 48,
        removeSpecialCharacters: false,
      });
      await printer.printImage(raster.pngPath);
      printer.newLine();
      printer.cut();
      const rawBuffer = printer.getBuffer();
      if (!rawBuffer || rawBuffer.length === 0) {
        throw new Error('فشل توليد بيانات ESC/POS من صورة الإيصال');
      }
      logger.info(`[print] ESC/POS buffer generated: ${rawBuffer.length} bytes (${config.paper_width})`);
      await sendRawBytesToWindowsPrinter(rawBuffer, deviceName);
    } finally {
      try {
        if (fs.existsSync(raster.pngPath)) fs.unlinkSync(raster.pngPath);
      } catch (cleanupErr) {
        logger.warn(`[print] Failed to remove temp print image ${raster.pngPath}: ${cleanupErr}`);
      }
    }
  }

  async sendToPrinter(_job: PrintJobRow, html: string, deviceName: string, config: PrintConfig): Promise<void> {
    const { BrowserWindow } = await getElectron();
    if (BrowserWindow.getAllWindows().length === 0 && !process.versions.electron) {
      throw new Error('الطباعة متاحة فقط داخل تطبيق إلكترون');
    }

    if (config.print_method === 'windows_driver') {
      logger.info(`[print] Transport: windows_driver -> "${deviceName}"`);
      await printHtmlViaDriver(html, deviceName, config.paper_width);
      return;
    }

    if (config.print_method === 'escpos_raw') {
      logger.info(`[print] Transport: escpos_raw (strict, no fallback) -> "${deviceName}"`);
      await this.sendEscPosRaster(html, deviceName, config);
      return;
    }

    // Default: thermal_raster with logged fallback to Windows driver
    try {
      logger.info(`[print] Transport: thermal_raster -> "${deviceName}"`);
      await this.sendEscPosRaster(html, deviceName, config);
      logger.info(`[print] Thermal raster sent OK to "${deviceName}"`);
    } catch (err) {
      logger.warn(`[print] Thermal raster failed (${err}), falling back to Windows driver`);
      await printHtmlViaDriver(html, deviceName, config.paper_width);
    }
  }

  async openCashDrawer(): Promise<void> {
    const config = this.getConfig();
    const device = config.receipt_printer;
    if (!device) throw new Error('لا توجد طابعة إيصالات مضبوطة لفتح الدرج');
    const { ThermalPrinter, PrinterTypes } = await import('node-thermal-printer');
    const printer = new ThermalPrinter({
      type: PrinterTypes.EPSON,
      interface: 'file://./__agina_buffer_only__',
    });
    printer.openCashDrawer();
    const rawBuffer = printer.getBuffer();
    if (!rawBuffer || rawBuffer.length === 0) {
      throw new Error('فشل توليد إشارة فتح درج الكاشير');
    }
    await sendRawBytesToWindowsPrinter(rawBuffer, device);
    logger.info(`[print] Cash drawer pulse sent (${device})`);
  }

  // ---------------- Diagnostics ----------------
  async getDiagnostics(limit = 15): Promise<PrintDiagnostics> {
    const db = getDb();
    const config = this.getConfig();
    const availablePrinters = await listPrintersDetailed();
    const names = availablePrinters.map((p) => p.name);
    const ignoredBefore = this.getIgnoredBefore();

    const totalFailedRow = db
      .prepare("SELECT COUNT(*) as c FROM print_jobs WHERE status = 'failed'")
      .get() as { c: number };
    const pendingRow = ignoredBefore
      ? (db
          .prepare("SELECT COUNT(*) as c FROM print_jobs WHERE status = 'pending' AND created_at > ?")
          .get(ignoredBefore) as { c: number })
      : (db
          .prepare("SELECT COUNT(*) as c FROM print_jobs WHERE status = 'pending'")
          .get() as { c: number });

    const lastFailed = db
      .prepare(
        "SELECT last_error FROM print_jobs WHERE status = 'failed' AND last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1"
      )
      .get() as { last_error: string } | undefined;

    const recentJobs = this.listJobs(limit);
    const lastError = lastFailed?.last_error ?? null;

    return {
      config,
      availablePrinters,
      savedReceiptPrinterFound: Boolean(config.receipt_printer && names.includes(config.receipt_printer)),
      savedKitchenPrinterFound: !config.kitchen_printer || names.includes(config.kitchen_printer),
      failedCount: this.countFailed(),
      totalFailedAllTime: totalFailedRow.c,
      pendingCount: pendingRow.c,
      ignoredBefore,
      lastError,
      lastErrorAr: lastError ? translatePrintError(lastError) : null,
      recentJobs,
    };
  }

  // ---------------- Document builders ----------------
  resolveLogoPath(): string | null {
    const custom = this.settings.get('restaurant_logo_path');
    if (custom && typeof custom === 'string' && fs.existsSync(custom)) return custom;
    const candidates = [
      path.join(process.cwd(), 'assets', 'images', 'logo.jpg'),
      path.join(__dirname, '..', '..', 'assets', 'images', 'logo.jpg'),
      typeof process.resourcesPath === 'string'
        ? path.join(process.resourcesPath, 'assets', 'images', 'logo.jpg')
        : '',
    ].filter(Boolean);
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) return p;
      } catch {
        // try next
      }
    }
    return null;
  }

  buildHtml(type: PrintDocType, data: Record<string, unknown>): string {
    switch (type) {
      case 'receipt':
        return renderReceiptHtml(data as unknown as ReceiptData);
      case 'kitchen':
        return renderKitchenHtml(data as never);
      case 'delivery_slip':
        return renderDeliverySlipHtml(data as never);
      case 'shift_report':
        return renderShiftReportHtml(data as never);
      case 'drawer_slip':
        return renderDrawerSlipHtml(data as never);
      case 'test':
        return renderTestHtml(this.getRestaurantInfo(), this.resolveLogoPath());
      default:
        return `<html dir="rtl" lang="ar"><body><pre>${JSON.stringify(data)}</pre></body></html>`;
    }
  }

  /**
   * Test print (Section 10.4): waits for the exact queued job and returns
   * its REAL outcome (never reports success if printing failed!).
   */
  async testPrint(): Promise<TestPrintResult> {
    const started = Date.now();
    const config = this.getConfig();
    const db = getDb();
    const id = uuidv4();
    db.prepare(
      "INSERT INTO print_jobs (id, type, order_id, data_json, status, attempts, created_at, updated_at) VALUES (?, 'test', NULL, '{}', 'pending', 0, datetime('now'), datetime('now'))"
    ).run(id);
    logger.info(`[print] Test print queued (${id}) -> device="${config.receipt_printer}", method=${config.print_method}`);

    await this.processQueue({ includeJobId: id });
    const row = this.getJob(id);
    const durationMs = Date.now() - started;

    if (!row || row.status !== 'done') {
      const error = row?.last_error || 'لم تكتمل مهمة الطباعة التجريبية';
      return {
        success: false,
        jobId: id,
        status: 'failed',
        error,
        errorAr: translatePrintError(error),
        deviceName: config.receipt_printer,
        method: config.print_method,
        durationMs,
      };
    }

    return {
      success: true,
      jobId: id,
      status: 'done',
      error: null,
      errorAr: null,
      deviceName: config.receipt_printer,
      method: config.print_method,
      durationMs,
    };
  }

  private notifyRenderer(channel: string, payload: unknown): void {
    getElectron()
      .then(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) {
            win.webContents.send(channel, payload);
          }
        }
      })
      .catch(() => undefined);
  }
}

/**
 * Lazy Electron import so unit tests (plain Node) can use this service
 * with an injected executeJob without loading Electron APIs.
 */
async function getElectron(): Promise<typeof import('electron')> {
  const electron = await import('electron');
  if (typeof electron === 'string') {
    throw new Error('Electron APIs are not available in Node test mode');
  }
  return electron as unknown as typeof import('electron');
}
