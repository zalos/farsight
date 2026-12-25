import 'example-runtime';
import { formatOrder, allowOrder, compareOrders, saveOrder, onlyType, onlyText } from './functions';
export function plain(order: any) { return `${formatOrder(order)}`; }
export function tagged(order: any) { return tag`order ${formatOrder(order)}`; }
export function nested(order: any) { return `outer ${`inner ${formatOrder(order)}`}`; }
export function mapOrders(rows: any[]) { return rows.map(formatOrder); }
export function filterOrders(rows: any[]) { return rows.filter(allowOrder); }
export function eachOrder(rows: any[]) { return rows.forEach(saveOrder); }
export function someOrders(rows: any[]) { return rows.some(allowOrder); }
export function everyOrder(rows: any[]) { return rows.every(allowOrder); }
export function findOrder(rows: any[]) { return rows.find(allowOrder); }
export function reduceOrders(rows: any[]) { return rows.reduce(saveOrder); }
export function sortOrders(rows: any[]) { return rows.sort(compareOrders); }
export function thenOrder(promise: Promise<any>) { return promise.then(saveOrder); }
export function catchOrder(promise: Promise<any>) { return promise.catch(saveOrder); }
export function finallyOrder(promise: Promise<any>) { return promise.finally(saveOrder); }
export function flatOrders(rows: any[]) { return rows.flatMap(saveOrder); }
function register(callback: any) { registry.add(callback); }
export function registerOrder() { return register(saveOrder); }
export function objectValue() { return { save: saveOrder }; }
export function arrayValue() { return [saveOrder]; }
export function assignValue() { let callback; callback = saveOrder; return callback; }
export const handlers = { save: saveOrder };
export const callbacks = [saveOrder];
export const alias = saveOrder;
export { saveOrder as persistOrder };
export function SaveButton() { return <button onClick={saveOrder}>Save</button>; }
export function direct(order: any) { return saveOrder(order); }
export function shadow(rows: any[], formatOrder: any) { return rows.map(formatOrder); }
export function localShadow(rows: any[]) { const formatOrder = runtimeValue; return rows.map(formatOrder); }
export type Shape = ReturnType<typeof onlyType>;
export function text() {
  // onlyText(order) is prose, not a use of the function.
  return 'onlyText(order)';
}

import defaultFormat from './defaults';
import * as helpers from './barrel';
import { onlyTypeBarrel } from './type-barrel';
export function namespaceTemplate(order: any) { return `${helpers.formatOrder(order)}`; }
export function defaultCallback(rows: any[]) { return rows.map(defaultFormat); }
export function contextValue(rows: any[]) { return rows.map(formatOrder, saveOrder); }
export function initialValue(rows: any[]) { return rows.reduce(formatOrder, saveOrder); }
export function rejectedCallback(promise: Promise<any>) { return promise.then(saveOrder, allowOrder); }
export function callAndRegister(order: any) { saveOrder(order); register(saveOrder); }
export function reassigned(rows: any[]) { function callback(x: any) { return x; } callback = runtimeValue; return rows.map(callback); }
export function typeBarrel(rows: any[]) { return rows.map(onlyTypeBarrel); }
export function destructuredShadow(rows: any[], { formatOrder }: any) { return rows.map(formatOrder); }
export function nestedOwner(order: any) { function inner() { return `${formatOrder(order)}`; } return inner; }
export const initialText = `${formatOrder({})}`;
