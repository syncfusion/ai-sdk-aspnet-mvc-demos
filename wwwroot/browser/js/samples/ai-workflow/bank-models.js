/** Text and number helpers of the banking app pages (the rules themselves stay on the server, in `Bank`). */
export const STATUS_TEXT = {
  ready: 'Ready',
  blocked: 'Blocked',
  bankUnavailable: 'Bank unavailable',
  accountClosed: 'Account closed',
  verificationRequired: 'Verification required'
};

/** `**** 7740`: only the last four characters are ever shown. */
export const last4 = (accountNumber) => `**** ${accountNumber.slice(-4)}`;

export const stripSeparators = (value) => value.replace(/[\s\-()]/g, '');

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** `$1,234.50`, `-$5.00`, or `+$5.00` when `signed`. */
export function formatMoney(cents, signed = false) {
  const text = USD.format(Math.abs(cents) / 100);
  if (cents < 0) return `-${text}`;
  return signed ? `+${text}` : text;
}

/** Dollars from a form to cents. Null when the value has more than two decimals or is not a number. */
export function toCents(dollars) {
  const n = typeof dollars === 'string' ? Number(dollars) : dollars;
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  const cents = Math.round(n * 100);
  return Math.abs(cents - n * 100) < 1e-6 ? cents : null;
}
