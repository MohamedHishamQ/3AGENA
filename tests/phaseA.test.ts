import { describe, it, expect } from 'vitest';
import arTranslations from '../src/i18n/ar.json';
import enTranslations from '../src/i18n/en.json';

describe('Phase A: Foundation Verification', () => {
  it('should have all essential Arabic translations', () => {
    expect(arTranslations.app.name).toBe('عجينة POS');
    expect(arTranslations.roles.owner).toBe('المالك');
    expect(arTranslations.roles.manager).toBe('مدير');
    expect(arTranslations.roles.cashier).toBe('كاشير');
    expect(arTranslations.pos.pay).toBe('دفع');
    expect(arTranslations.pos.hold).toBe('تعليق');
  });

  it('should have parity between Arabic and English keys', () => {
    const arKeys = Object.keys(arTranslations);
    const enKeys = Object.keys(enTranslations);
    expect(arKeys).toEqual(enKeys);
    
    // Check app subkeys
    expect(Object.keys(arTranslations.app)).toEqual(Object.keys(enTranslations.app));
    expect(Object.keys(arTranslations.pos)).toEqual(Object.keys(enTranslations.pos));
  });

  it('should have default currency as EGP', () => {
    expect(arTranslations.common.egp).toBe('ج.م');
    expect(enTranslations.common.egp).toBe('EGP');
  });
});
