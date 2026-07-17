'use strict';

/**
 * ESLint rule enforcing the Wordfall product invariant "content is config, not
 * code": app code must never hardcode game content — category names or raw
 * content colors. All content flows through the ContentRepository payload and
 * the design-token palette instead.
 *
 * This rule is fully option-driven and hardcodes no content itself. Callers
 * supply the forbidden strings and the allowed hex-color palette (see
 * `createAppConfig` in `../eslint.cjs`, which is the actual enforcement point).
 *
 * Matching semantics (deliberately exact, not substring):
 *   - `forbiddenStrings`: a string Literal or expression-free TemplateLiteral
 *     is flagged when its full value case-insensitively equals one of the
 *     configured strings.
 *   - `allowedHexColors`: a string Literal/TemplateLiteral is flagged when its
 *     full value matches a #RGB/#RRGGBB/#RRGGBBAA hex-color pattern AND it is
 *     not case-insensitively present in the configured allowlist. A value that
 *     merely *contains* a hex-like fragment (e.g. inside a sentence, or with
 *     stray whitespace) is not an exact match and is left alone.
 */

const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * @param {string} value
 * @returns {boolean}
 */
function isHexColor(value) {
  return HEX_COLOR_PATTERN.test(value);
}

/**
 * @param {readonly string[]} list
 * @param {string} value
 * @returns {boolean}
 */
function includesCaseInsensitive(list, value) {
  const lowerValue = value.toLowerCase();
  return list.some((item) => item.toLowerCase() === lowerValue);
}

/** @type {import('eslint').Rule.RuleModule} */
module.exports = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow hardcoding game content (category names, content colors) in app code — content is config, not code.',
    },
    schema: [
      {
        type: 'object',
        properties: {
          forbiddenStrings: {
            type: 'array',
            items: { type: 'string' },
          },
          allowedHexColors: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      contentLiteral: 'Category names come from the ContentRepository payload, never client code',
      rawHexColor: 'Use design tokens; raw hex colors are forbidden in app code',
    },
  },

  create(context) {
    const options = context.options[0] || {};
    const forbiddenStrings = options.forbiddenStrings || [];
    const allowedHexColors = options.allowedHexColors || [];

    /**
     * @param {import('estree').Node} node
     * @param {string} value
     */
    function checkValue(node, value) {
      if (includesCaseInsensitive(forbiddenStrings, value)) {
        context.report({ node, messageId: 'contentLiteral' });
        return;
      }

      if (isHexColor(value) && !includesCaseInsensitive(allowedHexColors, value)) {
        context.report({ node, messageId: 'rawHexColor' });
      }
    }

    return {
      Literal(node) {
        if (typeof node.value === 'string') {
          checkValue(node, node.value);
        }
      },

      TemplateLiteral(node) {
        // Only a template literal with no interpolated expressions is
        // statically equivalent to a plain string — `` `Animals` `` — and thus
        // checkable. `` `${name}` `` cannot be evaluated at lint time.
        if (node.expressions.length === 0 && node.quasis.length === 1) {
          checkValue(node, node.quasis[0].value.cooked ?? '');
        }
      },

      JSXText(node) {
        // Check trimmed JSX text value against forbiddenStrings only (not hex colors).
        // Whitespace-only text is ignored.
        const trimmedValue = node.value.trim();
        if (trimmedValue.length > 0 && includesCaseInsensitive(forbiddenStrings, trimmedValue)) {
          context.report({ node, messageId: 'contentLiteral' });
        }
      },
    };
  },
};
