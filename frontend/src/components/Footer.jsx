import React from 'react';
import { Link } from 'react-router-dom';
import { Rocket } from 'lucide-react';

const Footer = () => {
  return (
    <footer className="bg-slate-900 border-t border-slate-800 text-slate-300 py-12 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center space-x-2 mb-4">
              <Rocket className="w-6 h-6 text-indigo-400" />
              <span className="text-xl font-bold text-white">SkillBridge</span>
            </div>
            <p className="text-sm text-slate-400 max-w-sm leading-relaxed">
              A career development platform for discovering internships, practising skills, and preparing to apply.
            </p>
          </div>
          <div>
            <h4 className="text-white font-semibold mb-4">Explore</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/internships" className="hover:text-indigo-400 transition-colors">Find internships</Link></li>
              <li><Link to="/applications" className="hover:text-indigo-400 transition-colors">My applications</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-white font-semibold mb-4">Career tools</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/career-profile" className="hover:text-indigo-400 transition-colors">Career profile</Link></li>
              <li><Link to="/mock-interview" className="hover:text-indigo-400 transition-colors">Mock interview</Link></li>
              <li><Link to="/assessments" className="hover:text-indigo-400 transition-colors">Technical assessments</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-800 mt-12 pt-8 flex flex-col md:flex-row justify-between items-center text-sm text-slate-500">
          <p>&copy; {new Date().getFullYear()} SkillBridge.</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
