/**
 * Agina POS - Menu IPC Handlers
 */

import { MenuService } from '../services/menu.service';
import { SessionService } from '../services/session.service';
import { runSeed } from '../db/seed';
import { guardedHandle } from './permissions';

export function registerMenuHandlers(): void {
  const menuService = new MenuService();

  // Categories
  guardedHandle('menu:getCategories', (_event, activeOnly: boolean = false) => {
    return menuService.getCategories(activeOnly);
  });

  guardedHandle('menu:createCategory', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.createCategory(session.id, data);
  });

  guardedHandle('menu:updateCategory', (_event, _userId: string, id: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.updateCategory(session.id, id, data);
  });

  guardedHandle('menu:deleteCategory', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    menuService.deleteCategory(session.id, id);
    return { success: true };
  });

  // Items
  guardedHandle('menu:getItems', (_event, categoryId?: string, activeOnly: boolean = false) => {
    return menuService.getItems(categoryId, activeOnly);
  });

  guardedHandle('menu:getItem', (_event, id: string) => {
    return menuService.getItem(id);
  });

  guardedHandle('menu:createItem', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.createItem(session.id, data);
  });

  guardedHandle('menu:updateItem', (_event, _userId: string, id: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.updateItem(session.id, id, data);
  });

  guardedHandle('menu:deleteItem', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    menuService.deleteItem(session.id, id);
    return { success: true };
  });

  guardedHandle('menu:duplicateItem', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    return menuService.duplicateItem(session.id, id);
  });

  guardedHandle('menu:toggleAvailability', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    return menuService.toggleAvailability(session.id, id);
  });

  guardedHandle('menu:toggleFavorite', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    return menuService.toggleFavorite(session.id, id);
  });

  // Modifiers
  guardedHandle('menu:getModifierGroups', () => {
    return menuService.getModifierGroups();
  });

  guardedHandle('menu:createModifierGroup', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.createModifierGroup(session.id, data);
  });

  guardedHandle('menu:deleteModifierGroup', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    menuService.deleteModifierGroup(session.id, id);
    return { success: true };
  });

  // Combos
  guardedHandle('menu:getCombos', () => {
    return menuService.getCombos();
  });

  guardedHandle('menu:createCombo', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    return menuService.createCombo(session.id, data);
  });

  guardedHandle('menu:deleteCombo', (_event, _userId: string, id: string) => {
    const session = SessionService.getSession()!;
    menuService.deleteCombo(session.id, id);
    return { success: true };
  });

  // Import / Export / Seed
  guardedHandle('menu:export', () => {
    return menuService.exportMenu();
  });

  guardedHandle('menu:import', (_event, _userId: string, data: any) => {
    const session = SessionService.getSession()!;
    menuService.importMenu(session.id, data);
    return { success: true };
  });

  guardedHandle('menu:runSeed', (_event, force: boolean = false) => {
    runSeed(force);
    return { success: true };
  });
}
