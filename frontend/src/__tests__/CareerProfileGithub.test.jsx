import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import CareerProfile from '../pages/CareerProfile';

vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    token: 'test-token',
    currentUser: { role: 'candidate', name: 'Candidate' },
    authHeader: () => ({ headers: { authorization: 'Bearer test-token' } })
  })
}));

const portfolio = {
  githubLogin: 'candidate',
  repositories: [{
    githubRepositoryId: 12,
    fullName: 'candidate/project',
    url: 'https://github.com/candidate/project',
    description: 'Public work',
    language: 'JavaScript',
    stars: 2,
    selected: false,
    contributionDetails: ''
  }]
};

describe('GitHub portfolio review', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockImplementation((url) => {
      if (url.endsWith('/profiles/me')) return Promise.resolve({ data: { fullName: 'Candidate', skills: [], education: [], projects: [], experience: [] } });
      if (url.endsWith('/github/portfolio')) return Promise.resolve({ data: portfolio });
      if (url.endsWith('/github/status')) return Promise.resolve({ data: { configured: true, missing: [], invalid: [], callbackPath: '/api/github/oauth/callback' } });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });
  });

  test('lets the candidate select a public repository and save personal contribution details', async () => {
    axios.patch.mockResolvedValue({
      data: { ...portfolio, repositories: [{ ...portfolio.repositories[0], selected: true, contributionDetails: 'Built the API.' }] }
    });
    render(<MemoryRouter><CareerProfile /></MemoryRouter>);

    expect(await screen.findByText('candidate')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Include in portfolio'));
    fireEvent.change(screen.getByLabelText('Your contribution details'), {
      target: { value: 'Built the API.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save repository' }));

    await waitFor(() => expect(axios.patch).toHaveBeenCalledWith(
      '/api/github/portfolio/repositories/12',
      { selected: true, contributionDetails: 'Built the API.' },
      { headers: { authorization: 'Bearer test-token' } }
    ));
  });

  test('explains missing OAuth deployment settings and disables the unavailable connection action', async () => {
    axios.get.mockImplementation((url) => {
      if (url.endsWith('/profiles/me')) return Promise.resolve({ data: { fullName: 'Candidate', skills: [], education: [], projects: [], experience: [] } });
      if (url.endsWith('/github/portfolio')) return Promise.resolve({ data: null });
      if (url.endsWith('/github/status')) return Promise.resolve({
        data: {
          configured: false,
          missing: ['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'],
          invalid: [],
          callbackPath: '/api/github/oauth/callback'
        }
      });
      return Promise.reject(new Error(`Unexpected GET ${url}`));
    });

    render(<MemoryRouter><CareerProfile /></MemoryRouter>);

    expect(await screen.findByText('GitHub connection is not configured for this deployment.')).toBeInTheDocument();
    expect(screen.getByText(/GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET/)).toBeInTheDocument();
    expect(screen.getByText(/\/api\/github\/oauth\/callback/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Connect GitHub' })).toBeDisabled();
  });
});
