import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Navigate } from 'react-router-dom';
import { Loader2, MessageSquareText, Play, Send } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const TECHNOLOGY_AREAS = [
  'General Software Engineering',
  'JavaScript/TypeScript',
  'React',
  'Node.js',
  'Python',
  'SQL/Databases',
  'Java'
];

const MockInterview = () => {
  const { token, currentUser, authHeader } = useAuth();
  const [interviews, setInterviews] = useState([]);
  const [activeInterview, setActiveInterview] = useState(null);
  const [targetRole, setTargetRole] = useState('');
  const [technologyArea, setTechnologyArea] = useState(TECHNOLOGY_AREAS[0]);
  const [allowAI, setAllowAI] = useState(false);
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadInterviews = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await axios.get(`${API_BASE}/mock-interviews`, authHeader());
      setInterviews(response.data);
      if (activeInterview) {
        const selected = response.data.find((item) => item.id === activeInterview.id);
        if (selected) setActiveInterview(selected);
      }
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to load your practice interviews');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadInterviews();
  }, [token]);

  if (!currentUser || !['candidate', 'student'].includes(currentUser.role)) {
    return <Navigate to="/" replace />;
  }

  const startInterview = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await axios.post(
        `${API_BASE}/mock-interviews`,
        { targetRole, technologyArea },
        authHeader()
      );
      setActiveInterview(response.data);
      setInterviews((current) => [response.data, ...current]);
      setTargetRole('');
      setAnswer('');
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to start a practice interview');
    } finally {
      setSaving(false);
    }
  };

  const submitAnswer = async (event) => {
    event.preventDefault();
    if (!activeInterview || !answer.trim()) return;
    setSaving(true);
    setError('');
    try {
      const response = await axios.post(
        `${API_BASE}/mock-interviews/${activeInterview.id}/answers`,
        { answer, allowAI },
        authHeader()
      );
      setActiveInterview(response.data);
      setInterviews((current) => current.map((item) => item.id === response.data.id ? response.data : item));
      setAnswer('');
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to save your answer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-50 py-10">
      <div className="mx-auto max-w-5xl space-y-8 px-4 sm:px-6 lg:px-8">
        <header>
          <h1 className="text-3xl font-extrabold text-slate-900">Mock Interview Practice</h1>
          <p className="mt-2 text-slate-600">Practise one role- and technology-specific question at a time, then review coaching and a follow-up prompt.</p>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-bold text-slate-900">Start a practice interview</h2>
          <p className="mt-2 text-sm text-slate-600">
            Coaching is educational and does not predict hiring outcomes. AI feedback is optional; when enabled and configured, your answer is sent to the server's AI provider. Otherwise, a transparent checklist fallback is used.
          </p>
          <form onSubmit={startInterview} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm font-medium text-slate-700" htmlFor="mock-interview-role">
                Target role
                <input
                  id="mock-interview-role"
                  maxLength={120}
                  required
                  value={targetRole}
                  onChange={(event) => setTargetRole(event.target.value)}
                  placeholder="e.g. Backend Developer"
                  className="w-full rounded-xl border border-slate-300 px-4 py-3"
                />
              </label>
              <label className="space-y-1 text-sm font-medium text-slate-700" htmlFor="mock-interview-technology">
                Technology area
                <select
                  id="mock-interview-technology"
                  value={technologyArea}
                  onChange={(event) => setTechnologyArea(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3"
                >
                  {TECHNOLOGY_AREAS.map((area) => <option key={area} value={area}>{area}</option>)}
                </select>
              </label>
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={allowAI}
                onChange={(event) => setAllowAI(event.target.checked)}
                className="mt-1"
              />
              <span>
                I consent to sending my answer, question, target role and technology area to the configured AI provider for feedback. Do not include sensitive personal information.
              </span>
            </label>
            <button disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white disabled:opacity-60">
              {saving ? <Loader2 className="animate-spin" size={18} /> : <Play size={18} />}
              Start
            </button>
          </form>
        </section>

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="animate-spin text-indigo-600" /></div>
        ) : interviews.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">No practice interviews yet. Start one when you are ready.</p>
        ) : (
          <section aria-label="Previous practice interviews" className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Your practice interviews</h2>
            {interviews.map((interview) => (
              <button
                type="button"
                key={interview.id}
                onClick={() => { setActiveInterview(interview); setAnswer(''); }}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-indigo-300"
              >
                <span className="font-semibold text-slate-800">{interview.targetRole}</span>
                <span className="text-sm capitalize text-slate-600">{interview.status.replace('_', ' ')}</span>
              </button>
            ))}
          </section>
        )}

        {activeInterview && (
          <section aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3">
              <MessageSquareText className="mt-1 shrink-0 text-indigo-600" />
              <div>
                <p className="text-sm font-semibold text-indigo-700">{activeInterview.targetRole} · {activeInterview.technologyArea} · Question {Math.min(activeInterview.currentQuestionIndex + (activeInterview.status === 'completed' ? 0 : 1), activeInterview.totalQuestions)} of {activeInterview.totalQuestions}</p>
                {activeInterview.currentQuestion ? (
                  <>
                    <p className="mt-2 font-semibold text-slate-900">{activeInterview.currentQuestion.competency}</p>
                    <p className="mt-1 text-slate-700">{activeInterview.currentQuestion.prompt}</p>
                    <form onSubmit={submitAnswer} className="mt-4 space-y-3">
                      <label className="sr-only" htmlFor="mock-interview-answer">Your answer</label>
                      <textarea
                        id="mock-interview-answer"
                        required
                        maxLength={4000}
                        rows={5}
                        value={answer}
                        onChange={(event) => setAnswer(event.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-3"
                        placeholder="Write your answer in your own words."
                      />
                      <button disabled={saving || !answer.trim()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-semibold text-white disabled:opacity-60">
                        {saving ? <Loader2 className="animate-spin" size={18} /> : <Send size={18} />}
                        Save answer and continue
                      </button>
                    </form>
                  </>
                ) : (
                  <p className="mt-2 font-semibold text-emerald-700">Practice interview complete. Review your answers and coaching notes below.</p>
                )}
              </div>
            </div>
            {activeInterview.answers.map((item, index) => (
              <article key={item.questionId} className="mt-5 border-t border-slate-100 pt-4">
                <p className="text-sm font-semibold text-slate-500">Question {index + 1} · {item.competency}</p>
                <p className="mt-1 text-slate-800">{item.prompt}</p>
                <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-slate-700">{item.answer}</p>
                <p className="mt-2 text-sm text-indigo-800"><strong>Coaching feedback ({item.feedbackSource === 'ai_model' ? 'AI-assisted' : 'checklist fallback'}):</strong> {item.feedback}</p>
                {item.topicsToPractice?.length > 0 && (
                  <p className="mt-2 text-sm text-slate-700"><strong>Topics to practise:</strong> {item.topicsToPractice.join(', ')}</p>
                )}
                {item.followUpQuestion && (
                  <p className="mt-2 text-sm text-slate-700"><strong>Follow-up to consider:</strong> {item.followUpQuestion}</p>
                )}
              </article>
            ))}
          </section>
        )}
      </div>
    </main>
  );
};

export default MockInterview;
