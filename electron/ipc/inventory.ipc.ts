/**
 * Agina POS - Inventory IPC Handlers
 */

import { InventoryService } from '../services/inventory.service';
import { SessionService } from '../services/session.service';
import { guardedHandle } from './permissions';

export function registerInventoryIPC(): void {
  const inventoryService = new InventoryService();

  guardedHandle('inventory:listMaterials', (_event, filter?: any) => {
    return inventoryService.listMaterials(filter);
  });

  guardedHandle('inventory:createMaterial', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return inventoryService.createMaterial(session.id, data);
  });

  guardedHandle('inventory:updateMaterial', (_event, id: string, updates: any) => {
    return inventoryService.updateMaterial(id, updates);
  });

  guardedHandle('inventory:deleteMaterial', (_event, id: string) => {
    return inventoryService.deleteMaterial(id);
  });

  guardedHandle('inventory:recordPurchase', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return inventoryService.recordPurchase(session.id, data);
  });

  guardedHandle('inventory:listPurchases', (_event, filter?: any) => {
    return inventoryService.listPurchases(filter);
  });

  guardedHandle('inventory:listStockMovements', (_event, filter?: any) => {
    return inventoryService.listStockMovements(filter);
  });

  guardedHandle('inventory:seedDefaultMaterials', (_event, _userId: string) => {
    const session = SessionService.getSession()!;
    return inventoryService.seedDefaultMaterials(session.id);
  });

  guardedHandle('inventory:recordWaste', (_event, _userId: string, materialId: string, qty: number, reason: string) => {
    const session = SessionService.getSession()!;
    return inventoryService.recordWaste(session.id, materialId, qty, reason);
  });

  guardedHandle('inventory:recordAdjustment', (_event, _userId: string, materialId: string, countedQty: number, reason: string) => {
    const session = SessionService.getSession()!;
    return inventoryService.recordStockAdjustment(session.id, materialId, countedQty, reason);
  });

  guardedHandle('inventory:saveRecipe', (_event, data: any) => {
    return inventoryService.saveRecipe(data);
  });

  guardedHandle('inventory:listSuppliers', () => {
    return inventoryService.listSuppliers();
  });

  guardedHandle('inventory:createSupplier', (_event, data: any) => {
    return inventoryService.createSupplier(data);
  });

  guardedHandle('inventory:listMaterialCategories', () => {
    return inventoryService.listMaterialCategories();
  });
}
