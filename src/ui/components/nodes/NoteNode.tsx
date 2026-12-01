import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { FileText } from 'lucide-react';
import type { NoteNodeData } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { NodeShell } from './NodeShell';

export interface NoteNodeProps {
  readonly node: NoteNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent) => void;
  readonly onEndConnect: (toNodeId: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineMarkdown(line: string): string {
  // Protect inline code and inline math before escaping/formatting
  const tokens: string[] = [];
  const placeholder = (html: string): string => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000TOK${idx}\u0000`;
  };

  let working = line.replace(/`([^`]+)`/g, (_m, code: string) =>
    placeholder(
      `<code style="font-family:var(--font-mono);font-size:0.9em;padding:1px 4px;border-radius:4px;background:var(--bg-pill);color:var(--text-primary)">${escapeHtml(code)}</code>`,
    ),
  );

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

  working = escapeHtml(working);
  working = working.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  working = working.replace(/\*([^*]+)\*/g, '<em>$1</em>');

  return working.replace(/\u0000TOK(\d+)\u0000/g, (_m, idxStr: string) => tokens[Number(idxStr)] ?? '');
}

function renderMarkdownWithKatex(content: string): string {
  if (!content.trim()) {
    return '<p style="margin:0;color:var(--text-muted);font-style:italic">Clic para escribir nota en Markdown + LaTeX…</p>';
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

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      closeList();
      const level = headingMatch[1].length;
      const fontSize = level === 1 ? '14.5px' : level === 2 ? '13.5px' : '12.5px';
      out.push(
        `<div style="font-weight:700;font-size:${fontSize};margin:6px 0 3px;color:var(--text-primary)">${renderInlineMarkdown(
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
      out.push(`<li style="margin:2px 0">${renderInlineMarkdown(listMatch[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p style="margin:4px 0">${renderInlineMarkdown(trimmed)}</p>`);
  }

  closeList();
  return out.join('');
}

export function NoteNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: NoteNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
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

  const renderedHtml = useMemo(() => renderMarkdownWithKatex(node.content), [node.content]);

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
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
        }}
      >
        {editing ? (
          <textarea
            ref={textareaRef}
            value={draft}
            rows={Math.max(4, draft.split(/\r?\n/).length + 1)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setDraft(node.content);
                setEditing(false);
              }
            }}
            placeholder="Markdown y fórmulas con $x^2$ o $$\\int_0^1 f(x)\\,dx$$"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              resize: 'vertical',
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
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
        ) : (
          <div
            onClick={() => setEditing(true)}
            title="Clic para editar Markdown / LaTeX"
            style={{
              fontSize: 12.5,
              lineHeight: 1.55,
              color: 'var(--text-primary)',
              cursor: 'text',
              minHeight: 36,
              wordBreak: 'break-word',
            }}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        )}
      </div>
    </NodeShell>
  );
}
