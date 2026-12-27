import asyncio,sys
from common import *
from playwright.async_api import async_playwright
STUB='''window.claude={use:async n=>{if(n!=='sample')return null;const f=async(p,o)=>{window.__p=p;await new Promise(r=>setTimeout(r,120));return {text:o.images?'A bun.':JSON.stringify([{block:1,find:"It is actually the case that there is already",replace:"There is already",reason:"Padding"},{block:3,find:"made the decision not to",replace:'chosen "not" to',reason:"Shorter"}])}};f.limits=async()=>({images:true});return f}}'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME)
        c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.add_init_script(STUB); await pg.goto(URL); await pg.wait_for_timeout(700); ok=[0,0]; K=pg.keyboard
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:500])
        H=lambda:pg.evaluate("ed.getHTML().replaceAll('&nbsp;','_').replaceAll('\\u00a0','_').replaceAll('\\u2060','^')")
        btn=lambda n:pg.locator('sats-editor').get_by_role('button',name=n,exact=True)
        ui=lambda:pg.evaluate("[...ed.querySelectorAll('button,label,legend,.sats-count,.sats-message,[role=option],p.t')].filter(e=>!e.closest('.sats-text')).map(e=>(e.getAttribute('aria-label')||'')+' '+e.innerText+' '+(e.title||'')).join(' | ')")
        await pg.get_by_role('button',name='English',exact=True).click(); await pg.wait_for_timeout(200)
        check('texten bytt',await H(),lambda x:x.startswith('<h1>The café')); check('html lang',await pg.evaluate("[document.documentElement.lang,ed.querySelector('.sats-text').lang,ed.querySelector('.sats').lang]"),['en','en','en'])
        await btn('Typography').click(); await pg.wait_for_timeout(150); u=await ui(); check('inget svenskt kvar i panelen',u.replace('Familjen Grotesk',''),lambda x:not __import__('re').search('[åäöÅÄÖ]|Rubrik|Vikt',x)); print('      ',u[:300]); await pg.screenshot(path=SHOTS+'e1.png')
        await btn('Correct the typography').click(); await pg.wait_for_timeout(80); check('engelsk typografi',await H(),lambda x:'“We’ve been asked that many times”' in x and 'café — and' in x and '40–^50_minutes' in x); print('      ',await pg.locator('.sats-message').inner_text()); await btn('Typography').click()
        await btn('Review').click(); await btn('Plain language').click(); await pg.wait_for_timeout(400); check('engelskt uppdrag',await pg.evaluate("window.__p.startsWith('You are an editor going through a text in English')"),True); check('förslag',await pg.locator('.sats-count').inner_text(),'2 suggestions'); await pg.screenshot(path=SHOTS+'e2.png'); await btn('Accept all').click(); check('förslagets citattecken blir engelska',await H(),lambda x:'chosen “not” to' in x)
        await pg.evaluate("ed.getEditor().commands.setContent('<p></p>');ed.getEditor().commands.focus('end')"); await pg.wait_for_timeout(80); check('platshållare',await pg.evaluate("ed.querySelector('[data-placeholder]').dataset.placeholder"),'Write here, or press / to choose a block')
        await K.type('/fact'); await K.press('Enter'); await K.type('It\'s "so" -- 5% '); check('skriva',await H(),lambda x:'<aside><p>It’s “so” — 5%' in x)
        await pg.click('#word'); await pg.wait_for_timeout(100); check('kvitto',await pg.locator('.sats-message').inner_text(),lambda x:x.startswith('Pasted from Word. Removed: 10 Office tags') and '1 list was made into real lists.' in x); check('Word',await H(),lambda x:'It’s “on the wall” in the kitchen – <strong>read it</strong>' in x and '2–^3 trays, 30_×_40_cm' in x)
        await pg.get_by_role('button',name='Svenska',exact=True).click(); await pg.wait_for_timeout(150); check('egen text ligger kvar',await H(),lambda x:'It’s “so”' in x); check('men gränssnittet är svenskt',await btn('Typografi').count(),1); await pg.evaluate("ed.getEditor().commands.focus('end')"); await pg.wait_for_function("document.activeElement===ed.getEditor().view.dom"); await K.type(' "hej" '); check('och reglerna svenska',await H(),lambda x:'”hej”' in x)
        print(ok[0],'ok',ok[1],'fel ERR',errs); await b.close()
asyncio.run(main())
