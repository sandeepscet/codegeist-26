import { chat } from '../__mocks__/@forge/llm.js';
import { callAi } from '../services/aiService.js';

describe('callAi response content normalization', () => {
  beforeEach(() => {
    chat.mockReset();
  });

  test('returns text content unchanged', async () => {
    chat.mockResolvedValue({ choices: [{ message: { content: '{"summary":"Ready"}' } }] });

    await expect(callAi('prompt')).resolves.toBe('{"summary":"Ready"}');
  });

  test('removes a Markdown JSON code fence from text content', async () => {
    chat.mockResolvedValue({
      choices: [{ message: { content: '```json\n{"summary":"Ready"}\n```' } }]
    });

    await expect(callAi('prompt')).resolves.toBe('{"summary":"Ready"}');
  });

  test('removes a Markdown fence preceded by whitespace', async () => {
    chat.mockResolvedValue({
      choices: [{ message: { content: '\n  ```json\n{"summary":"Ready"}\n  ```\n' } }]
    });

    await expect(callAi('prompt')).resolves.toBe('{"summary":"Ready"}');
  });

  test('joins Forge text content parts', async () => {
    chat.mockResolvedValue({
      choices: [{ message: { content: [{ type: 'text', text: '{"summary":' }, { type: 'text', text: '"Ready"}' }] } }]
    });

    await expect(callAi('prompt')).resolves.toBe('{"summary":"Ready"}');
  });

  test('serializes structured object content as JSON', async () => {
    chat.mockResolvedValue({
      choices: [{ message: { content: { summary: 'Ready', goals: [] } } }]
    });

    await expect(callAi('prompt')).resolves.toBe('{"summary":"Ready","goals":[]}');
  });
});
