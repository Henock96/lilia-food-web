import { Bike, Clock, Star, Store, Wallet } from 'lucide-react';
import type { Restaurant } from '@lilia/types';
import { cn, coverImage, formatCurrency, formatDeliveryTime, galleryImages } from '@lilia/utils';
import { ImageCarousel } from '@/components/ui/image-carousel';
import { DeliveryFeeText } from './delivery-fee-text';
import { FavoriteButton } from './favorite-button';
import { VENDOR_TYPE_LABELS } from './vendor-type-badge';
import { openingLabel } from '@/lib/opening-label';
import { serviceModesOf } from '@/lib/service-modes';

export function RestaurantHero({ restaurant }: { restaurant: Restaurant }) {
  const modes = serviceModesOf(restaurant);
  const vendorType = restaurant.vendorType ?? 'RESTAURANT';
  const logo = restaurant.imageUrl?.trim() || coverImage(restaurant);
  const photos = galleryImages(restaurant, restaurant.nom).filter((photo) => photo.url !== logo);
  const hasGallery = photos.length > 0;
  const logoImages = logo ? [{ url: logo, alt: '' }] : [];
  const logoPlaceholder = (
    <div className="text-tomato-700 grid h-full place-items-center" aria-hidden>
      <Store className="size-8" />
    </div>
  );

  return (
    <header>
      <div className="bg-cream-200 relative isolate h-40 overflow-hidden rounded-2xl sm:aspect-[16/5] sm:h-auto">
        <ImageCarousel
          images={photos}
          className="absolute inset-0 h-full w-full [&_img]:object-scale-down [&_img]:object-center"
          sizes="(min-width: 1280px) 1216px, 100vw"
          priority
          fallback={
            <div className="bg-cream-100 absolute inset-0 grid place-items-center p-5">
              <div className="h-full max-h-44 w-full max-w-64 overflow-hidden rounded-2xl bg-white p-3">
                <ImageCarousel
                  images={logoImages}
                  className="h-full w-full [&_img]:object-scale-down [&_img]:object-center"
                  sizes="(max-width: 380px) 75vw, 300px"
                  priority
                  fallback={logoPlaceholder}
                />
              </div>
            </div>
          }
        />
        <div className="absolute top-3 right-3 sm:top-4 sm:right-4">
          <FavoriteButton restaurant={restaurant} />
        </div>
      </div>

      <div
        className={cn(
          'relative z-10 flex gap-5 px-3 sm:px-6',
          hasGallery ? '-mt-7 sm:-mt-10' : 'mt-4',
        )}
      >
        {hasGallery && (
          <div className="relative size-20 shrink-0 overflow-hidden rounded-2xl border-[3px] border-[#faf7f2] bg-white shadow-sm sm:size-24">
            <ImageCarousel
              images={logoImages}
              className="h-full w-full [&_img]:object-scale-down [&_img]:object-center"
              sizes="96px"
              fallback={logoPlaceholder}
            />
          </div>
        )}
        <div className={cn('min-w-0 flex-1', hasGallery && 'pt-9 sm:pt-12')}>
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="font-display text-ink-900 text-2xl leading-tight font-extrabold wrap-anywhere sm:text-3xl">
                  {restaurant.nom}
                </h1>
                <span
                  className={
                    restaurant.isOpen
                      ? 'text-success rounded-full border border-green-200 bg-green-50 px-3 py-0.5 text-xs font-semibold'
                      : 'border-ink-100 text-ink-700 rounded-full border bg-white px-3 py-0.5 text-xs font-semibold'
                  }
                >
                  {openingLabel(restaurant)}
                </span>
              </div>
              <p className="text-ink-500 mt-1 text-sm">
                {VENDOR_TYPE_LABELS[vendorType]}
                {restaurant.adresse && ` · ${restaurant.adresse}`}
              </p>
              {!!restaurant.specialties?.length && (
                <p className="text-ink-500 mt-1 text-sm">
                  {restaurant.specialties.map((s) => s.name).join(' · ')}
                </p>
              )}
              {!!restaurant.averageRating && (
                <p className="text-ink-700 mt-1.5 flex items-center gap-1.5 text-sm">
                  <Star className="fill-warning text-warning size-4" aria-hidden />
                  <strong>{restaurant.averageRating.toFixed(1)}</strong>
                  {!!restaurant.totalReviews && <span>({restaurant.totalReviews} avis)</span>}
                </p>
              )}
            </div>
            <ul
              className="text-ink-700 flex flex-wrap gap-2 text-sm"
              aria-label="Services du vendeur"
            >
              {modes.delivery && (
                <>
                  <li className="border-ink-100 flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5">
                    <Clock className="text-tomato-700 size-4" aria-hidden />
                    {formatDeliveryTime(
                      restaurant.estimatedDeliveryTimeMin,
                      restaurant.estimatedDeliveryTimeMax,
                    )}
                  </li>
                  <li className="border-ink-100 flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5">
                    <Bike className="text-tomato-700 size-4" aria-hidden />
                    <DeliveryFeeText
                      fixedDeliveryFee={restaurant.fixedDeliveryFee}
                      prefix="Livraison"
                    />
                  </li>
                </>
              )}
              {(modes.delivery || modes.pickup) && (
                <li className="border-ink-100 flex items-center gap-1.5 rounded-lg border bg-white px-2.5 py-1.5">
                  <Wallet className="text-tomato-700 size-4" aria-hidden /> MoMo / Airtel
                </li>
              )}
              {restaurant.minimumOrderAmount > 0 && (
                <li className="self-center">
                  Minimum {formatCurrency(restaurant.minimumOrderAmount)}
                </li>
              )}
            </ul>
          </div>
        </div>
      </div>
    </header>
  );
}
