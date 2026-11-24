export function toDisplayText(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(toDisplayText).filter(Boolean).join(' ');
  if (typeof value === 'object') {
    if ('text' in value) return toDisplayText(value.text);
    try {
      return JSON.stringify(value);
    } catch (_) {
      return '';
    }
  }
  return String(value);
}
