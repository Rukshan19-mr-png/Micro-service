import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import { Navigate } from 'react-router-dom';
import { Loader2, Upload, Save, FileText } from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const asLines = (value) => Array.isArray(value) ? value.join('\n') : '';
const fromLines = (value) => value.split('\n').map((line) => line.trim()).filter(Boolean);

const CareerProfile = () => {
  const { token, currentUser, authHeader } = useAuth();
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

  useEffect(() => {
    if (!token) return;
    axios.get(`${API_BASE}/profiles/me`, authHeader())
      .then((response) => setProfile(response.data))
      .catch((err) => setError(err.response?.data?.error || 'Failed to load profile'))
      .finally(() => setLoading(false));
  }, [token]);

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
