import Ajv from 'ajv';

const ajv = new Ajv({ allErrors: true });

// ---------------------------------------------------------------------------
// Requirement schema
// ---------------------------------------------------------------------------

const requirementSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'goals', 'userStories', 'acceptanceCriteria', 'assumptions', 'constraints'],
  properties: {
    summary: { type: 'string' },
    goals: { type: 'array', items: { type: 'string' } },
    userStories: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['asA', 'iWant', 'soThat'],
        properties: {
          asA: { type: 'string' },
          iWant: { type: 'string' },
          soThat: { type: 'string' }
        }
      }
    },
    acceptanceCriteria: { type: 'array', items: { type: 'string' } },
    assumptions: { type: 'array', items: { type: 'string' } },
    constraints: { type: 'array', items: { type: 'string' } }
  }
};

const validateRequirementSchema = ajv.compile(requirementSchema);

/**
 * Parses `text` as JSON and validates it against the requirement schema.
 * Pure and deterministic — no I/O, no side effects.
 *
 * @param {string} text
 * @returns {{ valid: true, data: object } | { valid: false, errors: string[] }}
 */
export function validateRequirement(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e.message}`] };
  }

  const ok = validateRequirementSchema(parsed);
  if (!ok) {
    const errors = (validateRequirementSchema.errors || []).map(
      (err) => `${err.instancePath || '/'} ${err.message}`
    );
    return { valid: false, errors };
  }

  return { valid: true, data: parsed };
}

// ---------------------------------------------------------------------------
// Solution schema
// ---------------------------------------------------------------------------

const solutionSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['description', 'approach'],
  properties: {
    description: { type: 'string' },
    approach: { type: 'string' },
    keyFeatures: { type: 'array', items: { type: 'string' } },
    technicalConsiderations: { type: 'array', items: { type: 'string' } },
    recommendation: { type: 'string', enum: ['reuse', 'configure', 'extend', 'new'] }
  }
};

const validateSolutionSchema = ajv.compile(solutionSchema);

/**
 * Parses `text` as JSON and validates it against the solution schema.
 * Pure and deterministic — no I/O, no side effects.
 *
 * @param {string} text
 * @returns {{ valid: true, data: object } | { valid: false, errors: string[] }}
 */
export function validateSolution(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e.message}`] };
  }

  const ok = validateSolutionSchema(parsed);
  if (!ok) {
    const errors = (validateSolutionSchema.errors || []).map(
      (err) => `${err.instancePath || '/'} ${err.message}`
    );
    return { valid: false, errors };
  }

  return { valid: true, data: parsed };
}

// ---------------------------------------------------------------------------
// Prototype schema
// ---------------------------------------------------------------------------

const ALLOWED_PROTOTYPE_TYPES = new Set([
  'text', 'heading', 'stack', 'box', 'inline', 'button', 'select',
  'radioGroup', 'checkboxGroup', 'textField', 'textArea', 'image',
  'lozenge', 'tag', 'sectionMessage', 'table', 'chart'
]);

const FORBIDDEN_PROP_KEYS = new Set(['html', 'code', 'script', 'dangerouslySetInnerHTML']);

/**
 * Recursively validate a prototype node tree and enforce the security gate.
 * Returns an array of error strings (empty = valid).
 *
 * @param {any} node
 * @param {string} path
 * @returns {string[]}
 */
function validatePrototypeNode(node, path) {
  const errors = [];

  if (!node || typeof node !== 'object' || Array.isArray(node)) {
    errors.push(`${path}: must be an object`);
    return errors;
  }

  const { type, props, children } = node;

  // type must be a string and in the allowed set
  if (typeof type !== 'string') {
    errors.push(`${path}.type: must be a string`);
  } else if (!ALLOWED_PROTOTYPE_TYPES.has(type)) {
    errors.push(`${path}.type: "${type}" is not an allowed component type`);
  }

  // props must be an object (not array, not null) or absent
  if (props !== undefined && props !== null) {
    if (typeof props !== 'object' || Array.isArray(props)) {
      errors.push(`${path}.props: must be an object`);
    } else {
      // Security gate: forbidden prop keys
      for (const key of Object.keys(props)) {
        if (FORBIDDEN_PROP_KEYS.has(key)) {
          errors.push(`${path}.props.${key}: forbidden prop`);
        }
      }

      // image: url must be https://
      if (type === 'image') {
        const url = props.url;
        if (url !== undefined && (typeof url !== 'string' || !url.startsWith('https://'))) {
          errors.push(`${path}.props.url: image URL must start with https://`);
        }
      }
    }
  }

  // children must be array or absent
  if (children !== undefined) {
    if (!Array.isArray(children)) {
      errors.push(`${path}.children: must be an array`);
    } else {
      children.forEach((child, i) => {
        const childErrors = validatePrototypeNode(child, `${path}.children[${i}]`);
        errors.push(...childErrors);
      });
    }
  }

  return errors;
}

/**
 * Parses `text` as JSON (a root prototype node or `{ root: node }`) and
 * validates against the prototype schema recursively, enforcing the security
 * gate on every node. Pure and deterministic — no I/O, no side effects.
 *
 * @param {string} text
 * @returns {{ valid: true, data: object } | { valid: false, errors: string[] }}
 */
export function validatePrototype(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e.message}`] };
  }

  // Accept either a bare node or { root: node }
  const root = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && 'root' in parsed
    ? parsed.root
    : parsed;

  const errors = validatePrototypeNode(root, 'root');
  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, data: root };
}

// ---------------------------------------------------------------------------
// Mockup schema
// ---------------------------------------------------------------------------

/**
 * Validates a mockup tree. The mockup schema reuses the same constrained
 * node structure and security gate as the prototype schema (same allowed
 * component types, no code/HTML, HTTPS images only).
 *
 * Accepts either a bare node or { root: node } — same as validatePrototype.
 *
 * @param {string} text
 * @returns {{ valid: true, data: object } | { valid: false, errors: string[] }}
 */
export function validateMockup(text) {
  // Delegate to validatePrototype — the security gate and node shape are
  // identical for both prototype and mockup trees (Req 8.4, 8.6).
  return validatePrototype(text);
}

// ---------------------------------------------------------------------------
// Handoff schema
// ---------------------------------------------------------------------------

const handoffSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['acceptanceCriteria', 'implementationNotes', 'openQuestions', 'risks'],
  properties: {
    acceptanceCriteria: { type: 'array', items: { type: 'string' } },
    implementationNotes: { type: 'string' },
    openQuestions: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } }
  }
};

const validateHandoffSchema = ajv.compile(handoffSchema);

/**
 * Parses `text` as JSON and validates it against the handoff schema.
 * Pure and deterministic — no I/O, no side effects.
 *
 * Handoff schema (Req 9.3):
 * { acceptanceCriteria: string[], implementationNotes: string, openQuestions: string[], risks: string[] }
 * additionalProperties: false, all fields required.
 *
 * @param {string} text
 * @returns {{ valid: true, data: object } | { valid: false, errors: string[] }}
 */
export function validateHandoff(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e.message}`] };
  }

  const ok = validateHandoffSchema(parsed);
  if (!ok) {
    const errors = (validateHandoffSchema.errors || []).map(
      (err) => `${err.instancePath || '/'} ${err.message}`
    );
    return { valid: false, errors };
  }

  return { valid: true, data: parsed };
}

// ---------------------------------------------------------------------------
// Recommendation schema
// ---------------------------------------------------------------------------

const recommendationSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['recommendation', 'rationale', 'evidenceKeys'],
  properties: {
    recommendation: { type: 'string', enum: ['reuse', 'configure', 'extend', 'new'] },
    rationale: { type: 'string' },
    evidenceKeys: { type: 'array', items: { type: 'string' } }
  }
};

const validateRecommendationSchema = ajv.compile(recommendationSchema);

/** Parses and validates a grounded product-context recommendation. */
export function validateRecommendation(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { valid: false, errors: [`Invalid JSON: ${e.message}`] };
  }

  const ok = validateRecommendationSchema(parsed);
  if (!ok) {
    return {
      valid: false,
      errors: (validateRecommendationSchema.errors || []).map(
        (err) => `${err.instancePath || '/'} ${err.message}`
      )
    };
  }
  return { valid: true, data: parsed };
}

// ---------------------------------------------------------------------------
// Dispatch helper
// ---------------------------------------------------------------------------

/**
 * Dispatches to the right validator by schema name.
 *
 * @param {string} text
 * @param {'requirement'|'solution'|'prototype'|'mockup'|'handoff'} schemaName
 * @returns {{ valid: boolean, data?: object, errors?: string[] }}
 */
export function validateWithSchema(text, schemaName) {
  switch (schemaName) {
    case 'requirement': return validateRequirement(text);
    case 'solution':    return validateSolution(text);
    case 'prototype':   return validatePrototype(text);
    case 'mockup':      return validateMockup(text);
    case 'recommendation': return validateRecommendation(text);
    case 'handoff':     return validateHandoff(text);
    default:
      return { valid: false, errors: [`Unknown schema name: ${schemaName}`] };
  }
}
