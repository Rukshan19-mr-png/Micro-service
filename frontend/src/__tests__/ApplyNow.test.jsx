import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import axios from 'axios';
import ApplyNow from '../pages/ApplyNow';

const { authState } = vi.hoisted(() => ({
  authState: {
    current: {
      token: null,
      currentUser: null,
      authHeader: () => ({ headers: { authorization: 'Bearer candidate-token' } })
    }
  }
}));

vi.mock('axios', () => ({
  default: { get: vi.fn(), post: vi.fn() }
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => authState.current
}));

function renderApplyNow(onOpenAuth = vi.fn()) {
  return render(
    <MemoryRouter initialEntries={['/internships/4/apply']}>
      <Routes>
        <Route path="/internships/:id/apply" element={<ApplyNow onOpenAuth={onOpenAuth} />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Application CV storage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.current = {
      token: null,
      currentUser: null,
      authHeader: () => ({ headers: { authorization: 'Bearer candidate-token' } })
    };
    axios.get.mockResolvedValue({
      data: {
        id: 4,
        title: 'Developer Intern',
        company: 'Example Co',
        category: 'Engineering',
        available: 2,
        skills: []
      }
    });
  });

  test('privately uploads a CV selected before login before submitting the application', async () => {
    axios.post.mockImplementation((url) => {
      if (url.endsWith('/profiles/me/cv')) return Promise.resolve({ data: { cvId: 'private-cv-1' } });
      return Promise.resolve({ data: { id: 12, status: 'APPLIED' } });
    });

    const onOpenAuth = vi.fn();
    const view = renderApplyNow(onOpenAuth);
    await screen.findByText('Developer Intern');

    const file = new File(['%PDF-1.4'], 'resume.pdf', { type: 'application/pdf' });
    vi.spyOn(file, 'slice').mockReturnValue({
      arrayBuffer: () => Promise.resolve(Uint8Array.from([37, 80, 68, 70, 45]).buffer)
    });
    fireEvent.change(view.container.querySelector('input[type="file"]'), { target: { files: [file] } });
    await screen.findByText('Attached: resume.pdf');
    expect(axios.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getByPlaceholderText('John Doe'), { target: { value: 'Candidate' } });
    fireEvent.change(screen.getByPlaceholderText('john@example.com'), { target: { value: 'candidate@example.test' } });
    fireEvent.change(screen.getByPlaceholderText('+94 77 123 4567 or +1 (555) 000-0000'), {
      target: { value: '+94123456789' }
    });
    fireEvent.change(screen.getByPlaceholderText('Colombo, Sri Lanka or London, UK'), {
      target: { value: 'Colombo' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Step 2' }));
    fireEvent.change(screen.getByPlaceholderText('Summarize your past work, internship projects, or hackathon contributions...'), {
      target: { value: 'Built a sample application.' }
    });
    fireEvent.change(screen.getByPlaceholderText('Why do you want to join this company? What makes you stand out?'), {
      target: { value: 'I am interested in this role and have relevant project experience.' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to Step 3' }));
    fireEvent.submit(view.container.querySelector('form'));
    expect(onOpenAuth).toHaveBeenCalledTimes(1);

    authState.current = {
      token: 'candidate-token',
      currentUser: { role: 'candidate', name: 'Candidate', email: 'candidate@example.test', phone: '+94123456789' },
      authHeader: () => ({ headers: { authorization: 'Bearer candidate-token' } })
    };
    view.rerender(
      <MemoryRouter initialEntries={['/internships/4/apply']}>
        <Routes>
          <Route path="/internships/:id/apply" element={<ApplyNow onOpenAuth={onOpenAuth} />} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.submit(view.container.querySelector('form'));

    await waitFor(() => expect(axios.post).toHaveBeenCalledTimes(2));
    expect(axios.post).toHaveBeenNthCalledWith(
      1,
      '/api/profiles/me/cv',
      { fileName: 'resume.pdf', fileData: expect.stringMatching(/^data:application\/pdf;base64,/) },
      { headers: { authorization: 'Bearer candidate-token' } }
    );
    expect(axios.post).toHaveBeenNthCalledWith(
      2,
      '/api/bookings',
      expect.objectContaining({
        applicant: expect.objectContaining({ cvFileId: 'private-cv-1', cvData: '' })
      }),
      { headers: { authorization: 'Bearer candidate-token' } }
    );
  });
});
