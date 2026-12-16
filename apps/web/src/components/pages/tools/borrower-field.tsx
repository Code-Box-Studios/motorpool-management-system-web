import {
  Controller,
  useWatch,
  type Control,
  type FieldValues,
  type Path
} from 'react-hook-form';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import { RETURN_TOOL_VALUE, STUDENT_BORROWER_VALUE } from './borrower';

/** Who a tool is signed out to: a driver from the roster, or a named student. */
export default function BorrowerField<
  T extends FieldValues & {
    borrowed_by?: string;
    borrowed_by_student?: string;
  }
>({
  control,
  drivers,
  onReturn,
  returnNote
}: {
  control: Control<T>;
  drivers: { id: string; full_name: string }[] | undefined;
  /** Offers "None (returned)", for a tool that may already be out. */
  onReturn?: () => void;
  returnNote?: React.ReactNode;
}) {
  const borrower = useWatch({ control, name: 'borrowed_by' as Path<T> });
  return (
    <div className="flex flex-col gap-5">
      <Controller
        name={'borrowed_by' as Path<T>}
        control={control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="borrowed_by">Borrowed By</FieldLabel>
            <Select
              onValueChange={(value) => {
                field.onChange(value);
                if (value === RETURN_TOOL_VALUE) onReturn?.();
              }}
              value={field.value}
            >
              <SelectTrigger id="borrowed_by">
                <SelectValue placeholder="Select a driver or student" />
              </SelectTrigger>
              <SelectContent>
                {onReturn && (
                  <SelectItem value={RETURN_TOOL_VALUE}>
                    None (returned)
                  </SelectItem>
                )}
                <SelectItem value={STUDENT_BORROWER_VALUE}>
                  Student (enter name)
                </SelectItem>
                {drivers?.map((driver) => (
                  <SelectItem key={driver.id} value={driver.id}>
                    {driver.full_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {borrower === RETURN_TOOL_VALUE && returnNote}
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        )}
      />
      {borrower === STUDENT_BORROWER_VALUE && (
        <Controller
          name={'borrowed_by_student' as Path<T>}
          control={control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor="borrowed_by_student">
                Student Name *
              </FieldLabel>
              <Input
                {...field}
                id="borrowed_by_student"
                type="text"
                maxLength={120}
                autoComplete="off"
                aria-invalid={fieldState.invalid}
                placeholder="Enter the student’s full name"
              />
              {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
            </Field>
          )}
        />
      )}
    </div>
  );
}
