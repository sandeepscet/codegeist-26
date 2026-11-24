import { chat } from '@forge/llm';

const FORGE_LLM_MODEL = 'claude-sonnet-4-5-20250929';

function responseContentToText(content) {
  let text;
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content.map((part) => typeof part === 'string' ? part : part?.text || '').join('');
  } else if (content && typeof content === 'object') {
    text = typeof content.text === 'string' ? content.text : JSON.stringify(content);
  } else {
    throw new Error('Forge LLM response did not contain text content');
  }

  const trimmedText = text.trim();
  const fencedJson = trimmedText.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (fencedJson ? fencedJson[1] : trimmedText).trim();
}

/**
 * Calls the Forge LLMs API with the given prompt text and returns the first
 * choice's content as text, including structured JSON responses.
 *
 * @param {string} promptText
 * @returns {Promise<string>}
 */
export async function callAi(promptText) {
  const messages = [{ role: 'user', content: promptText }];
  const response = await chat({ model: FORGE_LLM_MODEL, messages });
  return responseContentToText(response?.choices?.[0]?.message?.content);
}
