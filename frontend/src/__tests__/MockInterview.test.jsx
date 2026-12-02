import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import MockInterview from '../pages/MockInterview';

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

describe('Mock interview candidate flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    axios.get.mockResolvedValue({ data: [] });
  });

  test('starts a role-specific interview and saves each answer before showing the next question', async () => {
    const firstQuestion = {
      id: 'interview-1',
      targetRole: 'Backend Developer',
      status: 'in_progress',
      currentQuestionIndex: 0,
      totalQuestions: 5,
      currentQuestion: { questionId: 'question-1', competency: 'Communication', prompt: 'Describe a project.' },
      answers: [],
      feedbackProvenance: 'deterministic_coaching_guidance'
    };
    const secondQuestion = {
      ...firstQuestion,
      currentQuestionIndex: 1,
      currentQuestion: { questionId: 'question-2', competency: 'Problem solving', prompt: 'Describe a challenge.' },
      answers: [{ questionId: 'question-1', competency: 'Communication', prompt: 'Describe a project.', answer: 'I worked on the API.', feedback: 'Add more context.' }]
    };
    axios.post
      .mockResolvedValueOnce({ data: firstQuestion })
      .mockResolvedValueOnce({ data: secondQuestion });

    render(<MemoryRouter><MockInterview /></MemoryRouter>);
    fireEvent.change(await screen.findByLabelText('Target role'), { target: { value: 'Backend Developer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(await screen.findByText('Describe a project.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'I worked on the API.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save answer and continue' }));

    expect(await screen.findByText('Describe a challenge.')).toBeInTheDocument();
    expect(screen.getByText('Add more context.')).toBeInTheDocument();
    await waitFor(() => expect(axios.post).toHaveBeenLastCalledWith(
      '/api/mock-interviews/interview-1/answers',
      { answer: 'I worked on the API.' },
      { headers: { authorization: 'Bearer test-token' } }
    ));
  });
});
