import fs from 'node:fs'
import X from 'xlsx'

// Keep the original print settings, image, styles, widths and validation.
// Strip personal data, shared strings, document metadata and example checks.
const book = X.readFile(process.argv[2], {bookFiles:true})
const sheet = book.Sheets[book.SheetNames[0]]
const parts = {}
for (const path of book.keys.filter(p=>p.includes('.'))) {
  const bytes = book.files[path].content
  let xml = bytes.toString()
  if (path.startsWith('xl/media/') || path==='xl/worksheets/_rels/sheet1.xml.rels') continue
  xml=xml.replace(/<picture [^>]*\/>/g,'')
  if (path.startsWith('docProps/')) xml = xml.replace(/(<[^!?][^>]*?>)[^<>]+(?=<)/g,'$1')
  if (path.endsWith('sharedStrings.xml')) xml = '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"/>'
  if (path.endsWith('workbook.xml')) xml = xml.replace(/sheet name="[^"]+"/,'sheet name="WEEK"')
  if (path.endsWith('sheet1.xml')) {
    xml = xml.replace(/<row r="(\d+)"[^>]*>.*?<\/row>/gs,(row,r)=>row.replace(/<c r="([A-Z]+)\d+" s="(\d+)"[^>]*?(?:\/>|>.*?<\/c>)/gs,(_,c,s)=>{
      const v = +r===1 ? sheet[c+r]?.v : ({A28:'OFFLOADING',C29:'Waiting Hours',D29:'Offloading'})[c+r]
      const tag = '<c r="'+c+r+'" s="'+s+'"'
      return tag+(v ? ' t="inlineStr"><is><t>'+v.replaceAll('&','&amp;')+'</t></is></c>' : '/>')
    }))
    if (/<v>|<f |Akashdeep/.test(xml)) throw Error('Unexpected cell data')
  }
  parts[path]=xml
}
console.log(sheet.J30,sheet.AI30,parts['xl/worksheets/sheet1.xml'].length)
fs.writeFileSync('src/template.json',JSON.stringify(parts))
