import * as pg from 'drizzle-orm/pg-core';
import { pgTable, text } from 'drizzle-orm/pg-core';
export const users = pg.pgTable('users', { id: pg.text('id') });
const notes = pg.pgTable('notes', { id: pg.text('id') });
export const orders = pgTable('orders', { id: text('id') });
