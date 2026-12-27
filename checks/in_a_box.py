import asyncio,sys
from common import *
from playwright.async_api import async_playwright
HTML='''<!DOCTYPE html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="data:text/css,.table{width:100%25;border:9px solid red}"><body style="margin:0"><header style="height:60px;background:#ddd">Admin</header><div id="box" style="height:420px;overflow:auto;border:1px solid"><sats-editor pinned></sats-editor></div><p style="height:900px">rest</p><script type="module" src="/sats.js"></script></body></html>'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME); c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':900,'height':700}); pg=await c.new_page(); errs=[]; ok=[0,0]
        pg.on('pageerror',lambda e:errs.append(str(e))); await pg.route('**/box.html',lambda r:r.fulfill(body=HTML,content_type='text/html'))
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:300])
        await pg.goto(URL+'box.html'); await pg.wait_for_timeout(500); W=lambda ms:pg.wait_for_timeout(max(ms,340) if MO and ms>30 else ms)
        await pg.evaluate("window.ed=document.querySelector('sats-editor');ed.getEditor().commands.setContent(Array.from({length:40},(_,i)=>`<p>row ${i}</p>`).join(''))"); await W(150)
        check('pinned som attribut, på engelska',await pg.locator('.sats-bar button').evaluate_all("b=>b.map(x=>x.ariaLabel||x.textContent)"),['Text','Bold','Italic','Link','Bulleted list','Numbered list','Quote','Fact box','Table','Undo','Redo','Unpin the menu'])
        T=lambda t:pg.locator('.sats-text').get_by_text(t,exact=True).first
        await T('row 1').hover(); await W(120); g=await pg.locator('.sats-grip').bounding_box(); await pg.mouse.move(g['x']+13,g['y']+14); await pg.mouse.down(); await pg.mouse.move(g['x']+60,g['y']+60); await pg.mouse.move(300,462,steps=3)
        await W(700); s=await pg.evaluate("[document.getElementById('box').scrollTop,scrollY]"); check('rutan rullar, inte sidan',s,lambda x:x[0]>100 and x[1]==0); await pg.screenshot(path=SHOTS+'x1.png')
        await pg.keyboard.press('Escape'); await pg.mouse.up(); await W(80)
        await T('row 20').scroll_into_view_if_needed(); await T('row 20').hover(); await W(120); await pg.locator('.sats-grip').click(); await W(150); q=await pg.locator('.sats-unit').bounding_box(); check('menyn kapas inte av rutan',q['y']>=0 and q['y']+q['height']<=700 and q['height']>300,True); await pg.screenshot(path=SHOTS+'x2.png')
        check('engelsk blockmeny',await pg.locator('.sats-unit button').all_inner_texts(),['Text','Title','Heading','Subheading','Fact box','Quote','Bulleted list','Numbered list','Code','Move up','Move down','Duplicate','Delete'])
        print(ok[0],'ok',ok[1],'fel',errs); await b.close()
asyncio.run(main())
