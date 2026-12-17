export type ValidationErrors = string[];

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function isValidPhoneNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed || /[A-Za-z]/.test(trimmed) || !/^\+?[\d\s().-]+$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15;
}

export function isValidHttpUrl(value: string) {
  try {
    const parsed = new URL(value.trim());
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function isValidOtp(value: string, length = 6) {
  return new RegExp(`^\\d{${length}}$`).test(value.trim());
}

export function isValidSecretName(value: string) {
  return /^[A-Z_][A-Z0-9_]*$/.test(value.trim());
}

export function isValidRoutineKey(value: string) {
  return /^[a-z][a-z0-9_-]{1,79}$/.test(value.trim());
}

export function isValidHttpHeaderName(value: string) {
  return /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(value);
}

export function isValidJsonObject(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = JSON.parse(trimmed);
    return Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

export function hasDuplicateValues(values: string[]) {
  const normalized = values.map((value) => value.trim().toLowerCase()).filter(Boolean);
  return new Set(normalized).size !== normalized.length;
}

export function isValidCronExpression(value: string) {
  const fields = value.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  return validCronField(fields[0], 0, 59)
    && validCronField(fields[1], 0, 23)
    && validCronField(fields[2], 1, 31, [], true)
    && validCronField(fields[3], 1, 12, months)
    && validCronField(fields[4], 0, 7, weekdays, true);
}

function validCronField(field: string, min: number, max: number, names: string[] = [], allowQuestion = false) {
  const valueOf = (token: string) => {
    const upper = token.toUpperCase();
    const namedIndex = names.indexOf(upper);
    if (namedIndex >= 0) return min + namedIndex;
    if (!/^\d+$/.test(token)) return null;
    const value = Number(token);
    return value >= min && value <= max ? value : null;
  };

  return Boolean(field) && field.split(',').every((segment) => {
    const [base, step, extra] = segment.split('/');
    if (extra !== undefined || (step !== undefined && (!/^\d+$/.test(step) || Number(step) < 1 || Number(step) > max))) return false;
    if (base === '*' || (allowQuestion && base === '?')) return true;
    const range = base.split('-');
    if (range.length === 1) return valueOf(range[0]) !== null;
    if (range.length !== 2) return false;
    const start = valueOf(range[0]);
    const end = valueOf(range[1]);
    return start !== null && end !== null && start <= end;
  });
}

export function validDateTime(value: string) {
  return Boolean(value.trim()) && !Number.isNaN(new Date(value).getTime());
}
