import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mockUseAuth = vi.hoisted(() => vi.fn());
vi.mock('./context/AuthContext', () => ({ useAuth: mockUseAuth }));
vi.mock('./layouts/AppShell', () => ({
  AppShell: ({ children }: any) => <div data-testid="app-shell">{children}</div>
}));
vi.mock('./layouts/AuthLayout', () => ({
  AuthLayout: ({ children }: any) => <div data-testid="auth-layout">{children}</div>
}));
vi.mock('./layouts/EmployerLayout', () => ({
  EmployerLayout: ({ children }: any) => <div data-testid="employer-layout">{children}</div>
}));
vi.mock('./components/common/PilotMamaLoadingScreen', () => ({
  PilotMamaLoadingScreen: () => <div>Initializing your career workspace…</div>
}));
vi.mock('./pages/AuthPage', () => ({ AuthPage: () => <div>Auth page</div> }));
vi.mock('./pages/EmployerPage', () => ({ EmployerPage: () => <div>Employer workspace</div> }));
vi.mock('./pages/admin/AdminRoot', () => ({ AdminRoot: () => <div>Admin dashboard</div> }));
vi.mock('./pages/admin/AdminLoginPage', () => ({ AdminLoginPage: () => <div>Admin login</div> }));
vi.mock('./pages/DashboardPage', () => ({ DashboardPage: () => <div>Candidate dashboard</div> }));
vi.mock('./pages/JobsPage', () => ({ JobsPage: () => <div>Jobs page</div> }));
vi.mock('./pages/CompaniesPage', () => ({ CompaniesPage: () => <div>Companies page</div> }));

import { App } from './App';

function setPath(path: string) {
  window.history.pushState({}, '', path);
}

describe('App route guards and role landing', () => {
  beforeEach(() => {
    mockUseAuth.mockReset();
  });

  it('redirects unauthenticated candidate-tab visits to auth', async () => {
    setPath('/applications');
    mockUseAuth.mockReturnValue({ user: null, isAuthenticated: false, isLoading: false });
    render(<App />);
    expect(await screen.findByText('Auth page')).toBeInTheDocument();
    expect(screen.getByTestId('auth-layout')).toBeInTheDocument();
  });

  it('allows unauthenticated visitors on public jobs', async () => {
    setPath('/jobs');
    mockUseAuth.mockReturnValue({ user: null, isAuthenticated: false, isLoading: false });
    render(<App />);
    expect(await screen.findByText('Jobs page')).toBeInTheDocument();
  });

  it('lands an authenticated employer on the employer workspace from /login', async () => {
    setPath('/login');
    mockUseAuth.mockReturnValue({
      user: { id: 'u1', role: 'EMPLOYER' },
      isAuthenticated: true,
      isLoading: false
    });
    render(<App />);
    expect(await screen.findByText('Employer workspace')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/employer');
  });

  it('lands an authenticated admin on the admin dashboard from /login', async () => {
    setPath('/login');
    mockUseAuth.mockReturnValue({
      user: { id: 'u2', role: 'ADMIN' },
      isAuthenticated: true,
      isLoading: false
    });
    render(<App />);
    expect(await screen.findByText('Admin dashboard')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin');
  });

  it('shows the loading screen while auth bootstraps', () => {
    setPath('/');
    mockUseAuth.mockReturnValue({ user: null, isAuthenticated: false, isLoading: true });
    render(<App />);
    expect(screen.getByText(/Initializing your career workspace/)).toBeInTheDocument();
  });
});
