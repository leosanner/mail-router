/** Vite's `?raw` imports: `.eml` fixtures load as their exact text. */
declare module "*?raw" {
  const content: string;
  export default content;
}
