import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Code2, Copy, Maximize2, WrapText, X } from 'lucide-react';
import {
  parseRichVisualSpec,
  RICH_BLOCK_LANGUAGES,
  RichVisualBlock,
} from './RichVisualBlocks';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim().toLowerCase();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('#')
  );
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const [wrapped, setWrapped] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const label = language || 'Plain text';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const renderHeaderActions = (isModal = false) => (
    <div className="ml-auto flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={() => setWrapped((prev) => !prev)}
        aria-label={wrapped ? 'Disable line wrap' : 'Enable line wrap'}
        title={wrapped ? 'Disable wrap' : 'Wrap lines'}
        className={`rounded-md p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
          wrapped
            ? 'bg-neutral-200/80 text-neutral-900 dark:bg-neutral-800 dark:text-white'
            : 'text-neutral-500 hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white'
        }`}
      >
        <WrapText className="h-3.5 w-3.5" />
      </button>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copy ${label} snippet`}
        title="Copy"
        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-white"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
        ) : (
          <Copy className="h-3.5 w-3.5" />
        )}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      {!isModal ? (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="Expand code block"
          title="Expand"
          className="rounded-md p-1.5 text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(false)}
          aria-label="Close expanded code block"
          title="Close"
          className="rounded-md p-1.5 text-neutral-500 transition-colors hover:bg-neutral-200/70 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );

  return (
    <>
      <div className="my-4 overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-[#171717]">
        <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-neutral-200 px-3.5 py-2 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono">
            <Code2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
            <span className="truncate">{label}</span>
          </span>
          {renderHeaderActions(false)}
        </div>
        <pre
          className={`max-h-[420px] overflow-auto p-3.5 text-[13px] leading-relaxed text-neutral-800 dark:text-neutral-200 ${
            wrapped ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
          }`}
        >
          <code>{code}</code>
        </pre>
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Expanded ${label} snippet`}
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px] sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#171717]"
          >
            <div className="flex h-12 shrink-0 flex-nowrap items-center justify-between gap-2 border-b border-neutral-200 px-4 text-xs text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
              <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono">
                <Code2 className="h-3.5 w-3.5 shrink-0 opacity-70" />
                <span className="truncate">{label}</span>
              </span>
              {renderHeaderActions(true)}
            </div>
            <pre
              className={`flex-1 overflow-auto p-5 text-[13px] leading-relaxed text-neutral-800 dark:text-neutral-200 ${
                wrapped ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'
              }`}
            >
              <code>{code}</code>
            </pre>
          </div>
        </div>
      )}
    </>
  );
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
  return (
    <div className={`luma-prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a({ href, children }) {
            if (!isSafeHref(href)) {
              return <span className="underline">{children}</span>;
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-800 hover:text-teal-900 dark:text-teal-300 dark:hover:text-teal-200"
              >
                {children}
              </a>
            );
          },
          table({ children }) {
            return (
              <div className="my-4 overflow-x-auto rounded-xl border border-neutral-200/80 dark:border-neutral-800">
                <table className="!my-0 w-full border-collapse text-sm tabular-nums">
                  {children}
                </table>
              </div>
            );
          },
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className: codeClassName, children }) {
            const rawText = String(children).replace(/\n$/, '');
            const match = /language-([\w-]+)/.exec(codeClassName || '');
            const language = match ? match[1].toLowerCase() : '';
            const isBlock = Boolean(match) || rawText.includes('\n');

            if (isBlock && RICH_BLOCK_LANGUAGES.has(language)) {
              const parsed = parseRichVisualSpec(language, rawText);
              if (parsed.status === 'ok') {
                return <RichVisualBlock spec={parsed.spec} />;
              }
              if (parsed.status === 'pending') {
                return (
                  <div className="my-4 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-[#191919]">
                    <div className="h-3.5 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="mt-3 space-y-2">
                      <div className="h-3 w-full animate-pulse rounded bg-neutral-200/70 dark:bg-neutral-800/80" />
                      <div className="h-3 w-4/5 animate-pulse rounded bg-neutral-200/60 dark:bg-neutral-800/60" />
                    </div>
                  </div>
                );
              }
            }

            if (isBlock) {
              return <CodeBlock language={language} code={rawText} />;
            }

            return (
              <code className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[0.86em] text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
