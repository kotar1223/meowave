/** Preserve all source fonts and notices. Only collapse packaged alternate
 * weight paths when the *entire* WOFF2 bytes and family/subset match.
 * No font parsing, axis changes, glyph subsetting or network involved. */
import fs from "node:fs";
import path from "node:path";

export function packFonts(src) {
  const fonts=path.join(src,"vendor","fonts");
  const groups=new Map();
  for(const name of fs.readdirSync(fonts).sort()){
    const m=/^(.+?)-(\d+)-([a-z-]+)\.woff2$/i.exec(name);
    if(!m)continue;
    const g=m[1]+"/"+m[3],list=groups.get(g)||[];
    list.push({name,weight:Number(m[2]),bytes:fs.readFileSync(path.join(fonts,name))});
    groups.set(g,list);
  }
  const aliases=new Map();
  for(const group of groups.values()){
    const retained=[];
    group.sort((a,b)=>Math.abs(a.weight-400)-Math.abs(b.weight-400));
    for(const entry of group){
      const same=retained.find(old=>old.bytes.equals(entry.bytes));
      if(same)aliases.set(entry.name,same.name);else retained.push(entry);
    }
  }
  return {
    skip(rel){return rel.startsWith("vendor/fonts/")&&aliases.has(rel.slice("vendor/fonts/".length));},
    styles(css){return css.replace(/(url\(\s*['"]?\.\/fonts\/)([-\w.]+)(['"]?\s*\))/g,
      (_,before,name,after)=>before+(aliases.get(name)??name)+after);},
  };
}
