import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { LoaderCircle, Trash2 } from 'lucide-react';

/** Width of the revealed Delete button, in px */
const ACTION_WIDTH = 88;
/** Movement needed before a press counts as a drag, in px */
const SLOP = 8;

interface Props {
  /** Names the entry in the confirmation and for screen readers */
  label: string;
  open: boolean;
  confirming: boolean;
  deleting: boolean;
  /** A delete is running, possibly on another row */
  disabled: boolean;
  onOpen: () => void;
  onClose: () => void;
  onAskDelete: () => void;
  onDelete: () => void;
  children: ReactNode;
}

export default function SwipeRow(props: Props) {
  const { label, open, confirming, deleting, disabled, onOpen, onClose, onAskDelete, onDelete, children } = props;
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null);
  /** Position of the card while a finger or mouse is dragging it */
  const [drag, setDrag] = useState<number | null>(null);
  const resting = open ? -ACTION_WIDTH : 0;
  const offset = drag ?? resting;

  const positionAt = (dx: number) => Math.min(0, Math.max(-ACTION_WIDTH, resting + dx));

  const onPointerDown = (e: PointerEvent) => {
    if (disabled || !e.isPrimary || e.button !== 0 || (e.target as Element).closest('button')) return;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dragging: false };
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
    if (!g.dragging) {
      if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
      // Mostly vertical: the user is scrolling.
      if (Math.abs(dy) >= Math.abs(dx)) {
        gesture.current = null;
        return;
      }
      g.dragging = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDrag(positionAt(dx));
  };

  const onPointerUp = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    setDrag(null);
    if (!g.dragging) {
      // A tap closes this row, or whichever other row is open.
      onClose();
    } else if (positionAt(e.clientX - g.x) < -ACTION_WIDTH / 2) {
      onOpen();
    } else {
      onClose();
    }
  };

  const cancel = () => {
    gesture.current = null;
    setDrag(null);
  };

  if (confirming) {
    return (
      <li className="rounded-xl border border-red-300 bg-red-50 p-3">
        <p className="text-sm break-words text-red-900">
          Delete <span className="font-semibold">{label}</span>? This removes the row from your sheet.
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" autoFocus onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="h-11 rounded-xl bg-red-600 text-sm font-semibold text-white" onClick={onDelete}>
            Confirm delete
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className="group relative overflow-hidden rounded-xl" aria-busy={deleting}>
      {/* Invisible when closed, so no red shows around the card's corners. */}
      <button
        type="button"
        className={`absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-1 bg-red-600 text-xs font-semibold text-white transition-[visibility] duration-200 ${offset < 0 ? 'visible' : 'invisible'}`}
        style={{ width: ACTION_WIDTH }}
        onClick={onAskDelete}
      >
        <Trash2 size={20} />
        Delete
      </button>

      <div
        className={`relative flex touch-pan-y justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 select-none ${drag === null ? 'transition-transform duration-200 ease-out' : ''}`}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={cancel}
      >
        {children}
        {/* Shown on hover for mouse users; on touch screens it is there for screen readers only. */}
        <button
          type="button"
          aria-label={`Delete ${label}`}
          disabled={disabled}
          className="sr-only shrink-0 self-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 [@media(hover:hover)]:not-sr-only [@media(hover:hover)]:p-1.5 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100"
          onClick={onAskDelete}
        >
          <Trash2 size={16} />
        </button>
        {deleting && (
          <p className="absolute inset-0 flex items-center justify-center gap-2 rounded-xl bg-white/90 text-sm font-semibold text-red-700">
            <LoaderCircle className="animate-spin" size={18} /> Deleting…
          </p>
        )}
      </div>
    </li>
  );
}
