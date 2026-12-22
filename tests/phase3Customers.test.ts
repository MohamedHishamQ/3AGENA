/**
 * Agina POS - Phase 3 Customers & Search Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { initDatabase, closeDatabase } from '../electron/db/connection';
import { runMigrations } from '../electron/db/migrations';
import { UserService } from '../electron/services/user.service';
import { ShiftService } from '../electron/services/shift.service';
import { OrderService } from '../electron/services/order.service';
import { CustomersService } from '../electron/services/customers.service';

describe('Phase 3: Customers, Multiple Phones & Search', () => {
  let tmpDir: string;
  let ownerId: string;
  let shiftId: string;
  let customers: CustomersService;
  let orders: OrderService;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agina-p3-'));
    initDatabase(path.join(tmpDir, 'test.db'));
    runMigrations();
    const users = new UserService();
    const shifts = new ShiftService();
    customers = new CustomersService();
    orders = new OrderService();

    ownerId = users.setupOwner('المالك', '1234').id;
    shiftId = shifts.openShift(ownerId, 10000).id;
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('prevents duplicate phone numbers across primary and extra_phones and normalizes Arabic-Indic digits', () => {
    const c1 = customers.create(ownerId, {
      name: 'أحمد حسن',
      phone: '٠١٠ ١١١١-٢٢٢٢',
      extra_phones: ['01133334444'],
      address: '10 شارع الهرم',
      area: 'الهرم',
      notes: 'بدون شطة',
    });

    expect(c1.phone).toBe('01011112222');
    expect(c1.extra_phones).toEqual(['01133334444']);
    expect(c1.default_address).toBe('10 شارع الهرم');
    expect(c1.default_area).toBe('الهرم');

    // Duplicate against primary phone
    expect(() =>
      customers.create(ownerId, { name: 'عميل مكرر 1', phone: '01011112222' })
    ).toThrow();

    // Duplicate against extra phone
    expect(() =>
      customers.create(ownerId, { name: 'عميل مكرر 2', phone: '٠١١٣٣٣٣٤٤٤٤' })
    ).toThrow();

    // Create another customer and try updating their phone to collide
    const c2 = customers.create(ownerId, { name: 'سارة علي', phone: '01255556666' });
    expect(() =>
      customers.update(ownerId, c2.id, { phone: '01133334444' })
    ).toThrow();
    expect(() =>
      customers.update(ownerId, c2.id, { extra_phones: ['01011112222'] })
    ).toThrow();

    // Updating self with own phone is allowed
    const updated = customers.update(ownerId, c1.id, { notes: 'يفضل الدفع نقدي' });
    expect(updated.notes).toBe('يفضل الدفع نقدي');
  });

  it('supports fast partial search on name, primary phone, and extra phones', () => {
    customers.create(ownerId, {
      name: 'محمود عبد الله',
      phone: '01099887766',
      extra_phones: ['01511223344'],
      address: 'المعادي',
      area: 'المعادي',
    });

    expect(customers.search('مح')).toHaveLength(1);
    expect(customers.search('9988')).toHaveLength(1);
    expect(customers.search('112233')).toHaveLength(1);
    expect(customers.search('٠١٥١١')).toHaveLength(1);
    expect(customers.findByPhone('01511223344')?.name).toBe('محمود عبد الله');
  });

  it('enforces mandatory name/phone/address for delivery and allows optional customer for takeaway', () => {
    // Missing name -> throws
    expect(() =>
      orders.createOrder({
        type: 'delivery',
        shift_id: shiftId,
        user_id: ownerId,
        customer_phone: '01011112222',
        delivery_address: 'شارع 9',
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      })
    ).toThrow();

    // Missing phone -> throws
    expect(() =>
      orders.createOrder({
        type: 'delivery',
        shift_id: shiftId,
        user_id: ownerId,
        customer_name: 'عميل',
        delivery_address: 'شارع 9',
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      })
    ).toThrow();

    // Missing address -> throws
    expect(() =>
      orders.createOrder({
        type: 'delivery',
        shift_id: shiftId,
        user_id: ownerId,
        customer_name: 'عميل',
        customer_phone: '01011112222',
        lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      })
    ).toThrow();

    // Takeaway WITHOUT customer succeeds
    const tw1 = orders.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: shiftId,
      user_id: ownerId,
      lines: [{ name_snapshot: 'فطير', unit_price_snapshot: 5000, qty: 1 }],
      payments: [{ method: 'cash', amount: 5000, received: 5000, change: 0 }],
    });
    expect(tw1.orderId).toBeTruthy();

    // Takeaway WITH customer auto-creates and links customer + order history
    orders.createOrder({
      type: 'takeaway',
      status: 'paid',
      shift_id: shiftId,
      user_id: ownerId,
      customer_name: 'كريم تيك أواي',
      customer_phone: '01077778888',
      lines: [{ name_snapshot: 'بيتزا', unit_price_snapshot: 7000, qty: 1 }],
      payments: [{ method: 'cash', amount: 7000, received: 7000, change: 0 }],
    });

    const linked = customers.findByPhone('01077778888');
    expect(linked).not.toBeNull();
    expect(linked!.order_count).toBe(1);

    const hist = customers.getOrderHistory(linked!.id);
    expect(hist).toHaveLength(1);
    expect(hist[0].order_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(hist[0].daily_number).toBeGreaterThan(0);
  });
});
