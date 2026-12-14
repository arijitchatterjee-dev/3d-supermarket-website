/**
 * Single source of truth for retail client branding.
 * Editing values in this file automatically updates the 3D storefront fascia,
 * hanging aisle signage, POS counter headers, HUD, start screen, and receipts.
 */
export interface BrandConfig {
  readonly storeName: string;
  readonly logoText: string;
  readonly tagline: string;
  readonly storeAddress: string;
  readonly gstin: string;
  readonly primaryColor: string;
  readonly primaryDark: string;
  readonly accentColor: string;
  readonly surfaceTint: string;
  readonly currencySymbol: string;
  readonly currencyCode: string;
  readonly locale: string;
  readonly contact: {
    readonly whatsappUrl: string;
    readonly email: string;
    readonly websiteUrl: string;
    readonly ctaHeadline: string;
    readonly ctaSubtext: string;
  };
}

export const BRAND: BrandConfig = {
  storeName: 'Kiranam Fresh',
  logoText: 'KIRANAM',
  tagline: 'Neighborhood Artisanal Supermarket',
  storeAddress: '14 Indiranagar 100ft Rd, Bengaluru 560038',
  gstin: '29AABCK4821M1Z5',
  primaryColor: '#0F766E',
  primaryDark: '#0B524D',
  accentColor: '#D97706',
  surfaceTint: '#F5F1E8',
  currencySymbol: '₹',
  currencyCode: 'INR',
  locale: 'en-IN',
  contact: {
    whatsappUrl: 'https://wa.me/919876543210?text=Hi%2C%20I%20would%20like%20a%203D%20supermarket%20demo%20for%20my%20retail%20store.',
    email: 'demos@kiranamfresh.example',
    websiteUrl: 'https://kiranamfresh.example',
    ctaHeadline: 'Want this for your store?',
    ctaSubtext: 'Launch a custom-branded 3D store walkthrough for your retail chain in days.',
  },
};
