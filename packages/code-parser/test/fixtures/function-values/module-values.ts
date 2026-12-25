import { saveOrder } from './functions';
export const table = { a: saveOrder };
export const callbacks = [saveOrder];
export { saveOrder as persistOrder };
