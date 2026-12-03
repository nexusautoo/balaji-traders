import React, { useCallback, useEffect, useState } from 'react';
import { User } from '../types';
import { api, invalidateBatchCache } from '../services/api';
import { AuthContext } from './useAuth';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('bt_auth_user');
    if (!saved) return null;
    try {
      return JSON.parse(saved);
    } catch {
      localStorage.removeItem('bt_auth_user');
      return null;
    }
  });
  const [token, setToken] = useState<string | null>(() => {
    return localStorage.getItem('bt_auth_token');
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('bt_theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('bt_theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  const clearLocalSession = useCallback(() => {
    setUser(null);
    setToken(null);
    localStorage.removeItem('bt_auth_token');
    localStorage.removeItem('bt_auth_user');
    invalidateBatchCache();
  }, []);

  useEffect(() => {
    let active = true;
    const checkAuth = async () => {
      if (token) {
        try {
          const me = await api.getMe();
          if (active) {
            setUser(me);
            localStorage.setItem('bt_auth_user', JSON.stringify(me));
          }
        } catch {
          if (active) {
            clearLocalSession();
          }
        }
      }
      if (active) {
        setIsLoading(false);
      }
    };
    checkAuth();
    return () => {
      active = false;
    };
  }, [token, clearLocalSession]);

  const login = async (credentials: { username: string; password: string }) => {
    const data = await api.login(credentials);
    setToken(data.access_token);
    setUser(data.user);
    localStorage.setItem('bt_auth_token', data.access_token);
    localStorage.setItem('bt_auth_user', JSON.stringify(data.user));
    invalidateBatchCache();
    return data.user;
  };

  const logout = useCallback(async () => {
    if (token) {
      try {
        await api.logout();
      } catch {
        // Best-effort server revocation
      }
    }
    clearLocalSession();
  }, [token, clearLocalSession]);

  const refreshUser = async () => {
    if (token) {
      const me = await api.getMe();
      setUser(me);
      localStorage.setItem('bt_auth_user', JSON.stringify(me));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user && !!token,
        isLoading,
        login,
        logout,
        theme,
        toggleTheme,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
