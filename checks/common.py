"""Shared by the checks. Settings come from the environment, see README.md in this folder."""
import asyncio, json, mimetypes, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
TMP = os.environ.get('SATS_TMP', '/tmp/sats-checks').rstrip('/') + '/'
SHOTS = TMP + 'shots/'
os.makedirs(SHOTS, exist_ok=True)
URL = os.environ.get('SATS_URL', 'http://localhost:8124/')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
# MOTION=1 runs with animations, and waits for them. Otherwise the page is asked for less motion.
MO = os.environ.get('MOTION')
# The demo takes its fonts from jsdelivr. Here they come from npm, since the network may be closed.
FS = TMP + 'node_modules/'

async def route(r):
    u=r.request.url
    if 'cdn.jsdelivr.net/npm/' in u:
        p=u.split('/npm/')[1].split('?')[0]; import re
        p=FS+re.sub(r'@5\.3\.1','',p)
        if os.path.exists(p): return await r.fulfill(path=p,content_type=mimetypes.guess_type(p)[0] or 'font/woff2',headers={'access-control-allow-origin':'*'})
    await r.continue_()
STUB='''window.claude={use:async n=>n==='sample'?async(p,o)=>{window.__prompt=p;await new Promise(r=>setTimeout(r,150));return {text:JSON.stringify([{block:1,find:"Det är faktiskt så att det redan är kö",replace:"Det är redan kö",reason:"Utfyllnad"},{block:1,find:"inom loppet av",replace:"på",reason:"Enklare ord"},{block:3,find:"Hon har valt att fatta beslutet att inte utöka verksamheten i nuläget.",replace:"Hon tänker inte baka mer.",reason:"Klarspråk"},{block:4,find:"kanel bullar",replace:"kanelbullar",reason:"Särskrivning"}])}}:null}'''
