/**
 * Agina POS - Dining IPC Handlers (tables, delivery zones, drivers, customers)
 */

import { TablesService } from '../services/tables.service';
import { DeliveryService } from '../services/delivery.service';
import { CustomersService } from '../services/customers.service';
import { SessionService } from '../services/session.service';
import { guardedHandle } from './permissions';

export function registerDiningHandlers(): void {
  const tablesService = new TablesService();
  const deliveryService = new DeliveryService();
  const customersService = new CustomersService();

  // Tables
  guardedHandle('tables:list', () => {
    return tablesService.list();
  });
  guardedHandle('tables:create', (_e, name: string, zone?: string) => {
    return tablesService.create(name, zone);
  });
  guardedHandle('tables:update', (_e, id: string, updates: { name?: string; zone?: string; sort_order?: number }) => {
    tablesService.update(id, updates);
    return { success: true };
  });
  guardedHandle('tables:delete', (_e, id: string) => {
    tablesService.delete(id);
    return { success: true };
  });

  // Delivery zones & drivers
  guardedHandle('delivery:listZones', (_e, activeOnly: boolean = true) => {
    return deliveryService.listZones(activeOnly);
  });
  guardedHandle('delivery:createZone', (_e, name: string, fee: number) => {
    return deliveryService.createZone(name, fee);
  });
  guardedHandle('delivery:updateZone', (_e, id: string, updates: { name?: string; fee?: number; active?: number }) => {
    deliveryService.updateZone(id, updates);
    return { success: true };
  });
  guardedHandle('delivery:listDrivers', (_e, activeOnly: boolean = true) => {
    return deliveryService.listDrivers(activeOnly);
  });
  guardedHandle('delivery:createDriver', (_e, name: string, phone?: string) => {
    return deliveryService.createDriver(name, phone);
  });
  guardedHandle('delivery:updateDriver', (_e, id: string, updates: { name?: string; phone?: string; active?: number }) => {
    deliveryService.updateDriver(id, updates);
    return { success: true };
  });

  // Customers
  guardedHandle('customers:findByPhone', (_e, phone: string) => {
    return customersService.findByPhone(phone);
  });
  guardedHandle('customers:search', (_e, query: string) => {
    return customersService.search(query);
  });
  guardedHandle('customers:getAddresses', (_e, customerId: string) => {
    return customersService.getAddresses(customerId);
  });
  guardedHandle('customers:list', () => {
    return customersService.list();
  });
  guardedHandle(
    'customers:create',
    (
      _e,
      data: {
        name: string;
        phone?: string | null;
        extra_phones?: string[] | string | null;
        address?: string | null;
        area?: string | null;
        notes?: string | null;
      }
    ) => {
      const session = SessionService.getSession()!;
      return customersService.create(session.id, data);
    }
  );
  guardedHandle(
    'customers:update',
    (
      _e,
      _userId: string,
      id: string,
      updates: {
        name?: string;
        phone?: string | null;
        extra_phones?: string[] | string | null;
        notes?: string | null;
        address?: string | null;
        area?: string | null;
      }
    ) => {
      const session = SessionService.getSession()!;
      return customersService.update(session.id, id, updates);
    }
  );
  guardedHandle('customers:getOrderHistory', (_e, customerId: string) => {
    return customersService.getOrderHistory(customerId);
  });
}
