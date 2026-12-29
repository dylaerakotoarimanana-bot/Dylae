// Profils, abonnements, notifications, groupes, signalements et administration
module.exports=({q,one,run,fail,text,photo,push,friends,hidden,blocked,canSee,closeStreams,notify})=>{
const person=id=>{const u=one('SELECT id,handle,name,bio FROM users WHERE id=?',id);if(!u)fail(404,'Utilisateur introuvable.');return u;};
const isAdmin=uid=>!!process.env.ADMIN&&one('SELECT handle FROM users WHERE id=?',uid).handle===process.env.ADMIN.toLowerCase();
const admin=uid=>{if(!isAdmin(uid))fail(403,'Réservé à l’administrateur.');};
const member=(uid,g)=>{if(!one('SELECT 1 FROM members WHERE group_id=? AND user_id=?',g,uid))fail(403,'Tu n’es pas membre de ce groupe.');return one('SELECT * FROM groups_ WHERE id=?',g);};
const owner=(uid,g)=>{const x=member(uid,g);if(x.owner!==uid)fail(403,'Réservé au créateur du groupe.');return x;};
const profileRow=id=>run('INSERT OR IGNORE INTO profiles(user_id) VALUES(?)',id);
return {
'GET /api/profile':({uid,url})=>{
  const id=Number(url.searchParams.get('id'))||uid;if(id!==uid&&(hidden(id)||blocked(uid,id)))fail(404,'Utilisateur introuvable.');
  const u=person(id),p=one('SELECT * FROM profiles WHERE user_id=?',id)||{};
  const count=(sql)=>one(sql,id).n;
  return {...u,avatar:p.avatar||null,cover:p.cover||null,link:p.link||'',public:!!p.public,verified:!!p.verified,admin:id===uid&&isAdmin(uid),
    followers:count('SELECT count(*) n FROM follows WHERE followed=?'),following:count('SELECT count(*) n FROM follows WHERE follower=?'),posts:count('SELECT count(*) n FROM posts WHERE user_id=?'),
    followed:!!one('SELECT 1 FROM follows WHERE follower=? AND followed=?',uid,id),friend:friends(uid,id),visible:canSee(uid,id)};
},
'POST /api/profile/extra':({uid,body})=>{
  profileRow(uid);const link=String(body.link||'').trim();
  if(link&&!/^https?:\/\/\S{3,200}$/.test(link))fail(400,'Le lien doit commencer par http:// ou https://');
  run('UPDATE profiles SET link=?,public=? WHERE user_id=?',link,body.public?1:0,uid);
  if(!body.public)run('DELETE FROM follows WHERE followed=?',uid);
  for(const k of ['avatar','cover'])if(body[k])run(`UPDATE profiles SET ${k}=? WHERE user_id=?`,photo(body[k]),uid);
  return {};
},
'POST /api/follow':({uid,body})=>{
  const id=Number(body.id);person(id);
  if(run('DELETE FROM follows WHERE follower=? AND followed=?',uid,id).changes)return {};
  if(id===uid||blocked(uid,id)||hidden(id)||!one('SELECT 1 FROM profiles WHERE user_id=? AND public=1',id))fail(403,'Compte privé : envoie une demande d’ami.');
  run('INSERT INTO follows VALUES(?,?)',uid,id);notify(id,uid,'abonné');return {};
},
'GET /api/suggestions':({uid})=>q(`SELECT u.id,u.handle,u.name FROM users u JOIN profiles p ON p.user_id=u.id AND p.public=1 WHERE u.id<>?
  AND u.id NOT IN(SELECT followed FROM follows WHERE follower=?) AND u.id NOT IN(SELECT user_id FROM deactivated)
  AND u.id NOT IN(SELECT target_id FROM blocks WHERE by_id=? UNION SELECT by_id FROM blocks WHERE target_id=?) ORDER BY random() LIMIT 8`,uid,uid,uid,uid),
'GET /api/notifications':({uid})=>{const list=q('SELECT n.type,n.created,n.seen,u.name,u.id actor FROM notifications n JOIN users u ON u.id=n.actor WHERE n.user_id=? ORDER BY n.id DESC LIMIT 60',uid);
  run('UPDATE notifications SET seen=1 WHERE user_id=?',uid);return {list,muted:q('SELECT type FROM muted WHERE user_id=?',uid).map(x=>x.type)};},
'GET /api/notifications/count':({uid})=>one('SELECT count(*) n FROM notifications WHERE user_id=? AND seen=0',uid),
'POST /api/notifications/mute':({uid,body})=>{const t=text(body.type,20,'Type');if(!run('DELETE FROM muted WHERE user_id=? AND type=?',uid,t).changes)run('INSERT INTO muted VALUES(?,?)',uid,t);return {};},

'GET /api/groups':({uid})=>({mine:q('SELECT g.* FROM groups_ g JOIN members m ON m.group_id=g.id WHERE m.user_id=? ORDER BY g.name',uid),
  open:q('SELECT * FROM groups_ WHERE public=1 AND id NOT IN(SELECT group_id FROM members WHERE user_id=?) ORDER BY id DESC LIMIT 30',uid)}),
'POST /api/groups':({uid,body})=>{const r=run('INSERT INTO groups_(owner,name,description,public) VALUES(?,?,?,?)',uid,text(body.name,60,'Nom'),String(body.description||'').slice(0,300),body.public?1:0);run('INSERT INTO members VALUES(?,?)',r.lastInsertRowid,uid);return {};},
'POST /api/groups/join':({uid,body})=>{if(!one('SELECT 1 FROM groups_ WHERE id=? AND public=1',Number(body.id)))fail(404,'Groupe introuvable.');run('INSERT OR IGNORE INTO members VALUES(?,?)',Number(body.id),uid);return {};},
'GET /api/group':({uid,url})=>{const id=Number(url.searchParams.get('id')),g=member(uid,id);return {...g,mine:g.owner===uid,
  members:q('SELECT u.id,u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.group_id=?',id),
  messages:q('SELECT m.id,m.user_id,m.body,u.name FROM group_messages m JOIN users u ON u.id=m.user_id WHERE m.group_id=? AND m.user_id NOT IN(SELECT target_id FROM blocks WHERE by_id=?) ORDER BY m.id DESC LIMIT 100',id,uid).reverse()};},
'POST /api/group/message':({uid,body})=>{const g=Number(body.id);member(uid,g);run('INSERT INTO group_messages(group_id,user_id,body,created) VALUES(?,?,?,?)',g,uid,text(body.body,2000,'Message'),Date.now());
  for(const m of q('SELECT user_id FROM members WHERE group_id=?',g))push(m.user_id,'message');return {};},
'POST /api/group/add':({uid,body})=>{const g=Number(body.id);owner(uid,g);if(!friends(uid,Number(body.user)))fail(403,'Tu peux ajouter seulement tes amis.');run('INSERT OR IGNORE INTO members VALUES(?,?)',g,Number(body.user));notify(Number(body.user),uid,'groupe');return {};},
'POST /api/group/remove':({uid,body})=>{const g=Number(body.id),who=Number(body.user);who===uid?member(uid,g):owner(uid,g);
  if(one('SELECT owner FROM groups_ WHERE id=?',g).owner===who)run('DELETE FROM groups_ WHERE id=?',g);else run('DELETE FROM members WHERE group_id=? AND user_id=?',g,who);return {};},

'POST /api/report':({uid,body})=>{
  let target=Number(body.user),post=null;
  if(body.post){const p=one('SELECT user_id FROM posts WHERE id=?',Number(body.post));if(!p||!canSee(uid,p.user_id))fail(404,'Publication introuvable.');target=p.user_id;post=Number(body.post);}
  person(target);run('INSERT INTO reports(by_id,target,post_id,reason,created) VALUES(?,?,?,?,?)',uid,target,post,text(body.reason,300,'Motif'),Date.now());return {};
},
'GET /api/admin':({uid})=>{admin(uid);const n=t=>one(`SELECT count(*) n FROM ${t}`).n;return {
  stats:{utilisateurs:n('users'),publications:n('posts'),messages:n('messages'),groupes:n('groups_'),signalements:n('reports')},
  reports:q('SELECT r.id,r.reason,r.post_id,r.target,u.handle,p.body FROM reports r JOIN users u ON u.id=r.target LEFT JOIN posts p ON p.id=r.post_id ORDER BY r.id DESC LIMIT 50'),
  users:q('SELECT u.id,u.handle,u.name,EXISTS(SELECT 1 FROM suspended s WHERE s.user_id=u.id) suspended,COALESCE((SELECT verified FROM profiles p WHERE p.user_id=u.id),0) verified FROM users u ORDER BY u.id DESC LIMIT 100')};},
'POST /api/admin/action':({uid,body})=>{admin(uid);const id=Number(body.id);
  if(body.action==='suspend'){if(id===uid)fail(400,'Impossible de te suspendre.');if(!run('DELETE FROM suspended WHERE user_id=?',id).changes){run('INSERT INTO suspended VALUES(?)',id);run('DELETE FROM sessions WHERE user_id=?',id);closeStreams(id);}}
  else if(body.action==='verify'){profileRow(id);run('UPDATE profiles SET verified=1-verified WHERE user_id=?',id);}
  else if(body.action==='delete-post')run('DELETE FROM posts WHERE id=?',id);
  else if(body.action==='close-report')run('DELETE FROM reports WHERE id=?',id);
  else fail(400,'Action inconnue.');return {};}
};};
