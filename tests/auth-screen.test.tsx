import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Login } from '@/pages/Auth';

const {signInWithPassword, signUp, resetPasswordForEmail} = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  resetPasswordForEmail: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {auth: {signInWithPassword, signUp, resetPasswordForEmail}},
}));
vi.mock('@/context/StudyContext', () => ({
  useSession: () => ({session: null, recovery: false, loading: false}),
}));

describe('login screen', () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    signInWithPassword.mockReset(); signUp.mockReset(); resetPasswordForEmail.mockReset();
    signInWithPassword.mockResolvedValue({error: null});
    signUp.mockResolvedValue({data: {session: null}, error: null});
    resetPasswordForEmail.mockResolvedValue({error: null});
  });

  it('renders the sign-in screen instead of a blank page', () => {
    render(<MemoryRouter><Login /></MemoryRouter>);
    expect(screen.getByRole('heading', {name: 'Vítejte zpátky'})).toBeInTheDocument();
    expect(screen.getByRole('form', {name: 'Přihlášení'})).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
    expect(screen.getByRole('button', {name: 'Přihlásit se'})).toBeInTheDocument();
  });

  it('shows a recoverable authentication error', async () => {
    signInWithPassword.mockResolvedValue({error: new Error('Invalid login credentials')});
    render(<MemoryRouter><Login /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText('E-mail'), {target: {value: 'test@example.com'}});
    fireEvent.change(screen.getByLabelText('Heslo'), {target: {value: 'secret1'}});
    fireEvent.click(screen.getByRole('button', {name: 'Přihlásit se'}));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('E-mail nebo heslo nesouhlasí.'));
    expect(screen.getByRole('form', {name: 'Přihlášení'})).toBeInTheDocument();
  });
});
