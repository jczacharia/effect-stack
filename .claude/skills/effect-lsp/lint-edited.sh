#!/bin/sh
# Tells Claude what is wrong in the file it just edited: type errors, Effect diagnostics and every
# lint rule. Claude Code sends the edit as JSON on stdin, and shows Claude stderr on exit code 2.
file=$(node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).tool_input.file_path') || exit 1
case $file in
  "$CLAUDE_PROJECT_DIR"/*.ts) ;;
  *) exit 0 ;;
esac
cd "$CLAUDE_PROJECT_DIR" || exit 1
found=$(node_modules/.bin/oxlint --disable-nested-config --deny-warnings --type-check \
  --no-error-on-unmatched-pattern "$file" 2>&1) && exit 0
echo "$found" >&2
exit 2
