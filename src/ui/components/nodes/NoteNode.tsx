import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import mermaid from 'mermaid';
import { FileText } from 'lucide-react';
import type { NoteNodeData, ThemeId } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { NodeShell } from './NodeShell';

export interface NoteNodeProps {
  readonly node: NoteNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent) => void;
  readonly onEndConnect: (toNodeId: string) => void;
}

type NoteSegment =
  | { readonly kind: 'markdown'; readonly content: string }
  | { readonly kind: 'mermaid'; readonly code: string };

let mermaidSeq = 0;

function sanitizeHtmlSnippet(html: string): string {
  return html
    .replace(/<\s*(script|iframe|object|embed|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|iframe|object|embed)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript\s*:/gi, '');
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function splitMermaidSegments(content: string): NoteSegment[] {
  const segments: NoteSegment[] = [];
  const regex = /```mermaid\s*\r?\n([\s\S]*?)```/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null = regex.exec(content);

  while (match !== null) {
    if (match.index > lastIdx) {
      segments.push({ kind: 'markdown', content: content.slice(lastIdx, match.index) });
    }
    segments.push({ kind: 'mermaid', code: match[1].trim() });
    lastIdx = match.index + match[0].length;
    match = regex.exec(content);
  }

  if (lastIdx < content.length) {
    segments.push({ kind: 'markdown', content: content.slice(lastIdx) });
  }
  return segments;
}

function looksLikeHtmlBlock(line: string): boolean {
  return /^<\/?(?:div|table|thead|tbody|tr|th|td|p|span|details|summary|section|article|blockquote|hr|br|img|svg|figure|figcaption|ul|ol|li|pre|h[1-6]|mark|kbd|sup|sub|small|b|i|u|strong|em)\b/i.test(
    line.trim(),
  );
}

function renderInlineMarkdownWithHtml(line: string): string {
  const tokens: string[] = [];
  const placeholder = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000TOK${idx}\u0000`;
  };

  // Protect inline code
  let working = line.replace(/`([^`]+)`/g, (_m, code: string) =>
    placeholder(
      `<code style="font-family:var(--font-mono);font-size:0.9em;padding:1px 4px;border-radius:4px;background:var(--bg-pill);color:var(--text-primary)">${escapeHtml(code)}</code>`,
    ),
  );

  // Protect inline KaTeX math
  working = working.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_m, expr: string) => {
    try {
      const rendered = katex.renderToString(expr.trim(), {
        displayMode: false,
        throwOnError: false,
        strict: 'ignore',
      });
      return placeholder(rendered);
    } catch {
      return placeholder(escapeHtml(expr));
    }
  });

  // Protect safe inline HTML tags (e.g. <span>, <mark>, <kbd>, <sup>, <sub>, <b>, <br>, etc.)
  working = working.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, (tag) =>
    placeholder(sanitizeHtmlSnippet(tag)),
  );

  working = escapeHtml(working);
  working = working.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  working = working.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  return working.replace(/\u0000TOK(\d+)\u0000/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
}

function renderMarkdownWithKatexAndHtml(content: string): string {
  if (!content.trim()) {
    return '';
  }

  // Extract $$...$$ display math blocks first
  const blocks: string[] = [];
  const withPlaceholders = content.replace(/\$\$([\s\S]+?)\$\$/g, (_m, expr: string) => {
    const idx = blocks.length;
    try {
      blocks.push(
        `<div style="margin:6px 0;overflow-x:auto;text-align:center">${katex.renderToString(
          expr.trim(),
          { displayMode: true, throwOnError: false, strict: 'ignore' },
        )}</div>`,
      );
    } catch {
      blocks.push(`<pre>${escapeHtml(expr)}</pre>`);
    }
    return `\n__KATEX_BLOCK_${idx}__\n`;
  });

  const lines = withPlaceholders.split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  const closeList = (): void => {
    if (inList) {
      out.push('</ul>');
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const blockMatch = /^__KATEX_BLOCK_(\d+)__$/.exec(trimmed);
    if (blockMatch) {
      closeList();
      out.push(blocks[Number(blockMatch[1])] ?? '');
      continue;
    }

    if (trimmed.length === 0) {
      closeList();
      continue;
    }

    if (looksLikeHtmlBlock(trimmed)) {
      closeList();
      out.push(sanitizeHtmlSnippet(rawLine));
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      const fontSize = level === 1 ? '14.5px' : level === 2 ? '13.5px' : '12.5px';
      out.push(
        `<div style="font-weight:700;font-size:${fontSize};margin:6px 0 3px;color:var(--text-primary)">${renderInlineMarkdownWithHtml(
          headingMatch[2],
        )}</div>`,
      );
      continue;
    }

    const listMatch = /^[-*]\s+(.*)$/.exec(trimmed);
    if (listMatch) {
      if (!inList) {
        out.push('<ul style="margin:4px 0;padding-left:18px">');
        inList = true;
      }
      out.push(`<li style="margin:2px 0">${renderInlineMarkdownWithHtml(listMatch[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p style="margin:4px 0">${renderInlineMarkdownWithHtml(trimmed)}</p>`);
  }

  closeList();
  return out.join('');
}

function MermaidDiagram({ code, theme }: { readonly code: string; readonly theme: ThemeId }): React.JSX.Element {
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const renderDiagram = async (): Promise<void> => {
      try {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: theme === 'dark' ? 'dark' : 'neutral',
          fontFamily: 'Inter, -apple-system, sans-serif',
        });
        mermaidSeq += 1;
        const { svg: renderedSvg } = await mermaid.render(`pv-mmd-${mermaidSeq}`, code);
        if (!cancelled) {
          setSvg(renderedSvg);
          setError(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error de sintaxis Mermaid');
        }
      }
    };
    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [code, theme]);

  if (error) {
    return (
      <div
        style={{
          margin: '6px 0',
          padding: '6px 8px',
          borderRadius: 6,
          background: 'var(--danger-soft)',
          color: 'var(--danger)',
          fontFamily: 'var(--font-mono)',
          fontSize: 10.5,
        }}
      >
        Mermaid: {error}
      </div>
    );
  }

  return (
    <div
      style={{
        margin: '6px 0',
        padding: '6px',
        borderRadius: 8,
        background: 'var(--bg-subtle)',
        border: '1px solid var(--border-subtle)',
        overflowX: 'auto',
      }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function NoteNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: NoteNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const theme = useBoardStore((s) => s.doc.theme);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.content);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraft(node.content);
    }
  }, [node.content, editing]);

  useEffect(() => {
    if (editing && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [editing]);

  const segments = useMemo(() => splitMermaidSegments(node.content), [node.content]);

  const commitDraft = (): void => {
    setEditing(false);
    if (draft !== node.content) {
      updateNode(node.id, (n) => (n.type === 'note' ? { ...n, content: draft } : n));
    }
  };

  return (
    <NodeShell
      node={node}
      selected={selected}
      onStartConnect={onStartConnect}
      onEndConnect={onEndConnect}
      icon={<FileText size={13} />}
    >
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          padding: '10px 12px',
          fontSize: 12.5,
          lineHeight: 1.55,
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-sans)',
        }}
      >
        {editing ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea
              ref={textareaRef}
              value={draft}
              rows={Math.max(4, Math.min(14, draft.split(/\r?\n/).length + 1))}
              spellCheck={false}
              placeholder={'Soporta **Markdown**, <mark>HTML</mark>, $LaTeX$ y bloques ```mermaid'}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  commitDraft();
                }
              }}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                resize: 'vertical',
                fontFamily: 'var(--font-mono)',
                fontSize: 11.5,
                lineHeight: 1.5,
                padding: '7px 8px',
                borderRadius: 8,
                border: '1px solid var(--accent)',
                background: 'var(--bg-subtle)',
                color: 'var(--text-primary)',
                outline: 'none',
                userSelect: 'text',
              }}
            />
            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              Markdown · HTML · $LaTeX$ · ```mermaid — clic fuera o Esc para renderizar
            </span>
          </div>
        ) : (
          <div
            onClick={() => setEditing(true)}
            title="Clic para editar nota"
            style={{
              cursor: 'text',
              minHeight: 32,
              wordBreak: 'break-word',
            }}
          >
            {!node.content.trim() ? (
              <p style={{ margin: 0, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                Clic para escribir en Markdown, HTML, Mermaid o $LaTeX$…
              </p>
            ) : (
              segments.map((seg, idx) =>
                seg.kind === 'mermaid' ? (
                  <MermaidDiagram key={`mmd-${idx}`} code={seg.code} theme={theme} />
                ) : (
                  <div
                    key={`md-${idx}`}
                    dangerouslySetInnerHTML={{
                      __html: renderMarkdownWithKatexAndHtml(seg.content),
                    }}
                  />
                ),
              )
            )}
          </div>
        )}
      </div>
    </NodeShell>
  );
}
