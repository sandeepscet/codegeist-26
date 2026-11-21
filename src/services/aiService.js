import { chat } from '@forge/llm';

/**
 * Calls the Forge LLMs API with the given prompt text and returns the raw
 * text string from the first choice.
 *
 * @param {string} promptText
 * @returns {Promise<string>}
 */
export async function callAi(promptText) {
  const messages = [{ role: 'user', content: promptText }];
  const response = await chat({ model: 'claude', messages });
  return response.choices[0].message.content;
}
