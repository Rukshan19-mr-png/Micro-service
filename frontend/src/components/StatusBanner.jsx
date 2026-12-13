import React from 'react';

const StatusBanner = ({ apiStatus, errorMessage, variant = 'light' }) => {
  const statusConfig = {
    online: { tone: 'online', label: 'All services online' },
    checking: { tone: 'checking', label: 'Connecting to backend...' },
    offline: { tone: 'offline', label: errorMessage || 'Backend connection failed' },
  };

  const cfg = statusConfig[apiStatus] || statusConfig.checking;
  const dark = variant === 'dark';

  return (
    <div role="status" aria-live="polite" className={`status-banner status-banner--${dark ? 'dark' : 'light'} status-banner--${cfg.tone}`}>
      <span className="status-banner__dot" aria-hidden="true" />
      <span>{cfg.label}</span>
    </div>
  );
};

export default StatusBanner;
