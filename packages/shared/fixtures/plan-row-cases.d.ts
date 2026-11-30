// Types for the shared validation fixture (plan-row-cases.js), used by the web tests.
import type { ValidatableRow, ValidationContext, RowIssue } from '@mmp/shared';

export declare const TODAY: string;
export declare const NOW: string;
export declare const PERIOD: { startKey: string; endKey: string };
export declare const PEOPLE: Record<string, string>;
export declare const CONTEXT: ValidationContext;
export declare const CASES: Array<{
  name: string;
  ctx?: Partial<ValidationContext>;
  rows: ValidatableRow[];
  errors: Array<[string, string]>;
  warnings: Array<[string, string]>;
  messageIncludes?: string;
}>;
export declare function pairsOf(list: Array<Pick<RowIssue, 'field' | 'code'>>): Array<[string, string]>;
