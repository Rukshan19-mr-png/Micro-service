import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { Navigate, useSearchParams } from 'react-router-dom';
import { Loader2, Upload, Save, FileText, Code2, ExternalLink, Trash2 } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const asLines = (value) => Array.isArray(value) ? value.join('\n') : '';
const fromLines = (value) => value.split('\n').map((line) => line.trim()).filter(Boolean);

const CareerProfile = () => {
  const { token, currentUser, authHeader } = useAuth();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState({
    fullName: '',
    education: [],
    skills: [],
    projects: [],
    experience: []
  });
  const [suggested, setSuggested] = useState(null);
  const [portfolio, setPortfolio] = useState(null);
  const [githubConfiguration, setGithubConfiguration] = useState(null);
  const [portfolioError, setPortfolioError] = useState('');
  const [portfolioMessage, setPortfolioMessage] = useState('');
  const [portfolioSavingId, setPortfolioSavingId] = useState(null);
  const [portfolioRemoving, setPortfolioRemoving] = useState(false);
  const [repositoryDrafts, setRepositoryDrafts] = useState({});

  useEffect(() => {
    if (!token) return;
    axios.get(`${API_BASE}/profiles/me`, authHeader())
      .then((response) => setProfile({
        ...response.data,
        fullName: response.data.fullName || currentUser?.name || ''
      }))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load profile'))
      .finally(() => setLoading(false));
  }, [token, currentUser?.name]);

  useEffect(() => {
    if (!token) return;
    axios.get(`${API_BASE}/github/portfolio`, authHeader())
      .then((response) => setPortfolio(response.data))
      .catch((err) => setPortfolioError(err.response?.data?.error || 'Failed to load GitHub portfolio'));
  }, [token]);

  useEffect(() => {
    if (!token) return;
    axios.get(`${API_BASE}/github/status`, authHeader())
      .then((response) => setGithubConfiguration(response.data))
      .catch((err) => setPortfolioError(err.response?.data?.error || 'Unable to check GitHub connection settings'));
  }, [token]);

  useEffect(() => {
    const result = searchParams.get('github');
    const messages = {
      connected: 'GitHub connected. Choose which public repositories to show and add your own contribution details.',
      denied: 'GitHub authorization was cancelled. No repositories were imported.',
      unavailable: 'GitHub portfolio import is not configured for this deployment.',
      invalid: 'GitHub authorization expired or could not be verified. Please try again.',
      failed: 'GitHub connection failed. No access token was saved; please try again later.'
    };
    if (result && messages[result]) setPortfolioMessage(messages[result]);
  }, [searchParams]);

  if (!currentUser || !['candidate', 'student'].includes(currentUser.role)) {
    return <Navigate to="/" />;
  }

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError('');

    if (file.size > 5 * 1024 * 1024) {
      setError('CV exceeds the 5MB size limit');
      event.target.value = '';
      return;
    }
    if (!file.name.toLowerCase().endsWith('.pdf') || file.type !== 'application/pdf') {
      setError('Only PDF CV files are accepted');
      event.target.value = '';
      return;
    }

    const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    if (String.fromCharCode(...header) !== '%PDF-') {
      setError('The uploaded file is not a valid PDF');
      event.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      setUploading(true);
      try {
        const response = await axios.post(
          `${API_BASE}/profiles/me/cv`,
          { fileName: file.name, fileData: reader.result },
          authHeader()
        );
        setSuggested(response.data.suggestedData || {});
      } catch (err) {
        setError(err.response?.data?.error || 'CV upload failed');
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const applySuggested = () => {
    if (!suggested) return;
    setProfile((current) => ({
      ...current,
      education: suggested.education || current.education,
      skills: suggested.skills || current.skills,
      projects: suggested.projects || current.projects,
      experience: suggested.experience || current.experience
    }));
  };

  const saveProfile = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await axios.patch(`${API_BASE}/profiles/me`, profile, authHeader());
      setProfile(response.data);
      setSuggested(null);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const connectGitHub = async () => {
    setPortfolioError('');
    try {
      const response = await axios.get(`${API_BASE}/github/connect`, authHeader());
      window.location.assign(response.data.authorizationUrl);
    } catch (err) {
      setPortfolioError(err.response?.data?.error || 'Unable to start GitHub authorization');
    }
  };

  const updateRepositoryDraft = (repository, changes) => {
    setRepositoryDrafts((current) => ({
      ...current,
      [repository.githubRepositoryId]: {
        selected: repository.selected,
        contributionDetails: repository.contributionDetails,
        ...current[repository.githubRepositoryId],
        ...changes
      }
    }));
  };

  const saveRepository = async (repository) => {
    const draft = repositoryDrafts[repository.githubRepositoryId] || repository;
    setPortfolioSavingId(repository.githubRepositoryId);
    setPortfolioError('');
    try {
      const response = await axios.patch(
        `${API_BASE}/github/portfolio/repositories/${repository.githubRepositoryId}`,
        { selected: draft.selected, contributionDetails: draft.contributionDetails },
        authHeader()
      );
      setPortfolio(response.data);
      setRepositoryDrafts((current) => {
        const updated = { ...current };
        delete updated[repository.githubRepositoryId];
        return updated;
      });
    } catch (err) {
      setPortfolioError(err.response?.data?.error || 'Unable to save repository details');
    } finally {
      setPortfolioSavingId(null);
    }
  };

  const removeGitHubPortfolio = async () => {
    setPortfolioRemoving(true);
    setPortfolioError('');
    try {
      await axios.delete(`${API_BASE}/github/portfolio`, authHeader());
      setPortfolio(null);
      setRepositoryDrafts({});
      setPortfolioMessage('GitHub portfolio data has been removed from SkillBridge.');
    } catch (err) {
      setPortfolioError(err.response?.data?.error || 'Unable to remove GitHub portfolio');
    } finally {
      setPortfolioRemoving(false);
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
      <div className="max-w-4xl mx-auto px-4 space-y-6">
        <h1 className="text-3xl font-extrabold text-slate-900">My Career Profile</h1>
        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-700">{error}</div>}
        {portfolioMessage && <div role="status" className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-900">{portfolioMessage}</div>}

        <div className="bg-white rounded-2xl border border-slate-200 p-6">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <Upload size={20} /> Upload CV
          </h2>
          <p className="text-sm text-slate-500 mt-1">PDF only, maximum 5 MB. Extracted information is suggested and must be reviewed.</p>
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleUpload}
            className="mt-4 block w-full text-sm text-slate-600"
            disabled={uploading}
          />
          {uploading && <Loader2 className="mt-3 animate-spin text-indigo-600" />}
        </div>

        <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <Code2 size={20} />
            <h2 className="font-bold text-slate-900">GitHub Portfolio</h2>
          </div>
          <p className="text-sm text-slate-600">
            Connect with GitHub to import up to 100 recently updated public repositories as metadata only. SkillBridge does not access repository code or store your GitHub access token. You choose which repositories to show and write your own contribution details.
          </p>
          {portfolioError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-700">{portfolioError}</div>}
          {githubConfiguration && !githubConfiguration.configured && (
            <div role="status" className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
              <p className="font-semibold">GitHub connection is not configured for this deployment.</p>
              <p>Ask the site administrator to add the missing server-side settings in Vercel → Project Settings → Environment Variables, then redeploy.</p>
              {githubConfiguration.missing?.length > 0 && (
                <p><strong>Missing:</strong> {githubConfiguration.missing.join(', ')}</p>
              )}
              {githubConfiguration.invalid?.length > 0 && (
                <ul className="list-inside list-disc">
                  {githubConfiguration.invalid.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              )}
              <p><strong>GitHub OAuth callback URL:</strong> <code className="break-all">{githubConfiguration.callbackUrl || `${window.location.origin}${githubConfiguration.callbackPath || '/api/github/oauth/callback'}`}</code></p>
              <p>Register that exact callback URL in the GitHub OAuth App. Keep the client secret only in Vercel; never add it to frontend variables or source code.</p>
            </div>
          )}
          {!portfolio ? (
            <button
              type="button"
              onClick={connectGitHub}
              disabled={githubConfiguration?.configured === false}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Code2 size={18} /> Connect GitHub
            </button>
          ) : (
            <>
              <p className="text-sm text-slate-700">Connected account: <strong>{portfolio.githubLogin}</strong></p>
              {portfolio.repositories.length === 0 ? (
                <p className="text-sm text-slate-600">No public repositories were found on this account.</p>
              ) : (
                <div className="space-y-4">
                  {portfolio.repositories.map((repository) => {
                    const draft = repositoryDrafts[repository.githubRepositoryId] || repository;
                    return (
                      <article key={repository.githubRepositoryId} className="rounded-xl border border-slate-200 p-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <a href={repository.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline">
                              {repository.fullName} <ExternalLink size={14} />
                            </a>
                            <p className="mt-1 text-sm text-slate-600">{repository.description || 'No description provided.'}</p>
                            <p className="mt-1 text-xs text-slate-500">{repository.language || 'Language not specified'} · {repository.stars} stars</p>
                          </div>
                          <label className="inline-flex shrink-0 items-center gap-2 text-sm font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={Boolean(draft.selected)}
                              onChange={(event) => updateRepositoryDraft(repository, { selected: event.target.checked })}
                            />
                            Include in portfolio
                          </label>
                        </div>
                        <label className="mt-3 block text-sm font-semibold text-slate-700">
                          Your contribution details
                          <textarea
                            rows={3}
                            maxLength={2000}
                            value={draft.contributionDetails || ''}
                            onChange={(event) => updateRepositoryDraft(repository, { contributionDetails: event.target.value })}
                            placeholder="Describe only the work you personally contributed."
                            className="mt-1 w-full rounded-xl border border-slate-300 p-3 font-normal"
                          />
                        </label>
                        <button
                          type="button"
                          disabled={portfolioSavingId === repository.githubRepositoryId}
                          onClick={() => saveRepository(repository)}
                          className="mt-3 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
                        >
                          {portfolioSavingId === repository.githubRepositoryId ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                          Save repository
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
              <button
                type="button"
                disabled={portfolioRemoving}
                onClick={removeGitHubPortfolio}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-4 py-2 font-semibold text-red-700 disabled:opacity-60"
              >
                {portfolioRemoving ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                Remove imported portfolio data
              </button>
            </>
          )}
        </section>

        {suggested && (
          <div className="bg-indigo-50 rounded-2xl border border-indigo-200 p-6">
            <h2 className="font-bold text-indigo-900 flex items-center gap-2">
              <FileText size={20} /> Suggested CV data
            </h2>
            <pre className="mt-3 whitespace-pre-wrap text-sm text-slate-700">
              {JSON.stringify(suggested, null, 2)}
            </pre>
            <button
              type="button"
              onClick={applySuggested}
              className="mt-4 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-bold text-white"
            >
              Apply suggestions for review
            </button>
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">Full name</label>
            <input
              value={profile.fullName || ''}
              onChange={(event) => setProfile({ ...profile, fullName: event.target.value })}
              className="w-full rounded-xl border border-slate-200 p-3"
            />
          </div>
          {[
            ['skills', 'Confirmed skills'],
            ['education', 'Education'],
            ['projects', 'Projects'],
            ['experience', 'Experience']
          ].map(([key, label]) => (
            <div key={key}>
              <label className="block text-sm font-bold text-slate-700 mb-1">{label} (one item per line)</label>
              <textarea
                rows="4"
                value={asLines(profile[key])}
                onChange={(event) => setProfile({ ...profile, [key]: fromLines(event.target.value) })}
                className="w-full rounded-xl border border-slate-200 p-3"
              />
            </div>
          ))}
          <button
            type="button"
            onClick={saveProfile}
            disabled={saving}
            className="flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 font-bold text-white"
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
            Save confirmed profile
          </button>
        </div>
      </div>
    </div>
  );
};

export default CareerProfile;
