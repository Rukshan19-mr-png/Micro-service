import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, Navigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const createQuestion = () => ({
  type: 'multiple_choice',
  prompt: '',
  optionsText: 'Option 1\nOption 2',
  correctOptionNumber: 1,
  expectedAnswer: '',
  points: 1
});

const CompanyAssessments = () => {
  const { currentUser, authHeader } = useAuth();
  const [internships, setInternships] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [internshipId, setInternshipId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadlineAt, setDeadlineAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [questions, setQuestions] = useState([createQuestion()]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [internshipResponse, assessmentResponse] = await Promise.all([
        axios.get(`${API_BASE}/company/internships`, authHeader()),
        axios.get(`${API_BASE}/assessments/company`, authHeader())
      ]);
      setInternships(internshipResponse.data);
      setAssessments(assessmentResponse.data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load company assessments');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (currentUser?.role === 'company') loadData();
  }, [currentUser?.role]);

  if (!currentUser || currentUser.role !== 'company') return <Navigate to="/" replace />;

  const updateQuestion = (index, changes) => {
    setQuestions((current) => current.map((question, itemIndex) => (
      itemIndex === index ? { ...question, ...changes } : question
    )));
  };

  const createAssessment = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const assessmentQuestions = questions.map((question) => {
        const common = {
          type: question.type,
          prompt: question.prompt.trim(),
          points: Number(question.points)
        };
        if (question.type === 'multiple_choice') {
          return {
            ...common,
            options: question.optionsText.split('\n').map((option) => option.trim()).filter(Boolean),
            correctOptionIndex: Number(question.correctOptionNumber) - 1
          };
        }
        return { ...common, acceptedAnswers: [question.expectedAnswer] };
      });
      const response = await axios.post(`${API_BASE}/assessments`, {
        internshipId: Number(internshipId),
        title: title.trim(),
        description: description.trim(),
        deadlineAt: new Date(deadlineAt).toISOString(),
        durationMinutes: Number(durationMinutes),
        questions: assessmentQuestions
      }, authHeader());
      setAssessments((current) => [response.data, ...current]);
      setTitle('');
      setDescription('');
      setDeadlineAt('');
      setDurationMinutes(60);
      setQuestions([createQuestion()]);
      setNotice(`Assessment created and sent to ${response.data.invitedCandidates} internship applicant(s).`);
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to create assessment');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-slate-600">Loading assessments…</div>;
  }

  return (
    <main className="min-h-screen bg-slate-50 py-10">
      <div className="mx-auto max-w-5xl space-y-8 px-4 sm:px-6 lg:px-8">
        <header>
          <Link to="/dashboard" className="text-sm font-semibold text-indigo-700">← Company dashboard</Link>
          <h1 className="mt-3 text-3xl font-extrabold text-slate-900">Technical assessments</h1>
          <p className="mt-2 text-slate-600">
            Assessments invite candidates who applied to one of your internship listings. Questions are graded without running candidate code.
          </p>
        </header>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800">{notice}</div>}

        <form onSubmit={createAssessment} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-bold text-slate-900">Create an assessment</h2>
          {internships.length === 0 ? (
            <p className="rounded-xl bg-amber-50 p-4 text-amber-900">
              No owned internship listings are available. Create a listing from the company dashboard first.
            </p>
          ) : (
            <>
              <label className="block text-sm font-semibold text-slate-700">
                Internship
                <select
                  required
                  value={internshipId}
                  onChange={(event) => setInternshipId(event.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                >
                  <option value="">Choose one of your internships</option>
                  {internships.map((internship) => (
                    <option key={internship.id} value={internship.id}>{internship.title}</option>
                  ))}
                </select>
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">
                  Assessment title
                  <input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Submission deadline
                  <input
                    required
                    type="datetime-local"
                    min={new Date().toISOString().slice(0, 16)}
                    value={deadlineAt}
                    onChange={(event) => setDeadlineAt(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                  />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Attempt time limit (minutes)
                  <input
                    required
                    type="number"
                    min="5"
                    max="240"
                    value={durationMinutes}
                    onChange={(event) => setDurationMinutes(event.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                  />
                </label>
              </div>
              <label className="block text-sm font-semibold text-slate-700">
                Instructions
                <textarea maxLength={2000} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal" />
              </label>

              <div className="space-y-4">
                {questions.map((question, index) => (
                  <section key={index} className="space-y-3 rounded-xl border border-slate-200 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-bold text-slate-800">Question {index + 1}</h3>
                      {questions.length > 1 && (
                        <button type="button" aria-label={`Remove question ${index + 1}`} onClick={() => setQuestions((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="text-red-600">
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                    <label className="block text-sm font-semibold text-slate-700">
                      Question type
                      <select value={question.type} onChange={(event) => updateQuestion(index, { type: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal">
                        <option value="multiple_choice">Multiple choice</option>
                        <option value="output_prediction">Output prediction</option>
                        <option value="structured_sql">Structured SQL answer (not executed)</option>
                      </select>
                    </label>
                    <label className="block text-sm font-semibold text-slate-700">
                      Prompt
                      <textarea required maxLength={2000} rows={2} value={question.prompt} onChange={(event) => updateQuestion(index, { prompt: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" />
                    </label>
                    {question.type === 'multiple_choice' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="text-sm font-semibold text-slate-700">
                          Options (one per line, 2–6)
                          <textarea required rows={3} value={question.optionsText} onChange={(event) => updateQuestion(index, { optionsText: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" />
                        </label>
                        <label className="text-sm font-semibold text-slate-700">
                          Correct option number
                          <input required type="number" min="1" max="6" value={question.correctOptionNumber} onChange={(event) => updateQuestion(index, { correctOptionNumber: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" />
                        </label>
                      </div>
                    ) : (
                      <label className="block text-sm font-semibold text-slate-700">
                        Expected answer
                        <textarea required maxLength={10000} rows={question.type === 'structured_sql' ? 4 : 2} value={question.expectedAnswer} onChange={(event) => updateQuestion(index, { expectedAnswer: event.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-mono font-normal" />
                        {question.type === 'structured_sql' && <span className="mt-1 block font-normal text-slate-500">SQL is compared using normalized tokens; it is never executed.</span>}
                      </label>
                    )}
                    <label className="block text-sm font-semibold text-slate-700">
                      Points
                      <input required type="number" min="1" max="100" value={question.points} onChange={(event) => updateQuestion(index, { points: event.target.value })} className="mt-1 w-28 rounded-lg border border-slate-300 p-2 font-normal" />
                    </label>
                  </section>
                ))}
                <button type="button" onClick={() => setQuestions((current) => [...current, createQuestion()])} disabled={questions.length >= 50} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 disabled:opacity-50">
                  <Plus size={16} /> Add question
                </button>
              </div>
              <button type="submit" disabled={submitting || !internshipId} className="rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white disabled:opacity-50">
                {submitting ? 'Creating…' : 'Create and invite applicants'}
              </button>
            </>
          )}
        </form>

        <section className="space-y-4">
          <h2 className="text-xl font-bold text-slate-900">Your assessments</h2>
          {assessments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-slate-600">No assessments created yet.</p>
          ) : assessments.map((assessment) => (
            <article key={assessment.id} className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col justify-between gap-2 sm:flex-row">
                <div>
                  <h3 className="font-bold text-slate-900">{assessment.title}</h3>
                  <p className="text-sm text-slate-600">Invited: {assessment.invitedCandidates} · {assessment.durationMinutes || 60} minutes · Deadline: {new Date(assessment.deadlineAt).toLocaleString()}</p>
                </div>
                <span className="text-sm text-slate-600">{assessment.submissions?.length || 0} attempt(s) started</span>
              </div>
              {assessment.submissions?.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 text-sm">
                  {assessment.submissions.map((submission) => (
                    <li key={submission.candidateId} className="flex justify-between py-2">
                      <span>Candidate {submission.candidateId} · {submission.status}</span>
                      {submission.status === 'submitted' && <span className="font-semibold">{submission.score} / {submission.maxScore}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ))}
        </section>
      </div>
    </main>
  );
};

export default CompanyAssessments;
