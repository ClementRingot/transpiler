/** The SQL is built inside a JavaScript string in double quotes: a backslash or a double quote of a literal is escaped for it */
export function sqlLiteral(literal: string): string {
  if (literal.startsWith("`")) {
    literal = "'" + literal.substring(1, literal.length - 1).replace(/'/g, "''") + "'";
  }
  return literal.replace(/[\\"]/g, "\\$&");
}
