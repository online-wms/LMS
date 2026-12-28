const fs=require('node:fs/promises')
const path=require('node:path')
const crypto=require('node:crypto')

function newer(a,b){
  const parts=b.split('.').map(Number)
  for(const [i,v] of a.split('.').map(Number).entries()){
    if(v!==parts[i]) return v>parts[i]
  }
  return false
}
function candidate(releases,repo){
  const choices=[]
  for(const r of releases){
    if(r.draft||r.prerelease) continue
    for(const asset of r.assets||[]){
      const match=/^LMS-v(\d+\.\d+\.\d+)-Windows-Setup\.msi$/.exec(asset.name)
      if(!match || !asset.browser_download_url.startsWith('https://github.com/'+repo+'/releases/download/')) continue
      choices.push({asset,version:match[1]})
    }
  }
  return choices.sort((a,b)=>newer(a.version,b.version)?-1:newer(b.version,a.version)?1:0)[0]
}
const repo='online-wms/LMS'
async function available({app,net}=require('electron')){
  const response=await net.fetch('https://api.github.com/repos/'+repo+'/releases?per_page=100',{credentials:'omit',signal:AbortSignal.timeout(20000)})
  if(response.status===404) throw Error('GitHub cannot find a public online-wms/LMS repository (404). Check the repository name and visibility. Your installation is unchanged.')
  if(!response.ok) throw Error('Cannot read public releases for '+repo+' (HTTP '+response.status+').')
  const found=candidate(await response.json(),repo)
  if(!found) throw Error('No stable LMS Windows MSI release found in '+repo+'.')
  return newer(found.version,app.getVersion()) ? found : null
}
async function update(window,services=require('electron')){
  const {app,dialog,net,shell}=services
  const found=await available(services)
  if(!found) return 'LMS is up to date.'
  const {asset,version}=found
  if(!/^sha256:[0-9a-f]{64}$/.test(asset.digest)||asset.size>350000000) throw Error('Missing GitHub SHA-256 digest or oversized installer.')
  const confirm=async(message,button)=>(await dialog.showMessageBox(window,{type:'question',message,detail:repo+' · '+asset.name+'\nOnly proceed if you trust this publisher. A matching file checksum does not verify the publisher.',buttons:['Cancel',button],cancelId:0,defaultId:0})).response===1
  if(!await confirm('Download LMS v'+version+' from GitHub?', 'Download')) return 'Update cancelled.'
  const download=await net.fetch(asset.browser_download_url,{credentials:'omit',signal:AbortSignal.timeout(180000)})
  if(!download.ok) throw Error('Installer download failed.')
  const buffer=Buffer.from(await download.arrayBuffer())
  if(buffer.length!==asset.size || 'sha256:'+crypto.createHash('sha256').update(buffer).digest('hex')!==asset.digest) throw Error('Installer integrity check failed.')
  if(!await confirm('Close LMS and open Windows Installer?', 'Open installer')) return 'Update cancelled.'
  const dir=await fs.mkdtemp(path.join(app.getPath('temp'),'lms-update-'))
  const file=path.join(dir,asset.name)
  await fs.writeFile(file,buffer,{flag:'wx'})
  const error=await shell.openPath(file)
  if(error) throw Error(error)
  app.quit()
}
module.exports={update,candidate,newer,available}
