import { z } from 'zod';
import { TOOL_STATUS } from '../enums.js';
import {
  booleanFromString,
  nullableDate,
  nullableString,
  nullableUuid,
  paginationQuerySchema,
  searchQuerySchema,
  sortQuerySchema
} from './common.js';

// The list's sortable columns — the table's visible columns, nothing more.
// `borrowedBy` sorts by the borrower's name: drivers first, then students.
export const TOOL_SORT_COLUMNS = [
  'name',
  'status',
  'borrowedBy',
  'estimatedReturnDate',
  'description'
] as const;
export const toolsListQuerySchema = paginationQuerySchema
  .merge(searchQuerySchema)
  .extend({ status: z.nativeEnum(TOOL_STATUS).optional() })
  .merge(sortQuerySchema(TOOL_SORT_COLUMNS));
export type ToolsListQuery = z.infer<typeof toolsListQuerySchema>;

const nullableStudentName = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') || null : v),
  z.string().max(120).nullable().optional()
);

// Permissive by design: the tools UI writes borrow/return state directly onto
// the tool row (no borrow-request entity, no enforced invariants — spec §6).
export const createToolBodySchema = z.object({
  name: z.string().min(1),
  description: nullableString,
  status: z.nativeEnum(TOOL_STATUS).default('available'),
  // Who has it: a driver from the roster, or a student by typed name (students
  // have no account). Naming one clears the other; the service refuses both.
  borrowedById: nullableUuid, // -> drivers.id
  borrowedByStudent: nullableStudentName,
  borrowedDate: nullableDate,
  estimatedReturnDate: nullableDate
});
export type CreateToolBody = z.infer<typeof createToolBodySchema>;

export const updateToolBodySchema = createToolBodySchema.partial().extend({
  removeImage: booleanFromString.optional()
});
export type UpdateToolBody = z.infer<typeof updateToolBodySchema>;

// "Frequently" means lately: a tool retired in March should not outrank one in
// daily use. One constant, never a literal inside a query.
export const BORROW_WINDOW_DAYS = 90;

export interface TopBorrowedTool {
  toolId: string;
  name: string;
  borrows: number;
  isOut: boolean;
  isOverdue: boolean;
}

export interface ToolBorrowStats {
  toolsOut: number;
  overdue: number;
  borrowsInWindow: number;
  // Over RETURNED borrows only. An open borrow has no duration yet, and
  // counting it as zero would drag the average down exactly when the most tools
  // are out. null when nothing has been returned — the UI shows an em dash.
  avgDaysOut: number | null;
  topBorrowed: TopBorrowedTool[];
}
