import * as abaplint from "@abaplint/core";
import {Nodes} from "@abaplint/core";
import {IExpressionTranspiler} from "./_expression_transpiler";
import {Traversal} from "../traversal";
import {Chunk} from "../chunk";
import {SQLFieldNameTranspiler} from "./sql_field_name";
import {FieldChainTranspiler} from "./field_chain";
import {SourceTranspiler} from "./source";
import {SimpleSource3Transpiler} from "./simple_source3";

export class SQLFieldTranspiler implements IExpressionTranspiler {

  public transpile(node: Nodes.ExpressionNode, traversal: Traversal): Chunk {
    const chunk = new Chunk();

    // in a calculation a number is not quoted, see host()
    const calculated = node.getChildren().some(c => c instanceof abaplint.Nodes.TokenNode
      && ["+", "-", "*", "/"].includes(c.concatTokens()));

    for (const c of node.getChildren()) {
      if (c instanceof abaplint.Nodes.TokenNode) {
        const concat = c.concatTokens();
        if (concat === "@") {
          continue;
        }
        // keywords
        chunk.appendString(c.concatTokens() + " ");
      } else if (c.get() instanceof abaplint.Expressions.SQLFieldName) {
        chunk.appendChunk(new SQLFieldNameTranspiler().transpile(c, traversal));
      } else if (c.get() instanceof abaplint.Expressions.SimpleFieldChain2) {
        const code = new FieldChainTranspiler().transpile(c, traversal).getCode() + ".get()";
        chunk.appendString((calculated ? this.host(code) : `'" + abap.sqlEscape(${code}) + "'`) + " ");
      } else if (c.get() instanceof abaplint.Expressions.SQLFunction
          || c.get() instanceof abaplint.Expressions.SQLAggregation
          || c.get() instanceof abaplint.Expressions.SQLCase) {
        chunk.appendString(this.expression(c, traversal).trim() + " ");
      } else {
        chunk.appendString(c.concatTokens() + " ");
      }
    }

    return chunk;
  }

  /** the expression as it is written, with the values of its host variables, "@var" and "@( expression )" */
  private expression(node: Nodes.ExpressionNode, traversal: Traversal, condition = false): string {
    // the values of a condition are quoted, as in WHERE
    const quoted = condition || node.get() instanceof abaplint.Expressions.SQLCond;
    let ret = "";
    let host = false;
    let end: abaplint.Position | undefined = undefined;
    const children = node.getChildren();
    for (let i = 0; i < children.length; i++) {
      const c = children[i];
      const blank = end === undefined || c.getFirstToken().getStart().equals(end) ? "" : " ";
      end = c.getLastToken().getEnd();
      if (c instanceof abaplint.Nodes.TokenNode) {
        const concat = c.concatTokens();
        if (concat === "@") {
          host = true;
          ret += blank;
        } else if (host === false) {
          ret += blank + concat;
        } else if (concat === ")") {
          host = false;
        }
      } else if (host === true && c.get() instanceof abaplint.Expressions.Source) {
        ret += this.host(new SourceTranspiler().transpile(c, traversal).getCode() + ".get()", quoted);
      } else if (host === true && c.get() instanceof abaplint.Expressions.SimpleSource3) {
        ret += this.host(new SimpleSource3Transpiler(true).transpile(c, traversal).getCode(), quoted);
        host = false;
      } else if (host === true && c.get() instanceof abaplint.Expressions.SimpleFieldChain2) {
        ret += this.host(new FieldChainTranspiler(true).transpile(c, traversal).getCode(), quoted);
        host = false;
      } else if (this.isComponent(c, children[i + 1], children[i + 2])) {
        // "THEN @structure-component" is parsed as a subtraction, the component selector is the token Dash
        const code = new SimpleSource3Transpiler(false).transpile(c.getChildren()[1] as Nodes.ExpressionNode, traversal).getCode();
        const component = children[i + 2].concatTokens().toLowerCase();
        ret += blank + this.host(`${code}.get()["${component}"].get()`, quoted);
        end = children[i + 2].getLastToken().getEnd();
        i += 2;
      } else if (c.get() instanceof abaplint.Expressions.Constant && c.concatTokens().startsWith("`")) {
        ret += blank + "'" + c.concatTokens().slice(1, -1).replace(/'/g, "''") + "'";
      } else {
        ret += blank + (c.getChildren().length === 0 ? c.concatTokens() : this.expression(c, traversal, quoted));
      }
    }
    return ret;
  }

  private isComponent(host: Nodes.ExpressionNode, dash: ReturnType<typeof host.getChildren>[number] | undefined,
                      name: typeof dash): boolean {
    return host.get() instanceof abaplint.Expressions.SQLSource
      && host.getFirstToken().getStr() === "@"
      && host.getChildren()[1]?.get() instanceof abaplint.Expressions.SimpleSource3
      && dash?.getFirstToken() instanceof abaplint.Tokens.Dash
      && name?.get() instanceof abaplint.Expressions.SQLFieldName;
  }

  /** numbers without quotation marks: the database gives a quoted literal the type of the other operand */
  private host(code: string, quoted = false): string {
    if (quoted) {
      return `'" + abap.sqlEscape(${code}) + "'`;
    }
    return `" + ((value) => typeof value === "number" || typeof value === "bigint" ? value `
      + `: "'" + abap.sqlEscape(value) + "'")(${code}) + "`;
  }

}
