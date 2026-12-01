import { createInterface } from 'node:readline/promises';

/**
 * Terminal prompts for operator scripts. `askHidden` never echoes what is typed (no
 * characters, no asterisks) and keeps the value only in memory; nothing is written to the
 * output except the question and a line break.
 */

export class PromptCancelled extends Error {
  name = 'PromptCancelled';
}

/** A visible answer (trimmed). */
export async function ask(question, { input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, output, terminal: Boolean(input.isTTY) });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

/**
 * A hidden answer, read in raw mode (Enter finishes, Backspace deletes, Ctrl+C / Ctrl+D
 * cancel). `input` must be a TTY.
 */
export function askHidden(question, { input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = (error) => {
      input.off('data', onData);
      input.setRawMode(false);
      input.pause();
      output.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    function onData(chunk) {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish();
        if (ch === '\u0003' || ch === '\u0004') return finish(new PromptCancelled('Cancelled'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
      return undefined;
    }
    output.write(question);
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.on('data', onData);
    input.resume();
  });
}
