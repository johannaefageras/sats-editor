import asyncio,sys,re
from common import *
from playwright.async_api import async_playwright
src=open(HERE+'../test/core.test.ts').read(); EXCEL=src.split('const EXCEL = `')[1].split('`\n')[0].replace('\\\\','\\')
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME)
        c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        await pg.goto(URL); await pg.wait_for_timeout(700); ok=[0,0]; K=pg.keyboard
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:600])
        H=lambda:pg.evaluate("ed.getHTML().replaceAll('&nbsp;','_').replaceAll('\\u00a0','_').replaceAll('\\u2060','^')")
        G=lambda:pg.evaluate("[...ed.querySelectorAll('tr')].map(r=>[...r.children].map(c=>c.textContent.replaceAll('\\u00a0','_')+(c.hasAttribute('data-numeric')?'#':'')).join('|'))")
        btn=lambda n:pg.locator('sats-editor').get_by_role('button',name=n,exact=True)
        async def clear(html='<p></p>'):
            await pg.evaluate("h=>{const e=ed.getEditor();e.commands.setContent(h);e.commands.focus('end')}",html); await pg.wait_for_function("document.activeElement===ed.getEditor().view.dom"); await pg.wait_for_timeout(40)
        await clear('<p>Före</p><p></p>'); await K.type('/tab'); await K.press('Enter'); await pg.wait_for_timeout(80)
        check('3 × 3 med rubrikrad',await pg.evaluate("[ed.querySelectorAll('th').length,ed.querySelectorAll('td').length]"),[3,6])
        for w in ('Vara','Antal','Pris','Bulle','12','35 kr','Kaffe','1 200','28,50 kr'): await K.type(w); await K.press('Tab')
        await pg.wait_for_timeout(60); check('Tab går vidare och ny rad på slutet',await G(),lambda x:len(x)==4 and x[1].startswith('Bulle|12#|35_kr') )
        await pg.screenshot(path=SHOTS+'c1.png')
        await btn('Mer').click(); await pg.wait_for_timeout(80); await pg.screenshot(path=SHOTS+'c2.png'); await btn('Ta bort raden').click(); check('ta bort raden',len(await G()),3)
        await pg.mouse.click(640,800) if False else None
        await pg.evaluate("ed.getEditor().commands.setTextSelection(2)"); await pg.wait_for_timeout(60); check('siffror till höger när man lämnat',await G(),['Vara|Antal#|Pris#','Bulle|12#|35_kr#','Kaffe|1_200#|28,50_kr#'])
        check('menyn borta utanför tabellen',await pg.locator('.sats-table.sats-float').count(),0)
        await pg.get_by_role('cell',name='Kaffe').click(); await pg.wait_for_timeout(60); await btn('Mer').click(); await btn('Flytta upp').click(); check('flytta rad',await G(),lambda x:x[1].startswith('Kaffe'))
        await btn('Kolumn till höger').click(); check('ny kolumn',await G(),lambda x:x[0]=='Vara||Antal#|Pris#')
        await K.press('Control+z'); await pg.wait_for_timeout(60); check('ångra',await G(),lambda x:x[0]=='Vara|Antal#|Pris#')
        await pg.get_by_role('cell',name='Bulle').click(); await K.press('End'); await K.press('Enter'); await K.type('/'); await pg.wait_for_timeout(60); check('bara det som får plats i en cell',await pg.locator('.sats-slash [role=option]').all_inner_texts(),['Brödtext','Punktlista','Numrerad lista']); await K.press('Escape'); await K.press('Backspace'); await K.press('Backspace')
        a=await pg.get_by_role('cell',name='Bulle').bounding_box(); z=await pg.get_by_role('cell',name='12',exact=True).bounding_box()
        await pg.mouse.move(a['x']+10,a['y']+12); await pg.mouse.down(); await pg.mouse.move(z['x']+z['width']-4,z['y']+12,steps=6); await pg.mouse.up(); await pg.wait_for_timeout(80)
        check('dra över celler markerar dem',await pg.locator('.selectedCell').count(),2); await btn('Mer').click(); await btn('Slå ihop celler').click(); check('slå ihop',await H(),lambda x:'<td colspan="2"><p>Bulle</p><p>12</p></td>' in x)
        await btn('Mer').click(); await btn('Dela cellen').click(); check('dela',await H(),lambda x:'colspan' not in x)
        await clear('<p>x</p>'); await pg.evaluate("h=>{const e=ed.getEditor();e.chain().focus('end').splitBlock().run();e.view.pasteHTML(h)}",EXCEL); await pg.wait_for_timeout(80); await pg.evaluate("ed.getEditor().view.dom.blur()"); await pg.wait_for_timeout(60)
        check('Excel',await G(),['Vara|Antal#|Pris#','Bulle|1_200#|35_kr#','Kaffe|85#|28,50_kr#']); print('      ',await pg.locator('.sats-message').inner_text())
        s=await pg.locator('.sats-sheet').bounding_box(); await pg.mouse.click(s['x']+300,s['y']+s['height']-8); await K.type('efter'); check('klick under tabellen ger ny rad',await H(),lambda x:x.endswith('</div><p>efter</p>'))
        n=await pg.evaluate("[...ed.querySelectorAll('td[data-numeric]')].map(e=>{const r=document.createRange();r.selectNodeContents(e);return [e.cellIndex,Math.round(r.getBoundingClientRect().right*2)/2]})"); check('siffrorna slutar på samma kant',n,lambda x:len({r for c,r in x if c==1})==1 and len({r for c,r in x if c==2})==1)
        same=await pg.evaluate("""()=>{const f=document.createElement('div');f.className='sats-text';f.innerHTML=ed.getHTML();const s=document.createElement('style');s.textContent=ed.getCSS();document.head.append(s);const src=ed.getEditor().view.dom;f.style.width=src.getBoundingClientRect().width+'px';document.body.append(f);const g=r=>[...r.querySelectorAll('p,table,td,th')].map(e=>{const q=e.getBoundingClientRect(),o=r.getBoundingClientRect();return [e.tagName,Math.round(q.left-o.left),Math.round(q.top-o.top),Math.round(q.width),Math.round(q.height)]});const A=g(src),B=g(f);f.remove();s.remove();return A.map((a,i)=>[a,B[i]]).filter(([a,b])=>a[0]!==b[0]||a.slice(1).some((v,i)=>Math.abs(v-b[i+1])>3)).slice(0,6)}"""); check('färdig sida ser likadan ut',same,[])
        wide='<table><tr>'+''.join(f'<th>Kolumn {i}</th>' for i in range(9))+'</tr><tr>'+''.join(f'<td>värde {i}</td>' for i in range(9))+'</tr></table>'
        await pg.set_viewport_size({'width':390,'height':844}); await clear('<h2>Bred tabell</h2>'+wide); await pg.evaluate("ed.getEditor().commands.setTextSelection(20)"); await pg.wait_for_timeout(150)
        check('mobil: tabellen rullar, inte sidan',await pg.evaluate("[document.documentElement.scrollWidth,ed.querySelector('.table-scroll').scrollWidth>ed.querySelector('.table-scroll').clientWidth]"),[390,True]); await pg.evaluate("ed.scrollIntoView()"); await btn('Mer').click(); await pg.wait_for_timeout(150); await pg.screenshot(path=SHOTS+'c3.png'); check('mobil: hela menyn ryms',await pg.evaluate("(()=>{const m=document.querySelector('.sats-groups'),q=m.getBoundingClientRect(),e=ed.getBoundingClientRect();return [m.scrollHeight<=m.clientHeight+1,q.top>=Math.max(0,e.top),q.bottom<=e.bottom,q.left>=e.left,q.right<=e.right]})()"),[True]*5); await K.press('Escape'); await pg.wait_for_timeout(80); check('Escape stänger menyn',await pg.locator('.sats-groups').count(),0); await btn('Mer').click(); await pg.locator('sats-editor h2').click(position={'x':4,'y':4}) if False else await pg.mouse.click(200,400); await pg.wait_for_timeout(80); check('tryck utanför stänger menyn',await pg.locator('.sats-groups').count(),0); await pg.locator('sats-editor td').first.click(); await pg.wait_for_timeout(120); await btn('Mer').click(); await btn('Ta bort kolumnen').click(); check('ta bort kolumn',(await G())[0].count('|'),7)
        print(ok[0],'ok',ok[1],'fel ERR',errs); await b.close()
asyncio.run(main())
