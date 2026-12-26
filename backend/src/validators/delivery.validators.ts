import { z } from 'zod';

const optionalIsoDate = z
  .string()
  .datetime({ offset: true })
  .optional()
  .or(z.string().datetime().optional())
  .or(z.literal('').transform(() => undefined));

const optionalNotes = z
  .string()
  .trim()
  .max(500)
  .optional()
  .or(z.literal('').transform(() => undefined));

export const assignDeliverySchema = z.object({
  assignedStaffId: z.string().uuid('Invalid staff user ID.'),
  scheduledAt: optionalIsoDate,
  notes: optionalNotes,
});

export const scheduleDeliverySchema = z.object({
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  assignedStaffId: z.string().uuid().nullable().optional(),
  notes: optionalNotes,
});

export const updateDeliveryStatusSchema = z.object({
  deliveryStatus: z.enum([
    'SCHEDULED',
    'DISPATCHED',
    'IN_TRANSIT',
    'DELIVERED',
    'FAILED',
    'CANCELLED',
  ]),
  notes: optionalNotes,
});

export const rescheduleDeliverySchema = z.object({
  scheduledAt: optionalIsoDate,
  assignedStaffId: z.string().uuid().nullable().optional(),
  notes: optionalNotes,
});

export type AssignDeliveryInput = z.infer<typeof assignDeliverySchema>;
export type ScheduleDeliveryInput = z.infer<typeof scheduleDeliverySchema>;
export type UpdateDeliveryStatusInput = z.infer<typeof updateDeliveryStatusSchema>;
export type RescheduleDeliveryInput = z.infer<typeof rescheduleDeliverySchema>;
