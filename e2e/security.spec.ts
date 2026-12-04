import { expect, test } from '@playwright/test';
import { login, NWC_FIXTURE, uploadFile } from './helpers';

// A leader can write any text into their own draft_xml through the API (bypassing the upload checks).
// Verovio must not interpret it as MEI (which can embed raw SVG), and nothing it outputs may run script.
const MEI = `<?xml version="1.0" encoding="UTF-8"?>
<mei xmlns="http://www.music-encoding.org/ns/mei" meiversion="5.0"><meiHead><fileDesc><titleStmt><title>x</title></titleStmt><pubStmt/></fileDesc></meiHead>
<music><body><mdiv><score><scoreDef><staffGrp><staffDef n="1" lines="5" clef.shape="G" clef.line="2"/></staffGrp>
<pgHead><fig><svg xmlns="http://www.w3.org/2000/svg"><image href="x" onerror="window.__pwned=1"/></svg></fig></pgHead></scoreDef>
<section><measure n="1"><staff n="1"><layer n="1"><note pname="c" oct="4" dur="1"/></layer></staff></measure></section></score></mdiv></body></music></mei>`;

test('a published MEI document with embedded SVG runs no script on the share link', async ({ page }) => {
  await login(page);
  await uploadFile(page, NWC_FIXTURE);
  const id = page.url().split('/edit/')[1].split('?')[0];
  const run = (action: 'plant' | 'delete') =>
    page.evaluate(
      async ({ id, xml, action }) => {
        // @ts-expect-error resolved by the Vite dev server in the browser
        const { supabase } = await import('/src/data/supabase.ts');
        if (action === 'delete') return (await supabase.from('scores').delete().eq('id', id)).error?.message ?? null;
        const up = await supabase.from('scores').update({ draft_xml: xml }).eq('id', id);
        if (up.error) return up.error.message;
        const pub = await supabase.rpc('publish_score', { score_id: id });
        if (pub.error) return pub.error.message;
        return (await supabase.from('scores').select('share_slug').eq('id', id).single()).data.share_slug as string;
      },
      { id, xml: MEI, action },
    );
  const slug = await run('plant');
  try {
    expect(slug).toMatch(/^[\w-]+$/);
    // opened by a logged-in leader: the worst case, their session is in localStorage
    await page.goto(`/s/${slug}`);
    await page.waitForTimeout(4000);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(await page.locator('[onerror]').count()).toBe(0);
    await expect(page.locator('.score-status.error')).toBeVisible();
  } finally {
    expect(await run('delete')).toBeNull();
  }
});
