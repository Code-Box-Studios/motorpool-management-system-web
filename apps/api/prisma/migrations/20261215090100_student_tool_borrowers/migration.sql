-- Students borrow tools too. They have no account or driver row, so a student
-- borrower is a typed name beside the driver reference.
ALTER TABLE "tools" ADD COLUMN "borrowed_by_student" TEXT;

ALTER TABLE "tool_borrows" ADD COLUMN "student_name" TEXT,
ALTER COLUMN "borrower_id" DROP NOT NULL;

-- A tool is with one person at a time, and a borrow always names somebody.
ALTER TABLE "tools" ADD CONSTRAINT "tools_single_borrower_check"
  CHECK (num_nonnulls("borrowed_by", "borrowed_by_student") <= 1);
ALTER TABLE "tool_borrows" ADD CONSTRAINT "tool_borrows_single_borrower_check"
  CHECK (num_nonnulls("borrower_id", "student_name") = 1);
