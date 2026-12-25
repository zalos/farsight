import { save } from './helpers';
export function recurse(kids: any[]) { return kids.map(recurse); }
export function poll() { setTimeout(poll); }
export function control(kids: any[]) { return kids.map(save); }
