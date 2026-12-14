export const TEXT_LIMITS = {
  USER_NAME: 100,
  EMAIL: 254,
  USERNAME: 50,
  USER_TITLE: 100,
  PHONE: 30,
  DEPARTMENT: 100,
  PRODUCT_NAME: 150,
  SKU: 60,
  PRODUCT_DESCRIPTION: 2000,
  APPLICATION_ITEM: 100,
  APPLICATIONS_MAX_ITEMS: 50,
  PACK_SIZE: 60,
  PACK_SIZES_MAX_ITEMS: 30,
  URL: 2048,
  CUSTOMER_NAME: 120,
  COMPANY_NAME: 150,
  DELIVERY_ADDRESS: 500,
  NOTES: 2000,
  ITEM_NOTES: 500,
  STATUS_NOTE: 500,
  CARRIER: 100,
  TRACKING_NUMBER: 100,
};

/**
 * Validates a user-controlled text field (post-trim) without coercing non-strings
 * such as objects, arrays, numbers, or booleans.
 */
export function validateTextField(
  rawValue,
  fieldLabel,
  maxLength,
  { required = false, allowEmpty = true, emptyError = null } = {}
) {
  if (rawValue === undefined) {
    if (required) {
      return { error: emptyError || `${fieldLabel} is required.` };
    }
    return { value: undefined };
  }

  if (rawValue === null) {
    return {
      error: required
        ? emptyError || `${fieldLabel} is required.`
        : `${fieldLabel} must be a string.`,
    };
  }

  if (typeof rawValue !== 'string') {
    return { error: `${fieldLabel} must be a string.` };
  }

  const trimmed = rawValue.trim();

  if (!trimmed) {
    if (required || !allowEmpty) {
      return {
        error: emptyError || (required ? `${fieldLabel} is required.` : `${fieldLabel} cannot be empty.`),
      };
    }
    return { value: '' };
  }

  if (trimmed.length > maxLength) {
    return { error: `${fieldLabel} cannot exceed ${maxLength} characters.` };
  }

  return { value: trimmed };
}

/**
 * Normalizes and validates string arrays (or comma-separated strings),
 * rejecting non-string items, oversized arrays, and oversized entries.
 */
export function validateStringArrayField(input, fieldLabel, maxItems, maxItemLength) {
  if (input === undefined) {
    return { value: undefined };
  }

  let rawItems;
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) {
      if (typeof input[i] !== 'string') {
        return { error: `Each ${fieldLabel} entry must be a string.` };
      }
    }
    rawItems = input.map((item) => item.trim()).filter(Boolean);
  } else if (typeof input === 'string') {
    rawItems = input
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  } else {
    return {
      error: `${fieldLabel} must be an array of strings or a comma-separated string.`,
    };
  }

  if (rawItems.length > maxItems) {
    return { error: `${fieldLabel} cannot contain more than ${maxItems} items.` };
  }

  for (const entry of rawItems) {
    if (entry.length > maxItemLength) {
      return { error: `Each ${fieldLabel} entry cannot exceed ${maxItemLength} characters.` };
    }
  }

  return { value: rawItems };
}

/**
 * Mongoose validator that enforces maxLength on newly created or modified string fields
 * while leaving untouched legacy fields on existing documents intact.
 */
export function legacySafeMaxLengthValidator(
  fieldPath,
  maxLength,
  { isSubdoc = false, subdocRootPath = null, label = fieldPath } = {}
) {
  return {
    validator(value) {
      if (value === undefined || value === null || value === '') {
        return true;
      }

      if (isSubdoc) {
        const root = typeof this?.ownerDocument === 'function' ? this.ownerDocument() : null;
        if (subdocRootPath && root) {
          if (root.isNew === false && typeof root.isModified === 'function' && !root.isModified(subdocRootPath)) {
            return true;
          }
        } else if (this && this.isNew === false && typeof this.isModified === 'function' && !this.isModified(fieldPath)) {
          return true;
        }
      } else if (this && this.isNew === false && typeof this.isModified === 'function' && !this.isModified(fieldPath)) {
        return true;
      }

      return typeof value === 'string' && value.length <= maxLength;
    },
    message: `${label} cannot exceed ${maxLength} characters`,
  };
}

/**
 * Mongoose validator for [String] arrays enforcing max item count and max item length
 * when the document is new or the field is modified.
 */
export function legacySafeStringArrayValidator(fieldPath, maxItems, maxItemLength, label = fieldPath) {
  return {
    validator(value) {
      if (value === undefined || value === null) {
        return true;
      }
      if (this && this.isNew === false && typeof this.isModified === 'function' && !this.isModified(fieldPath)) {
        return true;
      }
      if (!Array.isArray(value) || value.length > maxItems) {
        return false;
      }
      return value.every((item) => typeof item === 'string' && item.length <= maxItemLength);
    },
    message: `${label} cannot contain more than ${maxItems} items or entries exceeding ${maxItemLength} characters`,
  };
}

/**
 * Validates that a URL uses only http:// or https:// and is well-formed.
 * Never downloads, fetches, or executes remote URLs.
 */
export function validateHttpUrl(value, fieldLabel = 'URL') {
  if (typeof value !== 'string') {
    return {
      valid: false,
      message: `${fieldLabel} must be a valid HTTP or HTTPS URL string.`,
    };
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return {
      valid: false,
      message: `${fieldLabel} cannot be empty. Provide a valid HTTP or HTTPS URL.`,
    };
  }

  if (trimmed.length > TEXT_LIMITS.URL) {
    return {
      valid: false,
      message: `${fieldLabel} cannot exceed ${TEXT_LIMITS.URL} characters.`,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      message: `${fieldLabel} cannot contain whitespace.`,
    };
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      message: `${fieldLabel} must use http:// or https://.`,
    };
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      message: `${fieldLabel} is malformed.`,
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      message: `${fieldLabel} must use http:// or https://.`,
    };
  }

  if (!parsed.hostname || parsed.hostname === '.' || parsed.hostname === '..') {
    return {
      valid: false,
      message: `${fieldLabel} must include a valid hostname.`,
    };
  }

  return {
    valid: true,
    url: trimmed,
  };
}

/**
 * Parses a non-negative finite number (or numeric string) while rejecting
 * undefined, null, booleans, empty/whitespace strings, objects, and arrays.
 */
export function parseNonNegativeNumberInput(value) {
  if (value === undefined || value === null || typeof value === 'boolean') {
    return null;
  }
  if (typeof value === 'string') {
    if (!value.trim()) return null;
  } else if (typeof value !== 'number') {
    return null;
  }

  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) {
    return null;
  }
  return num;
}

/**
 * Parses a positive integer >= 1 (or numeric integer string) while rejecting
 * booleans, null, undefined, empty/whitespace strings, objects, and arrays.
 */
export function parsePositiveIntegerInput(value) {
  if (value === undefined || value === null || typeof value === 'boolean') {
    return null;
  }
  if (typeof value === 'string') {
    if (!value.trim()) return null;
  } else if (typeof value !== 'number') {
    return null;
  }

  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(num) || num < 1) {
    return null;
  }
  return num;
}
