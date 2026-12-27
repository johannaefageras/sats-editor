import asyncio,sys,collections,json
prefix=sys.argv[1] if len(sys.argv)>1 else 'old'; verbose='-v' in sys.argv; WD=390 if '-w' in sys.argv else 1100; JS='sats.js'
from common import *
from playwright.async_api import async_playwright
NM=FS; CSS={'bootstrap':'bootstrap/dist/css/bootstrap.min.css','pico':'@picocss/pico/css/pico.min.css','bulma':'bulma/css/bulma.min.css','elak':None}
LATE='''.innehall button{background:#00f;color:#fff;text-transform:uppercase;width:100%;margin:1em;letter-spacing:.1em;box-shadow:0 0 9px red;transition:all 1s}.innehall button:hover{background:red;color:lime}.innehall p{margin:2em;font-size:30px;color:red}.innehall input,.innehall select,.innehall textarea{border:4px dashed red;padding:20px;width:50%;background:yellow}.innehall label{display:block;font-weight:700;text-transform:uppercase}.innehall div,.innehall span{letter-spacing:2px}.innehall footer{background:#000;color:#fff;padding:40px;display:block}.innehall form{padding:30px;background:pink}.innehall kbd{background:#000}.innehall svg{width:100%;height:auto;fill:red}.innehall fieldset{border:5px solid}.innehall section{padding:90px}.innehall dialog{padding:50px;border-radius:0}'''
FIX='html{font-size:16px!important}body{font-family:Arial,sans-serif!important;margin:0!important;padding:0!important}'
HTML='<!DOCTYPE html><html lang="sv"><meta charset="utf-8"><style>%s</style><style>%s</style><body><div class="innehall"><sats-editor></sats-editor></div><script type="module" src="/'+JS+'"></script></body></html>'
DOC='<h2>Rubrik</h2><p>Ett stycke med text</p><ol><li>a</li><li>b</li></ol><table><tr><th>Vara</th><th>Pris</th></tr><tr><td>Bulle</td><td>35 kr</td></tr></table><figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="300" height="100"></figure>'
GRAB="""()=>{const P=['display','position','width','height','min-width','min-height','max-width','margin-top','margin-right','margin-bottom','margin-left','padding-top','padding-right','padding-bottom','padding-left','border-top-width','border-right-width','border-bottom-width','border-left-width','border-top-style','border-top-color','border-top-left-radius','background-color','background-image','color','font-size','font-weight','font-style','line-height','letter-spacing','text-transform','text-align','text-decoration-line','white-space','box-shadow','opacity','float','gap','align-items','justify-content','flex-direction','flex-wrap','vertical-align','visibility','transform','appearance','z-index','overflow-x','box-sizing','accent-color','fill','stroke','transition-duration','filter','outline-style'];
const root=document.querySelector('.sats');const all=[root,...root.querySelectorAll('*')].filter(e=>(!e.closest('.sats-text')||e.closest('.sats-suggestion,.sats-upload'))&&!(e.closest('svg')&&e.tagName!=='svg')&&e.tagName!=='STYLE'&&e.tagName!=='OPTION');
return all.map(e=>{const s=getComputedStyle(e);return [e.tagName.toLowerCase()+(typeof e.className==='string'&&e.className?'.'+e.className.replace(/svelte-\\w+/g,'').trim().split(/\\s+/).join('.'):''),Object.fromEntries(P.map(p=>[p,s.getPropertyValue(p)]))]})}"""
async def states(c,css,late=''):
    pg=await c.new_page(); await pg.route('**/css.html',lambda r:r.fulfill(body=HTML%(css.replace('</style','')if css else '',FIX),content_type='text/html')); await pg.goto(URL+'css.html'); await pg.wait_for_function("document.querySelector('sats-editor')?.getEditor?.()"); await pg.wait_for_timeout(300); await pg.add_style_tag(content=late or '/**/')
    await pg.evaluate("""d=>{window.ed=document.querySelector('sats-editor');ed.upload=async()=>'';ed.describe=async()=>'';ed.suggest=async()=>[{block:1,find:'stycke',replace:'block'}];ed.getEditor().commands.setContent(d)}""",DOC); W=pg.wait_for_timeout; await W(200); K=pg.keyboard; out={}
    btn=lambda n:pg.locator('.sats').get_by_role('button',name=n,exact=True)
    sel=lambda t,a=0,b=0:pg.evaluate("([t,a,b])=>{const e=ed.getEditor();let p=-1;e.state.doc.descendants((n,q)=>{if(p<0&&n.isText&&n.text.includes(t))p=q+n.text.indexOf(t)});e.commands.setTextSelection({from:p+a,to:p+b});e.view.focus()}",[t,a,b])
    async def snap(n): await W(180); await pg.screenshot(path=f'{SHOTS}css_{prefix}_{cur}_{n}.png'); out[n]=await pg.evaluate(GRAB)
    await pg.mouse.move(2,2)
    await sel('Ett'); await snap('vila')
    await sel('stycke',0,6); await snap('flytande'); await btn('Brödtext').click(); await snap('blockval'); await btn('Brödtext').first.click(); await btn('Länk').click(); await snap('lank'); await K.press('Escape')
    await sel('Ett',0,0); await K.type('/ '); await K.press('Backspace'); await snap('snedstreck'); await K.press('Backspace')
    await sel('Bulle',1,1); await W(100); await btn('Mer').click(); await snap('tabell'); await K.press('Escape')
    await pg.evaluate("(()=>{const e=ed.getEditor();let p;e.state.doc.descendants((n,q)=>{if(n.type.name==='figure')p=q});e.commands.setNodeSelection(p);e.view.focus()})()"); await snap('bild'); await btn('Alt-text').click(); await snap('alttext'); await K.press('Escape')
    await sel('a',0,0); await W(100); await pg.locator('.sats-grip').click(); await snap('blockmeny'); await K.press('Escape')
    await btn('Typografi').click(); await snap('typografi'); await btn('Granska').click(); await snap('granska'); await btn('Granska').click()
    await sel('Ett',0,3); await K.press('Control+k'); await snap('palett'); await K.type('fäst'); await K.press('Enter'); await W(100); await btn('Länk').click(); await snap('fast')
    await K.press('Escape'); await K.press('Control+k'); await K.type('klar'); await K.press('Enter'); await W(200); await snap('forslag')
    await pg.evaluate("(()=>{ed.upload=async()=>{throw 1};const f=new File([Uint8Array.from(atob('R0lGODlhAQABAAAAACw='),c=>c.charCodeAt(0))],'b.png',{type:'image/png'});const t=new DataTransfer();t.items.add(f);ed.querySelector('.sats-text').dispatchEvent(new ClipboardEvent('paste',{clipboardData:t,bubbles:true,cancelable:true}))})()"); await W(300); await snap('uppladdning')
    await pg.close(); return out
async def main():
    global cur
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=CHROME); c=await b.new_context(viewport={'width':WD,'height':900}); cur='utan'; base=await states(c,None)
        json.dump(base,open(f'{TMP}base_{prefix}_{WD}.json','w'))
        print('element jämförda:',sum(len(v) for v in base.values()),'i',len(base),'lägen')
        for name,f in CSS.items():
            cur=name; got=await states(c,open(NM+f).read() if f else None,LATE if name=='elak' else ''); n=0; diff=collections.Counter(); els=set()
            for st in base:
                assert len(base[st])==len(got[st]),(st,len(base[st]),len(got[st]))
                for (a,x),(z,y) in zip(base[st],got[st]):
                    d={k:(x[k],y[k]) for k in x if x[k]!=y[k]}
                    if d: n+=1; els.add(a); [diff.update([(a,k,v[0],v[1])]) for k,v in d.items()]
            print(f'{name}: {n} element avviker, {len(els)} sorter')
            if verbose:
                own=list(diff.most_common())
                for (e,k,x,y),v in own[:26]: print('   ',v,e[:44],k,x[:38],'→',y[:46])
        await b.close()
asyncio.run(main())
