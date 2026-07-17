import { describe, expect, it } from 'vitest';

import { BUDGET_BYTES, checkBudget } from './payload-budget.ts';

describe('checkBudget', () => {
  it('passes when exactly at the limit', () => {
    const result = checkBudget(BUDGET_BYTES, BUDGET_BYTES);
    expect(result.ok).toBe(true);
    expect(result.kb).toBe(100);
    expect(result.limitKb).toBe(100);
  });

  it('fails when one byte over the limit', () => {
    const result = checkBudget(BUDGET_BYTES + 1, BUDGET_BYTES);
    expect(result.ok).toBe(false);
  });

  it('passes when well under the limit', () => {
    const result = checkBudget(BUDGET_BYTES - 1024, BUDGET_BYTES);
    expect(result.ok).toBe(true);
  });

  it('fails when well over the limit', () => {
    const result = checkBudget(BUDGET_BYTES * 2, BUDGET_BYTES);
    expect(result.ok).toBe(false);
  });

  it('defaults the limit to BUDGET_BYTES (100 KB) when not provided', () => {
    expect(checkBudget(BUDGET_BYTES).ok).toBe(true);
    expect(checkBudget(BUDGET_BYTES + 1).ok).toBe(false);
  });
});
