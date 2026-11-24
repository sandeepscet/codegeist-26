import { toDisplayText } from '../frontend/components/prototypeRendererUtils.js';

describe('prototype renderer display values', () => {
  test('unwraps structured text values', () => {
    expect(toDisplayText({ text: 'Mockup title' })).toBe('Mockup title');
  });

  test('normalizes nested objects and arrays without returning React objects', () => {
    expect(toDisplayText([{ text: 'Summary' }, { text: { text: 'Details' } }])).toBe('Summary Details');
  });

  test('preserves ordinary strings and numbers', () => {
    expect(toDisplayText('Panel')).toBe('Panel');
    expect(toDisplayText(12)).toBe('12');
  });
});
