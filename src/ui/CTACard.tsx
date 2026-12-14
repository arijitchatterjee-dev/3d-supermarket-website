import { BRAND } from '../config/brand';
import { BrandCrest, ExternalLinkIcon } from './Icons';

/**
 * Lead-conversion CTA card displayed alongside the final receipt.
 * All copy and contact links (WhatsApp, email, website) come directly from
 * `src/config/brand.ts` so rebranding for a new retail prospect takes seconds.
 */
export function CTACard() {
  const { contact } = BRAND;
  const mailtoHref = `mailto:${contact.email}?subject=${encodeURIComponent(
    `3D Supermarket Demo Inquiry (${BRAND.storeName})`,
  )}`;

  return (
    <aside
      className="no-print rounded-lg border border-white/14 p-6 text-[#F5F1E8] flex flex-col justify-between"
      style={{ backgroundColor: '#151E24' }}
      data-testid="cta-card"
    >
      <div>
        <div className="flex items-center gap-3">
          <BrandCrest className="w-9 h-9 shrink-0" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-[#5EEAD4]">
              Retail Demo Experience
            </div>
            <h2 className="font-display text-xl font-bold tracking-tight text-white">
              {contact.ctaHeadline}
            </h2>
          </div>
        </div>

        <p className="mt-3 text-sm text-[#B7C4CB] leading-relaxed">
          {contact.ctaSubtext}
        </p>

        <div className="mt-5 space-y-2.5 text-xs text-[#CBD5DC] border-t border-white/10 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-[#8E9EA7]">Single-file rebranding</span>
            <span className="font-mono-num text-[#F5E7C8]">src/config/brand.ts</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#8E9EA7]">Catalog & GST rules</span>
            <span className="font-mono-num text-[#F5E7C8]">Customizable INR/GST</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[#8E9EA7]">Deployment</span>
            <span className="font-mono-num text-[#F5E7C8]">100% Static WebGL</span>
          </div>
        </div>
      </div>

      <div className="mt-6 space-y-2.5">
        <a
          href={contact.whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full py-2.5 px-4 rounded-md font-display text-sm font-bold text-white flex items-center justify-between transition-opacity hover:opacity-95"
          style={{ backgroundColor: BRAND.primaryColor }}
        >
          <span>Book a Demo on WhatsApp</span>
          <ExternalLinkIcon className="w-4 h-4" />
        </a>

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={mailtoHref}
            className="py-2.5 px-3 rounded-md text-xs font-semibold text-[#E5E9EC] bg-[#1F2B32] hover:bg-[#27363F] border border-white/10 flex items-center justify-between transition-colors"
          >
            <span>Email Team</span>
            <ExternalLinkIcon className="w-3.5 h-3.5 text-[#9BAAB3]" />
          </a>
          <a
            href={contact.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-md text-xs font-semibold text-[#E5E9EC] bg-[#1F2B32] hover:bg-[#27363F] border border-white/10 flex items-center justify-between transition-colors"
          >
            <span>Website</span>
            <ExternalLinkIcon className="w-3.5 h-3.5 text-[#9BAAB3]" />
          </a>
        </div>
      </div>
    </aside>
  );
}
