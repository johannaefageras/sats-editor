import asyncio,sys,base64
from common import *
from playwright.async_api import async_playwright
STUB="""window.claude={use:async n=>{if(n!=='sample')return null;const f=async(p,o)=>{window.__p=p;window.__img=o.images?.[0]&&[o.images[0].type,o.images[0].size];await new Promise(r=>setTimeout(r,150));return {text:o.images?'En kanelbulle på ett ljust bord.':'[]'}};f.limits=async()=>({images:true});return f}}"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME)
        c=await b.new_context(reduced_motion='no-preference' if MO else 'reduce',viewport={'width':1280,'height':900}); await c.route('**/*',route); pg=await c.new_page(); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m:errs.append(m.text) if m.type=='error' else None)
        pg.on('filechooser',lambda f:None); await pg.add_init_script(STUB); await pg.goto(URL); await pg.wait_for_timeout(700)
        H=lambda:pg.evaluate("ed.getHTML().replace(/data:image[^\"]+/g,'DATA')"); K=pg.keyboard; ok=[0,0]
        def check(n,got,want):
            good=want(got) if callable(want) else got==want; ok[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(got)[:420])
        async def clear(html='<p></p>'):
            await pg.evaluate("h=>{const e=ed.getEditor();e.commands.setContent(h);e.commands.focus('end')}",html); await pg.wait_for_function("document.activeElement===ed.getEditor().view.dom"); await pg.wait_for_timeout(40)
        btn=lambda n:pg.locator('sats-editor').get_by_role('button',name=n,exact=True)
        await clear('<p>Före</p><p></p>'); await K.type('/bild')
        print('meny',await pg.evaluate("[typeof ed.upload,document.querySelector('.sats-slash')?.innerText,ed.getHTML()]"),errs)
        async with pg.expect_file_chooser(timeout=4000) as fc: await K.press('Enter')
        await (await fc.value).set_files(HERE+'bun.png'); await pg.wait_for_timeout(250)
        check('syns direkt',await pg.locator('figure.sats-going img').count(),1); check('men exporteras inte än',await H(),'<p>Före</p>'); await pg.screenshot(path=SHOTS+'b1.png')
        await pg.wait_for_function("ed.getHTML().includes('figure')"); await K.type('Nybakad "bulle"'); check('på plats, skriver i bildtexten',await H(),'<p>Före</p><figure><img src="DATA" width="1600" height="1000" loading="lazy"><figcaption>Nybakad ”bulle”</figcaption></figure>')
        check('foten räknar',await pg.locator('.sats-missing').inner_text(),'1 bild saknar alt-text')
        await pg.locator('.sats-missing').click(); await pg.wait_for_timeout(100); await btn('Föreslå').click(); await pg.wait_for_timeout(350); await pg.screenshot(path=SHOTS+'b2.png')
        check('modellen får bilden och texten',await pg.evaluate("[window.__img[0],window.__img[1]>1000,window.__p.includes('Nybakad')]"),['image/png',True,True])
        await btn('Klar').click(); check('alt-text sparad',await H(),lambda x:'alt="En kanelbulle på ett ljust bord."' in x); check('foten nöjd',await pg.locator('.sats-missing').count(),0)
        await btn('Bred').click(); check('bred',await H(),lambda x:'<figure data-size="wide">' in x); await pg.wait_for_timeout(100); await pg.screenshot(path=SHOTS+'b3.png')
        await pg.locator('figcaption').click(); await K.press('End'); await K.press('Enter'); await K.type('Efter'); check('Enter lämnar bildtexten',await H(),lambda x:x.endswith('</figure><p>Efter</p>'))
        await pg.locator('figure img').click(); check('klick väljer bilden',await pg.locator('figure.sats-chosen').count(),1); await K.press('Backspace'); check('backsteg tar bort',await H(),'<p>Före</p><p>Efter</p>')
        await K.press('Control+z'); check('ångra tar tillbaka den',await H(),lambda x:'<figure data-size="wide">' in x and 'Nybakad' in x)
        data=base64.b64encode(open(HERE+'bun.png','rb').read()).decode()
        js="""([d,html,kind])=>{const f=new File([Uint8Array.from(atob(d),c=>c.charCodeAt(0))],'b.png',{type:'image/png'});const t=new DataTransfer();t.items.add(f);if(html)t.setData('text/html',html);const v=ed.getEditor().view;const r=v.dom.querySelector('p').getBoundingClientRect();v.dom.dispatchEvent(kind==='drop'?new DragEvent('drop',{dataTransfer:t,clientX:r.left+4,clientY:r.top+4,bubbles:true,cancelable:true}):new ClipboardEvent('paste',{clipboardData:t,bubbles:true,cancelable:true}))}"""
        await clear('<p>ett</p><p>två</p>'); await pg.evaluate(js,[data,'','drop']); await pg.wait_for_function("ed.getHTML().includes('figure')"); check('släppa in bild mellan stycken',await H(),lambda x:x.startswith('<p>ett</p><figure>') and x.endswith('</figure><p>två</p>'))
        await clear('<p>ett</p>'); await pg.evaluate(js,[data,'','paste']); await pg.wait_for_function("ed.getHTML().includes('figure')"); check('klistra in skärmbild',await H(),lambda x:x.startswith('<p>ett</p><figure>'))
        await clear('<p>ett </p>'); await pg.evaluate(js,[data,'<p>text från Word</p>','paste']); await pg.wait_for_timeout(100); check('Word: texten vinner över bilden',await H(),lambda x:'text från Word' in x and 'figure' not in x)
        await clear('<img src="/x.png"><p>a</p>'); await pg.locator('.sats-missing').click(); await pg.wait_for_timeout(120); await K.type('Skriven direkt'); await K.press('Enter'); check('alt-text när markören står utanför bilden',await H(),'<figure><img src="/x.png" alt="Skriven direkt" loading="lazy"></figure><p>a</p>')
        await clear('<img src="/x.png"><p>a</p>'); await pg.evaluate("ed.getEditor().commands.setNodeSelection(0)"); await btn('Alt-text').click(); await pg.get_by_label('Bara dekoration, behöver ingen').check(); await btn('Klar').click(); check('dekoration',await H(),'<figure><img src="/x.png" alt="" loading="lazy"></figure><p>a</p>')
        same="""()=>{const f=document.createElement('div');f.className='sats-text';f.innerHTML=ed.getHTML();const s=document.createElement('style');s.textContent=ed.getCSS();document.head.append(s);const src=ed.getEditor().view.dom;f.style.width=src.getBoundingClientRect().width+'px';document.body.append(f);const g=r=>[...r.querySelectorAll('h1,h2,p,aside,figure,img,figcaption,li,blockquote')].map(e=>{const q=e.getBoundingClientRect(),o=r.getBoundingClientRect();return [e.tagName,Math.round(q.left-o.left),Math.round(q.top-o.top),Math.round(q.width),Math.round(q.height)]});const A=g(src),B=g(f);f.remove();s.remove();return A.map((a,i)=>[a,B[i]]).filter(([a,b])=>JSON.stringify(a)!==JSON.stringify(b)).slice(0,6)}"""
        await pg.click('#again'); await pg.evaluate("d=>ed.getEditor().commands.insertContentAt(ed.getEditor().state.doc.content.size,`<figure data-size=wide><img src=\"data:image/png;base64,${d}\" alt=x width=1600 height=1000><figcaption>Text</figcaption></figure><figure data-size=small><img src=\"data:image/png;base64,${d}\" alt=x width=1600 height=1000></figure><blockquote><p>Citat</p></blockquote>`)",data); await pg.wait_for_timeout(400)
        # tom bildtext tar plats i editorn men inte på sidan: ta bort den ur jämförelsen
        await pg.evaluate("ed.getEditor().commands.blur()"); diff=await pg.evaluate(same); check('färdig sida: samma placering',diff,lambda x:all(a[0] in('FIGCAPTION','BLOCKQUOTE','P','FIGURE') for a,b in x) ); print('       skillnader:',diff)
        await pg.screenshot(path=SHOTS+'b4.png',full_page=True); print(ok[0],'ok',ok[1],'fel','ERR',errs)
        await pg.set_viewport_size({'width':390,'height':844}); await pg.reload(); await pg.wait_for_timeout(700); await btn('Typografi').click(); await pg.evaluate('scrollTo(0,120)'); await pg.wait_for_timeout(200); print('bredd',await pg.evaluate('document.documentElement.scrollWidth')); await pg.screenshot(path=SHOTS+'b5.png')
        await b.close()
asyncio.run(main())
