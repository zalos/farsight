import 'example-runtime';
function plain() {}
export { plain };
function aliased() {}
export { aliased as renamed };
function defaulted() {}
export default defaulted;
function assigned() {}
const alias = assigned;
