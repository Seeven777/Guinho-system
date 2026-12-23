'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import {
  mergeRecentLabels, normalizeSearch, searchOptions, type SearchOption,
} from '@/lib/pure';

export type { SearchOption };

type Props = {
  id?: string;
  label: string;
  value: string;
  options: SearchOption[];
  onChange: (value: string, option?: SearchOption) => void;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
  required?: boolean;
  /** Texto livre é um valor válido (modelo, queixa, item novo...). */
  allowFreeText?: boolean;
  /** Chave localStorage para recentes deste campo neste aparelho. */
  recentKey?: string;
  /** Ação fixa no fim da lista (ex.: "Não sei o modelo ainda"). */
  footerAction?: { label: string; detail?: string; onSelect: () => void };
  emptyText?: string;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  enterKeyHint?: 'search' | 'next' | 'done' | 'go';
  maxResults?: number;
};

function readRecents(key?: string): string[] {
  if (!key || typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(`guinho-recent-${key}`) || '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

/**
 * Pesquisa compacta para seleções comuns. Um campo só, sem fileira de chips:
 * tocar mostra recentes/frequentes; digitar filtra sem acento/caixa;
 * selecionar fecha sem roubar o rascunho dos outros campos.
 */
export function SearchSelect({
  id, label, value, options, onChange, placeholder, hint, disabled, required,
  allowFreeText = true, recentKey, footerAction, emptyText = 'Nada encontrado.',
  autoCapitalize = 'sentences', enterKeyHint = 'search', maxResults = 7,
}: Props) {
  const generatedId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const inputId = id || `search-${generatedId}`;
  const listId = `${inputId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [recents, setRecents] = useState<string[]>(() => readRecents(recentKey));
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const weightedOptions = useMemo(() => {
    if (!recents.length) return options;
    const recentWeight = new Map(recents.map((item, index) => [normalizeSearch(item), 80 - index * 8]));
    return options.map((option) => ({
      ...option,
      weight: (option.weight || 0) + (recentWeight.get(normalizeSearch(option.label)) || 0),
    }));
  }, [options, recents]);

  const results = useMemo(
    () => searchOptions(weightedOptions, value, maxResults),
    [weightedOptions, value, maxResults],
  );
  const exact = results.some((option) => normalizeSearch(option.label) === normalizeSearch(value));
  const showFreeText = allowFreeText && value.trim().length > 0 && !exact;
  const rowCount = results.length + (showFreeText ? 1 : 0) + (footerAction ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function remember(labelToRemember: string) {
    if (!recentKey) return;
    const next = mergeRecentLabels(recents, labelToRemember);
    setRecents(next);
    try {
      localStorage.setItem(`guinho-recent-${recentKey}`, JSON.stringify(next));
    } catch { /* sem storage, tudo bem */ }
  }

  function choose(option: SearchOption) {
    remember(option.label);
    onChange(option.label, option);
    setOpen(false);
    inputRef.current?.blur();
  }

  function chooseFreeText() {
    remember(value.trim());
    onChange(value.trim());
    setOpen(false);
    inputRef.current?.blur();
  }

  function chooseFooter() {
    footerAction?.onSelect();
    setOpen(false);
    inputRef.current?.blur();
  }

  function chooseActive() {
    if (active < results.length) choose(results[active]);
    else if (showFreeText && active === results.length) chooseFreeText();
    else if (footerAction) chooseFooter();
  }

  return (
    <div className="field search-select" ref={wrapRef}>
      <label htmlFor={inputId}>{label}</label>
      <div className="search-select-box">
        <Search size={19} aria-hidden="true" className="search-select-icon" />
        <input
          ref={inputRef}
          id={inputId}
          className="input search-select-input"
          type="text"
          inputMode="search"
          enterKeyHint={enterKeyHint}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize={autoCapitalize}
          spellCheck={false}
          required={required}
          disabled={disabled}
          value={value}
          placeholder={placeholder || 'Buscar…'}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && rowCount ? `${inputId}-option-${active}` : undefined}
          onFocus={() => { setOpen(true); setActive(0); }}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setOpen(true);
              setActive((current) => Math.min(rowCount - 1, current + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((current) => Math.max(0, current - 1));
            } else if (event.key === 'Enter' && open && rowCount) {
              event.preventDefault();
              chooseActive();
            } else if (event.key === 'Escape') {
              setOpen(false);
            }
          }}
        />
        {value && !disabled && (
          <button
            type="button"
            className="search-clear"
            aria-label={`Limpar ${label}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onChange('');
              setOpen(true);
              inputRef.current?.focus();
            }}
          >
            <X size={19} aria-hidden="true" />
          </button>
        )}
      </div>

      {open && !disabled && (
        <div className="search-results" id={listId} role="listbox" aria-label={`Sugestões de ${label}`}>
          {!value.trim() && results.length > 0 && (
            <p className="search-results-title">{recents.length ? 'Recentes e frequentes' : 'Sugestões'}</p>
          )}
          {results.map((option, index) => {
            const selected = normalizeSearch(option.label) === normalizeSearch(value);
            return (
              <button
                key={option.id}
                id={`${inputId}-option-${index}`}
                type="button"
                role="option"
                aria-selected={selected}
                className={`search-option ${index === active ? 'active' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(option)}
              >
                <span className="search-option-main">
                  <span>{option.label}</span>
                  {option.detail && <small>{option.detail}</small>}
                </span>
                {selected && <Check size={19} aria-hidden="true" />}
              </button>
            );
          })}
          {showFreeText && (
            <button
              id={`${inputId}-option-${results.length}`}
              type="button"
              role="option"
              aria-selected={false}
              className={`search-option ${active === results.length ? 'active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(results.length)}
              onClick={chooseFreeText}
            >
              <span className="search-option-main">
                <span>Usar “{value.trim()}”</span>
                <small>Texto novo, sem precisar cadastrar antes</small>
              </span>
            </button>
          )}
          {results.length === 0 && !showFreeText && !footerAction && (
            <p className="search-empty">{emptyText}</p>
          )}
          {footerAction && (
            <button
              id={`${inputId}-option-${results.length + (showFreeText ? 1 : 0)}`}
              type="button"
              role="option"
              aria-selected={false}
              className={`search-option footer ${active === rowCount - 1 ? 'active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(rowCount - 1)}
              onClick={chooseFooter}
            >
              <span className="search-option-main">
                <span>{footerAction.label}</span>
                {footerAction.detail && <small>{footerAction.detail}</small>}
              </span>
            </button>
          )}
        </div>
      )}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
