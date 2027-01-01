import { describe, expect, it } from 'vitest';
import { authErrorFromLocation, publicAuthCallbackUrl, publicPasswordResetUrl } from '@/services/authRedirect';

describe('production auth redirects', () => {
  it('always uses the production callback and password reset origin', () => {
    expect(publicAuthCallbackUrl()).toBe('https://versik.vercel.app/auth/callback');
    expect(publicPasswordResetUrl()).toBe('https://versik.vercel.app/obnovit-heslo');
    expect(publicAuthCallbackUrl()).not.toContain('localhost:3000');
  });

  it('reads Supabase errors from query and hash callback formats', () => {
    expect(authErrorFromLocation(new URL('https://versik.vercel.app/auth/callback?error=access_denied&error_code=otp_expired') as unknown as Location)).toEqual({code: 'otp_expired', description: ''});
    expect(authErrorFromLocation(new URL('https://versik.vercel.app/auth/callback#error=access_denied&error_description=Expired%20link') as unknown as Location)).toEqual({code: 'access_denied', description: 'Expired link'});
  });
});
