import { useCallback } from 'react';
import { translate, type TKey } from '../core/i18n';
import type { Language } from '../domain/types';
import { useBoardStore } from '../state/boardStore';

export function useT(): { readonly lang: Language; readonly t: (key: TKey) => string } {
  const lang = useBoardStore((s) => s.settings.language);
  const t = useCallback((key: TKey) => translate(lang, key), [lang]);
  return { lang, t };
}
