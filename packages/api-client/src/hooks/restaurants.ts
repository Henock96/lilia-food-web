'use client';
import type { AuthCredential } from '../auth-session';

import { useQuery, useMutation, useQueryClient } from '../session-query';
import type {
  Restaurant, Review, ReviewStats, VendorType,
  CreateReviewDto, UpdateReviewDto, CanReviewResult,
} from '@lilia/types';
import { apiClient, apiClientRaw } from '../client';

export const restaurantKeys = {
  all: ['restaurants'] as const,
  list: () => [...restaurantKeys.all, 'list'] as const,
  detail: (id: string) => [...restaurantKeys.all, 'detail', id] as const,
  reviews: (id: string) => [...restaurantKeys.all, 'reviews', id] as const,
  reviewStats: (id: string) => [...restaurantKeys.all, 'review-stats', id] as const,
  vendors: (vendorType: VendorType | null) =>
    [...restaurantKeys.all, 'vendors', vendorType] as const,
};

export const reviewKeys = {
  canReview: (restaurantId: string) => ['reviews', 'can-review', restaurantId] as const,
  myReview: (restaurantId: string) => ['reviews', 'my-review', restaurantId] as const,
};

export function useRestaurants() {
  return useQuery({
    queryKey: restaurantKeys.list(),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) => apiClient<Restaurant[]>('/restaurants', { signal }),
    staleTime: 5 * 60 * 1000,
    retry: 3,
  });
}

export function useRestaurant(id: string) {
  return useQuery({
    queryKey: restaurantKeys.detail(id),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) => apiClient<Restaurant>(`/restaurants/${id}`, { signal }),
    enabled: !!id,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Fiche d'un vendeur **pour l'éditer** (ADMIN ou propriétaire).
 *
 * `GET /restaurants/:id` est la vue publique : depuis le 28/11/2026, elle
 * masque l'adresse, le GPS et le téléphone des cuisines maison (WSEC-04). Un
 * formulaire de réglages alimenté par elle réenregistrerait la valeur masquée.
 * `GET /vendors/:id/preview` sert la ligne complète à ses seuls ayants droit.
 *
 * La clé prolonge `restaurantKeys.detail(id)` : les invalidations existantes
 * (mise à jour, horaires, photos) la rafraîchissent aussi.
 */
export function useEditableRestaurant(token: AuthCredential | null, id: string) {
  return useQuery({
    queryKey: [...restaurantKeys.detail(id), 'editable'] as const,
    queryFn: async ({ signal }: { signal?: AbortSignal } = {}) =>
      (await apiClient<{ vendor: Restaurant }>(`/vendors/${encodeURIComponent(id)}/preview`, {
        signal,
        token,
      })).vendor,
    enabled: !!token && !!id,
    staleTime: 0,
  });
}

export function useRestaurantReviews(restaurantId: string) {
  return useQuery({
    queryKey: restaurantKeys.reviews(restaurantId),
    // Backend : `{ message, data: reviews, stats }` → wrap global →
    // `{ data: { message, data: reviews, stats } }`. `apiClient` déballe un
    // niveau → on extrait encore `.data` pour le tableau d'avis.
    queryFn: async ({ signal }: { signal?: AbortSignal } = {}) => {
      const res = await apiClient<Review[] | { data?: Review[] }>(
        `/reviews/restaurant/${restaurantId}`, { signal },
      );
      return Array.isArray(res) ? res : (res?.data ?? []);
    },
    enabled: !!restaurantId,
    staleTime: 5 * 60 * 1000,
  });
}

export function useRestaurantReviewStats(restaurantId: string) {
  return useQuery({
    queryKey: restaurantKeys.reviewStats(restaurantId),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) => apiClient<ReviewStats>(`/reviews/restaurant/${restaurantId}/stats`, { signal }),
    enabled: !!restaurantId,
    staleTime: 10 * 60 * 1000,
  });
}

export function usePopularRestaurants() {
  return useQuery({
    queryKey: [...restaurantKeys.all, 'popular'] as const,
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) => apiClient<Restaurant[]>('/restaurants/popular', { signal }),
    staleTime: 10 * 60 * 1000,
  });
}

/**
 * Marketplace public multi-vendeurs (LIL-119). Hit `GET /vendors` qui filtre
 * déjà adminApproved + isActive côté backend. Passe `vendorType` pour la
 * facette (HOME_COOK, BAKERY, BEVERAGE_SHOP, etc.). `null` = "Tous".
 *
 * Backend renvoie `{ data, meta }` — on extrait juste data ici car le client
 * web n'utilise pas la pagination (limit=50 suffit pour le MVP marketplace).
 */
export function useVendors(vendorType: VendorType | null = null) {
  return useQuery({
    queryKey: restaurantKeys.vendors(vendorType),
    queryFn: async ({ signal }: { signal?: AbortSignal } = {}) => {
      const params = new URLSearchParams({ limit: '50' });
      if (vendorType) params.set('vendorType', vendorType);
      const res = await apiClientRaw<{ data: Restaurant[] }>(
        `/vendors?${params.toString()}`, { signal },
      );
      return res.data;
    },
    staleTime: 60 * 1000,
  });
}

/**
 * Ouvre / ferme manuellement une boutique — `PATCH /restaurants/:id/open-status`.
 *
 * ⚠️ Appelait `/toggle-open`, qui n'existe pas côté backend : chaque clic
 * partait en 404 et l'interface affichait « Restaurant fermé » sans que rien
 * ne change en base. La route réelle n'est pas une bascule, elle prend l'état
 * voulu — d'où `isOpen` dans la signature.
 */
export function useToggleRestaurantOpen(token: AuthCredential | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ restaurantId, isOpen }: { restaurantId: string; isOpen: boolean }) =>
      apiClient<Restaurant>(`/restaurants/${restaurantId}/open-status`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ isOpen }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.all });
    },
  });
}

// ─── Configuration restaurant (LIL-109) ─────────────────────────────────────

export interface UpdateRestaurantInput {
  nom?: string;
  adresse?: string;
  phone?: string;
  imageUrl?: string;
  acceptsPreorders?: boolean;
  preorderLeadHours?: number;
  maxOrdersPerDay?: number;
}

export interface OperatingHourInput {
  dayOfWeek: string;
  openTime: string;
  closeTime: string;
  isClosed?: boolean;
}

/** PATCH /restaurants/:id — infos générales (nom, adresse, téléphone, image). */
export function useUpdateRestaurant(token: AuthCredential | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateRestaurantInput }) =>
      apiClient<Restaurant>(`/restaurants/${id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(data),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: restaurantKeys.all }),
  });
}

// ─── `useUpdateDeliverySettings` a été RETIRÉ ────────────────────────────────
//
// Il visait `PATCH /restaurants/:id/delivery-settings`, dépréciée au profit de
// `PATCH /vendors/:id/delivery` (hook `useUpdateVendorDelivery`). Les deux
// écrivent les mêmes colonnes ; l'ancienne validait moins — `deliveryPriceMode`
// n'y était qu'un `@IsString()`, les montants n'avaient pas de borne haute.
//
// Le garder exporté aurait laissé un chemin tout prêt vers la route dépréciée :
// le prochain écran de livraison l'aurait trouvé par autocomplétion, et la
// duplication serait repartie. Un hook sans appelant n'est pas neutre quand il
// mène au mauvais endroit.

/** PUT /restaurants/:id/operating-hours — horaires de la semaine (bulk upsert). */
export function useSetOperatingHours(token: AuthCredential | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, hours }: { id: string; hours: OperatingHourInput[] }) =>
      apiClient<unknown>(`/restaurants/${id}/operating-hours`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ hours }),
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: restaurantKeys.all }),
  });
}

export function useCanReview(restaurantId: string, token: AuthCredential | null) {
  return useQuery({
    queryKey: reviewKeys.canReview(restaurantId),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) =>
      apiClient<CanReviewResult>(`/reviews/restaurant/${restaurantId}/can-review`, { signal, token }),
    enabled: !!token && !!restaurantId,
    staleTime: 60_000,
  });
}

export function useMyReview(restaurantId: string, token: AuthCredential | null) {
  return useQuery({
    queryKey: reviewKeys.myReview(restaurantId),
    queryFn: ({ signal }: { signal?: AbortSignal } = {}) =>
      apiClient<Review | null>(`/reviews/restaurant/${restaurantId}/my-review`, { signal, token }),
    enabled: !!token && !!restaurantId,
    staleTime: 60_000,
  });
}

export function useCreateReview(token: AuthCredential | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateReviewDto) =>
      apiClient<Review>('/reviews', {
        method: 'POST',
        token,
        body: JSON.stringify(dto),
      }),
    onSuccess: (_review, dto) => {
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviews(dto.restaurantId) });
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviewStats(dto.restaurantId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.canReview(dto.restaurantId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.myReview(dto.restaurantId) });
    },
  });
}

export function useUpdateReview(token: AuthCredential | null, restaurantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...patch }: { id: string } & UpdateReviewDto) =>
      apiClient<Review>(`/reviews/${id}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify(patch),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviews(restaurantId) });
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviewStats(restaurantId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.myReview(restaurantId) });
    },
  });
}

export function useDeleteReview(token: AuthCredential | null, restaurantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiClient<{ success: boolean }>(`/reviews/${id}`, { method: 'DELETE', token }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviews(restaurantId) });
      void queryClient.invalidateQueries({ queryKey: restaurantKeys.reviewStats(restaurantId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.canReview(restaurantId) });
      void queryClient.invalidateQueries({ queryKey: reviewKeys.myReview(restaurantId) });
    },
  });
}
