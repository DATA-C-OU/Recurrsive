// @vitest-environment node
/** The picture a link to a page is shown with, drawn as the build draws it. */
import { describe, expect, it } from 'vitest';
import { GET } from '@/app/preview/[...path]/route';
import { PRODUCT } from '@/lib/product';

const drawn = (...path: string[]) => GET(new Request(PRODUCT.site), { params: Promise.resolve({ path }) });

describe('the picture of a link', () => {
  it('is a PNG at the size every service shows, for a page and for a rule', async () => {
    for (const path of [['index.png'], ['docs', 'architecture.png'], ['docs', 'rules', 'security', 'sql-built-from-input.png']]) {
      const answer = await drawn(...path);
      expect(answer.headers.get('content-type')).toBe('image/png');
      const png = Buffer.from(await answer.arrayBuffer());
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], path.join('/')).toEqual([1200, 630]);
    }
  });

  it('is there for the pages of the site alone', async () => {
    expect((await drawn('nothing.png')).status).toBe(404);
  });
});
