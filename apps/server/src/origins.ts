/** The web pages that may call this server from a browser: those `CORS_ORIGIN` lists, or any where it is not set (production refuses to start without it). */

export function allowedOrigins(): true | string[] {
  const listed = process.env['CORS_ORIGIN'];
  return listed ? listed.split(',').map((origin) => origin.trim()) : true;
}

/** Whether a request may come from where it says it does: from no page at all, which is how a program calls, or from an allowed one. */
export function mayComeFrom(origin: string | undefined): boolean {
  const allowed = allowedOrigins();
  return origin === undefined || allowed === true || allowed.includes(origin);
}
