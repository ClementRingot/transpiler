import {Nodes} from "@abaplint/core";
import * as abaplint from "@abaplint/core";
import {IExpressionTranspiler} from "./_expression_transpiler";
import {Traversal} from "../traversal";
import {Chunk} from "../chunk";
import {SQLSourceTranspiler} from "./sql_source";

/** "OFFSET n", the last clause of the statement, the database clients put it in place */
export class SQLOffsetTranspiler implements IExpressionTranspiler {

  public transpile(node: Nodes.ExpressionNode, traversal: Traversal): Chunk {
    const source = node.findDirectExpression(abaplint.Expressions.SQLSource)!;
    const integer = source.concatTokens();
    if (/^\d+$/.test(integer)) {
      return new Chunk().appendString(" OFFSET " + parseInt(integer, 10));
    }
    return new Chunk().appendString(` OFFSET " + ${new SQLSourceTranspiler().transpile(source, traversal).getCode()}.get() + "`);
  }

}
