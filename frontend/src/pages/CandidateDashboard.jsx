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
  const [selectedInternshipId, setSelectedInternshipId] = useState('');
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
      const [profileResponse, internshipsResponse, matchesResponse] = await Promise.all([
        axios.get(`${API_BASE}/profiles/me`, authHeader()),
        axios.get(`${API_BASE}/internships`),
        axios.get(`${API_BASE}/matches/me`, authHeader())
      ]);
      setProfile(profileResponse.data);
      setInternships(internshipsResponse.data);
      setMatches(matchesResponse.data);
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
            </form>
          )}
          {selectedInternship && (
            <p className="mt-3 text-xs text-slate-500">
              Required skills: {(selectedInternship.requiredSkills || selectedInternship.skills || []).join(', ') || 'None listed'}.
              {' '}Preferred skills: {(selectedInternship.preferredSkills || []).join(', ') || 'None listed'}.
            </p>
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
