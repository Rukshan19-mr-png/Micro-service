import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import {
  ArrowDown, ArrowRight, ArrowUpRight, BadgeCheck, BriefcaseBusiness, Check,
  Code2, Globe2, Layers3, MapPin, Rocket, ShieldCheck, Sparkles, Terminal,
  TrendingUp, Users, Zap,
} from 'lucide-react';
import StatusBanner from '../components/StatusBanner';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const BENEFITS = [
  {
    icon: ShieldCheck,
    eyebrow: 'CONFIDENCE BUILT IN',
    title: 'A profile that works harder',
    description: 'Showcase your skills, CV and GitHub portfolio in one place, then apply with a profile that tells your story.',
    tone: 'violet',
  },
  {
    icon: TrendingUp,
    eyebrow: 'YOUR NEXT STEP',
    title: 'Find work that fits',
    description: 'Explore roles by skill, location and work style. Get a clearer view of what each opportunity expects.',
    tone: 'mint',
  },
  {
    icon: Layers3,
    eyebrow: 'ROOM TO GROW',
    title: 'Keep learning as you go',
    description: 'Build a practical roadmap, practise interviews and track your applications from one simple workspace.',
    tone: 'peach',
  },
];

const Home = () => {
  const [metrics, setMetrics] = useState({
    totalInternships: 0,
    openSlots: 0,
    activeCompanies: 0,
    totalApplications: 0,
    totalStudents: 0,
  });
  const [apiStatus, setApiStatus] = useState('checking');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    axios.get(`${API_BASE}/metrics`)
      .then(({ data }) => {
        if (active) {
          setMetrics((current) => ({ ...current, ...data }));
          setApiStatus('online');
        }
      })
      .catch((err) => {
        if (active) {
          setApiStatus('offline');
          const apiError = err.response?.data?.error;
          setErrorMessage(typeof apiError === 'string' ? apiError : 'Live platform data is temporarily unavailable');
        }
      });
    return () => { active = false; };
  }, []);

  return (
    <div className="overflow-hidden bg-[#f8f9ff] text-slate-950">
      <section className="relative isolate min-h-[690px] overflow-hidden bg-[#f8f9ff]">
        <div className="hero-grid pointer-events-none absolute inset-0 -z-10 opacity-60" />
        <div className="pointer-events-none absolute -left-48 top-16 -z-10 h-[540px] w-[540px] rounded-full bg-violet-300/20 blur-[110px]" />
        <div className="pointer-events-none absolute -right-28 top-8 -z-10 h-[520px] w-[520px] rounded-full bg-cyan-200/30 blur-[110px]" />

        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 pb-16 pt-16 sm:px-8 lg:min-h-[700px] lg:grid-cols-[1.08fr_.92fr] lg:gap-4 lg:px-10 lg:pb-20 lg:pt-14">
          <div className="relative z-10 max-w-2xl">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-violet-200/80 bg-white/75 px-4 py-2 text-sm font-semibold text-violet-800 shadow-sm shadow-violet-100/80 backdrop-blur">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-100 text-violet-700"><Zap className="h-3.5 w-3.5 fill-current" /></span>
              Sri Lanka roots. Global possibilities.
            </div>

            <h1 className="max-w-3xl text-[clamp(3.1rem,6.4vw,5.9rem)] font-black leading-[.96] tracking-[-.065em] text-[#11162d]">
              Your next big thing <span className="relative inline-block text-violet-600">starts here<span className="hero-underline absolute -bottom-2 left-1 h-3 w-[94%] -rotate-2 rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-400/70" /></span>
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-slate-600 sm:text-xl">
              Real tech internships, ambitious teams and a clearer path into your career. Find a role that fits the way you want to grow.
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/internships" className="group inline-flex items-center justify-center gap-3 rounded-2xl bg-[#5b43e8] px-6 py-4 text-base font-bold text-white shadow-[0_14px_30px_-12px_rgba(91,67,232,.65)] transition duration-200 hover:-translate-y-0.5 hover:bg-[#4933d3] hover:shadow-[0_18px_34px_-12px_rgba(91,67,232,.72)] focus:outline-none focus:ring-4 focus:ring-violet-200">
                Explore internships <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
              </Link>
              <a href="#why-skillbridge" className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white/80 px-6 py-4 font-bold text-slate-800 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-200 hover:bg-white focus:outline-none focus:ring-4 focus:ring-violet-100">
                Meet your career hub <ArrowDown className="h-4 w-4" />
              </a>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm font-medium text-slate-500">
              <span className="inline-flex items-center gap-2"><span className="flex -space-x-2"><span className="h-7 w-7 rounded-full border-2 border-[#f8f9ff] bg-gradient-to-br from-amber-300 to-orange-400" /><span className="h-7 w-7 rounded-full border-2 border-[#f8f9ff] bg-gradient-to-br from-cyan-300 to-blue-500" /><span className="h-7 w-7 rounded-full border-2 border-[#f8f9ff] bg-gradient-to-br from-fuchsia-300 to-violet-500" /></span> Built for the next generation of tech</span>
              <span className="hidden h-1 w-1 rounded-full bg-slate-300 sm:block" />
              <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 text-violet-500" /> Colombo to anywhere</span>
            </div>
            <div className="mt-7 max-w-sm"><StatusBanner apiStatus={apiStatus} errorMessage={errorMessage} /></div>
          </div>

          <div className="relative mx-auto w-full max-w-[570px] lg:ml-auto lg:mr-0">
            <div className="absolute -inset-8 -z-10 rounded-[3rem] bg-gradient-to-br from-violet-200/70 via-fuchsia-100/50 to-cyan-100/80 blur-2xl" />
            <div className="relative rounded-[2rem] border border-white/80 bg-white/65 p-3 shadow-[0_35px_90px_-40px_rgba(54,45,120,.42)] backdrop-blur-xl sm:p-4">
              <div className="overflow-hidden rounded-[1.45rem] border border-slate-100 bg-[#fbfbff]">
                <div className="flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4 sm:px-6">
                  <div className="flex items-center gap-3"><div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><BriefcaseBusiness className="h-5 w-5" /></div><div><p className="text-sm font-extrabold text-slate-900">Opportunity board</p><p className="text-xs text-slate-500">A fresh start is closer than you think</p></div></div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700"><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />LIVE</span>
                </div>
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="group rounded-2xl border border-violet-100 bg-white p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                    <div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white"><Code2 className="h-5 w-5" /></div><div><p className="font-extrabold text-slate-900">Frontend Engineer Intern</p><p className="mt-0.5 text-sm text-slate-500">Pixelwave <span className="mx-1 text-slate-300">·</span> Colombo / Hybrid</p></div></div><ArrowUpRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:text-violet-600" /></div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="flex gap-2"><span className="rounded-lg bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700">React</span><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">UI / UX</span></div><span className="text-sm font-bold text-slate-700">LKR 65k <span className="font-medium text-slate-400">/ month</span></span></div>
                  </div>
                  <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3"><div className="flex items-center gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-white"><Terminal className="h-5 w-5" /></div><div><p className="font-extrabold text-slate-900">Software Engineering Intern</p><p className="mt-0.5 text-sm text-slate-500">Northstar Labs <span className="mx-1 text-slate-300">·</span> Remote</p></div></div><ArrowUpRight className="h-5 w-5 shrink-0 text-slate-400" /></div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><div className="flex gap-2"><span className="rounded-lg bg-cyan-50 px-2.5 py-1 text-xs font-semibold text-cyan-700">Node.js</span><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">APIs</span></div><span className="text-sm font-bold text-slate-700">Remote <span className="font-medium text-slate-400">· Worldwide</span></span></div>
                  </div>
                  <Link to="/internships" className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-violet-200 bg-violet-50/50 py-3 text-sm font-bold text-violet-700 transition hover:bg-violet-50">See roles picked for you <ArrowRight className="h-4 w-4" /></Link>
                </div>
              </div>
            </div>

            <div className="float-card absolute -left-5 top-[19%] hidden items-center gap-3 rounded-2xl border border-white bg-white/95 px-4 py-3 shadow-xl shadow-slate-300/40 sm:flex lg:-left-12">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600"><BadgeCheck className="h-5 w-5" /></span><span><span className="block text-sm font-extrabold text-slate-900">Your next step</span><span className="block text-xs text-slate-500">Starts with one application</span></span>
            </div>
            <div className="float-card-delayed absolute -right-3 bottom-[8%] hidden items-center gap-3 rounded-2xl border border-white bg-white/95 px-4 py-3 shadow-xl shadow-slate-300/40 sm:flex lg:-right-8">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Sparkles className="h-5 w-5" /></span><span><span className="block text-sm font-extrabold text-slate-900">Made for your growth</span><span className="block text-xs text-slate-500">Skills, practice, progress</span></span>
            </div>
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-violet-200 to-transparent" />
      </section>

      <section className="relative z-10 mx-auto -mt-1 max-w-7xl px-5 pb-6 sm:px-8 lg:px-10">
        <div className="grid grid-cols-2 gap-3 rounded-3xl border border-white bg-white/90 p-4 shadow-[0_24px_65px_-40px_rgba(36,37,76,.4)] backdrop-blur sm:grid-cols-4 sm:p-6">
          <Metric icon={BriefcaseBusiness} value={metrics.totalInternships} label="Open opportunities" color="violet" />
          <Metric icon={Users} value={metrics.activeCompanies} label="Hiring companies" color="blue" />
          <Metric icon={Globe2} value={metrics.openSlots} label="Available places" color="mint" />
          <Metric icon={Check} value={metrics.totalStudents} label="Applications started" color="amber" />
        </div>
      </section>

      <section id="why-skillbridge" className="mx-auto max-w-7xl px-5 pb-20 pt-20 sm:px-8 lg:px-10 lg:pb-28 lg:pt-28">
        <div className="mb-11 flex flex-col justify-between gap-5 md:mb-14 md:flex-row md:items-end">
          <div className="max-w-2xl"><p className="mb-3 text-xs font-extrabold uppercase tracking-[.2em] text-violet-600">A launchpad for what’s next</p><h2 className="text-3xl font-black tracking-tight text-[#11162d] sm:text-4xl lg:text-5xl">More than a job board.<br className="hidden sm:block" /> Your career, in motion.</h2></div>
          <p className="max-w-md text-base leading-7 text-slate-600">Every first step feels big. SkillBridge brings the opportunities, tools and momentum together to help you take yours.</p>
        </div>
        <div className="grid gap-5 md:grid-cols-3">
          {BENEFITS.map(({ icon: Icon, eyebrow, title, description, tone }) => <article key={title} className="group rounded-3xl border border-slate-200/70 bg-white p-7 shadow-[0_10px_36px_-26px_rgba(20,20,50,.35)] transition duration-300 hover:-translate-y-1 hover:border-violet-200 hover:shadow-[0_26px_55px_-30px_rgba(80,57,194,.25)] sm:p-8">
            <span className={`mb-7 flex h-14 w-14 items-center justify-center rounded-2xl ${tone === 'violet' ? 'bg-violet-100 text-violet-700' : tone === 'mint' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}><Icon className="h-6 w-6" /></span>
            <p className="mb-3 text-[10px] font-extrabold tracking-[.18em] text-slate-400">{eyebrow}</p><h3 className="mb-3 text-xl font-extrabold tracking-tight text-slate-900">{title}</h3><p className="leading-7 text-slate-600">{description}</p>
          </article>)}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-20 sm:px-8 lg:px-10 lg:pb-28">
        <div className="relative overflow-hidden rounded-[2rem] bg-[#171332] px-7 py-10 text-white shadow-[0_28px_70px_-34px_rgba(39,28,105,.6)] sm:px-12 sm:py-14 lg:flex lg:items-center lg:justify-between lg:px-16">
          <div className="absolute -right-12 -top-32 h-80 w-80 rounded-full bg-violet-600/40 blur-[85px]" /><div className="absolute -bottom-44 left-1/3 h-72 w-72 rounded-full bg-cyan-500/20 blur-[80px]" />
          <div className="relative max-w-2xl"><p className="mb-3 text-xs font-bold uppercase tracking-[.2em] text-violet-300">Your future is a team effort</p><h2 className="text-3xl font-black tracking-tight sm:text-4xl">Ready to make your move?</h2><p className="mt-3 max-w-xl leading-7 text-slate-300">Browse opportunities and find the team that’s excited to meet you.</p></div>
          <Link to="/internships" className="group relative mt-7 inline-flex items-center gap-3 rounded-xl bg-white px-5 py-3.5 font-extrabold text-violet-800 transition hover:-translate-y-0.5 hover:bg-violet-50 lg:mt-0">Find your opportunity <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></Link>
        </div>
      </section>
    </div>
  );
};

const Metric = ({ icon: Icon, value, label, color }) => {
  const colors = {
    violet: 'bg-violet-100 text-violet-700',
    blue: 'bg-blue-100 text-blue-700',
    mint: 'bg-emerald-100 text-emerald-700',
    amber: 'bg-amber-100 text-amber-700',
  };
  return <div className="flex min-w-0 items-center gap-3 px-1 py-2 sm:gap-4 sm:px-3">
    <span className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl sm:flex ${colors[color]}`}><Icon className="h-5 w-5" /></span>
    <span className="min-w-0"><span className="block text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">{Number(value || 0).toLocaleString()}</span><span className="block truncate text-xs font-semibold text-slate-500 sm:text-sm">{label}</span></span>
  </div>;
};

export default Home;
