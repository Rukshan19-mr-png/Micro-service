import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const CandidateAssessments = () => {
  const { token, currentUser, authHeader } = useAuth();
  const [assessments, setAssessments] = useState([]);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [answers, setAnswers] = useState({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(null);

  const loadAssessments = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${API_BASE}/assessments/me`, authHeader());
      setAssessments(response.data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load assessment invitations');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadAssessments();
  }, [token]);

  useEffect(() => {
    if (!activeAttempt) {
      setSecondsLeft(null);
      return undefined;
    }

    const updateTimeLeft = () => {
      setSecondsLeft(Math.max(0, Math.ceil(
        (new Date(activeAttempt.deadlineAt).getTime() - Date.now()) / 1000
      )));
    };
    updateTimeLeft();
    const timer = setInterval(updateTimeLeft, 1000);
    return () => clearInterval(timer);
  }, [activeAttempt?.deadlineAt]);

  if (!currentUser || !['candidate', 'student'].includes(currentUser.role)) return <Navigate to="/" replace />;

  const openAttempt = async (assessment) => {
    setWorking(true);
    setError('');
    try {
      const response = assessment.status === 'in_progress'
        ? await axios.get(`${API_BASE}/assessments/${assessment.id}/attempt`, authHeader())
        : await axios.post(`${API_BASE}/assessments/${assessment.id}/attempts`, {}, authHeader());
      setActiveAttempt(response.data);
      if (assessment.status !== 'in_progress') setAnswers({});
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to start this assessment');
      await loadAssessments();
    } finally {
      setWorking(false);
    }
  };

  const submitAttempt = async (event) => {
    event.preventDefault();
    if (!activeAttempt) return;
    setWorking(true);
    setError('');
    try {
      const submittedAnswers = activeAttempt.assessment.questions
        .filter((question) => answers[question.id] !== undefined && answers[question.id] !== '')
        .map((question) => ({ questionId: question.id, answer: answers[question.id] }));
      await axios.post(
        `${API_BASE}/assessments/${activeAttempt.assessment.id}/submit`,
        { answers: submittedAnswers },
        authHeader()
      );
      setActiveAttempt(null);
      await loadAssessments();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit your assessment');
    } finally {
      setWorking(false);
    }
  };

  if (loading) return <div className="p-12 text-center text-slate-600">Loading assessment invitations…</div>;

  return (
    <main className="min-h-screen bg-slate-50 py-10">
      <div className="mx-auto max-w-4xl space-y-6 px-4 sm:px-6 lg:px-8">
        <header>
          <Link to="/candidate-dashboard" className="text-sm font-semibold text-indigo-700">← Candidate dashboard</Link>
          <h1 className="mt-3 text-3xl font-extrabold text-slate-900">Technical assessments</h1>
          <p className="mt-2 text-slate-600">Invitations are limited to assessments sent to you. Objective questions are graded automatically.</p>
        </header>
        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}

        {activeAttempt ? (
          <form onSubmit={submitAttempt} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">{activeAttempt.assessment.title}</h2>
              <p className="mt-1 whitespace-pre-wrap text-slate-600">{activeAttempt.assessment.description}</p>
              <p className="mt-2 text-sm font-semibold text-amber-800">
                Time limit: {activeAttempt.assessment.durationMinutes || 60} minutes ·
                {' '}Time remaining: {secondsLeft === null ? '--:--' : `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`}
              </p>
              {secondsLeft === 0 && (
                <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
                  Your attempt time has expired. Refresh your invitations to confirm the final status.
                </p>
              )}
            </div>
            {activeAttempt.assessment.questions.map((question, index) => (
              <section key={question.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="font-bold text-slate-900">Question {index + 1} · {question.points} point(s)</h3>
                <p className="whitespace-pre-wrap text-slate-700">{question.prompt}</p>
                {question.type === 'multiple_choice' ? (
                  <div className="space-y-2">
                    {question.options.map((option, optionIndex) => (
                      <label key={optionIndex} className="flex items-center gap-2 rounded-lg border border-slate-200 p-3">
                        <input
                          type="radio"
                          name={question.id}
                          value={optionIndex}
                          checked={answers[question.id] === String(optionIndex)}
                          onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                        />
                        <span>{option}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <label className="block text-sm font-semibold text-slate-700">
                    {question.type === 'structured_sql' ? 'SQL answer (not executed)' : 'Your predicted output'}
                    <textarea
                      rows={question.type === 'structured_sql' ? 5 : 2}
                      maxLength={10000}
                      value={answers[question.id] || ''}
                      onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 p-3 font-mono font-normal"
                    />
                  </label>
                )}
              </section>
            ))}
            <div className="flex gap-3">
              <button type="submit" disabled={working || secondsLeft === 0} className="rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white disabled:opacity-50">
                {working ? 'Submitting…' : 'Submit assessment'}
              </button>
              <button type="button" disabled={working} onClick={() => setActiveAttempt(null)} className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700">
                Close
              </button>
            </div>
          </form>
        ) : assessments.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">
            You have no assessment invitations.
          </div>
        ) : assessments.map((assessment) => (
          <article key={assessment.id} className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{assessment.title}</h2>
                <p className="text-sm text-slate-600">{assessment.description}</p>
                <p className="mt-1 text-xs text-slate-500">Deadline: {new Date(assessment.deadlineAt).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-3">
                {assessment.status === 'submitted' ? (
                  <div className="text-right">
                    <span className="font-semibold text-emerald-700">Score {assessment.score} / {assessment.maxScore}</span>
                    {assessment.questionResults?.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-slate-600">
                        {assessment.questionResults.map((result, index) => (
                          <li key={String(result.questionId || index)}>
                            Question {index + 1}: {result.correct ? 'Correct' : 'Not correct'} · {result.earnedPoints} / {result.maxPoints} points
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <span className="text-sm font-semibold capitalize text-slate-600">{assessment.status.replace('_', ' ')}</span>
                )}
                {['invited', 'in_progress'].includes(assessment.status) && (
                  <button type="button" onClick={() => openAttempt(assessment)} disabled={working} className="rounded-lg bg-indigo-600 px-4 py-2 font-bold text-white disabled:opacity-50">
                    {assessment.status === 'in_progress' ? 'Continue' : 'Start'}
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
};

export default CandidateAssessments;
