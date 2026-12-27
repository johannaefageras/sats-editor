import asyncio,sys
from common import *
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME); c=await b.new_context(viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]; ok=[0,0]
        pg.on('pageerror',lambda e:errs.append(str(e)+(e.stack or '')[:300])); M=pg.mouse; K=pg.keyboard; W=pg.wait_for_timeout
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:500])
        await pg.goto(URL); await W(700); T=lambda t:pg.locator('.sats-text').first.get_by_text(t,exact=True).first
        async def grip(t): await T(t).hover(); await W(300); g=await pg.locator('.sats-grip').bounding_box(); return g['x']+13,g['y']+14
        cdp=await c.new_cdp_session(pg)
        for n in (40,500):
            await pg.evaluate("n=>{ed.getEditor().commands.setContent(Array.from({length:n},(_,i)=>`<p>rad ${i}</p>`).join(''));scrollTo(0,0)}",n); await W(300); x,y=await grip('rad 2'); await cdp.send('Emulation.setCPUThrottlingRate',{'rate':4})
            await M.move(x,y); await M.down(); await pg.evaluate("window.__f=[];window.__on=true;(function f(t){__f.push(t);if(__on)requestAnimationFrame(f)})(performance.now())")
            for i in range(60): await M.move(x+3,y+8*i); await W(8)
            await M.up(); await W(500); f=await pg.evaluate("(()=>{__on=false;const d=__f.slice(2).map((t,i)=>t-__f[i+1]).sort((a,b)=>a-b);return {rutor:d.length,median:+d[d.length>>1].toFixed(1),p95:+d[Math.floor(d.length*.95)].toFixed(1),max:+d.at(-1).toFixed(1)}})()"); await cdp.send('Emulation.setCPUThrottlingRate',{'rate':1}); print('       ',n,'block, 4x långsammare dator:',f)
        # gripa igen direkt, avbryta, dubbla
        await pg.evaluate("ed.getEditor().commands.setContent('<p>ett</p><p>två</p><p>tre</p><p>fyra</p>');scrollTo(0,0)"); await W(300); x,y=await grip('fyra'); await M.move(x,y); await M.down(); await M.move(x,y-200,steps=5); await M.up(); await W(40); g=await pg.locator('.sats-grip').bounding_box()
        await W(60); g=await pg.locator('.sats-grip').bounding_box(); await M.move(g['x']+13,g['y']+14); await M.down(); await M.move(g['x']+13,g['y']+300,steps=5); await M.up(); await W(500); check('grepp igen innan det landat',await pg.evaluate("ed.getHTML()"),'<p>ett</p><p>två</p><p>tre</p><p>fyra</p>'); check('inget lyft kvar',await pg.locator('.sats-lift').count(),0)
        x,y=await grip('två'); await M.move(x,y); await M.down(); await M.move(x,y+90,steps=5); await K.press('Escape'); await W(40); mid=await pg.locator('.sats-lift').count(); await M.up(); await W(400); check('Escape: glider hem',[mid,await pg.evaluate("ed.getHTML()"),await pg.locator('.sats-lift').count(),await pg.evaluate("getComputedStyle(ed.querySelector('.sats-text').children[1]).opacity")],[1,'<p>ett</p><p>två</p><p>tre</p><p>fyra</p>',0,'1'])
        await T('tre').click(); await K.press('Alt+Shift+ArrowUp'); await W(60); d=await pg.evaluate("[...ed.querySelector('.sats-text').children].map(e=>getComputedStyle(e).transform!=='none')"); await W(400); check('tangentbordet glider också',d,lambda v:sum(v)==2); check('och stannar',await pg.evaluate("[...ed.querySelector('.sats-text').children].map(e=>getComputedStyle(e).transform).join()"),'none,none,none,none')
        await pg.evaluate("window.__n=0;ed.addEventListener('change',()=>__n++)"); x,y=await grip('ett'); await M.move(x,y); await M.down(); await M.move(x,y+70,steps=8); await W(200); check('dra ändrar ingenting i texten förrän man släpper',await pg.evaluate("__n"),0); await M.up(); await W(400); check('en ändring',await pg.evaluate("__n"),1)
        # utseende
        await pg.evaluate("ed.getEditor().commands.setContent('<ol start=\"4\"><li>a</li><li>b<ul><li>inne</li></ul></li><li>c</li></ol><aside><p>ruta</p></aside><table><tr><th>Vara</th><th>Pris</th></tr><tr><td>Bulle</td><td>35 kr</td></tr></table><p>'+'lång '.repeat(900)+'</p>');scrollTo(0,0)"); await W(300)
        for i,(t,dy) in enumerate((('b',40),('inne',30),('ruta',40),('Bulle',40))):
            x,y=await grip(t); await M.move(x,y); await M.down(); await M.move(x+20,y+dy,steps=5); await W(260); await pg.screenshot(path=f'{SHOTS}h{i}.png',clip={'x':180,'y':190,'width':840,'height':420}); await K.press('Escape'); await M.up(); await W(350)
        x,y=(await pg.locator('.sats-text').first.locator('p').last.bounding_box()).values().__iter__().__next__(),0
        q=await pg.locator('.sats-text').first.locator('p').last.bounding_box(); await M.move(q['x']+60,q['y']+15); await W(300); g=await pg.locator('.sats-grip').bounding_box(); await M.move(g['x']+13,g['y']+14); await M.down(); await M.move(g['x']+20,g['y']-60,steps=5); await W(260); await pg.screenshot(path=SHOTS+'h4.png',clip={'x':180,'y':190,'width':840,'height':700}); await K.press('Escape'); await M.up(); await W(300)
        await T('ruta').hover(); await W(250); await pg.locator('.sats-grip').click(); await W(300); await pg.screenshot(path=SHOTS+'h5.png',clip={'x':0,'y':190,'width':840,'height':600})
        print(ok[0],'ok',ok[1],'fel',errs); await b.close()
asyncio.run(main())
