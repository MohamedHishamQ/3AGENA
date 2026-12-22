/**
 * Agina POS - Menu IPC Handlers
 */

import { ipcMain } from 'electron';
import { MenuService } from '../services/menu.service';
import { runSeed } from '../db/seed';
import { requireSession, requireManagerOrOwner } from './auth-guard';

export function registerMenuHandlers(): void {
  const menuService = new MenuService();

  // Categories
  ipcMain.handle('menu:getCategories', (_event, activeOnly = false) => {
    requireSession();
    return menuService.getCategories(activeOnly);
  });

  ipcMain.handle('menu:createCategory', (_event, _userId: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.createCategory(session.id, data);
  });

  ipcMain.handle('menu:updateCategory', (_event, _userId: string, id: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.updateCategory(session.id, id, data);
  });

  ipcMain.handle('menu:deleteCategory', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    menuService.deleteCategory(session.id, id);
    return { success: true };
  });

  // Items
  ipcMain.handle('menu:getItems', (_event, categoryId?: string, activeOnly = false) => {
    requireSession();
    return menuService.getItems(categoryId, activeOnly);
  });

  ipcMain.handle('menu:getItem', (_event, id: string) => {
    requireSession();
    return menuService.getItem(id);
  });

  ipcMain.handle('menu:createItem', (_event, _userId: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.createItem(session.id, data);
  });

  ipcMain.handle('menu:updateItem', (_event, _userId: string, id: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.updateItem(session.id, id, data);
  });

  ipcMain.handle('menu:deleteItem', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    menuService.deleteItem(session.id, id);
    return { success: true };
  });

  ipcMain.handle('menu:duplicateItem', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    return menuService.duplicateItem(session.id, id);
  });

  ipcMain.handle('menu:toggleAvailability', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    return menuService.toggleAvailability(session.id, id);
  });

  ipcMain.handle('menu:toggleFavorite', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    return menuService.toggleFavorite(session.id, id);
  });

  // Modifiers
  ipcMain.handle('menu:getModifierGroups', () => {
    requireSession();
    return menuService.getModifierGroups();
  });

  ipcMain.handle('menu:createModifierGroup', (_event, _userId: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.createModifierGroup(session.id, data);
  });

  ipcMain.handle('menu:deleteModifierGroup', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    menuService.deleteModifierGroup(session.id, id);
    return { success: true };
  });

  // Combos
  ipcMain.handle('menu:getCombos', () => {
    requireSession();
    return menuService.getCombos();
  });

  ipcMain.handle('menu:createCombo', (_event, _userId: string, data) => {
    const session = requireManagerOrOwner();
    return menuService.createCombo(session.id, data);
  });

  ipcMain.handle('menu:deleteCombo', (_event, _userId: string, id: string) => {
    const session = requireManagerOrOwner();
    menuService.deleteCombo(session.id, id);
    return { success: true };
  });

  // Import / Export / Seed
  ipcMain.handle('menu:export', () => {
    requireManagerOrOwner();
    return menuService.exportMenu();
  });

  ipcMain.handle('menu:import', (_event, _userId: string, data) => {
    const session = requireManagerOrOwner();
    menuService.importMenu(session.id, data);
    return { success: true };
  });

  ipcMain.handle('menu:runSeed', (_event, force = false) => {
    requireManagerOrOwner();
    runSeed(force);
    return { success: true };
  });
}
