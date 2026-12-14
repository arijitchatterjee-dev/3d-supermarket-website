export type AisleCategory =
  | 'fruits-veg'
  | 'dairy'
  | 'snacks'
  | 'beverages'
  | 'household';

export type ProductShape =
  | 'produce'
  | 'carton'
  | 'butter'
  | 'tub'
  | 'pouch'
  | 'box'
  | 'bottle'
  | 'jar';

export interface Product {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly brand: string;
  readonly weight: string;
  readonly category: AisleCategory;
  readonly price: number; // MRP in INR
  readonly gstRate: number; // GST percentage (0, 5, 12, 18)
  readonly shape: ProductShape;
  readonly primaryColor: string;
  readonly accentColor: string;
  readonly capColor: string;
  readonly dimensions: readonly [number, number, number]; // [width, height, depth] in meters
  readonly shelfTier: 0 | 1 | 2; // 0 = lower, 1 = middle eye-level, 2 = upper
}

export interface AisleDefinition {
  readonly id: AisleCategory;
  readonly number: number;
  readonly label: string;
  readonly shortLabel: string;
  readonly color: string;
  readonly centerX: number;
  readonly zStart: number;
  readonly zEnd: number;
  readonly style: 'produce' | 'chiller' | 'gondola';
}

export interface AABB {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface ZoneRect {
  readonly id: string;
  readonly label: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface ShelfSlot {
  readonly slotId: string;
  readonly productId: string;
  readonly position: readonly [number, number, number];
  readonly rotationY: number;
  readonly scale: number;
}

export interface CartItem {
  readonly product: Product;
  readonly quantity: number;
}

export interface FlyToCartEvent {
  readonly id: string;
  readonly product: Product;
  readonly startPos: readonly [number, number, number];
  readonly startedAt: number;
  readonly durationMs: number;
}

export type HoverTargetStatus = 'pickable' | 'out-of-range' | 'out-of-stock';

export interface HoveredProductInfo {
  readonly slotId: string;
  readonly product: Product;
  readonly worldPosition: readonly [number, number, number];
  readonly distance: number;
  readonly status: HoverTargetStatus;
}

export type GameScreen =
  | 'loading'
  | 'title'
  | 'playing'
  | 'cart'
  | 'paused'
  | 'checkout'
  | 'receipt';

export type GraphicsQuality = 'high' | 'low';

export type CheckoutPhase = 'scanning' | 'review' | 'processing' | 'success';

export type PaymentMode = 'UPI' | 'Card' | 'Cash';

export interface TourStop {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly pitch: number;
}

export interface CouponResult {
  readonly valid: boolean;
  readonly code: string;
  readonly discountPercent: number;
  readonly flatDiscount: number;
  readonly label: string;
  readonly error?: string;
}

export interface BillLineItem {
  readonly productId: string;
  readonly name: string;
  readonly weight: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly gstRate: number;
  readonly lineSubtotal: number;
  readonly taxableValue: number;
  readonly gstAmount: number;
}

export interface BillSummary {
  readonly items: readonly BillLineItem[];
  readonly itemCount: number;
  readonly subtotal: number;
  readonly discountAmount: number;
  readonly appliedCoupon: string | null;
  readonly taxableTotal: number;
  readonly cgst: number;
  readonly sgst: number;
  readonly totalGst: number;
  readonly grandTotal: number;
  readonly gstBreakup: readonly {
    readonly rate: number;
    readonly taxable: number;
    readonly tax: number;
  }[];
}

export interface ReceiptData {
  readonly billNumber: string;
  readonly timestampIso: string;
  readonly cashierName: string;
  readonly laneNumber: number;
  readonly paymentMode: PaymentMode;
  readonly cashTendered?: number;
  readonly cashChange?: number;
  readonly bill: BillSummary;
}
