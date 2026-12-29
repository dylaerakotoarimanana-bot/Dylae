let user=null,tab='chats',chat=null,events=null,version=0;
const main=document.getElementById('main'),nav=document.getElementById('nav');
// textContent partout : le contenu des utilisateurs n'est jamais interprété comme du HTML
function h(tag,props={},...kids){const e=Object.assign(document.createElement(tag),props);e.append(...kids.filter(k=>k!=null&&k!==false));return e;}
const btn=(label,fn,cls='')=>h('button',{type:'button',textContent:label,className:cls,onclick:()=>Promise.resolve(fn()).catch(err)});
const field=(name,label,type='text')=>h('input',{name,type,placeholder:label,ariaLabel:label,required:name!=='bio'&&name!=='code'});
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
function start(){events=new EventSource('/api/events');events.onmessage=()=>{if(chat||tab==='contacts')refresh();else if(tab==='chats')toast('Nouveau message ou contact');};}
function stop(){events?.close();events=null;chat=null;tab='chats';}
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
const picture=src=>src&&h('img',{src,alt:'Photo partagée',className:'photo'});
async function comments(box,post){
  const list=await api('/api/comments?post='+post);
  box.replaceChildren(...list.map(c=>h('p',{textContent:c.name+' : '+c.body})),form([field('body','Ton commentaire')],'Envoyer',async d=>{await api('/api/comments',{post,...d});await comments(box,post);}));
}
function editPost(card,p){
  const f=form([h('textarea',{name:'body',value:p.body,ariaLabel:'Texte',required:true})],'Enregistrer',async d=>{await api('/api/posts/edit',{id:p.id,...d});render();});card.append(f);
}
const views={
 async chats(){
  if(chat){
    const list=await api('/api/messages?with='+chat.id);
    return [btn('← Retour',()=>{chat=null;render();},'alt'),h('h2',{textContent:chat.name}),...list.map(m=>h('div',{className:'msg'+(m.from_id===user.id?' mine':''),textContent:m.body})),
      form([field('body','Ton message')],'Envoyer',async(d,f)=>{await api('/api/messages',{to:chat.id,...d});f.reset();refresh();})];
  }
  const {friends}=await api('/api/contacts');
  return [h('h2',{textContent:'Chats'}),...friends.map(f=>card(f.name,'@'+f.handle,btn('Ouvrir',()=>{chat=f;render();}))),!friends.length&&empty('Ajoute un ami dans Contacts pour discuter.')];
 },
 async contacts(){
  const {friends,requests}=await api('/api/contacts');
  return [h('h2',{textContent:'Contacts'}),
   ...requests.map(r=>card(r.name,'veut être ton ami',btn('Accepter',async()=>{await api('/api/friends/answer',{id:r.id,accept:true});render();}),btn('Refuser',async()=>{await api('/api/friends/answer',{id:r.id,accept:false});render();},'alt'))),
   ...friends.map(f=>card(f.name,'@'+f.handle,btn('Message',()=>{chat=f;tab='chats';render();}),btn('Bloquer',async()=>{await api('/api/block',{id:f.id});render();},'alt'))),
   !friends.length&&empty("Aucun ami pour l'instant. Cherche-en dans Découvrir.")];
 },
 async discover(){
  const results=h('div');
  return [h('h2',{textContent:'Découvrir'}),form([field('q','Nom ou identifiant (2 lettres min.)')],'Rechercher',async d=>{
    const list=await api('/api/users?q='+encodeURIComponent(d.q));
    results.replaceChildren(...list.map(u=>card(u.name,'@'+u.handle,btn('Ajouter',async()=>{await api('/api/friends/request',{id:u.id});toast('Demande envoyée');}))),...(list.length?[]:[empty('Aucun résultat.')]));
  }),results];
 },
 async moments(){
  const posts=await api('/api/posts'),stories=await api('/api/stories');
  return [h('h2',{textContent:'Stories (24 h)'}),composer('/api/stories','Ta story','Ajouter à ma story'),
   ...stories.map(s=>{const c=card(s.name,new Date(s.created).toLocaleString('fr-FR'));c.append(...[picture(s.image),h('p',{textContent:s.body}),s.user_id===user.id&&btn('Supprimer',async()=>{await api('/api/stories/delete',{id:s.id});render();},'alt')].filter(Boolean));return c;}),
   h('h2',{textContent:'Moments'}),composer('/api/posts','Quoi de neuf ?','Publier'),
   ...posts.map(p=>{const c=card(p.name,new Date(p.created).toLocaleString('fr-FR'));c.append(...[picture(p.image)].filter(Boolean),h('p',{textContent:p.body}),
     btn((p.liked?'♥ ':'♡ ')+p.likes,async()=>{await api('/api/posts/like',{id:p.id});render();},p.liked?'':'alt'));
     const box=h('div',{className:'thread'});
     c.append(btn('Commenter',()=>comments(box,p.id),'alt'));
     if(p.user_id===user.id)c.append(btn('Modifier',()=>editPost(c,p),'alt'));
     if(p.user_id===user.id)c.append(btn('Supprimer',async()=>{await api('/api/posts/delete',{id:p.id});render();},'alt'));c.append(box);return c;}),
   !posts.length&&empty('Les publications de toi et de tes amis apparaîtront ici.')];
 },
 async me(){
  const sessions=await api('/api/sessions'),blocks=await api('/api/blocks');
  const data=h('textarea',{readOnly:true,hidden:true,rows:10,ariaLabel:'Mes données'});
  const profile=form([field('name','Nom complet'),field('bio','Biographie')],'Enregistrer',async d=>{user=await api('/api/profile',d);toast('Profil enregistré');});
  profile[0].value=user.name;profile[1].value=user.bio;
  return [h('h2',{textContent:'@'+user.handle}),profile,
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
  nav.replaceChildren(...tabs.map(([k,i,l])=>{const b=btn('',()=>{tab=k;chat=null;render();},k===tab?'on':'');b.append(i,h('br'),l);return b;}));
  try{const nodes=await views[tab]();if(v===version)main.replaceChildren(...nodes.filter(Boolean));}catch(e){err(e);}
}
// garde le texte en cours de saisie lors d'une mise à jour en direct
async function refresh(){const i=main.querySelector('input[name=body]'),t=i?.value,f=document.activeElement===i;await render();const n=main.querySelector('input[name=body]');if(n&&t)n.value=t;if(n&&f)n.focus();}
try{if(localStorage.getItem('dark'))document.documentElement.classList.add('dark')}catch{}
api('/api/me').then(enter,()=>render());
