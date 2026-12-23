'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import {
  mergeRecentLabels, normalizeSearch, resolveSelectionBlur,
  selectionOptionsForReopen, type SearchOption,
} from '@/lib/pure';

export type { SearchOption };

export type SearchSelectSource = 'typing' | 'option' | 'free-text' | 'clear';

type Props = {
  id?: string;
  label: string;
  value: string;
  options: SearchOption[];
  onChange: (value: string, option?: SearchOption, source?: SearchSelectSource) => void;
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
 * Pesquisa compacta para seleções comuns. Um campo só, sem fileira de chips.
 *
 * Valor escolhido e texto da busca são coisas separadas: tocar num campo já
 * preenchido reabre a lista com as alternativas (a atual marcada), sem
 * precisar apagar tudo para trocar. Digitar filtra sem acento/caixa; sair
 * sem escolher mantém a escolha atual; texto livre continua valendo onde
 * faz sentido.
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
  // null = mostrando o valor escolhido; string = buscando (começa vazia).
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [recents, setRecents] = useState<string[]>(() => readRecents(recentKey));
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [committedValue, setCommittedValue] = useState(value);

  const searching = query !== null;
  const searchText = query ?? '';

  const weightedOptions = useMemo(() => {
    if (!recents.length) return options;
    const recentWeight = new Map(recents.map((item, index) => [normalizeSearch(item), 80 - index * 8]));
    return options.map((option) => ({
      ...option,
      weight: (option.weight || 0) + (recentWeight.get(normalizeSearch(option.label)) || 0),
    }));
  }, [options, recents]);

  const results = useMemo(
    () => selectionOptionsForReopen(weightedOptions, searchText, committedValue, maxResults),
    [weightedOptions, searchText, committedValue, maxResults],
  );
  const exact = results.some((option) => normalizeSearch(option.label) === normalizeSearch(searchText));
  const showFreeText = allowFreeText && searchText.trim().length > 0 && !exact;
  const rowCount = results.length + (showFreeText ? 1 : 0) + (footerAction ? 1 : 0);
  const footerSelected = Boolean(
    footerAction && normalizeSearch(committedValue) === normalizeSearch(footerAction.label),
  );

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

  function closeAndBlur() {
    setOpen(false);
    setQuery(null);
    inputRef.current?.blur();
  }

  function choose(option: SearchOption) {
    remember(option.label);
    setCommittedValue(option.value || option.label);
    onChange(option.value || option.label, option, 'option');
    closeAndBlur();
  }

  function chooseFreeText(text = searchText.trim()) {
    if (!text) return;
    remember(text);
    setCommittedValue(text);
    onChange(text, undefined, 'free-text');
    closeAndBlur();
  }

  function chooseFooter() {
    if (footerAction) setCommittedValue(footerAction.label);
    footerAction?.onSelect();
    closeAndBlur();
  }

  function chooseActive() {
    if (active < results.length) choose(results[active]);
    else if (showFreeText && active === results.length) chooseFreeText();
    else if (footerAction) chooseFooter();
  }

  function openSearch() {
    if (disabled) return;
    setCommittedValue(value);
    setQuery('');
    setOpen(true);
    setActive(0);
    // Com o teclado do iOS aberto, garante o campo visível sem pular a tela.
    window.setTimeout(() => {
      wrapRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 260);
  }

  function settleOnBlur() {
    if (!searching) {
      setOpen(false);
      return;
    }
    const resolved = resolveSelectionBlur({
      query: searchText,
      currentValue: committedValue,
      options: weightedOptions,
      allowFreeText,
    });
    if (resolved.action === 'choose-option') {
      // Só confirma se mudou de verdade; igual ao atual não re-dispara efeitos.
      if (normalizeSearch(resolved.option.value || resolved.option.label) !== normalizeSearch(committedValue)) {
        remember(resolved.option.label);
        setCommittedValue(resolved.option.value || resolved.option.label);
        onChange(resolved.option.value || resolved.option.label, resolved.option, 'option');
      }
    } else if (resolved.action === 'use-free-text') {
      if (resolved.value !== committedValue) {
        remember(resolved.value);
        setCommittedValue(resolved.value);
        onChange(resolved.value, undefined, 'free-text');
      }
    } else if (allowFreeText && value !== committedValue) {
      // Digitou e apagou tudo: volta para o valor de antes de abrir a busca.
      onChange(committedValue, undefined, 'typing');
    }
    setOpen(false);
    setQuery(null);
  }

  const showClearQuery = searching && searchText.length > 0;
  const showClearValue = !searching && Boolean(value) && allowFreeText;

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
          required={required && !searching}
          disabled={disabled}
          value={searching ? searchText : value}
          placeholder={
            searching && committedValue
              ? `Atual: ${committedValue} — buscar outra…`
              : placeholder || 'Buscar…'
          }
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && rowCount ? `${inputId}-option-${Math.min(active, rowCount - 1)}` : undefined}
          onFocus={openSearch}
          onClick={() => { if (!open) openSearch(); }}
          onBlur={settleOnBlur}
          onChange={(event) => {
            const next = event.target.value;
            setQuery(next);
            setOpen(true);
            setActive(0);
            // Texto livre já entra no rascunho enquanto digita (não perde se
            // fechar o app); a confirmação "usei este texto" vem ao escolher
            // ou sair do campo. Campo fechado só muda ao escolher uma opção.
            if (allowFreeText) onChange(next, undefined, 'typing');
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (!open) openSearch();
              else setActive((current) => Math.min(Math.max(rowCount - 1, 0), current + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((current) => Math.max(0, current - 1));
            } else if (event.key === 'Enter' && open && rowCount) {
              event.preventDefault();
              chooseActive();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              if (allowFreeText && value !== committedValue) {
                onChange(committedValue, undefined, 'typing');
              }
              closeAndBlur();
            }
          }}
        />
        {!disabled && (showClearQuery || showClearValue ? (
          <button
            type="button"
            className="search-clear"
            aria-label={showClearQuery ? `Limpar busca de ${label}` : `Limpar ${label}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (showClearQuery) {
                setQuery('');
                setActive(0);
                inputRef.current?.focus();
                return;
              }
              setCommittedValue('');
              onChange('', undefined, 'clear');
              setQuery('');
              setOpen(true);
              setActive(0);
              inputRef.current?.focus();
            }}
          >
            <X size={19} aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            className="search-clear"
            aria-label={`Trocar ${label}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (open) closeAndBlur();
              else {
                inputRef.current?.focus();
                openSearch();
              }
            }}
          >
            <ChevronDown size={20} aria-hidden="true" />
          </button>
        ))}
      </div>

      {open && !disabled && (
        <div className="search-results" id={listId} role="listbox" aria-label={`Sugestões de ${label}`}>
          {!searchText.trim() && (results.length > 0 || footerAction) && (
            <p className="search-results-title">
              {committedValue
                ? `Atual: ${committedValue} · toque em outra para trocar`
                : recents.length ? 'Recentes e frequentes' : 'Sugestões'}
            </p>
          )}
          {results.map((option, index) => {
            const selected = normalizeSearch(option.value || option.label) === normalizeSearch(committedValue);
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
              onClick={() => chooseFreeText()}
            >
              <span className="search-option-main">
                <span>Usar “{searchText.trim()}”</span>
                <small>Texto novo, sem precisar cadastrar antes</small>
              </span>
            </button>
          )}
          {results.length === 0 && !showFreeText && (
            <div className="search-empty">
              <p style={{ margin: 0 }}>{emptyText}</p>
              {searchText.trim() && (
                <button
                  type="button"
                  className="btn small-btn ghost"
                  style={{ marginTop: 8 }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { setQuery(''); setActive(0); inputRef.current?.focus(); }}
                >
                  Ver todas as opções
                </button>
              )}
            </div>
          )}
          {footerAction && (
            <button
              id={`${inputId}-option-${results.length + (showFreeText ? 1 : 0)}`}
              type="button"
              role="option"
              aria-selected={footerSelected}
              className={`search-option footer ${active === rowCount - 1 ? 'active' : ''}`}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(rowCount - 1)}
              onClick={chooseFooter}
            >
              <span className="search-option-main">
                <span>{footerAction.label}</span>
                {footerAction.detail && <small>{footerAction.detail}</small>}
              </span>
              {footerSelected && <Check size={19} aria-hidden="true" />}
            </button>
          )}
        </div>
      )}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}
