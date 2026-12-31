import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Image as ImageIcon, LoaderCircle, Lock, Mic, Sparkles, Square } from 'lucide-react';
import { useSettings } from '../google/settings';
import { hasFeature } from '../lib/plan';
import { errorMessage } from '../lib/format';
import type { BankAccount } from '../types';
import { parseEntry, type ParsedEntry } from '../utils/smartParser';
import { scanReceipt } from '../utils/scanReceipt';

// The speech API is not in TypeScript's DOM library.
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

const speechClass = () => {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

const SPEECH_ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access was blocked. Allow it in your browser settings.',
  'no-speech': 'Nothing was heard. Tap the mic and try again.',
  network: 'Voice recognition needs an internet connection.',
};

interface Props {
  accounts: BankAccount[];
  disabled: boolean;
  onFill: (entry: ParsedEntry) => void;
  onUpgrade: () => void;
}

export default function SmartEntry({ accounts, disabled, onFill, onUpgrade }: Props) {
  const settings = useSettings();
  const { members, plan } = settings;
  const ai = hasFeature(plan, 'gemini') ? settings : { ...settings, aiProvider: 'local' as const };
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState<'' | 'parse' | 'scan'>('');
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const recognition = useRef<Recognition | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  useEffect(() => () => recognition.current?.abort(), []);

  const fill = async (value: string) => {
    if (!value.trim()) return setMessage('Type or say what you spent first.');
    setBusy('parse');
    setMessage('');
    try {
      const { entry, warning } = await parseEntry(value, { members, accounts }, ai);
      onFill(entry);
      const found = entry.amount !== undefined ? 'Filled in below. Check it, then tap Save.' : 'No amount found. Fill in the rest below.';
      setMessage(warning ? `${warning} ${found}` : found);
    } finally {
      setBusy('');
    }
  };

  // The recognition callbacks outlive this render, so they call the latest `fill`.
  const latestFill = useRef(fill);
  latestFill.current = fill;

  const toggleMic = () => {
    if (!hasFeature(plan, 'voice')) return onUpgrade();
    if (listening) return recognition.current?.stop();
    const Speech = speechClass();
    if (!Speech) return setMessage('Voice entry is not supported in this browser. Type instead, or use your keyboard’s mic.');
    const session = new Speech();
    let heard = '';
    session.lang = 'en-IN';
    session.interimResults = true;
    session.onresult = (event) => {
      heard = Array.from(event.results, (r) => r[0].transcript).join(' ');
      setInput(heard);
    };
    session.onerror = (event) => setMessage(SPEECH_ERRORS[event.error] ?? 'Voice recognition failed. Type instead.');
    session.onend = () => {
      setListening(false);
      if (heard) latestFill.current(heard);
    };
    recognition.current = session;
    setMessage('');
    try {
      session.start();
      setListening(true);
    } catch {
      setMessage('Could not start the microphone.');
    }
  };

  const openPicker = (picker: HTMLInputElement | null) => {
    if (!hasFeature(plan, 'scan')) return onUpgrade();
    picker?.click();
  };

  const scan = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // So the same photo can be picked again.
    if (!file) return;
    setBusy('scan');
    setProgress(0);
    setMessage('');
    try {
      const { receipt, warning } = await scanReceipt(file, ai, setProgress);
      if (!receipt.amount && !receipt.particulars && !receipt.date) {
        return setMessage('Could not read this receipt. Try a sharper, well-lit photo.');
      }
      onFill({ type: 'Expense', ...receipt });
      const found = receipt.amount ? 'Receipt read. Check the details, then tap Save.' : 'Total not found. Enter the amount below.';
      setMessage(warning ? `${warning} ${found}` : found);
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy('');
    }
  };

  const locked = (feature: 'voice' | 'scan') => !hasFeature(plan, feature) && <Lock size={12} aria-label="Pro" />;
  const blocked = disabled || busy !== '';

  return (
    <section aria-label="Smart Entry" className="space-y-2 rounded-2xl border border-violet-200 bg-violet-50 p-3">
      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-violet-900">
        <Sparkles size={15} /> Smart Entry
      </h2>
      <div className="flex gap-2">
        <input
          className="field"
          aria-label="Describe the transaction"
          placeholder="e.g., Spent 450 on GPay for lunch yesterday"
          value={input}
          maxLength={300}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (!blocked) fill(input);
          }}
        />
        <button
          type="button"
          aria-label={listening ? 'Stop listening' : 'Voice entry'}
          aria-pressed={listening}
          disabled={blocked}
          onClick={toggleMic}
          className={`relative flex size-12 shrink-0 items-center justify-center rounded-xl border ${listening ? 'border-rose-600 bg-rose-600 text-white' : 'border-slate-300 bg-white text-slate-700'}`}
        >
          {listening && <span className="absolute inset-0 animate-ping rounded-xl bg-rose-500/50" />}
          {listening ? <Square size={18} /> : <Mic size={20} />}
          <span className="absolute top-1 right-1">{locked('voice')}</span>
        </button>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn-secondary flex-1 px-2 whitespace-nowrap" disabled={blocked} onClick={() => fill(input)}>
          {busy === 'parse' ? <LoaderCircle className="animate-spin" size={16} /> : <Sparkles size={16} />} Auto-Fill
        </button>
        <button type="button" className="btn-secondary flex-1 px-2 whitespace-nowrap" disabled={blocked} onClick={() => openPicker(camera.current)}>
          <Camera size={16} /> Scan Receipt {locked('scan')}
        </button>
        <button
          type="button"
          className="btn-secondary shrink-0"
          aria-label="Scan a saved image"
          disabled={blocked}
          onClick={() => openPicker(gallery.current)}
        >
          <ImageIcon size={16} />
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={scan} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={scan} />

      {busy === 'scan' && (
        <div role="status" className="space-y-1 text-sm text-violet-900">
          <p>Reading receipt...</p>
          <progress className="h-2 w-full" max={1} value={progress > 0 ? progress : undefined} />
        </div>
      )}
      {listening && <p className="text-sm font-semibold text-rose-700">Listening…</p>}
      {message && (
        <p role="status" className="text-sm text-violet-900">
          {message}
        </p>
      )}
    </section>
  );
}
