import { useMemo, useState } from 'react';
import { Check, Copy, Download, WrapText } from 'lucide-react';
import { copyToClipboard, formatBytes } from '../utils/format';

interface CodeViewerProps {
  content: string;
  fileName: string;
  languageLabel?: string | null;
  sizeBytes?: number;
  downloadUrl?: string;
  onDownload?: () => void;
  maxHeightClass?: string;
}

export function CodeViewer({
  content,
  fileName,
  languageLabel,
  sizeBytes,
  downloadUrl,
  onDownload,
  maxHeightClass = 'max-h-[540px]',
}: CodeViewerProps) {
  const [copied, setCopied] = useState(false);
  const [wrapLines, setWrapLines] = useState(false);

  const lines = useMemo(() => content.split(/\r?\n/), [content]);

  const handleCopy = async () => {
    const ok = await copyToClipboard(content);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
          <span className="truncate font-mono font-semibold text-slate-900">{fileName}</span>
          {languageLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span>{languageLabel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            {lines.length} {lines.length === 1 ? 'line' : 'lines'}
          </span>
          {typeof sizeBytes === 'number' && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatBytes(sizeBytes)}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setWrapLines((w) => !w)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              wrapLines
                ? 'border-blue-600 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
            title="Toggle line wrapping"
          >
            <WrapText className="h-3.5 w-3.5" />
            Wrap
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                Copied Code
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Code
              </>
            )}
          </button>

          {downloadUrl && (
            <a
              href={downloadUrl}
              download={fileName}
              onClick={onDownload}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </a>
          )}
        </div>
      </div>

      {/* Code viewport with non-selectable line number gutter */}
      <div className={`${maxHeightClass} overflow-auto bg-slate-950 text-slate-100`}>
        <div className="flex min-w-full font-mono text-xs leading-6">
          {/* Line number gutter (non-selectable so manual drag-copy stays clean) */}
          <div
            aria-hidden="true"
            className="select-none border-r border-slate-800 bg-slate-900/60 py-3.5 pr-3 pl-4 text-right tabular-nums text-slate-500"
          >
            {lines.map((_, idx) => (
              <div key={idx}>{idx + 1}</div>
            ))}
          </div>

          {/* Code lines */}
          <pre
            className={`flex-1 py-3.5 px-4 text-slate-100 ${
              wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
            }`}
          >
            <code>{content}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
