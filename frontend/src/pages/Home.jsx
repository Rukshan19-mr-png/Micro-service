import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { ShieldCheck, TrendingUp, Rocket, ArrowRight, Zap, BadgeCheck, BriefcaseBusiness, Building2, Globe2, Users } from 'lucide-react';
import StatusBanner from '../components/StatusBanner';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const PLATFORM_BENEFITS = [
  {
    icon: ShieldCheck,
    title: 'Secure access',
    description: 'JWT-powered authentication with a protected gateway and role-based routes for internship candidates and companies.',
  },
  {
    icon: TrendingUp,
    title: 'Performance-first',
    description: 'Fast frontend interactions backed by microservices designed for scalable search and data throughput.',
  },
  {
    icon: Rocket,
    title: 'Future-ready',
    description: 'Built with expandable backend services and analytics endpoints for ongoing growth and insight.',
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
    const fetchMetrics = async () => {
      try {
        const res = await axios.get(`${API_BASE}/metrics`);
        setMetrics(res.data);
        setApiStatus('online');
      } catch (err) {
        setApiStatus('offline');
        const apiError = err.response?.data?.error;
        setErrorMessage(typeof apiError === 'string' ? apiError : 'Backend connection failed');
      }
    };
    fetchMetrics();
  }, []);

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="home-image-hero relative isolate overflow-hidden border-b border-slate-800">
        <div className="home-image-hero__shade absolute inset-0 -z-10" aria-hidden="true" />
        <div className="home-image-hero__glow absolute inset-0 -z-10" aria-hidden="true" />
        
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 pt-16 pb-16 sm:pt-24 sm:pb-24 lg:pt-28 lg:pb-28 relative z-10">
          <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 text-amber-300 font-semibold text-sm mb-7 border border-white/20 backdrop-blur-md shadow-lg shadow-black/10">
            <Zap className="w-4 h-4 text-amber-300 fill-amber-300" />
            <span>Sri Lanka roots · Global opportunities</span>
          </div>
          
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-black text-white tracking-tight leading-[1.02] mb-7 drop-shadow-[0_3px_20px_rgba(0,0,0,.42)]">
            Your next big thing <br className="hidden sm:block" />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-yellow-200 to-orange-300">
              starts here.
            </span>
          </h1>
          
          <p className="mt-4 max-w-xl text-lg sm:text-xl leading-8 text-slate-200 mb-9 drop-shadow-md">
            Discover tech internships with ambitious teams in Sri Lanka and around the world. Build practical skills, meet great mentors, and take your first step into the industry.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4">
            <Link to="/internships" className="group w-full sm:w-auto flex items-center justify-center gap-2 bg-amber-400 hover:bg-amber-300 text-slate-950 px-7 py-4 rounded-xl font-bold shadow-lg shadow-amber-950/30 hover:shadow-xl transition-all active:scale-95 text-lg">
              <span>Explore Opportunities</span>
              <ArrowRight className="w-5 h-5 transition-transform group-hover:translate-x-1" />
            </Link>
            <a href="#architecture" className="w-full sm:w-auto flex items-center justify-center gap-2 bg-white/5 text-white hover:bg-white/15 px-7 py-4 rounded-xl font-semibold border border-white/35 backdrop-blur-sm transition-all active:scale-95 text-lg">
              Discover the platform
            </a>
          </div>
          
          <div className="mt-9 max-w-sm">
             <StatusBanner apiStatus={apiStatus} errorMessage={errorMessage} variant="dark" />
          </div>
          </div>
        </div>
        <div className="home-image-hero__fade pointer-events-none absolute bottom-0 left-0 right-0 h-28" aria-hidden="true" />
      </div>

      <section className="home-details relative isolate overflow-hidden px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="home-details__texture absolute inset-0 -z-10" aria-hidden="true" />
        <div className="relative mx-auto max-w-7xl">
          <div className="mb-20 grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-4">
            <MetricCard icon={BriefcaseBusiness} value={metrics.totalInternships} label="Active postings" color="gold" />
            <MetricCard icon={Building2} value={metrics.activeCompanies} label="Companies" color="blue" />
            <MetricCard icon={Globe2} value={metrics.openSlots} label="Open slots" color="mint" />
            <MetricCard icon={Users} value={metrics.totalStudents} label="Candidates applied" color="violet" />
          </div>

          <div id="architecture" className="mb-11 flex flex-col items-start justify-between gap-5 border-l-2 border-amber-400 pl-5 sm:mb-14 sm:pl-7 md:flex-row md:items-end">
            <div>
              <p className="mb-3 text-xs font-bold uppercase tracking-[.22em] text-amber-300">Built to move you forward</p>
              <h2 className="text-3xl font-black tracking-tight text-white sm:text-4xl">Enterprise-grade. People-first.</h2>
            </div>
            <p className="max-w-xl text-base leading-7 text-slate-300 sm:text-lg">
              Secure tools, thoughtful matching and a dependable platform come together to support every step of your internship journey.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-6">
            {PLATFORM_BENEFITS.map((benefit, index) => {
              const Icon = benefit.icon;
              return (
                <article key={benefit.title} className="home-benefit-card group overflow-hidden rounded-3xl border border-white/10 bg-[#0c2037] shadow-[0_22px_60px_-32px_rgba(0,0,0,.75)] transition duration-300 hover:-translate-y-1 hover:border-amber-300/40 hover:shadow-[0_28px_70px_-32px_rgba(0,0,0,.9)]">
                  <div className={`home-benefit-card__image home-benefit-card__image--${index + 1} relative flex h-40 items-end p-5`}>
                    <div className="absolute inset-0 bg-gradient-to-t from-[#071629] via-[#071629]/25 to-[#071629]/5 transition-opacity duration-300 group-hover:opacity-80" />
                    <span className="relative flex items-center gap-2 rounded-full border border-white/25 bg-[#071629]/55 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.15em] text-white backdrop-blur-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> 0{index + 1} <span className="text-white/60">/</span> {index === 0 ? 'Trust' : index === 1 ? 'Momentum' : 'Possibility'}
                    </span>
                    <span className="absolute right-5 top-5 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/25 bg-white/10 text-amber-200 backdrop-blur-md transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3">
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                  <div className="p-6 sm:p-7">
                    <h3 className="mb-3 text-xl font-bold text-white">{benefit.title}</h3>
                    <p className="leading-7 text-slate-300">{benefit.description}</p>
                    <div className="mt-6 h-px w-full bg-gradient-to-r from-amber-300/55 via-white/10 to-transparent" />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
};

const MetricCard = ({ icon: Icon, value, label, color }) => {
  const tone = {
    gold: 'text-amber-300 bg-amber-300/10 border-amber-200/20',
    blue: 'text-sky-300 bg-sky-300/10 border-sky-200/20',
    mint: 'text-emerald-300 bg-emerald-300/10 border-emerald-200/20',
    violet: 'text-violet-300 bg-violet-300/10 border-violet-200/20',
  }[color];
  return (
    <article className="home-metric-card group relative overflow-hidden rounded-2xl border border-white/10 bg-white/[.055] p-4 shadow-lg backdrop-blur-md transition duration-300 hover:-translate-y-1 hover:border-amber-200/35 hover:bg-white/[.09] sm:rounded-3xl sm:p-6">
      <div className="absolute -right-8 -top-10 h-24 w-24 rounded-full bg-white/[.04] blur-2xl transition group-hover:bg-amber-200/10" />
      <div className="relative flex items-center gap-3 sm:gap-4">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:h-12 sm:w-12 sm:rounded-2xl ${tone}`}><Icon className="h-5 w-5 sm:h-6 sm:w-6" /></span>
        <span className="min-w-0"><span className="block text-2xl font-black tracking-tight text-white sm:text-4xl">{Number(value || 0).toLocaleString()}</span><span className="mt-1 block truncate text-[10px] font-bold uppercase tracking-[.11em] text-slate-400 sm:text-xs">{label}</span></span>
      </div>
      <div className="relative mt-4 h-px w-full bg-gradient-to-r from-white/15 via-white/5 to-transparent sm:mt-5" />
    </article>
  );
};

export default Home;
