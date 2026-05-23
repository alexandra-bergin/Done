import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type ThemeName = 'done' | 'slate' | 'violet' | 'rose' | 'orange' | 'dark';

interface ThemeContextType {
  theme: ThemeName;
  setTheme: (theme: ThemeName) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>(() => {
    const saved = localStorage.getItem('done-ui-theme') as ThemeName;
    return saved || 'done';
  });

  const setTheme = (newTheme: ThemeName) => {
    setThemeState(newTheme);
    localStorage.setItem('done-ui-theme', newTheme);
  };

  useEffect(() => {
    const body = document.body;
    // Remove all previous theme classes
    body.classList.remove('theme-done', 'theme-slate', 'theme-violet', 'theme-rose', 'theme-orange', 'theme-dark');
    // Add new theme class
    body.classList.add(`theme-${theme}`);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
