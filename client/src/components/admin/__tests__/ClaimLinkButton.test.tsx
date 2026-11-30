import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, it, expect, beforeEach } from 'vitest';

const createClaimLink = vi.fn();
vi.mock('../../../api/admin', () => ({
  createClaimLink: (id: string) => createClaimLink(id),
}));

import ClaimLinkButton from '../ClaimLinkButton';

const writeText = vi.fn();

beforeEach(() => {
  createClaimLink.mockReset();
  writeText.mockReset();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

describe('ClaimLinkButton', () => {
  it('creates a claim link for the user and copies it', async () => {
    createClaimLink.mockResolvedValue('https://goals.example.com/claim/abc');
    writeText.mockResolvedValue(undefined);
    const onRowClick = vi.fn();
    render(
      <div onClick={onRowClick}>
        <ClaimLinkButton userId="u1" displayName="Alice" claimed={false} />
      </div>,
    );

    await userEvent.click(screen.getByRole('button', { name: /copy claim link for alice/i }));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('https://goals.example.com/claim/abc'),
    );
    expect(createClaimLink).toHaveBeenCalledWith('u1');
    expect(await screen.findByText(/claim link for alice copied/i)).toBeInTheDocument();
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it('labels the button differently once the profile is claimed', () => {
    render(<ClaimLinkButton userId="u1" displayName="Alice" claimed />);
    expect(screen.getByRole('button')).toHaveTextContent('Re-issue link');
  });

  it('reports an error when the link cannot be created', async () => {
    createClaimLink.mockRejectedValue(new Error('boom'));
    render(<ClaimLinkButton userId="u1" displayName="Alice" claimed={false} />);

    await userEvent.click(screen.getByRole('button'));

    expect(await screen.findByText(/could not create a claim link/i)).toBeInTheDocument();
    expect(writeText).not.toHaveBeenCalled();
  });
});
