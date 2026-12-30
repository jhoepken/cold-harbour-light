/** A sendable unit: a single character or a prosign such as `AR`. */
export type Token = string;
export type Element = '.' | '-';

export const MORSE_MAP: Readonly<Record<Token, string>> = {
  A: '.-',
  B: '-...',
  C: '-.-.',
  D: '-..',
  E: '.',
  F: '..-.',
  G: '--.',
  H: '....',
  I: '..',
  J: '.---',
  K: '-.-',
  L: '.-..',
  M: '--',
  N: '-.',
  O: '---',
  P: '.--.',
  Q: '--.-',
  R: '.-.',
  S: '...',
  T: '-',
  U: '..-',
  V: '...-',
  W: '.--',
  X: '-..-',
  Y: '-.--',
  Z: '--..',
  '0': '-----',
  '1': '.----',
  '2': '..---',
  '3': '...--',
  '4': '....-',
  '5': '.....',
  '6': '-....',
  '7': '--...',
  '8': '---..',
  '9': '----.',
  '.': '.-.-.-',
  '/': '-..-.',
  '=': '-...-',
  '?': '..--..',
  AR: '.-.-.',
  SK: '...-.-',
};

export const PROSIGNS: readonly Token[] = ['AR', 'SK'];

export const REVERSE_MORSE: Readonly<Record<string, Token>> = Object.fromEntries(
  Object.entries(MORSE_MAP).map(([token, code]) => [code, token]),
);

export function encode(token: Token): string | undefined {
  return MORSE_MAP[token];
}

export function decode(code: string): Token | undefined {
  return REVERSE_MORSE[code];
}

/** Keyboard characters accepted as shortcuts for prosigns in receive mode. */
export const PROSIGN_KEY_ALIASES: Readonly<Record<string, Token>> = { '+': 'AR', '*': 'SK' };

export function keyToToken(key: string): Token | undefined {
  const k = key.toUpperCase();
  if (PROSIGN_KEY_ALIASES[k]) return PROSIGN_KEY_ALIASES[k];
  if (k.length === 1 && MORSE_MAP[k]) return k;
  return undefined;
}
