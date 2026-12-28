// Keep saved PIN hashes and the verification path intact during the pause.
export const pinRequired = false

export async function digest(pin,salt){
  const enc=new TextEncoder()
  const key=await crypto.subtle.importKey('raw',enc.encode(pin),'PBKDF2',false,['deriveBits'])
  return Array.from(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:300000},key,256))).join('-')
}
