import { z } from 'zod';
export const Base = z.object({ id: z.string() });
export const EnumSchema = z.enum(['A', 'B']);
export const S = z.object({ name: z.string() });
export const extended = Base.extend({ note: z.string() });
export const rootConsumer = z.object({ A: z.string() }).parse(process.env).A.split(',');
export const baseConsumer = Base.parse(process.env).id.trim();
export const optionsValue = Base.keyof().options.map((value) => value.toLowerCase());
export const shapePredicate = Base.shape.id.isOptional();
export const describedPredicate = Base.describe('order').isOptional();
export const nullablePredicate = Base.isNullable();
export const asyncConsumer = Base.safeParseAsync(process.env).then((value) => value.success);
export const enumValue = z.enum(['A', 'B']).enum.A.toLowerCase();
export const asserted = z.object({ name: z.string() }).strict() as unknown as InputSchema;
const localChain = z.object({ name: z.string() }).strict();
const localSingle = z.object({ name: z.string() });
const unusedChain = z.object({ name: z.string() }).strict();
export function checkLocal(req: Request) { localChain.parse(req.body); return localSingle.parse(req.body); }
export function checkInside(req: Request) { const Inside = z.object({ name: z.string() }).strict(); return Inside.parse(req.body); }
