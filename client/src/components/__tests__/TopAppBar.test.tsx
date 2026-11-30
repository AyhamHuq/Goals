import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import type { User } from '../../types';

const signOut = vi.fn();

vi.mock('../../hooks/useSignOut', () => ({ useSignOut: () => signOut }));
vi.mock('../../context/UserContext', () => ({
  useUserContext: () => ({
    selectedUser: { id: 'u1', display_name: 'Alice', avatar_color: '#1976d2' } as User,
  }),
}));
vi.mock('../../context/PeriodContext', () => ({
  usePeriodContext: () => ({
    selectedDay: '2026-04-11',
    isToday: true,
    goToToday: vi.fn(),
    goToPreviousDay: vi.fn(),
    goToNextDay: vi.fn(),
  }),
}));
vi.mock('../../context/ThemeContext', () => ({
  useThemeMode: () => ({ mode: 'light', setMode: vi.fn() }),
}));

import TopAppBar from '../TopAppBar';

beforeEach(() => {
  signOut.mockReset();
});

describe('TopAppBar user menu', () => {
  it('has Sign out and no longer offers a user switcher', async () => {
    render(
      <MemoryRouter>
        <TopAppBar />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('A')); // the avatar opens the menu

    expect(await screen.findByText('Sign out')).toBeInTheDocument();
    expect(screen.queryByText('Switch user')).not.toBeInTheDocument();
  });

  it('opens the members page from the menu', async () => {
    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <TopAppBar />
        <Routes>
          <Route path="/members" element={<div>members page</div>} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('A'));
    await userEvent.click(await screen.findByText('Members'));

    expect(await screen.findByText('members page')).toBeInTheDocument();
  });

  it('signs out when Sign out is chosen', async () => {
    render(
      <MemoryRouter>
        <TopAppBar />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByText('A'));
    await userEvent.click(await screen.findByText('Sign out'));

    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
