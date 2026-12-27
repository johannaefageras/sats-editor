import asyncio,sys
from common import *
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME); c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':390,'height':844},has_touch=True,is_mobile=True,device_scale_factor=2,color_scheme='dark'); await c.route('**/*',route); pg=await c.new_page(); errs=[]; ok=[0,0]
        pg.on('pageerror',lambda e:errs.append(str(e)))
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:500])
        await pg.goto(URL); await pg.wait_for_timeout(800); cdp=await c.new_cdp_session(pg); W=lambda ms:pg.wait_for_timeout(max(ms,340) if MO and ms>30 else ms)
        H=lambda:pg.evaluate("ed.getHTML()")
        await pg.evaluate("ed.getEditor().commands.setContent('<h2>ett</h2><p>två</p><ul><li>a</li><li>b</li></ul><p>tre</p>');ed.scrollIntoView()"); await W(200)
        T=lambda t:pg.locator('.sats-text').get_by_text(t,exact=True).first
        check('inget handtag innan man rört texten',await pg.locator('.sats-margin.sats-here').count(),0)
        await T('två').tap(); await W(250); check('syns efter tryck',await pg.locator('.sats-margin.sats-here').count(),1); await pg.screenshot(path=SHOTS+'u1.png')
        async def drag(to,half):
            g=await pg.locator('.sats-grip').bounding_box(); x,y=g['x']+13,g['y']+14; q=await T(to).bounding_box(); y2=q['y']+q['height']*half; y0=await pg.evaluate("scrollY")
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
            for i in range(1,9): await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+i*8,'y':y+(y2-y)*i/8}]}); await W(16)
            await pg.screenshot(path=SHOTS+'u2.png'); await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]}); await W(150); return await pg.evaluate("scrollY")-y0
        s=await drag('tre',0.9); check('dra med fingret, sidan står still',[await H(),abs(s)<2],['<h2>ett</h2><ul><li><p>a</p></li><li><p>b</p></li></ul><p>tre</p><p>två</p>',True])
        await T('b').tap(); await W(250); await drag('a',0.1); check('listpunkt med fingret',await H(),lambda x:'<li><p>b</p></li><li><p>a</p></li>' in x)
        await pg.locator('.sats-grip').tap(); await W(250); check('tryck öppnar menyn',await pg.locator('.sats-unit').count(),1); await pg.screenshot(path=SHOTS+'u3.png'); await pg.touchscreen.tap(350,600); await W(150); check('tryck utanför stänger',await pg.locator('.sats-unit').count(),0)
        await T('ett').tap(); await W(200); await pg.locator('.sats-plus').tap(); await W(200); check('plus med fingret',await pg.locator('.sats-slash [role=option]').count(),lambda n:n>8); await pg.locator('.sats-slash [role=option]').get_by_text('Citat').tap(); await W(150); check('citat under rubriken',await pg.evaluate("ed.getEditor().getHTML()"),lambda x:x.startswith('<h2>ett</h2><blockquote><p></p></blockquote>'))
        await pg.locator('.sats-command').tap(); await W(250); check('palett utan tangentbord',await pg.locator('.sats-palette').count(),1); await pg.screenshot(path=SHOTS+'u4.png')
        print(ok[0],'ok',ok[1],'fel',errs); await b.close()
asyncio.run(main())
