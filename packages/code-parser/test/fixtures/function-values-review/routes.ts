import 'example-runtime';
function requireAuth(req: any) { return req; }
function list(req: any) { return req; }
export function routes(app: any) { app.get('/orders', requireAuth, list); }
