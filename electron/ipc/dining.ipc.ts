/**
 * Agina POS - Dining IPC Handlers (tables, delivery zones, drivers, customers)
 */

import { ipcMain } from 'electron';
import { TablesService } from '../services/tables.service';
import { DeliveryService } from '../services/delivery.service';
import { CustomersService } from '../services/customers.service';
import { requireSession, requireManagerOrOwner } from './auth-guard';

export function registerDiningHandlers(): void {
  const tablesService = new TablesService();
  const deliveryService = new DeliveryService();
  const customersService = new CustomersService();

  // Tables
  ipcMain.handle('tables:list', () => {
    requireSession();
    return tablesService.list();
  });
  ipcMain.handle('tables:create', (_e, name: string, zone?: string) => {
    requireManagerOrOwner();
    return tablesService.create(name, zone);
  });
  ipcMain.handle('tables:update', (_e, id: string, updates: { name?: string; zone?: string; sort_order?: number }) => {
    requireManagerOrOwner();
    tablesService.update(id, updates);
    return { success: true };
  });
  ipcMain.handle('tables:delete', (_e, id: string) => {
    requireManagerOrOwner();
    tablesService.delete(id);
    return { success: true };
  });

  // Delivery zones & drivers
  ipcMain.handle('delivery:listZones', (_e, activeOnly = true) => {
    requireSession();
    return deliveryService.listZones(activeOnly);
  });
  ipcMain.handle('delivery:createZone', (_e, name: string, fee: number) => {
    requireManagerOrOwner();
    return deliveryService.createZone(name, fee);
  });
  ipcMain.handle('delivery:updateZone', (_e, id: string, updates: { name?: string; fee?: number; active?: number }) => {
    requireManagerOrOwner();
    deliveryService.updateZone(id, updates);
    return { success: true };
  });
  ipcMain.handle('delivery:listDrivers', (_e, activeOnly = true) => {
    requireSession();
    return deliveryService.listDrivers(activeOnly);
  });
  ipcMain.handle('delivery:createDriver', (_e, name: string, phone?: string) => {
    requireManagerOrOwner();
    return deliveryService.createDriver(name, phone);
  });
  ipcMain.handle('delivery:updateDriver', (_e, id: string, updates: { name?: string; phone?: string; active?: number }) => {
    requireManagerOrOwner();
    deliveryService.updateDriver(id, updates);
    return { success: true };
  });

  // Customers
  ipcMain.handle('customers:findByPhone', (_e, phone: string) => {
    requireSession();
    return customersService.findByPhone(phone);
  });
  ipcMain.handle('customers:search', (_e, query: string) => {
    requireSession();
    return customersService.search(query);
  });
  ipcMain.handle('customers:getAddresses', (_e, customerId: string) => {
    requireSession();
    return customersService.getAddresses(customerId);
  });
  ipcMain.handle('customers:list', () => {
    requireSession();
    return customersService.list();
  });
  ipcMain.handle(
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
      const session = requireSession();
      return customersService.create(session.id, data);
    }
  );
  ipcMain.handle(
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
      const session = requireSession();
      return customersService.update(session.id, id, updates);
    }
  );
  ipcMain.handle('customers:getOrderHistory', (_e, customerId: string) => {
    requireSession();
    return customersService.getOrderHistory(customerId);
  });
}
