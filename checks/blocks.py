import asyncio,sys
from common import *
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME); c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.add_init_script(STUB); await pg.goto(URL); await pg.wait_for_timeout(800); ok=[0,0]; K=pg.keyboard; M=pg.mouse
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:500])
        H=lambda:pg.evaluate("ed.getHTML().replaceAll('&nbsp;','_').replaceAll('\\u00a0','_').replaceAll('\\u2060','^').replace(/<\\/?tbody>/g,'')")
        W=lambda ms=90:pg.wait_for_timeout(max(ms,340) if MO else ms)
        async def clear(html,sel="e.commands.focus('end')"):
            await pg.evaluate("h=>{const e=ed.getEditor();e.commands.setContent(h);"+sel+"}",html); await pg.wait_for_function("document.activeElement===ed.getEditor().view.dom"); await W()
        T=lambda t:pg.locator('.sats-text').get_by_text(t,exact=True).first
        async def over(t): b=await T(t).bounding_box(); await M.move(b['x']+12,b['y']+b['height']/2); await W(); return b
        async def grip(): b=await pg.locator('.sats-grip').bounding_box(); return b['x']+b['width']/2,b['y']+b['height']/2
        async def drag(t,to,half,steps=6,drop=True):
            await over(t); x,y=await grip(); await M.move(x,y); await M.down(); b=await T(to).bounding_box(); await M.move(x+8,y+8); await M.move(b['x']+40,b['y']+b['height']*half,steps=steps); await W()
            if drop:
                s=await pg.locator('.sats-slot').bounding_box(); await M.up(); await W(420); q=await T(t).bounding_box(); y=await pg.evaluate("t=>{const w=[...ed.querySelector('.sats-text').querySelectorAll('p,h2,td,figcaption')].find(e=>e.textContent===t);const b=w.closest('li')||w.closest('.table-scroll')||w.closest('.sats-text > *');return b.getBoundingClientRect().top}",t); off.append(round(abs(s['y']+4-y),1))
        off=[]
        U=lambda n:pg.locator('.sats-unit').get_by_role('button',name=n,exact=True)
        four='<h2>ett</h2><p>två</p><p>tre</p><p>fyra</p>'
        # synlighet
        await clear(four); await pg.evaluate("document.activeElement.blur()"); await M.move(5,5); await W(); check('inget syns i vila',await pg.locator('.sats-margin.sats-here').count(),0)
        t=await over('tre'); g=await grip(); check('handtaget syns vid hovring, på radens höjd',abs(g[1]-t['y']-t['height']/2)<3 and g[0]<t['x'],True)
        check('sex prickar',await pg.evaluate("document.querySelector('.sats-grip path').getAttribute('d').split('M').length-1"),6)
        await M.move(*g,steps=5); await W(); g2=await grip(); check('står kvar på väg till handtaget',g2,g)
        await M.move(5,5); await W(); check('borta när man lämnar',await pg.locator('.sats-margin.sats-here').count(),0)
        await T('ett').click(); await M.move(5,5); await W(); t=await T('ett').bounding_box(); g=await grip(); check('syns vid blocket man klickat i, mitt på rubriken',abs(g[1]-t['y']-t['height']/2)<4,True)
        await over('fyra'); await K.type('X'); await W(); check('skriva: tillbaka till blocket man skriver i',(await grip())[1],g[1])
        # dra
        await clear(four); await drag('fyra','ett',0.2); check('dra överst',await H(),'<p>fyra</p><h2>ett</h2><p>två</p><p>tre</p>')
        await drag('ett','tre',0.8); check('dra nederst',await H(),'<p>fyra</p><p>två</p><p>tre</p><h2>ett</h2>')
        await W(600); await K.type('X'); check('markören följde med',await H(),lambda x:x.endswith('<h2>Xett</h2>')); await K.press('Control+z'); await K.press('Control+z'); check('ångra ett drag',await H(),'<p>fyra</p><h2>ett</h2><p>två</p><p>tre</p>')
        await drag('två','fyra',0.2,drop=False); n=await pg.locator('.sats-slot').count(); await K.press('Escape'); await M.up(); await W(); check('strecket visar vart, Escape avbryter',[n,await H(),await pg.locator('.sats-unit').count()],[1,'<p>fyra</p><h2>ett</h2><p>två</p><p>tre</p>',0])
        await clear(four); await pg.evaluate("ed.getEditor().commands.setTextSelection({from:6,to:14})"); await W(); await drag('tre','fyra',0.9); check('flera markerade block följer med',await H(),'<h2>ett</h2><p>fyra</p><p>två</p><p>tre</p>')
        lists='<p>före</p><ul><li>a</li><li>b</li><li>c</li></ul><p>efter</p><ol><li>x</li><li>y</li></ol>'
        await clear(lists); await drag('c','a',0.2); check('listpunkt i samma lista',await H(),lambda x:'<ul><li><p>c</p></li><li><p>a</p></li><li><p>b</p></li></ul>' in x)
        await drag('a','x',0.9); check('listpunkt till annan lista',await H(),lambda x:x.endswith('<ol><li><p>x</p></li><li><p>a</p></li><li><p>y</p></li></ol>'))
        await drag('b','före',0.1); check('listpunkt ut ur listan',await H(),lambda x:x.startswith('<ul><li><p>b</p></li></ul><p>före</p><ul><li><p>c</p></li></ul>'))
        await drag('före','x',0.1); check('stycke hamnar inte inne i en lista',await H(),lambda x:'<p>efter</p><p>före</p><ol>' in x)
        await clear('<p>ett</p><table><tr><th>Vara</th><th>Pris</th></tr><tr><td>Bulle</td><td>35 kr</td></tr></table><p>två</p>'); await drag('Bulle','två',0.9); check('dra en tabell',await H(),lambda x:x.startswith('<p>ett</p><p>två</p><div class="table-scroll">'))
        long=''.join(f'<p>stycke {i}</p>' for i in range(60)); await clear(long,"e.commands.focus('start')"); await pg.evaluate("scrollTo(0,0)"); await W(150)
        await over('stycke 2'); x,y=await grip(); await M.move(x,y); await M.down(); await M.move(x+30,y+30); await M.move(500,880,steps=4)
        for _ in range(60):
            await W(50)
            if (await T('stycke 45').bounding_box())['y']<700: break
        await M.move(500,450); await W(300); s=await pg.locator('.sats-slot').bounding_box(); await M.up(); await W(420); q=await T('stycke 2').bounding_box(); check('sidan rullar när man drar mot kanten, och blocket landar i luckan',[abs(s['y']+4-q['y'])<6,await pg.evaluate("[...ed.querySelectorAll('.sats-text p')].findIndex(p=>p.textContent==='stycke 2')")],lambda x:x[0] and x[1]>25)
        check('blocken landar där luckan visade (px fel)',[o for i,o in enumerate(off) if i!=2],lambda x:max(x)<=13); print('       ',off)
        # plus
        await pg.evaluate("scrollTo(0,0)"); await clear(four); await over('två'); await pg.locator('.sats-plus').click(); await W(); check('plus öppnar menyn på en ny rad',[await pg.locator('.sats-slash [role=option]').count()>8,await H()],[True,'<h2>ett</h2><p>två</p><p></p><p>tre</p><p>fyra</p>']); await pg.screenshot(path=SHOTS+'d1.png')
        await K.type('fak'); await W(); check('plus: skriv för att söka',await pg.locator('.sats-slash [role=option]').all_inner_texts(),['Faktaruta']); await K.press('Enter'); await K.type('ny'); check('plus: rätt block på rätt plats',await H(),'<h2>ett</h2><p>två</p><aside><p>ny</p></aside><p>tre</p><p>fyra</p>')
        await over('ett'); await pg.locator('.sats-plus').click(modifiers=['Alt']); await W(); await K.type('Hej på dig'); await W(); check('alt-klick lägger ovanför, vanlig text stänger menyn',[await H(),await pg.locator('.sats-slash').count()],lambda x:x[0].startswith('<p>Hej på dig</p><h2>ett</h2>') and x[1]==0)
        await over('fyra'); await pg.locator('.sats-plus').click(); await W(); await K.press('Escape'); await W(); check('Escape: ingen meny, inget snedstreck kvar',[await pg.locator('.sats-slash').count(),(await pg.evaluate("ed.getEditor().getHTML()"))[-7:]],[0,'<p></p>'])
        n=await pg.evaluate("ed.getEditor().state.doc.childCount"); await M.move(5,5); await W(); await pg.locator('.sats-plus').click(); await W(); check('plus på tom rad gör ingen till',[await pg.evaluate("ed.getEditor().state.doc.childCount"),await pg.locator('.sats-slash').count()],[n,1])
        # blockmeny
        await clear(four); await over('två'); await pg.locator('.sats-grip').click(); await W(150); check('menyn för en text',await pg.locator('.sats-unit button').all_inner_texts(),['Brödtext','Titel','Rubrik','Underrubrik','Faktaruta','Citat','Punktlista','Numrerad lista','Kod','Flytta upp','Flytta ner','Duplicera','Ta bort']); await pg.screenshot(path=SHOTS+'d2.png')
        await U('Citat').click(); await W(); check('gör om till citat',await H(),lambda x:'<blockquote><p>två</p></blockquote>' in x); check('menyn stängd',await pg.locator('.sats-unit').count(),0)
        await over('två'); await pg.locator('.sats-grip').click(); await W(); await U('Duplicera').click(); await W(); check('duplicera',await H(),lambda x:x.count('<blockquote><p>två</p></blockquote>')==2)
        await over('ett'); await pg.locator('.sats-grip').click(); await W(); await U('Flytta ner').click(); await W(); check('flytta ner',await H(),lambda x:x.startswith('<blockquote><p>två</p></blockquote><h2>ett</h2>')); check('sägs till skärmläsare',await pg.locator('.sats-said').inner_text(),'Flyttat. Nu nummer 2 av 5.')
        await over('ett'); await pg.locator('.sats-grip').click(); await W(); await U('Ta bort').click(); await W(); check('ta bort',await H(),lambda x:'ett' not in x)
        await over('fyra'); await pg.locator('.sats-grip').click(); await W(); await M.click(900,30); await W(); check('klick utanför stänger',await pg.locator('.sats-unit').count(),0)
        await T('tre').click(); await M.move(5,5); await W(); await pg.locator('.sats-grip').focus(); await K.press('Enter'); await W(150); check('med tangentbord: fokus i menyn',await pg.evaluate("document.activeElement.textContent"),'Brödtext'); await K.press('Escape'); await W(); check('Escape tillbaka till texten',[await pg.locator('.sats-unit').count(),await pg.evaluate("document.activeElement===ed.getEditor().view.dom")],[0,True])
        await clear(lists.replace('<ol>','<ol start="3">')); await over('x'); await pg.locator('.sats-grip').click(); await W(); f=pg.locator('.sats-unit input'); check('numrerad lista: börja på',await f.input_value(),'3'); await f.fill('7'); await K.press('Tab'); await W(); check('nytt startnummer',await H(),lambda x:'<ol start="7">' in x)
        await U('Markera hela listan').click(); await W(); await drag('x','före',0.1); check('hela listan flyttas i ett stycke',await H(),lambda x:x.startswith('<ol') and '<li><p>x</p></li><li><p>y</p></li></ol><p>före</p>' in x)
        await clear('<p>ett</p><table><tr><th>Vara</th><th>Pris</th></tr><tr><td>Bulle</td><td>35 kr</td></tr></table>'); await over('Bulle'); await pg.locator('.sats-grip').click(); await W(150); check('menyn för en tabell',await pg.locator('.sats-unit button').all_inner_texts(),['Rubrikrad','Rubrikkolumn','Flytta upp','Duplicera','Ta bort']); await U('Rubrikkolumn').click(); await W(); check('rubrikkolumn, menyn kvar',[await H(),await pg.locator('.sats-unit').count()],lambda x:'<th scope="row"><p>Bulle' in x[0] and x[1]==1); await K.press('Escape'); await W(); check('Escape stänger menyn som musen öppnat',await pg.locator('.sats-unit').count(),0)
        await clear('<p>ett</p><figure data-size="wide"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="900" height="300"><figcaption>text</figcaption></figure>'); await over('text'); await pg.screenshot(path=SHOTS+'d3.png'); await pg.locator('.sats-grip').click(); await W(150); check('menyn för en bild',await pg.locator('.sats-unit button').all_inner_texts(),['Liten','Spaltbredd','Bred','Alt-text','Byt','Flytta upp','Duplicera','Ta bort']); await U('Liten').click(); await W(); check('storlek',await H(),lambda x:'data-size="small"' in x); await U('Alt-text').click(); await W(150); await K.type('en ruta'); await K.press('Enter'); await W(); check('alt-text från blockmenyn',await H(),lambda x:'alt="en ruta"' in x)
        # tangentbord
        await clear(four); await K.press('Alt+Shift+ArrowUp'); await K.press('Alt+Shift+ArrowUp'); check('Alt+Skift+pil flyttar',await H(),'<h2>ett</h2><p>fyra</p><p>två</p><p>tre</p>')
        await clear('<table><tr><th>H</th></tr><tr><td>a</td></tr><tr><td>b</td></tr></table>',"e.commands.focus();e.commands.setTextSelection(e.state.doc.content.size-4)"); await K.press('Alt+Shift+ArrowUp'); check('i en tabell flyttar det raden',await H(),lambda x:x.index('<p>b</p>')<x.index('<p>a</p>'))
        # palett
        await clear(four); await K.press('Control+k'); await W(120); o=pg.locator('.sats-palette [role=option]'); check('paletten öppnas, skrivfältet har fokus',await pg.evaluate("document.activeElement.getAttribute('role')"),'combobox'); check('många kommandon',await o.count(),lambda n:n>18); await pg.screenshot(path=SHOTS+'d4.png')
        await K.type('cit'); await W(); check('sök',(await o.all_inner_texts())[0],lambda x:x.startswith('Citat')); await K.press('Enter'); await W(); check('kör och stänger',[await H(),await pg.locator('.sats-palette').count(),await pg.evaluate("document.activeElement===ed.getEditor().view.dom")],['<h2>ett</h2><p>två</p><p>tre</p><blockquote><p>fyra</p></blockquote>',0,True])
        await K.press('Control+k'); await W(); await K.type('zzz'); await W(); check('inget hittat',await pg.locator('.sats-palette p').inner_text(),'Inget kommando heter så.'); await K.press('Enter'); await K.press('ArrowDown'); await K.press('Escape'); await W(); check('Escape stänger paletten',await pg.locator('.sats-palette').count(),0)
        await pg.evaluate("ed.getEditor().commands.setTextSelection({from:6,to:9})"); await W(); await K.press('Control+k'); await W(); check('markerad text: Länk först',(await o.all_inner_texts())[0],'Länk'); await K.type('exempel.se/a'); await W(); check('adress blir länk',(await o.all_inner_texts())[0],lambda x:x.startswith('Länka till exempel.se/a')); await K.press('Enter'); await W(); check('länkat',await H(),lambda x:'<a href="https://exempel.se/a">två</a>' in x)
        await pg.evaluate("ed.getEditor().commands.setTextSelection({from:12,to:14})"); await W(); await K.press('Control+k'); await W(); await K.press('Enter'); await W(150); await K.type('b.se'); await K.press('Enter'); await W(); check('Ctrl+K, Enter, adress',await H(),lambda x:'href="https://b.se"' in x)
        await clear('<p>hela</p>'); await K.press('Control+k'); await W(); await K.type('tabell'); await K.press('Enter'); await W(); check('ny tabell hamnar under, inte i texten',await H(),lambda x:x.startswith('<p>hela</p><div class="table-scroll">'))
        await pg.locator('.sats-command').click(); await W(); check('knappen i foten',await pg.locator('.sats-palette').count(),1); await M.click(30,30); await W(); check('klick utanför stänger paletten',await pg.locator('.sats-palette').count(),0)
        await clear(four); await K.press('Control+k'); await W(); await K.type('klar'); await K.press('Enter'); await W(400); check('granskning från paletten',await pg.evaluate("window.__prompt?.includes('byråkratiska')"),True); await pg.evaluate("ed.getEditor().commands.rejectAllSuggestions()")
        # fäst meny
        await clear(four); await T('två').click(click_count=2); await W(); check('nål i den flytande menyn',await pg.locator('.sats-bubble button').evaluate_all("b=>b.map(x=>x.ariaLabel||x.textContent)"),['Brödtext','Fet','Kursiv','Länk','Fäst menyn högst upp']); await pg.evaluate("window.__pin=[];ed.addEventListener('pin',e=>__pin.push(e.detail.pinned))"); await pg.locator('.sats-bubble').get_by_role('button',name='Fäst').click(); await W(); check('fäst: en meny, inte två',[await pg.locator('.sats-bar').count(),await pg.locator('.sats-bubble').count(),await pg.evaluate("__pin")],[1,0,[True]])
        B=lambda n:pg.locator('.sats-bar').get_by_role('button',name=n,exact=True).last
        await B('Fet').click(); await W(); check('fet',[await H(),await B('Fet').get_attribute('aria-pressed')],lambda x:'<strong>två</strong>' in x[0] and x[1]=='true'); await B('Länk').click(); await W(); await K.type('c.se'); await pg.screenshot(path=SHOTS+'d5.png'); await K.press('Enter'); await W(); check('länk från fäst meny',await H(),lambda x:'href="https://c.se"' in x)
        await T('tre').click(); await W(); await B('Brödtext').click(); await W(); await pg.locator('.sats-bar .sats-kinds').get_by_role('button',name='Rubrik',exact=True).click(); await W(); check('blockväljaren',await H(),lambda x:'<h2>tre</h2>' in x); await W(600); await B('Punktlista').click(); await W(); check('lista och visad som vald',[await H(),await B('Punktlista').get_attribute('aria-pressed')],lambda x:'<ul><li><p>tre</p></li></ul>' in x[0] and x[1]=='true')
        await B('Ångra').click(); await W(); check('ångra-knappen',await H(),lambda x:'<h2>tre</h2>' in x); await B('Tabell').click(); await W(); check('tabell under blocket',await H(),lambda x:'<h2>tre</h2><div class="table-scroll">' in x)
        await clear(long,"e.commands.focus('start')"); await pg.evaluate("scrollTo(0,900)"); await W(150); check('sitter kvar när man rullar',(await pg.locator('.sats-bar').bounding_box())['y'],lambda y:abs(y)<2); await pg.evaluate("scrollTo(0,0)")
        await B('Lossa menyn').click(); await W(); check('lossa',[await pg.locator('.sats-bar').count(),await pg.evaluate("__pin")],[0,[True,False]])
        # smal skärm
        for w in (390,320):
            await pg.set_viewport_size({'width':w,'height':844}); await clear('<h2>Rubrik här</h2><p>Ett stycke som är så pass långt att det blir flera rader på en telefon.</p><p>sist</p>'); await pg.evaluate("ed.scrollIntoView()"); await T('sist').click(); await W(); m=await pg.locator('.sats-margin').bounding_box(); t=await T('sist').bounding_box(); check(f'{w}: får plats bredvid texten',m['x']>=0 and m['x']+m['width']<=t['x']+1,True)
            await pg.locator('.sats-grip').click(); await W(150); q=await pg.locator('.sats-unit').bounding_box(); check(f'{w}: menyn inom skärmen',q['x']>=0 and q['x']+q['width']<=w and q['y']>=0 and q['y']+q['height']<=844,True); await pg.screenshot(path=f'{SHOTS}d6_{w}.png'); await K.press('Escape'); await K.press('Control+k'); await W(120); await pg.screenshot(path=f'{SHOTS}d7_{w}.png'); await K.type('fäst'); await K.press('Enter'); await W(); await pg.screenshot(path=f'{SHOTS}d8_{w}.png'); check(f'{w}: ingen sidrullning i sidled',await pg.evaluate("document.documentElement.scrollWidth"),w); await K.press('Control+k'); await W(); await K.type('lossa'); await K.press('Enter'); await W()
        print(ok[0],'ok',ok[1],'fel ERR',errs); await b.close()
asyncio.run(main())
