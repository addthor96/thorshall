import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import workspace from "../netlify/functions/owner-space.mjs";
import stats from "../netlify/lib/stats-auth.js";
import route from "../netlify/lib/owner-route.js";
import templates from "../netlify/lib/render-hall.cjs";

process.env.STATS_SESSION_SECRET = randomBytes(32).toString("hex");
const published = {deploy:{context:"production",published:true}};
const url = "https://thorshall.gg" + route.ownerPath();
const page = (path, who, context = published) => workspace(new Request(path, {
  headers: who ? {cookie:stats.sessionCookie(who).split(";")[0]} : {}
}), context);

test("only an owner on the production route gets private HTML",async()=>{
  assert.match(route.ownerPath(),/^\/r\/[0-9a-f]{40}$/);
  for (const path of [url,url+"?view=hunts"]) {
    for(const response of [await page(path),await page(path,"t1"),await page(path,"admin",{deploy:{context:"deploy-preview",published:false}})]) {
      assert.equal(response.status,404);
      assert.equal(response.headers.get("location"),null);
      assert.doesNotMatch(await response.text(),/OWNER WORKSPACE|Hunt manager|\/r\//);
    }
    const res=await page(path,"admin"), html=await res.text();
    assert.equal(res.status,200);
    assert.match(res.headers.get("cache-control"),/no-store/);
    assert.ok(html.includes(templates.header("admin")));
    assert.ok(html.includes(route.ownerPath()));
    assert.doesNotMatch(html,/%%OWNER_PATH%%|<!--hall:admin-header-->|href="\/admin["?\/]/);
  }
  for(const wrong of ["https://thorshall.gg/admin","https://thorshall.gg/.netlify/functions/admin-dashboard",url+"x",url.replace("thorshall.gg","example.test")])assert.equal((await page(wrong,"admin")).status,404);
});

test("the public menu never contains a private link or a hardcoded admin destination",()=>{
  for(const name of templates.pages) {
    const source=fs.readFileSync(name+".html","utf8");
    assert.ok(!source.includes(route.ownerPath()));
    assert.match(source,/<\/details><button type="button" id="th-admin" hidden>/);
    assert.doesNotMatch(source,/href="\/admin["?\/]/);
  }
  const nav=fs.readFileSync("assets/hall-nav.js","utf8");
  assert.match(nav,/location.assign\(grant.path\)/);
  assert.ok(!nav.includes(route.ownerPath()));
  const info=fs.readFileSync("info.html","utf8");
  assert.match(info,/gamblingtherapy.org/);
  assert.doesNotMatch(info,/hg-basics|Watch the wallet videos|Gambling can lead to financial loss|hg-note/);
  assert.equal((info.match(/data-wallet-video=/g)||[]).length,2);
});
