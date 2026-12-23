export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'sdk' || specifier === 'sdk/db') {
    return { url: new URL('./sdk-stub.mjs', import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
