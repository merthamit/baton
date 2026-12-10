import { useEffect, useId, useMemo, useState } from 'react';
import { useT } from '../i18n/LanguageProvider';
import type { GlossaryEntry } from './studyClient';

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A pattern for every term, longest first, with a capital or small first letter by the language's own rules (i/İ), and
 * any suffix that follows ("enfeksiyonunun"). A term never starts inside another word.
 */
function patternOf(glossary: GlossaryEntry[], lang: string): RegExp | null {
  if (glossary.length === 0) {
    return null;
  }
  const forms = glossary
    .flatMap(({ term }) => [term, term.charAt(0).toLocaleUpperCase(lang) + term.slice(1), term.charAt(0).toLocaleLowerCase(lang) + term.slice(1)])
    .sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...new Set(forms)].map(escaped).join('|')})\\p{L}*`, 'gu');
}

/** Text whose glossary terms can be pressed; the explanation opens under the text, one at a time. */
export function Explained({ text, glossary }: { text: string; glossary: GlossaryEntry[] }) {
  const { lang } = useT();
  const noteId = useId();
  const [open, setOpen] = useState<number | null>(null);

  const parts = useMemo(() => {
    const pattern = patternOf(glossary, lang);
    const out: { text: string; entry: GlossaryEntry | null }[] = [];
    let from = 0;
    for (const match of pattern ? text.matchAll(pattern) : []) {
      const found = match[0].toLocaleLowerCase(lang);
      const entry = glossary
        .filter((g) => found.startsWith(g.term.toLocaleLowerCase(lang)))
        .sort((a, b) => b.term.length - a.term.length)[0];
      if (!entry) {
        continue;
      }
      out.push({ text: text.slice(from, match.index), entry: null }, { text: match[0], entry });
      from = match.index + match[0].length;
    }
    out.push({ text: text.slice(from), entry: null });
    return out;
  }, [text, glossary, lang]);

  useEffect(() => {
    if (open === null) {
      return undefined;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(null);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const shown = open === null ? null : (parts[open]?.entry ?? null);
  return (
    <>
      <span>
        {parts.map((part, i) =>
          part.entry ? (
            <button
              key={i}
              type="button"
              className="term"
              aria-expanded={open === i}
              aria-controls={open === i ? noteId : undefined}
              onClick={() => setOpen(open === i ? null : i)}
            >
              {part.text}
            </button>
          ) : (
            part.text
          ),
        )}
      </span>
      <span id={noteId} role="status" className="term-note" hidden={!shown}>
        {shown && (
          <>
            <strong>{shown.term}</strong> <span>{shown.text}</span>
          </>
        )}
      </span>
    </>
  );
}
