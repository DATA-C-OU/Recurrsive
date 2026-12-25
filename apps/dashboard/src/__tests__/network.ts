/** The real network, as it was before the tests' setup replaced `fetch`: for what a server in this process asks of another. */
export const networkFetch: typeof fetch = globalThis.fetch;
