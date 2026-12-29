// Codes à 6 chiffres compatibles avec les applications d'authentification (RFC 6238)
const crypto=require('node:crypto');
const A='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const newSecret=()=>Array.from({length:32},()=>A[crypto.randomInt(32)]).join('');
function code(secret,step){
  const bits=[...secret].map(c=>A.indexOf(c).toString(2).padStart(5,'0')).join('');
  const key=Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)));
  const msg=Buffer.alloc(8);msg.writeBigUInt64BE(BigInt(step));
  const h=crypto.createHmac('sha1',key).update(msg).digest(),o=h[19]&15;
  return String((h.readUInt32BE(o)&0x7fffffff)%1000000).padStart(6,'0');
}
// renvoie la période du code accepté (jamais deux fois la même), sinon null
function verify(secret,input,used=0,now=Date.now()){
  const t=Math.floor(now/30000);
  for(const s of [t-1,t,t+1])if(s>used&&code(secret,s)===String(input||'').trim())return s;
  return null;
}
module.exports={newSecret,code,verify};
