import type { ReactNode } from "react";

/**
 * Renders an assistant answer: paragraphs, "-"/"*"/"1." lists, **bold**,
 * *italic* and `code`, without injecting HTML. Models are asked for plain
 * text; this keeps any Markdown that slips through from showing as raw
 * asterisks.
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\*[^*\n]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**") || t.startsWith("__")) out.push(<strong key={`${key}-${i++}`} className="font-semibold">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={`${key}-${i++}`} className="rounded bg-[var(--surface-3)] px-1 text-[0.92em]">{t.slice(1, -1)}</code>);
    else out.push(<em key={`${key}-${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  // Stray markers (an unmatched "**") are noise, not content.
  return out.map((n) => (typeof n === "string" ? n.replace(/\*\*/g, "") : n));
}

type Block = { kind: "p"; text: string } | { kind: "ul" | "ol"; items: string[] } | { kind: "h"; text: string };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push({ kind: "p", text: para.join(" ") }); para = []; } };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const heading = line.match(/^#{1,6}\s+(.*)$/);
    if (!line) { flush(); continue; }
    if (heading) { flush(); out.push({ kind: "h", text: heading[1] }); continue; }
    if (bullet || numbered) {
      flush();
      const kind = bullet ? "ul" : "ol";
      const item = (bullet ?? numbered)![1];
      const prev = out[out.length - 1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else out.push({ kind, items: [item] });
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

export function RichText({ text }: { text: string }) {
  return (
    <>
      {blocks(text).map((b, i) => {
        if (b.kind === "h") return <p key={i} className="font-semibold">{inline(b.text, `h${i}`)}</p>;
        if (b.kind === "p") return <p key={i}>{inline(b.text, `p${i}`)}</p>;
        const List = b.kind === "ul" ? "ul" : "ol";
        return (
          <List key={i} className={b.kind === "ul" ? "list-disc space-y-1.5 pl-5 marker:text-[var(--accent)]" : "list-decimal space-y-1.5 pl-5"}>
            {b.items.map((it, j) => <li key={j}>{inline(it, `l${i}-${j}`)}</li>)}
          </List>
        );
      })}
    </>
  );
}
