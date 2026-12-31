'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';

export interface Option { id: string; code: string; name: string }

interface SearchSelectProps<T extends Option> {
  endpoint: string; // q と limit を受け取り、{ data, total } を返す一覧API
  label?: string;
  ariaLabel: string;
  placeholder?: string;
  defaultOption?: T | null; // 初めから選んでおくもの
  onSelect: (id: string, option: T | null) => void; // 選択を取り消したときは空文字と null を渡す
}

const MAX_OPTIONS = 20;
const SEARCH_DELAY_MS = 200;
const NOT_SELECTED = '候補から選んでください';

const toLabel = (option: Option) => `${option.code} - ${option.name}`;

// コードか名前で検索し、候補から1つ選ぶ欄
export function SearchSelect<T extends Option = Option>({
  endpoint, label, ariaLabel, placeholder, defaultOption, onSelect,
}: SearchSelectProps<T>) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const request = useRef<AbortController>(undefined);
  const [text, setText] = useState(defaultOption ? toLabel(defaultOption) : '');
  const [isOpen, setIsOpen] = useState(false);
  const [options, setOptions] = useState<T[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [message, setMessage] = useState('');

  useEffect(() => () => {
    clearTimeout(timer.current);
    request.current?.abort();
  }, []);

  function search(keyword: string, delay: number) {
    clearTimeout(timer.current);
    // 前の検索の結果が後から届いて、候補を上書きしないようにする
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setOptions([]);
    setMessage('検索中...');

    timer.current = setTimeout(async () => {
      try {
        const url = new URL(endpoint, window.location.origin);
        url.searchParams.set('q', keyword.trim());
        url.searchParams.set('limit', String(MAX_OPTIONS));
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(String(res.status));
        const { data, total } = await res.json() as { data: T[]; total: number };
        if (controller.signal.aborted) return;
        setOptions(data);
        setActiveIndex(0);
        if (total === 0) setMessage('該当するものがありません');
        else if (total > data.length) setMessage(`ほか${(total - data.length).toLocaleString('ja-JP')}件。続けて入力すると絞り込めます`);
        else setMessage('');
      } catch {
        if (!controller.signal.aborted) setMessage('検索できませんでした。もう一度入力してください');
      }
    }, delay);
  }

  function open() {
    if (isOpen) return;
    setIsOpen(true);
    // 選択済みのときは、ほかの候補も選べるようにすべての候補を出す
    search(inputRef.current?.validationMessage ? text : '', 0);
  }

  function handleChange(value: string) {
    setText(value);
    setIsOpen(true);
    onSelect('', null);
    // 文字を入力しただけで選んでいないと、明細が抜けたまま登録されてしまうため、送信を止める
    inputRef.current?.setCustomValidity(value.trim() ? NOT_SELECTED : '');
    search(value, SEARCH_DELAY_MS);
  }

  function select(option: T) {
    setText(toLabel(option));
    setIsOpen(false);
    inputRef.current?.setCustomValidity('');
    onSelect(option.id, option);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return; // 日本語の変換中の Enter や矢印キー
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) return open();
      if (options.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = (activeIndex + step + options.length) % options.length;
      setActiveIndex(next);
      document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && isOpen) {
      e.preventDefault(); // 候補を選ぶ Enter で、画面を送信しない
      if (options[activeIndex]) select(options[activeIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  }

  return (
    <div className="relative">
      <Input
        ref={inputRef}
        id={`${id}-input`}
        label={label}
        aria-label={label ? undefined : ariaLabel}
        role="combobox"
        aria-expanded={isOpen}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={isOpen && options[activeIndex] ? `${id}-${activeIndex}` : undefined}
        autoComplete="off"
        placeholder={placeholder ?? 'コードか名前で検索'}
        value={text}
        onFocus={open}
        onClick={open}
        onBlur={() => setIsOpen(false)}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      {isOpen && (
        // 候補を押したときに入力欄からフォーカスが外れて、選ぶ前に閉じるのを防ぐ
        <div
          onMouseDown={(e) => e.preventDefault()}
          className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-md border border-gray-300 bg-white shadow-lg"
        >
          <ul id={`${id}-list`} role="listbox" aria-label={ariaLabel}>
            {options.map((option, i) => (
              <li
                key={option.id}
                id={`${id}-${i}`}
                role="option"
                aria-selected={i === activeIndex}
                onMouseEnter={() => setActiveIndex(i)}
                onClick={() => select(option)}
                className={`cursor-pointer px-3 py-2 text-sm ${i === activeIndex ? 'bg-blue-50 text-blue-700' : 'text-gray-900'}`}
              >
                {toLabel(option)}
              </li>
            ))}
          </ul>
          {message && <p role="status" className="px-3 py-2 text-xs text-gray-500">{message}</p>}
        </div>
      )}
    </div>
  );
}
