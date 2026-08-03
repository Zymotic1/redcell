import { Fragment, type ReactNode } from 'react';

/**
 * Tiny markdown renderer for the NIST evidence blocks the report engine emits — handles
 * headings, bold, inline code, fenced code blocks, numbered/bulleted lists, and
 * blockquotes. Deliberately minimal (no external dep, no HTML injection).
 */
export function MiniMarkdown({ text }: { text: string }) {
  const lines = (text ?? '').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    // Fenced code block
    if (line.trim().startsWith('```')) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) buf.push(lines[i++]!);
      i++; // closing fence
      out.push(
        <pre key={key++} className="rc-md-pre">
          {buf.join('\n')}
        </pre>,
      );
      continue;
    }
    // Heading
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      out.push(
        <div key={key++} className="rc-md-h" style={{ fontSize: 14.5 }}>
          {inline(h[2]!)}
        </div>,
      );
      i++;
      continue;
    }
    // Blockquote (evidence-gap note)
    if (line.startsWith('>')) {
      const buf: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) buf.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push(
        <div key={key++} className="rc-md-quote">
          {inline(buf.join(' '))}
        </div>,
      );
      continue;
    }
    // List (numbered or bulleted)
    if (/^\s*(?:\d+[.)]|[-*])\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*(?:\d+[.)]|[-*])\s+/.test(lines[i]!)) {
        items.push(lines[i++]!.replace(/^\s*(?:\d+[.)]|[-*])\s+/, ''));
      }
      out.push(
        <ol key={key++} className="rc-md-ol">
          {items.map((it, n) => (
            <li key={n}>{inline(it)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    if (line.trim() === '') {
      i++;
      continue;
    }
    out.push(
      <p key={key++} className="rc-md-p">
        {inline(line)}
      </p>,
    );
    i++;
  }
  return <div className="rc-md">{out}</div>;
}

/** Inline formatting: **bold** and `code`. */
function inline(text: string): ReactNode {
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(<Fragment key={key++}>{text.slice(last, m.index)}</Fragment>);
    const tok = m[0];
    if (tok.startsWith('**')) parts.push(<b key={key++}>{tok.slice(2, -2)}</b>);
    else parts.push(<code key={key++} className="rc-md-code">{tok.slice(1, -1)}</code>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(<Fragment key={key++}>{text.slice(last)}</Fragment>);
  return parts;
}
