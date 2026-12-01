import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, Navigate } from 'react-router-dom';
import { Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const CandidateDashboard = () => {
  const { token, currentUser, authHeader } = useAuth();
  const [profile, setProfile] = useState(null);
  const [internships, setInternships] = useState([]);
  const [matches, setMatches] = useState([]);
  const [roadmaps, setRoadmaps] = useState([]);
  const [selectedInternshipId, setSelectedInternshipId] = useState('');
  const [targetRoleInput, setTargetRoleInput] = useState('');
  const [targetSkillsInput, setTargetSkillsInput] = useState('');
  const [taskDrafts, setTaskDrafts] = useState({});
  const [savingTaskId, setSavingTaskId] = useState('');
  const [creatingRoadmap, setCreatingRoadmap] = useState(false);
  const [loading, setLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [error, setError] = useState('');

  const selectedInternship = useMemo(
    () => internships.find((internship) => String(internship.id) === selectedInternshipId),
    [internships, selectedInternshipId]
  );

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const [profileResponse, internshipsResponse, matchesResponse, roadmapsResponse] = await Promise.all([
        axios.get(`${API_BASE}/profiles/me`, authHeader()),
        axios.get(`${API_BASE}/internships`),
        axios.get(`${API_BASE}/matches/me`, authHeader()),
        axios.get(`${API_BASE}/roadmaps/me`, authHeader())
      ]);
      setProfile(profileResponse.data);
      setInternships(internshipsResponse.data);
      setMatches(matchesResponse.data);
      setRoadmaps(roadmapsResponse.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to load your matching dashboard');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) loadDashboard();
  }, [token]);

  if (!currentUser || !['candidate', 'student'].includes(currentUser.role)) {
    return <Navigate to="/" replace />;
  }

  const calculateMatch = async (event) => {
    event.preventDefault();
    if (!selectedInternshipId) return;
    setMatching(true);
    setError('');
    try {
      const response = await axios.post(
        `${API_BASE}/matches`,
        { internshipId: Number(selectedInternshipId) },
        authHeader()
      );
      setMatches((current) => [response.data, ...current]);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to calculate this match');
    } finally {
      setMatching(false);
    }
  };

  const createRoadmap = async (source) => {
    setCreatingRoadmap(true);
    setError('');
    try {
      const response = await axios.post(`${API_BASE}/roadmaps`, source, authHeader());
      setRoadmaps((current) => [response.data, ...current]);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to create a learning roadmap');
    } finally {
      setCreatingRoadmap(false);
    }
  };

  const createTargetRoleRoadmap = (event) => {
    event.preventDefault();
    const requiredSkills = targetSkillsInput.split(',').map((skill) => skill.trim()).filter(Boolean);
    createRoadmap({ targetRole: targetRoleInput.trim(), requiredSkills });
  };

  const editTaskDraft = (roadmapId, task) => {
    const key = `${roadmapId}:${task.id}`;
    setTaskDrafts((current) => ({ ...current, [key]: { ...(current[key] || task), ...task } }));
  };

  const saveRoadmapTask = async (roadmap, task) => {
    const key = `${roadmap.id}:${task.id}`;
    const changes = taskDrafts[key] || task;
    setSavingTaskId(key);
    setError('');
    try {
      const response = await axios.patch(
        `${API_BASE}/roadmaps/${roadmap.id}/tasks/${task.id}`,
        { changes: {
          title: changes.title,
          description: changes.description,
          projectSuggestion: changes.projectSuggestion,
          status: changes.status
        } },
        authHeader()
      );
      setRoadmaps((current) => current.map((item) => item.id === roadmap.id ? response.data : item));
      setTaskDrafts((current) => {
        const updated = { ...current };
        delete updated[key];
        return updated;
      });
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to save this roadmap task');
    } finally {
      setSavingTaskId('');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 py-10">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900">Candidate Dashboard</h1>
            <p className="mt-1 text-slate-600">Compare your confirmed skills with internship requirements.</p>
          </div>
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700"
          >
            <RefreshCw size={16} /> Refresh
          </button>
        </header>

        {error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">
            {error}
          </div>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <Sparkles className="text-indigo-600" /> Internship skill match
          </h2>
          {!profile?.confirmedAt && (
            <p className="mt-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              Your profile has no confirmed skills yet. You can still view an analysis, but no skills will be counted until you confirm them in your{' '}
              <Link className="font-bold underline" to="/career-profile">career profile</Link>.
            </p>
          )}
          {internships.length === 0 ? (
            <p className="mt-4 text-slate-600">No internships are currently available to compare.</p>
          ) : (
            <form onSubmit={calculateMatch} className="mt-4 flex flex-col sm:flex-row gap-3">
              <label className="sr-only" htmlFor="match-internship">Choose an internship</label>
              <select
                id="match-internship"
                value={selectedInternshipId}
                onChange={(event) => setSelectedInternshipId(event.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white p-3"
              >
                <option value="">Choose an internship</option>
                {internships.map((internship) => (
                  <option key={internship.id} value={internship.id}>
                    {internship.title} — {internship.company}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={!selectedInternshipId || matching}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white disabled:opacity-50"
              >
                {matching && <Loader2 size={18} className="animate-spin" />}
                {matching ? 'Calculating…' : 'Analyze match'}
              </button>
              <button
                type="button"
                onClick={() => createRoadmap({ internshipId: Number(selectedInternshipId) })}
                disabled={!selectedInternshipId || creatingRoadmap || !profile?.confirmedAt}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 px-5 py-3 font-bold text-indigo-700 disabled:opacity-50"
              >
                {creatingRoadmap ? 'Creating roadmap…' : 'Create learning roadmap'}
              </button>
            </form>
          )}
          {selectedInternship && (
            <p className="mt-3 text-xs text-slate-500">
              Required skills: {(selectedInternship.requiredSkills || selectedInternship.skills || []).join(', ') || 'None listed'}.
              {' '}Preferred skills: {(selectedInternship.preferredSkills || []).join(', ') || 'None listed'}.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-xl font-bold text-slate-900">Target-role roadmap</h2>
          <p className="mt-1 text-sm text-slate-600">
            Enter the role requirements you want to work toward. Roadmap gaps are compared with your confirmed profile.
          </p>
          <form onSubmit={createTargetRoleRoadmap} className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="text-sm font-semibold text-slate-700">
              Target role
              <input
                value={targetRoleInput}
                onChange={(event) => setTargetRoleInput(event.target.value)}
                maxLength={120}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                placeholder="e.g. Frontend Developer"
              />
            </label>
            <label className="text-sm font-semibold text-slate-700">
              Required skills (comma-separated)
              <input
                value={targetSkillsInput}
                onChange={(event) => setTargetSkillsInput(event.target.value)}
                required
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                placeholder="e.g. React, TypeScript, accessibility"
              />
            </label>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={creatingRoadmap || !profile?.confirmedAt}
                className="rounded-xl bg-indigo-600 px-5 py-3 font-bold text-white disabled:opacity-50"
              >
                Create target-role roadmap
              </button>
            </div>
          </form>
          {!profile?.confirmedAt && (
            <p className="mt-3 text-sm text-amber-800">Confirm your skills in your career profile before generating a personalized roadmap.</p>
          )}
        </section>

        <section>
          <h2 className="mb-4 text-xl font-bold text-slate-900">Your learning roadmaps</h2>
          {roadmaps.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-slate-600">
              No roadmaps yet. Choose an internship or enter a target role to create one.
            </div>
          ) : (
            <div className="space-y-5">
              {roadmaps.map((roadmap) => {
                const completedCount = roadmap.tasks.filter((task) => task.status === 'completed').length;
                return (
                  <article key={roadmap.id} className="rounded-2xl border border-slate-200 bg-white p-6">
                    <header className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="text-lg font-bold text-slate-900">{roadmap.targetRole}</h3>
                        <p className="text-sm text-slate-600">
                          {roadmap.sourceType === 'internship' ? 'Internship requirements' : 'Custom target role'}
                          {roadmap.missingSkills.length > 0 && ` · Skills to develop: ${roadmap.missingSkills.join(', ')}`}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-indigo-700">
                        {completedCount} / {roadmap.tasks.length} tasks complete
                      </span>
                    </header>
                    {roadmap.tasks.length === 0 ? (
                      <p className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
                        No missing required skills were found in your confirmed profile for this roadmap.
                      </p>
                    ) : (
                      <ol className="space-y-4">
                        {roadmap.tasks.map((task) => {
                          const key = `${roadmap.id}:${task.id}`;
                          const draft = taskDrafts[key] || task;
                          return (
                            <li key={task.id} className="rounded-xl border border-slate-200 p-4">
                              <div className="mb-3 flex items-center justify-between gap-3">
                                <span className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                                  Step {task.order} · {task.skill}
                                </span>
                                {task.completedAt && (
                                  <time className="text-xs text-slate-500" dateTime={task.completedAt}>
                                    Completed {new Date(task.completedAt).toLocaleDateString()}
                                  </time>
                                )}
                              </div>
                              <div className="grid gap-3">
                                <label className="text-sm font-semibold text-slate-700">
                                  Task
                                  <input
                                    value={draft.title}
                                    maxLength={160}
                                    onChange={(event) => editTaskDraft(roadmap.id, { ...draft, id: task.id, title: event.target.value })}
                                    className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal"
                                  />
                                </label>
                                <label className="text-sm font-semibold text-slate-700">
                                  Details
                                  <textarea
                                    value={draft.description}
                                    maxLength={2000}
                                    rows={2}
                                    onChange={(event) => editTaskDraft(roadmap.id, { ...draft, id: task.id, description: event.target.value })}
                                    className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal"
                                  />
                                </label>
                                <label className="text-sm font-semibold text-slate-700">
                                  Mini-project suggestion
                                  <textarea
                                    value={draft.projectSuggestion}
                                    maxLength={1000}
                                    rows={2}
                                    onChange={(event) => editTaskDraft(roadmap.id, { ...draft, id: task.id, projectSuggestion: event.target.value })}
                                    className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal"
                                  />
                                </label>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                  <label className="text-sm font-semibold text-slate-700">
                                    Progress
                                    <select
                                      value={draft.status}
                                      onChange={(event) => editTaskDraft(roadmap.id, { ...draft, id: task.id, status: event.target.value })}
                                      className="ml-2 rounded-lg border border-slate-300 p-2 font-normal"
                                    >
                                      <option value="not_started">Not started</option>
                                      <option value="in_progress">In progress</option>
                                      <option value="completed">Completed</option>
                                    </select>
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => saveRoadmapTask(roadmap, task)}
                                    disabled={savingTaskId === key}
                                    className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                                  >
                                    {savingTaskId === key ? 'Saving…' : 'Save task'}
                                  </button>
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    <p className="mt-4 text-xs text-slate-500">
                      These are suggested practice activities, not certifications or evidence of completion.
                    </p>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h2 className="mb-4 text-xl font-bold text-slate-900">Your match analyses</h2>
          {matches.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-600">
              No analyses yet. Choose an internship above to get a transparent skill comparison.
            </div>
          ) : (
            <div className="space-y-4">
              {matches.map((match) => (
                <article key={match.id} className="rounded-2xl border border-slate-200 bg-white p-6">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900">{match.internshipTitle || `Internship ${match.internshipId}`}</h3>
                      <p className="text-sm text-slate-600">{match.company}</p>
                    </div>
                    <div className="rounded-xl bg-indigo-50 px-4 py-2 text-center">
                      <div className="text-2xl font-extrabold text-indigo-700">
                        {match.score === null || match.score === undefined ? 'N/A' : `${match.score}%`}
                      </div>
                      <div className="text-xs font-semibold text-indigo-700">Required-skill coverage</div>
                    </div>
                  </div>
                  <p className="mt-4 text-sm text-slate-700">{match.scoringExplanation}</p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-3 text-sm">
                    <div>
                      <h4 className="font-bold text-slate-800">Matched required</h4>
                      <p className="mt-1 text-slate-600">{match.matchedRequiredSkills?.join(', ') || 'None'}</p>
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800">Not found in profile</h4>
                      <p className="mt-1 text-slate-600">{match.missingRequiredSkills?.join(', ') || 'None'}</p>
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800">Matched preferred</h4>
                      <p className="mt-1 text-slate-600">{match.matchedPreferredSkills?.join(', ') || 'None'}</p>
                    </div>
                  </div>
                  <p className="mt-4 text-xs text-slate-500">
                    {match.algorithmVersion} · Decision support only; not a hiring verdict.
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default CandidateDashboard;
