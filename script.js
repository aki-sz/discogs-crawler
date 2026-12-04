const $=id=>document.getElementById(id);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const store={get(k){try{return localStorage.getItem(k)}catch(e){return null}},set(k,v){try{localStorage.setItem(k,v)}catch(e){}}};
$('tok').value=store.get('dc_token')||'';
let halted=false,loaded=[],queue=[],cur=-1,player=null,ready=false,pend=null,busy=false,rejected=[],lastInfo='';

async function api(path){
  const sep=path.includes('?')?'&':'?';
  const r=await fetch('https://api.discogs.com'+path+sep+'token='+encodeURIComponent($('tok').value.trim()));
  if(r.status===429){status('レート制限のため30秒待機中…');await sleep(30000);return api(path)}
  if(!r.ok)throw new Error('Discogs API '+r.status);
  return r.json();
}
function status(t,e){const s=$('status');s.textContent=t;s.className=e?'err':''}

const profCache=new Map();let tipFor=null,lx=0,ly=0;
try{localStorage.removeItem('dc_hist_labels');localStorage.removeItem('dc_hist_artists')}catch(e){}
function moveTip(x,y){lx=x;ly=y;const t=$('tip');
  t.style.left=Math.max(8,Math.min(x+16,innerWidth-t.offsetWidth-8))+'px';
  t.style.top=Math.max(8,Math.min(y+16,innerHeight-t.offsetHeight-8))+'px'}
function cleanProfile(s){return (s||'').replace(/\[url=[^\]]*\]([^\[]*)\[\/url\]/g,'$1').replace(/\[[a-z]\d+\]/g,'').replace(/\[[a-z]=([^\]]*)\]/g,'$1').replace(/\[\/?[a-z]+\]/g,'').replace(/\r?\n+/g,' ').trim()}
function hideTip(){tipFor=null;$('tip').hidden=true}
const cleanName=s=>(s||'').replace(/\s*\(\d+\)/g,'').trim();
const KIND={
  labels:{type:'label',path:'/labels/',sort:'lsort',noun:'レーベル'},
  artists:{type:'artist',path:'/artists/',sort:'asort',noun:'アーティスト'}
};
const chosen={labels:null,artists:null};
const getId=k=>chosen[k]?String(chosen[k].id):'';
async function showTip(kind,x,cx,cy){
  const id=kind+x.id,t=$('tip');tipFor=id;t.innerHTML='';t.hidden=false;
  const im=x.cover_image&&!/spacer/.test(x.cover_image)?x.cover_image:(x.thumb&&!/spacer/.test(x.thumb)?x.thumb:'');
  if(im){const i=document.createElement('img');i.src=im;i.alt='';t.append(i)}
  const bx=document.createElement('div'),b=document.createElement('b'),p=document.createElement('p');
  b.textContent=x.title+'（ID '+x.id+'）';p.textContent='説明を読み込み中…';
  bx.append(b,p);t.append(bx);moveTip(cx,cy);
  await sleep(250);if(tipFor!==id)return;
  try{
    let pr=profCache.get(id);
    if(pr===undefined){const d=await api(KIND[kind].path+x.id);pr=cleanProfile(d.profile);if(pr.length>500)pr=pr.slice(0,500)+'…';profCache.set(id,pr)}
    if(tipFor===id){p.textContent=pr||'（説明文は登録されていません）';moveTip(lx,ly)}
  }catch(e){if(tipFor===id)p.textContent='説明を取得できませんでした。'}
}
function regexKeywords(src){
  const parts=[];let cur='',esc=false,cls=false;
  for(const ch of src){
    if(esc){cur+='\\'+ch;esc=false;continue}
    if(ch==='\\'){esc=true;continue}
    if(cls){cur+=ch;if(ch===']')cls=false;continue}
    if(ch==='['){cls=true;cur+=ch;continue}
    if(ch==='|'){parts.push(cur);cur='';continue}
    cur+=ch;
  }
  parts.push(cur);
  return parts.map(p=>{
    const chunks=p.replace(/\[[^\]]*\]/g,'\0').replace(/\\[bBdDwWsS]/g,'\0').replace(/\\(.)/g,'$1').split(/[\0.*+?^${}()|\\]+/).map(x=>x.trim()).filter(x=>x.length>=2);
    return chunks.sort((x,y)=>y.length-x.length)[0];
  }).filter(Boolean);
}
async function searchEntities(kind,q,pages){
  const all=[];let page=1,total=1;
  while(page<=total&&page<=pages){
    const d=await api('/database/search?type='+KIND[kind].type+'&per_page=50&page='+page+'&q='+encodeURIComponent(q));
    all.push(...d.results);total=d.pagination.pages;page++;
    if(page<=total&&page<=pages)await sleep(1100);
  }
  return all;
}
const sugCache=new Map(),sugSeq={labels:0,artists:0};
function setupSuggest(kind,inputId,ulId){
  const K=KIND[kind],inp=$(inputId),ul=$(ulId);
  let raw=[],items=[],idx=-1,timer=null,msg='';
  const sortItems=()=>{
    const k=$(K.sort).value,a=raw.slice();
    const nm=(x,y)=>x.title.localeCompare(y.title,undefined,{sensitivity:'base'});
    if(k==='az')a.sort(nm);if(k==='za')a.sort((x,y)=>nm(y,x));
    if(k==='ida')a.sort((x,y)=>x.id-y.id);if(k==='idd')a.sort((x,y)=>y.id-x.id);
    items=a;
  };
  const close=()=>{ul.hidden=true;idx=-1;hideTip()};
  const draw=()=>{
    ul.innerHTML='';
    items.forEach((x,i)=>{
      const li=document.createElement('li');li.setAttribute('role','option');if(i===idx)li.classList.add('on');
      const a=document.createElement('span'),b=document.createElement('small');
      a.textContent=x.title;b.textContent='ID '+x.id;
      li.append(a,b);
      li.onmousedown=e=>{e.preventDefault();choose(i)};
      li.onmouseenter=e=>showTip(kind,x,e.clientX,e.clientY);
      li.onmousemove=e=>moveTip(e.clientX,e.clientY);
      li.onmouseleave=hideTip;
      ul.appendChild(li);
    });
    if(msg){const m=document.createElement('li');m.className='msg';m.textContent=msg;m.onmousedown=e=>e.preventDefault();ul.appendChild(m)}
    ul.hidden=!(items.length||msg);
    if(idx>=0&&ul.children[idx])ul.children[idx].scrollIntoView({block:'nearest'});
  };
  const choose=i=>{
    const x=items[i];if(!x)return;
    close();
    chosen[kind]={id:x.id,title:x.title,text:x.title+'('+x.id+')'};
    inp.value=chosen[kind].text;
    if(kind==='labels'||!getId('labels'))loadYears();
  };
  const update=async()=>{
    const q=inp.value.trim();
    if(chosen[kind]&&inp.value===chosen[kind].text){close();return}
    if(q.length<2){raw=[];items=[];msg='';close();return}
    const mi=q.match(/^id\s*[:：]\s*(\d+)$/i);
    if(!mi&&/^id\s*[:：]/i.test(q)){raw=[];items=[];msg='「id:」に続けて数字を入力してください（例: id:6123）';draw();return}
    const my=++sugSeq[kind],ck=kind+'|'+q.toLowerCase().replace(/\s+/g,'');
    let res=sugCache.get(ck);
    if(!res){
      if(busy){raw=[];items=[];msg='リリースを取得中のため、候補は表示できません';draw();return}
      if(!$('tok').value.trim()){raw=[];items=[];msg='Discogs個人用トークンを入力すると、候補を表示します';draw();return}
      msg='候補を検索中…';draw();
      try{
        const m=q.match(/^\/(.+)\/([a-z]*)$/i);
        if(mi){
          const d=await api(K.path+mi[1]),im=d.images||[];
          res=[{id:d.id,title:d.name,cover_image:im.length?(im[0].uri||im[0].uri150||''):'',thumb:im.length?(im[0].uri150||''):''}];
          let pr=cleanProfile(d.profile);if(pr.length>500)pr=pr.slice(0,500)+'…';profCache.set(kind+d.id,pr);
        }else if(m){
          let re;
          try{re=new RegExp(m[1],m[2].replace(/[gy]/g,''))}catch(e){raw=[];items=[];msg='正規表現が正しくありません：'+e.message;draw();return}
          const kws=[...new Set(regexKeywords(m[1]))].slice(0,4);
          if(!kws.length){raw=[];items=[];msg='正規表現から検索語を取り出せませんでした（英数字2文字以上を含めてください）';draw();return}
          const seen=new Map();
          for(let i=0;i<kws.length;i++){
            (await searchEntities(kind,kws[i],2)).forEach(x=>seen.set(x.id,x));
            if(i<kws.length-1)await sleep(1100);
          }
          res=[...seen.values()].filter(x=>re.test(x.title)||re.test(cleanName(x.title)));
        }else res=await searchEntities(kind,q,1);
        sugCache.set(ck,res);
      }catch(e){
        if(my===sugSeq[kind]&&document.activeElement===inp){raw=[];items=[];msg=mi&&/404/.test(e.message)?'ID '+mi[1]+' の'+K.noun+'は見つかりません':'候補を取得できませんでした：'+e.message;draw()}
        return;
      }
    }
    if(my!==sugSeq[kind]||document.activeElement!==inp)return;
    raw=res;msg=res.length?'':'候補が見つかりません';sortItems();idx=-1;draw();
  };
  inp.addEventListener('input',()=>{
    if(chosen[kind]&&inp.value!==chosen[kind].text)chosen[kind]=null;
    clearTimeout(timer);timer=setTimeout(update,500);
  });
  inp.addEventListener('focus',()=>{if(!(chosen[kind]&&inp.value===chosen[kind].text))update()});
  inp.addEventListener('keydown',e=>{
    if(e.key==='Enter'){
      e.preventDefault();
      if(!ul.hidden&&idx>=0)choose(idx);else{clearTimeout(timer);update()}
    }else if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(!items.length)return;
      e.preventDefault();
      if(ul.hidden){draw();return}
      idx=e.key==='ArrowDown'?(idx+1)%items.length:(idx-1+items.length)%items.length;draw();
    }else if(e.key==='Escape')close();
  });
  inp.addEventListener('blur',()=>setTimeout(close,150));
  $(K.sort).onchange=()=>{sortItems();idx=-1;if(!ul.hidden)draw()};
}
setupSuggest('labels','lq','lsug');
setupSuggest('artists','aq','asug');

function artistFilter(extra=[]){
  if(chosen.artists){
    const STOP=new Set(['vs','v','x','and','feat','ft','featuring','with','presents','pres','meets','the','a','el','de','der','die','und','et','n']);
    // 名前バリエーションの「VS」「V&S」などは、他アーティストの表記中の連結語（Re-Con vs Al Storm）と誤一致するため除外する
    const ok=(n,main)=>main?!!n:(n.length>=3&&n.split(' ').some(w=>!STOP.has(w)&&w.length>=2));
    const names=[chosen.artists.title,...extra].map((x,i)=>[norm(cleanName(x)),i===0]).filter(([n,m])=>ok(n,m)).map(([n])=>n);
    return a=>{const t=' '+norm(cleanName(a))+' ';return names.some(n=>t.includes(' '+n+' '))};
  }
  const v=$('aq').value.trim();
  if(!v)return null;
  const m=v.match(/^\/(.+)\/([a-z]*)$/i);
  if(m){const re=new RegExp(m[1],m[2].replace(/[gy]/g,''));return a=>re.test(a||'')||re.test(cleanName(a))}
  const n=norm(cleanName(v));
  return a=>norm(cleanName(a)).includes(n);
}

function catFilter(){
  const v=$('cat').value.trim();
  if(!v)return()=>true;
  const m=v.match(/^\/(.+)\/([a-z]*)$/i);
  if(m)return c=>new RegExp(m[1],m[2]).test(c);
  const rg=v.match(/^([^\d]*?)[\s\-_]*(\d+)[A-Za-z]?\s*(?:[~〜～–—]|-|to)\s*([^\d]*?)[\s\-_]*(\d+)[A-Za-z]?$/i);
  if(rg){
    const p1=rg[1].trim().toLowerCase(),p2=rg[3].trim().toLowerCase();
    if(!p2||p2===p1){
      const lo=Math.min(+rg[2],+rg[4]),hi=Math.max(+rg[2],+rg[4]);
      return c=>{
        const k=c.trim().match(/^(.*?)[\s\-_]*(\d+)\s*[A-Za-z]*$/);
        return !!k&&k[1].trim().toLowerCase()===p1&&+k[2]>=lo&&+k[2]<=hi;
      };
    }
  }
  if($('exact').checked){const t=v.toLowerCase();return c=>c.trim().toLowerCase()===t}
  const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const n=v.match(/^(.*?)[\s\-_]*(\d+)\s*([A-Za-z]*)$/);
  if(n){
    const num=n[2].replace(/^0+/,'')||'0';
    const re=new RegExp('^'+esc(n[1])+'[\\s\\-_]*0*'+num+(n[3]?esc(n[3]):'[A-Za-z]?')+'$','i');
    return c=>re.test(c);
  }
  const re=new RegExp('^'+esc(v.replace(/[\s\-_]+$/,''))+'[\\s\\-_]?\\d+[A-Za-z]?$','i');
  return c=>re.test(c);
}
$('halt').onclick=()=>{halted=true};
$('go').onclick=async()=>{
  store.set('dc_token',$('tok').value.trim());
  const lid=getId('labels'),aid=getId('artists'),lt=$('lq').value.trim(),aq=$('aq').value.trim();
  if(lt&&!lid){status('レーベルは、候補の一覧から選んでください。',1);return}
  if($('alias').checked&&aq&&!aid){status('「エイリアスを含める」は、アーティストを候補の一覧から選んだときに使えます。',1);return}
  if(!lid&&!aid){status(aq?'アーティストは、候補の一覧から選んでください（レーベルと併用する場合は、名前や正規表現を入力するだけでも絞り込めます）。':'レーベルまたはアーティストを指定してください。',1);return}
  halted=false;loaded=[];excluded.clear();
  queue=[];cur=-1;pend=null;sel.clear();anchor=-1;renderQ();if(ready)player.stopVideo();
  $('now').innerHTML='<span class="hint">取得したリリースは再生リストに追加されます。最初の1曲はプレイヤーに読み込まれます（再生ボタンで開始）。他の曲はダブルクリックで再生します。</span>';
  let ok,af=null;
  try{ok=catFilter();if(lid)artistFilter()}catch(e){status('正規表現が正しくありません：'+e.message,1);return}
  let y1=parseInt($('y1').value)||0,y2=parseInt($('y2').value)||9999;if(y1>y2)[y1,y2]=[y2,y1];
  const useYear=!!($('y1').value||$('y2').value);
  busy=true;
  try{
    let all=[],aliasNames=[];const artistIds=[aid];
    let nameVars=[],grpNames=[];
    if(aid&&(lid||$('alias').checked||$('grp').checked)){
      const d=await api('/artists/'+aid);
      nameVars=(d.namevariations||[]).filter(v=>norm(cleanName(v)).includes(' ')); // 1語だけの名前（Styles等）は他アーティスト名への誤一致のため使わない
      if($('alias').checked){
        const al=d.aliases||[];
        aliasNames=al.map(x=>x.name);al.forEach(x=>artistIds.push(String(x.id)));
        status('エイリアス '+al.length+'件を含めます'+(al.length?'：'+al.map(x=>cleanName(x.name)).slice(0,6).join('、')+(al.length>6?' ほか':''):'（登録がありません）'));
      }
      if($('grp').checked){
        // Discogsでは、グループのメンバーとして登録されているのが別名義（例: Styles & Breeze のメンバーは Darren Mew）のことが多いため、別名義のグループも調べる
        const gr=[...(d.groups||[])];
        const als=(d.aliases||[]).slice(0,15);
        for(let k=0;k<als.length&&!halted;k++){
          status('別名義のグループを確認中… '+(k+1)+'/'+als.length+'（'+cleanName(als[k].name)+'）');
          try{const ad=await api('/artists/'+als[k].id);(ad.groups||[]).forEach(x=>{if(!gr.some(y=>y.id===x.id))gr.push(x)})}catch(e){}
          await sleep(1100);
        }
        gr.forEach(x=>{aliasNames.push(x.name);artistIds.push(String(x.id))});
        status('グループ '+gr.length+'件の楽曲を含めます'+(gr.length?'：'+gr.map(x=>cleanName(x.name)).slice(0,6).join('、')+(gr.length>6?' ほか':''):'（登録がありません）'));
        grpNames=gr.map(x=>cleanName(x.name)+'('+x.id+')');
      }
      await sleep(1100);
    }
    if(lid)af=artistFilter([...nameVars,...aliasNames]);
    lastInfo=(grpNames.length?'グループ: '+grpNames.join(', ')+' ／ ':'')+(lid?('レーベルID '+lid+(chosen.artists?' ／ アーティスト照合に使った名前: '+[chosen.artists.title,...nameVars,...aliasNames].join(' , '):(aq?' ／ アーティスト照合（入力文字）: '+aq:''))):('アーティストID '+artistIds.join(', ')+'のリリース一覧から取得'));
    const bases=lid?['/labels/'+lid+'/releases']:artistIds.map(i=>'/artists/'+i+'/releases');
    let subNames=[];const okLabel=new Set([String(lid)]);
    if(lid&&$('sub').checked){
      // サブレーベル（その下のサブレーベルも）を順にたどり、それぞれのリリース一覧も対象にする
      const seenL=new Set([String(lid)]),qL=[String(lid)];
      while(qL.length&&!halted&&seenL.size<40){
        const cid=qL.shift();
        status('サブレーベルを確認中… '+(seenL.size-1)+'件見つかりました');
        const d=await api('/labels/'+cid);await sleep(1100);
        for(const x of (d.sublabels||[])){
          const id=String(x.id);
          if(seenL.has(id))continue;
          seenL.add(id);okLabel.add(id);qL.push(id);bases.push('/labels/'+id+'/releases');subNames.push(cleanName(x.name)+'('+id+')');
        }
      }
      status('サブレーベル '+subNames.length+'件を含めます'+(subNames.length?'：'+subNames.slice(0,6).join('、')+(subNames.length>6?' ほか':''):'（登録がありません）'));
      lastInfo+=' ／ サブレーベル: '+(subNames.join(', ')||'なし');
    }
    for(let bi=0;bi<bases.length&&!halted;bi++){
      let page=1,pages=1;
      while(page<=pages&&!halted){
        const d=await api(bases[bi]+'?per_page='+100+'&page='+page);
        pages=d.pagination.pages;all.push(...d.releases);
        status('リリース一覧を取得中… '+all.length+'件（'+page+'/'+pages+'ページ'+(bases.length>1?'、'+(bi+1)+'/'+bases.length+(lid?'レーベル目':'名義目'):'')+'）');
        page++;if(page<=pages)await sleep(1100);
      }
      if(bi<bases.length-1)await sleep(1100);
    }
    let nMaster=0,nSingle=0;
    if(!lid){
      all=all.filter(r=>(r.type==='release'||(r.type==='master'&&r.main_release))&&(!r.role||r.role==='Main'||r.role==='Remix'))
        .map(r=>{if(r.type==='master'){nMaster++;return{...r,id:r.main_release,masterId:r.id}}nSingle++;return r});
    }
    // アーティストを指定した場合は、EP／アルバムのうち、そのアーティストが参加している曲だけを残す
    const tn=(aid||aq)?artistFilter([...nameVars,...aliasNames]):null;
    const idsAll=new Set(artistIds.map(String));
    const mt=(i,n)=>(aid&&idsAll.has(String(i)))||(tn&&tn(n));
    // 曲の判定: 'ok'=残す（リミックス除外の切り替えは取得後のリストで行う） / 'own'=本人によるリミックス / 'other'=他人によるリミックス / ''=無関係
    const tf=(aid||aq)?(t=>{
      const ow=t.ow.some(([i,n])=>mt(i,n));
      let rm=t.rm.length>0,rmM=t.rm.some(([i,n])=>mt(i,n));
      {const m=(t.title||'').match(/\(([^()]*?)\s*(?:remix|rmx|rework|bootleg)[^()]*\)/i);if(m){rm=true;if(tn&&m[1]&&tn(m[1]))rmM=true}}
      if(rmM)return 'own';
      if(ow)return rm?'other':'ok';
      return '';
    }):null;
    const sub=$('sub').checked;
    const seenId=new Set(),hit=[],idMode=!!(lid&&aid);rejected=[];
    for(const r of all){
      let why='';
      if(lid&&!ok((r.catno||'').trim()))why='カタログ番号が一致しない';
      else if(af&&!idMode&&!af(r.artist))why='アーティスト名が一致しない';
      else if(useYear&&!(r.year&&r.year>=y1&&r.year<=y2))why='年が範囲外（'+(r.year||'未登録')+'）';
      if(why){rejected.push({id:r.id,catno:r.catno||'',artist:r.artist||'',title:r.title||'',year:r.year,why});continue}
      if(seenId.has(r.id))continue;seenId.add(r.id);
      r.nameHit=!af||af(r.artist);
      hit.push(r);
    }
    hit.sort(SORTS[$('fsort').value]||SORTS.ord);
    if(idMode){const h1=hit.filter(r=>r.nameHit),h2=hit.filter(r=>!r.nameHit);hit.length=0;hit.push(...h1,...h2);lastInfo+=' ／ 名前が合わないリリースは、詳細のメインアーティスト／リミックスのクレジットのIDで確認（確認したID: '+artistIds.join(', ')+'）'}
    let n=0,done=0;
    const prog=()=>{$('pb').style.width=(100*done/hit.length)+'%';status('詳細取得 '+done+'/'+hit.length+'件／条件に合う '+loaded.length+'件／動画あり '+loaded.filter(x=>x.videos.length).length+'件'+(idMode?'（アーティストIDで照合）':''))};
    for(const r of hit){
      if(halted)break;
      done++;
      const needIds=idMode&&!r.nameHit;
      let rel=null;const key='dc_rel4_'+r.id,c=store.get(key);
      if(c){rel=JSON.parse(c);if((!lid&&!rel.labels)||(!rel.aids||!(rel.rv>=5)))rel=null}
      if(!rel){
        const d=await api('/releases/'+r.id);
        rel={id:r.id,catno:r.catno,year:r.year,title:d.title,
          artist:(d.artists||[]).map(a=>a.name.replace(/\s\(\d+\)$/,'')).join(', '),
          labels:(d.labels||[]).map(l=>({id:l.id,name:l.name,catno:l.catno})),
          aids:(d.artists||[]).map(a=>a.id),rids:remixIds(d),rv:5,
          vs:(d.videos||[]).map(v=>({uri:v.uri,title:v.title,duration:v.duration})),tl:flat(d.tracklist).map(t=>({title:t.title,position:t.position,duration:t.duration,...trackCredits(t,d)}))};
        store.set(key,JSON.stringify(rel));
        await sleep(1100);
      }
      if(lid&&!(rel.labels||[]).some(l=>okLabel.has(String(l.id)))){
        rejected.push({id:r.id,catno:r.catno||'',artist:r.artist||'',title:rel.title||'',year:r.year,why:'リリースのレーベル欄に選んだレーベルがない（サブレーベル等。「サブレーベルを含める」で対象にできます）: '+(rel.labels||[]).map(l=>l.name).join(' / ')});
        prog();continue;
      }
      if(needIds){
        const idset=new Set(artistIds.map(String));
        if(!(rel.aids||[]).concat(rel.rids||[]).some(x=>idset.has(String(x)))){
          rejected.push({id:r.id,catno:r.catno||'',artist:r.artist||'',title:rel.title||'',year:r.year,why:'アーティストID（メイン／リミックスのクレジット）が一致しない（詳細で確認）'});
          prog();continue;
        }
      }
      if(lid)rel.catno=r.catno;
      else{
        const cl=(rel.labels||[]).map(l=>(l.catno||'').trim()).filter(x=>x&&x.toLowerCase()!=='none');
        let cat=cl.find(x=>ok(x));
        if(cat===undefined&&!cl.length&&ok(''))cat='';
        if(cat===undefined){prog();continue}
        rel.catno=cat;
      }
      if(r.year)rel.year=r.year;
      rel.videos=orderVideos(rel.vs,rel.tl);
      if(tf&&(rel.tl||[]).length&&(rel.tl||[]).every(t=>t.ow)){
        const st=(rel.tl||[]).map(tf),keep=st.map(x=>!!x),kn=keep.filter(Boolean).length;
        const nOwn=st.filter(x=>x==='own').length,nOth=st.filter(x=>x==='other').length;
        if(!kn){
          rejected.push({id:r.id,catno:r.catno||'',artist:r.artist||'',title:rel.title||'',year:r.year,why:'指定アーティストが参加している曲がない（曲ごとのクレジットで確認）'});
          prog();continue;
        }
        if(kn<keep.length){
          const before=rel.videos.length;
          rel.videos=rel.videos.filter(v=>v.ti<1e6&&keep[v.ti]);
          rel.trackNote=kn+'/'+keep.length+'曲が該当、動画 '+rel.videos.length+'/'+before+'本を採用';
        }
        // リミックスの種別を動画に付ける（取得後のチェックボックスで非表示にできる）
        rel.videos.forEach(v=>{const x=st[v.ti];v.rk=(x==='own'||x==='other')?x:''});
        rel.trackNote=(rel.trackNote||'')+(nOwn||nOth?'（本人によるリミックス '+nOwn+'曲／他人によるリミックス '+nOth+'曲）':'');
      }
      {
        // 動画が1本も対応付けられなかった曲（赤で表示する対象）
        const got=new Set((rel.videos||[]).map(v=>v.ti)),tlk=rel.tl||[];
        const sk=(tf&&tlk.length&&tlk.every(t=>t.ow))?tlk.map(tf):null;
        rel.nov=[];
        tlk.forEach((t,i)=>{if(got.has(i)||!t.title)return;if(sk&&!sk[i])return;rel.nov.push({ti:i,ta:taOf(t),rx:rxOf(t),title:t.title,pos:t.position||'',rk:(sk&&(sk[i]==='own'||sk[i]==='other'))?sk[i]:''})});
      }
      loaded.push(rel);n++;addToQueue(rel);
      prog();
    }
    status((halted?'中断：':'完了：')+'全'+all.length+'件'+(lid?'':'（マスター '+nMaster+'件・単独リリース '+nSingle+'件）')+'中 '+loaded.length+'件が条件に一致、'+loaded.filter(x=>x.videos.length).length+'件にYouTube動画あり。');
  }catch(e){status(e.message,1)}
  busy=false;
};
const norm=s=>(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function remixIds(d){
  const o=[],add=l=>(l||[]).forEach(a=>{if(/remix/i.test(a.role||''))o.push(a.id)});
  add(d.extraartists);
  (d.tracklist||[]).forEach(t=>{add(t.extraartists);(t.sub_tracks||[]).forEach(x=>add(x.extraartists))});
  return[...new Set(o)];
}
const RMX=/remix|rmx/i;
function posIn(spec,pos){
  if(!spec)return true;
  const p=String(pos||'').trim().toLowerCase();if(!p)return true;
  if(/\bto\b|[-–]/.test(spec))return true; // 範囲指定は、全曲に適用とみなす
  return spec.split(/[,;]/).map(x=>x.trim().toLowerCase()).includes(p);
}
// 曲ごとのクレジット（曲のアーティスト、無ければリリースのアーティスト＋リミックス担当）を [id,名前] の配列で返す
function trackCredits(t,d){
  const own=(t.artists&&t.artists.length)?t.artists:(t._p&&t._p.artists&&t._p.artists.length)?t._p.artists:(d.artists||[]);
  const ex=[...(t.extraartists||[]),...((t._p&&t._p.extraartists)||[])].filter(a=>RMX.test(a.role||''));
  const rx=(d.extraartists||[]).filter(a=>RMX.test(a.role||'')&&posIn(a.tracks,t.position));
  const pack=l=>{const seen=new Set(),o=[];l.forEach(a=>{const k=a.id+'|'+a.name;if(!seen.has(k)){seen.add(k);o.push([a.id,cleanName(a.name)])}});return o};
  return{ow:pack(own),rm:pack([...ex,...rx])};
}
function flat(tl){const o=[];(tl||[]).forEach(t=>{if(t.sub_tracks&&t.sub_tracks.length)t.sub_tracks.forEach(x=>o.push(Object.assign({},x,{_p:t})));else if(t.type_!=='heading')o.push(t)});return o.filter(t=>t.title)}
const VAR=/\b(remix|rmx|live|edit|dub|instrumental|acoustic|cover|reprise|demo|version|vip|rework|bootleg)\b|リミックス|ライブ|インスト/i;
const sec=v=>{if(v==null||v==='')return 0;if(typeof v==='number')return v;const p=String(v).split(':').map(Number);return p.some(isNaN)?0:p.reduce((a,n)=>a*60+n,0)};
// 曲ごとのアーティスト名（リリースが「Various」でも、曲に登録されたアーティストを表示するため）
const taOf=t=>{const l=(t.ow||[]).map(a=>cleanName(a[1])).filter(Boolean);const j=l.join(', ');return /^various$/i.test(j)?'':j};
const QSTOP=new Set(['remix','rmx','mix','edit','version','original','radio','extended','dub','instrumental','vip','rework','bootleg','live','acoustic','cover','reprise','demo','remaster','the','and','mixed']);
const QBR=/[\(\[（【][^\)\]）】]*\b(remix|rmx|mix|edit|version|dub|vip|rework|bootleg)\b[^\)\]）】]*[\)\]）】]/i;
const rxOf=t=>(t.rm||[]).map(a=>cleanName(a[1])).filter(Boolean).join(', ');
function orderVideos(vs,tl){
  const tr=flat(tl).map((t,i)=>{const n=norm(t.title),b=norm((t.title||'').replace(/[\(\[（【][^\)\]）】]*[\)\]）】]/g,'')),bw=new Set(b.split(' '));return{i,title:t.title,pos:t.position||'',n,b,w:new Set(n.split(' ')),qw:new Set(n.split(' ').filter(x=>x&&!bw.has(x))),d:sec(t.duration),dq:[...new Set(n.split(' ').filter(w=>w&&!bw.has(w)&&w.length>=3&&!QSTOP.has(w)))],ta:taOf(t),rx:rxOf(t),sq:n.replace(/ /g,''),g:GENERIC.test(norm(t.title)),an:(t.ow||[]).map(a=>norm(cleanName(a[1])).replace(/ /g,'')).filter(a=>a.length>=3&&a!=='various'&&a!=='unknownartist'&&a!=='noartist')}}).filter(t=>t.n);
  const vv=vs.map((v,k)=>({v,k,yt:ytid(v.uri)})).filter(x=>x.yt).map(x=>{const vn=norm(x.v.title);const hm=(x.v.title||'').match(/[_\[\(]([A-Da-d]{1,2}\d{0,2}|\d{1,2})[_\]\)]/)||(x.v.title||'').match(/[\s_-]([A-D]\d{0,2})\s*$/);return{...x,vn,vw:new Set(vn.split(' ')),sq:vn.replace(/ /g,''),vqual:QBR.test(x.v.title||''),vwa:vn.split(' ').filter(Boolean),d:sec(x.v.duration),ph:hm?hm[1].toLowerCase():''}});
  // 「Untitled」など曲名が汎用的なトラックは、曲名では見分けられないので、トラックのアーティスト名が動画タイトルに含まれるかで対応付ける
  vv.forEach(x=>{x.M=tr.filter(t=>t.g&&t.an.some(a=>x.sq.includes(a)))});
  // 動画のほとんどに入っている曲名（例: カタログ番号と同じ曲名「Nazdar Bazar 06」）は、その曲を見分ける手がかりにならない
  const hitT=(x,t)=>/[^\x00-\x7f]/.test(t.n)?x.vn.includes(t.n):(' '+x.vn+' ').includes(' '+t.n+' ');
  const common=new Set();
  if(tr.length>=2&&vv.length>=3)tr.forEach(t=>{if(!t.g&&vv.filter(x=>hitT(x,t)).length>=Math.max(2,Math.ceil(vv.length*.6)))common.add(t.i)});
  // アルバム／EP全曲が入った動画の判定（再生時間が全曲の合計に近い／複数の曲名・アーティスト名が入っている／「Full Album」等の表記）
  const sumD=tr.reduce((a,t)=>a+t.d,0),maxD=Math.max(0,...tr.map(t=>t.d));
  vv.forEach(x=>{
    x.full=false;
    if(tr.length<2)return;
    if(/full\s*(album|e\.?p\.?|l\.?p\.?|release|vinyl|record)|complete\s+(album|e\.?p\.?)|フルアルバム/i.test(x.v.title||'')){x.full=true;return}
    if(x.d&&tr.every(t=>t.d>0)&&x.d>=sumD*.85&&x.d>=maxD*1.5){x.full=true;return}
    const bases=[];
    tr.forEach(t=>{
      if(t.g||common.has(t.i))return;
      const hit=hitT(x,t);
      if(hit&&!bases.some(b=>b===t.b||(' '+b+' ').includes(' '+t.b+' ')||(' '+t.b+' ').includes(' '+b+' ')))bases.push(t.b);
    });
    const gen=new Set();
    x.M.forEach(t=>gen.add(t.an.join('|')));
    // 長さが分かるのに、全曲の合計の6割に満たない動画は、全曲入りとはみなさない
    if(x.d&&tr.every(t=>t.d>0)&&x.d<sumD*.6)return;
    if(bases.length+gen.size>=2&&bases.length+gen.size>=Math.ceil(tr.length*.6))x.full=true;
  });
  const pairs=[];
  vv.filter(x=>!x.full).forEach(x=>{
    const near=x.d?tr.filter(u=>u.d&&Math.abs(u.d-x.d)<=5).length:0;
    tr.forEach(t=>{
      let ts=0;
      const hit=/[^\x00-\x7f]/.test(t.n)?x.vn.includes(t.n):(' '+x.vn+' ').includes(' '+t.n+' ');
      if(hit)ts=1+t.n.length/1000-Math.min(Math.max(x.vn.length-t.n.length,0),200)/20000;
      else{
        const hb=t.b.length>=3&&(/[^\x00-\x7f]/.test(t.b)?x.vn.includes(t.b):(' '+x.vn+' ').includes(' '+t.b+' '));
        if(hb){const q=[...t.qw],qo=q.length?q.filter(w=>x.vw.has(w)).length/q.length:1;ts=.6+.3*qo-Math.min(Math.max(x.vn.length-t.b.length,0),200)/20000}
        else{const it=[...t.w].filter(w=>x.vw.has(w)).length,j=it/(new Set([...t.w,...x.vw]).size||1);if(j>=.5)ts=j}
      }
      // 「K.A.O.S」と「Kaos」のように、記号や空白の違いだけの曲名も一致とみなす
      if(ts===0&&t.sq.length>=4&&x.sq.includes(t.sq))ts=.8;
      // 「5 AM」と「5AM」のような短い曲名は、動画タイトルの連続した単語をつなげたものと一致するかで判定する
      if(ts===0&&t.sq.length>=3&&x.vwa.some((_,i)=>{let j=i,u='';while(j<x.vwa.length&&j<i+6&&u.length<t.sq.length){u+=x.vwa[j++]}return u===t.sq}))ts=.8;
      // 別のリミックス名の動画が、似た曲名のトラックに引き寄せられないようにする（例: 「Let's Fly (DeejayBee Remix)」を「Let's Fly (Unique's Classic Mix)」のトラックに付けない）
      if(ts>0&&ts<1&&x.vqual&&t.dq.length&&!t.dq.some(w=>x.vwa.some(v=>v===w||(w.length>=4&&v.length>=4&&(v.startsWith(w)||w.startsWith(v))))))ts=0;
      if(ts===0&&t.g&&x.M.includes(t))ts=.75/x.M.length;
      if(x.ph&&x.ph===String(t.pos||'').toLowerCase())ts=Math.max(ts,.7)+.5;
      let ds=0;
      if(x.d&&t.d){const df=Math.abs(x.d-t.d);ds=df<=2?.8:df<=5?.5:df<=10?.25:0}
      const pen=VAR.test(x.v.title||'')&&!VAR.test(t.title||'')?.15:0;
      if(ts>0||(ds>=.5&&near===1))pairs.push({x,t,ts,sc:ts+ds-pen});
    });
  });
  // 共通の曲名にしか合わない動画が、その曲に引き寄せられないようにする（他の曲に具体的に合うなら、共通の曲名の点を下げる）
  if(common.size){
    const specific=new Set();
    pairs.forEach(p=>{if(!common.has(p.t.i)&&p.ts>=.6)specific.add(p.x.k)});
    pairs.forEach(p=>{if(common.has(p.t.i)&&specific.has(p.x.k)&&p.ts>.3){const d=p.ts-.3;p.ts=.3;p.sc-=d}});
  }
  pairs.sort((a,b)=>b.sc-a.sc);
  const asg=new Map(),usedT=new Set();
  pairs.forEach(p=>{if(!asg.has(p.x.k)&&!usedT.has(p.t.i)){asg.set(p.x.k,p);usedT.add(p.t.i)}});
  pairs.forEach(p=>{if(!asg.has(p.x.k)&&p.ts>0)asg.set(p.x.k,p)});
  const out=vv.map(x=>{if(x.full)return{yt:x.yt,title:x.v.title,tt:'',pos:'',ti:1e5+x.k,k:x.k,sc:0,d:x.d||0,full:true};const p=asg.get(x.k),t=p&&p.t;return{yt:x.yt,ta:t?t.ta:'',rx:t?t.rx:'',title:x.v.title,tt:t?t.title:'',pos:t?t.pos:'',ti:t?t.i:1e6+x.k,k:x.k,sc:p?p.sc:0,d:x.d||0}});
  out.sort((a,b)=>a.ti-b.ti||a.k-b.k);
  return out;
}
function ytid(u){const m=(u||'').match(/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/);return m?m[1]:null}

function catKey(c){
  c=(c||'').trim();
  const m=c.match(/^(.*?)[\s\-_.\/]*(\d+)(.*)$/),cl=x=>x.replace(/[^\p{L}\p{N}]+/gu,'').toLowerCase();
  return m?{p:cl(m[1]),n:parseInt(m[2],10),r:cl(m[3])}:{p:cl(c),n:-1,r:''};
}
function cmpCat(a,b){const x=catKey(a),y=catKey(b);return x.p<y.p?-1:x.p>y.p?1:(x.n-y.n)||(x.r<y.r?-1:x.r>y.r?1:0)}
const cmpN=(a,b)=>cmpCat(a.catno,b.catno);
const cmpS=f=>(a,b)=>(a[f]||'').localeCompare(b[f]||'',undefined,{sensitivity:'base',numeric:true})||cmpN(a,b);
const cmpY=(a,b)=>(a.year||0)-(b.year||0)||cmpN(a,b);
const rv=f=>(a,b)=>f(b,a);
const SORTS={ord:cmpN,ordd:rv(cmpN),art_a:cmpS('artist'),art_d:rv(cmpS('artist')),ttl_a:cmpS('title'),ttl_d:rv(cmpS('title')),yr_a:cmpY,yr_d:rv(cmpY)};
const SORTLABELS=[['ord','カタログ番号順（昇順）'],['ordd','カタログ番号順（降順）'],['art_a','アーティスト名順（昇順）'],['art_d','アーティスト名順（降順）'],['ttl_a','タイトル順（昇順）'],['ttl_d','タイトル順（降順）'],['yr_a','年順（昇順）'],['yr_d','年順（降順）']];
function fillSel(sel,list){list.forEach(([v,t])=>{const o=document.createElement('option');o.value=v;o.textContent=t;sel.append(o)})}
fillSel($('fsort'),SORTLABELS);
function resort(){
  orig=null;setRestore();
  const c=queue[cur];queue=build();sel.clear();anchor=-1;renderQ();
  if(!queue.length){cur=-1;return}
  if(!c){playAt(0,false,true);return}
  const i=queue.findIndex(t=>key(t)===key(c));
  if(i<0)cur=-1;else playAt(i,true);
}
let sortKey='cat',sortDir=1,sortSp=false,shuf=null,titleMode='track';
$('ttlMode').onclick=()=>{
  titleMode=titleMode==='track'?'video':'track';
  $('ttlMode').textContent='タイトル表示：'+(titleMode==='track'?'トラック名':'動画タイトル');
  if(!queue.length)return;
  if(sortKey==='ttl'&&!shuf){resort();return}
  queue.forEach(t=>{t.ttl=(t.nv||t.full)?t.tt:(titleMode==='video'?t.vt:(t.tt||t.vt))});
  renderQ();if(cur>=0)playAt(cur,true);
};
function paintHead(){
  document.querySelectorAll('#qhead [data-k]').forEach(b=>{
    const on=b.dataset.k===sortKey&&!shuf;
    b.classList.toggle('on',on);
    b.querySelector('i').textContent=on?((sortDir>0?'▲':'▼')+(sortSp?'#':'')):'';
  });
  $('shufRel').setAttribute('aria-pressed',shuf==='rel');
  $('shufTrk').setAttribute('aria-pressed',shuf==='trk');
}
document.querySelectorAll('#qhead [data-k]').forEach(b=>b.onclick=()=>{
  const k=b.dataset.k;
  // 昇順 → 昇順（数字だけ）→ 降順 → 降順（数字だけ）の順に切り替える
  if(sortKey===k&&!shuf){if(!sortSp)sortSp=true;else{sortSp=false;sortDir*=-1}}else{sortKey=k;sortDir=1;sortSp=false}
  shuf=null;paintHead();if(queue.length)resort();
});
$('shufRel').onclick=()=>{shuf='rel';sortKey=null;paintHead();if(queue.length)resort()};
$('shufTrk').onclick=()=>{shuf='trk';sortKey=null;paintHead();if(queue.length)resort()};
$('dedup').onchange=$('nofull').onchange=$('nov').onchange=$('exown').onchange=$('exother').onchange=()=>{if(queue.length||loaded.length)resort()};
paintHead();
function fillYears(sel,lo,hi){
  sel.innerHTML='<option value="">指定なし</option>';
  for(let y=lo;y<=hi;y++){const o=document.createElement('option');o.value=y;o.textContent=y+'年';sel.append(o)}
}
let yearsRun=0;
async function loadYears(){
  if(busy)return;
  const run=++yearsRun,lid=getId('labels'),aid=getId('artists');
  const lab=/^\d+$/.test(lid),art=/^\d+$/.test(aid);
  if(!lab&&!art)return;
  const stale=()=>run!==yearsRun;
  status('リリース年の範囲を取得中…');
  try{
    // レーベルを選んでいるときはレーベルの一覧、アーティストだけのときは、本人（エイリアス・グループを含める指定なら、それらも）の一覧から範囲を求める
    const ids=[];
    if(!lab){
      ids.push(aid);
      if($('alias').checked||$('grp').checked){
        const d=await api('/artists/'+aid);await sleep(1100);if(stale())return;
        const al=d.aliases||[];
        if($('alias').checked)al.forEach(x=>ids.push(String(x.id)));
        if($('grp').checked){
          const gr=[...(d.groups||[])];
          for(const a of al.slice(0,15)){
            status('別名義のグループを確認中… '+cleanName(a.name));
            try{const ad=await api('/artists/'+a.id);(ad.groups||[]).forEach(x=>{if(!gr.some(y=>y.id===x.id))gr.push(x)})}catch(e){}
            await sleep(1100);if(stale())return;
          }
          gr.forEach(x=>ids.push(String(x.id)));
        }
      }
    }
    const bases=lab?['/labels/'+lid+'/releases']:[...new Set(ids)].map(i=>'/artists/'+i+'/releases');
    let lo=Infinity,hi=-Infinity;
    for(let k=0;k<bases.length;k++){
      status('リリース年の範囲を取得中…'+(bases.length>1?' '+(k+1)+'/'+bases.length:''));
      // アーティストの一覧には、参加（Appearance）やプロデューサーなど、取得対象外の役割も入っているため、取得時と同じ条件（本人名義・リミックス）に合うものだけで、年の範囲を決める
      const okRel=r=>lab||((r.type==='release'||(r.type==='master'&&r.main_release))&&(!r.role||r.role==='Main'||r.role==='Remix'));
      const g=async o=>{
        for(let pg=1;pg<=6&&!stale();pg++){
          const d=await api(bases[k]+'?per_page=100&sort=year&sort_order='+o+'&page='+pg);
          const ys=(d.releases||[]).filter(okRel).map(r=>r.year).filter(y=>y>0);
          if(ys.length)return ys;
          if(!d.pagination||pg>=d.pagination.pages)break;
          await sleep(1100);
        }
        return [];
      };
      const a=await g('asc');await sleep(1100);const z=await g('desc');
      if(stale())return;
      if(a.length)lo=Math.min(lo,...a);
      if(z.length)hi=Math.max(hi,...z);
      if(k<bases.length-1)await sleep(1100);
    }
    if(!isFinite(lo)||!isFinite(hi)){status('リリース年の情報がありません。',1);return}
    fillYears($('y1'),lo,hi);fillYears($('y2'),lo,hi);
    status('リリース年の範囲：'+lo+'〜'+hi+'年');
  }catch(e){if(!stale())status(e.message,1)}
}
// 「エイリアスを含める」「グループの楽曲を含める」を切り替えたら、アーティストだけの検索では、開始年・終了年を取得し直す
$('alias').onchange=$('grp').onchange=()=>{if(!getId('labels')&&getId('artists'))loadYears()};
function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
// 数字だけで並べる並び替え用: 文字列の最初の数字（0の数は無視）。数字がなければ最後
const numOf=s=>{const m=String(s||'').match(/\d+/);return m?parseInt(m[0],10):Infinity};
function cmpTrack(k,d,sp){
  const F={ttl:'ttl',alb:'rt',art:'ar',aa:'aa',rx:'rx'};
  const cn=(a,b)=>cmpCat(a.cat,b.cat);
  return (a,b)=>{
    let c=0;
    if(k==='yr')c=(a.yr||0)-(b.yr||0);
    else if(sp&&k==='cat'){const x=catKey(a.cat),y=catKey(b.cat);c=(x.n<0?Infinity:x.n)===(y.n<0?Infinity:y.n)?0:((x.n<0?Infinity:x.n)<(y.n<0?Infinity:y.n)?-1:1);if(!c)c=cn(a,b)}
    else if(k==='cat')c=cn(a,b);
    else if(sp){const x=numOf(a[F[k]]),y=numOf(b[F[k]]);c=x===y?0:x<y?-1:1;if(!c)c=(a[F[k]]||'').localeCompare(b[F[k]]||'',undefined,{sensitivity:'base',numeric:true})}
    else c=(a[F[k]]||'').localeCompare(b[F[k]]||'',undefined,{sensitivity:'base',numeric:true});
    return c*d||cn(a,b)||a.seq-b.seq;
  };
}
const KEYVAR=/\s*[\(\[\{（【][^\)\]\}）】]*?(?:\b(?:remix|rmx|live|edit|dub|instrumental|acoustic|cover|reprise|demo|version|vip|rework|bootleg|mix|radio|extended|original|remaster|official|video|audio|lyric|hd)\b|リミックス|ライブ|インスト)[^\)\]\}）】]*[\)\]\}）】]/gi;
const NOISEBR=/^(original(\s+(mix|version))?|album\s+(version|mix)|official.*|lyrics?(\s+video)?|(music\s+)?video|audio|visuali[sz]er|hd|hq|4k|\d{4}|free\s+download|out\s+now|preview|premiere|full\s+(track|song)|vinyl(\s+rip)?|[a-d]{1,2}\d{0,2}|\d{1,2})$/i;
const noiseBr=c=>NOISEBR.test(c)||/^[A-Z]{2,6}\s?-?\d{1,4}[A-Z]{0,2}$/.test(c); // 後者はカタログ番号の付記（例: BABY 33AA）。大文字のみ
const ANYBR=/\s*[\(\[\{（【][^\)\]\}）】]*[\)\]\}）】]/g;
const artKey=a=>norm((a||'').split(/\s*(?:,|&|\+|\bft\.?|\bfeat\.?|\bfeaturing\b|\bvs\.?|\bx\b|\band\b|\bwith\b)\s*/i)[0]);
// 「Untitled」「Intro」など、どのリリースにもある汎用的な曲名は、リリース・位置ごとに別の曲として扱う（重複除外で消えないようにする）
const GENERIC=/^(untitled|unknown|no title|untitled track|無題|track|intro|outro|interlude|skit|bonus|bonus track)( \d+)?$/;
// 同じカタログ番号のリリース（再発盤など）は、同じリリースとみなす
const catId=r=>{const k=catKey(r.catno);return (k.p||k.n>=0)?k.p+k.n:'r'+r.id};
function dupKey(r,sk,pos,ta){
  if(!sk)return '';
  return artKey(ta||r.artist)+'|'+sk+(GENERIC.test(sk)||/^(track|untitled) ?\d*$/.test(sk)?'|'+catId(r)+'|'+(pos||''):'');
}
function songKey(v){
  let t=v.tt||v.title||'';
  if(!v.tt){
    const i=t.search(/\s[-–—]\s/);if(i>0)t=t.slice(i).replace(/^\s[-–—]\s/,'');
    t=t.split(/\s[|｜\/]\s/)[0];
  }
  // リミックスや別バージョンの表記は残す（別の曲として扱う）。(Original Mix) や年、カタログ番号などの付記だけを取り除く
  return norm(t.replace(/\s*[\(\[\{（【]([^\)\]\}）】]*)[\)\]\}）】]/g,(m,c)=>noiseBr(c.trim())?'':m))||norm(t);
}
const DUR_GAP=60; // 秒。これより長さが違う動画は、同じ曲名でも別の曲として残す
let wFor=null,wLen=-1,wRes=null,wFlag='';
const rmxHide=v=>(v.full&&$('nofull').checked)||(v.rk==='own'&&$('exown').checked)||(v.rk==='other'&&$('exother').checked);
function winners(){
  const fl=($('exown').checked?'1':'0')+($('exother').checked?'1':'0')+($('nov').checked?'1':'0')+($('dedup').checked?'1':'0')+($('nofull').checked?'1':'0');
  if(wFor===loaded&&wLen===loaded.length&&wFlag===fl)return wRes;
  const best=new Map(),all=[],seen=new Set(),info=new Map();let dupYt=0;
  const rels=loaded.filter(r=>r.videos.some(v=>!rmxHide(v))).sort((a,b)=>cmpCat(a.catno,b.catno)||(a.year||9999)-(b.year||9999)||a.id-b.id);
  rels.forEach(r=>{const rv=r.videos.filter(v=>!rmxHide(v)),hasM=rv.some(v=>v.ti<1e6);rv.forEach(v=>{
    if(hasM&&v.ti>=1e6){all.push({id:r.id+':'+v.yt,key:'',drop:true});info.set(r.id+':'+v.yt,{key:'',why:'非表示：トラックに対応付けできず'});return}
    if(seen.has(v.yt)){dupYt++;info.set(r.id+':'+v.yt,{key:'',why:'非表示：同じYouTube動画が既にある'});return}
    seen.add(v.yt);
    const key=v.full?'':dupKey(r,songKey(v),v.pos,v.ta);
    const rk=-Math.min(v.ti,999)*10+(v.sc||0)-(VAR.test(v.tt||v.title||'')?.5:0)-(r.year||9999)*.01;
    const id=r.id+':'+v.yt;
    all.push({id,key,rk,d:v.d||0,y:r.year||0});
  })});
  // 同じ曲キーの中で、長さが大きく違う（DUR_GAP秒を超える）ものは別の曲として残す。長さが不明なものは、同じ曲とみなす
  const byKey=new Map(),chosen=new Set(),dupOf=new Map(),yr=new Map(); // yr: 重複としてまとめた動画のうち、いちばん古いリリースの年
  all.forEach(x=>{if(x.drop||!x.key)return;if(!byKey.has(x.key))byKey.set(x.key,[]);byKey.get(x.key).push(x)});
  byKey.forEach(l=>{
    l.sort((a,b)=>b.rk-a.rk);const win=[];
    l.forEach(x=>{const w=win.find(c=>!c.d||!x.d||Math.abs(c.d-x.d)<=DUR_GAP);if(w){dupOf.set(x.id,w.id);if(x.y&&(!yr.has(w.id)||x.y<yr.get(w.id)))yr.set(w.id,x.y)}else{win.push(x);chosen.add(x.id);if(x.y)yr.set(x.id,x.y)}});
  });
  const W=new Set(),nv=new Set(),have=new Set([...byKey.keys()]),seenNv=new Set();
  loaded.slice().sort((a,b)=>cmpCat(a.catno,b.catno)||(a.year||9999)-(b.year||9999)||a.id-b.id).forEach(r=>(r.nov||[]).forEach(n=>{
    if(rmxHide(n))return;
    const k=dupKey(r,songKey({tt:n.title}),n.pos,n.ta);
    if(k&&$('dedup').checked){if(have.has(k)||seenNv.has(k))return;seenNv.add(k)}
    nv.add(r.id+':nv'+n.ti);
  }));
  all.forEach(x=>{if(x.drop)return;const w=!x.key||chosen.has(x.id);if(w){W.add(x.id);info.set(x.id,{key:x.key,why:'表示'})}else info.set(x.id,{key:x.key,why:'非表示：同じ曲の別動画が優先（'+dupOf.get(x.id)+'）'})});
  wRes={W,nv,yr,info,removed:all.length-W.size+dupYt};wFor=loaded;wLen=loaded.length;wFlag=fl;
  return wRes;
}
function vids(r){
  let vs=r.videos.filter(v=>!rmxHide(v));
  if($('dedup').checked){
    const W=winners().W,u=new Set();
    vs=vs.filter(v=>W.has(r.id+':'+v.yt)&&!u.has(v.yt)&&u.add(v.yt));
  }
  return vs.filter(v=>!excluded.has(r.id+':'+v.yt));
}
function mkNv(r,n){return{rid:r.id,yt:'nv'+n.ti,nv:true,vt:'',tt:n.title,ttl:n.title,pos:n.pos,cat:r.catno,rt:r.title,ar:n.ta||r.artist,aa:r.artist,rx:n.rx||'',yr:r.year}}
function relItems(r){
  const o=vids(r).map(v=>mkItem(r,v));
  if(!$('nov').checked&&r.nov&&r.nov.length){const W=winners();r.nov.forEach(n=>{if(W.nv.has(r.id+':nv'+n.ti)&&!excluded.has(r.id+':nv'+n.ti))o.push(mkNv(r,n))})}
  return o;
}
function mkItem(r,v){if(v.full){const f=(r.title||'')+' (Full Album)';return{rid:r.id,yt:v.yt,vt:v.title,tt:f,ttl:f,full:true,pos:'',cat:r.catno,rt:r.title,ar:r.artist,aa:r.artist,rx:'',yr:r.year}}
  return{rid:r.id,yt:v.yt,vt:v.title,tt:v.tt,ttl:titleMode==='video'?v.title:(v.tt||v.title),pos:v.pos,cat:r.catno,rt:r.title,ar:v.ta||r.artist,aa:r.artist,rx:v.rx||'',yr:($('dedup').checked&&winners().yr.get(r.id+':'+v.yt))||r.year}}
function addToQueue(rel){
  const items=relItems(rel);
  if(!items.length)return;
  if(!queue.length){queue=build();sel.clear();anchor=-1;renderQ();playAt(0,false,true);return}
  if(!shuf&&sortKey){resort();return}
  if(!shuf)queue.push(...items);
  else if(shuf==='rel'){
    const bs=[];
    for(let k=cur+1;k<=queue.length;k++)if(k===queue.length||queue[k-1].rid!==queue[k].rid)bs.push(k);
    queue.splice(bs[Math.floor(Math.random()*bs.length)],0,...items);
  }else items.forEach(t=>queue.splice(cur+1+Math.floor(Math.random()*(queue.length-cur)),0,t));
  renderQ();if(cur>=0)playAt(cur,true);
}
function build(){
  const cn=(a,b)=>cmpCat(a.catno,b.catno);
  let rels=loaded.filter(r=>r.videos.length||(r.nov&&r.nov.length)).sort(cn);
  if(shuf==='rel')shuffle(rels);
  let q=rels.flatMap(relItems);
  q.forEach((t,i)=>t.seq=i);
  if(shuf==='trk')shuffle(q);
  else if(!shuf&&sortKey)q.sort(cmpTrack(sortKey,sortDir,sortSp));
  return q;
}
const sel=new Set(),excluded=new Set();let anchor=-1;
const key=t=>t.rid+':'+t.yt;
function diagnose(){
  const c=$('dcat').value.trim().toLowerCase(),W=winners(),o=[];
  if(lastInfo)o.push('取得条件: '+lastInfo,'');
  loaded.filter(r=>!c||(r.catno||'').toLowerCase().includes(c)).forEach(r=>{
    o.push('■ release '+r.id+' / '+r.catno+' / '+r.artist+' / '+r.title+' ('+(r.year||'-')+')');
    if(r.labels&&r.labels.length)o.push('  このリリースのレーベル／カタログ番号: '+r.labels.map(l=>l.name+' '+l.catno).join(' ／ '));
    if(r.trackNote)o.push('  曲ごとの絞り込み: '+r.trackNote);
    o.push('  トラックリスト（位置 | 曲名 | 時間 | クレジット）:');
    (r.tl||[]).forEach(t=>o.push('    '+(t.position||'-')+' | '+t.title+' | '+(t.duration||'-')+(t.ow?' | 本人・原曲: '+t.ow.map(c=>c[1]+'('+c[0]+')').join(', ')+(t.rm.length?' | リミックス: '+t.rm.map(c=>c[1]+'('+c[0]+')').join(', '):''):'')));
    if(r.nov&&r.nov.length)o.push('  動画が対応付けられなかった曲: '+r.nov.map(n=>(n.pos||'-')+' '+n.title).join(' ／ '));
    o.push('  動画（Discogs上の登録）:');
    (r.vs||[]).forEach(v=>o.push('    '+v.title+' | '+(v.duration||'-')+'秒'));
    o.push('  判定結果（動画 | 対応トラック | 点 | 曲キー | 結果）:');
    r.videos.forEach(v=>{const i=W.info.get(r.id+':'+v.yt)||{};o.push('    '+v.title+' | '+(v.pos||'-')+' '+(v.tt||'(なし)')+(v.rk?' ['+(v.rk==='own'?'本人リミックス':'他人リミックス')+']':'')+' | '+(v.sc||0).toFixed(2)+' | '+(i.key||'-')+' | '+(rmxHide(v)?(v.full?'非表示：アルバム全曲の動画':'非表示：リミックス除外（'+(v.rk==='own'?'本人':'他人')+'によるリミックス）'):(i.why||'-')))});
    o.push('');
  });
  const rj=rejected.filter(r=>!c||[r.id,r.catno,r.artist,r.title].join(' ').toLowerCase().includes(c));
  if(rejected.length){
    o.push('■ 条件で除外されたリリース（取得時の一覧に載っていたもの）'+rj.length+'件'+(rj.length>200?'（先頭200件）':''));
    rj.slice(0,200).forEach(r=>o.push('  '+r.id+' | '+(r.catno||'-')+' | '+(r.artist||'-')+' | '+(r.title||'-')+' | '+(r.year||'-')+' | '+r.why));
  }
  $('dout').value=o.join('\n')||'該当なし';
}
$('dgo').onclick=diagnose;
function paintSel(){
  document.querySelectorAll('#q li').forEach((li,i)=>li.classList.toggle('sel',sel.has(i)));
  const parts=[];
  if(queue.length)parts.push('全'+queue.length+'曲');
  if(sel.size)parts.push('選択 '+sel.size+'曲');
  if(excluded.size)parts.push('除外済み '+excluded.size+'曲');
  {const k=queue.filter(t=>t.nv).length;if(k)parts.push('動画なし '+k+'曲（赤）')}
  if($('dedup').checked)parts.push('重複除外で '+winners().removed+'本を非表示');
  $('qinfo').textContent=parts.join('／');
}
let dragSet=null,orig=null;
function clearMarks(){document.querySelectorAll('#q li').forEach(l=>l.classList.remove('dA','dB','drag'))}
function moveBlock(set,at){
  if(sortKey||shuf)orig={k:sortKey,d:sortDir,sp:sortSp,s:shuf,order:queue.map(key)};
  const items=queue.filter((_,k)=>set.has(k)),c=queue[cur];
  const head=queue.slice(0,at).filter((_,k)=>!set.has(k));
  const tail=queue.slice(at).filter((_,k)=>!set.has(k+at));
  queue=[...head,...items,...tail];
  sortKey=null;shuf=null;paintHead();
  cur=c?queue.indexOf(c):-1;
  sel.clear();items.forEach(t=>sel.add(queue.indexOf(t)));anchor=-1;
  renderQ();if(cur>=0)playAt(cur,true);setRestore();
}
function renderQ(){
  const ul=$('q'),sc=$('qwrap'),st=sc.scrollTop;ul.innerHTML='';
  queue.forEach((t,i)=>{
    const li=document.createElement('li');li.tabIndex=0;li.id='q'+i;li.draggable=true;
    li.innerHTML='<span class="gr" title="ドラッグで並べ替え">⠿</span><span class="mono"></span><span class="mono"></span><span class="mono"></span><span></span><span></span><span></span><span></span><span></span><button class="del" title="この曲を除外" aria-label="この曲を除外">✕</button>';
    const c=li.children;
    c[1].textContent=t.yr||'';c[2].textContent=t.cat||'';
    c[3].textContent=t.pos||'';c[4].textContent=t.ttl;if(t.nv){li.classList.add('nv');li.title='Discogsに動画が登録されていない曲です（再生されません）'}c[5].textContent=t.rt;c[6].textContent=t.ar;
    c[7].textContent=t.aa||'';c[8].textContent=t.rx||'';
    [4,5,6,7,8].forEach(n=>c[n].title=c[n].textContent);
    c[4].title=c[4].textContent+'\n動画: '+t.vt;
    if(titleMode==='track'&&!t.tt){c[4].style.fontStyle='italic';c[4].title='トラックと対応付けできなかったため、動画タイトルを表示しています\n動画: '+t.vt}
    c[9].onclick=e=>{e.stopPropagation();removeIdx(sel.has(i)?new Set(sel):new Set([i]))};
    li.onclick=e=>{
      if(e.shiftKey&&anchor>=0){
        if(!(e.ctrlKey||e.metaKey))sel.clear();
        for(let k=Math.min(anchor,i);k<=Math.max(anchor,i);k++)sel.add(k);
        paintSel();return;
      }
      if(e.ctrlKey||e.metaKey){sel.has(i)?sel.delete(i):sel.add(i);anchor=i;paintSel();return}
      sel.clear();sel.add(i);anchor=i;paintSel();
    };
    li.onkeydown=e=>{
      if(e.target!==li)return;
      if(e.key==='Enter'){if(!t.nv)playAt(i)}
      else if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();removeIdx(sel.size?new Set(sel):new Set([i]))}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='a'){e.preventDefault();queue.forEach((_,k)=>sel.add(k));paintSel()}
    };
    li.ondblclick=()=>{if(!t.nv)playAt(i)};
    li.ondragstart=e=>{
      dragSet=sel.has(i)?new Set(sel):new Set([i]);
      e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(i));
      requestAnimationFrame(()=>dragSet.forEach(k=>{const l=$('q'+k);if(l)l.classList.add('drag')}));
    };
    li.ondragover=e=>{
      if(!dragSet)return;e.preventDefault();
      const r=li.getBoundingClientRect(),after=e.clientY>r.top+r.height/2;
      document.querySelectorAll('#q li.dA,#q li.dB').forEach(l=>l.classList.remove('dA','dB'));
      li.classList.add(after?'dA':'dB');li._at=after?i+1:i;
    };
    li.ondrop=e=>{e.preventDefault();if(dragSet){const s2=dragSet;dragSet=null;clearMarks();moveBlock(s2,li._at)}};
    li.ondragend=()=>{dragSet=null;clearMarks()};
    ul.appendChild(li);
  });
  sc.scrollTop=st;
  paintSel();
}
function removeIdx(set){
  if(!set.size)return;
  const playing=set.has(cur),before=[...set].filter(k=>k<cur).length;
  set.forEach(k=>excluded.add(key(queue[k])));
  queue=queue.filter((_,k)=>!set.has(k));
  sel.clear();anchor=-1;renderQ();
  if(!queue.length){cur=-1;if(ready)player.stopVideo();$('now').innerHTML='<span class="hint">再生リストが空です。「除外を元に戻す」か、再生リストを作り直してください。</span>';return}
  if(playing)playAt(Math.min(cur-before,queue.length-1));
  else if(cur>=0){cur-=before;playAt(cur,true)}
}
function removeRelease(){
  const base=sel.size?[...sel]:(cur>=0?[cur]:[]);
  const rids=new Set(base.map(k=>queue[k].rid)),set=new Set();
  queue.forEach((t,k)=>{if(rids.has(t.rid))set.add(k)});
  removeIdx(set);
}
$('rmSel').onclick=()=>removeIdx(new Set(sel));
$('rmRel').onclick=removeRelease;
$('selAll').onclick=()=>{queue.forEach((_,k)=>sel.add(k));paintSel()};
$('rmUndo').onclick=()=>{if(excluded.size){excluded.clear();resort()}};
function playAt(i,keep,cue){
  if(!queue.length)return;
  {
    const n=queue.length,dir=(cur>=0&&i<cur)?-1:1;let k=((i%n)+n)%n,c=0;
    while(queue[k].nv&&c<n){k=(k+dir+n)%n;c++}
    if(queue[k].nv){cur=-1;return} // 再生できる曲がない
    i=k;
  }
  cur=(i+queue.length)%queue.length;
  const t=queue[cur];
  document.querySelectorAll('#q li.cur').forEach(e=>e.classList.remove('cur'));
  const li=$('q'+cur);if(li){li.classList.add('cur');li.scrollIntoView({block:'nearest'})}
  $('now').innerHTML='';
  const b=document.createElement('b');b.textContent=t.ttl;
  const s=document.createElement('span');s.className='hint';
  s.textContent=t.cat+'　'+t.ar+' / '+t.rt+(t.yr?'（'+t.yr+'）':'')+(t.tt&&t.tt!==t.vt?'　動画: '+t.vt:'');
  const a=document.createElement('a');a.href='https://www.youtube.com/watch?v='+t.yt;a.target='_blank';a.rel='noopener';a.textContent='YouTubeで開く';a.style.cssText='margin-left:12px;font-size:12.5px;color:var(--acc)';
  s.append(a);
  $('now').append(b,s);
  if(location.protocol==='file:'){const w=document.createElement('span');w.className='hint err';w.style.display='block';w.textContent='file:// で開いているため埋め込みがエラー153になります。python3 -m http.server で起動し http://localhost:8000/ から開いてください。';$('now').append(w)}
  if(!keep){if(ready){cue?player.cueVideoById(t.yt):player.loadVideoById(t.yt)}else pend={yt:t.yt,cue:!!cue}}
}
function setRestore(){$('play').disabled=!orig}
function restoreOrder(){
  if(!orig||!queue.length)return;
  const m=new Map(orig.order.map((k,i)=>[k,i])),rank=t=>m.has(key(t))?m.get(key(t)):1e9;
  sortKey=orig.k;sortDir=orig.d;sortSp=!!orig.sp;shuf=orig.s;paintHead();
  const c=queue[cur];
  queue=queue.slice().sort((a,b)=>rank(a)-rank(b));
  orig=null;setRestore();sel.clear();anchor=-1;renderQ();
  if(c){const i=queue.indexOf(c);if(i>=0)playAt(i,true)}
}
$('play').onclick=restoreOrder;
$('next').onclick=()=>playAt(cur+1);
$('prev').onclick=()=>playAt(cur<0?0:cur-1);

window.onYouTubeIframeAPIReady=()=>{
  const pv={autoplay:1,rel:0,playsinline:1};
  if(location.protocol.startsWith('http'))pv.origin=location.origin;
  player=new YT.Player('yt',{width:'100%',height:'100%',playerVars:pv,events:{
    onReady:()=>{ready=true;if(pend){pend.cue?player.cueVideoById(pend.yt):player.loadVideoById(pend.yt);pend=null}},
    onStateChange:e=>{if(e.data===YT.PlayerState.ENDED)playAt(cur+1)},
    onError:()=>setTimeout(()=>playAt(cur+1),800)
  }});
};
const sc=document.createElement('script');sc.src='https://www.youtube.com/iframe_api';document.head.appendChild(sc);

// 再生リストの列幅を、見出しの境目をドラッグして変えられるようにする（ダブルクリックで初期値に戻す）
(()=>{
  const DEF=[22,48,84,44,220,150,150,150,130,28],MIN=[22,30,40,30,60,60,60,60,60,28];
  let W=DEF.slice();
  try{const v=JSON.parse(store.get('dc_cols')||'null');if(Array.isArray(v)&&v.length===10&&v.every(x=>x>=0))W=v.map((x,i)=>Math.max(MIN[i],x))}catch(e){}
  const wrap=$('qwrap'),head=$('qhead'),hs=[];
  const apply=()=>{
    wrap.style.setProperty('--cols',W.map(x=>x+'px').join(' '));
    wrap.firstElementChild.style.minWidth=(W.reduce((a,b)=>a+b,0)+8*9+8+4)+'px';
    let x=4;W.forEach((w,i)=>{x+=w;if(hs[i])hs[i].style.left=(x+4-3.5)+'px';x+=8});
  };
  for(let c=1;c<=8;c++){
    const h=document.createElement('b');h.className='rz';h.title='ドラッグで列の幅を変更（ダブルクリックで元に戻す）';
    head.appendChild(h);hs[c]=h;
    h.onpointerdown=e=>{
      e.preventDefault();e.stopPropagation();
      const x0=e.clientX,w0=W[c];h.setPointerCapture(e.pointerId);
      h.onpointermove=ev=>{W[c]=Math.max(MIN[c],Math.round(w0+ev.clientX-x0));apply()};
      h.onpointerup=()=>{h.onpointermove=h.onpointerup=null;store.set('dc_cols',JSON.stringify(W))};
    };
    h.onclick=e=>e.stopPropagation();
    h.ondblclick=()=>{W[c]=DEF[c];apply();store.set('dc_cols',JSON.stringify(W))};
  }
  apply();
})();
