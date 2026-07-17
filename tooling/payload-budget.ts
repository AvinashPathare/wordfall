/**
 * payload-budget: enforce a gzipped size ceiling on a JSON snapshot file.
 *
 * Usage:
 *   node --experimental-strip-types tooling/payload-budget.ts [snapshotPath]
 *   node --experimental-strip-types tooling/payload-budget.ts --self-test
 *
 * With no snapshot path given, or when the given path does not exist, this
 * is a no-op that exits 0 -- that's intentional "arming" behavior: later
 * tasks (see task brief G/D) will start passing a real snapshot path once
 * one exists, and only then does the budget become enforced.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

export const BUDGET_BYTES = 100 * 1024; // 100 KB gzipped

export interface BudgetResult {
  ok: boolean;
  kb: number;
  limitKb: number;
}

/**
 * Pure check: does `bytesGzipped` fit within `limitBytes`? Exactly at the
 * limit passes; one byte over fails.
 */
export function checkBudget(bytesGzipped: number, limitBytes: number = BUDGET_BYTES): BudgetResult {
  return {
    ok: bytesGzipped <= limitBytes,
    kb: bytesGzipped / 1024,
    limitKb: limitBytes / 1024,
  };
}

function formatKb(kb: number): string {
  return Number.isInteger(kb) ? String(kb) : kb.toFixed(2);
}

function runSelfTest(): never {
  const failures: string[] = [];

  const atLimit = checkBudget(BUDGET_BYTES, BUDGET_BYTES);
  if (!atLimit.ok) failures.push('expected exactly-at-limit (100 KB) to pass');

  const oneByteOver = checkBudget(BUDGET_BYTES + 1, BUDGET_BYTES);
  if (oneByteOver.ok) failures.push('expected one-byte-over-limit to fail');

  const wellUnder = checkBudget(BUDGET_BYTES - 1024, BUDGET_BYTES);
  if (!wellUnder.ok) failures.push('expected well-under-limit to pass');

  if (failures.length > 0) {
    console.error(`payload-budget self-test FAILED:\n  - ${failures.join('\n  - ')}`);
    process.exit(1);
  }

  console.log('payload-budget self-test passed');
  process.exit(0);
}

function main(): void {
  const args = process.argv.slice(2);

  if (args.includes('--self-test')) {
    runSelfTest();
    return;
  }

  const snapshotPath = args[0];

  if (!snapshotPath || !existsSync(snapshotPath)) {
    console.log('payload-budget: no snapshot to check yet');
    process.exit(0);
    return;
  }

  const raw = readFileSync(snapshotPath);
  const gzipped = gzipSync(raw);
  const { ok, kb, limitKb } = checkBudget(gzipped.length);

  if (!ok) {
    console.error(`Payload budget exceeded: ${formatKb(kb)} KB > ${formatKb(limitKb)} KB`);
    process.exit(1);
    return;
  }

  console.log(`payload-budget: ${formatKb(kb)} KB <= ${formatKb(limitKb)} KB (ok)`);
  process.exit(0);
}

// Only run when executed directly (`node ... payload-budget.ts`), not when
// imported by a test module -- otherwise importing this file for its
// `checkBudget` export would trigger `process.exit()` as a side effect.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  main();
}
