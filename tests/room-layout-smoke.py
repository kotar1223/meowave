"""Real compact conversation/room geometry with invented, isolated fixtures.
Usage: python tests/room-layout-smoke.py dist /path/to/chromium [screenshots-dir]
All network except local dist is aborted; no message sends or room operations.
"""
import ast,mimetypes,sys
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve(); host='room-layout.test'
mock=next(ast.literal_eval(n.value) for n in ast.parse(Path(__file__).with_name('messenger-focus-smoke.py').read_text()).body if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='MOCK')
long='ОченьДлинныйСинтетическийНикБезПробелов'*3
mock=mock.replace('Ada Fixture',long).replace('Bea Fixture','Второй синтетический участник').replace('synthetic unread','СинтетическоеСообщениеБезПробелов'*10).replace('synthetic read','Только демо')
mock=mock.replace('let ids=null,peer=null, single=false,write=null;', 'let ids=null,peer=null, single=false,write=null,room=null,gt=null;').replace('f.messages.filter(m=>(!ids||ids.includes(m.id))&&(!peer||m.sender===peer))','(room?(f.roomMessages||[]):f.messages).filter(m=>(!ids||ids.includes(m.id))&&(!peer||m.sender===peer)&&(gt==null||m.id>gt))').replace('if(k==="insert")write=args[0];','if(k==="insert")write=args[0];if(k==="eq"&&args[0]==="room_id")room=args[1];if(k==="gt"&&args[0]==="id")gt=args[1];')
def serve(r):
 u=urlparse(r.request.url)
 if u.hostname!=host:return r.abort()
 f=(root/(u.path.lstrip('/') or 'index.html')).resolve()
 if not f.is_file() or not f.is_relative_to(root):return r.fulfill(status=404,body='')
 return r.fulfill(path=f,content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream')
def shot(p,label):
 if len(sys.argv)>3:
  d=Path(sys.argv[3]);d.mkdir(parents=True,exist_ok=True);p.screenshot(path=str(d/(label+'.png')))
def compose(p,sel):
 c=p.locator(sel); c.locator('.minp').fill(('Очень длинный синтетический черновик, не отправлять.\n'*16).strip())
 data=c.evaluate('''c=>{const b=c.getBoundingClientRect(),a=c.querySelector('.mbar').getBoundingClientRect(),p=c.parentElement.getBoundingClientRect(),log=c.querySelector('.mlog');return {bounds:[b.left,b.right,b.bottom],parent:[p.left,p.right],bar:[a.left,a.right,a.bottom],log:log.clientHeight,controls:[...c.querySelectorAll('.mbar button')].map(e=>{let r=e.getBoundingClientRect();return [r.left,r.right,r.top,r.bottom,r.width,r.height,e.getAttribute('aria-label')]})}}''')
 l,r,b=data['bounds']; pl,pr=data['parent']; al,ar,ab=data['bar']; assert l>=pl-1 and r<=pr+1 and al>=l-1 and ar<=r+1 and ab<=b+1,data
 assert data['log']>=16,data
 assert data['controls'] and all(x[0]>=al-1 and x[1]<=ar+1 and x[3]<=b+1 and x[4]>=43.5 and x[5]>=43.5 and x[6] for x in data['controls']),data
 return data
ROOM='''() => {const f=fixture,me=sbUser.id;const long="ОченьДлинныйСинтетическийНикБезПробелов".repeat(3), track={id:'fixture-track',s:'local',a:'Синтетический исполнитель',t:'Длинное название дорожки для теста',d:320};const r={id:'local-room-fixture',name:'Демонстрационная комната',join_code:'DEMO2026',is_private:true,playing:false,owner_id:me,host_id:me,track};SOC.room=r;SOC.roomRole='owner';SOC.roomMembers=[{user_id:me,role:'owner',profile:{id:me,username:'Синтетический ведущий'}},{user_id:f.A,role:'dj',profile:{id:f.A,username:long}},{user_id:f.B,role:'listener',profile:{id:f.B,username:long}}];SOC.roomQueue=[1,2,3].map(id=>({id,track:{...track,id:'track'+id,t:`Демонстрационная дорожка ${id} с длинным названием`}}));SOC.requests=[{id:12,user_id:f.A,track:{...track,t:'Длинный синтетический запрос'}}];f.roomMessages=[{...f.row(21,f.A,'Синтетическое сообщение '+long.repeat(4),true),room_id:r.id},{...f.row(22,me,'Только демонстрация',true),room_id:r.id}];document.getElementById('roombody').innerHTML=rmRoomHtml(r);paintRoomMembers();paintRoomNow();paintRoomLists();msRoomMount(document.getElementById('roomchat'),r)}'''
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox','--mute-audio'])
 for w,h,mob in [(320,640,True),(390,844,True),(1366,800,False)]:
  for theme in ('dark','light'):
   p=browser.new_page(viewport={'width':w,'height':h},reduced_motion='reduce',service_workers='block',has_touch=mob,is_mobile=mob)
   p.set_default_timeout(6000);p.route('**/*',serve);errors=[];p.on('pageerror',lambda e: errors.append(str(e)))
   p.goto(f'https://{host}/?mobile={int(mob)}');p.wait_for_function('window.MWCommunications && document.documentElement.dataset.focusReady==="true"')
   for _ in range(5):p.locator('#obnext').click()
   p.evaluate(mock);p.evaluate("window.dispatchEvent(new Event('mw:focus-account'));setTheme('"+theme+"')");p.locator('[data-nav=home]').click()
   if mob:p.locator('#nav-more-btn').click();p.locator('#focus-more-chats').click()
   else:p.locator('#focus-comm-open').click()
   p.wait_for_selector('#v-chats[data-comm-panel=true] #msgr-list [data-peer]');p.locator(f'#msgr-list [data-peer="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"]').click()
   p.wait_for_selector('#msgr-main .mrow');dm=compose(p,'#msgr-main .mconv');shot(p,f'{w}-{theme}-dm')
   p.locator('[data-comm-tab=rooms]').click();p.evaluate(ROOM);p.locator('[data-comm-room=members]').click();p.wait_for_selector('#rmx-mem .rmx-mchip')
   m=p.locator('#rmx-mem').evaluate('''n=>{let parent=n.getBoundingClientRect();return [...n.querySelectorAll('.rmx-mchip')].map(c=>{let r=c.getBoundingClientRect();return {width:r.width,limits:[r.left-parent.left,parent.right-r.right],name:c.querySelector('i').textContent,tools:[...c.querySelectorAll('.tools button')].map(e=>{let x=e.getBoundingClientRect();return [x.left-r.left,r.right-x.right,x.width,x.height,e.getAttribute('aria-label')]})}})}''')
   assert len(m)==3 and long in m[1]['name'] and all(min(x['limits'])>=-1 and all(min(b[:2])>=-1 and b[2]>=43.5 and b[3]>=43.5 and b[4] for b in x['tools']) for x in m),m
   p.locator('#rmx-mem .rmx-mchip').last.scroll_into_view_if_needed();shot(p,f'{w}-{theme}-members')
   p.locator('[data-comm-room=queue]').click();p.wait_for_selector('#roomql .rmx-row');rows=p.locator('#roomql .rmx-row,#roomreqs .rmx-row').evaluate_all('''rows=>rows.map(r=>{let p=r.getBoundingClientRect(),m=r.querySelector('.meta').getBoundingClientRect(),a=r.querySelector('.acts')?.getBoundingClientRect();return [m.width,p.right-m.right,a?a.top-m.bottom:0,...[...r.querySelectorAll('.acts button')].map(e=>{let b=e.getBoundingClientRect();return Math.min(b.left-p.left,p.right-b.right)})]})''')
   assert len(rows)==4 and all(x[0]>=80 and min(x[1:])>=-1 for x in rows),rows
   p.locator('#roomql .rmx-row').nth(1).scroll_into_view_if_needed();shot(p,f'{w}-{theme}-queue')
   p.wait_for_function("document.querySelectorAll('#roomchat .mrow').length>=2")
   p.locator('[data-comm-room=chat]').click();p.wait_for_selector('#roomchat .minp')
   p.wait_for_function("(()=>{let l=document.querySelector('#roomchat .mlog');return l.clientHeight>0&&l.scrollHeight-l.scrollTop-l.clientHeight<2})()")
   reveal=p.locator('#roomchat').evaluate('''n=>{let b=n.getBoundingClientRect(),host=n.closest('[data-comm-panel=true]').getBoundingClientRect(),header=document.querySelector('#v-rooms .comm-header-slot').getBoundingClientRect();return [Math.min(b.bottom,host.bottom)-Math.max(b.top,header.bottom),b.y,header.bottom,host.bottom]}''')
   assert reveal[0]>=70,reveal
   old=p.locator('#roomchat .mlog').evaluate('e=>{e.scrollTop=25;return e.scrollTop}')
   p.wait_for_timeout(120)
   p.locator('[data-comm-room=members]').click();p.locator('[data-comm-room=chat]').click()
   restored=p.locator('#roomchat .mlog').evaluate('e=>e.scrollTop');assert abs(restored-old)<=2,(old,restored)
   room=compose(p,'#roomchat .mconv');p.locator('#roomchat .mbar').scroll_into_view_if_needed();shot(p,f'{w}-{theme}-room-chat')
   assert p.evaluate('fixture.writes.length')==0 and not errors,errors
   print(f'{w} {theme}: DM/room composer, all member tools, queue metadata and requests fit; no writes/errors ({dm["log"]}/{room["log"]}px logs)',flush=True);p.close()
 browser.close()
