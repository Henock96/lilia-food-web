import { describe, expect, it } from 'vitest';
import { PASSWORD_MIN_LENGTH, passwordProblem } from './password-policy';

describe('passwordProblem (WSEC-07)', () => {
  it.each(['abc123', 'azertyui', '12345678', ''])('refuse %j', (password) => {
    expect(passwordProblem(password)).not.toBeNull();
  });

  it.each(['brazza2026', 'Mangue 42 !', 'éléphant9'])('accepte %j', (password) => {
    expect(passwordProblem(password)).toBeNull();
  });

  it('exige au moins 8 caractères', () => {
    expect(PASSWORD_MIN_LENGTH).toBeGreaterThanOrEqual(8);
  });
});
