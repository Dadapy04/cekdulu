// The language state: one provider at the top of the app, one hook
// everywhere else. Switching writes localStorage and re-renders the whole
// UI in the new language immediately — no reload, no re-scan, because
// every label reads from the dict at render time.

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { LANG_STORAGE_KEY, STRINGS, detectLang, type Dict, type Lang } from './i18n';

interface LangValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  /** The dict for the current language — `s` reads like RugRadar's `t`. */
  s: Dict;
}

const LangContext = createContext<LangValue>({
  lang: 'en',
  setLang: () => {},
  s: STRINGS.en,
});

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => detectLang());

  const setLang = (next: Lang) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    } catch {
      // Private mode: the language still switches for this visit.
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <LangContext.Provider value={{ lang, setLang, s: STRINGS[lang] }}>
      {children}
    </LangContext.Provider>
  );
}

export function useLang(): LangValue {
  return useContext(LangContext);
}
