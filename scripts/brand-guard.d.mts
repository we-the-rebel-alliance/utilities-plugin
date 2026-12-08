export interface BrandFinding {
  file: string
  name: string
  reason: string
}

export function namesIn(file: string, text: string): Set<string>
export function brandFindings(
  files: readonly string[],
  allowed: ReadonlyMap<string, ReadonlySet<string>>,
  read?: (file: string) => string,
): BrandFinding[]
export function removalProblems(document: { removeIn?: Record<string, string>; allowed?: Record<string, Record<string, readonly string[]>> }, current: string): string[]
export function selfTest(): void
