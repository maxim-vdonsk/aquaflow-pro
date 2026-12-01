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

export interface DoneOrder {
  orderId: string;
  demo: boolean;
  total: number; // cents
  deliveryDate: string; // YYYY-MM-DD
  items: OrderLine[];
}
