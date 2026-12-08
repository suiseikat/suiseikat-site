/** Prefer books not seen in recent visits, without changing the library order. */
export function selectEncounter<T extends {id:string}>(books:T[], history:string[], count=5):T[] {
  const rank=new Map(history.map((id,index)=>[id,index]));
  const candidates=books.map(book=>({book,random:Math.random(),rank:rank.get(book.id)??-1}));
  candidates.sort((a,b)=>a.rank-b.rank || a.random-b.random);
  const picked=candidates.slice(0,Math.max(0,count)).map(item=>item.book);
  // With small libraries every book appears; rotate the opening cover too.
  const previousFirst=history[history.length-Math.min(count,books.length)];
  if(picked.length>1 && picked[0].id===previousFirst) picked.push(picked.shift()!);
  return picked;
}

export function encounterForVisit<T extends {id:string}>(books:T[]):T[] {
  const key="suisei:book-encounters:v1";
  let history:string[]=[];
  try { const value=JSON.parse(localStorage.getItem(key)??"[]"); if(Array.isArray(value))history=value.filter((id):id is string=>typeof id==="string"); } catch { /* Storage is optional. */ }
  const available=new Set(books.map(book=>book.id));
  history=history.filter(id=>available.has(id));
  const picked=selectEncounter(books,history);
  const selected=new Set(picked.map(book=>book.id));
  try { localStorage.setItem(key,JSON.stringify([...history.filter(id=>!selected.has(id)),...picked.map(book=>book.id)])); } catch { /* Private browsing still gets shuffled covers. */ }
  return picked;
}
