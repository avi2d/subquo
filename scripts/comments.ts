import ts from "typescript"

const suppression = /@ts-(?:expect-error|ignore|nocheck)\b|\b(?:prettier-ignore|eslint-disable|biome-ignore)\b/u
const record = /\b(?:adr|ticket|issue)[- #/:]*\d+|\b(?:adr|issues?|tickets?|decisions?|records?)\/|#\d+\b/iu
const ticket = /\b[A-Z][A-Z0-9]+-\d+\b/u

function violation(comment: string) {
  if (suppression.test(comment)) return "Fix the finding instead of suppressing it."
  if (record.test(comment) || ticket.test(comment)) return "Move the record or ticket reference to the commit message."
  if (comment.startsWith("/**") && !/@(?:license|preserve)\b|SPDX-License-Identifier:|copyright/iu.test(comment)) {
    return "Replace the doc block with a precise name or type."
  }
}

export function findings(path: string, text: string) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest)
  const errors = new Map<number, string>()
  function inspect({ pos, end }: ts.CommentRange) {
    const message = violation(text.slice(pos, end))
    if (message) errors.set(pos, `${path}:${file.getLineAndCharacterOfPosition(pos).line + 1}: ${message}`)
  }
  function visit(node: ts.Node) {
    if (ts.isJsxText(node) || ts.isJSDoc(node)) return
    if (ts.isToken(node)) {
      ts.getLeadingCommentRanges(text, node.pos)?.forEach(inspect)
      ts.getTrailingCommentRanges(text, node.pos)?.forEach(inspect)
      return
    }
    node.getChildren(file).forEach(visit)
  }
  visit(file)
  return [...errors.values()]
}

if (import.meta.main) {
  const files = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
  if (files.exitCode !== 0) throw Error("Could not list source files.")
  for (const path of files.stdout.toString().split("\0")) {
    if (!/\.[cm]?[jt]sx?$/u.test(path)) continue
    for (const error of findings(path, await Bun.file(path).text())) {
      console.error(error)
      process.exitCode = 1
    }
  }
}
