import { http } from 'msw';
import { requireRole } from './auth';
export function orderHandlers(db: any) {
  return [
    http.get('/orders', ({ request }) => { requireRole(request, ['app.reviewer']); }),
    http.post('/orders/:id/approve', ({ request }) => { requireRole(request, ['app.approver']); }),
  ];
}
