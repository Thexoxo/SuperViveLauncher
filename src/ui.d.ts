// UI files are imported as text and embedded in the executable.
declare module "*.html" { const s: string; export default s; }
declare module "*.css" { const s: string; export default s; }
