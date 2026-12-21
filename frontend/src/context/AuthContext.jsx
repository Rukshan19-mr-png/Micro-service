import React, { createContext, useContext, useState, useEffect } from 'react';
import axios from 'axios';

const API_BASE = import.meta.env.VITE_API_URL || '/api';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem('token') || null);
  const [currentUser, setCurrentUser] = useState(
    localStorage.getItem('user') ? JSON.parse(localStorage.getItem('user')) : null
  );

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    axios.get(`${API_BASE}/auth/verify`, {
      headers: { authorization: `Bearer ${token}` },
    }).then((response) => {
      if (!active) return;
      if (response.data?.valid && response.data.user) {
        setCurrentUser(response.data.user);
        localStorage.setItem('user', JSON.stringify(response.data.user));
        return;
      }
      clearSession();
    }).catch((error) => {
      if (active && error.response?.status === 401) clearSession();
    });
    return () => { active = false; };
  }, [token]);

  const clearSession = () => {
    setToken(null);
    setCurrentUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  };

  useEffect(() => {
    const interceptorId = axios.interceptors?.response?.use?.(
      (response) => response,
      (error) => {
        const headers = error.config?.headers || {};
        const sentWithToken = Object.keys(headers).some((key) => key.toLowerCase() === 'authorization');
        if (error.response?.status === 401 && sentWithToken) clearSession();
        return Promise.reject(error);
      }
    );
    return () => {
      if (interceptorId !== undefined) axios.interceptors?.response?.eject?.(interceptorId);
    };
  }, []);

  const login = async (email, password) => {
    try {
      const cleanEmail = email.trim().toLowerCase();
      const res = await axios.post(`${API_BASE}/auth/login`, { email: cleanEmail, password });
      const newToken = res.data.token;
      
      setToken(newToken);
      setCurrentUser(res.data.user);
      localStorage.setItem('token', newToken);
      localStorage.setItem('user', JSON.stringify(res.data.user));
      return res.data;
    } catch (err) {
      throw new Error(err.response?.data?.error || err.message);
    }
  };

  const register = async (registrationData, password, role) => {
    try {
      let payload = {};
      if (typeof registrationData === 'object') {
        payload = { ...registrationData };
        if (payload.email) payload.email = payload.email.trim().toLowerCase();
      } else {
        payload = {
          email: String(registrationData).trim().toLowerCase(),
          password,
          role
        };
      }
      const res = await axios.post(`${API_BASE}/auth/register`, payload);
      return res.data;
    } catch (err) {
      throw new Error(err.response?.data?.error || err.message);
    }
  };

  const forgotPassword = async (email) => {
    try {
      const res = await axios.post(`${API_BASE}/auth/forgot-password`, { email: email.trim().toLowerCase() });
      return res.data;
    } catch (err) {
      throw new Error(err.response?.data?.error || err.message);
    }
  };

  const resetPassword = async (email, code, password) => {
    try {
      const res = await axios.post(`${API_BASE}/auth/reset-password`, { email: email.trim().toLowerCase(), code, password });
      return res.data;
    } catch (err) {
      throw new Error(err.response?.data?.error || err.message);
    }
  };

  const logout = () => {
    clearSession();
  };

  const authHeader = () => {
    const activeToken = token || localStorage.getItem('token');
    return activeToken ? { headers: { authorization: `Bearer ${activeToken}` } } : {};
  };

  return (
    <AuthContext.Provider value={{ token, currentUser, login, register, forgotPassword, resetPassword, logout, authHeader }}>
      {children}
    </AuthContext.Provider>
  );
};
