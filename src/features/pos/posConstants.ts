/**
 * Agina POS - POS Screen shared constants
 */

import { OrderType } from '@/types/api';
import { DeliveryForm } from '@/features/pos/DeliveryDetailsModal';

export const OrderTypeLabels: Record<OrderType, { label: string; icon: string }> = {
  dine_in: { label: 'صالة', icon: '🍽️' },
  takeaway: { label: 'تيك أواي', icon: '🥡' },
  delivery: { label: 'دليفري', icon: '🛵' },
};

export const EmptyDeliveryForm: DeliveryForm = {
  customer_id: null,
  customer_name: '',
  customer_phone: '',
  delivery_address: '',
  delivery_area: null,
  delivery_fee: 0,
};
