/**
 * Strict read-only SQL guard for Open Dental ShortQuery.
 * Only SELECT (or comment-prefixed SELECT) statements are allowed.
 */

const WRITE_KEYWORDS = ["INSERT", "UPDATE", "DELETE", "DROP", "ALTER", "TRUNCATE", "EXEC"] as const;

export class ReadOnlySqlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReadOnlySqlError";
  }
}

export function assertReadOnlySql(sql: string): string {
  const trimmed = sql.trim();
  if (trimmed === "") {
    throw new ReadOnlySqlError("SQL command is empty");
  }

  const withoutLeadingComments = stripLeadingComments(trimmed);
  const startsWithSelect = /^select\b/i.test(withoutLeadingComments);
  const startsWithComment = trimmed.startsWith("/*");
  if (!startsWithSelect && !startsWithComment) {
    throw new ReadOnlySqlError("SQL must start with SELECT or /*");
  }
  if (startsWithComment && !startsWithSelect) {
    throw new ReadOnlySqlError("Commented SQL must still be a SELECT statement");
  }

  const normalized = stripSqlComments(trimmed);
  for (const keyword of WRITE_KEYWORDS) {
    const pattern = new RegExp(`\\b${keyword}\\b`, "i");
    if (pattern.test(normalized)) {
      throw new ReadOnlySqlError(`SQL rejected: ${keyword} is not allowed`);
    }
  }

  if (normalized.includes(";")) {
    const withoutTrailing = normalized.replace(/;+\s*$/g, "");
    if (withoutTrailing.includes(";")) {
      throw new ReadOnlySqlError("Multiple SQL statements are not allowed");
    }
  }

  return trimmed;
}

function stripLeadingComments(sql: string): string {
  let remaining = sql.trim();
  while (remaining.startsWith("/*")) {
    const end = remaining.indexOf("*/");
    if (end === -1) return remaining;
    remaining = remaining.slice(end + 2).trim();
  }
  while (remaining.startsWith("--")) {
    const newline = remaining.indexOf("\n");
    remaining = newline === -1 ? "" : remaining.slice(newline + 1).trim();
  }
  return remaining;
}

function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
}
