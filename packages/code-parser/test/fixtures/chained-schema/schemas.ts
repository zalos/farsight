import { z } from 'zod';
import { base } from './base';
const MSG = 'Provide contact details';
function masked(value: string) { return value.includes('*'); }
export const contactUpdate = z
  .object({ email: z.email().max(254).refine((v) => !masked(v), MSG).optional(), mobile: z.string().trim().min(1) })
  .refine((v) => v.email || v.mobile, MSG);
export const attach = z.object({ id: z.string() }).strict();
export const extended = base.extend({ note: z.string() });
export const code = z.string().regex(/^[A-Z]{3}$/);
export const fieldEdits = z.object({ label: z.string() });
const unusedSchema = z.object({ label: z.string() }).strict();
export const query = db.select().from(contacts).where({ active: true });
