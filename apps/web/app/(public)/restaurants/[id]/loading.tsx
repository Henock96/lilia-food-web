import { ProductCardSkeleton, Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return (
    <div className="min-h-screen bg-[#faf7f2]">
      <p role="status" className="sr-only">
        Chargement de la boutique…
      </p>
      <div className="mx-auto max-w-7xl px-4 pt-5 pb-16 sm:px-6 lg:px-8" aria-hidden>
        <Skeleton className="mb-5 h-5 w-48" />
        <Skeleton className="h-40 w-full rounded-2xl sm:aspect-[16/5] sm:h-auto" />
        <div className="relative -mt-7 flex items-end gap-5 px-3 sm:-mt-10 sm:px-6">
          <Skeleton className="size-20 shrink-0 rounded-2xl sm:size-24" />
          <Skeleton className="h-12 w-2/3" />
        </div>
        <div className="grid items-start gap-7 pt-7 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-14 w-full rounded-xl" />
            {Array.from({ length: 4 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
          <Skeleton className="h-36 rounded-2xl" />
        </div>
      </div>
    </div>
  );
}
