import { contactUpdate, attach, extended, code, fieldEdits } from './barrel';
function handle(run: () => unknown) { return run(); }
function expectValid(value: unknown) { return value; }
async function readJson(req: Request) { return req.json(); }
export async function updateContact(req: Request) {
  return handle(async () => {
    const body = expectValid(contactUpdate.safeParse(await readJson(req)));
    return body;
  });
}
export function attachContact(req: Request) { return attach.parse(req.body); }
export function extendContact(req: Request) { return extended.parse(req.body); }
export function checkCode(req: Request) { return code.parse(req.body); }
export const withResponse = (req: Request, res: Response) => {
  const body = fieldEdits.parse(req.body);
  return res.json(body);
};
export const withoutResponse = (req: Request) => fieldEdits.parse(req.body);
export async function toProblem(res: Response) { return fieldEdits.safeParse(await res.json()); }
export async function toProblemAlias(res: Response) { const input = await res.json(); return fieldEdits.safeParse(input); }
export async function responseSibling(req: Request, res: Response) { const input = await req.json(); return fieldEdits.safeParse(input); }
