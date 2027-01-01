/**
 * Agina POS - Zod Input Validation Schemas for IPC Handlers
 */

import { z } from 'zod';

export const uuidSchema = z.string().uuid('المعرف غير صالح');
export const idSchema = z.string().trim().min(1, 'المعرف مطلوب').max(128, 'المعرف طويل جداً');
export const nonEmptyText = (max = 500) =>
  z.string().trim().min(1, 'النص مطلوب').max(max, `النص أطول من الحد المسموح (${max})`);
export const positiveInt = z.number().int('لازم يكون رقم صحيح').positive('الرقم لازم يكون أكبر من صفر');
export const nonNegativeInt = z.number().int('لازم يكون رقم صحيح').min(0, 'الرقم لا يمكن أن يكون سالباً');
export const reasonSchema = z.string().trim().min(1, 'السبب مطلوب').max(500, 'السبب طويل جداً');

export const userCreateSchema = z.object({
  name: nonEmptyText(100),
  role: z.enum(['manager', 'cashier', 'partner'], { message: 'الدور غير صالح' }),
  pin: z.string().regex(/^\d{4,8}$/, 'الرقم السري لازم يكون أرقام فقط'),
  max_discount_percent: z.number().min(0).max(100).optional(),
});

export const orderVoidArgsSchema = z.tuple([
  z.string().max(128).optional().nullable(),
  idSchema,
  reasonSchema,
  z.string().max(128).optional().nullable(),
  z.string().max(256).optional().nullable(),
]);

export const orderRefundArgsSchema = z.tuple([
  z.string().max(128).optional().nullable(),
  idSchema,
  positiveInt,
  reasonSchema,
  z.string().max(128).optional().nullable(),
  z.string().max(256).optional().nullable(),
]);

export const openDrawerArgsSchema = z.tuple([
  z.string().trim().min(5, 'سبب فتح الدرج إجباري (٥ حروف على الأقل)').max(300),
  z.string().max(256).optional().nullable(),
]);
