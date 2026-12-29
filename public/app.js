let user=null,tab='chats',chat=null,group=null,profileId=null,feed='feed',events=null,version=0;
const main=document.getElementById('main'),nav=document.getElementById('nav');
// textContent partout : le contenu des utilisateurs n'est jamais interprété comme du HTML
function h(tag,props={},...kids){const e=Object.assign(document.createElement(tag),props);e.append(...kids.filter(k=>k!=null&&k!==false));return e;}
const btn=(label,fn,cls='')=>h('button',{type:'button',textContent:label,className:cls,onclick:()=>Promise.resolve(fn()).catch(err)});
const field=(name,label,type='text')=>h('input',{name,type,placeholder:label,ariaLabel:label,required:!['bio','code','link','description','place'].includes(name)});
function toast(t){const e=document.getElementById('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,4000);}
function err(e){toast(e.message);if(e.status===401&&user){user=null;stop();render();}}
async function api(url,body){
  const r=await fetch(url,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json();if(!r.ok)throw Object.assign(new Error(d.error),{status:r.status});return d;
}
function form(fields,label,fn){
  return h('form',{onsubmit:async e=>{e.preventDefault();const f=e.target;try{await fn(Object.fromEntries(new FormData(f)),f);}catch(x){err(x);}}},...fields,h('button',{textContent:label}));
}
const card=(title,sub,...actions)=>h('div',{className:'card'},h('div',{},h('strong',{textContent:title}),h('div',{className:'muted',textContent:sub})),...actions);
const empty=t=>h('p',{className:'muted',textContent:t});
function start(){events=new EventSource('/api/events');events.onmessage=e=>{const t=JSON.parse(e.data).type;if(t==='notification')toast('Nouvelle notification');else if(chat||group||tab==='contacts')refresh();};}
function stop(){events?.close();events=null;chat=group=profileId=null;tab='chats';}
function enter(u){user=u;start();render();}
function authView(register){
  const fields=register?[field('name','Nom complet'),field('handle','Identifiant UNETIME'),field('contact','E-mail ou téléphone'),field('password','Mot de passe (8 caractères min.)','password')]:[field('login','Identifiant, e-mail ou téléphone'),field('password','Mot de passe','password'),field('code','Code à 6 chiffres (si double authentification)')];
  main.replaceChildren(h('h1',{textContent:'One app. One world.'}),
    form(fields,register?'Créer mon compte':'Se connecter',async d=>enter(await api(register?'/api/register':'/api/login',d))),
    btn(register?"J'ai déjà un compte":'Créer un compte',()=>authView(!register),'alt'),...(register?[]:[btn('Mot de passe oublié',resetView,'alt')]));
}
function resetView(){
  main.replaceChildren(h('h2',{textContent:'Mot de passe oublié'}),empty("Il te faut le code de secours créé dans l'onglet Moi."),
    form([field('login','Identifiant, e-mail ou téléphone'),field('recovery','Code de secours'),field('password','Nouveau mot de passe','password')],'Réinitialiser',async d=>{await api('/api/reset',d);authView(false);toast('Mot de passe changé. Connecte-toi.');}),
    btn('← Retour',()=>authView(false),'alt'));
}
async function securitySection(){
  const s=await api('/api/security'),out=h('p',{className:'muted'}),next=h('div');
  const pw=()=>field('password','Mot de passe','password');
  const twofa=s.twofa
    ?form([pw(),field('code','Code à 6 chiffres')],'Désactiver la double authentification',async d=>{await api('/api/2fa/disable',d);render();})
    :form([pw()],'Activer la double authentification',async(d,f)=>{const {secret}=await api('/api/2fa/setup',d);f.reset();
      next.replaceChildren(h('p',{textContent:"Ajoute cette clé dans une application d'authentification, puis entre le code affiché : "+secret}),
        form([field('code','Code à 6 chiffres')],'Confirmer',async c=>{await api('/api/2fa/enable',c);toast('Double authentification activée');render();}));});
  return [h('h2',{textContent:'Sécurité'}),empty('Double authentification : '+(s.twofa?'activée':'désactivée')),twofa,next,
    empty(s.recovery?'Un code de secours existe. En créer un autre annule l’ancien.':'Crée un code de secours pour pouvoir réinitialiser ton mot de passe.'),
    form([pw()],'Créer un code de secours',async(d,f)=>{const {code}=await api('/api/recovery',d);f.reset();out.textContent='Note ce code maintenant, il ne sera plus affiché : '+code;}),out,
    h('h2',{textContent:'Désactiver mon compte'}),empty('Ton profil est masqué jusqu’à ta prochaine connexion.'),
    form([pw()],'Désactiver',async d=>{await api('/api/account/deactivate',d);user=null;stop();render();})];
}
// réduit la photo sur le téléphone avant l'envoi
async function shrink(file){
  if(!file?.size)return null;
  const img=await createImageBitmap(file),k=Math.min(1,1080/Math.max(img.width,img.height)),c=h('canvas',{width:Math.round(img.width*k),height:Math.round(img.height*k)});
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.75);
}
const composer=(url,hint,label)=>form([h('textarea',{name:'body',placeholder:hint,ariaLabel:hint}),h('input',{name:'file',type:'file',accept:'image/*',ariaLabel:'Photo'})],label,async d=>{await api(url,{body:d.body,image:await shrink(d.file)});render();});
const postComposer=()=>form([h('textarea',{name:'body',placeholder:'Quoi de neuf ? #hashtag @ami',ariaLabel:'Publication'}),field('place','Lieu (facultatif)'),h('input',{name:'files',type:'file',accept:'image/*',multiple:true,ariaLabel:'Jusqu’à 4 photos'})],'Publier',async(d,f)=>{
  const images=await Promise.all([...f.elements.files.files].slice(0,4).map(shrink));
  await api('/api/posts',{body:d.body,place:d.place,image:images[0],more:images.slice(1)});render();});
const picture=src=>src&&h('img',{src,alt:'Photo partagée',className:'photo'});
const avatar=src=>src&&h('img',{src,alt:'Photo de profil',className:'avatar'});
const act=(label,url,body,cls='')=>btn(label,async()=>{await api(url,body);render();},cls);
const openProfile=id=>{profileId=id;chat=group=null;tab='me';render();};
function reportForm(box,target){box.replaceChildren(form([field('reason','Motif du signalement')],'Signaler',async d=>{await api('/api/report',{...target,...d});box.replaceChildren();toast('Signalement envoyé');}));}
async function comments(box,post){
  const list=await api('/api/comments?post='+post);
  box.replaceChildren(...list.map(c=>h('p',{textContent:c.name+' : '+c.body})),form([field('body','Ton commentaire')],'Envoyer',async d=>{await api('/api/comments',{post,...d});await comments(box,post);}));
}
async function shareMenu(box,id){
  const {friends}=await api('/api/contacts');
  box.replaceChildren(...friends.map(f=>btn('Envoyer à '+f.name,async()=>{await api('/api/posts/share',{id,to:f.id});box.replaceChildren();toast('Partagé');},'alt')),...(friends.length?[]:[empty('Ajoute un ami pour partager.')]));
}
function editPost(card,p){card.append(form([h('textarea',{name:'body',value:p.body,ariaLabel:'Texte',required:true})],'Enregistrer',async d=>{await api('/api/posts/edit',{id:p.id,...d});render();}));}
function postCard(p){
  const c=h('div',{className:'card'}),box=h('div',{className:'thread'});
  c.append(...[avatar(p.avatar),btn(p.name,()=>openProfile(p.user_id),'alt'),h('span',{className:'muted',textContent:new Date(p.created).toLocaleString('fr-FR')+(p.place?' · '+p.place:'')}),
    (p.image||p.more.length>0)&&h('div',{className:'carousel'},...[p.image,...p.more].filter(Boolean).map(picture)),h('p',{textContent:p.body}),
    act((p.liked?'♥ ':'♡ ')+p.likes,'/api/posts/like',{id:p.id},p.liked?'':'alt'),btn('Commenter',()=>comments(box,p.id),'alt'),
    btn('Partager',()=>shareMenu(box,p.id),'alt'),act(p.saved?'Enregistré ✓':'Enregistrer','/api/posts/save',{id:p.id},'alt'),
    p.user_id===user.id?btn('Modifier',()=>editPost(c,p),'alt'):btn('Signaler',()=>reportForm(box,{post:p.id}),'alt'),
    p.user_id===user.id&&act('Supprimer','/api/posts/delete',{id:p.id},'alt'),box].filter(Boolean));
  return c;
}
function storyCard(s){
  const c=card(s.name,new Date(s.created).toLocaleString('fr-FR')),box=h('div',{className:'thread'});
  c.append(...[picture(s.image),h('p',{textContent:s.body}),
    s.user_id===user.id?btn('Vues',async()=>{const v=await api('/api/stories/views?id='+s.id);box.replaceChildren(empty(v.length?v.map(x=>x.name).join(', '):'Aucune vue.'));},'alt')
      :btn('Vu / répondre',async()=>{await api('/api/stories/view',{id:s.id});box.replaceChildren(form([field('body','Ta réponse (entre amis)')],'Envoyer',async d=>{await api('/api/messages',{to:s.user_id,body:d.body,reply:'Story : '+s.body});box.replaceChildren();toast('Réponse envoyée');}));},'alt'),
    s.user_id===user.id&&act('Supprimer','/api/stories/delete',{id:s.id},'alt'),box].filter(Boolean));
  return c;
}
async function chatView(){
  const list=await api('/api/messages?with='+chat.id);
  let reply='';const quote=empty('');
  return [btn('← Retour',()=>{chat=null;render();},'alt'),h('h2',{textContent:chat.name}),...list.map(m=>h('div',{className:'msg'+(m.from_id===user.id?' mine':'')},...[m.reply&&h('small',{textContent:'↪ '+m.reply}),picture(m.image),h('div',{textContent:m.body}),
      btn('Répondre',()=>{reply=m.body||'Photo';quote.textContent='Réponse à : '+reply;},'alt'),m.from_id===user.id&&act('Supprimer','/api/messages/delete',{id:m.id},'alt')].filter(Boolean))),
    quote,form([h('input',{name:'body',placeholder:'Ton message',ariaLabel:'Ton message'}),h('input',{name:'file',type:'file',accept:'image/*',ariaLabel:'Photo'})],'Envoyer',async(d,f)=>{await api('/api/messages',{to:chat.id,body:d.body,image:await shrink(d.file),reply});f.reset();refresh();})];
}
async function groupView(){
  const g=await api('/api/group?id='+group),{friends}=await api('/api/contacts'),ids=new Set(g.members.map(m=>m.id));
  return [btn('← Retour',()=>{group=null;render();},'alt'),h('h2',{textContent:g.name}),empty(g.description),
    ...g.messages.map(m=>h('div',{className:'msg'+(m.user_id===user.id?' mine':''),textContent:m.name+' : '+m.body})),
    form([field('body','Message au groupe')],'Envoyer',async(d,f)=>{await api('/api/group/message',{id:g.id,...d});f.reset();refresh();}),
    h('h2',{textContent:'Membres'}),...g.members.map(m=>card(m.name,m.id===g.owner?'Créateur':'Membre',...(g.mine&&m.id!==user.id?[act('Retirer','/api/group/remove',{id:g.id,user:m.id},'alt')]:[]))),
    ...(g.mine?friends.filter(f=>!ids.has(f.id)).map(f=>act('Ajouter '+f.name,'/api/group/add',{id:g.id,user:f.id},'alt')):[]),
    btn(g.mine?'Supprimer le groupe':'Quitter le groupe',async()=>{await api('/api/group/remove',{id:g.id,user:user.id});group=null;render();},'alt')];
}
async function profileView(){
  const p=await api('/api/profile?id='+profileId),box=h('div',{className:'thread'});
  const posts=p.visible?await api('/api/posts?view=user&user='+p.id):[];
  return [btn('← Retour',()=>{profileId=null;render();},'alt'),...profileHeader(p),
    p.id!==user.id&&p.public&&act(p.followed?'Ne plus suivre':'Suivre','/api/follow',{id:p.id}),
    p.id!==user.id&&!p.friend&&btn('Ajouter en ami',async()=>{await api('/api/friends/request',{id:p.id});toast('Demande envoyée');}),
    p.friend&&btn('Message',()=>{chat=p;profileId=null;tab='chats';render();}),
    p.id!==user.id&&btn('Signaler',()=>reportForm(box,{user:p.id}),'alt'),p.id!==user.id&&act('Bloquer','/api/block',{id:p.id},'alt'),box,
    !p.visible&&empty('Ce compte est privé.'),...posts.map(postCard)];
}
function profileHeader(p){
  return [picture(p.cover),h('div',{className:'card'},...[avatar(p.avatar),h('div',{},h('strong',{textContent:p.name+(p.verified?' ✔':'')}),h('div',{className:'muted',textContent:'@'+p.handle+(p.public?' · public':' · privé')})),
    h('p',{textContent:p.bio}),p.link&&h('a',{href:p.link,textContent:p.link,rel:'noopener noreferrer',target:'_blank'}),
    h('p',{textContent:`${p.posts} publications · ${p.followers} abonnés · ${p.following} abonnements`})].filter(Boolean))];
}
async function adminView(box){
  const d=await api('/api/admin'),go=(label,action,id)=>btn(label,async()=>{await api('/api/admin/action',{action,id});await adminView(box);},'alt');
  box.replaceChildren(h('h2',{textContent:'Administration'}),empty(Object.entries(d.stats).map(([k,v])=>k+' : '+v).join(' · ')),
    ...d.reports.map(r=>card('@'+r.handle,r.reason+(r.body?' — « '+r.body+' »':''),...[r.post_id&&go('Supprimer la publication','delete-post',r.post_id),go('Clore','close-report',r.id)].filter(Boolean))),
    ...d.users.map(u=>card(u.name,'@'+u.handle+(u.suspended?' · suspendu':''),go(u.suspended?'Réactiver':'Suspendre','suspend',u.id),go(u.verified?'Retirer le badge':'Badge ✔','verify',u.id))));
}
const views={
 async chats(){
  if(chat)return chatView();
  if(group)return groupView();
  const {friends}=await api('/api/contacts'),groups=await api('/api/groups');
  return [h('h2',{textContent:'Chats'}),...friends.map(f=>card(f.name,'@'+f.handle,btn('Ouvrir',()=>{chat=f;render();}))),!friends.length&&empty('Ajoute un ami dans Contacts pour discuter.'),
    h('h2',{textContent:'Groupes'}),...groups.mine.map(g=>card(g.name,g.description,btn('Ouvrir',()=>{group=g.id;render();}))),
    ...groups.open.map(g=>card(g.name,'Groupe public',act('Rejoindre','/api/groups/join',{id:g.id}))),
    form([field('name','Nom du groupe'),field('description','Description'),h('label',{},h('input',{type:'checkbox',name:'public'}),' Groupe public')],'Créer le groupe',async d=>{await api('/api/groups',d);render();})];
 },
 async contacts(){
  const {friends,requests}=await api('/api/contacts');
  return [h('h2',{textContent:'Contacts'}),
   ...requests.map(r=>card(r.name,'veut être ton ami',btn('Accepter',async()=>{await api('/api/friends/answer',{id:r.id,accept:true});render();}),btn('Refuser',async()=>{await api('/api/friends/answer',{id:r.id,accept:false});render();},'alt'))),
   ...friends.map(f=>card(f.name,'@'+f.handle,btn('Message',()=>{chat=f;tab='chats';render();}),btn('Bloquer',async()=>{await api('/api/block',{id:f.id});render();},'alt'))),
   !friends.length&&empty("Aucun ami pour l'instant. Cherche-en dans Découvrir.")];
 },
 async discover(){
  const results=h('div',{className:'thread'}),suggestions=await api('/api/suggestions'),trend=await api('/api/posts?view=trend');
  const person=u=>card(u.name,'@'+u.handle,btn('Voir le profil',()=>openProfile(u.id)));
  return [h('h2',{textContent:'Découvrir'}),form([field('q','Nom, identifiant ou #hashtag')],'Rechercher',async d=>{
    const users=d.q.startsWith('#')?[]:await api('/api/users?q='+encodeURIComponent(d.q)),posts=await api('/api/posts?q='+encodeURIComponent(d.q));
    results.replaceChildren(...users.map(person),...posts.map(postCard),...(users.length+posts.length?[]:[empty('Aucun résultat.')]));
  }),results,h('h2',{textContent:'Comptes à suivre'}),...suggestions.map(person),!suggestions.length&&empty('Aucune suggestion.'),
   h('h2',{textContent:'Tendances'}),...trend.map(postCard)];
 },
 async moments(){
  const posts=await api('/api/posts?view='+feed),stories=await api('/api/stories');
  const mode=(k,l)=>btn(l,()=>{feed=k;render();},feed===k?'':'alt');
  return [h('h2',{textContent:'Stories (24 h)'}),composer('/api/stories','Ta story','Ajouter à ma story'),...stories.map(storyCard),
   h('h2',{textContent:'Moments'}),h('div',{className:'row'},mode('feed','Mon fil'),mode('trend','Populaires'),mode('saved','Enregistrés')),postComposer(),
   ...posts.map(postCard),!posts.length&&empty('Aucune publication ici pour le moment.')];
 },
 async me(){
  if(profileId)return profileView();
  const info=await api('/api/profile'),notes=await api('/api/notifications'),adminBox=h('div',{className:'thread'});
  const extra=form([h('label',{},'Photo de profil ',h('input',{type:'file',name:'avatar',accept:'image/*'})),h('label',{},'Photo de couverture ',h('input',{type:'file',name:'cover',accept:'image/*'})),field('link','Lien (https://…)'),h('label',{},h('input',{type:'checkbox',name:'public',checked:info.public}),' Compte public')],'Mettre à jour le profil',async d=>{
    await api('/api/profile/extra',{link:d.link,public:!!d.public,avatar:await shrink(d.avatar),cover:await shrink(d.cover)});render();});
  extra.elements.link.value=info.link;
  const types=['like','commentaire','mention','abonné','message','groupe','demande d’ami'];
  const sessions=await api('/api/sessions'),blocks=await api('/api/blocks');
  const data=h('textarea',{readOnly:true,hidden:true,rows:10,ariaLabel:'Mes données'});
  const profile=form([field('name','Nom complet'),field('bio','Biographie')],'Enregistrer',async d=>{user=await api('/api/profile',d);toast('Profil enregistré');});
  profile[0].value=user.name;profile[1].value=user.bio;
  return [...profileHeader(info),info.admin&&btn('Administration',()=>adminView(adminBox)),adminBox,
   h('h2',{textContent:'Notifications'}),...notes.list.map(n=>card((n.seen?'':'● ')+n.name,n.type+' · '+new Date(n.created).toLocaleString('fr-FR'),btn('Profil',()=>openProfile(n.actor),'alt'))),!notes.list.length&&empty('Aucune notification.'),
   empty('Touche un type pour le couper ou le réactiver :'),h('div',{className:'row'},...types.map(t=>act((notes.muted.includes(t)?'🔕 ':'🔔 ')+t,'/api/notifications/mute',{type:t},'alt'))),
   h('h2',{textContent:'Modifier mon profil'}),profile,extra,
   btn('Mode clair / sombre',()=>{const d=document.documentElement.classList.toggle('dark');try{localStorage.setItem('dark',d?'1':'')}catch{}},'alt'),
   h('h2',{textContent:'Mot de passe'}),form([field('current','Actuel','password'),field('next','Nouveau','password')],'Changer',async(d,f)=>{await api('/api/password',d);f.reset();toast('Mot de passe changé');}),
   h('h2',{textContent:'Appareils connectés'}),...sessions.map(s=>card(s.current?'Cet appareil':'Autre appareil',s.device+' · '+new Date(s.created).toLocaleDateString('fr-FR'))),
   ...await securitySection(),
   h('h2',{textContent:'Comptes bloqués'}),...blocks.map(b=>card(b.name,'@'+b.handle,btn('Débloquer',async()=>{await api('/api/unblock',{id:b.id});render();}))),!blocks.length&&empty('Aucun.'),
   btn('Voir mes données',async()=>{data.value=JSON.stringify(await api('/api/export'),null,2);data.hidden=false;},'alt'),data,
   h('h2',{textContent:'Supprimer mon compte'}),empty('Définitif : publications, messages et stories sont effacés.'),
   form([field('password','Mot de passe','password')],'Supprimer définitivement',async d=>{await api('/api/account/delete',d);user=null;stop();render();}),
   btn('Se déconnecter',async()=>{await api('/api/logout',{});user=null;stop();render();}),
   btn('Déconnecter tous les appareils',async()=>{await api('/api/logout-all',{});user=null;stop();render();},'alt')];
 }
};
const tabs=[['chats','💬','Chats'],['contacts','👥','Contacts'],['discover','🔍','Découvrir'],['moments','✨','Moments'],['me','👤','Moi']];
async function render(){
  const v=++version;nav.hidden=!user;if(!user)return authView(false);
  nav.replaceChildren(...tabs.map(([k,i,l])=>{const b=btn('',()=>{tab=k;chat=group=profileId=null;render();},k===tab?'on':'');b.append(i,h('br'),l);return b;}));
  try{const nodes=await views[tab]();if(v===version)main.replaceChildren(...nodes.filter(Boolean));}catch(e){err(e);}
}
// garde le texte en cours de saisie lors d'une mise à jour en direct
async function refresh(){const i=main.querySelector('input[name=body]'),t=i?.value,f=document.activeElement===i;await render();const n=main.querySelector('input[name=body]');if(n&&t)n.value=t;if(n&&f)n.focus();}
try{if(localStorage.getItem('dark'))document.documentElement.classList.add('dark')}catch{}
api('/api/me').then(enter,()=>render());
