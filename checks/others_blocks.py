import sys,time
from others import *
d=make(sys.argv[1]); r=[0,0]
def check(n,g,w):
    good=w(g) if callable(w) else g==w; r[0 if good else 1]+=1; print('  ok  ' if good else '  FEL ',n,'' if good else repr(g)[:400])
try:
    d.set_window_size(1200,900); d.get(URL); time.sleep(2.5); print(sys.argv[1])
    d.execute_script("window.__e=[];addEventListener('error',e=>__e.push(e.message))")
    H=lambda:d.execute_script("return ed.getHTML().replace(/<\\/?tbody>/g,'')")
    keys=lambda *k:(ActionChains(d).send_keys(*k).perform(),time.sleep(.2))
    def clear(h): d.execute_script("ed.getEditor().commands.setContent(arguments[0]);scrollTo(0,0);ed.getEditor().commands.focus('end')",h); time.sleep(.3)
    find=lambda t:[e for e in d.find_elements(By.CSS_SELECTOR,'.sats-text :is(p,h2,figcaption)') if e.text==t][0]
    grip=lambda:d.find_element(By.CSS_SELECTOR,'.sats-grip')
    def over(t): ActionChains(d).move_to_element(find(t)).perform(); time.sleep(.25)
    def rect(e): return d.execute_script("const r=arguments[0].getBoundingClientRect();return [r.x,r.y,r.width,r.height]",e)
    def drag(t,to,half,shot=None):
        over(t); g=rect(grip()); q=rect(find(to)); gx,gy=g[0]+g[2]/2,g[1]+g[3]/2; ty=q[1]+q[3]*half
        a=ActionChains(d,duration=60); a.move_to_element(grip()).click_and_hold().move_by_offset(10,int((ty-gy)/2)).move_by_offset(60,int(ty-gy)-int((ty-gy)/2)).perform(); time.sleep(.2)
        time.sleep(.3)
        if shot: d.save_screenshot(shot)
        s=rect(d.find_element(By.CSS_SELECTOR,'.sats-slot')); lifted=len(d.find_elements(By.CSS_SELECTOR,'.sats-lift')); ActionChains(d).release().perform(); time.sleep(.5)
        q=d.execute_script("const w=arguments[0];return (w.closest('li')||w.closest('.sats-text > *')).getBoundingClientRect().top",find(t)); check('landar i luckan: '+t,[lifted,abs(s[1]+4-q)<6,len(d.find_elements(By.CSS_SELECTOR,'.sats-lift'))],[1,True,0])
    four='<h2>ett</h2><p>två</p><p>tre</p><p>fyra</p>'
    clear(four); over('tre'); g=rect(grip()); t=rect(find('tre')); check('handtaget på radens höjd',abs(g[1]+g[3]/2-t[1]-t[3]/2)<4,True)
    drag('fyra','ett',0.2,f'{SHOTS}v1_{sys.argv[1]}.png'); check('dra överst',H(),'<p>fyra</p><h2>ett</h2><p>två</p><p>tre</p>'); check('ingen meny efter drag',len(d.find_elements(By.CSS_SELECTOR,'.sats-unit')),0)
    clear('<p>före</p><ul><li>a</li><li>b</li></ul>'); drag('b','a',0.1); check('listpunkt',H(),'<p>före</p><ul><li><p>b</p></li><li><p>a</p></li></ul>'); drag('a','före',0.1); check('ut ur listan',H(),'<ul><li><p>a</p></li></ul><p>före</p><ul><li><p>b</p></li></ul>')
    clear(four); over('två'); grip().click(); time.sleep(.3); m=rect(d.find_element(By.CSS_SELECTOR,'.sats-unit')); g=rect(grip()); check('menyn intill handtaget',abs(m[0]-g[0])<40 and abs(m[1]-g[1])<60,True); d.save_screenshot(f'{SHOTS}v2_{sys.argv[1]}.png')
    U=lambda n:[b for b in d.find_elements(By.CSS_SELECTOR,'.sats-unit button') if b.text==n][0]
    U('Citat').click(); time.sleep(.2); check('gör om till citat',H(),lambda x:'<blockquote><p>två</p></blockquote>' in x)
    over('två'); grip().click(); time.sleep(.2); keys(Keys.ESCAPE); check('Escape',len(d.find_elements(By.CSS_SELECTOR,'.sats-unit')),0)
    over('ett'); d.find_element(By.CSS_SELECTOR,'.sats-plus').click(); time.sleep(.3); keys('fak'); keys(Keys.ENTER); keys('ny'); check('plus',H(),lambda x:x.startswith('<h2>ett</h2><aside><p>ny</p></aside>'))
    ActionChains(d).key_down(Keys.ALT).key_down(Keys.SHIFT).send_keys(Keys.ARROW_UP).key_up(Keys.SHIFT).key_up(Keys.ALT).perform(); time.sleep(.2); check('Alt+Skift+pil',H(),lambda x:x.startswith('<aside><p>ny</p></aside><h2>ett</h2>'))
    K=lambda:(ActionChains(d).key_down(Keys.CONTROL).send_keys('k').key_up(Keys.CONTROL).perform(),time.sleep(.3))
    clear(four); K(); check('paletten',d.execute_script("return document.activeElement.getAttribute('role')"),'combobox'); d.save_screenshot(f'{SHOTS}v3_{sys.argv[1]}.png'); keys('titel'); keys(Keys.ENTER); check('kör',[H(),d.execute_script("return document.activeElement===ed.getEditor().view.dom")],lambda x:x[0].endswith('<h1>fyra</h1>') and x[1])
    keys('X'); check('kan skriva direkt efter',H(),lambda x:'X' in x)
    K(); keys(Keys.ESCAPE); check('Escape stänger',len(d.find_elements(By.CSS_SELECTOR,'.sats-palette')),0); keys('Y'); check('markören kvar',H(),lambda x:'Y' in x)
    clear(four); d.execute_script("ed.getEditor().commands.setTextSelection({from:6,to:9})"); time.sleep(.2); K(); keys('exempel.se'); keys(Keys.ENTER); check('adress blir länk',H(),lambda x:'<a href="https://exempel.se">två</a>' in x)
    K(); keys('fäst'); keys(Keys.ENTER); check('fäst meny',len(d.find_elements(By.CSS_SELECTOR,'.sats-bar')),1)
    d.execute_script("ed.getEditor().commands.setTextSelection({from:11,to:14})"); time.sleep(.2); d.find_element(By.CSS_SELECTOR,'.sats-bar [aria-label=Fet]').click(); time.sleep(.2); check('fet',H(),lambda x:'<strong>tre</strong>' in x)
    d.find_element(By.CSS_SELECTOR,'.sats-bar [aria-label="Länk"]').click(); time.sleep(.3); keys('c.se'); keys(Keys.ENTER); check('länk från fäst meny',H(),lambda x:'href="https://c.se"' in x); d.save_screenshot(f'{SHOTS}v4_{sys.argv[1]}.png')
    check('inga fel',d.execute_script("return __e"),[])
finally: print(r[0],'ok',r[1],'fel'); d.quit()
