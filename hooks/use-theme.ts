import * as React from 'react';
import { useEngineStore } from '@/store/engine-store';

export function useTheme() {
  const currentTheme = useEngineStore((state) => state.settings.theme);
  const setThemeInStore = useEngineStore((state) => state.setTheme);

  const setTheme = React.useCallback(
    async (theme: 'light' | 'dark' | 'natural') => {
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('light', 'dark', 'natural');
        document.documentElement.classList.add(theme);
      }
      await setThemeInStore(theme);
    },
    [setThemeInStore]
  );

  React.useEffect(() => {
    if (typeof document !== 'undefined' && currentTheme) {
      document.documentElement.classList.remove('light', 'dark', 'natural');
      document.documentElement.classList.add(currentTheme);
    }
  }, [currentTheme]);

  return { theme: currentTheme, setTheme };
}
