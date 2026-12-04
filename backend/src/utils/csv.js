/**
 * Minimal CSV serialisation for admin exports.
 * Values are escaped, not interpreted, so a pickup name containing a comma or
 * quote cannot break the column layout.
 */
export function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * @param {Array<{ key: string, label?: string, value?: (row: object) => unknown }>} columns
 * @param {Array<object>} rows
 */
export function toCsv(columns, rows = []) {
  const header = columns.map((column) => csvEscape(column.label ?? column.key)).join(',');
  const lines = rows.map((row) => columns
    .map((column) => csvEscape(column.value ? column.value(row) : row[column.key]))
    .join(','));
  return `${[header, ...lines].join('\n')}\n`;
}

export function csvFilename(prefix, date = new Date()) {
  const stamp = date.toISOString().slice(0, 10);
  return `${prefix}-${stamp}.csv`;
}
