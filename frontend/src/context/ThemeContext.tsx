import React, { createContext, useContext, useEffect } from 'react';

type Theme = 'light';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const THEME_STORAGE_KEY = 'pilot-mama-theme';

/**
 * Pilot Mama uses a single white theme. The context API is kept so existing
 * useTheme() callers keep working; any stored dark preference is migrated.
 */
export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.classList.remove('theme-dark');
    document.documentElement.classList.add('theme-light');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
    } catch {
      // localStorage may fail in private mode
    }
  }, []);

  const setTheme = (_theme: Theme) => {
    // Light-only theme: nothing to change.
  };

  const toggleTheme = () => {
    // Light-only theme: nothing to toggle.
  };

  return (
    <ThemeContext.Provider value={{ theme: 'light', setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
