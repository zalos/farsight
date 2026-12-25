import { S } from './schemas';
import http from 'axios';
function handle(run: () => unknown) { return run(); }
function expectValid(value: unknown) { return value; }
async function readJson(req: Request) { return req.json(); }
async function readBody(res: Response) { return res.json(); }
function loadConfig() { return { name: 'example' }; }
export async function responseCatch(res: Response) { return S.safeParse(await res.json().catch(() => null)); }
export async function responseLet(res: Response) { let body; try { body = await res.json(); } catch {} return S.parse(body); }
export async function responseText(res: Response) { return S.parse(JSON.parse(await res.text())); }
export async function responseClone(res: Response) { return S.parse(await res.clone().json()); }
export function responseThen(res: Response) { return res.json().then(j => S.safeParse(j)); }
export async function responseDestructure(res: Response) { const { error } = await res.json(); return S.parse(error); }
export async function responseHelper(res: Response) { return S.parse(await readBody(res)); }
export async function responseUnion(res: Response | undefined) { return S.parse(await res.json()); }
export function configCall(req: Request, res: Response) { return S.parse(loadConfig()); }
export function configEnv(req: Request, res: Response) { return S.parse(process.env); }
export async function fetched(req: Request, res: Response) { const r = await fetch(req.url); return S.parse(await r.json()); }
export async function fetchThen(req: Request, res: Response) { return S.parse(await fetch(req.url).then(r => r.json())); }
export async function axiosData(req: Request, res: Response) { const up = await http.get(req.url); return S.parse(up.data); }
export function sibling(req: Request, res: Response) { return S.parse(req.body); }
export function wrapped(req: Request, res: Response) { return handle(async () => expectValid(S.safeParse(await readJson(req)))); }
export async function requestLet(req: Request, res: Response) { let body; body = await req.json(); return S.parse(body); }
export function requestDestructure(req: Request, res: Response) { const { body } = req; return S.parse(body); }
export function requestThen(req: Request, res: Response) { return req.json().then(body => S.parse(body)); }
export async function noResponseControl(reply: unknown) { return S.parse(await reply.json()); }
export async function parsedAsync(req: Request) { return S.parseAsync(req.body); }
export async function safeAsync(req: Request) { return S.safeParseAsync(req.body); }
export async function axiosCall(req: Request, res: Response) { const up = await http(req.url); return S.parse(up.data); }
