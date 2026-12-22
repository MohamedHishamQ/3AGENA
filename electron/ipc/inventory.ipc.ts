/**
 * Agina POS - Inventory IPC Handlers
 */

import { ipcMain } from 'electron';
import { InventoryService } from '../services/inventory.service';
import { requireSession, requireManagerOrOwner } from './auth-guard';

export function registerInventoryIPC(): void {
  const inventoryService = new InventoryService();

  ipcMain.handle('inventory:listMaterials', (_event, filter?: any) => {
    requireSession();
    return inventoryService.listMaterials(filter);
  });

  ipcMain.handle('inventory:createMaterial', (_event, _userId: string, data: any) => {
    const session = requireManagerOrOwner();
    return inventoryService.createMaterial(session.id, data);
  });

  ipcMain.handle('inventory:updateMaterial', (_event, id: string, updates: any) => {
    requireManagerOrOwner();
    return inventoryService.updateMaterial(id, updates);
  });

  ipcMain.handle('inventory:deleteMaterial', (_event, id: string) => {
    requireManagerOrOwner();
    return inventoryService.deleteMaterial(id);
  });

  ipcMain.handle('inventory:recordPurchase', (_event, _userId: string, data: any) => {
    const session = requireManagerOrOwner();
    return inventoryService.recordPurchase(session.id, data);
  });

  ipcMain.handle('inventory:listPurchases', (_event, filter?: any) => {
    requireSession();
    return inventoryService.listPurchases(filter);
  });

  ipcMain.handle('inventory:listStockMovements', (_event, filter?: any) => {
    requireSession();
    return inventoryService.listStockMovements(filter);
  });

  ipcMain.handle('inventory:seedDefaultMaterials', (_event, _userId: string) => {
    const session = requireManagerOrOwner();
    return inventoryService.seedDefaultMaterials(session.id);
  });

  ipcMain.handle('inventory:recordWaste', (_event, _userId: string, materialId: string, qty: number, reason: string) => {
    const session = requireManagerOrOwner();
    return inventoryService.recordWaste(session.id, materialId, qty, reason);
  });

  ipcMain.handle('inventory:recordAdjustment', (_event, _userId: string, materialId: string, countedQty: number, reason: string) => {
    const session = requireManagerOrOwner();
    return inventoryService.recordStockAdjustment(session.id, materialId, countedQty, reason);
  });

  ipcMain.handle('inventory:saveRecipe', (_event, data: any) => {
    requireManagerOrOwner();
    return inventoryService.saveRecipe(data);
  });

  ipcMain.handle('inventory:listSuppliers', () => {
    requireSession();
    return inventoryService.listSuppliers();
  });

  ipcMain.handle('inventory:createSupplier', (_event, data: any) => {
    requireManagerOrOwner();
    return inventoryService.createSupplier(data);
  });

  ipcMain.handle('inventory:listMaterialCategories', () => {
    requireSession();
    return inventoryService.listMaterialCategories();
  });
}
