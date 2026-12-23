import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Rocket, LogOut, LogIn, Menu, X, User } from 'lucide-react';

const Navbar = ({ onOpenAuth }) => {
  const { currentUser, logout } = useAuth();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <nav className="site-navbar sticky top-0 z-50 border-b shadow-lg shadow-slate-950/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center space-x-2">
            <span className="navbar-brand-mark"><Rocket className="w-7 h-7" /></span>
            <Link to="/" className="text-xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white via-amber-100 to-amber-300">
              SkillBridge
            </Link>
          </div>
          
          <div className="hidden md:flex items-center space-x-5 lg:space-x-6">
            <Link to="/internships" className="navbar-link">Browse</Link>
            
            {(currentUser?.role === 'candidate' || currentUser?.role === 'student') && (
              <>
                <Link to="/candidate-dashboard" className="navbar-link">Dashboard</Link>
                <Link to="/assessments" className="navbar-link">Assessments</Link>
                <Link to="/mock-interview" className="navbar-link">Mock Interview</Link>
                <Link to="/career-profile" className="navbar-link">Career Profile</Link>
                <Link to="/applications" className="navbar-link">My Applications</Link>
              </>
            )}
            
            {currentUser?.role === 'company' && (
              <>
                <Link to="/dashboard" className="navbar-link">Dashboard</Link>
                <Link to="/company-assessments" className="navbar-link">Assessments</Link>
              </>
            )}

            {currentUser ? (
              <div className="flex items-center space-x-3">
                <div className="navbar-user flex items-center space-x-2 px-3 py-1.5 rounded-full">
                  <User className="w-4 h-4 text-amber-200" />
                  <span className="max-w-36 truncate text-sm font-semibold text-white">{currentUser.name || currentUser.email}</span>
                  <span className="text-xs px-2 py-0.5 bg-amber-300/15 text-amber-200 border border-amber-200/20 rounded-full font-semibold capitalize">
                    {currentUser.role === 'company' ? 'Company' : 'Candidate'}
                  </span>
                </div>
                <button
                  onClick={handleLogout}
                  className="navbar-icon-button p-2 rounded-full transition-colors"
                  title="Logout"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>
            ) : (
              <button
                onClick={onOpenAuth}
                className="navbar-signin flex items-center space-x-2 px-5 py-2 rounded-xl font-bold transition-all active:scale-95"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In</span>
              </button>
            )}
          </div>

          <div className="md:hidden flex items-center">
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="navbar-icon-button p-2"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="navbar-mobile-menu md:hidden border-t px-4 pt-3 pb-4 space-y-1 shadow-lg">
          <Link to="/internships" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Browse</Link>
          
          {(currentUser?.role === 'candidate' || currentUser?.role === 'student') && (
            <>
              <Link to="/candidate-dashboard" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Dashboard</Link>
              <Link to="/assessments" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Assessments</Link>
              <Link to="/mock-interview" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Mock Interview</Link>
              <Link to="/career-profile" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Career Profile</Link>
              <Link to="/applications" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">My Applications</Link>
            </>
          )}
          
          {currentUser?.role === 'company' && (
            <>
              <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Dashboard</Link>
              <Link to="/company-assessments" onClick={() => setMobileMenuOpen(false)} className="navbar-mobile-link">Assessments</Link>
            </>
          )}
          
          {currentUser ? (
            <button onClick={() => { handleLogout(); setMobileMenuOpen(false); }} className="navbar-mobile-link w-full text-left text-rose-300 hover:bg-rose-400/10">
              Logout
            </button>
          ) : (
            <button onClick={() => { onOpenAuth(); setMobileMenuOpen(false); }} className="navbar-mobile-link w-full text-left text-amber-200 hover:bg-amber-300/10">
              Sign In
            </button>
          )}
        </div>
      )}
    </nav>
  );
};

export default Navbar;
