import {Nodes} from "@abaplint/core";
import * as abaplint from "@abaplint/core";
import {IExpressionTranspiler} from "./_expression_transpiler";
import {Traversal} from "../traversal";
import {Chunk} from "../chunk";
import {SQLCondTranspiler} from "./sql_cond";
import {SQLFieldListTranspiler} from "./sql_field_list";
import {SQLFromTranspiler} from "./sql_from";
import {SQLGroupByTranspiler} from "./sql_group_by";
import {SQLOrderByTranspiler} from "./sql_order_by";

/** "UNION [ALL|DISTINCT] SELECT ..." and "UNION [ALL|DISTINCT] ( SELECT ... )" */
export class SQLSetOpTranspiler implements IExpressionTranspiler {

  public transpile(node: Nodes.ExpressionNode, traversal: Traversal): Chunk {
    const operator: string[] = [];
    for (const c of node.getChildren()) {
      const concat = c.concatTokens().toUpperCase();
      if (!(c instanceof abaplint.Nodes.TokenNode) || concat === "SELECT") {
        break;
      } else if (concat !== "DISTINCT") {
        // the default, sqlite does not take the word
        operator.push(concat);
      }
    }

    const group = node.findDirectExpression(abaplint.Expressions.SQLSetOpGroup);
    return new Chunk().appendString(operator.join(" ") + " "
      + (group ? this.group(group, traversal) : this.select(node, traversal)));
  }

  // sqlite takes no parentheses around an operand, but a subquery in FROM
  private group(node: Nodes.ExpressionNode, traversal: Traversal): string {
    const nested = node.findDirectExpression(abaplint.Expressions.SQLSetOpGroup);
    let ret = nested ? this.group(nested, traversal) : this.select(node, traversal);
    for (const s of node.findDirectExpressions(abaplint.Expressions.SQLSetOp)) {
      ret += " " + this.transpile(s, traversal).getCode();
    }
    const orderBy = node.findDirectExpression(abaplint.Expressions.SQLOrderBy);
    if (orderBy) {
      ret += " " + new SQLOrderByTranspiler().transpile(orderBy, traversal).getCode().trimEnd();
    }
    return `SELECT * FROM (${ret}) AS \\"#group\\"`;
  }

  /** the SELECT whose clauses are the children of the node */
  private select(node: Nodes.ExpressionNode, traversal: Traversal): string {
    const fieldList = node.findDirectExpression(abaplint.Expressions.SQLFieldList)
      || node.findDirectExpression(abaplint.Expressions.SQLFields)?.findDirectExpression(abaplint.Expressions.SQLFieldList);
    const from = node.findDirectExpression(abaplint.Expressions.SQLFrom);
    if (fieldList === undefined || from === undefined) {
      throw new Error("SQLSetOpTranspiler, unexpected SELECT, " + node.concatTokens());
    } else if (fieldList.findFirstExpression(abaplint.Expressions.Dynamic)
        || from.findFirstExpression(abaplint.Expressions.Dynamic)) {
      throw new Error("SQLSetOpTranspiler, dynamic field list or source, todo, " + node.concatTokens());
    }

    let ret = "SELECT ";
    if (this.isDistinct(node)) {
      ret += "DISTINCT ";
    }
    ret += new SQLFieldListTranspiler().transpile(fieldList, traversal).getCode().trimEnd() + " ";
    ret += new SQLFromTranspiler().transpile(from, traversal).getCode().trimEnd();

    const source = from.findAllExpressions(abaplint.Expressions.SQLFromSource);
    const table = source.length === 1 ? traversal.findTable(source[0].concatTokens()) : undefined;
    const where = node.findDirectExpression(abaplint.Expressions.SQLCond);
    if (where) {
      ret += " WHERE " + new SQLCondTranspiler().transpile(where, traversal, table).getCode();
    }
    const groupBy = node.findDirectExpression(abaplint.Expressions.SQLGroupBy);
    if (groupBy) {
      ret += " " + new SQLGroupByTranspiler().transpile(groupBy, traversal).getCode();
    }
    const having = node.findDirectExpression(abaplint.Expressions.SQLHaving)?.findFirstExpression(abaplint.Expressions.SQLCond);
    if (having) {
      ret += " HAVING " + new SQLCondTranspiler().transpile(having, traversal, table).getCode();
    }
    return ret;
  }

  // "SELECT DISTINCT", not "UNION DISTINCT"
  private isDistinct(node: Nodes.ExpressionNode): boolean {
    const children = node.getChildren();
    const index = children.findIndex(c => c instanceof abaplint.Nodes.TokenNode && c.concatTokens().toUpperCase() === "SELECT");
    return children[index + 1]?.concatTokens().toUpperCase() === "DISTINCT";
  }

}
