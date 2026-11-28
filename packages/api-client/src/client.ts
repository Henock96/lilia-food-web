import { assertCurrentSession, sessionSignal, type AuthCredential } from './auth-session';
import { installationHeaders } from './installation-id';
import { resolveApiUrl, serverSideExplicit } from './api-url';

// `process.env.NEXT_PUBLIC_API_URL` est référencée **statiquement** : Next
// l'inline au build dans le bundle navigateur. Règles : `api-url.ts`.
export const API_URL = resolveApiUrl({
  explicit:
    typeof window !== 'undefined'
      ? process.env.NEXT_PUBLIC_API_URL
      : serverSideExplicit(process.env.API_URL, process.env.NEXT_PUBLIC_API_URL),
  nodeEnv: process.env.NODE_ENV,
});

/**
 * Capacité de paiement annoncée à chaque requête.
 *
 * `provider` signifie : « je sais conduire un encaissement piloté par le
 * prestataire » — demande envoyée sur le téléphone du client, écran d'attente,
 * interrogation du statut jusqu'à l'issue.
 *
 * Le serveur refuse d'ouvrir un tel encaissement à un client qui ne l'annonce
 * pas (426 `CLIENT_UPGRADE_REQUIRED`). Sans cette garde, une application écrite
 * pour le virement manuel affiche sa consigne avec un numéro vide pendant que
 * le prestataire sollicite réellement le téléphone du client.
 *
 * ⚠️ Déclaratif, donc falsifiable : ce n'est pas un contrôle de sécurité, mais
 * un contrôle de compatibilité. Ne jamais s'en servir pour autoriser quoi que
 * ce soit.
 */
const PAYMENT_FLOW_CAPABILITY = 'provider';

/**
 * Taille de page maximale acceptée par l'API (`MAX_PAGE_SIZE` côté backend).
 *
 * Elle est écrite ici parce qu'elle était jusqu'ici devinée, différemment, à
 * chaque appel : `limit=200` sur le catalogue, `limit=100` sur les vendeurs.
 * Le serveur répond 400 au-delà, et un 400 sur une liste se lit comme une liste
 * vide — c'est ainsi que le back-office produits est devenu muet sans qu'aucune
 * erreur ne s'affiche nulle part.
 *
 * ⚠️ Demander plus n'est jamais la bonne réponse à « il me manque des
 * éléments » : il faut paginer. Cette constante est un plafond, pas un objectif.
 */
export const MAX_PAGE_SIZE = 100;

type FetchOptions = RequestInit & {
  token?: AuthCredential | null;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /**
     * Code métier renvoyé par le backend quand il en pose un
     * (`PAYMENT_NOT_MANUAL`, `PAYOUT_IN_PROGRESS`, `ORDER_NOT_READY`…).
     *
     * Sans lui, l'interface ne peut réagir qu'au code HTTP et doit deviner en
     * lisant le message français — qui n'est pas un contrat. Utile surtout sur
     * les 409 de paiement, où « déjà payé » et « virement en cours » appellent
     * deux réactions opposées.
     */
    public code?: string,
    /**
     * Le reste de `error` — ce qu'un refus porte en plus de son code, comme
     * l'identifiant de la réclamation déjà ouverte (`CLAIM_ALREADY_OPEN`).
     */
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Construit l'`ApiError` d'une réponse non-OK, code métier compris.
 *
 * ⚠️ `HttpExceptionFilter` extrait le `message` du payload d'exception et range
 * **tout le reste** sous `error` : un `ConflictException({ message, code })`
 * arrive donc en `{ message, error: { code } }`, pas avec un `code` à la racine.
 * On lit les deux, pour ne pas dépendre de ce détail de rangement.
 */
async function toApiError(response: Response): Promise<ApiError> {
  const body = (await response
    .json()
    .catch(() => ({ message: response.statusText }))) as {
    message?: string | string[];
    code?: string;
    error?: ({ code?: string } & Record<string, unknown>) | string | null;
  };
  const message = Array.isArray(body.message)
    ? body.message.join(' ')
    : (body.message ?? `HTTP ${response.status}`);
  const details =
    body.error && typeof body.error === 'object' ? body.error : undefined;
  return new ApiError(
    response.status,
    message,
    body.code ?? details?.code,
    details,
  );
}

/**
 * Client HTTP par défaut.
 *
 * Le backend Lilia migre progressivement vers une enveloppe normalisée
 * `{ data, message?, meta? }` (voir branche `api-contract-v2`). Pour tolérer
 * les deux formats pendant la migration, ce helper :
 *  1. détecte explicitement la présence de la clé `data` ;
 *  2. déballe `data` quand elle existe ;
 *  3. en dev uniquement, avertit lorsqu'une route renvoie une réponse non
 *     enveloppée pour faciliter le repérage des endpoints restants à migrer.
 *
 * Pour les endpoints qui ne doivent pas être déballés (pagination
 * `{ data, total, page, limit }`, etc.), utiliser {@link apiClientRaw}.
 */
/**
 * Lot 3 (30/10/2026) — capacité « accepter puis payer », **déclarée par
 * application**, jamais par défaut : le back-office sait répondre à une
 * demande (`DEMANDE_ENVOYEE`), le site client ne sait pas encore attendre
 * l'accord du vendeur avant de payer. Une application qui n'appelle pas
 * {@link declareOrderFlowCapability} reste dans le parcours historique.
 */
let orderFlowCapability: string | null = null;

export function declareOrderFlowCapability(value: 'accept-first' | null): void {
  orderFlowCapability = value;
}

function orderFlowHeaders(): Record<string, string> {
  return orderFlowCapability ? { 'X-Lilia-Order-Flow': orderFlowCapability } : {};
}

export async function apiClient<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options;
  assertCurrentSession(token);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Lilia-Payment-Flow': PAYMENT_FLOW_CAPABILITY,
    ...orderFlowHeaders(),
    // Signal anti-abus du parrainage. Vide côté serveur (pas de `localStorage`)
    // et en navigation privée stricte : le serveur traite un signal absent
    // comme absent. ⚠️ Tout en-tête ajouté ici doit l'être aussi dans
    // `lilia-backend/apps/lilia-app/src/common/http/cors-headers.ts`.
    ...installationHeaders(),
    ...(token ? { Authorization: `Bearer ${typeof token === 'string' ? token : token.getToken()}` } : {}),
    ...(fetchOptions.headers as Record<string, string>),
  };

  assertCurrentSession(token);
  const response = await sessionFetch(`${API_URL}${path}`, token, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  const json: unknown = await sessionBody(response, token);
  if (response.status === 204) return undefined as T;

  if (json !== null && typeof json === 'object' && 'data' in json) {
    return (json as { data: T }).data;
  }

  if (process.env.NODE_ENV !== 'production') {
    // eslint-disable-next-line no-console
    console.warn(
      `[apiClient] ${path} response not wrapped in { data }. Migrate backend or use apiClientRaw.`,
    );
  }

  return json as T;
}

/**
 * Échappatoire — variante de {@link apiClient} qui retourne le JSON **brut**,
 * sans déballer l'enveloppe `{ data }`. À utiliser pour :
 *  - les réponses paginées `{ data, total, page, limit }` dont on doit
 *    conserver les métadonnées ;
 *  - les endpoints legacy non encore migrés vers l'enveloppe v2 qui renvoient
 *    déjà directement le payload ;
 *  - les routes externes qui ne suivent pas la convention Lilia.
 */
export async function apiClientRaw<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { token, ...fetchOptions } = options;
  assertCurrentSession(token);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Lilia-Payment-Flow': PAYMENT_FLOW_CAPABILITY,
    ...orderFlowHeaders(),
    // Signal anti-abus du parrainage. Vide côté serveur (pas de `localStorage`)
    // et en navigation privée stricte : le serveur traite un signal absent
    // comme absent. ⚠️ Tout en-tête ajouté ici doit l'être aussi dans
    // `lilia-backend/apps/lilia-app/src/common/http/cors-headers.ts`.
    ...installationHeaders(),
    ...(token ? { Authorization: `Bearer ${typeof token === 'string' ? token : token.getToken()}` } : {}),
    ...(fetchOptions.headers as Record<string, string>),
  };

  assertCurrentSession(token);
  const response = await sessionFetch(`${API_URL}${path}`, token, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    throw await toApiError(response);
  }

  const json = (await sessionBody(response, token)) as T;
  return json;
}

/**
 * Segment `.` ou `..` dans le chemin, y compris encodé (`%2e`), ou antislash.
 * L'analyseur d'URL du navigateur et de Node résout ces trois formes avant
 * d'envoyer la requête.
 */
const PATH_TRAVERSAL = /(^|\/)(\.|%2e){1,2}(\/|$)|\\/i;

/**
 * WSEC-08 (audit du 28/11/2026) — traversée de chemin côté client.
 *
 * Next décode les segments dynamiques : `/commandes/x%2F..%2Fautre` donne
 * l'identifiant `x/../autre`, interpolé tel quel dans `/orders/${id}`. Le
 * navigateur envoyait alors, **avec le jeton du client**, une requête vers une
 * autre route de l'API, choisie par l'auteur du lien (constaté en production
 * sur `/restaurants/zzz%2F..%2F<id>`).
 *
 * Contrôlé ici, par où passent tous les appels, plutôt qu'à chacune des
 * quelque cinquante interpolations : un hook ajouté demain est couvert sans
 * qu'on y pense. Le refus prend la forme d'un 404 — pour l'interface, un
 * identifiant qui ne désigne rien n'est pas une panne.
 */
export function assertSafeApiPath(url: string): void {
  const path = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '').split(/[?#]/, 1)[0] ?? '';
  if (PATH_TRAVERSAL.test(path)) {
    throw new ApiError(404, 'Ressource introuvable.', 'INVALID_PATH');
  }
}

/**
 * Fetch with session fencing. A 401 is retried once with a refreshed token.
 *
 * Writes included (WSEC-15, audit du 28/11/2026): every 401 the backend emits
 * is raised before any side effect (auth guards, UID check at the top of a
 * service), so the rejected write never ran. Without the retry, a « Commander »
 * or « Payer » clicked with a token expired during sleep logged the client out.
 */
export async function sessionFetch(url: string, token: AuthCredential | null | undefined, options: RequestInit = {}): Promise<Response> {
  assertSafeApiPath(url);
  assertCurrentSession(token);
  const credential = token && typeof token !== 'string' ? token : undefined;
  const sentToken = credential?.getToken();
  const signal = sessionSignal(token, options.signal);
  const send = async (refreshed?: string) => {
    assertCurrentSession(token);
    const headers = new Headers(options.headers);
    const needsAuthorization = Boolean(token) && !headers.has('Authorization');
    if (credential) headers.set('Authorization', `Bearer ${credential.getToken()}`);
    else if (typeof token === 'string' && needsAuthorization) headers.set('Authorization', `Bearer ${token}`);
    if (refreshed) headers.set('Authorization', `Bearer ${refreshed}`);
    try {
      const response = await fetch(url, {
        ...options,
        signal,
        ...(refreshed || credential || needsAuthorization ? { headers } : {}),
      });
      assertCurrentSession(token);
      return response;
    } catch (error) {
      assertCurrentSession(token);
      throw error;
    }
  };
  let response = await send();
  if (!credential || response.ok) return response;
  let error = await toApiError(response);
  assertCurrentSession(token);
  const authCode = error.code === 'ACCOUNT_REVOKED' || error.code === 'ACCOUNT_NOT_SYNCED';
  if (error.status === 401 && !authCode) {
    let refreshed: string;
    try {
      // A delayed 401 may belong to the token another request already replaced.
      const currentToken = credential.getToken();
      refreshed = currentToken !== sentToken ? currentToken : await credential.refresh();
    } finally {
      assertCurrentSession(token);
    }
    response = await send(refreshed);
    if (response.ok) return response;
    error = await toApiError(response);
    assertCurrentSession(token);
  }
  if (error.status === 401 || error.code === 'ACCOUNT_REVOKED' || error.code === 'ACCOUNT_NOT_SYNCED') {
    await credential.onAuthError(error);
    assertCurrentSession(token);
  }
  throw error;
}

async function sessionBody(response: Response, token: AuthCredential | null | undefined): Promise<unknown> {
  try {
    // A successful deletion may intentionally have no representation.
    if (response.status === 204) return undefined;
    return await response.json();
  } finally {
    assertCurrentSession(token);
  }
}
