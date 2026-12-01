import type { MaxAppProduct } from "@/lib/maxapp";

export interface OrderLine {
  product: MaxAppProduct;
  quantity: number;
}

export interface CheckoutPayload {
  name: string;
  phone: string;
  address: string;
  apartment: string;
  floor: string;
  scheduledAt: string; // YYYY-MM-DD
  comment: string;
  consent: boolean;
}

export interface PaymentItem {
  name: string;
  quantity: number;
  priceRub: number;
}

// Server answer of /api/maxapp/order-draft — everything the payment screen
// needs before the order exists.
export interface PaymentInfo {
  draftToken: string;
  amountCents: number;
  deliveryDate: string; // YYYY-MM-DD
  items: PaymentItem[];
  confirmationUrl: string | null;
}

// Order created by the webhook after a successful payment.
export interface PaidOrder {
  orderId: string;
  total: number; // cents
  deliveryDate: string; // YYYY-MM-DD
  items: PaymentItem[];
}
