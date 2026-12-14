import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { opDay, ownerPlanOf } from '../public/core.js';

test('campaign controls on all seven days in day and week views', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const rowHtml = runInNewContext(app.slice(app.indexOf('const dailyLabels ='), app.indexOf('function opDayCard'))+'\nopBlockRow', {esc:String});
  const plan = ownerPlanOf(null);
  const data = {today:'2026-12-16',campaigns:{renew:3,trial:4,expired:2}};
  for (let d=14; d<=20; d++) {
    const date='2026-12-'+d;
    const block=opDay(plan,date).find(b=>b.id==='routine26-renew');
    for (const compact of [true,false]) {
      const html=rowHtml(block,{date},data,compact);
      assert.equal(html.match(/data-act="daily-send"/g)?.length,3);
      assert.match(html,/Sends now/);
      assert.equal(html.match(/Once per Bangkok day/g)?.length,3);
      assert.match(html,/Refresh from Customers/);
      assert.doesNotMatch(rowHtml({...block,id:'other'},{date},data,compact),/daily-send/);
    }
  }
});
