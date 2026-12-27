import { secretKinds } from "@we-the-rebel-alliance/plugin-contract/events"

/**
 * Best-effort masking for text a stopgap returns. Session text often holds credentials someone pasted into a terminal,
 * a command line or a header, and `utilities_sessions_grep` echoes what it finds: the listed shapes below are replaced
 * first to keep the surrounding context, and anything the contract's `secretKinds` detector still recognises is
 * redacted as a whole. Long inputs are cut before scanning so neither step stalls. Results remain untrusted and an
 * unrecognized credential can still remain.
 */
type Replacement = string | ((match: string, ...groups: string[]) => string)

/** Longest prefix scanned and returned; matches the contract detector's scan bound and exceeds every field cap. */
const MAX_SCAN = 4096

/** Keeps the key and separator, and redacts the value, keeping its quotes so a JSON snippet stays readable. */
const assignment = (_match: string, key: string, separator: string, value: string): string =>
  `${key}${separator}${value.startsWith("\"") ? "\"[redacted]\"" : value.startsWith("'") ? "'[redacted]'" : "[redacted]"}`

// A closing quote may sit between the key and the separator, as in a quoted JSON key; the value may be quoted too.
const KEYS = String.raw`("?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;&"']+)`
const RULES: readonly (readonly [RegExp, Replacement])[] = [
  // A GitHub token: ghp_, gho_, ghu_, ghs_ or ghr_ and at least 36 alphanumerics, and a fine-grained github_pat_ token.
  [/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "github_pat_[redacted]"],
  [/\b(gh[pousr]_)[A-Za-z0-9]{36,}/g, "$1[redacted]"],
  // An AWS access key id: AKIA and sixteen more uppercase letters or digits.
  [/\bAKIA[0-9A-Z]{16}\b/g, "AKIA****************"],
  // OpenAI-style project and standard keys.
  [/\bsk-proj-[A-Za-z0-9_-]{8,}/g, "sk-proj-[redacted]"],
  [/\bsk-(?!proj-)[A-Za-z0-9_-]{8,}/g, "sk-[redacted]"],
  // Authorization: Bearer/Basic <token>, and a bare Bearer/Basic <token>.
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [redacted]"],
  // A password, passwd or pwd key (including prefixed names like DB_PASSWORD), a separator, and a value.
  [new RegExp(`(password|passwd|pwd)${KEYS}`, "gi"), assignment],
  // token=…, GH_TOKEN=…, access_token=…, AWS_SECRET_ACCESS_KEY=…, api_key=…, apiKey=…, client_secret=….
  [new RegExp(`(access_token|access[_-]?key|api[_-]?key|secret|token)${KEYS}`, "gi"), assignment],
]

/** `text` with recognized credentials replaced; long text is cut before scanning. Other secrets may still remain. */
export function mask(text: string): string {
  let masked = text.length > MAX_SCAN ? text.slice(0, MAX_SCAN) : text
  for (const [pattern, replacement] of RULES) {
    masked = typeof replacement === "string" ? masked.replace(pattern, replacement) : masked.replace(pattern, replacement)
  }
  if (secretKinds(masked).length > 0) return "[redacted]"
  return masked
}
