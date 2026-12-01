import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import CandidateDashboard from '../pages/CandidateDashboard';

vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() }
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    token: 'test-token',
    currentUser: { role: 'candidate', name: 'Candidate' },
    authHeader: () => ({ headers: { authorization: 'Bearer test-token' } })
  })
}));

const roadmap = {
  id: 'roadmap-1',
  sourceType: 'target_role',
  targetRole: 'Frontend Developer',
  missingSkills: ['react'],
  tasks: [{
    id: 'task-1',
    order: 1,
    skill: 'react',
    title: 'Learn React basics',
    description: 'Study components.',
    projectSuggestion: '',
    status: 'not_started',
    completedAt: null
  }]
};

function configureLoads(roadmaps = []) {
  axios.get.mockImplementation((url) => {
    if (url.endsWith('/profiles/me')) return Promise.resolve({ data: { skills: ['javascript'], confirmedAt: '2026-01-01' } });
    if (url.endsWith('/internships')) return Promise.resolve({ data: [] });
    if (url.endsWith('/matches/me')) return Promise.resolve({ data: [] });
    if (url.endsWith('/roadmaps/me')) return Promise.resolve({ data: roadmaps });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
}

function renderDashboard() {
  return render(<MemoryRouter><CandidateDashboard /></MemoryRouter>);
}

describe('Candidate learning roadmaps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('allows candidates to update task details and progress', async () => {
    configureLoads([roadmap]);
    axios.patch.mockResolvedValue({
      data: { ...roadmap, tasks: [{ ...roadmap.tasks[0], status: 'completed', completedAt: '2026-12-01T00:00:00.000Z' }] }
    });
    renderDashboard();

    const title = await screen.findByDisplayValue('Learn React basics');
    fireEvent.change(title, { target: { value: 'Learn React fundamentals' } });
    fireEvent.change(screen.getByLabelText('Progress'), { target: { value: 'completed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save task' }));

    await waitFor(() => expect(axios.patch).toHaveBeenCalledWith(
      '/api/roadmaps/roadmap-1/tasks/task-1',
      { changes: {
        title: 'Learn React fundamentals',
        description: 'Study components.',
        projectSuggestion: '',
        status: 'completed'
      } },
      { headers: { authorization: 'Bearer test-token' } }
    ));
  });

  test('creates a custom-role roadmap from candidate-entered requirements', async () => {
    configureLoads();
    axios.post.mockResolvedValue({ data: roadmap });
    renderDashboard();

    fireEvent.change(await screen.findByLabelText('Target role'), { target: { value: 'Frontend Developer' } });
    fireEvent.change(screen.getByLabelText('Required skills (comma-separated)'), {
      target: { value: 'React, TypeScript' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create target-role roadmap' }));

    await waitFor(() => expect(axios.post).toHaveBeenCalledWith(
      '/api/roadmaps',
      { targetRole: 'Frontend Developer', requiredSkills: ['React', 'TypeScript'] },
      { headers: { authorization: 'Bearer test-token' } }
    ));
  });
});
