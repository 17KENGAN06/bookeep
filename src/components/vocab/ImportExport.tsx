import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Copy, Download, FileUp, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/vocab/Modal';
import { Button } from '@/components/common/Button';
import type { VocabCard } from '@/types/vocab';
import {
  csvToRows,
  downloadFile,
  fileSlug,
  parseText,
  toCsv,
  toText,
  type ParsedRow,
  type RowSeparator,
  type TermSeparator,
} from '@/utils/vocabText';

function SeparatorPicker<T extends string>({
  label,
  value,
  options,
  onChange,
  custom,
  onCustom,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  custom: string;
  onCustom: (value: string) => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-xs font-bold tracking-[0.14em] text-muted uppercase">{label}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <div className="seg" role="radiogroup" aria-label={label}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={value === option.value}
              className="seg-item !px-3"
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        {value === 'custom' ? (
          <input
            className="field-control !min-h-10 !w-24"
            value={custom}
            onChange={(event) => onCustom(event.target.value)}
            aria-label={label}
            maxLength={10}
          />
        ) : null}
      </div>
    </fieldset>
  );
}

function useSeparators(initialTerm: TermSeparator = 'tab') {
  const { t } = useTranslation();
  const [term, setTerm] = useState<TermSeparator>(initialTerm);
  const [row, setRow] = useState<RowSeparator>('newline');
  const [customTerm, setCustomTerm] = useState('');
  const [customRow, setCustomRow] = useState('');
  const termOptions: Array<{ value: TermSeparator; label: string }> = [
    { value: 'tab', label: t('vocab.io.tab') },
    { value: 'comma', label: t('vocab.io.comma') },
    { value: 'semicolon', label: t('vocab.io.semicolon') },
    { value: 'dash', label: t('vocab.io.dash') },
    { value: 'custom', label: t('vocab.io.custom') },
  ];
  const rowOptions: Array<{ value: RowSeparator; label: string }> = [
    { value: 'newline', label: t('vocab.io.newline') },
    { value: 'semicolon', label: t('vocab.io.semicolon') },
    { value: 'custom', label: t('vocab.io.custom') },
  ];
  const pickers: ReactNode = (
    <div className="grid gap-4 sm:grid-cols-2">
      <SeparatorPicker
        label={t('vocab.io.betweenTerm')}
        value={term}
        options={termOptions}
        onChange={setTerm}
        custom={customTerm}
        onCustom={setCustomTerm}
      />
      <SeparatorPicker
        label={t('vocab.io.betweenCards')}
        value={row}
        options={rowOptions}
        onChange={setRow}
        custom={customRow}
        onCustom={setCustomRow}
      />
    </div>
  );
  return { options: { term, row, customTerm, customRow }, setTerm, pickers };
}

function Preview({ rows }: { rows: ParsedRow[] }) {
  const { t } = useTranslation();
  if (!rows.length) return <p className="text-sm text-faint">{t('vocab.io.previewEmpty')}</p>;
  return (
    <div>
      <p className="mb-2 text-xs font-bold tracking-[0.14em] text-muted uppercase">
        {t('vocab.io.preview', { count: rows.length })}
      </p>
      <ul className="max-h-52 divide-y divide-line overflow-y-auto rounded-card border border-line bg-surface-2" data-lenis-prevent>
        {rows.slice(0, 50).map((row, i) => (
          <li key={i} className="grid grid-cols-2 gap-3 px-3.5 py-2 text-sm">
            <span className="truncate font-semibold text-ink" lang="en">
              {row.term}
            </span>
            <span className="truncate text-muted">{row.definition || '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Paste text (as exported from a flashcard site or a spreadsheet) or open a CSV file. */
export function ImportDialog({
  onClose,
  onImport,
  askTitle = false,
}: {
  onClose: () => void;
  onImport: (rows: ParsedRow[], title: string) => Promise<void>;
  /** Importing from the overview creates a new set: ask for its name. */
  askTitle?: boolean;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [fileRows, setFileRows] = useState<ParsedRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const touched = useRef(false);
  const { options, setTerm, pickers } = useSeparators();
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => fileRows ?? parseText(text, options), [fileRows, text, options]);

  const onText = (value: string) => {
    setText(value);
    setFileRows(null);
    // Pasted from a spreadsheet: columns are tab-separated. Otherwise guess comma.
    if (!touched.current && value.trim()) {
      if (value.includes('\t')) setTerm('tab');
      else if (/^[^,\n]+,[^\n]+$/m.test(value)) setTerm('comma');
      else if (/^[^\n]+ - [^\n]+$/m.test(value)) setTerm('dash');
    }
  };

  const onFile = async (file: File) => {
    const content = await file.text();
    setFileName(file.name);
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, ''));
    if (/\.csv$/i.test(file.name)) {
      setFileRows(csvToRows(content));
      setText('');
    } else {
      setFileRows(null);
      onText(content);
    }
  };

  const submit = async () => {
    if (!rows.length) return;
    setBusy(true);
    setError(false);
    try {
      await onImport(rows, title.trim() || t('vocab.io.importedSet'));
      onClose();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={t('vocab.io.importTitle')} onClose={onClose} wide>
      <div className="space-y-4">
        {askTitle ? (
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-ink">{t('vocab.set.name')}</span>
            <input
              className="field-control"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('vocab.set.namePlaceholder')}
              maxLength={120}
            />
          </label>
        ) : null}
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-ink">{t('vocab.io.pasteLabel')}</span>
          <textarea
            className="field-control min-h-40 !py-3 font-mono text-sm leading-relaxed"
            value={fileRows ? '' : text}
            onChange={(event) => onText(event.target.value)}
            placeholder={t('vocab.io.pastePlaceholder')}
            spellCheck={false}
            data-lenis-prevent
          />
        </label>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
            <FileUp className="h-4 w-4" aria-hidden />
            {t('vocab.io.openFile')}
          </button>
          <span className="text-faint">{fileName || t('vocab.io.fileHint')}</span>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void onFile(file);
              event.target.value = '';
            }}
          />
        </div>
        {!fileRows ? <div onClickCapture={() => (touched.current = true)}>{pickers}</div> : null}
        <Preview rows={rows} />
        {error ? <p className="text-sm text-danger">{t('vocab.errors.save')}</p> : null}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('vocab.cancel')}
          </button>
          <Button onClick={() => void submit()} disabled={!rows.length} isLoading={busy}>
            <Upload className="h-4 w-4" aria-hidden />
            {t('vocab.io.importCount', { count: rows.length })}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** The set as text to paste elsewhere, or as a CSV / text file. */
export function ExportDialog({ onClose, cards, title }: { onClose: () => void; cards: VocabCard[]; title: string }) {
  const { t } = useTranslation();
  const { options, pickers } = useSeparators();
  const [copied, setCopied] = useState(false);
  const rows = cards.map((card) => ({ term: card.term, definition: card.definition || card.explanation }));
  const text = useMemo(() => toText(rows, options), [rows, options]);
  const name = fileSlug(title);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked: the text is selectable in the box.
    }
  };

  return (
    <Modal title={t('vocab.io.exportTitle')} onClose={onClose} wide>
      <div className="space-y-4">
        {pickers}
        <textarea
          className="field-control min-h-48 !py-3 font-mono text-sm leading-relaxed"
          value={text}
          readOnly
          onFocus={(event) => event.target.select()}
          aria-label={t('vocab.io.exportTitle')}
          data-lenis-prevent
        />
        <p className="text-sm text-muted">{t('vocab.io.exportHint')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => downloadFile(`${name}.txt`, text, 'text/plain;charset=utf-8')}
          >
            <Download className="h-4 w-4" aria-hidden />
            .txt
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() =>
              downloadFile(
                `${name}.csv`,
                toCsv(cards.map((card) => ({ term: card.term, definition: card.definition, explanation: card.explanation, context: card.context }))),
                'text/csv;charset=utf-8',
              )
            }
          >
            <Download className="h-4 w-4" aria-hidden />
            CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void copy()}>
            <Copy className="h-4 w-4" aria-hidden />
            {copied ? t('vocab.io.copied') : t('vocab.io.copy')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
