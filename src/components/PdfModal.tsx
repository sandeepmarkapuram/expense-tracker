import { useEffect } from 'react';
import { Download, ExternalLink, X } from 'lucide-react';

interface Props {
  url: string;
  fileName: string;
  onClose: () => void;
}

export default function PdfModal({ url, fileName, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return (
    <div role="dialog" aria-modal="true" aria-label="PDF preview" className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
        <h2 className="font-semibold">PDF preview</h2>
        <button type="button" aria-label="Close" className="p-2" onClick={onClose}>
          <X size={22} />
        </button>
      </div>
      <iframe title="PDF preview" src={url} className="w-full flex-1 bg-slate-100" />
      {/* Some mobile browsers cannot draw PDFs inside a frame. */}
      <div className="grid grid-cols-2 gap-2 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <a className="btn-secondary" href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={16} /> Open
        </a>
        <a className="btn-secondary" href={url} download={fileName}>
          <Download size={16} /> Download
        </a>
      </div>
    </div>
  );
}
