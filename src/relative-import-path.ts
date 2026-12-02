// A shared platform-neutral path is resolved relative to the importing file.
// The compiler's in-memory module loader is responsible for final validation.
export function relativeImportPath(importer: string, target: string): string {
  const from = importer.split('/').slice(0, -1);
  const to = target.split('/');
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return [...from.slice(common).map(() => '..'), ...to.slice(common)].join('/');
}
