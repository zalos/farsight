import {Store} from './repository'; export class MemoryStore implements Store {
      rows = new Map(); updateOrder(id: string, from: string, patch: any) { const row = this.rows.get(id);
      if(row.status !== from) throw new Error('changed'); Object.assign(row, patch); } }
