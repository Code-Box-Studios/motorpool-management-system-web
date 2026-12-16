import { z } from 'zod';

// Students have no account, so they cannot be picked from a list. This option in
// the borrower select opens a field for the student's name instead.
export const STUDENT_BORROWER_VALUE = '__student__';

// A Radix Select cannot be deselected, and there is no separate Return
// button anywhere in the edit form — so a tool sitting in the shelf state
// (no borrower) is otherwise unreachable once somebody has been picked. This
// sentinel gives the select an explicit "give it back" item. It stays shown as
// selected once chosen, which an empty item value (refused by Radix) could not.
export const RETURN_TOOL_VALUE = '__return_tool__';

export const borrowerShape = {
  borrowed_by: z.string().optional(),
  borrowed_by_student: z.string().optional()
};

interface BorrowerValues {
  borrowed_by?: string;
  borrowed_by_student?: string;
}

export function requireStudentName(
  values: BorrowerValues,
  ctx: z.RefinementCtx
): void {
  if (
    values.borrowed_by === STUDENT_BORROWER_VALUE &&
    !values.borrowed_by_student?.trim()
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['borrowed_by_student'],
      message: 'Enter the student’s name'
    });
  }
}

/**
 * The form's choice as the API's two fields. Both are always sent, because '' is
 * what clears the other kind of borrower. The sentinels never leave the page.
 */
export function borrowerFields(values: BorrowerValues): {
  borrowed_by: string;
  borrowed_by_student: string;
} {
  if (values.borrowed_by === STUDENT_BORROWER_VALUE)
    return {
      borrowed_by: '',
      borrowed_by_student: values.borrowed_by_student?.trim() ?? ''
    };
  return {
    borrowed_by:
      values.borrowed_by === RETURN_TOOL_VALUE
        ? ''
        : (values.borrowed_by ?? ''),
    borrowed_by_student: ''
  };
}

/** The person a tool is signed out to, or undefined while nobody has it. */
export function borrowerName(
  tool: { borrowed_by: string | null; borrowed_by_student: string | null },
  drivers: { id: string; full_name: string }[] | undefined
): string | undefined {
  if (tool.borrowed_by_student) return `${tool.borrowed_by_student} (student)`;
  return tool.borrowed_by
    ? drivers?.find((driver) => driver.id === tool.borrowed_by)?.full_name
    : undefined;
}
