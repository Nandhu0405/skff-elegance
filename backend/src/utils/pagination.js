export const DEFAULT_PAGE = 1;
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

function parsePositiveInteger(rawValue) {
  if (typeof rawValue === 'number') {
    return Number.isInteger(rawValue) && rawValue >= 1 ? rawValue : null;
  }
  if (typeof rawValue !== 'string') return null;
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

/**
 * Validates and parses `page` and `limit` query parameters.
 */
export function parsePaginationParams(query = {}) {
  const { page: rawPage, limit: rawLimit } = query;

  let page = DEFAULT_PAGE;
  if (rawPage !== undefined) {
    const parsedPage = parsePositiveInteger(rawPage);
    if (parsedPage === null) {
      return { error: 'page must be a positive integer (>= 1).' };
    }
    page = parsedPage;
  }

  let limit = DEFAULT_LIMIT;
  if (rawLimit !== undefined) {
    const parsedLimit = parsePositiveInteger(rawLimit);
    if (parsedLimit === null || parsedLimit > MAX_LIMIT) {
      return {
        error: `limit must be a positive integer between 1 and ${MAX_LIMIT}.`,
      };
    }
    limit = parsedLimit;
  }

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

/**
 * Builds consistent pagination metadata for list API responses.
 */
export function buildPaginationMeta({ totalRecords, page, limit }) {
  const totalPages = totalRecords === 0 ? 0 : Math.ceil(totalRecords / limit);
  return {
    totalRecords,
    currentPage: page,
    pageSize: limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1 && totalPages > 0,
  };
}
