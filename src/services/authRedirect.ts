export const PUBLIC_APP_ORIGIN = 'https://versik.vercel.app';
export const AUTH_CALLBACK_PATH = '/auth/callback';
export const PASSWORD_RESET_PATH = '/obnovit-heslo';

export function publicAuthCallbackUrl(): string {
  return new URL(AUTH_CALLBACK_PATH, PUBLIC_APP_ORIGIN).href;
}

export function publicPasswordResetUrl(): string {
  return new URL(PASSWORD_RESET_PATH, PUBLIC_APP_ORIGIN).href;
}

export function authErrorFromLocation(location: Location): { code: string; description: string } | null {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  const code = query.get('error_code') ?? query.get('error') ?? hash.get('error_code') ?? hash.get('error');
  if (!code) return null;
  return { code, description: query.get('error_description') ?? hash.get('error_description') ?? '' };
}
