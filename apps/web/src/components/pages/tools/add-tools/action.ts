// src/components/pages/tools/add-tools/action.ts
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useCreateTool } from '@/lib/mutation/tools';
import type { NewTool } from '@/lib/types';
import { TOOL_STATUS } from '@/lib/enums';
import { borrowerFields, borrowerShape, requireStudentName } from '../borrower';

const toolSchema = z
  .object({
    name: z.string().min(1, 'Name is required'),
    description: z.string().optional(),
    status: z.enum(Object.values(TOOL_STATUS) as [string, ...string[]]),
    ...borrowerShape,
    borrowed_date: z.string().optional(),
    estimated_return_date: z.string().optional(),
    image: z.instanceof(File).optional()
  })
  .superRefine(requireStudentName);

export type ToolFormData = z.infer<typeof toolSchema>;

export const useToolForm = () => {
  return useForm<ToolFormData>({
    resolver: zodResolver(toolSchema),
    defaultValues: {
      name: '',
      description: '',
      status: 'available',
      borrowed_by: '',
      borrowed_by_student: '',
      borrowed_date: '',
      estimated_return_date: ''
    }
  });
};

export const useAddToolAction = () => {
  const createTool = useCreateTool();

  const addTool = async (data: ToolFormData) => {
    const { image, ...tool } = data;
    const borrower = borrowerFields(tool);
    const toolData = {
      ...tool,
      description: tool.description || null,
      borrowed_by: borrower.borrowed_by || null,
      borrowed_by_student: borrower.borrowed_by_student || null,
      borrowed_date: tool.borrowed_date || null,
      estimated_return_date: tool.estimated_return_date || null
    };
    await createTool.mutateAsync({
      tool: toolData as Omit<NewTool, 'image'>,
      file: image
    });
  };

  return { addTool, isLoading: createTool.isPending };
};
