'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { cloudinaryLoader } from '@/lib/cloudinary-image';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShoppingBag, Trash2, Plus, Minus, Tag, Wallet,
  MapPin, Phone, Check, Store, Bike, Plus as PlusIcon,
  Calendar as CalendarIcon, AlertTriangle,
} from 'lucide-react';
import { Breadcrumbs } from '@/components/ui/breadcrumbs';
import { useAuthSession, useSessionGuard } from '@/lib/auth-session';
import {
  useCart,
  useUpdateCartItem,
  useRemoveCartItem,
  useCreateOrder,
  usePaymentProviders,
  useAdresses,
  useCreateAdresse,
  useProfile,
  useQuartiers,
  useReferralStats,
  useRestaurant,
  usePublicPlatformSettings,
  useCheckoutQuote,
  checkoutQuoteQueryOptions,
  apiClient,
  ApiError,
  pricingKeys,
  restaurantKeys,
} from '@lilia/api-client';
import { useQueryClient } from '@tanstack/react-query';
import type { ValidatePromoDto, PromoValidationResult } from '@lilia/types';
import {
  formatCurrency,
  cn,
  isValidCongoPhone,
  isPreorderCart,
  normalizeCongoPhone,
} from '@lilia/utils';
import { pageVariants, containerVariants, cardVariants } from '@lilia/motion';
import { useGuestCartStore } from '@/store/guest-cart';
import { LoyaltyToggle } from '@/components/checkout/loyalty-toggle';
import { PreorderSlotPicker } from '@/components/checkout/preorder-slot-picker';
import { AddressPrecisionHint } from '@/components/checkout/address-precision-hint';
import { minimumOrderError } from '@/lib/minimum-order';
import { checkoutBlocker, checkoutCartSignature, checkoutQuoteReady, checkoutCacheCurrent } from '@/lib/checkout-validation';
import { analytics, onceKey, CURRENCY } from '@/lib/analytics';
import { maintenanceNotice } from '@/lib/maintenance';
import {
  isServiceModeError,
  noServiceMode,
  resolveServiceMode,
  serviceModesOf,
} from '@/lib/service-modes';
import { toast } from 'sonner';
import { collectionReadState, runVisibleMutation, mutationErrorMessage } from '@/lib/account-feedback';
import { CartLineDetails } from '@/components/cart/cart-line-details';
import { cartLineUnitPrice, cartSubtotal } from '@lilia/utils';

export default function PanierPage() {
  const router = useRouter();
  const { token } = useAuthSession();
  const isCurrentSession = useSessionGuard();
  const { data: cart, isLoading, isFetching: cartFetching, isError: cartError, isPaused: cartPaused, refetch: refetchCart } = useCart(token);
  const updateItem = useUpdateCartItem(token);
  const removeItem = useRemoveCartItem(token);
  const cartMutationGate = useRef(false);
  const cartBusy = updateItem.isPending || removeItem.isPending || updateItem.isPaused || removeItem.isPaused || cartFetching || cartPaused;
  function changeQuantity(itemId: string, quantite: number) {
    if (cartBusy) return;
    void runVisibleMutation({ gate: cartMutationGate, isCurrent: isCurrentSession,
      run: () => quantite === 0 ? removeItem.mutateAsync(itemId) : updateItem.mutateAsync({ itemId, quantite }),
      onError: (error) => toast.error(mutationErrorMessage(error, 'Impossible de modifier le panier. Vérifiez votre connexion puis réessayez.')),
    });
  }
  // Clé d'idempotence générée une fois pour cette session de checkout.
  // Si le réseau coupe et que l'utilisateur relance la commande, la même clé
  // est renvoyée → le backend retourne la commande déjà créée (pas de doublon).
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const createOrder = useCreateOrder(token, idempotencyKey);
  const { data: adresses = [] } = useAdresses(token);
  const createAdresse = useCreateAdresse(token);
  const { data: profile } = useProfile(token);
  const { data: quartiers = [] } = useQuartiers();
  const { data: referralStats } = useReferralStats(token);
  // Rail d'encaissement et disponibilité des opérateurs, décidés par le
  // serveur. Le repli laisse les deux opérateurs proposables : une panne de
  // cette route ne doit pas empêcher de commander.
  const { data: paymentProviders } = usePaymentProviders();
  const paymentOperators = paymentProviders?.operators ?? [
    { code: 'MTN_MOMO' as const, label: 'MTN Mobile Money', available: true },
    { code: 'AIRTEL_MONEY' as const, label: 'Airtel Money', available: true },
  ];

  const [useLoyaltyPoints, setUseLoyaltyPoints] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [promoResult, setPromoResult] = useState<PromoValidationResult | null>(null);
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const promoRequest = useRef(0);
  const submitting = useRef(false);
  const [promoLoading, setPromoLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'MTN_MOMO' | 'AIRTEL_MONEY'>('MTN_MOMO');
  const [notes, setNotes] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const phoneIsValid = isValidCongoPhone(contactPhone);
  const phoneError = phoneTouched && !phoneIsValid;
  const fieldId = useId();
  // Lignes composées en visiteur, pas encore versées : commander maintenant
  // créerait une commande sans elles (`GuestCartAdoption`).
  const guestCartPending = useGuestCartStore((s) => s.lines.length > 0);
  const guestCartFailed = useGuestCartStore((s) => s.adoption === 'failed');
  // Choix du client. Le mode effectif (`isDelivery`) en est dérivé plus bas,
  // contre les modes que le vendeur propose.
  const [chosenIsDelivery, setIsDelivery] = useState(true);
  const [selectedAdresseId, setSelectedAdresseId] = useState<string | null>(null);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [scheduledFor, setScheduledFor] = useState<Date | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const cartIsPreorder = isPreorderCart(cart);
  const firstItemRestaurantId = cart?.items?.[0]?.product?.restaurantId ?? '';
  const { data: vendorRestaurant } =
    useRestaurant(firstItemRestaurantId);
  const leadHours = vendorRestaurant?.preorderLeadHours ?? 24;
  // Lot 1 — seuls les modes que le vendeur propose. Le choix du client est
  // gardé tant qu'il reste proposé, sinon il retombe sur le seul mode
  // disponible. Le serveur relit la configuration au checkout et refuse un
  // mode non proposé : ceci évite seulement de proposer un choix voué au refus.
  const serviceModes = vendorRestaurant ? serviceModesOf(vendorRestaurant) : null;
  const isDelivery = resolveServiceMode(chosenIsDelivery, serviceModes);
  const vendorServesNobody = noServiceMode(serviceModes);

  // ── Montants : le serveur décide, le panier affiche ───────────────────────
  //
  // Trois valeurs étaient codées en dur ici (8 % de frais de service, 1000 XAF
  // de livraison, 5 XAF par point sans plafond). Le serveur en facture
  // d'autres, et c'est le montant du serveur qui est débité : le client voyait
  // 800 XAF de frais sur une commande de 10 000 et payait 1 500.
  const { data: platformSettings } = usePublicPlatformSettings();
  const queryClient = useQueryClient();
  // Fenêtre de maintenance déclarée par l'administrateur (MAINT-001) : on le
  // dit en haut du panier et on désactive « Commander », au lieu de laisser le
  // client remplir tout le checkout pour découvrir un 503 dans un toast.
  const maintenance = maintenanceNotice(platformSettings);
  // Sans adresse, aucun devis livraison ni montant provisoire n'est affiché.
  const selectedAdresse = adresses.find((a) => a.id === selectedAdresseId) ?? null;
  const deliveryQuartierId = isDelivery ? (selectedAdresse?.quartierId ?? null) : null;
  // ── F3-11 — devis serveur ────────────────────────────────────────────────
  //
  // Le calcul du checkout lui-même, exécuté sans écriture : offre boutique
  // (qui n'existe que côté serveur), code, points, frais. Il fait foi dès
  // qu'il est là ; aucun montant provisoire n'autorise la soumission. Pas de
  // devis tant que l'adresse ou le créneau manque : le serveur le refuserait.
  const cartSignature = checkoutCartSignature(cart, isDelivery ? selectedAdresse : null);
  const quoteDto =
    (isDelivery && !selectedAdresseId) || (cartIsPreorder && !scheduledFor)
      ? null
      : {
          isDelivery,
          ...(isDelivery && selectedAdresseId ? { adresseId: selectedAdresseId } : {}),
          ...(appliedPromoCode ? { promoCode: appliedPromoCode } : {}),
          ...(useLoyaltyPoints ? { useLoyaltyPoints: true } : {}),
          ...(scheduledFor ? { scheduledFor: scheduledFor.toISOString() } : {}),
        };
  const quoteQuery = useCheckoutQuote(token, quoteDto, cartSignature);
  const quoteReady = checkoutQuoteReady({
    quote: quoteQuery.data, restaurantId: firstItemRestaurantId, hasInputs: quoteDto !== null,
    success: quoteQuery.isSuccess, fetching: quoteQuery.isFetching, placeholder: quoteQuery.isPlaceholderData,
    cartUpdating: cartFetching || cartError || cartPaused || updateItem.isPending || removeItem.isPending || promoLoading,
  });

  // Réinitialise le créneau si le panier n'est plus en pré-commande (reset pendant le render).
  if (!cartIsPreorder && scheduledFor) {
    setScheduledFor(null);
  }

  // Pré-remplit le téléphone depuis le profil, une seule fois quand il arrive.
  const profilePhone = profile?.phone ?? null;
  const [phonePrefilled, setPhonePrefilled] = useState(false);
  if (!phonePrefilled && profilePhone) {
    setPhonePrefilled(true);
    setContactPhone((prev) => prev || profilePhone);
  }

  // Sélectionne l'adresse par défaut une seule fois, une fois les adresses chargées.
  const [addrAutoSelected, setAddrAutoSelected] = useState(false);
  if (!addrAutoSelected && adresses.length > 0 && !selectedAdresseId) {
    setAddrAutoSelected(true);
    const def = adresses.find((a) => a.isDefault) ?? adresses[0];
    if (def) setSelectedAdresseId(def.id);
  }

  // ── Mesure : panier consulté ──────────────────────────────────────────────
  //
  // Émis quand le panier est affiché **avec au moins un article**. Un panier
  // vide n'est pas une étape du tunnel : le compter ferait apparaître des
  // consultations de panier sans aucun `add_to_cart` avant elles.
  //
  // Les dépendances sont deux nombres, pas l'objet panier : `useCart` renvoie
  // un nouvel objet à chaque rafraîchissement (interrogation, retour d'onglet),
  // et l'effet se rejouerait à chaque fois pour un panier identique.
  const cartItemCount = cart?.items?.length ?? 0;
  const cartTotal = cartSubtotal(cart);
  useEffect(() => {
    if (cartItemCount === 0) return;
    analytics.track('view_cart', {
      item_count: cartItemCount,
      cart_total: cartTotal,
    });
  }, [cartItemCount, cartTotal]);

  // New address form
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [newRue, setNewRue] = useState('');
  const [newQuartierId, setNewQuartierId] = useState('');
  // Point de repère : à Brazzaville, le géocodage inverse rend un Plus Code
  // trois fois sur cinq et « Avenue de la Paix » résout à Kinshasa. Sans
  // position GPS — le cas de 46 adresses sur 47 en production — c'est la seule
  // chose qui permette réellement au livreur de trouver la porte. Le champ
  // existait côté serveur et dans l'application mobile ; le web ne le proposait
  // pas, et **aucune** adresse n'en porte un.
  const [newLandmark, setNewLandmark] = useState('');
  const [savingAddress, setSavingAddress] = useState(false);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="skeleton h-8 w-32 mb-8" />
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,0.52fr)] lg:gap-9">
          <div className="flex flex-col gap-3">
            {[1, 2, 3].map((i) => <div key={i} className="skeleton h-24 rounded-2xl" />)}
          </div>
          <div className="skeleton h-64 rounded-2xl" />
        </div>
      </div>
    );
  }

  if (collectionReadState(cart, isLoading, cartError || cartPaused) === 'error') {
    return <div role="alert" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <p>Impossible de charger votre panier. Son contenu ne peut pas être confirmé.</p>
      <button type="button" disabled={cartFetching} onClick={() => void refetchCart()}
        className="mt-3 text-tomato-700 underline disabled:opacity-50">Réessayer</button>
    </div>;
  }

  const items = cart?.items ?? [];
  const isEmpty = items.length === 0;

  // F3-09 — le serveur chiffre le panier : `variant.prix × quantite`
  // ignorait les options et comptait un menu produit par produit.
  const subTotal = cartSubtotal(cart);
  const loyaltyPoints = referralStats?.loyaltyPoints ?? 0;
  const quote = quoteReady ? quoteQuery.data : undefined;
  const discount = quote?.promo?.discountXaf ?? 0;
  const loyaltyDiscount = quote?.loyalty.discountXaf ?? 0;
  const loyaltyPointsUsed = quote?.loyalty.pointsUsed ?? 0;
  const vendorOffer = quote?.vendorOffer ?? null;

  // Le serveur refuse un panier sous le minimum du vendeur. Le lui laisser
  // découvrir après la saisie de l'adresse et du téléphone, c'est lui faire
  // remplir un formulaire pour rien.
  const minimumError = vendorRestaurant
    ? minimumOrderError(subTotal, vendorRestaurant.minimumOrderAmount, vendorRestaurant.nom)
    : null;
  const blocker = checkoutBlocker({
    guestCartPending,
    maintenance,
    vendorServesNobody,
    isEmpty,
    minimumError,
    needsAddress: isDelivery && !selectedAdresseId,
    needsSlot: cartIsPreorder && !scheduledFor,
    phoneValid: phoneIsValid,
    quoteReady,
  });
  const checkoutButtonContent = (
    <>
      {checkoutLoading ? (
        <span className="size-5 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
      ) : (
        <ShoppingBag className="size-4 shrink-0" aria-hidden />
      )}
      {/* Une traduction du texte doit laisser un élément stable à côté de l’icône. */}
      <span>{checkoutLoading ? 'Commande en cours…' : 'Commander'}</span>
    </>
  );

  async function handleValidatePromo() {
    if (!isCurrentSession()) return;
    if (!promoCode.trim() || !cart?.items[0] || !quote) return;
    const request = ++promoRequest.current;
    const code = promoCode.trim().toUpperCase();
    setPromoLoading(true);
    const restaurantId = cart.items[0].product?.restaurantId ?? '';
    try {
      const result = await apiClient<PromoValidationResult>('/promo/validate', {
        method: 'POST',
        token,
        body: JSON.stringify({
          code,
          restaurantId,
          subTotal: quote.subTotal,
          deliveryFee: quote.deliveryFeeBeforePromo,
          // Chiffre un code « livraison offerte » sur le devis de ce quartier.
          ...(deliveryQuartierId ? { quartierId: deliveryQuartierId } : {}),
        } satisfies ValidatePromoDto),
      });
      if (!isCurrentSession() || request !== promoRequest.current) return;
      setPromoResult(result);
      setAppliedPromoCode(result.valid ? code : null);
      if (result.valid) {
        toast.success('Code appliqué. Le devis actualisé confirmera la remise.');
      } else {
        toast.error(result.error ?? 'Code invalide');
      }
    } catch (err: unknown) {
      if (!isCurrentSession() || request !== promoRequest.current) return;
      toast.error((err as { message?: string }).message || 'Code promo invalide');
    } finally {
      if (isCurrentSession() && request === promoRequest.current) setPromoLoading(false);
    }
  }

  async function handleSaveAddress() {
    if (!isCurrentSession() || savingAddress || createAdresse.isPending) return;
    if (!newRue.trim()) return;
    // Le quartier n'est plus facultatif. Sans lui, une adresse web n'est
    // situable par rien : le navigateur ne propose pas de carte, et le repli
    // serveur s'appuie sur le centroïde du quartier. Une adresse sans quartier
    // part donc en `UNKNOWN` — le livreur n'a aucun point à viser.
    if (!newQuartierId) {
      toast.error('Choisissez votre quartier');
      return;
    }
    setSavingAddress(true);
    try {
      const adresse = await createAdresse.mutateAsync({
        rue: newRue.trim(),
        ville: 'Brazzaville',
        country: 'Congo',
        quartierId: newQuartierId,
        landmark: newLandmark.trim() || undefined,
      });
      if (!isCurrentSession()) return;
      setSelectedAdresseId(adresse.id);
      setShowAddressForm(false);
      setNewRue('');
      setNewQuartierId('');
      setNewLandmark('');
      toast.success('Adresse enregistrée');
    } catch {
      if (!isCurrentSession()) return;
      toast.error('Impossible d\'enregistrer l\'adresse');
    } finally {
      if (isCurrentSession()) setSavingAddress(false);
    }
  }

  async function handleCheckout() {
    if (!isCurrentSession()) return;
    const state = queryClient.getQueryState(checkoutQuoteQueryOptions(token, quoteDto, cartSignature).queryKey);
    if (submitting.current || !quoteReady || !quote || queryClient.isMutating() > 0 ||
        !checkoutCacheCurrent(state, quote)) {
      toast.error('Attendez la validation du devis avant de commander.');
      return;
    }
    if (maintenance) {
      toast.error(maintenance);
      return;
    }
    if (vendorServesNobody) {
      toast.error('Ce vendeur ne prend pas de commande pour le moment.');
      return;
    }
    // Même règle que `OrderValidator.validateMinimumOrderAmount` : le serveur
    // reste l'autorité, on lui évite juste un aller-retour perdu.
    if (minimumError) {
      toast.error(minimumError);
      return;
    }
    if (cartIsPreorder && !scheduledFor) {
      toast.error('Veuillez choisir un créneau de retrait pour cette pré-commande');
      return;
    }
    if (isDelivery && !selectedAdresseId) {
      toast.error('Veuillez sélectionner une adresse de livraison');
      return;
    }
    if (!phoneIsValid) {
      setPhoneTouched(true);
      toast.error('Veuillez saisir un numéro de téléphone valide');
      return;
    }
    // ── `begin_checkout` ────────────────────────────────────────────────────
    //
    // Émis ici, et pas à l'affichage de la page : sur le web, le panier et le
    // tunnel de commande vivent sur le même écran. Le déclencher à l'affichage
    // le rendrait rigoureusement égal à `view_cart` — une étape de tunnel qui
    // ne perd jamais personne n'apprend rien.
    //
    // Après les validations, donc : c'est le moment où le client a réellement
    // engagé sa commande. Les mêmes contrôles existent sur l'application, au
    // même endroit du parcours.
    analytics.track('begin_checkout', {
      item_count: items.length,
      cart_total: subTotal,
    });

    setCheckoutLoading(true);
    submitting.current = true;
    // La forme envoyée est celle que `isValidCongoPhone` a validée — la saisie
    // brute (`+242 06 …`) faisait refuser l'encaissement après la commande.
    const phoneToSend = normalizeCongoPhone(contactPhone);
    try {
      const result = await createOrder.mutateAsync({
        paymentMethod,
        ...quoteDto,
        notes: notes || undefined,
        contactPhone: phoneToSend,
        quoteFingerprint: quote.quoteFingerprint,
        vendorOfferId: quote.vendorOffer?.id ?? null,
      });
      if (!isCurrentSession()) return;

      // `order_created` — la commande **existe** côté serveur : `mutateAsync` a
      // rendu son identifiant. Ce n'est pas le clic sur « Commander » qui est
      // compté (il échoue régulièrement : panier sous le minimum, produit
      // épuisé, vendeur fermé). Unique par `orderId` : la clé d'idempotence
      // fait que rejouer l'appel rend la **même** commande, et une commande
      // n'est créée qu'une fois.
      analytics.trackOnce(onceKey.orderCreated(result.id), 'order_created', {
        order_id: result.id,
        amount: result.total,
        currency: CURRENCY,
        item_count: items.length,
      });

      toast.success(result.orderFlow === 'ACCEPT_FIRST'
        ? 'Commande envoyée — attendez la réponse du restaurant.'
        : 'Commande enregistrée — consultez son détail.');

      router.push(`/commandes/${result.id}`);
    } catch (err: unknown) {
      if (!isCurrentSession()) return;
      // 503 : une maintenance a commencé depuis notre dernière lecture des
      // réglages (jusqu'à 60 s). Les relire affiche le bandeau et désactive
      // le bouton, au lieu d'un refus inexpliqué au prochain clic.
      if (err instanceof ApiError && err.status === 503) {
        void queryClient.invalidateQueries({ queryKey: pricingKeys.platformSettings });
      }
      // F3-11 — l'offre a changé depuis le récapitulatif (terminée, budget
      // épuisé, mise en pause) : on re-chiffre, le client valide le nouveau total.
      if (err instanceof ApiError && ['VENDOR_OFFER_CHANGED', 'QUOTE_CHANGED'].includes(err.code ?? '')) {
        void queryClient.invalidateQueries({ queryKey: ['cart'] });
        void queryClient.invalidateQueries({ queryKey: ['cart', 'quote'] });
      }
      // Lot 1 — le vendeur ne propose plus le mode choisi : relire sa
      // configuration, le sélecteur ne montrera plus que les modes proposés.
      if (err instanceof ApiError && isServiceModeError(err.code)) {
        void queryClient.invalidateQueries({
          queryKey: restaurantKeys.detail(firstItemRestaurantId),
        });
      }
      const msg = (err as { message?: string }).message;
      toast.error(msg ?? 'Impossible de passer la commande');
    } finally {
      submitting.current = false;
      if (isCurrentSession()) setCheckoutLoading(false);
    }
  }

  return (
    <motion.div
      variants={pageVariants}
      initial="initial"
      animate="animate"
      className="mx-auto min-h-screen max-w-7xl px-4 pb-10 pt-5 sm:px-6 lg:px-8"
    >
      <Breadcrumbs links={[{ label: 'Accueil', href: '/' }, { label: 'Nos vendeurs', href: '/restaurants' }]} current="Mon panier" />
      <header className="mb-7">
        <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-ink-900 sm:text-5xl">
          {isEmpty ? 'Mon panier' : 'Finaliser ma commande'}
        </h1>
      </header>

      {guestCartPending && (
        <div role="status" className="mb-6 rounded-2xl border border-cream-300 bg-white p-4 text-sm text-ink-700">
          {guestCartFailed ? (
            <>
              <p>Votre panier n’a pas pu être repris. Vérifiez votre connexion.</p>
              <button
                type="button"
                onClick={() => useGuestCartStore.getState().setAdoption('idle')}
                className="mt-2 font-medium text-tomato-700 underline"
              >
                Réessayer
              </button>
            </>
          ) : (
            <p>Reprise de votre panier…</p>
          )}
        </div>
      )}

      {maintenance && !isEmpty && (
        <div
          role="status"
          className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Commandes momentanément suspendues</p>
            <p className="mt-0.5">{maintenance}</p>
          </div>
        </div>
      )}

      {isEmpty && guestCartPending ? null : isEmpty ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-4 rounded-2xl border border-ink-100 bg-white px-5 py-16 text-center sm:py-24"
        >
          <div className="grid size-16 place-items-center rounded-2xl bg-tomato-50">
            <ShoppingBag className="size-8 text-tomato-700" aria-hidden />
          </div>
          <div>
            <p className="font-semibold text-ink-900 text-lg">Votre panier est vide</p>
            <p className="text-ink-500 text-sm mt-1">Ajoutez des plats depuis un restaurant</p>
          </div>
          <Link
            href="/restaurants"
            className="mt-2 inline-flex min-h-11 items-center rounded-full bg-tomato-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-tomato-700"
          >
            Voir les restaurants
          </Link>
        </motion.div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(19rem,0.52fr)] lg:gap-9">
          {/* Left — items + delivery details */}
          <div className="flex min-w-0 flex-col gap-5">
            {/* Items */}
            <motion.div variants={containerVariants} initial="initial" animate="animate" className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <h2 className="mb-2 flex items-center gap-2 font-display text-xl font-extrabold text-ink-900">
                <ShoppingBag className="size-5 text-tomato-700" aria-hidden />
                Votre panier
              </h2>
              <AnimatePresence>
                {items.map((item) => (
                  <motion.div
                    key={item.id}
                    variants={cardVariants}
                    exit={{ opacity: 0, x: -20, height: 0 }}
                    layout
                    className="flex items-center gap-2 border-t border-ink-100 py-3 first-of-type:border-t-0 sm:gap-4"
                  >
                    {item.product?.imageUrl && (
                      <Image
                        src={item.product.imageUrl}
                        alt={item.product.nom}
                        loader={cloudinaryLoader}
                        width={64}
                        height={64}
                        className="size-11 shrink-0 rounded-xl object-cover sm:size-16"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-ink-900 text-sm truncate">{item.product?.nom}</p>
                      {item.variant?.label && (
                        <p className="text-xs text-ink-500">{item.variant.label}</p>
                      )}
                      <CartLineDetails item={item} />
                      <p className="font-bold text-tomato-700 text-sm mt-0.5">
                        {formatCurrency(cartLineUnitPrice(item) * item.quantite)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        disabled={cartBusy}
                        aria-label={
                          item.quantite === 1
                            ? `Retirer ${item.product?.nom ?? 'cet article'} du panier`
                            : `Diminuer la quantité de ${item.product?.nom ?? 'cet article'}`
                        }
                        onClick={() => {
                          changeQuantity(item.id, item.quantite - 1);
                        }}
                        className="size-10 bg-cream-100 hover:bg-cream-200 rounded-full flex items-center justify-center transition-colors"
                      >
                        {item.quantite === 1 ? (
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                        ) : (
                          <Minus className="w-3.5 h-3.5 text-ink-700" />
                        )}
                      </button>
                      <span className="min-w-4 text-center text-sm font-semibold tabular-nums text-ink-900">{item.quantite}</span>
                      {/* Le « + » était sans plafond : on pouvait porter à 50 la
                          quantité d'un produit dont il restait une unité, et
                          l'apprendre au checkout — après l'adresse et le moyen
                          de paiement. Le serveur refuse désormais (fix S-2) ;
                          l'interface cesse de proposer le geste, ce qui est
                          moins brutal qu'un refus.

                          Le stock est porté par le PRODUIT : deux formats du
                          même produit puisent dans le même compteur, on somme donc
                          toutes les lignes qui le référencent — chacune pesant
                          `quantite × stockConsumption` (F3-10 : un carton de 6
                          retire 6 bouteilles). */}
                      {(() => {
                        const stock = item.product?.stockRestant;
                        const weight = (i: typeof item) => i.variant?.stockConsumption ?? 1;
                        const engaged = items
                          .filter((i) => i.productId === item.productId)
                          .reduce((sum, i) => sum + i.quantite * weight(i), 0);
                        // `null` / `undefined` = illimité, à ne jamais confondre
                        // avec 0 = épuisé.
                        const atMax =
                          stock !== null &&
                          stock !== undefined &&
                          engaged + weight(item) > stock;
                        return (
                          <button
                            aria-label={`Augmenter la quantité de ${item.product?.nom ?? 'cet article'}`}
                            onClick={() =>
                              changeQuantity(item.id, item.quantite + 1)
                            }
                            disabled={atMax || cartBusy}
                            title={
                              atMax
                                ? 'Plus assez de stock pour en ajouter un de ce format'
                                : undefined
                            }
                            className="size-10 bg-tomato-50 hover:bg-tomato-100 rounded-full flex items-center justify-center transition-colors disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-tomato-100"
                          >
                            <Plus className="w-3.5 h-3.5 text-tomato-700" />
                          </button>
                        );
                      })()}
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>

            {/* Delivery mode */}
            <div className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold text-ink-900">
                <Bike className="size-5 text-tomato-700" aria-hidden /> Mode de réception
              </h2>
              {vendorServesNobody ? (
                <p className="text-sm text-ink-500">
                  Ce vendeur ne prend pas de commande pour le moment.
                </p>
              ) : (
                <>
                  <div
                    className={cn(
                      'grid gap-2',
                      serviceModes && serviceModes.delivery !== serviceModes.pickup
                        ? 'grid-cols-1'
                        : 'grid-cols-2',
                    )}
                  >
                    {serviceModes?.delivery !== false && (
                      <button
                        aria-pressed={isDelivery}
                        onClick={() => setIsDelivery(true)}
                        className={cn(
                          'flex flex-col items-center gap-2 p-3 rounded-xl border text-sm font-medium transition-all',
                          isDelivery
                            ? 'border-tomato-500 bg-tomato-100 text-tomato-700'
                            : 'border-cream-300 text-ink-500 hover:border-ink-300',
                        )}
                      >
                        <Bike className="w-5 h-5" />
                        Livraison
                      </button>
                    )}
                    {serviceModes?.pickup !== false && (
                      <button
                        aria-pressed={!isDelivery}
                        onClick={() => setIsDelivery(false)}
                        className={cn(
                          'flex flex-col items-center gap-2 p-3 rounded-xl border text-sm font-medium transition-all',
                          !isDelivery
                            ? 'border-tomato-500 bg-tomato-100 text-tomato-700'
                            : 'border-cream-300 text-ink-500 hover:border-ink-300',
                        )}
                      >
                        <Store className="w-5 h-5" />
                        Retrait
                      </button>
                    )}
                  </div>
                  {serviceModes && serviceModes.delivery !== serviceModes.pickup && (
                    <p className="mt-2 text-xs text-ink-500">
                      {serviceModes.delivery
                        ? 'Ce vendeur propose uniquement la livraison.'
                        : 'Ce vendeur propose uniquement le retrait sur place.'}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Address selection (delivery only) */}
            <AnimatePresence>
              {isDelivery && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5 overflow-hidden"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-display text-xl font-extrabold text-ink-900">Adresse de livraison</h2>
                    <button
                      onClick={() => setShowAddressForm((v) => !v)}
                      className="flex items-center gap-1 text-xs text-tomato-700 font-medium hover:text-ink-900"
                    >
                      <PlusIcon className="w-3.5 h-3.5" />
                      Nouvelle adresse
                    </button>
                  </div>

                  {/* Saved addresses */}
                  {adresses.length > 0 && (
                    <div className="flex flex-col gap-2 mb-3">
                      {adresses.map((adresse) => (
                        <button
                          key={adresse.id}
                          aria-pressed={selectedAdresseId === adresse.id}
                          onClick={() => setSelectedAdresseId(adresse.id)}
                          className={cn(
                            'flex items-start gap-3 p-3 rounded-xl border text-left transition-all',
                            selectedAdresseId === adresse.id
                              ? 'border-tomato-500 bg-tomato-100'
                              : 'border-cream-300 hover:border-ink-300',
                          )}
                        >
                          <div className={cn(
                            'w-4 h-4 rounded-full border-2 shrink-0 mt-0.5 flex items-center justify-center',
                            selectedAdresseId === adresse.id ? 'border-tomato-500' : 'border-ink-300',
                          )}>
                            {selectedAdresseId === adresse.id && (
                              <div className="w-2 h-2 bg-tomato-600 rounded-full" />
                            )}
                          </div>
                          <div>
                            <p className="text-sm font-medium text-ink-900">{adresse.rue}</p>
                            <p className="text-xs text-ink-500">{adresse.ville}{adresse.quartier ? ` — ${adresse.quartier.nom}` : ''}</p>
                            <AddressPrecisionHint adresse={adresse} />
                          </div>
                          {adresse.isDefault && (
                            <span className="ml-auto text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full font-medium">
                              Défaut
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {adresses.length === 0 && !showAddressForm && (
                    <p className="text-sm text-ink-500 text-center py-2">
                      Aucune adresse enregistrée — ajoutez-en une
                    </p>
                  )}

                  {/* New address form */}
                  <AnimatePresence>
                    {showAddressForm && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="flex flex-col gap-2 pt-3 border-t border-cream-200 overflow-hidden"
                      >
                        <label className="flex flex-col gap-1 text-xs font-medium text-ink-700">
                          Quartier
                          <select
                            required
                            value={newQuartierId}
                            onChange={(e) => setNewQuartierId(e.target.value)}
                            className="w-full text-sm font-normal border border-cream-300 bg-white text-ink-900 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-tomato-500/20 focus:border-tomato-500 transition-all"
                          >
                            <option value="">Quartier (obligatoire)</option>
                            {quartiers.map((q) => (
                              <option key={q.id} value={q.id}>{q.nom}</option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-ink-700">
                          Rue ou précision
                          <input
                            type="text"
                            required
                            value={newRue}
                            onChange={(e) => setNewRue(e.target.value)}
                            placeholder="Ex : Rue Mfilou, face pharmacie"
                            className="w-full text-sm font-normal border border-cream-300 bg-white text-ink-900 placeholder:text-ink-500 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-tomato-500/20 focus:border-tomato-500 transition-all"
                          />
                        </label>
                        <label className="flex flex-col gap-1 text-xs font-medium text-ink-700">
                          Point de repère pour le livreur
                          <input
                            type="text"
                            value={newLandmark}
                            onChange={(e) => setNewLandmark(e.target.value)}
                            placeholder="Ex : portail bleu face à la pharmacie"
                            className="w-full text-sm font-normal border border-cream-300 bg-white text-ink-900 placeholder:text-ink-500 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-tomato-500/20 focus:border-tomato-500 transition-all"
                          />
                        </label>
                        <div className="flex gap-2">
                          <button
                            onClick={() => { setShowAddressForm(false); setNewRue(''); setNewQuartierId(''); setNewLandmark(''); }}
                            className="flex-1 py-2 text-sm text-ink-500 border border-cream-300 rounded-xl hover:bg-cream-100 transition-colors"
                          >
                            Annuler
                          </button>
                          <button
                            onClick={handleSaveAddress}
                            disabled={!newRue.trim() || !newQuartierId || savingAddress}
                            className="flex-1 py-2 text-sm bg-tomato-600 text-white font-medium rounded-xl hover:bg-tomato-700 transition-colors disabled:opacity-60 flex items-center justify-center gap-1"
                          >
                            {savingAddress ? (
                              <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            ) : (
                              <><Check className="w-3.5 h-3.5" /> Enregistrer</>
                            )}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Contact phone — obligatoire pour le paiement manuel MTN/Airtel */}
            <div className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <label htmlFor={`${fieldId}-phone`} className="block text-sm font-medium text-ink-700 mb-2">
                <span className="flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5" />
                  Numéro de contact <span className="text-danger">*</span>
                </span>
              </label>
              <input
                id={`${fieldId}-phone`}
                type="tel"
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                onBlur={() => setPhoneTouched(true)}
                placeholder="+242 06 XXX XX XX"
                aria-invalid={phoneError}
                aria-describedby={`${fieldId}-phone-hint`}
                className={cn(
                  'w-full text-sm border bg-white text-ink-900 placeholder:text-ink-500 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 transition-all',
                  phoneError
                    ? 'border-rose-300 focus:ring-rose-500/20 focus:border-rose-400'
                    : 'border-cream-300 focus:ring-tomato-500/20 focus:border-tomato-500',
                )}
              />
              {phoneError ? (
                <p id={`${fieldId}-phone-hint`} className="text-xs text-rose-600 mt-1.5">
                  Format invalide — utilisez +242 06 XX XX XX XX (MTN/Airtel Congo)
                </p>
              ) : (
                <p id={`${fieldId}-phone-hint`} className="text-xs text-ink-500 mt-1.5">
                  Le livreur et l&apos;agent paiement vous joindront sur ce numéro
                </p>
              )}
            </div>

            {/* Notes */}
            <div className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <label htmlFor={`${fieldId}-notes`} className="block text-sm font-medium text-ink-700 mb-2">Note pour le restaurant</label>
              <textarea
                id={`${fieldId}-notes`}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: sans piment, sans oignon..."
                rows={2}
                className="w-full text-sm border border-cream-300 bg-white text-ink-900 placeholder:text-ink-500 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-tomato-500/20 focus:border-tomato-500 transition-all"
              />
            </div>
          </div>

          {/* Right — promo, payment, total */}
          <div className="flex flex-col gap-4">
            {/* Promo code */}
            <div className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <label htmlFor={`${fieldId}-promo`} className="block text-sm font-medium text-ink-700 mb-2">Code promo</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-500" />
                  <input
                    id={`${fieldId}-promo`}
                    type="text"
                    value={promoCode}
                    onChange={(e) => {
                      promoRequest.current++;
                      setPromoCode(e.target.value.toUpperCase());
                      setPromoResult(null);
                      setAppliedPromoCode(null);
                      setPromoLoading(false);
                    }}
                    placeholder="BIENVENUE500"
                    className="w-full pl-8 pr-3 py-2.5 text-sm border border-cream-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-tomato-500/20 focus:border-tomato-500 transition-all"
                  />
                </div>
                <button
                  onClick={handleValidatePromo}
                  disabled={!promoCode || promoLoading || !quoteReady}
                  className="px-3 py-2.5 bg-tomato-600 text-white text-sm font-medium rounded-xl hover:bg-tomato-700 transition-colors disabled:opacity-60"
                >
                  {promoLoading ? '...' : 'OK'}
                </button>
              </div>
              {promoResult?.valid && (
                <p className="text-xs text-success mt-1.5 font-medium">
                  ✓ {promoResult.description}
                </p>
              )}
            </div>

            {/* Paiement */}
            <div className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <h2 className="mb-3 flex items-center gap-2 font-display text-xl font-extrabold text-ink-900">
                <Wallet className="size-5 text-tomato-700" aria-hidden /> Mode de paiement
              </h2>
              <div className="flex flex-col gap-2">
                {paymentOperators.map(({ code, label, available }) => (
                  <button
                    key={code}
                    aria-pressed={paymentMethod === code}
                    onClick={() => available && setPaymentMethod(code)}
                    disabled={!available}
                    className={cn(
                      'flex items-center gap-3 p-3 rounded-xl border text-sm transition-all text-left',
                      paymentMethod === code
                        ? 'border-tomato-500 bg-tomato-100 text-tomato-700'
                        : 'border-cream-300 text-ink-700 hover:border-ink-300',
                      !available && 'opacity-50 cursor-not-allowed',
                    )}
                  >
                    <div className={cn('w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0', paymentMethod === code ? 'border-tomato-500' : 'border-ink-300')}>
                      {paymentMethod === code && <div className="w-2 h-2 bg-tomato-600 rounded-full" />}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn('w-2 h-2 rounded-full shrink-0', code === 'MTN_MOMO' ? 'bg-yellow-400' : 'bg-red-500')} />
                      <span>{label}</span>
                    </div>
                    {!available && (
                      <span className="ml-auto text-[11px] text-warning">Indisponible</span>
                    )}
                  </button>
                ))}
              </div>

              {/* Ce que le client va devoir faire — dépend du rail d'encaissement
                  en service, servi par le serveur. Le numéro d'encaissement et le
                  montant du mode manuel viennent de la réponse de `POST /payments`,
                  jamais d'une variable d'environnement du front : celle-ci se
                  périme sans que personne ne s'en aperçoive. */}
              <div className="mt-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                <p className="text-xs font-semibold text-amber-800 mb-1">
                  Comment se passe le paiement
                </p>
                <p className="text-xs text-amber-700 leading-relaxed">
                  Votre commande est d’abord enregistrée. Son détail vous indique quand le paiement est autorisé.
                  Pour une commande soumise à acceptation, attendez l’accord du restaurant avant de payer.
                </p>
              </div>
            </div>

            {/* Points fidélité toggle */}
            {/* Le seuil vient du serveur : il est passé de 100 à 1 point avec
                le forfait par commande, et le coder en dur aurait rendu la
                section invisible pour tout le monde. */}
            {platformSettings && loyaltyPoints >= platformSettings.loyaltyMinRedemption && (
              <LoyaltyToggle
                points={loyaltyPoints}
                pointValueXaf={platformSettings.loyaltyPointValueXaf}
                active={useLoyaltyPoints}
                discountXaf={quote ? loyaltyDiscount : null}
                pointsUsed={quote ? loyaltyPointsUsed : null}
                onToggle={() => setUseLoyaltyPoints((v) => !v)}
              />
            )}

            {/* Section preorder */}
            {cartIsPreorder && (
              <motion.div variants={cardVariants} className="bg-white rounded-2xl border border-orange-200 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <CalendarIcon className="w-5 h-5 text-orange-600" />
                  <h3 className="font-semibold text-ink-900">
                    Date et heure de retrait
                    <span className="ml-2 text-xs font-normal text-orange-700 bg-orange-100 px-2 py-0.5 rounded">
                      Requis
                    </span>
                  </h3>
                </div>

                {scheduledFor ? (
                  <div className="flex items-center justify-between gap-3 bg-orange-50 rounded-xl px-4 py-3">
                    <div>
                      <p className="font-semibold text-ink-900">
                        {formatScheduledForFr(scheduledFor)}
                      </p>
                      <p className="text-xs text-ink-700 mt-0.5">
                        Préavis vendeur : {leadHours}h
                      </p>
                    </div>
                    <button
                      onClick={() => setPickerOpen(true)}
                      className="text-sm text-tomato-700 hover:text-ink-900 font-medium"
                    >
                      Modifier
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => setPickerOpen(true)}
                    className="w-full px-4 py-3 rounded-xl border-2 border-dashed border-orange-300 text-orange-700 font-medium hover:bg-orange-50"
                  >
                    Choisir un créneau
                  </button>
                )}

                <div className="mt-3 flex gap-2 text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>
                    Le vendeur peut annuler jusqu&apos;à J-1. Remboursement sous 48h.
                  </p>
                </div>
              </motion.div>
            )}

            <section aria-labelledby={`${fieldId}-summary`} className="rounded-2xl border border-ink-100 bg-white p-4 sm:p-5">
              <h2 id={`${fieldId}-summary`} className="mb-4 font-display text-xl font-extrabold text-ink-900">
                Récapitulatif
              </h2>
              <div className="flex flex-col gap-2 text-sm">
                <div className="flex justify-between text-ink-700">
                  <span>Sous-total</span>
                  <span>{quote ? formatCurrency(quote.subTotal) : '…'}</span>
                </div>
                {isDelivery && (
                  <div className="flex justify-between text-ink-700">
                    <span>Livraison</span>
                    <span>{quote ? formatCurrency(quote.deliveryFee) : '…'}</span>
                  </div>
                )}
                <div className="flex justify-between text-ink-700">
                  <span>Frais de service</span>
                  <span>{quote ? formatCurrency(quote.serviceFee) : '…'}</span>
                </div>
                {vendorOffer && vendorOffer.discountXaf > 0 && (
                  <div
                    data-testid="checkout-vendor-offer"
                    className="flex justify-between text-success font-medium"
                  >
                    <span>{vendorOffer.label}</span>
                    <span>-{formatCurrency(vendorOffer.discountXaf)}</span>
                  </div>
                )}
                {discount > 0 && (
                  <div className="flex justify-between text-success font-medium">
                    <span>Code promo</span>
                    <span>-{formatCurrency(discount)}</span>
                  </div>
                )}
                {loyaltyDiscount > 0 && (
                  <div className="flex justify-between text-warning font-medium">
                    {/* Points réellement consommés, pas le solde : le serveur
                        n'en prend jamais plus que le montant dû. */}
                    <span>Points fidélité ({loyaltyPointsUsed} pts)</span>
                    <span>-{formatCurrency(loyaltyDiscount)}</span>
                  </div>
                )}
                <div className="h-px bg-cream-200 my-1" />
                <div className="flex justify-between gap-2 font-display text-lg font-extrabold text-ink-900">
                  <span>Total</span>
                  <span>{quote ? formatCurrency(quote.total) : '…'}</span>
                </div>
              </div>

              {!quoteReady && quoteDto !== null && (
                <div role="status" className="mt-3 text-sm text-amber-800">
                  <p>{cartError
                    ? 'Impossible de vérifier votre panier. Rechargez-le avant de commander.'
                    : quoteQuery.isError
                      ? (quoteQuery.error instanceof Error ? quoteQuery.error.message : 'Le devis est indisponible.')
                      : 'Vérification du montant de votre commande…'}</p>
                  {cartError
                    ? <button type="button" className="mt-2 underline" disabled={cartFetching} onClick={() => void refetchCart()}>Recharger le panier</button>
                    : quoteQuery.isError && <button type="button" className="mt-2 underline" onClick={() => void quoteQuery.refetch()}>Réessayer le devis</button>}
                </div>
              )}

              {/* Validation hint */}
              {minimumError && (
                <p className="flex items-center gap-1.5 text-xs text-tomato-600 mt-3">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {minimumError}
                </p>
              )}
              {isDelivery && !selectedAdresseId && (
                <p className="flex items-center gap-1.5 text-xs text-warning mt-3">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  Sélectionnez une adresse de livraison
                </p>
              )}
              {!phoneIsValid && (
                <p className="flex items-center gap-1.5 text-xs text-warning mt-3">
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  Renseignez un numéro de contact valide
                </p>
              )}

              <button
                onClick={handleCheckout}
                disabled={checkoutLoading || blocker !== null}
                className="mt-5 hidden min-h-12 w-full items-center justify-center gap-2 rounded-full bg-tomato-600 px-4 text-sm font-bold text-white transition-colors hover:bg-tomato-700 lg:flex disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {checkoutButtonContent}
              </button>
            </section>
          </div>
        </div>
      )}

      {/* Sous `lg`, le récapitulatif arrive après tous les blocs : le total et
          « Commander » restent à portée de pouce. `sticky`, pas `fixed` : la
          barre s'arrête avant le pied de page, et la page animée par une
          transformation ne fausse pas son positionnement. */}
      {!isEmpty && (
        <div className="sticky bottom-0 z-30 -mx-4 sm:-mx-6 mt-5 border-t border-ink-100 bg-white shadow-lg pb-safe lg:hidden">
          <div className="px-4 sm:px-6 py-3">
            {blocker && <p className="mb-2 text-xs text-warning">{blocker}</p>}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0">
                <p className="text-xs text-ink-500">Total</p>
                <p className="font-bold text-ink-900">{quote ? formatCurrency(quote.total) : '…'}</p>
              </div>
              <button
                onClick={handleCheckout}
                disabled={checkoutLoading || blocker !== null}
                className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-tomato-600 px-5 text-sm font-bold text-white transition-colors hover:bg-tomato-700 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {checkoutButtonContent}
              </button>
            </div>
          </div>
        </div>
      )}

      <PreorderSlotPicker
        open={pickerOpen}
        leadHours={leadHours}
        currentValue={scheduledFor}
        onSelect={(d) => { setScheduledFor(d); setPickerOpen(false); }}
        onCancel={() => setPickerOpen(false)}
      />
    </motion.div>
  );
}

function formatScheduledForFr(d: Date): string {
  const days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin',
                  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const hh = String(d.getHours()).padStart(2, '0');
  const mn = String(d.getMinutes()).padStart(2, '0');
  return `${days[d.getDay()]} ${d.getDate()} ${months[d.getMonth()]} à ${hh}:${mn}`;
}
