import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import CandidateAssessments from '../pages/CandidateAssessments';

vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn() }
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    token: 'test-token',
    currentUser: { role: 'candidate' },
    authHeader: () => ({ headers: { authorization: 'Bearer test-token' } })
  })
}));

describe('Candidate assessment results', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('shows persisted per-question results after submission', async () => {
    axios.get.mockResolvedValue({
      data: [{
        id: 'assessment-1',
        title: 'Backend fundamentals',
        description: '',
        deadlineAt: '2027-01-01T00:00:00.000Z',
        status: 'submitted',
        score: 2,
        maxScore: 5,
        questionResults: [
          { questionId: 'question-1', correct: true, earnedPoints: 2, maxPoints: 2 },
          { questionId: 'question-2', correct: false, earnedPoints: 0, maxPoints: 3 }
        ]
      }]
    });

    render(<MemoryRouter><CandidateAssessments /></MemoryRouter>);

    expect(await screen.findByText('Score 2 / 5')).toBeTruthy();
    expect(screen.getByText('Question 1: Correct · 2 / 2 points')).toBeTruthy();
    expect(screen.getByText('Question 2: Not correct · 0 / 3 points')).toBeTruthy();
  });
});
