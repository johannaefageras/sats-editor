import asyncio,sys
from common import *
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME)
        c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.add_init_script(STUB); await pg.goto(URL); await pg.wait_for_timeout(700)
        H=lambda:pg.evaluate("ed.getHTML().replaceAll('\\u00a0','_').replaceAll('&nbsp;','_').replaceAll('\\u2060','^')")
        ok=[0,0]
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:400])
        async def clear(html='<p></p>'):
            await pg.evaluate("h=>{const e=ed.getEditor();e.commands.setContent(h);e.commands.focus('end')}",html); await pg.wait_for_function("document.activeElement===ed.getEditor().view.dom"); await pg.wait_for_timeout(40)
        K=pg.keyboard
        await clear(); await K.type('/rub'); await pg.wait_for_timeout(80); await pg.screenshot(path=SHOTS+'t1.png')
        check('/ filtrerar',await pg.locator('.sats-slash [role=option]').all_inner_texts(),lambda x:x[:2]==['Titel','Rubrik'] and 'Citat' not in x)
        await K.press('ArrowDown'); await K.press('Enter'); await K.type('Hej "du"'); check('/ + Enter ger rubrik',await H(),'<h2>Hej ”du”</h2>')
        await K.press('Enter'); await K.type('/fakta'); await K.press('Enter'); await K.type('5% rabatt '); check('faktaruta',await H(),lambda x:'<aside><p>5_% rabatt' in x)
        await clear(); await K.type('och/eller 1/2'); check('/ mitt i ord öppnar inget',await pg.locator('.sats-slash').count(),0)
        await clear(); await K.type('/'); await pg.wait_for_timeout(50); await K.press('Escape'); await pg.wait_for_timeout(50); check('Escape stänger',await pg.locator('.sats-slash').count(),0); check('och / står kvar',await H(),'<p>/</p>')
        await clear(); await K.type('/punkt'); await K.press('Enter'); await K.type('Ett'); await K.press('Enter'); await K.type('Två'); check('punktlista',await H(),'<ul><li><p>Ett</p></li><li><p>Två</p></li></ul>')
        await clear('<p>Hej fina du</p>'); await pg.get_by_text('Hej fina du').dblclick(position={'x':60,'y':12}); await pg.wait_for_timeout(120); await pg.screenshot(path=SHOTS+'t2.png')
        check('menyn syns vid markering',await pg.locator('.sats-bubble').is_visible(),True)
        await pg.get_by_role('button',name='Fet',exact=True).click(); check('fet',await H(),'<p>Hej <strong>fina</strong> du</p>')
        await pg.get_by_role('button',name='Länk',exact=True).click(); await K.type('inte en adress'); await K.press('Enter'); await pg.wait_for_timeout(50)
        check('fel adress sägs ifrån',await pg.locator('.sats-bubble form p').inner_text(),lambda x:'exempel.se' in x)
        await K.press('Control+a'); await K.type('a.se/x'); await K.press('Enter'); check('länk',await H(),'<p>Hej <a href="https://a.se/x"><strong>fina</strong></a> du</p>')
        await pg.get_by_role('button',name='Brödtext',exact=True).click(); await pg.locator('.sats-kinds').get_by_role('button',name='Rubrik',exact=True).click(); check('byta block i menyn',await H(),lambda x:x.startswith('<h2>'))
        await clear('<p>a</p>'); await pg.click('#word'); await pg.wait_for_timeout(100); check('Word',await H(),lambda x:'<h2>Att ta med</h2><p>Listan ”hänger” i köket – <strong>läs den</strong>.</p><ul><li><p>2_kg mjöl</p></li><li><p>1–^2 plåtar, 30_×_40_cm</p></li></ul>' in x); print('      ',await pg.locator('.sats-message').inner_text())
        await pg.click('#again'); await pg.wait_for_timeout(100); orig=await H()
        await pg.get_by_role('button',name='Granska',exact=True).click(); await pg.fill('[id$=own]','gör den kortare'); await K.press('Enter'); await pg.wait_for_timeout(400)
        check('eget uppdrag når modellen',await pg.evaluate("window.__prompt.includes('gör den kortare')"),True); check('fyra förslag',await pg.locator('.sats-count').inner_text(),'4 förslag'); check('export orörd',await H(),orig)
        await pg.locator('.sats-yes').first.click(); check('godkänna ett',await H(),lambda x:'<p>Det är redan kö när' in x); check('tre kvar',await pg.locator('.sats-count').inner_text(),'3 förslag')
        await pg.locator('.sats-no').first.click(); await pg.get_by_role('button',name='Godkänn alla').click(); check('resten',await H(),lambda x:'inom loppet av' in x and 'Hon tänker inte baka mer.' in x and 'kanelbullar:' in x)
        await K.press('Control+z'); check('ångra tar tillbaka alla på en gång',await H(),lambda x:'kanel bullar' in x and 'Det är redan kö' in x)
        await pg.get_by_role('button',name='Typografi',exact=True).click(); await pg.get_by_role('button',name='Rätta typografin i texten').click(); await pg.wait_for_timeout(50); check('rätta typografin',await pg.locator('.sats-message').inner_text(),lambda x:'rättade' in x); print('      ',await pg.locator('.sats-message').inner_text())
        await pg.locator('[id$=heading-wght]').evaluate("e=>{e.value=300;e.dispatchEvent(new Event('input',{bubbles:true}))}"); await pg.wait_for_timeout(60)
        check('reglaget ändrar rubriken',await pg.evaluate("getComputedStyle(ed.querySelector('h1')).fontWeight"),'300')
        await pg.click('[data-out=css]'); await pg.wait_for_timeout(200); css=await pg.inner_text('#out'); check('och cssen',css,lambda x:'font-weight: 300;' in x)
        # samma css på en vanlig sida ska ge samma utseende
        same=await pg.evaluate("""()=>{const f=document.createElement('div');f.className='sats-text';f.innerHTML=ed.getHTML();const s=document.createElement('style');s.textContent=ed.getCSS();document.head.append(s);const src=ed.getEditor().view.dom;f.style.width=src.getBoundingClientRect().width+'px';document.body.append(f);const k=['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','marginTop','marginBottom','fontVariationSettings','paddingTop'];const A=[...src.querySelectorAll('*')],B=[...f.querySelectorAll('*')];const out=[];if(A.length!==B.length)out.push(['antal',A.length,B.length]);A.forEach((a,i)=>{const x=getComputedStyle(a),y=B[i]&&getComputedStyle(B[i]);if(y)k.forEach(p=>{if(x[p]!==y[p])out.push([a.tagName,p,x[p],y[p]])})});const h=[src.getBoundingClientRect().height,f.getBoundingClientRect().height];f.remove();s.remove();return [out.slice(0,8),h]}""")
        check('färdig sida ser likadan ut',same,lambda x:not x[0] and abs(x[1][0]-x[1][1])<2)
        print(ok[0],'ok',ok[1],'fel'); print('ERR',errs)
        await pg.set_viewport_size({'width':390,'height':844}); await pg.emulate_media(color_scheme='dark'); await pg.reload(); await pg.wait_for_timeout(700); print('bredd',await pg.evaluate('document.documentElement.scrollWidth')); await pg.screenshot(path=SHOTS+'t3.png')
        await pg.get_by_role('button',name='Typografi',exact=True).click(); await pg.wait_for_timeout(200); await pg.screenshot(path=SHOTS+'t4.png',full_page=True)
        await b.close()
asyncio.run(main())
