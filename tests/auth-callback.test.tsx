import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthCallback } from '@/pages/Auth';

const api = vi.hoisted(() => ({exchangeCodeForSession: vi.fn(), resend: vi.fn()}));
let session: unknown = null;
vi.mock('@/integrations/supabase/client', () => ({supabase: {auth: api}}));
vi.mock('@/context/StudyContext', () => ({useSession: () => ({session, loading: false, recovery: false})}));

describe('auth callback', () => {
  beforeEach(() => { cleanup(); session = null; api.exchangeCodeForSession.mockReset(); api.resend.mockReset(); api.resend.mockResolvedValue({error: null}); });
  afterEach(() => cleanup());

  it('exchanges a one-time PKCE code and then continues to the app', async () => {
    api.exchangeCodeForSession.mockResolvedValue({data: {session: {user: {id: 'u'}}}, error: null});
    session = {user: {id: 'u'}};
    window.history.replaceState({}, '', '/auth/callback?code=one-time-code');
    render(<MemoryRouter initialEntries={['/auth/callback?code=one-time-code']}><AuthCallback /></MemoryRouter>);
    await waitFor(() => expect(api.exchangeCodeForSession).toHaveBeenCalledWith('one-time-code'));
    expect(screen.queryByText(/nepodařilo dokončit/i)).not.toBeInTheDocument();
  });

  it('shows a resend action for an expired or already used token', async () => {
    window.history.replaceState({}, '', '/auth/callback?error=access_denied&error_code=otp_expired');
    render(<MemoryRouter initialEntries={['/auth/callback?error=access_denied&error_code=otp_expired']}><AuthCallback /></MemoryRouter>);
    await waitFor(() => expect(screen.getByText(/vypršel/i)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('E-mail'), {target: {value: 'user@example.com'}});
    fireEvent.click(screen.getByRole('button', {name: /nový potvrzovací/i}));
    await waitFor(() => expect(api.resend).toHaveBeenCalledWith(expect.objectContaining({type: 'signup', email: 'user@example.com', options: {emailRedirectTo: 'https://versik.vercel.app/auth/callback'}})));
  });
});
