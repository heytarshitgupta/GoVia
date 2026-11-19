import axios from 'axios';

export const TOKEN_KEY = 'govia.token';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = sessionStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const isAuthCall = /\/auth\/(login|register)/.test(error?.config?.url || '');
    if (status === 401 && !isAuthCall) {
      sessionStorage.removeItem(TOKEN_KEY);
      window.dispatchEvent(new CustomEvent('govia:unauthorized'));
    }
    return Promise.reject(error);
  },
);

export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:8000';
