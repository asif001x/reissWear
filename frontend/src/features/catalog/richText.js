const BULLET = /^\s*[-*•]\s+/;

/**
 * Turns plain text from the API into paragraphs and lists, without ever rendering HTML:
 * - a blank line starts a new paragraph (single line breaks are kept)
 * - lines starting with "- ", "* " or "• " become a bulleted list
 * - `**text**` is shown bold
 */
export function parseRichText(source = '') {
  const blocks = [];
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    const last = blocks.at(-1);
    if (!line.trim()) {
      blocks.push({ type: 'break' });
    } else if (BULLET.test(line)) {
      const item = line.replace(BULLET, '');
      if (last?.type === 'list') last.items.push(item);
      else blocks.push({ type: 'list', items: [item] });
    } else if (last?.type === 'paragraph') {
      last.lines.push(line);
    } else {
      blocks.push({ type: 'paragraph', lines: [line] });
    }
  }
  return blocks.filter((b) => b.type !== 'break');
}
