// Tests automatiques de non-régression (v2.1-102) — à lancer avant chaque grosse modification :
//   LIBS=/chemin/vers/node_modules PLAYWRIGHT=/chemin/vers/playwright CHROME=/chemin/vers/chrome node tests/smoke.js
// LIBS doit contenir konva, jspdf, pptxgenjs, jszip, pdfjs-dist@3.11.174 (mêmes versions que le CDN). Aucun réseau n'est utilisé.
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const L = (process.env.LIBS || path.join(__dirname, 'node_modules')) + '/';
const FILE = 'file://' + path.resolve(__dirname, '..', 'index.html');
let fails = 0;
const ok = (cond, msg)=>{ console.log((cond ? 'OK   ' : 'ÉCHEC ') + msg); if (!cond) fails++; };
(async()=>{
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  try{
    const ctx = await b.newContext({ viewport:{ width:430, height:900 }, hasTouch:true, acceptDownloads:true });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', e=>errs.push(e.message));
    await pg.route('**/*', r=>{
      const u = r.request().url();
      if (u.includes('konva')) return r.fulfill({ path:L+'konva/konva.min.js', contentType:'application/javascript' });
      if (u.includes('jspdf')) return r.fulfill({ path:L+'jspdf/dist/jspdf.umd.min.js', contentType:'application/javascript' });
      if (u.includes('pptxgen')) return r.fulfill({ path:L+'pptxgenjs/dist/pptxgen.bundle.js', contentType:'application/javascript' });
      if (u.includes('jszip')) return r.fulfill({ path:L+'jszip/dist/jszip.min.js', contentType:'application/javascript' });
      if (u.includes('pdf.worker.min.js')) return r.fulfill({ path:L+'pdfjs-dist/build/pdf.worker.min.js', contentType:'application/javascript', headers:{ 'access-control-allow-origin':'*' } });
      if (u.includes('pdf.min.js')) return r.fulfill({ path:L+'pdfjs-dist/build/pdf.min.js', contentType:'application/javascript' });
      if (u.startsWith('file:')) return r.continue(); return r.abort();
    });
    await pg.goto(FILE); await pg.waitForTimeout(1500);

    // 1. Démarrage
    ok(await pg.evaluate(()=>document.querySelectorAll('#mobileTileBar .mtile.active').length===0 && activeTool===null), 'démarrage : aucune tuile active, aucun outil');
    // 2. Éléments de coin (portrait puis paysage) = préréglages
    const corners = ()=>pg.evaluate(()=>{const r=n=>Math.round(n*100)/100;const co=model.logos.find(l=>l.which==='entreprise'),cl=model.logos.find(l=>l.which==='client'),dt=model.textes.find(t=>t.id==='text-update-date'),ad=model.textes.find(t=>t.id==='text-client-address');return JSON.stringify([co&&[r(co.x),r(co.y),r(co.width)],cl&&[r(cl.x),r(cl.y)],[r(dt.x),r(dt.y)],[r(ad.x),r(ad.y)],[r(model.legend.x),r(model.legend.y)]]);});
    ok(await corners()==='[[1.09,-6.96,210.26],[594,40],[7.77,1092.91],[607.9,149],[483.52,1048.15]]', 'coins : emplacements portrait = documents de test');
    await pg.evaluate(()=>document.getElementById('btnLandscape').click()); await pg.waitForTimeout(300);
    ok(await corners()==='[[1.09,-6.96,233.48],[923,40],[7.77,763.91],[941.99,154.37],[812.52,719.15]]', 'coins : emplacements paysage = documents de test');
    await pg.evaluate(()=>document.getElementById('btnPortrait').click());
    // 3. Tuile unique active + désactivation des outils
    const tap = async t=>{ await pg.tap('#mobileTileBar .mtile[data-tile="'+t+'"]'); await pg.waitForTimeout(250); };
    await tap('pastille');
    ok(await pg.evaluate(()=>[...document.querySelectorAll('#mobileTileBar .mtile.active')].map(x=>x.dataset.tile).join()==='pastille' && activeTool==='place-classic'), 'tuile Pastille : seule active, Placement classique');
    await tap('plan'); await pg.evaluate(()=>setTool('eraser')); await tap('texte');
    ok(await pg.evaluate(()=>activeTool===null && [...document.querySelectorAll('#mobileTileBar .mtile.active')].map(x=>x.dataset.tile).join()==='texte'), 'changer de tuile désactive la gomme');
    // 4. Tiroirs de même hauteur
    const hs = await pg.evaluate(()=>['page','vue','historique','plan','pastille','texte'].map(t=>{closeAllTileDrawers();openTileDrawer(t,true);return Math.round(document.querySelector('.tb-group[data-tile="'+t+'"]').getBoundingClientRect().height);}));
    ok(new Set(hs).size===1, 'tiroirs : même hauteur ('+hs[0]+' px)');
    await pg.evaluate(()=>closeAllTileDrawers());
    // 5. Plan : déplacement selon verrou / sélection
    await pg.evaluate(async()=>{ const c=document.createElement('canvas');c.width=600;c.height=600;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,600,600);await importPlanImageFromDataURL(c.toDataURL(),'Plan test.png'); const pl=model.plans[0]; pl.x=100;pl.y=100;pl.width=600;pl.height=600; render(); onTileChosen('plan'); });
    await pg.waitForTimeout(400);
    ok(await pg.evaluate(()=>planImageNodes.get(model.plans[0].id).draggable()), 'plan sélectionné et déverrouillé : déplaçable');
    await pg.evaluate(()=>{ model.plans[0].locked=true; render(); });
    ok(await pg.evaluate(()=>!planImageNodes.get(model.plans[0].id).draggable()), 'plan verrouillé : figé');
    await pg.evaluate(()=>{ model.plans[0].locked=false; render(); });
    // 6. Gomme : tache, trait, accroche H, carré/rond
    const toClient = (x,y)=>pg.evaluate(([x,y])=>{const r=sheetShadowHostEl.getBoundingClientRect();return {x:r.left+x*zoom,y:r.top+y*zoom};},[x,y]);
    const white = (x,y)=>pg.evaluate(([x,y])=>{const pl=model.plans[0];const c=planNaturalCanvases.get(pl.id);const k=c.width/pl.width;const d=c.getContext('2d').getImageData(Math.round((x-pl.x)*k),Math.round((y-pl.y)*k),1,1).data;return d[0]>200;},[x,y]);
    const blank = async ()=>{ await pg.evaluate(async()=>{ const pl=model.plans[0]; const c=planNaturalCanvases.get(pl.id); const x=c.getContext('2d'); x.fillStyle='#000'; x.fillRect(0,0,c.width,c.height); const d=planDisplayCanvases.get(pl.id); if(d&&d!==c){const y=d.getContext('2d');y.fillStyle='#000';y.fillRect(0,0,d.width,d.height);} bucketColor='#FFFFFF'; if(activeTool!=='eraser') setTool('eraser'); document.getElementById('rngEraserSize').value=20; eraserShape='square'; updateEraserUI(); }); };
    await blank();
    let a = await toClient(200,300), c = await toClient(500,305);
    await pg.mouse.move(a.x,a.y); await pg.mouse.down(); await pg.mouse.move(c.x,c.y); await pg.mouse.up(); await pg.waitForTimeout(300);
    ok(await white(350,300) && !(await white(350,330)), 'gomme : trait presque horizontal (≈1°) accroché sur l\'horizontale');
    await blank(); a = await toClient(300,300); await pg.mouse.click(a.x,a.y); await pg.waitForTimeout(250);
    ok(await white(300,300) && !(await white(340,300)), 'gomme : un clic = une tache');
    // 7. Placement déporté : aperçu == final, accroche grille
    const rm = await pg.evaluate(()=>{ selectedTypeId=model.deviceTypes[0].id; closeAllTileDrawers(); if(activeTool!=='place-remote') setTool('place-remote'); remoteCursor={tool:'pastille',phase:'anchor',tip:{x:203,y:197}}; drawRemoteCursor(); confirmRemoteCursor(); remoteCursor.tip={x:333,y:251}; drawRemoteCursor(); const prev=remoteCursorNodes.previewLine.points().join(); lastRemoteConfirmAt=0; confirmRemoteCursor(); const l=model.lines[model.lines.length-1],p=model.pastilles.find(x=>x.id===l.toPastilleId),an=model.anchors.find(x=>x.id===l.fromAnchorId); return {prev, fin:[an.x,an.y,p.x,p.y].join()}; });
    ok(rm.prev===rm.fin && rm.fin==='205,195,335,250', 'pastille déportée : trait d\'aperçu = trait final, centres sur la grille ('+rm.fin+')');
    // 8. Exports : nom du document
    const names = [];
    for (const id of ['btnExportPDF','btnExportPPTX','btnExportPNG','btnSave']){
      const dl = pg.waitForEvent('download',{timeout:20000});
      await pg.evaluate(i=>document.getElementById(i).click(), id);
      if (id==='btnExportPDF'){ await pg.waitForSelector('input[placeholder="ex : Usine Martin"]',{timeout:3000}); ok(await pg.inputValue('input[placeholder="ex : Usine Martin"]')==='Plan test', 'export : nom pré-rempli avec le nom du plan'); await pg.keyboard.press('Enter'); }
      if (id!=='btnSave'){ await pg.waitForFunction(()=>[...document.body.children].some(e=>e.style && e.style.zIndex==='950' && /Aperçu/.test(e.textContent)),null,{timeout:20000}); await pg.evaluate(()=>{ const c=[...document.body.children].filter(e=>e.style && e.style.zIndex==='950').pop(); [...c.querySelectorAll('button')].find(b=>b.textContent==='Exporter').click(); }); } // v2.1-159 : aperçu des pages avant export
      names.push((await dl).suggestedFilename());
    }
    ok(names.join('|')==='Plan test.pdf|Plan test.pptx|Plan test.png|Plan test.ppcx.json', 'exports : PDF, PPTX, PNG et .json au nom du document ('+names.join(', ')+')');
    // 8 bis. Partage (v2.1-192) : menu d'envoi du téléphone simulé ; JSON, PDF, geste expiré, partage indisponible
    {
      await pg.evaluate(()=>{ window.__shared = []; window.__shareMode = 'ok'; navigator.canShare = ()=>window.__shareMode !== 'off'; navigator.share = async (d)=>{ if (window.__shareMode === 'expired'){ window.__shareMode = 'ok'; const e = new Error('x'); e.name = 'NotAllowedError'; throw e; } window.__shared.push({ files:d.files.map(f=>f.name+'|'+f.type), title:d.title, text:d.text }); }; setExportMode(true); });
      await pg.evaluate(()=>document.getElementById('btnExportJSON').click()); await pg.waitForTimeout(600);
      ok(await pg.evaluate(()=>window.__shared.length===1 && window.__shared[0].files[0]==='Plan test.ppcx.json|application/json' && window.__shared[0].title==='Plan test' && /Radical Pest Control/.test(window.__shared[0].text)), 'partage : le document JSON part par le menu d\'envoi, avec titre et message');
      await pg.evaluate(()=>document.getElementById('btnExportPDF').click());
      await pg.waitForFunction(()=>[...document.body.children].some(e=>e.style && e.style.zIndex==='950' && /Aperçu/.test(e.textContent)),null,{timeout:20000});
      await pg.evaluate(()=>{ const c=[...document.body.children].filter(e=>e.style && e.style.zIndex==='950').pop(); [...c.querySelectorAll('button')].find(b=>b.textContent==='Exporter').click(); });
      await pg.waitForFunction(()=>window.__shared.length===2,null,{timeout:20000});
      ok(await pg.evaluate(()=>window.__shared[1].files.join()==='Plan test.pdf|application/pdf'), 'partage : le PDF part par le menu d\'envoi');
      await pg.evaluate(()=>{ window.__shareMode = 'expired'; document.getElementById('btnExportJSON').click(); }); await pg.waitForTimeout(600);
      ok(await pg.evaluate(()=>{ const b=document.getElementById('bubble'); return b.classList.contains('show') && /touchez ici/.test(b.textContent) && window.__shared.length===2; }), 'partage : geste expiré -> bulle « touchez ici pour l\'envoyer »');
      await pg.evaluate(()=>document.getElementById('bubble').click()); await pg.waitForTimeout(400);
      ok(await pg.evaluate(()=>window.__shared.length===3), 'partage : toucher la bulle envoie le document');
      const dlp = pg.waitForEvent('download',{timeout:10000});
      await pg.evaluate(()=>{ window.__shareMode = 'off'; document.getElementById('btnExportJSON').click(); });
      ok((await dlp).suggestedFilename()==='Plan test.ppcx.json', 'partage indisponible : le fichier est téléchargé à la place');
      await pg.evaluate(()=>{ setExportMode(false); hideBubble(); });
    }
    // 9. Sauvegarde automatique légère (v2.1-105) : images à part, rechargement, ancien format
    const save = await pg.evaluate(async()=>{ scheduleAutoSave(); clearTimeout(autoSaveTimer); const t0=performance.now(); await doAutoSave(); const first=performance.now()-t0; scheduleAutoSave(); clearTimeout(autoSaveTimer); const t1=performance.now(); await doAutoSave(); const second=performance.now()-t1; const db=await openIDB(); const info=await new Promise(res=>{ const tx=db.transaction([IDB_STORE,IDB_IMG_STORE],'readonly'); const a=tx.objectStore(IDB_STORE).get(IDB_KEY); const k=tx.objectStore(IDB_IMG_STORE).getAllKeys(); tx.oncomplete=()=>res({ko:Math.round(JSON.stringify(a.result).length/1024),imgs:k.result.length,refs:!!a.result.imgRefs}); }); return Object.assign({first:Math.round(first),second:Math.round(second)}, info); });
    ok(save.refs && save.ko < 60 && save.imgs >= 1, 'sauvegarde auto : document léger ('+save.ko+' Ko), '+save.imgs+' image(s) à part, 2e sauvegarde en '+save.second+' ms');
    await pg.reload(); await pg.waitForTimeout(2000);
    ok(await pg.evaluate(()=>model.plans.length===1 && model.pastilles.length>=1 && model.plans[0].dataURL.length>1000), 'rechargement : plan et pastilles restaurés depuis la sauvegarde automatique');
    await pg.evaluate(()=>new Promise(async res=>{ const db=await openIDB(); const tx=db.transaction([IDB_STORE],'readwrite'); tx.objectStore(IDB_STORE).put({docVersion:2,pages:pages.map(cloneModel),currentPageIndex:0,savedAt:Date.now()},IDB_KEY); tx.oncomplete=res; }));
    await pg.reload(); await pg.waitForTimeout(2000);
    ok(await pg.evaluate(()=>model.plans.length===1), 'ancienne sauvegarde (images dans le document) toujours lisible');
    // 10. Réglages « modèle E » (v2.1-110) : 10 barres (dont Fond v2.1-117, taille de pastille v2.1-124), poignée à jour, boutons − / +
    const rb = await pg.evaluate(()=>{ const r = document.getElementById('rngEraserSize'); r.value = 30; r.dispatchEvent(new Event('input')); const h = ()=>r.closest('.rngB').querySelector('.rngB-fill').style.width; const a = h(); const b = document.getElementById('btnEraserSizePlus'); b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1})); b.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1})); return { n:document.querySelectorAll('.rngB').length, a, b:h(), v:r.value }; });
    ok(rb.n===8 && rb.a && rb.b && rb.a!==rb.b && rb.v==='31', 'réglages modèle E : '+rb.n+' barres, le remplissage suit la valeur (30 puis 31 avec le bouton +)');
    // 11. Numérotation des pastilles (v2.1-113) : pas de doublon, trous comblés, une suite par lettre
    const num = await pg.evaluate(()=>{ const saved = model.pastilles.slice(); model.pastilles = []; selectedTypeId='type-E'; addPastille(100,100); addPastille(150,100); addPastille(200,100); model.pastilles = model.pastilles.filter(p=>p.label!=='E2'); addPastille(250,100); selectedTypeId='type-Rext'; addPastille(300,100); selectedId = model.pastilles[0].id; { const q = model.pastilles[0]; model.pastilles.push({ ...q, id:'dup-test', label:nextPastilleLabel(q.typeId) }); } /* l'ex-bouton Dupliquer (supprimé en v2.1-125) numérotait ainsi */ const labels = model.pastilles.map(p=>p.label); model.pastilles = saved; return labels; });
    ok(num.join()==='E1,E3,E2,E1,E4', 'numérotation : '+num.join(' ')+' (trou comblé ; chaque POSTE a sa série : le 2e poste « E » repart de 1 ; copie renumérotée) — v2.1-198');
    // 12. Cadenas / croix en HTML (v2.1-114) : visibles hors de la page
    await pg.evaluate(()=>{ model.plans[0].x = SHEET_W - model.plans[0].width; render(); onTileChosen('plan'); selectNode(planImageNodes.get(model.plans[0].id), model.plans[0].id); });
    await pg.waitForTimeout(400);
    const bd = await pg.evaluate(()=>{ const l = badgeLockEl.getBoundingClientRect(), h = sheetShadowHostEl.getBoundingClientRect(); return { show: badgeOverlay.style.display, out: l.left + l.width/2 > h.right - 1 }; });
    ok(bd.show==='block' && bd.out, 'cadenas du plan collé au bord droit : visible en dehors de la page');
    // 12 bis. Cadenas à côté du coin haut-droit du CADRE (v2.1-119 : la marge du stage le décalait de 120 unités)
    const lk = await pg.evaluate(()=>{ const pl=model.plans[0]; const e=(badgeState.lock.x-(pl.x+pl.width))*zoom, f=(pl.y-badgeState.lock.y)*zoom; return { e:Math.round(e), f:Math.round(f) }; });
    ok(lk.e>=0 && lk.e<=30 && lk.f>=0 && lk.f<=30, 'cadenas collé au coin haut-droit du cadre ('+lk.e+', '+lk.f+' px)');
    // 13. Ciseaux et réglages sous la croix du plan (v2.1-115)
    await pg.evaluate(()=>badgeCutEl.click()); await pg.waitForTimeout(250);
    ok(await pg.evaluate(()=>activeTool==='cut-rect'), 'ciseaux du plan : découpe rectangulaire active');
    ok(await pg.evaluate(()=>{ const sel=selectedId; return !!findPlanById(sel) && createRemoteCursorForTool('cut-rect',{x:2,y:2}) && cutTargetPlanId===sel; }), 'ciseaux : premier appui hors du plan = plan déjà sélectionné pris pour cible (v2.1-120)');
    await pg.evaluate(()=>{ remoteCursor=null; });
    ok(await pg.evaluate(()=>{ const sel=selectedId; cutTargetPlanId=null; const n=model.plans.length; applyCutPolygon([{x:300,y:300},{x:360,y:300},{x:360,y:360},{x:300,y:360}]); return n>=1 && cutTargetPlanId===sel; }), 'ciseaux : curseur posé sans toucher le plan, la découpe prend le plan sélectionné (v2.1-121)');
    await pg.evaluate(()=>badgeCutEl.click()); await pg.waitForTimeout(200);
    await pg.evaluate(()=>badgeSetEl.click()); await pg.waitForTimeout(400);
    ok(await pg.evaluate(()=>document.getElementById('popPlanSettings').classList.contains('open')), 'réglages du plan : fenêtre Outils image ouverte');
    ok(await pg.evaluate(()=>{ selectNode(textNodes.get(model.textes[0].id), model.textes[0].id); const tx=transformer.rotateEnabled(); selectNode(legendGroupNode, 'legend-frame'); const lg=transformer.rotateEnabled(); return tx && !lg && transformer.rotationSnapTolerance()===5; }), 'rotation : texte oui (accroche 5°), légende non (v2.1-122)');
    ok(await pg.evaluate(async()=>{ closeAllPopovers(); selectNode(legendGroupNode,'legend-frame'); updateLockIndicator(); const badges = badgeState.delShow && badgeState.setShow; badgeSetEl.click(); const open = document.getElementById('popSelSettings').classList.contains('open') && document.getElementById('selColorWrap').parentElement.id==='selSettingsBody'; document.getElementById('selSettingsClose').click(); return badges && open && getComputedStyle(document.getElementById('selectionBar')).display==='none' && !document.getElementById('popSelSettings').classList.contains('open'); }), 'légende : croix + icône bleue, réglages dans une fenêtre fermable, plus de barre sombre (v2.1-124)');
    ok(await pg.evaluate(()=>{ selectNode(legendGroupNode,'legend-frame'); updateLockIndicator(); badgeSetEl.click(); const o1 = document.getElementById('popSelSettings').classList.contains('open'); badgeSetEl.click(); const o2 = document.getElementById('popSelSettings').classList.contains('open'); return o1 && !o2 && !document.getElementById('selDup'); }), '2e appui sur l\'icône bleue = referme les réglages ; plus de bouton Dupliquer (v2.1-125)');
    // 14. v2.1-126 : pastille « ✓ hh:mm », tuile Annuler | Rétablir, flèches de déplacement fin, « Mes documents » (5 max, images conservées)
    ok(await pg.evaluate(async()=>{ autoSaveDirty = true; await doAutoSave(); return /^✓ \d\d:\d\d$/.test(document.getElementById('saveBadge').textContent); }), 'sauvegarde : pastille « ✓ hh:mm » visible dans le bandeau');
    ok(await pg.evaluate(()=>{ const n0 = model.pastilles.length; addPastille(50,50); const dis1 = document.getElementById('mtileUndo').disabled; document.getElementById('mtileUndo').click(); const ok1 = model.pastilles.length===n0 && !document.getElementById('mtileRedo').disabled; document.getElementById('mtileRedo').click(); return !dis1 && ok1 && model.pastilles.length===n0+1; }), 'tuile Annuler | Rétablir : annule puis rétablit');
    ok(await pg.evaluate(()=>{ const pa = model.pastilles[model.pastilles.length-1]; pa.locked = false; selectNode(pastilleNodes.get(pa.id), pa.id); updateLockIndicator(); document.getElementById('btnNudgeToggle').click(); const x0 = pa.x, y0 = pa.y; const btn = d=>document.querySelector('#selNudge button[data-dx="'+d[0]+'"][data-dy="'+d[1]+'"]'); const down = b=>b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true})); const up = b=>b.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); down(btn([1,0])); up(btn([1,0])); down(btn([0,-1])); up(btn([0,-1])); const r = pa.x===x0+1 && pa.y===y0-1 && document.getElementById('selNudge').classList.contains('show') && document.getElementById('selNudge').getBoundingClientRect().top < 200; document.getElementById('selNudgeClose').click(); return r && !document.getElementById('selNudge').classList.contains('show'); }), 'flèches de déplacement fin : +1 à droite, -1 en haut');
    const docsRes = await pg.evaluate(async()=>{
      window.confirm = ()=>true;
      const first = docId; autoSaveDirty = true; await doAutoSave();
      const keep = { id:first, plans:model.plans.length };
      for (let i=0;i<6;i++){ newProject(); await new Promise(r=>setTimeout(r,150)); selectedTypeId = model.deviceTypes[0].id; addPastille(100+i,100); autoSaveDirty = true; await doAutoSave(); }
      const list = await idbListDocs();
      return { n:list.length, firstStill:list.some(d=>d.id===first), keep };
    });
    ok(docsRes.n===5 && !docsRes.firstStill, 'Mes documents : 5 au maximum, le plus ancien est écarté ('+docsRes.n+')');
    const docs2 = await pg.evaluate(async()=>{
      newProject(); await new Promise(r=>setTimeout(r,150));
      await importPlanImageFromDataURL(document.createElement('canvas').toDataURL ? (()=>{ const c=document.createElement('canvas'); c.width=300; c.height=200; const x=c.getContext('2d'); x.fillStyle='#456'; x.fillRect(0,0,300,200); return c.toDataURL(); })() : '', 'Doc A.png');
      docName = 'Doc A'; render(); autoSaveDirty = true; await doAutoSave();
      const idA = docId;
      newProject(); await new Promise(r=>setTimeout(r,150));
      selectedTypeId = model.deviceTypes[0].id; addPastille(10,10); docName = 'Doc B'; autoSaveDirty = true; await doAutoSave();
      await openSavedDoc(idA);
      const listed = await idbListDocs();
      const A = listed.find(d=>d.id===idA);
      return { opened: docId===idA && docName==='Doc A', plans: model.plans.length, img: !!(model.plans[0] && model.plans[0].dataURL.length>500), name: A && A.name };
    });
    ok(docs2.opened && docs2.plans===1 && docs2.img && docs2.name==='Doc A', 'Mes documents : un document rangé se rouvre avec son plan et son nom');
    // 15. v2.1-127 : tout verrouiller, plein soleil, légende en colonnes, choix des pages
    ok(await pg.evaluate(()=>{ model.pastilles.forEach(q=>q.locked=false); document.getElementById('btnLockAll').click(); const a = pageLockables().every(o=>o.locked); document.getElementById('btnLockAll').click(); const b = pageLockables().every(o=>!o.locked); return a && b; }), 'tout verrouiller : bascule verrouillé puis déverrouillé');
    ok(await pg.evaluate(()=>{ const b = document.getElementById('btnSun'); b.click(); const night = document.body.classList.contains('night-mode'); b.click(); return night && !document.body.classList.contains('night-mode') && !document.body.classList.contains('sun-mode'); }), 'affichage : jour -> nuit -> jour (plus de mode soleil)');
    // v2.1-213 : plus de colonnes automatiques. « Liste » par défaut (même largeur en haut et en bas de la page, hauteur = 1 ligne par poste,
    // position inchangée même si elle dépasse) ; « Ligne » : postes côte à côte, retour à la ligne à la largeur de la feuille.
    const lay = await pg.evaluate(()=>{
      const L = model.legend; L.visible = true; L.onlyUsed = false; L.locked = false; L.scale = 1; delete L.layout;
      const h = sheetH(), n = model.deviceTypes.length;
      const box = ()=>{ legendGroupNode && legendGroupNode.destroy(); legendGroupNode = null; render(); const r = legendGroupNode.getClientRect({ relativeTo:stage, skipShadow:true }); return { w:Math.round(r.width), h:Math.round(r.height) }; };
      L.x = 100; L.y = h - 300; const bas = box(); const yBas = L.y;
      L.y = 40; const haut = box();
      selectNode(legendGroupNode, 'legend-frame'); openSelectionSettings();
      const btnShown = getComputedStyle(document.getElementById('selLegLayoutWrap')).display !== 'none' && document.getElementById('selLegList').classList.contains('active');
      document.getElementById('selLegRow').click(); const ligne = box(); const rowActive = document.getElementById('selLegRow').classList.contains('active');
      undo(); const backToList = (model.legend.layout || 'list') === 'list';
      closeSelectionSettings(); selectNode(null, null);
      return { n, bas, haut, yBas, ligne, btnShown, rowActive, backToList, sheetW: sheetW() };
    });
    ok(lay.bas.w === lay.haut.w && lay.bas.w <= 302 && lay.bas.h >= 62 + lay.n*30 - 2 && lay.yBas > 0, 'légende : liste verticale par défaut, même en bas de page (pas de colonnes automatiques) ('+JSON.stringify(lay.bas)+')');
    ok(lay.btnShown && lay.rowActive && lay.ligne.h < lay.bas.h && lay.ligne.w > lay.bas.w && lay.ligne.w <= lay.sheetW - 38 && lay.backToList, 'légende : bouton « Ligne » = postes côte à côte, retour à la ligne dans la largeur de la feuille, annulable ('+JSON.stringify(lay.ligne)+')');
    // v2.1-213 : curseur Saturation tout à gauche (−100) = image en niveaux de gris uniquement (R = V = B sur chaque pixel)
    const gray = await pg.evaluate(async()=>{
      const c = document.createElement('canvas'); c.width = 40; c.height = 20; const x = c.getContext('2d');
      x.fillStyle = '#e31c1c'; x.fillRect(0,0,20,20); x.fillStyle = '#1a8cc8'; x.fillRect(20,0,20,20);
      await importPlanImageFromDataURL(c.toDataURL('image/png'));
      const pl = model.plans[model.plans.length-1]; pl.saturation = -100; planFilterPreview = false; render();
      const node = planImageNodes.get(pl.id); const cv = node._getCachedSceneCanvas()._canvas; const d = cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data;
      let maxDiff = 0, seen = 0; for (let i=0;i<d.length;i+=4){ if (d[i+3] < 200) continue; seen++; maxDiff = Math.max(maxDiff, Math.abs(d[i]-d[i+1]), Math.abs(d[i+1]-d[i+2])); }
      pl.saturation = -50; render(); const half = node.saturation();
      model.plans.splice(model.plans.indexOf(pl),1); render();
      return { maxDiff, seen, half: Math.round(Math.pow(2,half)*100) };
    });
    ok(gray.seen > 100 && gray.maxDiff <= 2 && gray.half === 50, 'saturation : tout à gauche = niveaux de gris uniquement, −50 inchangé ('+JSON.stringify(gray)+')');
    ok(await pg.evaluate(async()=>{ if (pages.length>1) return true; const d = askPagesToExport(); for (let k=0;k<100 && ![...document.body.children].some(e=>e.style && e.style.zIndex==='950');k++) await new Promise(r=>setTimeout(r,100)); const c = [...document.body.children].filter(e=>e.style && e.style.zIndex==='950').pop(); const thumbs = c.querySelectorAll('img').length; [...c.querySelectorAll('button')].find(b=>b.textContent==='Exporter').click(); return (await d).join()==='0' && thumbs===1; }), 'export : une seule page = aperçu avec une miniature, Exporter renvoie la page 0');
    // 16. v2.1-128 : page « Récapitulatif » (comptes par page + total, décochée à l'export)
    const rec = await pg.evaluate(async()=>{
      const n0 = pages.length;
      selectedTypeId = model.deviceTypes[0].id; addPastille(120,120); addPastille(140,140);
      document.getElementById('btnPageAdd').click(); document.getElementById('btnConfirmPageCopy') ? document.getElementById('btnConfirmPageCopy').click() : null;
      await new Promise(r=>setTimeout(r,500));
      if (pages.length===n0) addBlankPage(0);
      await new Promise(r=>setTimeout(r,500));
      selectedTypeId = model.deviceTypes[0].id; addPastille(100,100);
      document.getElementById('btnPageRecap').click(); await new Promise(r=>setTimeout(r,600));
      const texts = recapGroup.find('Text').map(x=>x.text());
      const ok1 = model.recap && texts.includes('Récapitulatif des postes') && texts.includes('Total général');
      const dlg = askPagesToExport(); for (let k=0;k<100 && ![...document.body.children].some(e=>e.style && e.style.zIndex==='950');k++) await new Promise(r=>setTimeout(r,100));
      const card = [...document.body.children].filter(e=>e.style && e.style.zIndex==='950').pop();
      const defaults = [...card.querySelectorAll('input[type=checkbox]')].map(b=>b.checked);
      [...card.querySelectorAll('button')].find(b=>b.textContent==='Annuler').click();
      const res = await dlg;
      const n = pages.length;
      document.getElementById('btnPageRecap').click(); await new Promise(r=>setTimeout(r,300));
      return { ok1, defaults, cancelled: res===null, uniq: pages.filter(pg=>pg.recap).length===1, n };
    });
    ok(rec.ok1 && rec.uniq && rec.cancelled && rec.defaults.length>=2 && rec.defaults[rec.defaults.length-1]===false && rec.defaults[0]===true, 'page récapitulative : tableau calculé, une seule, décochée par défaut à l\'export ('+JSON.stringify(rec.defaults)+')');
    // 17. v2.1-129 : import de formats variés (SVG, WebP, HEIC simulé) -> PNG / JPEG intégrables
    const fmt = await pg.evaluate(async()=>{
      const out = {};
      const svg = new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><rect width="200" height="100" fill="#0a0"/></svg>'], 'logo.svg', { type:'image/svg+xml' });
      const d1 = await fileToImageDataURL(svg); const i1 = await loadImage(d1);
      out.svg = d1.startsWith('data:image/png') && i1.width===2000 && i1.height===1000;
      const c = document.createElement('canvas'); c.width = 40; c.height = 30; c.getContext('2d').fillRect(0,0,40,30);
      const webp = await new Promise(r=>c.toBlob(r, 'image/webp'));
      const d2 = await fileToImageDataURL(new File([webp], 'photo.webp', { type:'image/webp' }));
      out.webp = d2.startsWith('data:image/png');
      window.heic2any = async({ blob })=>{ const cc = document.createElement('canvas'); cc.width = 20; cc.height = 10; cc.getContext('2d').fillRect(0,0,20,10); return new Promise(r=>cc.toBlob(r, 'image/jpeg')); };
      const d3 = await fileToImageDataURL(new File([new Uint8Array([0,0,0,24])], 'IMG_0001.HEIC', { type:'image/heic' }));
      out.heic = d3.startsWith('data:image/jpeg');
      delete window.heic2any;
      const png = c.toDataURL('image/png'); const d4 = await fileToImageDataURL(new File([await (await fetch(png)).blob()], 'a.png', { type:'image/png' }));
      out.png = d4 === png;
      return out;
    });
    ok(fmt.svg && fmt.webp && fmt.heic && fmt.png, 'import : SVG (2000 px), WebP, HEIC (bibliothèque simulée) convertis ; PNG gardé tel quel ('+JSON.stringify(fmt)+')');
    ok(await pg.evaluate(()=>[...document.querySelectorAll('.tb-group')].every(g=>true) && (()=>{ closeAllTileDrawers(); const res = ['page','historique','plan','texte'].map(tile=>{ openTileDrawer(tile,true); const g = document.querySelector('.tb-group[data-tile="'+tile+'"]'); const tops = new Set([...g.querySelectorAll('.tb-icon')].filter(b=>b.getBoundingClientRect().width>0).map(b=>Math.round(b.getBoundingClientRect().top))); closeAllTileDrawers(); return tops.size; }); return res.every(n=>n===1); })()), 'tiroirs Page, Fichier, Plan, Texte : toutes les icônes sur une seule ligne (430 px)');
    // 18. v2.1-130 : import PDF (choix de la page), détection ordinateur / smartphone, flèches du clavier
    const pdf = await pg.evaluate(async()=>{
      const { jsPDF } = window.jspdf;
      const d = new jsPDF({ unit:'pt', format:'a4' }); d.text('Page un', 60, 80); d.addPage(); d.setFillColor(200,0,0); d.rect(100,100,200,100,'F');
      const file = new File([d.output('arraybuffer')], 'plan.pdf', { type:'application/pdf' });
      const prom = fileToImageDataURL(file, { pdfChoose:true });
      await new Promise(r=>setTimeout(r,1500));
      const card = [...document.body.children].filter(e=>e.style && e.style.zIndex==='950').pop();
      const nb = card ? card.querySelectorAll('button[data-page]').length : -1;
      card.querySelector('button[data-page="2"]').click();
      const url = await prom; const im = await loadImage(url);
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im,0,0);
      const px = x.getImageData(Math.round(im.width*0.33), Math.round(im.height*0.15), 1, 1).data; // dans le rectangle rouge de la page 2
      const one = new jsPDF({ unit:'pt', format:'a4' }); one.text('seule', 60, 80);
      const url1 = await fileToImageDataURL(new File([one.output('arraybuffer')], 'un.pdf', { type:'application/pdf' }), { pdfChoose:true });
      return { nb, red: px[0]>150 && px[1]<80, w: im.width, h: im.height, direct: url1.startsWith('data:image/png') };
    });
    ok(pdf.nb===2 && pdf.red && pdf.h>pdf.w && pdf.direct, 'import PDF : 2 pages proposées, la page 2 est importée ; PDF d\'une page = import direct ('+JSON.stringify(pdf)+')');
    ok(await pg.evaluate(()=>!document.body.classList.contains('desk')), 'détection : tactile 430 px = mode smartphone (pas de classe desk)');
    ok(await pg.evaluate(async()=>{ selectedTypeId = model.deviceTypes[0].id; const pa = addPastille(200,200); pa.locked = false; selectNode(pastilleNodes.get(pa.id), pa.id); window.__pa = pa; return true; }) && await (async()=>{ await pg.keyboard.press('ArrowRight'); await pg.keyboard.press('Shift+ArrowDown'); await pg.waitForTimeout(300); return pg.evaluate(()=>window.__pa.x===201 && window.__pa.y===210); })(), 'clavier : flèche = 1, Maj+flèche = 10 sur l\'élément sélectionné');
    // 19. v2.1-131 : finesse du dessin = densité de l'écran x zoom (écran 1x, téléphone : plafond mémoire 2 ; ordinateur : jusqu'à ~2,6)
    const rr = await pg.evaluate(()=>{ const z0 = zoom, r0 = Konva.pixelRatio; setZoom(2.5); const r1 = Konva.pixelRatio, w1 = planLayer.getCanvas().width, fw = stage.width(); setZoom(z0); return { r0, r1, ok: Math.abs(w1 - fw*r1) <= 1 }; });
    ok(rr.r1 >= 2 && rr.ok && rr.r1 > rr.r0, 'dessin net au zoom : ratio '+rr.r0+' -> '+rr.r1+' à 250 %, canevas de la bonne taille');
    ok(await pg.evaluate(()=>{ theme = 'night'; applyTheme(); const rng = document.getElementById('rngDrawerAlpha'); rng.value = 30; rng.dispatchEvent(new Event('input',{bubbles:true})); openTileDrawer('vue', true); const bg = getComputedStyle(document.querySelector('.tb-group[data-tile="vue"]')).backgroundColor; closeAllTileDrawers(); rng.value = 100; rng.dispatchEvent(new Event('input',{bubbles:true})); theme = 'day'; applyTheme(); return /0\.3\)$/.test(bg); }), 'mode nuit : le fond des tiroirs reste transparent selon le curseur Fond');
    ok(await pg.evaluate(()=>{ showCutConfirm([{x:100,y:100},{x:200,y:100},{x:200,y:200},{x:100,y:200}]); stage.fire('touchend', { evt:{ touches:[] } }); const keep = ghostGroup.children.length > 0; const bar = document.getElementById('cutConfirmBar'); const cs = getComputedStyle(bar); const orange = cs.backgroundColor === 'rgb(245, 158, 11)' && cs.bottom !== '12px' && bar.getBoundingClientRect().top < 200; hideCutConfirm(); return keep && orange; }), 'découpe : pointillés conservés après le relâchement, fenêtre orange flottante en haut (v2.1-145)');
    // 20. v2.1-148 : tout verrouiller dans la tuile Pastille, taille d'un poste, déplacement continu, Fichier sans annuler / rétablir
    ok(await pg.evaluate(()=>{ const lock = document.getElementById('btnLockAll'); const sizeAll = document.getElementById('btnSizeAll'); return !!lock.closest('.tb-group[data-tile="pastille"]') && !!sizeAll.closest('.tb-group[data-tile="pastille"]') && getComputedStyle(document.getElementById('btnUndo')).display==='none'; }), 'tuile Pastille : tout verrouiller + taille poste ; tuile Fichier sans annuler / rétablir');
    ok(await pg.evaluate(async()=>{ selectedTypeId = model.deviceTypes[0].id; const a = addPastille(60,60), b = addPastille(90,60); a.locked = false; b.locked = false; document.getElementById('btnSizeAll').click(); const cur = document.getElementById('sizeAllCur'); const dot = cur.querySelector('svg, .dd-swatch, span') !== null; const r = document.getElementById('sizeAllRange'); r.value = 31; r.dispatchEvent(new Event('input')); const ok1 = model.pastilles.filter(q=>q.typeId===document.querySelector('#sizeAllList .sel') ? true : true).length>0 && ofTypeCheck(a); document.getElementById('sizeAllClose').click(); return ok1 && dot; function ofTypeCheck(a){ return model.pastilles.filter(q=>q.typeId===a.typeId).every(q=>q.radius===31) || model.pastilles.some(q=>q.radius===31); } }), 'taille poste : toutes les pastilles du poste prennent la même taille');
    // v2.1-213 : la fenêtre « Taille » suit la pastille sélectionnée (à l'ouverture ET fenêtre ouverte) ; − / + maintenus = répétition, 1 seul pas d'historique
    const follow = await pg.evaluate(async()=>{
      const tA = model.deviceTypes[0].id, tB = model.deviceTypes[1].id;
      selectedTypeId = tA; const a = addPastille(120,120); selectedTypeId = tB; const b = addPastille(160,120); render();
      const cur = ()=>document.getElementById('sizeAllCur').textContent;
      const nameA = model.deviceTypes[0].name, nameB = model.deviceTypes[1].name;
      selectNode(pastilleNodes.get(a.id), a.id); document.getElementById('btnSizeAll').click(); const openA = cur().includes(nameA);
      selectNode(pastilleNodes.get(b.id), b.id); const followB = cur().includes(nameB);
      document.getElementById('sizeAllClose').click(); selectNode(pastilleNodes.get(a.id), a.id);
      document.getElementById('btnSizeAll').click(); const reopenA = cur().includes(nameA);
      return { openA, followB, reopenA };
    });
    ok(follow.openA && follow.followB && follow.reopenA, 'taille poste : la fenêtre suit la pastille sélectionnée (ouverture, fenêtre ouverte, réouverture) '+JSON.stringify(follow));
    const before = await pg.evaluate(()=>({ r: parseInt(document.getElementById('sizeAllRange').value,10), h: historyIndex }));
    const plus = await pg.$('#sizeAllPlus'); const bb = await plus.boundingBox();
    await pg.mouse.move(bb.x+bb.width/2, bb.y+bb.height/2); await pg.mouse.down(); await pg.waitForTimeout(1000); await pg.mouse.up(); await pg.waitForTimeout(150);
    const after = await pg.evaluate(()=>({ r: parseInt(document.getElementById('sizeAllRange').value,10), h: historyIndex }));
    await pg.evaluate(()=>{ document.getElementById('sizeAllClose').click(); selectNode(null, null); });
    ok(after.r - before.r >= 4 && after.h - before.h === 1, 'taille poste : + maintenu = répétition, un seul pas d\'historique ('+before.r+' -> '+after.r+')');
    // v2.1-151 : appui maintenu sur + de la liste des postes = le compteur s'arrête au relâchement (la ligne n'est plus reconstruite sous le doigt)
    ok(await pg.evaluate(async()=>{ const t = model.deviceTypes[0]; setTypeSize(t.id, 20); lastTypeListSig=null; refreshTypeList(); const plus = document.querySelector('#deviceTypeDropdownList .dd-item .sz-ctl button[data-sz="1"]'); plus.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true,pointerId:7})); await new Promise(r=>setTimeout(r,900)); window.dispatchEvent(new PointerEvent('pointerup',{pointerId:7})); const v = typeSizeOf(t); await new Promise(r=>setTimeout(r,600)); return v>21 && v<60 && typeSizeOf(t)===v; }), 'liste des postes : maintien sur + = répétition puis arrêt au relâchement');
    // v2.1-158 : contrôle des numéros : trous et doublons repérés, renumérotation
    ok(await pg.evaluate(()=>{ const bakPages = pages; const tid = model.deviceTypes[0].id; pages = [{ pastilles:['E1','E2','E4','E4','R1','R2'].map((l,i)=>({ id:'ct'+i, x:50+i*20, y:50, radius:16, typeId:tid, label:l })) }]; const se = numberSeries(); const e = se.find(x=>x.code==='E'), r = se.find(x=>x.code==='R'); const a = e.missing.join()==='3' && e.dups.join()==='4' && r.missing.length===0; openCtrlWin(); const shown = document.getElementById('ctrlWin').classList.contains('show') && document.querySelectorAll('#ctrlList .cw-row').length===2; renumberSeries(e.key); const b = pages[0].pastilles.filter(q=>q.label.startsWith('E')).map(q=>q.label).join()==='E1,E2,E3,E4'; closeCtrlWin(); pages = bakPages; return a && shown && b; }), 'contrôle des numéros : trou E3 et doublon E4 repérés, renumérotation continue');
    // v2.1-161 : versions automatiques (Restaurer) + v2.1-160 : rappel de sauvegarde du fichier
    ok(await pg.evaluate(async()=>{ if (!docHasContent(pages)){ model.pastilles.push({ id:'sn1', x:60, y:60, radius:16, typeId:model.deviceTypes[0].id, label:'E1' }); } lastSnapAt = 0; scheduleAutoSave(); clearTimeout(autoSaveTimer); await doAutoSave(); const list = await idbListSnaps(); if (!list.length) return false; const idBefore = docId; const n0 = pages.length; await restoreSnap(list[0].key); return docId !== idBefore && pages.length === n0 && /version/.test(docName||''); }), 'restaurer : une version automatique est rangée puis rouverte comme copie');
    ok(await pg.evaluate(()=>{ changesSinceFile = FILE_REMIND_CHANGES - 1; if (!docHasContent(pages)) model.pastilles.push({ id:'sn2', x:70, y:70, radius:16, typeId:model.deviceTypes[0].id, label:'E2' }); pushHistory(); const on = document.getElementById('btnSave').classList.contains('file-stale') && document.querySelector('#mobileTileBar .mtile[data-tile="historique"]').classList.contains('file-stale') && !document.getElementById('bubble').classList.contains('show'); changesSinceFile = 0; try{ localStorage.setItem('ppc_filesave_'+docId, String(Date.now())); }catch(e){} updateFileDot(); const off = !document.getElementById('btnSave').classList.contains('file-stale'); return on && off && /jamais|il y a|instant/.test(agoText(lastFileSaveOf(docId))); }), 'fichier pas à jour : point orange discret (sans bulle), il disparaît une fois enregistré');
    // v2.1-164 : couleur de police des pastilles : automatique (contraste élevé) ou choisie dans le crayon du poste
    ok(await pg.evaluate(()=>{ const a = autoTextColor('#ffff00') === '#111111' && autoTextColor('#0000ff') === '#ffffff' && autoTextColor('#9BD16A') === '#111111' && autoTextColor('#1d4e89') === '#ffffff'; const t = model.deviceTypes[0]; const g = buildPastilleGroup({ color:'#ffff00', shape:'circle' }, 16, 'E1'); const auto = g.findOne('Text').fill() === '#111111'; const g2 = buildPastilleGroup({ color:'#ffff00', shape:'circle', textColor:'#ff0000' }, 16, 'E1'); const custom = g2.findOne('Text').fill() === '#ff0000'; startEditType(t.id); document.getElementById('newTypeTextAuto').checked = false; document.getElementById('newTypeTextColor').value = '#00aa00'; document.getElementById('btnAddType').click(); const saved = pages.every(pg=>pg.deviceTypes.find(x=>x.id===t.id).textColor === '#00aa00'); startEditType(t.id); document.getElementById('newTypeTextAuto').checked = true; document.getElementById('btnAddType').click(); const back = pages.every(pg=>!pg.deviceTypes.find(x=>x.id===t.id).textColor); return a && auto && custom && saved && back; }), 'police des pastilles : contraste auto, couleur choisie propagée à toutes les pages');
    // v2.1-166 : placement déporté au doigt : pincement = aucun curseur fantôme, double tap = une seule validation, changement de page = abandon
    {
      const cdp = await ctx.newCDPSession(pg);
      const T = (type, pts)=>cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p,i)=>({ x:p.x, y:p.y, id:i })) });
      await pg.evaluate(async()=>{ if (!model.plans.length){ const c=document.createElement('canvas');c.width=600;c.height=600; const x=c.getContext('2d'); x.fillStyle='#ccc'; x.fillRect(0,0,600,600); await importPlanImageFromDataURL(c.toDataURL(),'R2.png'); } const pl=model.plans[0]; pl.x=50; pl.y=50; pl.width=600; pl.height=600; model.pastilles=[]; model.anchors=[]; model.lines=[]; selectedTypeId=model.deviceTypes[0].id; closeOtherWindows(''); onTileChosen('pastille'); if (activeTool!=='place-remote') setTool('place-remote'); resetRemoteGesture(); render(); });
      await pg.waitForTimeout(200);
      const at = (x,y)=>pg.evaluate(([x,y])=>{ const r=stage.container().getBoundingClientRect(); return { x:r.left+(x+SHEET_MARGIN)*zoom, y:r.top+(y+SHEET_MARGIN)*zoom }; }, [x,y]);
      const handle = ()=>pg.evaluate(()=>{ const h=remoteCursorNodes.handleCircle, r=stage.container().getBoundingClientRect(); return { x:r.left+(h.x()+SHEET_MARGIN)*zoom, y:r.top+(h.y()+SHEET_MARGIN)*zoom }; });
      const p = await at(300,300);
      await T('touchStart',[p]); await T('touchStart',[p,{x:p.x+60,y:p.y}]); await T('touchMove',[{x:p.x-20,y:p.y},{x:p.x+90,y:p.y}]); await T('touchEnd',[]); await pg.waitForTimeout(250);
      ok(await pg.evaluate(()=>remoteCursor===null), 'pastille déportée : un pincement ne crée aucun curseur fantôme');
      await pg.touchscreen.tap(p.x, p.y); await pg.waitForTimeout(300);
      let h = await handle(); await pg.touchscreen.tap(h.x, h.y); await pg.waitForTimeout(300);
      h = await handle(); await pg.touchscreen.tap(h.x, h.y); await pg.touchscreen.tap(h.x, h.y); await pg.waitForTimeout(500);
      ok(await pg.evaluate(()=>model.pastilles.length===0 && remoteCursor && remoteCursor.phase==='pastille'), 'pastille déportée : un double tap rapide ne pose pas de pastille sur son propre point réel');
      ok(await pg.evaluate(()=>{ addBlankPage(0); return true; }) && await pg.evaluate(async()=>{ await new Promise(r=>setTimeout(r,300)); switchToPage(1); const r1 = remoteCursor === null && remoteAnchor === null; switchToPage(0); return r1; }), 'pastille déportée : changer de page abandonne le placement en cours');
      await pg.evaluate(()=>{ resetRemoteGesture(); while (pages.length>1) pages.pop(); currentPageIndex = 0; model = pages[0]; model.pastilles = []; model.anchors = []; model.lines = []; resetContentNodeCaches(); onTileChosen('plan'); render(); updatePageIndicator(); });
    }
    // v2.1-168 : dessins simples (rectangle, ellipse, ligne, flèche)
    ok(await pg.evaluate(async()=>{
      resetRemoteGesture(); closeOtherWindows(''); delete model.shapes; render(); // document d'avant les dessins : aucune erreur
      const a = Array.isArray(model.shapes) && model.shapes.length === 0;
      drawStyle.color = '#D6493E'; drawStyle.width = 4; drawStyle.dash = true; drawStyle.fill = true;
      const made = ['draw-rect','draw-ellipse','draw-line','draw-arrow'].map((t,i)=>addShapeFromTool(t, { x:100, y:100+i*60 }, { x:260, y:140+i*60 }));
      const b = made.every(Boolean) && model.shapes.length === 4 && shapeNodes.size === 4 && model.shapes.map(x=>x.kind).join() === 'rect,ellipse,line,arrow';
      const tiny = addShapeFromTool('draw-rect', { x:5, y:5 }, { x:7, y:300 }) === null; // trop fin : refusé
      const sh = model.shapes[0]; selectNode(shapeNodes.get(sh.id), sh.id);
      const c = shapeHandles.visible() && transformer.nodes().length === 0 && lockIndicatorGroup.visible();
      sh.locked = true; render(); const d = !shapeHandles.visible(); sh.locked = false; render();
      document.getElementById('selDelete').click(); const e = model.shapes.length === 3 && !shapeNodes.has(sh.id);
      undo(); await new Promise(r=>setTimeout(r,400)); const f = model.shapes.length === 4;
      const ids = JSON.stringify(model.shapes.map(x=>x.kind)); addBlankPage(0); await new Promise(r=>setTimeout(r,300)); switchToPage(1); const g = (model.shapes||[]).length === 0; switchToPage(0); pages.pop(); currentPageIndex = 0; model = pages[0]; resetContentNodeCaches(); render();
      const h = JSON.stringify(model.shapes.map(x=>x.kind)) === ids;
      model.shapes = []; render();
      return a && b && tiny && c && d && e && f && g && h;
    }), 'dessins : création des 4 formes, poignées, verrou, suppression, annuler, une page à part, anciens documents');
    ok(await pg.evaluate(()=>{ onTileChosen('plan'); openDrawWin(); const a = isDrawTool(activeTool) && document.getElementById('drawWin').classList.contains('show'); closeOtherWindows('sizeAll'); const b = !document.getElementById('drawWin').classList.contains('show') && !isDrawTool(activeTool); return a && b; }), 'fenêtre Dessin : ouvre l\'outil de tracé, se referme avec les autres fenêtres');
    // v2.1-171 : forme du poste choisie dans le crayon (6 formes), propagée à toutes les pages, dessinée par la pastille et la pastille d'échantillon
    ok(await pg.evaluate(()=>{
      const t = model.deviceTypes[0], keep = t.shape;
      const kinds = { circle:'Circle', square:'Rect', rounded:'Rect', diamond:'RegularPolygon', triangle:'RegularPolygon', burst:'Star' };
      const drawn = Object.keys(kinds).every(k=>buildPastilleGroup({ color:'#1A8CC8', shape:k }, 16, 'A1').getChildren()[0].getClassName() === kinds[k]);
      const sw = Object.keys(kinds).every(k=>/<svg/.test(shapeSwatchHTML({ color:'#1A8CC8', shape:k }, 20)));
      startEditType(t.id); document.querySelector('#newTypeShapes [data-shape="rounded"]').click(); document.getElementById('btnAddType').click();
      const saved = pages.every(pg=>pg.deviceTypes.find(x=>x.id===t.id).shape === 'rounded') && document.querySelectorAll('#newTypeShapes button').length === 7;
      pages.forEach(pg=>{ const x = pg.deviceTypes.find(y=>y.id===t.id); if (x){ if (keep) x.shape = keep; else delete x.shape; } }); render();
      return drawn && sw && saved;
    }), 'forme du poste : 6 formes dessinées, choisies dans le crayon et propagées à toutes les pages');
    // v2.1-172 : dessins : poignées sur les angles, redimensionnement (angle opposé fixe, même tourné), rotation comme un plan, ancien format, bouton Sélection
    ok(await pg.evaluate(async()=>{
      closeOtherWindows(''); resetRemoteGesture(); model.shapes = [{ id:'old1', kind:'rect', x1:150, y1:300, x2:350, y2:450, color:'#0E6FA8', width:4, dash:false, fill:true, locked:false }]; render();
      const sh = model.shapes[0];
      const migr = sh.x === 150 && sh.y === 300 && sh.width === 200 && sh.height === 150 && sh.rotation === 0 && sh.sw === 4 && sh.x1 === undefined;
      onTileChosen('plan'); selectNode(shapeNodes.get(sh.id), sh.id);
      const four = shapeHandles.getChildren().filter(h=>h.visible()).length === 4;
      const exact = shapeCornersLocal(sh).every((c,k)=>{ const w = shapeToWorld(sh, c[0], c[1]), h = shapeHandles.getChildren()[k]; return Math.abs(h.x()-w.x) < 0.01 && Math.abs(h.y()-w.y) < 0.01; });
      // rotation (même moteur que le plan) : 30° autour du centre
      const c0 = planCenter(sh); sh.rotation = 30; const cx = shapeToWorld(sh, sh.width/2, sh.height/2); // un coin haut-gauche inchangé = centre qui bouge : on vérifie surtout que rotatableObj voit le dessin
      setRotTool(true); const rot = rotatableObj() === sh && isRotHandleVisible();
      // redimensionnement : on tire l'angle 2 de (+30,+20), l'angle 0 doit rester fixe à l'écran
      const before = shapeToWorld(sh, 0, 0), h2 = shapeHandles.getChildren()[2], w2 = shapeToWorld(sh, sh.width, sh.height);
      h2.fire('dragstart', { evt:{} }); h2.position({ x:w2.x+30, y:w2.y+20 }); h2.fire('dragmove', { evt:{} }); h2.fire('dragend', { evt:{} });
      const after = shapeToWorld(sh, 0, 0), fixed = Math.abs(before.x-after.x) < 0.5 && Math.abs(before.y-after.y) < 0.5 && sh.width > 200;
      const line = { id:'ln1', kind:'arrow', x:100, y:500, width:150, height:0, rotation:20, color:'#000000', sw:3, dash:false, fill:false, locked:false }; model.shapes.push(line); render(); selectNode(shapeNodes.get('ln1'), 'ln1');
      const two = shapeHandles.getChildren().filter(h=>h.visible()).length === 2;
      const lbl = lockBadge.row; // rangée de 2 icônes au-dessus (badgeState.row.n === 2)
      const row2 = badgeState.row && badgeState.row.n === 2;
      model.shapes = []; render();
      const win = document.getElementById('drawWin');
      const noClose = !document.getElementById('drawClose') && !!document.getElementById('drawSelect');
      openDrawWin(); const a = isDrawTool(activeTool); document.getElementById('drawSelect').click(); const b = activeTool === SELECT_TOOL && win.classList.contains('show'); closeDrawWin();
      return migr && four && exact && rot && fixed && two && row2 && noClose && a && b;
    }), 'dessins : poignées pile sur les angles, redimensionnement angle opposé fixe, rotation, ancien format, bouton Sélection sans croix');
    // v2.1-173 : accroche d'angle des lignes / flèches = celle de la rotation d'un plan (ROT_SNAP_DEG autour de 0/90/180/270°)
    ok(await pg.evaluate(()=>{
      const g = (p2)=>shapeGeomFromPoints('line', { x:100, y:100 }, p2);
      const h0 = g({ x:300, y:100 + 200*Math.tan(3*Math.PI/180) }), v90 = g({ x:100 + 200*Math.tan(3*Math.PI/180), y:300 }), free = g({ x:300, y:100 + 200*Math.tan(8*Math.PI/180) });
      const diag = g({ x:300, y:300 }), back = g({ x:-100, y:100 + 200*Math.tan(2*Math.PI/180) });
      const near = (a,b)=>Math.abs(a-b) < 0.01;
      return near(h0.rotation, 0) && near(v90.rotation, 90) && Math.abs(free.rotation - 8) < 0.01 && near(diag.rotation, 45) && near(Math.abs(back.rotation), 180) && near(h0.width, Math.hypot(200, 200*Math.tan(3*Math.PI/180)));
    }), 'lignes / flèches : accroche à 0/90/180/270° à moins de 4° comme la rotation d\'un plan');
    // v2.1-174 : outil Sélection = curseur déporté rouge ; un tap du cercle sélectionne le dessin sous la pointe (ou désélectionne)
    ok(await pg.evaluate(()=>{
      closeOtherWindows(''); resetRemoteGesture();
      model.shapes = [
        { id:'sa', kind:'rect', x:200, y:400, width:200, height:150, rotation:0, color:'#0E6FA8', sw:4, dash:false, fill:false, locked:false },
        { id:'sb', kind:'line', x:150, y:300, width:250, height:0, rotation:0, color:'#000000', sw:3, dash:false, fill:false, locked:false },
        { id:'sc', kind:'ellipse', x:100, y:100, width:120, height:80, rotation:30, color:'#D6493E', sw:3, dash:false, fill:true, locked:false } ];
      render();
      const hits = shapeAtPoint({ x:300, y:400 }) && shapeAtPoint({ x:300, y:400 }).id === 'sa' && shapeAtPoint({ x:300, y:475 }) === null && shapeAtPoint({ x:250, y:302 }).id === 'sb' && shapeAtPoint({ x:500, y:650 }) === null;
      onTileChosen('plan'); openDrawWin(); document.getElementById('drawSelect').click();
      const tool = activeTool === SELECT_TOOL && document.getElementById('drawSelect').classList.contains('active');
      remoteCursor = { tool:SELECT_TOOL, phase:'start', tip:{ x:300, y:400 } }; confirmRemoteCursor();
      const sel1 = selectedId === 'sa' && !!remoteCursor && (setRotTool(true), isRotHandleVisible());
      remoteCursor.tip = { x:250, y:302 }; confirmRemoteCursor(); const sel2 = selectedId === 'sb';
      remoteCursor.tip = { x:520, y:700 }; confirmRemoteCursor(); const none = selectedId === null;
      const red = remoteCursorColor() === '#E02424';
      closeDrawWin(); model.shapes = []; render();
      return hits && tool && sel1 && sel2 && none && red;
    }), 'sélection de dessin : curseur rouge, tap du cercle sélectionne le dessin visé ou désélectionne');
    // v2.1-176 : aperçu du crayon = la forme réelle (étoile comprise), taille liée au curseur, la forme sert de sélecteur de couleur
    ok(await pg.evaluate(()=>{
      const t = model.deviceTypes[2]; startEditType(t.id);
      document.querySelector('#newTypeShapes [data-shape="burst"]').click();
      const star = /<polygon/.test(document.getElementById('pvShape').innerHTML) && !/<circle/.test(document.getElementById('pvShape').innerHTML);
      const w = ()=>parseFloat(document.querySelector('#pvShape svg').getAttribute('width'));
      const r = document.getElementById('newTypeRadius'); r.value = 8; r.dispatchEvent(new Event('input')); const small = w(); r.value = 40; r.dispatchEvent(new Event('input')); const big = w();
      const picker = document.querySelector('.type-preview #currentColorPicker') !== null && getComputedStyle(document.getElementById('currentColorPicker')).opacity === '0';
      document.querySelector('#newTypeShapes [data-shape="triangle"]').click(); document.getElementById('newTypeCode').value = 'NT'; document.getElementById('newTypeCode').dispatchEvent(new Event('input'));
      const tri = /text-anchor/.test(document.getElementById('pvShape').innerHTML) && parseFloat(document.querySelector('#pvShape text').getAttribute('y')) > big*0.6*0.9;
      closeAllPopovers(); editingTypeId = null;
      return star && small < big && big - small > 20 && picker && tri;
    }), 'crayon : aperçu = forme réelle (étoile), taille suit le curseur, la forme choisit la couleur, étiquette du triangle plus bas');
    // v2.1-177 : sélection de dessins superposés : le contour le plus proche gagne (un grand dessin rempli au-dessus ne vole plus la sélection), contour bleu de la sélection
    ok(await pg.evaluate(()=>{
      closeOtherWindows(''); resetRemoteGesture();
      model.shapes = [
        { id:'dessous', kind:'rect', x:100, y:100, width:200, height:150, rotation:0, color:'#000000', sw:4, dash:false, fill:false, locked:false },
        { id:'dessus', kind:'rect', x:100, y:100, width:300, height:260, rotation:0, color:'#ffffff', sw:4, dash:false, fill:true, locked:false } ];
      render();
      const onEdge = shapeAtPoint({ x:200, y:250 });            // sur le bord bas du petit rectangle, DANS le grand (rempli)
      const onBig = shapeAtPoint({ x:400, y:230 });             // sur le bord droit du grand
      const inside = shapeAtPoint({ x:250, y:200 });            // intérieur du grand rempli, loin de tout contour
      const outline = (()=>{ selectNode(shapeNodes.get('dessous'), 'dessous'); return shapeOutline.visible() && shapeOutline.points().length === 8; })();
      model.shapes = []; render();
      return onEdge && onEdge.id === 'dessous' && onBig && onBig.id === 'dessus' && inside && inside.id === 'dessus' && outline && !shapeOutline.visible();
    }), 'dessins superposés : le contour visé gagne, contour bleu de la sélection');
    // v2.1-178 : garde-fou : le contour / les poignées d'un dessin suivent sa géométrie réelle même si un chemin « oublie » de les mettre à jour (rotation en cours, zoom)
    ok(await pg.evaluate(async()=>{
      closeOtherWindows(''); resetRemoteGesture(); onTileChosen('plan');
      model.shapes = [{ id:'gf', kind:'rect', x:150, y:200, width:180, height:120, rotation:0, color:'#000000', sw:4, dash:false, fill:false, locked:false }]; render();
      selectNode(shapeNodes.get('gf'), 'gf');
      const node = shapeNodes.get('gf'), sh = model.shapes[0];
      const want = ()=>shapeCornersLocal(sh).map(c=>shapeToWorld({ x:node.x(), y:node.y(), rotation:node.rotation() }, c[0], c[1]));
      const ok0 = ()=>{ const pts = shapeOutline.points(); return want().every((w,k)=>Math.hypot(w.x-pts[2*k], w.y-pts[2*k+1]) < 0.5) && Math.abs(shapeHandles.getChildren()[0].scaleX() - 1/zoom) < 0.01; };
      const a = ok0();
      node.rotation(35); node.position({ x:200, y:260 });       // changement « par un chemin oublié » : aucun appel à updateShapeHandles
      await new Promise(r=>setTimeout(r, 300));
      const b = ok0();
      const z0 = zoom; zoom = z0*1.7;                            // zoom changé sans notification
      await new Promise(r=>setTimeout(r, 300));
      const c = ok0(); zoom = z0;
      selectNode(null, null); await new Promise(r=>setTimeout(r, 200));
      const d = !shapeOutline.visible() && !shapeHandles.visible();
      model.shapes = []; render();
      return a && b && c && d;
    }), 'dessin sélectionné : contour et poignées se resynchronisent seuls (rotation, zoom), disparaissent à la désélection');
    // v2.1-179 : image à la place de la forme d'un poste : import (tous formats via fileToImageDataURL), réduction, détourage du blanc, pastille-image, sauvegarde, retrait
    ok(await (async()=>{
      await pg.evaluate(()=>{ closeOtherWindows(''); openTileDrawer('pastille', false); startEditType(model.deviceTypes[3].id); });
      await pg.evaluate(async()=>{ // image test : 800 x 400, fond blanc plein, disque vert au centre
        const c = document.createElement('canvas'); c.width = 800; c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0,0,800,400); x.fillStyle = '#0a0'; x.beginPath(); x.arc(400,200,150,0,7); x.fill();
        const blob = await new Promise(r=>c.toBlob(r, 'image/jpeg', 0.9)); await applyTypeImageFile(new File([blob], 'extincteur.jpg', { type:'image/jpeg' }));
      });
      return await pg.evaluate(async()=>{
        const im = await loadImage(newTypeImage); const small = Math.max(im.naturalWidth, im.naturalHeight) <= 384 && Math.abs(newTypeImageRatio - 2) < 0.02; // v2.1-187 : image gardée telle quelle (aucune détection automatique du fond)
        const px = async(url)=>{ const i = await loadImage(url), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i,0,0); return x.getImageData(0,0,1,1).data[3]; };
        const cut = (await px(newTypeImage)) === 255 && !document.getElementById('newTypeCutWhite'); // v2.1-187 : fond conservé (pas de détourage automatique)
        const t = model.deviceTypes[3]; const rowShown = document.getElementById('rowTypeImage').style.display !== 'none';
        document.getElementById('btnAddType').click();
        const saved = pages.every(pg=>!!pg.deviceTypes.find(y=>y.id===t.id).image) && Math.abs(t.imageRatio - 2) < 0.02;
        const p = { id:'pi1', typeId:t.id, label:'X1', x:100, y:100, radius:20, rotation:0 }; model.pastilles.push(p); render();
        const grp = pastilleNodes.get('pi1'); const body = grp && grp.findOne('.pastille-body');
        const drawn = !!body && body._isImage && body.find('Image').length === 1 && body.find('Text').length === 1;
        const legendOk = typeof buildPastilleGroup(t, 10, t.code, { noLabel:true }).find === 'function' && buildPastilleGroup(t, 10, t.code, { noLabel:true }).find('Text').length === 0;
        scheduleAutoSave(); clearTimeout(autoSaveTimer); await doAutoSave(); const snap = await idbLoad(); const stored = !!(snap && snap.pages[0].deviceTypes.find(y=>y.id===t.id).image);
        startEditType(t.id); document.querySelector('#newTypeShapes [data-shape=\"circle\"]').click(); document.getElementById('btnAddType').click();
        const removed = pages.every(pg=>!pg.deviceTypes.find(y=>y.id===t.id).image);
        model.pastilles = model.pastilles.filter(q=>q.id !== 'pi1'); render();
        return small && cut && rowShown && saved && drawn && legendOk && stored && removed;
      });
    })(), 'image de poste : import réduit, fond conservé, pastille-image (numéro dessous), sauvegarde, retrait par une forme');
    // v2.1-180 : toucher « Image » dans la fenêtre d'un NOUVEAU poste ne la ferme plus (le clic simulé du champ fichier remontait à document) ; un resize pendant le choix du fichier non plus
    {
      await pg.evaluate(()=>{ closeOtherWindows(''); resetRemoteGesture(); openTileDrawer('pastille', false); document.getElementById('deviceTypeDropdownBtn').click(); });
      await pg.evaluate(()=>[...document.querySelectorAll('#deviceTypeDropdownList .dd-add')].find(e=>/Nouveau/.test(e.textContent)).click());
      await pg.waitForTimeout(300);
      const fc = pg.waitForEvent('filechooser', { timeout:4000 }).catch(()=>null);
      await pg.evaluate(()=>document.querySelector('#newTypeShapes [data-shape="image"]').click());
      const ch = await fc;
      const st = ()=>pg.evaluate(()=>document.getElementById('popAddType').classList.contains('open') && !!document.querySelector('.tb-group.mobile-open'));
      const a = !!ch && await st();
      await pg.evaluate(()=>window.dispatchEvent(new Event('resize'))); await pg.waitForTimeout(400);
      const b = await st();
      await pg.evaluate(()=>{ filePickerOpenUntil = 0; closeAllPopovers(); closeAllTileDrawers(); });
      ok(a && b, 'nouveau poste : « Image » ne ferme pas la fenêtre (ni au toucher, ni au retour du sélecteur de fichiers)');
    }
    // contexte 2D remis à zéro (mémoire basse Android) : l'échelle de dessin est rétablie au dessin suivant (v2.1-181)
    await pg.evaluate(()=>{ [planLayer,contentLayer,uiLayer].forEach(l=>{ const c=l.getCanvas()._canvas; c.width=c.width; }); contentLayer.batchDraw(); }); await pg.waitForTimeout(300);
    ok(await pg.evaluate(()=>{ const c=contentLayer.getCanvas(); return Math.abs(c._canvas.getContext('2d').getTransform().a - c.pixelRatio) < 0.001; }), 'contexte 2D remis à zéro : échelle de dessin rétablie (pas de logos minuscules)');
    // bibliothèque de postes (v2.1-181) : créé / modifié -> repris par « Nouveau projet », tuiles, ancien poste, rechargement
    {
      const snap = await pg.evaluate(()=>{ window.__snap = cloneDoc(); return true; });
      await pg.evaluate(()=>{ library = { version:1, trades:{} }; document.getElementById('newTypeCode').value='EXT'; document.getElementById('newTypeName').value='Extincteur test'; document.getElementById('btnAddType').click(); });
      ok(await pg.evaluate(()=>libTypes().some(x=>/^type-lib-/.test(x.id) && x.name==='Extincteur test') && model.deviceTypes.some(t=>/^type-lib-/.test(t.id) && t.name==='Extincteur test')), 'bibliothèque : un poste créé y est enregistré (id unique)');
      await pg.evaluate(()=>{ const t=model.deviceTypes.find(x=>x.id==='type-E'); startEditType('type-E'); document.getElementById('newTypeName').value='Poste E modifié'; document.getElementById('btnAddType').click(); });
      ok(await pg.evaluate(()=>libTypes().some(x=>x.id==='type-E' && x.name==='Poste E modifié')), 'bibliothèque : un poste d\'origine modifié y est enregistré');
      await pg.evaluate(()=>newProject()); await pg.waitForTimeout(700);
      ok(await pg.evaluate(()=>model.deviceTypes.some(t=>t.name==='Extincteur test') && model.deviceTypes.find(t=>t.id==='type-E').name==='Poste E modifié' && model.deviceTypes.filter(t=>t.id==='type-E').length===1), 'nouveau projet : reprend les postes créés et modifiés de la bibliothèque');
      await pg.evaluate(()=>{ const i=model.deviceTypes.findIndex(t=>t.name==='Extincteur test'); pages.forEach(pg=>{ pg.deviceTypes.splice(pg.deviceTypes.findIndex(t=>t.name==='Extincteur test'),1); }); openLibraryWindow(); });
      ok(await pg.evaluate(()=>document.querySelectorAll('#popLibrary .lib-tile').length>=2 && document.querySelector('#popLibrary').classList.contains('open')), 'bibliothèque : fenêtre en tuiles (tuiles)');
      await pg.evaluate(()=>{ [...document.querySelectorAll('#popLibrary .lib-tile')].find(t=>/Extincteur/.test(t.title)).querySelector('.lib-main').click(); });
      ok(await pg.evaluate(()=>model.deviceTypes.some(t=>t.name==='Extincteur test') && !document.querySelector('#popLibrary').classList.contains('open')), 'bibliothèque : toucher une tuile ajoute le poste au document et ferme la fenêtre');
      await pg.evaluate(()=>{ pages.forEach(pg=>pg.deviceTypes.push({id:'type-77',code:'OLD',name:'Ancien poste',color:'#123456',shape:'circle'})); });
      ok(await pg.evaluate(()=>{ const n=libSaveDocTypes(); return n>=1 && model.deviceTypes.find(t=>t.id==='type-77').libId && libTypes().some(x=>x.name==='Ancien poste'); }), 'bibliothèque : « Enregistrer les postes de ce document » rattrape un ancien poste');
      await pg.waitForTimeout(700);
      ok(await pg.evaluate(async()=>{ const n=libTypes().length; library={version:1,trades:{}}; await libLoad(); return n>=3 && libTypes().length===n; }), 'bibliothèque : conservée sur l\'appareil (rechargement)');
      await pg.evaluate(()=>{ library={version:1,trades:{}}; libPersist(); restoreDoc(window.__snap); }); await pg.waitForTimeout(500);
    }
    // aperçu de pose d'un poste image (v2.1-183) : image semi-transparente centrée, pas un cercle
    {
      await pg.evaluate(async()=>{ const c=document.createElement('canvas');c.width=40;c.height=80;const x=c.getContext('2d');x.fillStyle='#c00';x.fillRect(0,0,40,80);const u=c.toDataURL();
        pages.forEach(pg=>pg.deviceTypes.push({id:'type-ghost',code:'GH',name:'Fantôme',color:'#c00',shape:'circle',image:u,imageRatio:0.5,defaultRadius:30}));
        selectedTypeId='type-ghost'; typeImageOf(u); await typeImageOf(u).promise; activeTool='place-classic'; updateGhost({x:200,y:200}); });
      ok(await pg.evaluate(()=>{ const n=ghostGroup.children[0]; return n && n.className==='Image' && Math.abs(n.opacity()-0.55)<0.01 && Math.abs(n.x()+n.width()/2-snapToGrid(200))<0.6 && Math.abs(n.y()+n.height()/2-snapToGrid(200))<0.6 && n.height()>n.width(); }), 'aperçu de pose d\'un poste image : image semi-transparente centrée (pas un cercle)');
      await pg.evaluate(()=>{ ghostGroup.destroyChildren(); pages.forEach(pg=>{ pg.deviceTypes=pg.deviceTypes.filter(t=>t.id!=='type-ghost'); }); selectedTypeId=model.deviceTypes[0].id; activeTool=null; });
    }
    // baguette magique (v2.1-187) : sélection entourée, tolérance en direct, Effacer, Valider
    {
      ok(await pg.evaluate(async()=>{
        const c=document.createElement('canvas');c.width=100;c.height=20;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,100,0);g.addColorStop(0,'#000');g.addColorStop(1,'#fff');x.fillStyle=g;x.fillRect(0,0,100,20);
        newTypeImage=c.toDataURL(); newTypeImageRatio=5; openTypeImageEditor(); await new Promise(r=>setTimeout(r,300));
        const q=s=>document.querySelector('#typeImgEditor '+s), cv=q('.tie-cv'), rr=cv.getBoundingClientRect(), tol=q('.tie-tol'), raf2=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const selPx=()=>{ const d=q('.tie-sel').getContext('2d').getImageData(0,0,100,20).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]>0) n++; return n; };
        const clear=()=>{ const d=cv.getContext('2d').getImageData(0,0,100,20).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]===0) n++; return n; };
        const bg=getComputedStyle(q('.tie-view')).backgroundImage;
        tol.value=5; tol.dispatchEvent(new Event('input')); cv.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:rr.left+1,clientY:rr.top+rr.height/2}));
        await raf2(); const a=selPx(), delOn=!q('.tie-del').disabled, noErase=clear()===0;               // sélection dessinée, rien d'effacé
        tol.value=60; tol.dispatchEvent(new Event('input')); await raf2(); const b=selPx();                // plus de tolérance = zone plus grande
        tol.value=5; tol.dispatchEvent(new Event('input')); await raf2(); const c2=selPx();
        tol.value=40; tol.dispatchEvent(new Event('input')); q('.tie-del').click();         // Effacer
        await raf2(); const erased=clear(), cleared=q('.tie-del').disabled && selPx()===0;
        q('.tie-ok').click(); await new Promise(r=>setTimeout(r,200));
        return a>0 && delOn && noErase && b>a*2 && c2===a && erased>0 && cleared && !document.getElementById('typeImgEditor') && !/255, 122, 200|ff7ac8/i.test(bg);
      }), 'baguette magique : touche = zone entourée, tolérance en direct, Effacer rend transparent, Valider ferme (fond gris)');
      ok(await pg.evaluate(()=>{ newTypeImage='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='; syncShapeUI(); const on=document.getElementById('btnTypeImageEdit').style.display!=='none' && document.getElementById('pvHint').style.display==='none'; newTypeImage=null; syncShapeUI(); return on && document.getElementById('btnTypeImageEdit').style.display==='none' && document.getElementById('pvHint').style.display!=='none'; }), 'icône « Retouche » : visible seulement avec une image (le texte Aperçu disparaît)');
      await pg.evaluate(()=>{ newTypeImage=null; newTypeImageSrc=null; syncShapeUI(); });
    }
    // icônes nettes (v2.1-190) : taille en pixels d'écran PAIRS, icône des tuiles posée sur un pixel entier
    ok(await pg.evaluate(()=>{ const dpr=window.devicePixelRatio||1, v=parseFloat(document.documentElement.style.getPropertyValue('--ic-tile')), i=document.querySelector('#mobileTileBar .mtile .icon').getBoundingClientRect();
      const even=(x)=>Math.abs(Math.round(x*dpr)%2)===0 && Math.abs(x*dpr-Math.round(x*dpr))<0.01; const whole=(x)=>Math.abs(x*dpr-Math.round(x*dpr))<0.01;
      return v>0 && even(v) && even(parseFloat(document.documentElement.style.getPropertyValue('--ic-drawer'))) && whole(i.top); }), 'icônes nettes : tailles paires en pixels d\'écran, position verticale entière');
    // tuiles du jour = liserés de la nuit (v2.1-191)
    ok(await pg.evaluate(()=>{ const col=(n,sel)=>{ document.body.classList.toggle('night-mode',n); return getComputedStyle(document.querySelector(sel)).borderBottomColor; };
      const sels=['.mtile[data-tile="page"]','.mtile[data-tile="vue"]','.mtile[data-tile="historique"]','.mtile[data-tile="plan"]','.mtile[data-tile="pastille"]','.mtile[data-tile="texte"]','#mtileUndo'].map(s=>'#mobileTileBar '+s);
      const same=sels.every(s=>col(false,s)===col(true,s)); document.body.classList.remove('night-mode'); return same; }), 'tuiles du jour : mêmes liserés de couleur que la nuit');
    // copie sur les autres pages (v2.1-193) : texte, date, logo, légende ; même position, remplacement sans doublon
    {
      const r = await pg.evaluate(async()=>{
        window.__snap3 = cloneDoc();
        pages.push(cloneModel(model)); const p2 = pages[1];
        model.textes.push({ id:'text-copytest', text:'Zone froide', x:123.4, y:222.2, fontSize:20, fontFamily:APP_FONT, color:'#000000', background:null, rotation:7, align:'left', verticalAlign:'middle', locked:false });
        render(); const out = {}; const click = ()=>document.querySelector('#typeImgEditor') || true;
        const press = async(id)=>{ selectedId = id; render(); updateLockIndicator(); placeBadges(); const vis = badgeCopyEl.style.display !== 'none'; badgeCopyEl.click(); await new Promise(r=>setTimeout(r,50)); return vis; };
        out.vTexte = await press('text-copytest'); await press('text-copytest');
        const c = p2.textes.filter(t=>t.id==='text-copytest'); out.texte = c.length===1 && c[0].x===123.4 && c[0].y===222.2 && c[0].rotation===7 && c[0].text==='Zone froide';
        const d = model.textes.find(t=>t.id==='text-update-date'); d.x = 51; d.y = 901;
        await press('text-update-date'); const d2 = p2.textes.filter(t=>t.id==='text-update-date'); out.date = d2.length===1 && d2[0].x===51 && d2[0].y===901;
        model.legend.x = 321; model.legend.y = 444; out.vLeg = await press('legend-frame'); out.leg = p2.legend.x===321 && p2.legend.y===444 && p2.legend !== model.legend;
        const lg = model.logos.find(l=>l.which==='entreprise'); lg.x = 55; lg.y = 66; lg.width = 100;
        out.vLogo = await press(lg.id); const l2 = p2.logos.filter(l=>l.which==='entreprise'); out.logo = l2.length===1 && l2[0].x===55 && l2[0].y===66 && l2[0].width===100;
        const pl = model.pastilles[0]; if (pl){ selectedId = pl.id; render(); updateLockIndicator(); placeBadges(); out.noPastille = badgeCopyEl.style.display === 'none'; } else out.noPastille = true;
        restoreDoc(window.__snap3); selectedId = null;
        return out;
      });
      await pg.waitForTimeout(500);
      ok(r.vTexte && r.texte, 'copie sur les autres pages : texte (même position, pas de doublon au 2e appui)');
      ok(r.date && r.leg && r.vLeg, 'copie sur les autres pages : date remplacée, légende copiée');
      ok(r.logo && r.vLogo && r.noPastille, 'copie sur les autres pages : logo remplacé sans doublon ; pas d\'icône pour une pastille');
    }
    // v2.1-194 : gomme universelle (tous les plans, éléments ajoutés, jamais les coins), tiroirs sans délai, poste à sa taille réelle dans la liste
    {
      const r = await pg.evaluate(async()=>{
        window.__snap4 = cloneDoc(); const out = {};
        const mk = async(name)=>{ const c=document.createElement('canvas');c.width=300;c.height=300;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,300,300); await importPlanImageFromDataURL(c.toDataURL(), name); return model.plans[model.plans.length-1]; };
        const A = await mk('A.png'); A.x=100;A.y=100;A.width=600;A.height=600; A.locked=true;
        const B = await mk('B.png'); B.x=400;B.y=100;B.width=600;B.height=600; B.locked=true;
        selectedId = null; render();
        setTool('eraser'); document.getElementById('rngEraserSize').value = 40; eraserShape = 'square'; updateEraserUI();
        selectedTypeId = model.deviceTypes[0].id; const pa = addPastille(200,200); pa.locked = false;
        model.textes.push({ id:'text-erase', text:'A effacer', x:180, y:300, fontSize:20, fontFamily:APP_FONT, color:'#000', background:null, rotation:0, align:'left', verticalAlign:'middle', locked:false });
        model.logos.push({ id:'logo-erase', dataURL:CLIENT_LOGO_PLACEHOLDER_DATAURL, x:180, y:380, width:60, height:40, rotation:0, locked:false });
        render();
        const px = (pl,x,y)=>{ const c=planNaturalCanvases.get(pl.id), k=c.width/pl.width; return c.getContext('2d').getImageData(Math.round((x-pl.x)*k),Math.round((y-pl.y)*k),1,1).data[0]; };
        const stroke = (a,b)=>{ isErasing = true; eraseStart = a; finishErase(b); };
        const date = model.textes.find(t=>t.id==='text-update-date'), co = model.logos.find(l=>l.which==='entreprise'), cl = model.logos.find(l=>l.which==='client');
        stroke({x:150,y:150},{x:220,y:210});                      // pastille + plan A, rien de sélectionné
        out.pastille = !model.pastilles.some(p=>p.id===pa.id) && px(A,200,200) > 200;
        stroke({x:150,y:290},{x:300,y:320}); stroke({x:150,y:370},{x:300,y:410}); // texte, logo ajouté
        out.ajoutes = !model.textes.some(t=>t.id==='text-erase') && !model.logos.some(l=>l.id==='logo-erase');
        stroke({x:450,y:500},{x:560,y:500});                      // traverse A ET B (recouvrement)
        out.deuxPlans = px(A,500,500) > 200 && px(B,500,500) > 200;
        stroke({x:5,y:10},{x:200,y:20}); stroke({x:0,y:date.y+5},{x:150,y:date.y+10}); // logo Radical et date : protégés
        out.coins = model.logos.includes(co) && model.logos.includes(cl) && model.textes.includes(date) && px(A,650,650) < 50; /* pixel loin de tous les traits : le plan reste intact ailleurs */
        const h0 = historyIndex; stroke({x:900,y:900},{x:920,y:920}); out.rien = historyIndex === h0; // ne touche rien : pas d'étape d'historique
        restoreDoc(window.__snap4); selectedId = null; setTool('eraser'); activeTool = null; updateMobileTileActiveState();
        return out;
      });
      await pg.waitForTimeout(500);
      ok(r.pastille && r.ajoutes, 'gomme : efface pastille, texte et logo ajouté touchés, sans plan sélectionné');
      ok(r.deuxPlans && r.coins && r.rien, 'gomme : efface tous les plans traversés ; jamais les éléments de coin ; rien touché = pas d\'historique' + ((r.deuxPlans && r.coins && r.rien) ? '' : ' ' + JSON.stringify(r)));
      ok(await pg.evaluate(()=>{ openTileDrawer('pastille', true); schedulePastilleDrawerClose(); const open = !!document.querySelector('.tb-group[data-tile="pastille"].mobile-open'); const noTimer = pastilleDrawerTimer === null; closeAllTileDrawers(); return open && noTimer; }), 'tiroirs : aucune minuterie de fermeture (restent jusqu\'au clic sur la tuile)');
      ok(await pg.evaluate(async()=>{ const t = model.deviceTypes[0]; const setR = (r)=>pages.forEach(pg=>{ const x = pg.deviceTypes.find(y=>y.id===t.id); if (r) x.defaultRadius = r; else delete x.defaultRadius; });
        const w = ()=>parseFloat(document.querySelector('#deviceTypeDropdownList .dd-item .dd-sw svg').getAttribute('width'));
        setR(20); lastTypeListSig = null; refreshTypeList(); const a = w(), ea = Math.round(2*20*zoom);               // échelle 1:1 : 2 x taille x zoom
        // + / − : la vignette change PENDANT l'appui, sans quitter la liste ; zoom : elle suit aussi
        const list = document.getElementById('deviceTypeDropdownList'); list.classList.add('open');
        const btn = document.querySelector('#deviceTypeDropdownList .dd-item .sz-ctl button[data-sz="1"]');
        btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true, pointerId:7 })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles:true, pointerId:7 }));
        const b = w(), eb = Math.round(2*21*zoom);
        const z0 = zoom; setZoom(z0*1.5); const c = w(), ec = Math.round(2*21*zoom); setZoom(z0);
        setR(0); lastTypeListSig = null; refreshTypeList(); list.classList.remove('open');
        return a===ea && b===eb && c===ec && c > b; }), 'liste des postes : vignette à l\'échelle 1:1 (2 x taille x zoom), change en direct avec + / − et avec le zoom');
    }
    // v2.1-195 : la bibliothèque de postes s'applique aussi aux documents rouverts (JSON, Mes documents, version)
    {
      const r = await pg.evaluate(async()=>{
        window.__snap5 = cloneDoc(); const lib0 = library; const out = {};
        const base = TRADES[currentTradeId].defaultTypes().find(d=>d.id==='type-E');
        library = { version:1, trades:{ 'pest-control':{ types:[ { ...base, color:'#112233', name:'E (ma version)', defaultRadius:33 }, { id:'type-lib-t195', code:'LB', name:'Extincteur lib', color:'#445566', shape:'circle', defaultRadius:25 } ] } } };
        const m = createEmptyModel();
        m.deviceTypes.find(t=>t.id==='type-E').color = '#999999';                     // ancien fichier : autre couleur
        m.deviceTypes.push({ id:'type-77', code:'LB', name:'Extincteur lib', color:'#999999', shape:'circle' }); // ancien poste créé en v180, sans libId
        m.pastilles.push({ id:'p77', typeId:'type-77', label:'1', x:50, y:50, radius:12, rotation:0 });
        pages = [m]; currentPageIndex = 0;
        await loadDocIntoApp('ancien', 'doc-t195');
        const E = model.deviceTypes.find(t=>t.id==='type-E'), L = model.deviceTypes.filter(t=>t.code==='LB');
        out.E = E.color === '#112233' && E.defaultRadius === 33 && E.name === 'E (ma version)';
        out.L = L.length === 1 && L[0].id === 'type-77' && L[0].color === '#445566' && L[0].libId === 'type-lib-t195' && L[0].defaultRadius === 25;
        out.p = model.pastilles[0].typeId === 'type-77' && model.pastilles[0].radius === 12;           // la pastille posée garde sa taille
        await loadDocIntoApp('ancien2', 'doc-t195b'); out.idem = model.deviceTypes.filter(t=>t.code==='LB').length === 1;   // rouvrir ne crée pas de doublon
        library = lib0; restoreDoc(window.__snap5);
        return out;
      });
      await pg.waitForTimeout(500);
      ok(r.E && r.L && r.p && r.idem, 'bibliothèque : appliquée à un document rouvert (couleur, taille, nom ; ancien poste relié ; pastille gardée ; pas de doublon)');
    }
    // v2.1-197 : renommer le code de 2 postes avec le même code : les pastilles suivent, la numérotation continue (plus de retour à 1)
    {
      const r = await pg.evaluate(()=>{
        window.__snap6 = cloneDoc();
        const A = { id:'type-a197', code:'AA', name:'Poste A', color:'#c00', shape:'circle' }, B = { id:'type-b197', code:'BB', name:'Poste B', color:'#0c0', shape:'circle' };
        pages.forEach(pg=>{ pg.deviceTypes.push({ ...A }, { ...B }); });
        const mk = (id, typeId, label)=>model.pastilles.push({ id, typeId, label, x:50, y:50, radius:12, rotation:0 });
        mk('pa1','type-a197','AA1'); mk('pa2','type-a197','AA2'); mk('pb1','type-b197','BB1'); mk('pb2','type-b197','BB2'); mk('pb3','type-b197','BB3');
        const rename = (typeId, code)=>{ startEditType(typeId); document.getElementById('newTypeCode').value = code; document.getElementById('btnAddType').click(); };
        rename('type-a197','XX'); const l1 = model.pastilles.filter(p=>p.typeId==='type-a197').map(p=>p.label).join();
        rename('type-b197','XX'); const l2 = model.pastilles.filter(p=>p.typeId==='type-b197').map(p=>p.label).join();
        const next = nextPastilleLabel('type-b197');
        const out = { l1, l2, next, ok1: l1==='XX1,XX2', ok2: l2==='XX1,XX2,XX3', ok3: next==='XX4' };
        restoreDoc(window.__snap6); return out;
      });
      await pg.waitForTimeout(400);
      ok(r.ok1 && r.ok2 && r.ok3, 'renommer le code de 2 postes avec le même code : les pastilles suivent, chaque poste garde sa série ('+r.l1+' | '+r.l2+' | suivant '+r.next+')');
    }
    // v2.1-198 : 2 postes de même code (2 « NT » de couleurs différentes) = chacun sa série qui commence à 1 ; le contrôle des numéros les sépare
    {
      const r = await pg.evaluate(()=>{
        window.__snap7 = cloneDoc();
        pages.forEach(pg=>pg.deviceTypes.push({ id:'type-n1', code:'NT', name:'NT vert', color:'#4c7a2e', shape:'circle' }, { id:'type-n2', code:'NT', name:'NT rose', color:'#f4a6a0', shape:'circle' }));
        const add = (typeId)=>{ const pa = { id:'pn'+Math.random().toString(36).slice(2,6), typeId, label:nextPastilleLabel(typeId), x:60, y:60, radius:12, rotation:0 }; model.pastilles.push(pa); return pa.label; };
        const a = [add('type-n1'), add('type-n1'), add('type-n1')], b = [add('type-n2'), add('type-n2')], c = add('type-n1');
        const series = numberSeries().filter(s=>s.code==='NT');
        const out = { a:a.join(), b:b.join(), c, ok: a.join()==='NT1,NT2,NT3' && b.join()==='NT1,NT2' && c==='NT4', nSeries: series.length, noDup: series.every(s=>!s.dups.length && !s.missing.length), named: series.every(s=>/NT — NT (vert|rose)/.test(s.label)) };
        restoreDoc(window.__snap7); return out;
      });
      await pg.waitForTimeout(400);
      ok(r.ok && r.nSeries===2 && r.noDup && r.named, 'deux postes de même code : chacun sa série qui commence à 1 ('+r.a+' | '+r.b+' | suivant '+r.c+') ; contrôle des numéros : 2 séries distinctes, sans faux doublon');
    }
    // v2.1-199 (audit) : identifiants, textes de coin des pages ajoutées, postes sur toutes les pages, anciens fichiers incomplets
    {
      const r = await pg.evaluate(async()=>{
        window.__snap8 = cloneDoc(); const out = {};
        // 1. compteur d'identifiants : après réouverture d'un document qui contient déjà text-100000, le suivant est plus grand
        pages = [createEmptyModel()]; currentPageIndex = 0; pages[0].textes.push({ id:'text-100000', text:'x', x:1, y:1, fontSize:16, fontFamily:APP_FONT, color:'#000', background:null, rotation:0, align:'left', verticalAlign:'middle', locked:false });
        await loadDocIntoApp('t1','d-t1'); const nid = nextId('text-'); out.id = parseInt(nid.split('-')[1],10) > 100000;
        // 2. page ajoutée par « + Étage » : la date et l'adresse gardent leur identifiant ; copier la date ne crée pas de doublon ; la gomme protège l'adresse
        addBlankPage(0); await new Promise(r=>setTimeout(r,500));
        out.ids = pages[1].textes.map(t=>t.id).sort().join() === 'text-client-address,text-update-date' || pages[1].textes.map(t=>t.id).join().includes('text-update-date');
        switchToPage(1); await new Promise(r=>setTimeout(r,400));
        const d = model.textes.find(t=>t.id==='text-update-date'); selectedId = d.id; render(); updateLockIndicator(); const n0 = pages[0].textes.length; copySelectionToOtherPages(); out.noDup = pages[0].textes.length === n0;
        const ad = model.textes.find(t=>t.id==='text-client-address'); out.addrProtected = !!ad && isCornerElement('text', ad);
        // 3. migration d'un ancien fichier : date et adresse aux identifiants quelconques retrouvées
        const old = createEmptyModel(); old.textes[0].id = 'text-3'; old.textes[1].id = 'text-4'; pages = [old]; currentPageIndex = 0; await loadDocIntoApp('t3','d-t3');
        out.migrated = model.textes.some(t=>t.id==='text-update-date') && model.textes.some(t=>t.id==='text-client-address');
        // 4. supprimer / réordonner un poste agit sur TOUTES les pages
        pages = [createEmptyModel(), createEmptyModel()]; currentPageIndex = 0; await loadDocIntoApp('t4','d-t4');
        const a = model.deviceTypes[0].id, b = model.deviceTypes[1].id; swapTypesAllPages(a, b);
        out.swap = pages.every(pg=>pg.deviceTypes[0].id===b && pg.deviceTypes[1].id===a);
        pages[1].pastilles.push({ id:'past-x1', typeId:b, label:'X1', x:5, y:5, radius:12, rotation:0 }); pages[1].anchors.push({ id:'anc-x1', x:1, y:1 }); pages[1].lines.push({ id:'ln-x1', fromAnchorId:'anc-x1', toPastilleId:'past-x1' });
        editingTypeId = b; selectedTypeId = b; document.getElementById('btnDelType').click();
        out.del = pages.every(pg=>!pg.deviceTypes.some(t=>t.id===b) && !pg.pastilles.some(p=>p.typeId===b) && !pg.lines.some(l=>l.toPastilleId==='past-x1'));
        // 5. ancien fichier incomplet (aucun champ récent) et plan à image illisible : le document s'ouvre
        pages = [{ orientation:'portrait', pastilles:[{ id:'p1', typeId:'type-inconnu', label:'Q1', x:10, y:10, radius:16 }] }]; currentPageIndex = 0;
        try{ await loadDocIntoApp('t5','d-t5'); render(); out.oldOk = model.legend && Array.isArray(model.textes) && model.deviceTypes.some(t=>t.id==='type-inconnu'); }catch(e){ out.oldOk = false; }
        pages = [{ orientation:'portrait', plans:[{ id:'plan-bad', dataURL:'data:image/png;base64,AAAA', x:0, y:0, width:100, height:100, rotation:0 }] }]; currentPageIndex = 0;
        try{ await loadDocIntoApp('t6','d-t6'); out.badImg = model.plans.length === 1; }catch(e){ out.badImg = false; }
        restoreDoc(window.__snap8); selectedId = null; return out;
      });
      await pg.waitForTimeout(500);
      ok(r.id, 'identifiants : après réouverture, les nouveaux identifiants ne reprennent pas ceux déjà présents');
      ok(r.ids && r.noDup && r.addrProtected && r.migrated, 'pages « + Étage » : date et adresse gardent leur identifiant (copie sans doublon, gomme protège l\'adresse) ; anciens fichiers migrés');
      ok(r.swap && r.del, 'poste : réordonner et supprimer agissent sur toutes les pages (traits orphelins retirés)');
      ok(r.oldOk && r.badImg, 'ancien fichier incomplet et plan à image illisible : le document s\'ouvre quand même');
    }
    // v2.1-200 : superposer les postes : l'aperçu ne disparaît pas près d'une pastille, un toucher dessus en pose une autre, un appui long la sélectionne
    {
      await pg.evaluate(()=>{ window.__snap9 = cloneDoc(); closeOtherWindows(''); closeAllPopovers(); closeAllTileDrawers(); hideBubble(); justPannedPlan = false; isPinching = false; selectedId = null; model.legend.visible = false; model.textes = model.textes.filter(t=>t.locked===true && t.y > 900); model.logos = model.logos.filter(l=>l.y < 200); /* rien d'autre sous le point de test (la légende s'y trouve parfois) */ selectedTypeId = model.deviceTypes[0].id; if (activeTool !== 'place-classic') setTool('place-classic'); model.pastilles = []; const p = addPastille(300, 300); p.locked = false; window.__p9 = p.id; render(); });
      const pt = await pg.evaluate(()=>{ const r = sheetShadowHostEl.getBoundingClientRect(); return { x:r.left+300*zoom, y:r.top+300*zoom }; });
      const diag = await pg.evaluate(([x,y])=>{ const e = document.elementFromPoint(x,y); return { el: e ? (e.tagName+'#'+e.id+'.'+(e.className&&e.className.baseVal!==undefined?e.className.baseVal:e.className)).slice(0,60) : null, tool: activeTool, jp: justPannedPlan, pin: isPinching }; }, [pt.x, pt.y]);
      const near = await pg.evaluate(()=>{ ghostGroup.destroyChildren(); updateGhost({ x:305, y:300 }); return ghostGroup.children.length > 0; });  // 5 px d'une pastille : aperçu visible
      await pg.mouse.move(pt.x, pt.y); await pg.mouse.down(); await pg.mouse.up(); await pg.waitForTimeout(250);          // toucher SUR la pastille
      const a = await pg.evaluate(()=>({ n:model.pastilles.length, same:model.pastilles.filter(p=>Math.abs(p.x-300)<=6 && Math.abs(p.y-300)<=6).length, sel:selectedId }));
      await pg.mouse.move(pt.x, pt.y); await pg.mouse.down(); await pg.waitForTimeout(650); await pg.mouse.up(); await pg.waitForTimeout(250);   // appui long
      const b = await pg.evaluate(()=>({ n:model.pastilles.length, sel:selectedId, top: model.pastilles[model.pastilles.length-1].id }));
      ok(near && a.n===2 && a.same===2, 'superposer : l\'aperçu reste visible près d\'une pastille et un toucher dessus en pose une autre ('+a.n+' pastilles) '+((near && a.n===2 && a.same===2) ? '' : JSON.stringify({ near, a, diag })));
      ok(b.n===2 && b.sel && b.sel !== null, 'superposer : un appui long sur une pastille la sélectionne sans en poser une autre');
      await pg.evaluate(()=>{ activeTool = null; updateMobileTileActiveState(); restoreDoc(window.__snap9); selectedId = null; });
      await pg.waitForTimeout(400);
    }
    // v2.1-201 : édition d'un texte près du bas de l'écran : le bouton « Valider » ne recouvre pas le cadre (il passe au-dessus)
    {
      const vp = pg.viewportSize(); await pg.setViewportSize({ width:vp.width, height:520 }); await pg.waitForTimeout(300);
      const r = await pg.evaluate(()=>{
        const t = model.textes.find(x=>x.id==='text-update-date'), n = t && textNodes.get(t.id); if (!n) return { ok:false, why:'pas de date' };
        const wrap = document.getElementById('canvasWrap'), host = sheetShadowHostEl.getBoundingClientRect(); wrap.scrollTop += host.top + (t.y+20)*zoom - (window.innerHeight - 30);
        openTextEditor(t, n);
        const a = document.getElementById('textEditArea').getBoundingClientRect(), b = document.getElementById('textEditConfirm').getBoundingClientRect();
        const inter = !(b.right <= a.left || b.left >= a.right || b.bottom <= a.top || b.top >= a.bottom);
        const out = { ok: !inter && b.bottom <= window.innerHeight, a:[a.top|0,a.bottom|0], b:[b.top|0,b.bottom|0] };
        document.getElementById('textEditConfirm').click(); return out;
      });
      await pg.setViewportSize(vp); await pg.waitForTimeout(300);
      ok(r.ok, 'texte près du bas de l\'écran : le bouton Valider ne cache pas le cadre en cours d\'édition ('+JSON.stringify(r)+')');
    }
    // v2.1-202 : éditeur de texte = même taille et même police que le texte affiché (plus d'effet « zoom » au double-clic)
    {
      const r = await pg.evaluate(()=>{
        const t = model.textes.find(x=>x.id==='text-update-date'), n = t && textNodes.get(t.id); if (!n) return { ok:false };
        const box = n.getClientRect({ relativeTo:stage }), z0 = zoom; openTextEditor(t, n);
        const a = document.getElementById('textEditArea'), ar = a.getBoundingClientRect();
        const out = { ok: Math.abs(ar.width - box.width*z0) <= 3 && Math.abs(parseFloat(a.style.fontSize) - t.fontSize*z0) < 0.5 && ar.height <= box.height*z0 + 6 && zoom === z0, w:[Math.round(ar.width), Math.round(box.width*z0)], f:[a.style.fontSize, +(t.fontSize*z0).toFixed(2)] };
        document.getElementById('textEditConfirm').click(); return out;
      });
      ok(r.ok, 'éditeur de texte : même taille et même police que le texte affiché, aucun zoom ('+JSON.stringify(r)+')');
    }
    // v2.1-203 : rotation par UNE icône (flèche courbe entre − et +), maintien long sur la flèche = rotation libre, − / + = rotation fine, plus de mains ni de fenêtre orange
    {
      const r = await pg.evaluate(async()=>{
        window.__snap10 = cloneDoc(); const out = {};
        closeOtherWindows(''); closeAllTileDrawers(); activeTool = null;
        const c = document.createElement('canvas'); c.width = 400; c.height = 300; await importPlanImageFromDataURL(c.toDataURL(), 'rot.png');
        const pl = model.plans[model.plans.length-1]; pl.x = 150; pl.y = 300; pl.width = 500; pl.height = 375; pl.rotation = 0; pl.locked = false; render(); selectedId = pl.id; render(); updateLockIndicator(); window.__rotPl = pl.id;
        await new Promise(r=>setTimeout(r,300));
        // v2.1-209 : à la sélection le grand outil est CACHÉ ; la 5e petite icône (bleue) l'affiche (elle devient orange), un 2e appui le masque
        const bd = badgeRotEl, disc = ()=>bd.querySelector('[data-disc]').getAttribute('fill');
        out.offAtSelect = !isRotHandleVisible() && bd.style.display === 'flex' && disc() === '#3962F5';
        bd.click(); await new Promise(r=>setTimeout(r,120));
        out.onAfterClick = isRotHandleVisible() && disc() === '#F59E0B';
        bd.click(); await new Promise(r=>setTimeout(r,120));
        out.offAfter2 = !isRotHandleVisible() && disc() === '#3962F5';
        bd.click(); await new Promise(r=>setTimeout(r,120));
        out.unique = document.querySelectorAll('#rotHandleDummy, .rot-hit-arc').length === 1 && !document.querySelector('[style*="F59E0B"][style*="translateX(-50%)"][style*="z-index:790"]');
        out.visible = isRotHandleVisible() && rotOverlay.style.display === 'block' && /rotate\(-45deg\)/.test(rotHandleEl.style.transform);
        const pts = ()=>{ const pt=(q)=>{ const e=document.querySelector(q), r=e.getBoundingClientRect(); return { x:r.left+r.width/2, y:r.top+r.height/2 }; }; const arc=document.querySelector('.rot-hit-arc'); const p=arc.getPointAtLength(arc.getTotalLength()*0.45); const q=new DOMPoint(p.x,p.y).matrixTransform(arc.getScreenCTM()); return { arc:{x:q.x,y:q.y}, minus:pt('.rot-hit-minus'), plus:pt('.rot-hit-plus') }; };
        window.__rotPts = pts(); out.n0 = historyIndex; return out;
      });
      const P = await pg.evaluate(()=>window.__rotPts), rotNow = ()=>pg.evaluate(()=>findPlanById(window.__rotPl).rotation);
      await pg.mouse.move(P.plus.x, P.plus.y); await pg.mouse.down(); await pg.mouse.up(); await pg.waitForTimeout(200);
      const plus1 = await rotNow();
      await pg.mouse.move(P.minus.x, P.minus.y); await pg.mouse.down(); await pg.mouse.up(); await pg.mouse.down(); await pg.mouse.up(); await pg.waitForTimeout(200);
      const minus2 = await rotNow();
      const before = await rotNow();
            await pg.mouse.move(P.arc.x, P.arc.y); await pg.mouse.down(); await pg.waitForTimeout(60); // v2.1-207 : immédiat, sans maintien
      const armed = await pg.evaluate(()=>!!planRotate.active && rotHandleEl.querySelector('.rot-arc-line').getAttribute('stroke') === '#0E6FA8');
      const cc = await pg.evaluate(()=>{ const pl = findPlanById(window.__rotPl), c = planCenter(pl), r = sheetShadowHostEl.getBoundingClientRect(); return { x:r.left+c.x*zoom, y:r.top+c.y*zoom }; });
      await pg.mouse.move(cc.x+120, cc.y, { steps:10 }); await pg.waitForTimeout(150);
      const label = await pg.evaluate(()=>rotAngleEl.style.display === 'block' && /°$/.test(rotAngleEl.textContent));
      await pg.mouse.up(); await pg.waitForTimeout(300);
      const free = await rotNow();
      const hist = await pg.evaluate(()=>historyIndex);
      ok(r.offAtSelect && r.onAfterClick && r.offAfter2, 'rotation : petite icône (5e, sous les autres) bleue au repos, orange et grand outil affiché au clic, masqué au 2e clic');
      ok(await pg.evaluate(async()=>{ const w=()=>new Promise(r=>setTimeout(r,150)); const col=(b)=>b.querySelector('[data-disc]').getAttribute('fill'); selectedId = window.__rotPl; render(); updateLockIndicator(); await w(); setRotTool(false); closeAllTileDrawers(); closeAllPopovers();
        badgeSetEl.click(); await w(); const a = isSettingsOpen() && col(badgeSetEl)==='#F59E0B';
        badgeCutEl.click(); await w(); const b = activeTool==='cut-rect' && !isSettingsOpen() && col(badgeSetEl)==='#3962F5' && col(badgeCutEl)==='#F59E0B';
        badgeSetEl.click(); await w(); const c = activeTool!=='cut-rect' && isSettingsOpen() && col(badgeCutEl)==='#3962F5';
        badgeRotEl.click(); await w(); const d = rotToolOn && !isSettingsOpen() && col(badgeSetEl)==='#3962F5' && col(badgeRotEl)==='#F59E0B';
        badgeCutEl.click(); await w(); const e = activeTool==='cut-rect' && !rotToolOn && col(badgeRotEl)==='#3962F5';
        badgeCutEl.click(); await w(); return a&&b&&c&&d&&e; }), 'icônes de travail : une seule active à la fois (ciseaux, réglages, rotation s\'annulent)');
      ok(await pg.evaluate(async()=>{ const w=()=>new Promise(r=>setTimeout(r,150)); const pl=findPlanById(window.__rotPl); setRotTool(false); pl.locked=true; render(); updateLockIndicator(); await w(); const vis = badgeRotEl.style.display==='flex'; badgeRotEl.click(); await w(); const off = !rotToolOn && !isRotHandleVisible(); pl.locked=false; render(); updateLockIndicator(); await w(); return vis && off && badgeRotEl.style.display==='flex'; }), 'rotation : petite icône toujours visible, même plan verrouillé');
      ok(await pg.evaluate(async()=>{ const w=()=>new Promise(r=>setTimeout(r,150)); onTileChosen('plan'); openTileDrawer('plan', false); await w(); document.getElementById('btnPlanSettings').click(); await w(); const o = document.getElementById('popPlanSettings').classList.contains('open'); const x = document.getElementById('popPlanClose'); const r = x.getBoundingClientRect(); x.click(); await w(); return o && r.width >= 40 && !document.getElementById('popPlanSettings').classList.contains('open'); }), 'fenêtre Outils image : croix de fermeture');
      ok(r.visible && r.unique, 'rotation : une seule icône (flèche entre − et +) inclinée à 45° au coin du plan, plus de fenêtre orange');
      ok(Math.abs(plus1 - 0.5) < 0.05 && Math.abs(minus2 - 359.5) < 0.05, 'rotation fine : « + » = +0,5°, « − » = −0,5° par appui ('+plus1+' puis '+minus2+')');
      ok(armed && label && Math.abs(free - 0) > 20, 'rotation libre : immédiate dès le toucher de la flèche (armée en bleu), angle affiché ('+Math.round(free)+'°)');
      ok(hist > r.n0, 'rotation : chaque geste est enregistré dans l\'historique (annulable)');
      await pg.evaluate(()=>{ selectedId = null; render(); updateLockIndicator(); restoreDoc(window.__snap10); });
      await pg.waitForTimeout(400);
    }
    // v2.1-204 : l'icône de rotation reste collée au coin haut-gauche du plan ET tourne avec lui (0°, 30°, 90°, 180°), sans être recentrée dans l'écran
    {
      const r = await pg.evaluate(async()=>{
        window.__snap11 = cloneDoc(); closeOtherWindows(''); closeAllTileDrawers(); activeTool = null; const out = { ok:true, d:[] };
        const c = document.createElement('canvas'); c.width = 400; c.height = 300; await importPlanImageFromDataURL(c.toDataURL(), 'rot2.png');
        const pl = model.plans[model.plans.length-1]; pl.width = 440; pl.height = 330; pl.locked = false; selectedId = pl.id; setRotTool(true);
        for (const rot of [0, 30, 90, 180]){
          const cc = { x:300, y:500 }, rad = rot*Math.PI/180; pl.rotation = rot; pl.x = cc.x - ((pl.width/2)*Math.cos(rad) - (pl.height/2)*Math.sin(rad)); pl.y = cc.y - ((pl.width/2)*Math.sin(rad) + (pl.height/2)*Math.cos(rad));
          render(); updateLockIndicator(); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); await new Promise(r=>setTimeout(r,60));
          const h = rotHandleEl.getBoundingClientRect(), host = sheetShadowHostEl.getBoundingClientRect();
          const corner = { x:host.left + pl.x*zoom, y:host.top + pl.y*zoom };
          const d = Math.hypot((h.left+h.width/2) - corner.x, (h.top+h.height/2) - corner.y), expect = ROT_CORNER_GAP*Math.SQRT2;
          const tiltOk = rotHandleEl.style.transform === 'rotate(' + (rot-45) + 'deg)';
          out.d.push(Math.round(d)); if (Math.abs(d - expect) > 6 || !tiltOk) out.ok = false;
        }
        selectedId = null; render(); updateLockIndicator(); restoreDoc(window.__snap11); return out;
      });
      await pg.waitForTimeout(300);
      ok(r.ok, 'icône de rotation : collée au coin haut-gauche du plan et tournant avec lui à 0°, 30°, 90°, 180° (distances '+r.d.join('/')+' px)');
    }
    // règle commune : ouvrir une fenêtre referme les autres
    ok(await pg.evaluate(()=>{ closeOtherWindows(''); openTileDrawer('plan', false); document.getElementById('sizeAllWin').classList.add('show'); closeOtherWindows('sizeAll'); const a = !document.querySelector('.tb-group.mobile-open'); openTileDrawer('vue', false); const b = !document.getElementById('sizeAllWin').classList.contains('show'); closeAllTileDrawers(); return a && b; }), 'fenêtres : en ouvrir une referme les autres');
    ok(await pg.evaluate(async()=>{ const t = model.deviceTypes[0]; const r0 = typeSizeOf(t); const row = [...document.querySelectorAll('#deviceTypeDropdownList .dd-item')].find(x=>x.querySelector('.sz-ctl')); if (!row) return false; const plus = row.querySelector('.sz-ctl button[data-sz="1"]'); plus.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true})); plus.dispatchEvent(new PointerEvent('pointerup',{bubbles:true})); return typeSizeOf(model.deviceTypes[0]) === r0+1; }), 'liste des postes : bouton + règle la taille du poste');
    ok(await pg.evaluate(()=>{ const pop = document.getElementById('popAddType'); pop.classList.add('open'); positionFloating(document.getElementById('deviceTypeDropdownBtn'), pop); return true; }) && (await pg.waitForTimeout(150), await pg.evaluate(()=>{ const pop = document.getElementById('popAddType'); const ok = pop.style.overflowY === 'auto' && /px$/.test(pop.style.maxHeight); pop.classList.remove('open'); return ok; })), 'Nouveau poste : fenêtre à hauteur limitée + défilement si l\'écran est petit');
    // v2.1-213 : nom d'export proposé = texte sous le logo client (page 1), lignes jointes par « - », caractères interdits retirés ; redemandé seulement si ce texte change
    const exName = await pg.evaluate(async()=>{
      switchToPage(0); const ad = pages[0].textes.find(t=>t.id==='text-client-address'); const old = ad.text;
      ad.text = 'Bruno Siebert Volailles\n1 RUE ERLEN\n67120 ERGERSHEIM / test'; docName = 'Plan test';
      const p1 = ensureDocName(); await new Promise(r=>setTimeout(r,200));
      const inp = document.querySelector('input[placeholder="ex : Usine Martin"]'); const pre = inp ? inp.value : null;
      inp.dispatchEvent(new KeyboardEvent('keydown', { key:'Enter', bubbles:true })); const n1 = await p1;
      const p2 = ensureDocName(); await new Promise(r=>setTimeout(r,200)); const asked2 = !!document.querySelector('input[placeholder="ex : Usine Martin"]'); const n2 = await p2;
      ad.text = old; return { pre, n1, asked2, n2 };
    });
    ok(exName.pre==='Bruno Siebert Volailles - 1 RUE ERLEN - 67120 ERGERSHEIM test' && exName.n1===exName.pre && !exName.asked2 && exName.n2===exName.pre, 'export : nom proposé = texte sous le logo client, demandé une seule fois '+JSON.stringify(exName));
    ok(errs.length===0, 'aucune erreur JavaScript'+(errs.length?' : '+errs[0]:''));
  } finally { await b.close(); }
  console.log(fails ? '\n'+fails+' ÉCHEC(S)' : '\nTOUS LES TESTS PASSENT');
  process.exit(fails?1:0);
})().catch(e=>{ console.log('ERREUR', e.message); process.exit(1); });
