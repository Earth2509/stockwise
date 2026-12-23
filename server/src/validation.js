export const integerMax = 2_147_483_647;

export function parseId(value) {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,9}$/.test(value)) return null;
  const id = Number(value);
  return id <= integerMax ? id : null;
}

export function isNonnegativeInteger(value) {
  return Number.isInteger(value) && value >= 0 && value <= integerMax;
}

export function isText(value, maxLength, minLength = 1) {
  if (typeof value !== 'string' || value.includes('\0')) return false;
  const length = [...value].length;
  return length >= minLength && length <= maxLength;
}

export function parseListQuery(query, sortColumns) {
  const page = parsePagination(query);
  const search = query.search ?? '';
  const sortBy = query.sortBy ?? 'id';
  const sortDir = query.sortDir ?? 'asc';
  if (!page || !isText(search, 160, 0)
    || typeof sortBy !== 'string' || !Object.hasOwn(sortColumns, sortBy)
    || (sortDir !== 'asc' && sortDir !== 'desc')) {
    return null;
  }

  return {
    ...page,
    search: search.trim() || null,
    sortColumn: sortColumns[sortBy],
    sortDirection: sortDir === 'asc' ? 'ASC' : 'DESC',
  };
}

export function parsePagination(query) {
  const limit = query.limit === undefined ? 50 : parseId(query.limit);
  const offset = query.offset === undefined || query.offset === '0' ? 0 : parseId(query.offset);
  if (limit === null || limit > 100 || offset === null) return null;
  return { limit, offset };
}
