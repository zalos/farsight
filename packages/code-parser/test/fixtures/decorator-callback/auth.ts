/** @guard The caller is signed in */
export function requireSignedIn(req: any) { if (!req.user) throw new Error('Sign in first'); }
export function readUser(req: any) { requireSignedIn(req); return req.user; }
export class RolesGuard { canActivate() { return true; } }
