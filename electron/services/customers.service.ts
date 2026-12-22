/**
 * Agina POS - Customers Service (Phase D + Phase 3)
 *
 * Manages customers with multiple phones, default address/area, notes,
 * fast partial search, duplicate phone prevention (without breaking any
 * legacy duplicate rows in SQL), and customer order history.
 */

import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../db/connection';
import { logger } from './logger';
import { AuditService } from './audit.service';

export interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  extra_phones: string[];
  notes: string | null;
  order_count: number;
  last_order_at: string | null;
  default_address?: string | null;
  default_area?: string | null;
}

export interface CustomerAddressRow {
  id: string;
  customer_id: string;
  address: string;
  area: string | null;
  is_default: number;
}

interface RawCustomerRow {
  id: string;
  name: string;
  phone: string | null;
  extra_phones?: string | null;
  notes: string | null;
  order_count: number;
  last_order_at: string | null;
  default_address?: string | null;
  default_area?: string | null;
}

/**
 * Normalize Arabic-Indic/Persian digits and strip formatting characters.
 */
export function normalizePhone(raw?: string | null): string | null {
  if (!raw) return null;
  const converted = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\s\-()+\.]/g, '')
    .trim();
  return converted.length > 0 ? converted : null;
}

export function parseExtraPhones(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Set<string>();
    for (const item of parsed) {
      const n = normalizePhone(typeof item === 'string' ? item : String(item ?? ''));
      if (n) unique.add(n);
    }
    return Array.from(unique);
  } catch {
    return [];
  }
}

export function normalizeExtraPhonesInput(list?: string[] | string | null, primaryPhone?: string | null): string[] {
  const arr = Array.isArray(list)
    ? list
    : typeof list === 'string'
      ? list.split(/[,،;\n]+/)
      : [];
  const primary = normalizePhone(primaryPhone);
  const out = new Set<string>();
  for (const item of arr) {
    const n = normalizePhone(item);
    if (n && n !== primary) out.add(n);
  }
  return Array.from(out);
}

const CUSTOMER_SELECT_WITH_DEFAULT_ADDR = `
  SELECT
    c.id, c.name, c.phone, c.extra_phones, c.notes, c.order_count, c.last_order_at,
    (SELECT a.address FROM customer_addresses a WHERE a.customer_id = c.id ORDER BY a.is_default DESC, a.created_at DESC LIMIT 1) as default_address,
    (SELECT a.area FROM customer_addresses a WHERE a.customer_id = c.id ORDER BY a.is_default DESC, a.created_at DESC LIMIT 1) as default_area
  FROM customers c
`;

function hydrateCustomer(row: RawCustomerRow): CustomerRow {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    extra_phones: parseExtraPhones(row.extra_phones),
    notes: row.notes,
    order_count: row.order_count,
    last_order_at: row.last_order_at,
    default_address: row.default_address ?? null,
    default_area: row.default_area ?? null,
  };
}

export class CustomersService {
  private audit = new AuditService();

  /**
   * Check whether any provided phone number already belongs to another active customer.
   */
  private findDuplicateOwner(phones: string[], excludeId?: string): CustomerRow | null {
    const normalizedTargets = new Set(
      phones.map((p) => normalizePhone(p)).filter((p): p is string => !!p)
    );
    if (normalizedTargets.size === 0) return null;

    const db = getDb();
    const rows = db
      .prepare(`${CUSTOMER_SELECT_WITH_DEFAULT_ADDR} WHERE c.deleted_at IS NULL`)
      .all() as RawCustomerRow[];

    for (const r of rows) {
      if (excludeId && r.id === excludeId) continue;
      const p = normalizePhone(r.phone);
      if (p && normalizedTargets.has(p)) return hydrateCustomer(r);
      const extras = parseExtraPhones(r.extra_phones);
      if (extras.some((e) => normalizedTargets.has(e))) return hydrateCustomer(r);
    }
    return null;
  }

  /**
   * Find a customer by exact primary or extra phone (Arabic/Western digits normalized).
   */
  findByPhone(phone: string): CustomerRow | null {
    const db = getDb();
    const norm = normalizePhone(phone);
    if (!norm) return null;

    const direct = db
      .prepare(`${CUSTOMER_SELECT_WITH_DEFAULT_ADDR} WHERE c.phone = ? AND c.deleted_at IS NULL LIMIT 1`)
      .get(norm) as RawCustomerRow | undefined;
    if (direct) return hydrateCustomer(direct);

    // Fallback scan for formatted legacy numbers or extra_phones
    const rawTrim = phone.trim();
    const exactRaw = db
      .prepare(`${CUSTOMER_SELECT_WITH_DEFAULT_ADDR} WHERE c.phone = ? AND c.deleted_at IS NULL LIMIT 1`)
      .get(rawTrim) as RawCustomerRow | undefined;
    if (exactRaw) return hydrateCustomer(exactRaw);

    const candidates = db
      .prepare(`${CUSTOMER_SELECT_WITH_DEFAULT_ADDR} WHERE c.deleted_at IS NULL AND (c.extra_phones LIKE ? OR c.phone LIKE ?) LIMIT 50`)
      .all(`%${norm}%`, `%${norm.slice(-6)}%`) as RawCustomerRow[];
    for (const r of candidates) {
      if (normalizePhone(r.phone) === norm || parseExtraPhones(r.extra_phones).includes(norm)) {
        return hydrateCustomer(r);
      }
    }
    return null;
  }

  /**
   * Get single customer by ID.
   */
  getById(id: string): CustomerRow | null {
    const db = getDb();
    const row = db
      .prepare(`${CUSTOMER_SELECT_WITH_DEFAULT_ADDR} WHERE c.id = ? AND c.deleted_at IS NULL`)
      .get(id) as RawCustomerRow | undefined;
    return row ? hydrateCustomer(row) : null;
  }

  /**
   * Fast live partial search by name, primary phone, or extra phones.
   */
  search(query: string): CustomerRow[] {
    const db = getDb();
    const trimmed = (query || '').trim();
    if (!trimmed) return this.list();
    const norm = normalizePhone(trimmed);
    const nameLike = `%${trimmed}%`;
    const phoneLike = norm ? `%${norm}%` : nameLike;

    const rows = db
      .prepare(`
        ${CUSTOMER_SELECT_WITH_DEFAULT_ADDR}
        WHERE c.deleted_at IS NULL
          AND (c.name LIKE ? OR c.phone LIKE ? OR c.extra_phones LIKE ?)
        ORDER BY c.last_order_at DESC, c.created_at DESC
        LIMIT 50
      `)
      .all(nameLike, phoneLike, phoneLike) as RawCustomerRow[];

    return rows.map(hydrateCustomer);
  }

  /**
   * Get the saved addresses of a customer.
   */
  getAddresses(customerId: string): CustomerAddressRow[] {
    const db = getDb();
    return db
      .prepare(`
        SELECT id, customer_id, address, area, is_default
        FROM customer_addresses
        WHERE customer_id = ?
        ORDER BY is_default DESC, created_at DESC
      `)
      .all(customerId) as CustomerAddressRow[];
  }

  /**
   * Save or update the default address of a customer.
   */
  private upsertDefaultAddress(customerId: string, address?: string | null, area?: string | null): void {
    const cleanAddr = (address || '').trim();
    if (!cleanAddr) return;
    const db = getDb();
    const now = new Date().toISOString();
    const existing = this.getAddresses(customerId).find((a) => a.address === cleanAddr);
    if (!existing) {
      db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(customerId);
      db.prepare(`
        INSERT INTO customer_addresses (id, customer_id, address, area, label, is_default, created_at)
        VALUES (lower(hex(randomblob(16))), ?, ?, ?, NULL, 1, ?)
      `).run(customerId, cleanAddr, area || null, now);
    } else if (existing.area !== (area || null)) {
      db.prepare('UPDATE customer_addresses SET area = ?, is_default = 1 WHERE id = ?').run(area || null, existing.id);
      db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ? AND id != ?').run(customerId, existing.id);
    }
  }

  /**
   * Create a new customer with duplicate phone validation.
   */
  create(
    userId: string,
    data: {
      name: string;
      phone?: string | null;
      extra_phones?: string[] | string | null;
      address?: string | null;
      area?: string | null;
      notes?: string | null;
    }
  ): CustomerRow {
    const name = (data.name || '').trim();
    if (!name) throw new Error('اسم العميل مطلوب');

    const phone = normalizePhone(data.phone);
    const extraPhones = normalizeExtraPhonesInput(data.extra_phones, phone);
    const allPhones = [phone, ...extraPhones].filter((p): p is string => !!p);

    if (allPhones.length > 0) {
      const dup = this.findDuplicateOwner(allPhones);
      if (dup) {
        throw new Error(`رقم الهاتف مسجل بالفعل للعميل: ${dup.name}`);
      }
    }

    const db = getDb();
    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO customers (id, name, phone, extra_phones, notes, order_count, last_order_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)
    `).run(
      id,
      name,
      phone,
      extraPhones.length > 0 ? JSON.stringify(extraPhones) : null,
      data.notes?.trim() || null,
      now,
      now
    );

    if (data.address) {
      this.upsertDefaultAddress(id, data.address, data.area);
    }

    this.audit.log(userId, 'customer_created', 'customers', id, { name, phone, extra_phones: extraPhones });
    logger.info(`Customer created: ${name} (${phone || 'no phone'})`);
    return this.getById(id)!;
  }

  /**
   * Upsert a customer from a delivery or takeaway/dine-in order form.
   * Matches on normalized phone (primary or extra); otherwise creates a new record.
   * Also saves/updates the default address if provided.
   */
  upsertFromDelivery(
    data: { name: string; phone?: string | null; address?: string | null; area?: string | null },
    userId: string
  ): CustomerRow {
    const db = getDb();
    const name = (data.name || '').trim();
    const phone = normalizePhone(data.phone);

    let customer = phone ? this.findByPhone(phone) : null;
    const now = new Date().toISOString();

    if (customer) {
      if (name && name !== customer.name) {
        db.prepare('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?').run(name, now, customer.id);
      }
    } else {
      const id = uuidv4();
      db.prepare(`
        INSERT INTO customers (id, name, phone, extra_phones, order_count, last_order_at, created_at, updated_at)
        VALUES (?, ?, ?, NULL, 0, NULL, ?, ?)
      `).run(id, name || phone || 'عميل', phone, now, now);
      customer = {
        id,
        name: name || phone || 'عميل',
        phone,
        extra_phones: [],
        notes: null,
        order_count: 0,
        last_order_at: null,
      };
      this.audit.log(userId, 'customer_created', 'customers', id, { name: customer.name, phone });
      logger.info(`Customer created: ${customer.name} (${phone || 'no phone'})`);
    }

    this.upsertDefaultAddress(customer.id, data.address, data.area);
    return this.getById(customer.id) || customer;
  }

  /**
   * Increment order statistics when an order is paid.
   * Called exactly once per order per transition to paid.
   */
  recordOrderPaid(customerId: string): void {
    const db = getDb();
    db.prepare(`
      UPDATE customers
      SET order_count = order_count + 1, last_order_at = datetime('now')
      WHERE id = ?
    `).run(customerId);
  }

  /**
   * List all customers (management screen).
   */
  list(): CustomerRow[] {
    const db = getDb();
    const rows = db
      .prepare(`
        ${CUSTOMER_SELECT_WITH_DEFAULT_ADDR}
        WHERE c.deleted_at IS NULL
        ORDER BY c.last_order_at DESC, c.created_at DESC
        LIMIT 500
      `)
      .all() as RawCustomerRow[];
    return rows.map(hydrateCustomer);
  }

  /**
   * Update customer name, phone(s), notes, and optional default address/area.
   * Prevents duplicate phone numbers across active customers.
   */
  update(
    userId: string,
    id: string,
    updates: {
      name?: string;
      phone?: string | null;
      extra_phones?: string[] | string | null;
      notes?: string | null;
      address?: string | null;
      area?: string | null;
    }
  ): CustomerRow {
    const db = getDb();
    const existing = this.getById(id);
    if (!existing) throw new Error('العميل غير موجود');

    const nextName = updates.name !== undefined ? updates.name.trim() : existing.name;
    if (!nextName) throw new Error('اسم العميل مطلوب');

    const nextPhone = updates.phone !== undefined ? normalizePhone(updates.phone) : existing.phone;
    const nextExtraPhones =
      updates.extra_phones !== undefined
        ? normalizeExtraPhonesInput(updates.extra_phones, nextPhone)
        : existing.extra_phones.filter((p) => p !== nextPhone);

    const allPhones = [nextPhone, ...nextExtraPhones].filter((p): p is string => !!p);
    if (allPhones.length > 0) {
      const dup = this.findDuplicateOwner(allPhones, id);
      if (dup) {
        throw new Error(`رقم الهاتف مسجل بالفعل للعميل: ${dup.name}`);
      }
    }

    const nextNotes = updates.notes !== undefined ? (updates.notes?.trim() || null) : existing.notes;

    db.prepare(`
      UPDATE customers
      SET name = ?, phone = ?, extra_phones = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      nextName,
      nextPhone,
      nextExtraPhones.length > 0 ? JSON.stringify(nextExtraPhones) : null,
      nextNotes,
      id
    );

    if (updates.address !== undefined && updates.address && updates.address.trim()) {
      this.upsertDefaultAddress(id, updates.address, updates.area ?? existing.default_area);
    }

    this.audit.log(userId, 'customer_updated', 'customers', id, {
      name: nextName,
      phone: nextPhone,
      extra_phones: nextExtraPhones,
    });
    return this.getById(id)!;
  }

  /**
   * Order history for a specific customer (always includes order_date with daily_number).
   */
  getOrderHistory(customerId: string): Array<{
    id: string;
    daily_number: number;
    order_date: string;
    type: string;
    status: string;
    total: number;
    delivery_area: string | null;
    delivery_address: string | null;
    created_at: string;
    paid_at: string | null;
  }> {
    const db = getDb();
    return db
      .prepare(`
        SELECT
          id, daily_number,
          substr(created_at, 1, 10) as order_date,
          type, status, total, delivery_area, delivery_address, created_at, paid_at
        FROM orders
        WHERE customer_id = ? AND deleted_at IS NULL
        ORDER BY created_at DESC
        LIMIT 100
      `)
      .all(customerId) as Array<{
      id: string;
      daily_number: number;
      order_date: string;
      type: string;
      status: string;
      total: number;
      delivery_area: string | null;
      delivery_address: string | null;
      created_at: string;
      paid_at: string | null;
    }>;
  }
}
