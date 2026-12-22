/**
 * Agina POS - Delivery Service (Zones & Drivers, Phase D read-only)
 *
 * Zones provide default delivery fees; drivers can be assigned to orders.
 * Full management screens arrive in Phase F.
 */

import { getDb } from '../db/connection';
import { logger } from './logger';

export interface DeliveryZoneRow {
  id: string;
  name: string;
  fee: number; // piasters
  active: number;
}

export interface DriverRow {
  id: string;
  name: string;
  phone: string | null;
  active: number;
}

export class DeliveryService {
  /**
   * List delivery zones with default fees
   */
  listZones(activeOnly = true): DeliveryZoneRow[] {
    const db = getDb();
    const where = activeOnly ? 'AND active = 1' : '';
    return db.prepare(`
      SELECT id, name, fee, active
      FROM delivery_zones
      WHERE deleted_at IS NULL ${where}
      ORDER BY name
    `).all() as DeliveryZoneRow[];
  }

  /**
   * Create a delivery zone
   */
  createZone(name: string, fee: number): DeliveryZoneRow {
    const db = getDb();
    const id = `zone_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    db.prepare(`
      INSERT INTO delivery_zones (id, name, fee, active, created_at, updated_at)
      VALUES (?, ?, ?, 1, datetime('now'), datetime('now'))
    `).run(id, name, fee);
    logger.info(`Delivery zone created: ${name}`);
    return this.listZones(false).find((z) => z.id === id)!;
  }

  /**
   * Update a delivery zone
   */
  updateZone(id: string, updates: { name?: string; fee?: number; active?: number }): void {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM delivery_zones WHERE id = ?').get(id) as DeliveryZoneRow | undefined;
    if (!existing) throw new Error('Delivery zone not found');
    db.prepare(
      'UPDATE delivery_zones SET name = ?, fee = ?, active = ?, updated_at = datetime(\'now\') WHERE id = ?'
    ).run(
      updates.name ?? existing.name,
      updates.fee ?? existing.fee,
      updates.active ?? existing.active,
      id
    );
  }

  /**
   * List drivers
   */
  listDrivers(activeOnly = true): DriverRow[] {
    const db = getDb();
    const where = activeOnly ? 'AND active = 1' : '';
    return db.prepare(`
      SELECT id, name, phone, active
      FROM drivers
      WHERE deleted_at IS NULL ${where}
      ORDER BY name
    `).all() as DriverRow[];
  }

  /**
   * Create a driver
   */
  createDriver(name: string, phone?: string): DriverRow {
    const db = getDb();
    const id = `drv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    db.prepare(`
      INSERT INTO drivers (id, name, phone, active, created_at, updated_at)
      VALUES (?, ?, ?, 1, datetime('now'), datetime('now'))
    `).run(id, name, phone || null);
    logger.info(`Driver created: ${name}`);
    return this.listDrivers(false).find((d) => d.id === id)!;
  }

  /**
   * Update a driver
   */
  updateDriver(id: string, updates: { name?: string; phone?: string; active?: number }): void {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM drivers WHERE id = ?').get(id) as DriverRow | undefined;
    if (!existing) throw new Error('Driver not found');
    db.prepare(
      'UPDATE drivers SET name = ?, phone = ?, active = ?, updated_at = datetime(\'now\') WHERE id = ?'
    ).run(
      updates.name ?? existing.name,
      updates.phone ?? existing.phone,
      updates.active ?? existing.active,
      id
    );
  }
}
