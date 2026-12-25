import { z } from 'zod';
const DefaultOnly = z.object({ name: z.string() }).strict();
export default DefaultOnly;
