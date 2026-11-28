import { MapPin, Phone, Wallet } from 'lucide-react';
import { serviceModesOf } from '@/lib/service-modes';
import { ServiceModeTags } from './service-mode-tags';
import type { Restaurant } from '@lilia/types';
import { VendorTypeBadge, VENDOR_TYPE_LABELS } from './vendor-type-badge';
import { OfferBadge } from './offer-badge';
import { ExpandableBio } from './expandable-bio';
import { OperatingHoursList } from './operating-hours-list';

interface VendorInfoSectionProps {
  restaurant: Restaurant;
}

function formatSinceFr(iso: string): string | null {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const formatted = new Intl.DateTimeFormat('fr-FR', {
      month: 'long',
      year: 'numeric',
    }).format(d);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return null;
  }
}

export function VendorInfoSection({ restaurant }: VendorInfoSectionProps) {
  const story = restaurant.vendorProfile?.story?.trim() || null;
  const hours = restaurant.operatingHours ?? [];
  const since = formatSinceFr(restaurant.createdAt);
  const showBadge = !!restaurant.vendorType && restaurant.vendorType !== 'RESTAURANT';
  const vendorTypeLabel = restaurant.vendorType ? VENDOR_TYPE_LABELS[restaurant.vendorType] : null;

  const offer = restaurant.activeOffer ?? null;
  const modes = serviceModesOf(restaurant);

  return (
    <div className="border-ink-100 rounded-2xl border bg-white p-5">
      <h2 className="font-display text-ink-900 mb-3 text-xl font-extrabold">Infos du vendeur</h2>
      {/* F3-11 — offre boutique, appliquée d'elle-même au panier */}
      {offer && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <OfferBadge offer={offer} expanded />
          <span className="text-ink-500 text-xs">appliquée automatiquement à votre panier</span>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {showBadge && restaurant.vendorType && (
          <VendorTypeBadge vendorType={restaurant.vendorType} />
        )}
        {since && (
          <span className="text-ink-500 text-xs">
            {vendorTypeLabel && !showBadge ? `${vendorTypeLabel} · ` : ''}
            Sur Lilia Food depuis {since}
          </span>
        )}
      </div>

      {story && (
        <div className="mb-4">
          <ExpandableBio story={story} />
        </div>
      )}

      <div className="text-ink-700 space-y-2.5 text-sm">
        {restaurant.adresse && (
          <p className="flex items-start gap-2">
            <MapPin className="text-tomato-700 mt-0.5 size-4 shrink-0" aria-hidden />
            {restaurant.adresse}
          </p>
        )}
        {restaurant.phone && (
          <a
            href={`tel:${restaurant.phone}`}
            className="hover:text-tomato-700 flex items-center gap-2 hover:underline"
          >
            <Phone className="text-tomato-700 size-4 shrink-0" aria-hidden />
            {restaurant.phone}
          </a>
        )}
        <ServiceModeTags modes={modes} />
        {(modes.delivery || modes.pickup) && (
          <p className="flex items-center gap-2">
            <Wallet className="text-tomato-700 size-4 shrink-0" aria-hidden />
            MTN MoMo et Airtel Money
          </p>
        )}
      </div>

      {hours.length > 0 && (
        <div className="border-ink-100 mt-4 border-t pt-3">
          <OperatingHoursList hours={hours} />
        </div>
      )}
    </div>
  );
}
