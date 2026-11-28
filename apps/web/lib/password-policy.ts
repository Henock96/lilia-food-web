/**
 * Règle de mot de passe à l'inscription (WSEC-07, audit du 28/11/2026).
 *
 * Le site acceptait le minimum de Firebase, 6 caractères. La règle passe à
 * 8 caractères, dont au moins une lettre et un chiffre : assez pour écarter
 * les mots de passe les plus devinés, sans imposer de symbole qu'un clavier
 * de téléphone rend pénible.
 *
 * ⚠️ Un contrôle côté navigateur se contourne. La même règle doit être posée
 * dans la console Firebase (Authentication → Settings → Password policy) pour
 * s'appliquer aussi aux applications mobiles et à un appel direct.
 */
export const PASSWORD_MIN_LENGTH = 8;

export const PASSWORD_HINT = `Au moins ${PASSWORD_MIN_LENGTH} caractères, dont une lettre et un chiffre`;

/** Message d'erreur, ou `null` si le mot de passe est accepté. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  if (!/\p{L}/u.test(password) || !/\d/.test(password)) {
    return 'Le mot de passe doit contenir au moins une lettre et un chiffre.';
  }
  return null;
}

/**
 * Réponse à une demande de réinitialisation (WSEC-09) : la même, que le
 * compte existe ou non. « Aucun compte associé à cet email » permettait de
 * vérifier, une adresse après l'autre, qui est client de Lilia Food.
 */
export const RESET_PASSWORD_SENT =
  'Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.';
