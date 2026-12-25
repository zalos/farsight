import { save } from './helpers';
import { client } from './client';
class Orders { format(value: any) { return value; } find(callback: any) { return callback; } }
const custom = { filter(callback: any) { return callback; } };
export function classFind(svc: Orders) { return svc.find(save); }
export function objectFilter() { return custom.filter(save); }
export function importedThen() { return client.then(save); }
export function arrayControl(rows: any[]) { return rows.map(save); }
export function promiseControl(p: Promise<any>) { return p.then(save); }

import { rows } from './rows';
export function importedArrayControl() { return rows.map(save); }

export function templateMethod(svc: Orders) { return `${svc.format(2)}`; }
import { client as foreignClient } from 'example-runtime';
export function externalThen() { return foreignClient.then(save); }
import { format } from './helpers';
export function sameLine(svc: Orders, rows: number[]) { svc.find(save); return rows.find(format); }
