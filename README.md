# Kiranam Fresh — Interactive 3D Supermarket Demo

A frontend-only interactive 3D Indian supermarket demo built with React, Vite, TypeScript (strict), Three.js (`@react-three/fiber` + `@react-three/drei` + `@react-three/postprocessing`), Zustand, Tailwind CSS, and Framer Motion. Zero backend, zero database, and zero external 3D models or audio files — everything is procedurally crafted for instant deployment on Vercel or Netlify.

## Setup & Run

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. To create a static production build:

```bash
npm run build
npm run preview
```

## Run Unit Tests

Pure billing (INR + GST) and AABB wall-sliding collision logic are verified with Node's built-in test runner:

```bash
npx tsx --test src/utils/billing.test.ts src/game/collision.test.ts
```

## Rebrand for a New Retail Client in Under 2 Minutes

Open `src/config/brand.ts` and update the single exported `BRAND` object:

1. **Identity**: Change `storeName`, `logoText`, `tagline`, `storeAddress`, and `gstin`.
2. **Colors**: Update `primaryColor`, `primaryDark`, and `accentColor` to match the client's brand palette.
3. **Currency & Locale**: Adjust `currencySymbol`, `currencyCode`, and `locale` (defaults to `₹`, `INR`, `en-IN`).
4. **Lead Conversion Links**: Update `contact.whatsappUrl`, `contact.email`, `contact.websiteUrl`, and CTA text.

Saving `src/config/brand.ts` automatically rebrands:
- The 3D entrance welcome arch, rear timber feature wall banner, exit header, shopping cart push-bar trim, cashier aprons, and POS lane monitors.
- The Loading Screen, Start Screen crest & lockup, HUD badges, Guided Onboarding, Minimap checkout highlight, Cart Drawer, POS Terminal, Printable/PDF GST Receipt, and Lead-Conversion CTA Card.

## Demo Features & Test Coupons

- **Quick Tour**: Click the top-left **Quick Tour** button during gameplay to jump directly between `Aisle 3 · Snacks -> Artisan Bakery -> POS Checkout`.
- **Promo Coupons at POS**:
  - `WELCOME10` — 10% off any basket
  - `FRESH50` — ₹50 off on ₹300+
  - `DEMO15` — 15% off on ₹500+
- **Simulated Payments**: Supports **UPI** (procedural QR), **Card**, and **Cash** (tendered & change due) with a 2-second processing sequence, printable GST Tax Invoice, and `jsPDF` download.

## Architecture

```text
src/
  config/   brand.ts
  data/     products.ts
  game/     Scene.tsx, Player.tsx, Controls.tsx, collision.ts, Interaction.tsx
  world/    StoreLayout.tsx, Aisle.tsx, Shelf.tsx, shelfLayout.ts, Product.tsx, Cart3D.tsx, POSCounter.tsx, Cashier.tsx
  store/    cartStore.ts, playerStore.ts, gameStore.ts
  ui/       LoadingScreen.tsx, StartScreen.tsx, HUD.tsx, Onboarding.tsx, CartPanel.tsx, POSScreen.tsx, Receipt.tsx, CTACard.tsx, Minimap.tsx, MobileControls.tsx, Icons.tsx
  utils/    billing.ts, formatCurrency.ts, receiptPdf.ts, sound.ts, textures.ts, webgl.ts
  types/    index.ts
```
