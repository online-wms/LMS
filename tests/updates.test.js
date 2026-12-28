import {expect,it,vi} from 'vitest'
import {createHash} from 'node:crypto'
import {readFileSync,mkdtempSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import ota from '../electron/updates.cjs'

const repo='online-wms/LMS'
const msi=path.resolve('release/public-214/LMS-v2.1.4-Windows-Setup.msi')
const bytes=existsSync(msi)?readFileSync(msi):Buffer.from('test-only')
const digest='sha256:'+createHash('sha256').update(bytes).digest('hex')
function release(version){
  const name='LMS-v'+version+'-Windows-Setup.msi'
  return {assets:[{name,size:bytes.length,digest,browser_download_url:'https://github.com/'+repo+'/releases/download/v'+version+'/'+name}]}
}
function fixture(){
  const record=release('2.1.4')
  const asset=record.assets[0]
  const app={getVersion:()=> '2.1.3',getPath:()=>mkdtempSync(path.join(tmpdir(),'lms-test-')),quit:vi.fn()}
  const dialog={showMessageBox:vi.fn(async()=>({response:1}))}
  const shell={openPath:vi.fn(async()=> '')}
  const net={fetch:vi.fn(async url=>{
    if(url==='https://api.github.com/repos/'+repo+'/releases?per_page=100') return {ok:true,json:async()=>[record]}
    expect(url).toBe(asset.browser_download_url)
    return {ok:true,arrayBuffer:async()=>bytes}
  })}
  return {asset,app,dialog,shell,net}
}
it('selects the newest stable MSI by numeric version and checks the repository',()=>{
  const wrong=release('4.0.0')
  wrong.assets[0].browser_download_url='https://example.org/app.msi'
  const all=[wrong,{...release('3.0.0'),draft:true},{...release('3.1.0'),prerelease:true},release('2.9.0'),release('2.10.0')]
  expect(ota.candidate(all,repo).version).toBe('2.10.0')
})
it('reports a private or missing repository without a download',async()=>{
  const t=fixture()
  t.net.fetch.mockResolvedValueOnce({ok:false,status:404})
  await expect(ota.update(null,t)).rejects.toThrow(/404/)
  expect(t.shell.openPath).not.toHaveBeenCalled()
})
it('avoids reinstalling the same version',async()=>{
  const t=fixture()
  t.app.getVersion=()=> '2.1.4'
  expect(await ota.update(null,t)).toMatch(/up to date/)
  expect(t.net.fetch).toHaveBeenCalledTimes(1)
})
it('respects cancellation before downloading and before launching',async()=>{
  for(const stage of [1,2]){
    const t=fixture()
    if(stage===2)t.dialog.showMessageBox.mockResolvedValueOnce({response:1})
    t.dialog.showMessageBox.mockResolvedValueOnce({response:0})
    expect(await ota.update(null,t)).toMatch(/cancelled/)
    expect(t.net.fetch).toHaveBeenCalledTimes(stage)
    expect(t.shell.openPath).not.toHaveBeenCalled()
  }
})
it('rejects missing or mismatched digests and incorrect sizes',async()=>{
  for(const change of [{digest:null},{digest:'sha256:'+'0'.repeat(64)},{size:bytes.length+1}]){
    const t=fixture()
    Object.assign(t.asset,change)
    await expect(ota.update(null,t)).rejects.toThrow(/digest|integrity/)
    expect(t.shell.openPath).not.toHaveBeenCalled()
    expect(t.app.quit).not.toHaveBeenCalled()
  }
})
it('hands an identical installer to the simulated Windows launcher after both approvals',async()=>{
  const t=fixture()
  await ota.update(null,t)
  expect(t.dialog.showMessageBox).toHaveBeenCalledTimes(2)
  const file=t.shell.openPath.mock.calls[0][0]
  expect(path.basename(file)).toBe(t.asset.name)
  expect(readFileSync(file).equals(bytes)).toBe(true)
  expect(t.app.quit).toHaveBeenCalledOnce()
})


it('checks availability without prompting, downloading or opening the installer',async()=>{
  const t=fixture()
  expect((await ota.available(t)).version).toBe('2.1.4')
  expect(t.net.fetch).toHaveBeenCalledTimes(1)
  expect(t.dialog.showMessageBox).not.toHaveBeenCalled()
  expect(t.shell.openPath).not.toHaveBeenCalled()
  t.app.getVersion=()=> '2.1.4'
  expect(await ota.available(t)).toBeNull()
})


