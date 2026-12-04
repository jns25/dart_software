const ONES = [
  'null',
  'eins',
  'zwei',
  'drei',
  'vier',
  'fünf',
  'sechs',
  'sieben',
  'acht',
  'neun',
  'zehn',
  'elf',
  'zwölf',
  'dreizehn',
  'vierzehn',
  'fünfzehn',
  'sechzehn',
  'siebzehn',
  'achtzehn',
  'neunzehn',
];

const TENS = [
  '',
  '',
  'zwanzig',
  'dreißig',
  'vierzig',
  'fünfzig',
  'sechzig',
  'siebzig',
  'achtzig',
  'neunzig',
];

/** 1–99 in compound position: "ein" instead of "eins" before "und". */
function below100(n: number): string {
  if (n < 20) return ONES[n] as string;
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  if (ones === 0) return TENS[tens] as string;
  const onesWord = ones === 1 ? 'ein' : (ONES[ones] as string);
  return `${onesWord}und${TENS[tens]}`;
}

/** 1–999. "hundert" without a leading "ein" when `bareHundred` is set (141 → hunderteinundvierzig). */
function below1000(n: number, bareHundred: boolean): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds === 0) return below100(rest);
  const head =
    hundreds === 1 ? (bareHundred ? 'hundert' : 'einhundert') : `${ONES[hundreds]}hundert`;
  return rest === 0 ? head : head + below100(rest);
}

/**
 * Spoken German form of an integer, for the announcer (written out in code so the TTS phonemizer
 * never has to guess): 141 → "hunderteinundvierzig", 32 → "zweiunddreißig", 1 → "eins".
 * Supports 0–999 999.
 */
export function zahlZuWort(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) {
    throw new RangeError(`zahlZuWort: ${n} liegt außerhalb von 0–999999`);
  }
  if (n === 0) return 'null';
  if (n < 1000) return below1000(n, true);
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const head = thousands === 1 ? 'eintausend' : `${below1000(thousands, false)}tausend`;
  return rest === 0 ? head : head + below1000(rest, false);
}
