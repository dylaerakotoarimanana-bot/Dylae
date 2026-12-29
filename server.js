const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {DatabaseSync}=require('node:sqlite');
const totp=require('./totp');

function createApp(dbFile=path.join(__dirname,'unetime.db')){
const db=new DatabaseSync(dbFile);
db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));
const q=(sql,...a)=>db.prepare(sql).all(...a);
const one=(sql,...a)=>db.prepare(sql).get(...a);
const run=(sql,...a)=>db.prepare(sql).run(...a);
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const hash=(pw,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(pw,salt,64).toString('hex');
const check=(pw,stored)=>crypto.timingSafeEqual(Buffer.from(hash(pw,stored.split(':')[0])),Buffer.from(stored));
const streams=new Map();
const push=(uid,type)=>{for(const r of streams.get(uid)||[])r.res.write(`data: ${JSON.stringify({type})}\n\n`);};
const closeStreams=(uid,keep)=>{for(const s of streams.get(uid)||[])if(s.sid!==keep)s.res.end();};
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const text=(v,max,label)=>{v=typeof v==='string'?v.trim():'';if(!v||v.length>max)fail(400,`${label} : de 1 à ${max} caractères.`);return v;};
const pass=v=>{if(typeof v!=='string'||v.length<8||v.length>128)fail(400,'Mot de passe : de 8 à 128 caractères.');return v;};
const attempts=new Map();
const limit=key=>{const now=Date.now(),a=(attempts.get(key)||[]).filter(t=>now-t<600000);if(a.length>=8)fail(429,'Trop de tentatives. Réessaie dans 10 minutes.');a.push(now);attempts.set(key,a);};
const hidden=id=>!!one('SELECT 1 FROM deactivated WHERE user_id=?',id);
const friends=(a,b)=>!hidden(a)&&!hidden(b)&&!!one("SELECT 1 FROM friendships WHERE status='accepted' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))",a,b,b,a);

function session(res,req,uid){
  const token=crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions(token,user_id,device,created) VALUES(?,?,?,?)',sha(token),uid,String(req.headers['user-agent']||'Appareil inconnu').slice(0,200),Date.now());
  res.setHeader('Set-Cookie',`sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${process.env.SECURE_COOKIE?'; Secure':''}`);
}
const me=id=>one('SELECT id,handle,name,bio,email,phone FROM users WHERE id=?',id);

const photo=v=>{if(!v)return null;if(typeof v!=='string'||v.length>500000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(v))fail(400,'Photo invalide ou trop lourde.');return v;};
const content=body=>{const image=photo(body.image),t=String(body.body||'').trim();if(t.length>1000||(!t&&!image))fail(400,'Ajoute un texte (1000 caractères max.) ou une photo.');return [t,image];};

const blocked=(a,b)=>!!one('SELECT 1 FROM blocks WHERE (by_id=? AND target_id=?) OR (by_id=? AND target_id=?)',a,b,b,a);
const visiblePost=(uid,id)=>{const p=one('SELECT user_id FROM posts WHERE id=?',Number(id));if(!p||!canSee(uid,p.user_id))fail(404,'Publication introuvable.');return p;};

const checkPassword=(uid,pw)=>{limit('pw:'+uid);if(!check(String(pw||''),one('SELECT password FROM users WHERE id=?',uid).password))fail(403,'Mot de passe incorrect.');attempts.delete('pw:'+uid);};
const useCode=(uid,input)=>{const f=one('SELECT secret,used FROM twofa WHERE user_id=?',uid),step=f&&totp.verify(f.secret,input,f.used);if(!step)return false;run('UPDATE twofa SET used=? WHERE user_id=?',step,uid);return true;};

const canSee=(uid,a)=>uid===a||(!blocked(uid,a)&&!hidden(a)&&(friends(uid,a)||!!one('SELECT 1 FROM profiles WHERE user_id=? AND public=1',a)));
const notify=(to,actor,type)=>{if(to===actor||blocked(to,actor)||one('SELECT 1 FROM muted WHERE user_id=? AND type=?',to,type))return;run('INSERT INTO notifications(user_id,actor,type,created) VALUES(?,?,?,?)',to,actor,type,Date.now());push(to,'notification');};
const mentions=(uid,t)=>{for(const h of new Set((t.toLowerCase().match(/@[a-z][a-z0-9_]{3,19}/g)||[]).slice(0,10))){const u=one('SELECT id FROM users WHERE handle=?',h.slice(1));if(u&&canSee(u.id,uid))notify(u.id,uid,'mention');}};
// view : fil (amis et abonnements), trend, saved, user ; ou recherche par texte / hashtag
function listPosts(uid,url){
  const view=url.searchParams.get('view')||'feed',who=Number(url.searchParams.get('user')),term=(url.searchParams.get('q')||'').trim().toLowerCase();
  const all=q(`SELECT p.id,p.body,p.created,p.user_id,u.name,u.handle,(SELECT image FROM photos x WHERE x.post_id=p.id) image,e.place,e.more,
   (SELECT count(*) FROM likes l WHERE l.post_id=p.id) likes,EXISTS(SELECT 1 FROM likes l WHERE l.post_id=p.id AND l.user_id=?) liked,
   EXISTS(SELECT 1 FROM saved s WHERE s.post_id=p.id AND s.user_id=?) saved,(SELECT avatar FROM profiles a WHERE a.user_id=u.id) avatar
   FROM posts p JOIN users u ON u.id=p.user_id LEFT JOIN post_extra e ON e.post_id=p.id ORDER BY p.id DESC LIMIT 500`,uid,uid);
  const follows=new Set(q('SELECT followed FROM follows WHERE follower=?',uid).map(x=>x.followed));
  let list=all.filter(p=>canSee(uid,p.user_id));
  if(term)list=list.filter(p=>p.body.toLowerCase().includes(term));
  else if(view==='user')list=list.filter(p=>p.user_id===who);
  else if(view==='saved')list=list.filter(p=>p.saved);
  else if(view==='trend')list.sort((a,b)=>b.likes-a.likes||b.id-a.id);
  else list=list.filter(p=>p.user_id===uid||follows.has(p.user_id)||friends(uid,p.user_id));
  return list.slice(0,30).map(p=>({...p,more:JSON.parse(p.more||'[]')}));
}

const routes={
'POST /api/register':({body,req,res})=>{
  limit('reg:'+req.socket.remoteAddress);
  const name=text(body.name,60,'Nom'),handle=String(body.handle||'').toLowerCase().trim();
  if(!/^[a-z][a-z0-9_]{3,19}$/.test(handle))fail(400,'Identifiant : 4 à 20 lettres, chiffres ou _, commençant par une lettre.');
  const contact=String(body.contact||'').trim().toLowerCase();
  const email=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)?contact:null;
  const phone=!email&&/^\+?\d{8,15}$/.test(contact.replace(/[\s.-]/g,''))?contact.replace(/[\s.-]/g,''):null;
  if(!email&&!phone)fail(400,'Entre un e-mail ou un numéro de téléphone valide.');
  if(one('SELECT 1 FROM users WHERE handle=? OR email=? OR phone=?',handle,email,phone))fail(409,'Identifiant, e-mail ou téléphone déjà utilisé.');
  const r=run('INSERT INTO users(handle,name,email,phone,password) VALUES(?,?,?,?,?)',handle,name,email,phone,hash(pass(body.password)));
  session(res,req,Number(r.lastInsertRowid));return me(Number(r.lastInsertRowid));
},
'POST /api/login':({body,req,res})=>{
  const id=String(body.login||'').trim().toLowerCase();limit('log:'+req.socket.remoteAddress+':'+id);
  const u=one('SELECT id,password FROM users WHERE handle=? OR email=? OR phone=?',id,id,id.replace(/[\s.-]/g,''));
  if(!u||!check(String(body.password||''),u.password))fail(401,'Identifiant ou mot de passe incorrect.');
  if(one('SELECT 1 FROM twofa WHERE user_id=? AND enabled=1',u.id)){
    if(!body.code)fail(401,'Entre le code à 6 chiffres de ton application d’authentification.');
    if(!useCode(u.id,body.code))fail(401,'Code de vérification incorrect.');
  }
  if(one('SELECT 1 FROM suspended WHERE user_id=?',u.id))fail(403,'Ce compte est suspendu.');
  run('DELETE FROM deactivated WHERE user_id=?',u.id);
  attempts.delete('log:'+req.socket.remoteAddress+':'+id);session(res,req,u.id);return me(u.id);
},
'POST /api/reset':({body,req})=>{
  const id=String(body.login||'').trim().toLowerCase();limit('reset:'+req.socket.remoteAddress);limit('reset-id:'+id);
  const u=one('SELECT u.id,r.code FROM users u JOIN recovery r ON r.user_id=u.id WHERE u.handle=? OR u.email=? OR u.phone=?',id,id,id.replace(/[\s.-]/g,''));
  if(!u||u.code!==sha(String(body.recovery||'').replace(/[^a-z0-9]/gi,'').toLowerCase()))fail(401,'Identifiant ou code de secours incorrect.');
  run('UPDATE users SET password=? WHERE id=?',hash(pass(body.password)),u.id);
  for(const t of ['recovery','twofa','sessions'])run(`DELETE FROM ${t} WHERE user_id=?`,u.id);closeStreams(u.id);return {};
},
'POST /api/recovery':({uid,body})=>{checkPassword(uid,body.password);const c=crypto.randomBytes(10).toString('hex');run('INSERT OR REPLACE INTO recovery VALUES(?,?)',uid,sha(c));return {code:c.match(/.{4}/g).join('-')};},
'GET /api/security':({uid})=>({twofa:!!one('SELECT 1 FROM twofa WHERE user_id=? AND enabled=1',uid),recovery:!!one('SELECT 1 FROM recovery WHERE user_id=?',uid)}),
'POST /api/2fa/setup':({uid,body})=>{checkPassword(uid,body.password);if(one('SELECT 1 FROM twofa WHERE user_id=? AND enabled=1',uid))fail(409,'Déjà activée.');const secret=totp.newSecret();run('INSERT OR REPLACE INTO twofa(user_id,secret) VALUES(?,?)',uid,secret);return {secret};},
'POST /api/2fa/enable':({uid,body})=>{limit('2fa:'+uid);if(!useCode(uid,body.code))fail(400,'Code incorrect.');run('UPDATE twofa SET enabled=1 WHERE user_id=?',uid);attempts.delete('2fa:'+uid);return {};},
'POST /api/2fa/disable':({uid,body})=>{checkPassword(uid,body.password);if(!useCode(uid,body.code))fail(400,'Code incorrect.');run('DELETE FROM twofa WHERE user_id=?',uid);return {};},
'POST /api/account/deactivate':({uid,body})=>{checkPassword(uid,body.password);run('INSERT OR IGNORE INTO deactivated VALUES(?)',uid);run('DELETE FROM sessions WHERE user_id=?',uid);closeStreams(uid);return {};},
'GET /api/me':({uid})=>me(uid),
'POST /api/logout':({uid,sid})=>{run('DELETE FROM sessions WHERE token=?',sid);for(const s of streams.get(uid)||[])if(s.sid===sid)s.res.end();return {};},
'POST /api/logout-all':({uid})=>{run('DELETE FROM sessions WHERE user_id=?',uid);closeStreams(uid);return {};},
'GET /api/sessions':({uid,sid})=>q('SELECT token,device,created FROM sessions WHERE user_id=? ORDER BY created DESC',uid).map(s=>({device:s.device,created:s.created,current:s.token===sid})),
'POST /api/profile':({uid,body})=>{run('UPDATE users SET name=?,bio=? WHERE id=?',text(body.name,60,'Nom'),String(body.bio||'').slice(0,160),uid);return me(uid);},
'POST /api/password':({uid,sid,body})=>{
  limit('pw:'+uid);
  if(!check(String(body.current||''),one('SELECT password FROM users WHERE id=?',uid).password))fail(403,'Mot de passe actuel incorrect.');
  run('UPDATE users SET password=? WHERE id=?',hash(pass(body.next)),uid);run('DELETE FROM sessions WHERE user_id=? AND token<>?',uid,sid);closeStreams(uid,sid);return {};
},
'GET /api/users':({uid,url})=>{
  const s=(url.searchParams.get('q')||'').trim().toLowerCase().replace(/^@/,'');if(s.length<2)return [];
  return q("SELECT id,handle,name FROM users WHERE id<>? AND (instr(handle,?)>0 OR instr(lower(name),?)>0) AND id NOT IN(SELECT user_id FROM deactivated UNION SELECT target_id FROM blocks WHERE by_id=? UNION SELECT by_id FROM blocks WHERE target_id=?) LIMIT 20",uid,s,s,uid,uid);
},
'GET /api/contacts':({uid})=>({
  friends:q("SELECT u.id,u.handle,u.name FROM friendships f JOIN users u ON u.id=CASE WHEN f.from_id=? THEN f.to_id ELSE f.from_id END WHERE f.status='accepted' AND ? IN(f.from_id,f.to_id) AND u.id NOT IN(SELECT user_id FROM deactivated) ORDER BY u.name",uid,uid),
  requests:q("SELECT u.id,u.handle,u.name FROM friendships f JOIN users u ON u.id=f.from_id WHERE f.to_id=? AND f.status='pending' AND u.id NOT IN(SELECT user_id FROM deactivated)",uid)
}),
'POST /api/friends/request':({uid,body})=>{
  const to=Number(body.id);if(to===uid||!me(to)||hidden(to)||blocked(uid,to))fail(404,'Utilisateur introuvable.');
  if(one('SELECT 1 FROM friendships WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)',uid,to,to,uid))fail(409,'Une demande ou une amitié existe déjà.');
  run("INSERT INTO friendships VALUES(?,?,'pending')",uid,to);notify(to,uid,'demande d’ami');push(to,'contacts');return {};
},
'POST /api/friends/answer':({uid,body})=>{
  const from=Number(body.id);
  const r=body.accept===true?run("UPDATE friendships SET status='accepted' WHERE from_id=? AND to_id=? AND status='pending'",from,uid):run("DELETE FROM friendships WHERE from_id=? AND to_id=? AND status='pending'",from,uid);
  if(!r.changes)fail(404,'Demande introuvable.');push(from,'contacts');return {};
},
'GET /api/messages':({uid,url})=>{
  const other=Number(url.searchParams.get('with'));if(!friends(uid,other))fail(403,'Vous devez être amis.');
  return q('SELECT id,from_id,body,created,x.image,x.reply FROM messages LEFT JOIN message_extra x ON x.message_id=id WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?) ORDER BY id DESC LIMIT 100',uid,other,other,uid).reverse();
},
'POST /api/messages':({uid,body})=>{
  const to=Number(body.to);if(!friends(uid,to))fail(403,'Vous devez être amis.');
  const [t,image]=content(body);const id=run('INSERT INTO messages(from_id,to_id,body,created) VALUES(?,?,?,?)',uid,to,t,Date.now()).lastInsertRowid;
  run('INSERT INTO message_extra VALUES(?,?,?)',id,image,String(body.reply||'').slice(0,80));notify(to,uid,'message');push(to,'message');push(uid,'message');return {};
},
'POST /api/messages/delete':({uid,body})=>{const m=one('SELECT to_id FROM messages WHERE id=? AND from_id=?',Number(body.id),uid);if(!m)fail(404,'Message introuvable.');run('DELETE FROM messages WHERE id=?',Number(body.id));push(m.to_id,'message');return {};},
'POST /api/stories/view':({uid,body})=>{const s=one('SELECT user_id FROM stories WHERE id=?',Number(body.id));if(!s||!canSee(uid,s.user_id))fail(404,'Story introuvable.');if(s.user_id!==uid)run('INSERT OR IGNORE INTO story_views VALUES(?,?)',Number(body.id),uid);return {};},
'GET /api/stories/views':({uid,url})=>q('SELECT u.name FROM story_views v JOIN users u ON u.id=v.user_id JOIN stories s ON s.id=v.story_id WHERE s.id=? AND s.user_id=?',Number(url.searchParams.get('id')),uid),
'GET /api/posts':({uid,url})=>listPosts(uid,url),
'POST /api/posts':({uid,body})=>{
  const extra=Array.isArray(body.more)?body.more.slice(0,3).map(photo).filter(Boolean):[];
  const [t,image]=content(body);const id=run('INSERT INTO posts(user_id,body,created) VALUES(?,?,?)',uid,t,Date.now()).lastInsertRowid;
  if(image)run('INSERT INTO photos VALUES(?,?)',id,image);
  run('INSERT INTO post_extra VALUES(?,?,?)',id,String(body.place||'').trim().slice(0,80),JSON.stringify(extra));mentions(uid,t);return {};
},
'POST /api/posts/save':({uid,body})=>{visiblePost(uid,body.id);if(!run('DELETE FROM saved WHERE user_id=? AND post_id=?',uid,Number(body.id)).changes)run('INSERT INTO saved VALUES(?,?)',uid,Number(body.id));return {};},
'POST /api/posts/share':({uid,body})=>{visiblePost(uid,body.id);const to=Number(body.to);if(!friends(uid,to))fail(403,'Vous devez être amis.');
  const p=one('SELECT p.body,u.handle FROM posts p JOIN users u ON u.id=p.user_id WHERE p.id=?',Number(body.id));
  run('INSERT INTO messages(from_id,to_id,body,created) VALUES(?,?,?,?)',uid,to,`Publication de @${p.handle} : ${p.body}`.slice(0,2000),Date.now());push(to,'message');return {};},
'GET /api/stories':({uid})=>{run('DELETE FROM stories WHERE created<?',Date.now()-86400000);return q(`SELECT s.id,s.user_id,s.body,s.image,s.created,u.name FROM stories s JOIN users u ON u.id=s.user_id
  WHERE s.user_id NOT IN(SELECT user_id FROM deactivated) AND (s.user_id=? OR EXISTS(SELECT 1 FROM friendships f WHERE f.status='accepted' AND ((f.from_id=? AND f.to_id=s.user_id) OR (f.to_id=? AND f.from_id=s.user_id))))
  ORDER BY s.id DESC LIMIT 30`,uid,uid,uid);},
'POST /api/stories':({uid,body})=>{const [t,image]=content(body);run('INSERT INTO stories(user_id,body,image,created) VALUES(?,?,?,?)',uid,t,image,Date.now());return {};},
'POST /api/stories/delete':({uid,body})=>{if(!run('DELETE FROM stories WHERE id=? AND user_id=?',Number(body.id),uid).changes)fail(404,'Story introuvable.');return {};},
'POST /api/posts/like':({uid,body})=>{
  const p=visiblePost(uid,body.id);
  if(!run('DELETE FROM likes WHERE post_id=? AND user_id=?',Number(body.id),uid).changes){run('INSERT INTO likes VALUES(?,?)',Number(body.id),uid);notify(p.user_id,uid,'like');}return {};
},
'POST /api/posts/delete':({uid,body})=>{if(!run('DELETE FROM posts WHERE id=? AND user_id=?',Number(body.id),uid).changes)fail(404,'Publication introuvable.');return {};},
'GET /api/comments':({uid,url})=>{const id=Number(url.searchParams.get('post'));visiblePost(uid,id);
  return q('SELECT c.id,c.user_id,c.body,u.name FROM comments c JOIN users u ON u.id=c.user_id WHERE c.post_id=? AND c.user_id NOT IN(SELECT user_id FROM deactivated) AND c.user_id NOT IN(SELECT target_id FROM blocks WHERE by_id=?) ORDER BY c.id LIMIT 200',id,uid);},
'POST /api/comments':({uid,body})=>{const p=visiblePost(uid,body.post);if(blocked(uid,p.user_id))fail(404,'Publication introuvable.');run('INSERT INTO comments(post_id,user_id,body,created) VALUES(?,?,?,?)',Number(body.post),uid,text(body.body,500,'Commentaire'),Date.now());notify(p.user_id,uid,'commentaire');mentions(uid,body.body);return {};},
'POST /api/posts/edit':({uid,body})=>{if(!run('UPDATE posts SET body=? WHERE id=? AND user_id=?',text(body.body,1000,'Publication'),Number(body.id),uid).changes)fail(404,'Publication introuvable.');return {};},
'GET /api/blocks':({uid})=>q('SELECT u.id,u.handle,u.name FROM blocks b JOIN users u ON u.id=b.target_id WHERE b.by_id=?',uid),
'POST /api/block':({uid,body})=>{const id=Number(body.id);if(id===uid||!me(id))fail(404,'Utilisateur introuvable.');
  run('INSERT OR IGNORE INTO blocks VALUES(?,?)',uid,id);run('DELETE FROM follows WHERE (follower=? AND followed=?) OR (follower=? AND followed=?)',uid,id,id,uid);run('DELETE FROM friendships WHERE (from_id=? AND to_id=?) OR (from_id=? AND to_id=?)',uid,id,id,uid);push(id,'contacts');return {};},
'POST /api/unblock':({uid,body})=>{run('DELETE FROM blocks WHERE by_id=? AND target_id=?',uid,Number(body.id));return {};},
'GET /api/export':({uid})=>({profil:me(uid),publications:q('SELECT body,created FROM posts WHERE user_id=?',uid),commentaires:q('SELECT body,created FROM comments WHERE user_id=?',uid),
  stories:q('SELECT body,created FROM stories WHERE user_id=?',uid),messagesEnvoyes:q('SELECT body,created FROM messages WHERE from_id=?',uid)}),
'POST /api/account/delete':({uid,body})=>{
  limit('del:'+uid);if(!check(String(body.password||''),one('SELECT password FROM users WHERE id=?',uid).password))fail(403,'Mot de passe incorrect.');
  closeStreams(uid);db.exec('BEGIN');
  try{
    for(const sql of ['DELETE FROM likes WHERE user_id=?','DELETE FROM comments WHERE user_id=?','DELETE FROM posts WHERE user_id=?','DELETE FROM stories WHERE user_id=?'])run(sql,uid);
    run('DELETE FROM messages WHERE from_id=? OR to_id=?',uid,uid);run('DELETE FROM friendships WHERE from_id=? OR to_id=?',uid,uid);run('DELETE FROM blocks WHERE by_id=? OR target_id=?',uid,uid);
    run('DELETE FROM users WHERE id=?',uid);db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
  return {};
},
};

Object.assign(routes,require('./social')({q,one,run,fail,text,photo,push,friends,hidden,blocked,canSee,closeStreams,notify}));

const files={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/style.css':['style.css','text/css'],'/logo.svg':['logo.svg','image/svg+xml']};
const server=http.createServer(async(req,res)=>{
  const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
  try{
    const url=new URL(req.url,'http://x');
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:");
    if(req.method==='GET'&&Object.hasOwn(files,url.pathname)){const [f,t]=files[url.pathname];res.writeHead(200,{'Content-Type':t+'; charset=utf-8'});return res.end(fs.readFileSync(path.join(__dirname,'public',f)));}
    const token=/(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie||'')?.[1];
    const sid=token&&sha(token);
    const uid=sid&&one('SELECT user_id FROM sessions WHERE token=? AND created>?',sid,Date.now()-2592000000)?.user_id;
    if(req.method==='GET'&&url.pathname==='/api/events'){
      if(!uid)fail(401,'Connecte-toi.');
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});res.write(':ok\n\n');
      const s={res,sid},set=streams.get(uid)||new Set();set.add(s);streams.set(uid,set);res.on('close',()=>set.delete(s));return;
    }
    const key=req.method+' '+url.pathname;if(!Object.hasOwn(routes,key))fail(404,'Page introuvable.');
    if(!uid&&!['POST /api/register','POST /api/login','POST /api/reset'].includes(key))fail(401,'Connecte-toi.');
    let body={};
    if(req.method==='POST'){
      if(!String(req.headers['content-type']).startsWith('application/json'))fail(415,'JSON attendu.');
      let raw='';for await(const c of req){raw+=c;if(raw.length>(/\/api\/(posts|stories|messages|profile\/extra)$/.test(url.pathname)?2100000:20000))fail(413,'Contenu trop volumineux.');}
      try{body=JSON.parse(raw||'{}')||{};}catch{fail(400,'JSON invalide.');}
    }
    send(200,await routes[key]({req,res,url,body,uid,sid}));
  }catch(e){if(!e.status)console.error(e);send(e.status||500,{error:e.status?e.message:'Erreur du serveur.'});}
});
server.on('close',()=>db.close());
return server;
}
module.exports={createApp};
if(require.main===module){const port=process.env.PORT||3000;createApp().listen(port,()=>console.log('UNETIME : http://localhost:'+port));}
