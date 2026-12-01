import { Fragment } from 'react';
import { parseRichText } from '../richText.js';

/** `**bold**` inside a line → <strong>; everything else stays text (never HTML). */
function Inline({ text }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold text-stone-900">
        {part}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export default function RichText({ text, className }) {
  return (
    <div className={className}>
      {parseRichText(text).map((block, i) =>
        block.type === 'list' ? (
          <ul key={i} className="my-4 list-[circle] space-y-3 pl-6 marker:text-stone-500">
            {block.items.map((item, j) => (
              <li key={j} className="pl-1">
                <Inline text={item} />
              </li>
            ))}
          </ul>
        ) : (
          <p key={i} className="my-4 whitespace-pre-line first:mt-0">
            <Inline text={block.lines.join('\n')} />
          </p>
        ),
      )}
    </div>
  );
}
