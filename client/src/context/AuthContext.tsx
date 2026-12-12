import React, { createContext, useState, useEffect, useContext, ReactNode } from 'react';
import { User } from '../types';
import { clearClientStorage } from '../utils/clearClientStorage';

interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (userData: User, token: string) => void;
  logout: () => void;
  updateUser: (updatedData: User, newToken?: string) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const readStoredSession = (): { token: string | null; user: User | null } => {
  try {
    const savedToken = localStorage.getItem('token');
    const savedUser = localStorage.getItem('user');
    if (savedToken && savedUser) {
      return { token: savedToken, user: JSON.parse(savedUser) as User };
    }
  } catch {
    // אחסון פגום לא אמור להזיז את סרגל הניווט אחרי הציור הראשון
  }
  return { token: null, user: null };
};

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const storedSession = readStoredSession();
  const [user, setUser] = useState<User | null>(storedSession.user);
  const [token, setToken] = useState<string | null>(storedSession.token);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    const syncAuthFromStorage = () => {
      const savedToken = localStorage.getItem('token');
      const savedUser = localStorage.getItem('user');

      if (savedToken && savedUser) {
        try {
          setToken(savedToken);
          setUser(JSON.parse(savedUser));
        } catch {
          setToken(null);
          setUser(null);
        }
      } else {
        setToken(null);
        setUser(null);
      }
      setLoading(false);
    };

    syncAuthFromStorage();

    // סנכרון מיידי בין כל הטאבים בדפדפן בעת התנתקות או החלפת משתמש
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'token' || e.key === 'user' || e.key === null) {
        syncAuthFromStorage();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const login = (userData: User, userToken: string) => {
    setToken(userToken);
    setUser(userData);
    localStorage.setItem('token', userToken);
    localStorage.setItem('user', JSON.stringify(userData));
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    clearClientStorage();
  };

  const updateUser = (updatedData: User, newToken?: string) => {
    setUser(updatedData);
    localStorage.setItem('user', JSON.stringify(updatedData));

    if (newToken) {
      setToken(newToken);
      localStorage.setItem('token', newToken);
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
