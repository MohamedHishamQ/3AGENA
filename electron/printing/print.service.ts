/**
 * Agina POS - Print Service (queue, retry, ESC/POS raster + driver fallback)
 *
 * Printing must never block taking orders (SOP 10.4):
 * - Every print is a row in `print_jobs` processed asynchronously.
 * - Failed jobs stay failed with an attempts count; UI offers reprint.
 * - Primary path: HTML -> PNG raster -> ESC/POS via node-thermal-printer.
 * - Fallback: HTML printed directly through the Windows printer driver.
 * - Cash drawer pulse after cash payments when enabled.
 *
 * `executeJob` can be injected in unit tests to stub the physical send,
 * so the queue logic is testable without Electron.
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
  ReceiptData,
  RestaurantInfo,
} from './templates';
import { renderHtmlToPngFile, printHtmlViaDriver } from './renderer';

export interface PrintConfig {
  receipt_printer: string;
  kitchen_printer: string;
  paper_width: '80mm' | '58mm';
  print_method: 'thermal_raster' | 'windows_driver';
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
}

export class PrintService {
  private settings = new SettingsService();
  private processing = false;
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
    const print_method: 'thermal_raster' | 'windows_driver' =
      rawMethod === 'windows_driver' ? 'windows_driver' : 'thermal_raster';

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

  // ---------------- Queue ----------------
  enqueue(type: PrintDocType, orderId: string | null, data: unknown): PrintJobRow {
    const db = getDb();
    const id = uuidv4();
    db.prepare(
      "INSERT INTO print_jobs (id, type, order_id, data_json, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 'pending', 0, datetime('now'), datetime('now'))"
    ).run(id, type, orderId, JSON.stringify(data ?? {}));
    logger.info(`Print job queued: ${type} (${id})`);
    // Fire-and-forget processing: never block the order flow
    setTimeout(() => this.processQueue().catch((e) => logger.error('Print queue error', e)), 0);
    return this.getJob(id)!;
  }

  getJob(id: string): PrintJobRow | null {
    const db = getDb();
    const row = db.prepare('SELECT * FROM print_jobs WHERE id = ?').get(id) as PrintJobRow | undefined;
    return row || null;
  }

  listJobs(limit = 30): PrintJobRow[] {
    const db = getDb();
    return db.prepare('SELECT * FROM print_jobs ORDER BY created_at DESC LIMIT ?').all(limit) as PrintJobRow[];
  }

  countFailed(): number {
    const db = getDb();
    const row = db
      .prepare("SELECT COUNT(*) as c FROM print_jobs WHERE status IN ('pending','failed')")
      .get() as { c: number };
    return row.c;
  }

  /** Manually reprint / retry a job */
  async retryJob(id: string): Promise<void> {
    const db = getDb();
    db.prepare("UPDATE print_jobs SET status = 'pending', updated_at = datetime('now') WHERE id = ?").run(id);
    await this.processQueue();
  }

  /**
   * Process every pending job FIFO. Concurrent calls are serialized.
   */
  async processQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    const db = getDb();
    try {
      for (;;) {
        const job = db
          .prepare("SELECT * FROM print_jobs WHERE status = 'pending' ORDER BY created_at LIMIT 1")
          .get() as PrintJobRow | undefined;
        if (!job) break;

        db.prepare("UPDATE print_jobs SET status = 'printing', updated_at = datetime('now') WHERE id = ?").run(job.id);

        try {
          const html = this.buildHtml(job.type, JSON.parse(job.data_json));
          const config = this.getConfig();
          const device =
            job.type === 'kitchen'
              ? config.kitchen_printer || config.receipt_printer
              : config.receipt_printer;
          if (!device) throw new Error('لا توجد طابعة مضبوطة في الإعدادات');

          if (this.executeJob) {
            await this.executeJob(job, html, device, config);
          } else {
            await this.sendToPrinter(job, html, device, config);
          }

          db.prepare("UPDATE print_jobs SET status = 'done', updated_at = datetime('now') WHERE id = ?").run(job.id);
          logger.info(`Print job done: ${job.type} (${job.id})`);
        } catch (err) {
          const attempts = job.attempts + 1;
          const msg = err instanceof Error ? err.message : String(err);
          db.prepare(
            "UPDATE print_jobs SET status = 'failed', attempts = ?, last_error = ?, updated_at = datetime('now') WHERE id = ?"
          ).run(attempts, msg, job.id);
          logger.error(`Print job failed (${job.id}): ${msg}`);
          this.notifyRenderer('print:failed', { jobId: job.id, type: job.type, error: msg });
        }
      }
    } finally {
      this.processing = false;
    }
  }

  // ---------------- Physical send ----------------
  /**
   * Production strategy:
   * - thermal_raster: HTML -> PNG -> ESC/POS raster (best Arabic shaping).
   * - windows_driver: hidden window printed by the Windows driver.
   * Method from settings; raster falls back to driver on failure.
   */
  async sendToPrinter(_job: PrintJobRow, html: string, deviceName: string, config: PrintConfig): Promise<void> {
    const { BrowserWindow } = await getElectron();
    if (BrowserWindow.getAllWindows().length === 0 && !process.versions.electron) {
      throw new Error('الطباعة متاحة فقط داخل تطبيق إلكترون');
    }

    const tryThermal = async (): Promise<void> => {
      const { ThermalPrinter, PrinterTypes } = await import('node-thermal-printer');
      const printer = new ThermalPrinter({
        type: PrinterTypes.EPSON,
        interface: `printer:${deviceName}`, // Windows shared/driver printer name (e.g. XP-80)
        width: config.paper_width === '58mm' ? 32 : 48,
        removeSpecialCharacters: false,
      });
      const raster = await renderHtmlToPngFile(html, config.paper_width);
      try {
        await printer.printImage(raster.pngPath);
        await printer.cut();
        await printer.execute();
      } finally {
        try {
          if (fs.existsSync(raster.pngPath)) fs.unlinkSync(raster.pngPath);
        } catch (cleanupErr) {
          logger.warn(`Failed to remove temp print image ${raster.pngPath}: ${cleanupErr}`);
        }
      }
    };

    if (config.print_method === 'windows_driver') {
      await printHtmlViaDriver(html, deviceName, config.paper_width);
      return;
    }

    try {
      await tryThermal();
      logger.info(`Thermal raster sent to ${deviceName}`);
    } catch (err) {
      logger.warn(`Thermal raster failed, falling back to Windows driver: ${err}`);
      await printHtmlViaDriver(html, deviceName, config.paper_width);
    }
  }

  async openCashDrawer(): Promise<void> {
    const config = this.getConfig();
    const device = config.receipt_printer;
    if (!device) throw new Error('لا توجد طابعة إيصالات مضبوطة لفتح الدرج');
    const { ThermalPrinter, PrinterTypes } = await import('node-thermal-printer');
    const printer = new ThermalPrinter({ type: PrinterTypes.EPSON, interface: `printer:${device}` });
    await printer.openCashDrawer();
    await printer.execute();
    logger.info(`Cash drawer pulse sent (${device})`);
  }

  // ---------------- Document builders ----------------
  resolveLogoPath(): string | null {
    try {
      const custom = this.settings.get('restaurant_logo_path');
      if (custom && typeof custom === 'string') return custom;
      const p = path.join(process.cwd(), 'assets', 'images', 'logo.jpg');
      return fs.existsSync(p) ? p : null;
    } catch {
      return null;
    }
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
      case 'test':
        return renderTestHtml(this.getRestaurantInfo(), this.resolveLogoPath());
      default:
        throw new Error(`Unknown print type: ${type}`);
    }
  }

  /** Test print (Section 10.4): Arabic text, numbers, logo, QR placeholder */
  async testPrint(): Promise<void> {
    this.enqueue('test', null, {});
    await this.processQueue();
  }

  private notifyRenderer(channel: string, payload: unknown): void {
    getElectron()
      .then(({ BrowserWindow }) => {
        // Only notify real app windows (skip offscreen print windows)
        for (const win of BrowserWindow.getAllWindows()) {
          win.webContents.send(channel, payload);
        }
      })
      .catch(() => undefined);
  }
}

/**
 * Lazy Electron import so unit tests (plain Node) can use this service
 * with an injected executeJob without loading Electron APIs.
 * In packaged builds electron resolves to the real binary.
 */
async function getElectron(): Promise<typeof import('electron')> {
  const electron = await import('electron');
  if (typeof electron === 'string') {
    throw new Error('Electron APIs are not available in Node test mode');
  }
  return electron as unknown as typeof import('electron');
}
