/** RPI Inventory v2.4 - Google Apps Script web app (serves index.html + server API).
 *  Multi-branch: each branch (warehouse) has its own Google Sheet. The user list lives
 *  in the HOME branch sheet (ACCOUNTS tab) and is shared by all branches.
 *  Transfers between branches are written to the TRANSFERS tab of both sheets:
 *  an OUT row in the sending branch and an IN row (same id) in the receiving branch.
 *  RR lines with Type "Other" are not trading products: their items are listed in each branch's
 *  OTHERS tab (created automatically) and are never added to PRODUCTS.
 *  RR has an optional 11th column "color" (color code, used for Belimo items); it is added to the sheet automatically.
 *  An RR line whose item is not listed can send the item's details with the RR (newp = new trading products,
 *  newo = new Other items), so the item and the RR are saved together.
 *  Deploy: Deploy > New deployment > Web app > Execute as: Me,
 *          Who has access: Anyone within riteproducts.com.ph. See DEPLOY.md. */
var BRANCHES = {
  manila: {name: 'Manila Branch', id: '1l2tvgEsEHUN8--eFF3tT-MncJ2SKct6YZdyHN8cBoLs'},  // INVENTORY SYSTEM - TRADING - MANILA BRANCH
  cebu:   {name: 'Cebu Branch',   id: '1E-cTYqib8mErxa01eDcq8-5SCmn-zs9LyGhcfGZeIYQ'}   // INVENTORY SYSTEM - TRADING - CEBU BRANCH
};
var HOME = 'manila';   // the sheet that holds ACCOUNTS
/** Keep equal to VER in index.html. Pages left open on an older version see a "Reload" banner. */
var APP_VER = '2.4';
function appUrl(){ try { return ScriptApp.getService().getUrl() || ''; } catch (e) { return ''; } }
var W = {products:5, rr:11, dr:10, rs:9, cn:8, pending:10, ad:9, tf:11, others:5, returns:12};
var TX = ['rr','dr','rs','cn','ad'];
var DATA = ['products','rr','dr','rs','cn','pending','ad','tf','others','returns'];
/** TRANSFERS columns: id, no, date, dir (OUT or IN), branch (the other branch), code, qty, by, ts, note, client (optional, per item) */
/** DR columns I and J: status ("VOID" when cancelled) and void_note. A void DR keeps its number but no longer reduces stock. */
/** OTHERS columns: code (item name), by (who first received it), ts. One row per distinct Other item; RR rows with type "Other" point to it by code. */
var OTH_HEAD = ['code','by','ts','brand','unit'];
/** RR columns: the 11th, "color", holds the color code of a line (asked for Belimo items). Older sheets get it added automatically. */
var RR_HEAD = ['id','no','date','supplier','po','type','code','qty','by','ts','color'];
/** RS (reservations / borrowings): the 9th column, "purpose", holds the Purpose of Borrowing. Older sheets get it added automatically. */
var RS_HEAD = ['id','bs','date','client','code','qty','by','ts','purpose'];
/** RETURNS: one row per returned item line. When items are returned, their quantity is taken off the borrowing rows in RS
 *  (so the stock formulas count them as available again) and the return is logged here. */
var RET_HEAD = ['id','rs_id','bs','client','purpose','date','code','qty','ret_date','ret_slip','by','ts'];
var HEAD_FULL = {rr: RR_HEAD, rs: RS_HEAD, others: OTH_HEAD, returns: RET_HEAD};
var TF_HEAD = ['id','no','date','dir','branch','code','qty','by','ts','note','client'];
/** ACCOUNTS columns sent to the page: A-F, I (branches = where the user can SEE stock) and J (edit_branches = where an editor can EDIT / ENCODE).
 *  K (last_seen) is the last time the account was used (updated at most every 10 minutes), so an admin can see which row a person really signs in with.
 *  G-H (old password data) are never read. */
var ACC_COLS = [1,2,3,4,5,6,9,10,11];

/** Company-only access: the visitor's Google account must be @riteproducts.com.ph.
 *  Works with Deploy > Who has access: "Anyone within riteproducts.com.ph". */
var DOMAIN = 'riteproducts.com.ph';
function viewer(){ return String(Session.getActiveUser().getEmail() || '').toLowerCase(); }
function companyOk(){ var e = viewer(); return e.slice(-(DOMAIN.length + 1)) === '@' + DOMAIN; }
function denied(){
  var e = viewer();
  return HtmlService.createHtmlOutput(
    '<div style="font:16px system-ui,sans-serif;max-width:460px;margin:15vh auto;padding:24px;text-align:center">' +
    '<h2>Access restricted</h2><p>RPI Inventory is only for <b>@' + DOMAIN + '</b> accounts.</p>' +
    '<p style="color:#667085">' + (e ? 'You are signed in to Google as ' + e.replace(/[<>&"]/g, '') + '.' : 'You are not signed in with a company Google account.') +
    ' Switch to your company account and reload this page.</p></div>')
    .setTitle('Access restricted')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
/** Finds the page file even if it was named "Index" or "index.html" in the editor. */
function page(){
  var names = ['index', 'Index', 'index.html', 'Index.html', 'INDEX'];
  for (var i = 0; i < names.length; i++) {
    try { return HtmlService.createHtmlOutputFromFile(names[i]); } catch (e) {}
  }
  return HtmlService.createHtmlOutput(
    '<div style="font:16px system-ui,sans-serif;max-width:520px;margin:15vh auto;padding:24px">' +
    '<h2>Setup needed: page file missing</h2>' +
    '<p>In the Apps Script editor, click <b>+</b> next to Files, choose <b>HTML</b>, and name it <b>index</b> ' +
    '(type only <code>index</code>, not <code>index.html</code>). Paste all of index.html into it and save.</p>' +
    '<p>Then go to <b>Deploy &rarr; Manage deployments &rarr; Edit &rarr; Version: New version &rarr; Deploy</b>.</p></div>');
}
function doGet(){
  if (!companyOk()) return denied();
  return page()
    .setTitle('RPI Inventory System')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
/** Called from the page via google.script.run.api({a:..., br:'manila'|'cebu', ...}).
 *  No passwords or tokens: the user is the company Google account Apps Script reports. */
function api(q){
  if (!companyOk()) return {error: 'Access restricted to @' + DOMAIN + ' accounts.'};
  try { return go(q || {}); }
  catch (x) { return {error: String(x && x.message || x)}; }
}

/* ---------- sheets (one spreadsheet per branch) ---------- */
var TABS = {products:['products'], rr:['rr'], dr:['dr'], rs:['reservations','rs'], cn:['consumables','cn'], accounts:['accounts'], pending:['pending aproval','pending approval','pending'], ad:['assembly','assembled / disassembled','assembled-disassembled'], tf:['transfers','transfer'], others:['others'], returns:['returns']};
var _books = {};
function sheetsOf(b){ return _books[b] || (_books[b] = SpreadsheetApp.openById(BRANCHES[b].id).getSheets()); }
function sh(n, b){
  b = n === 'accounts' ? HOME : b;
  if (!BRANCHES[b]) throw 'Unknown branch: ' + b;
  var all = sheetsOf(b), names = TABS[n] || [String(n).toLowerCase()];
  for (var j=0;j<names.length;j++) for (var i=0;i<all.length;i++) if (all[i].getName().toLowerCase()===names[j]) return all[i];
  throw 'Sheet tab not found in ' + BRANCHES[b].name + ': ' + n;
}
function rd(n, b){
  var s = sh(n, b), l = s.getLastRow();
  if (!l) return [];
  if (n === 'accounts'){
    var v = s.getRange(1, 1, l, Math.min(11, s.getMaxColumns())).getDisplayValues();
    return v.map(function(r, i){ var o = ACC_COLS.map(function(c){ return r[c-1] === undefined ? '' : r[c-1]; }); if (i === 0){ o[6] = 'branches'; o[7] = 'edit_branches'; o[8] = 'last_seen'; } return o; });
  }
  var mc = s.getMaxColumns(), c = Math.min(W[n], mc), v2 = s.getRange(1,1,l,c).getDisplayValues();
  v2 = v2.map(function(r){ var o = r.slice(); while (o.length < W[n]) o.push(''); return o; });
  if (HEAD_FULL[n]) for (var j=0;j<W[n];j++) if (!String(v2[0][j]).trim()) v2[0][j] = HEAD_FULL[n][j];   // newer columns not in the sheet yet
  return v2;
}
/** Make sure the sheet has the columns of head and a header name for each (existing header names are never changed). */
function ensureCols_(s, head){
  var mc = s.getMaxColumns(); if (mc < head.length) s.insertColumnsAfter(mc, head.length - mc);
  if (!s.getLastRow()){ s.getRange(1,1,1,head.length).setValues([head]); return; }
  var cur = s.getRange(1,1,1,head.length).getValues()[0], ch = false;
  for (var i=0;i<head.length;i++) if (!String(cur[i]).trim()){ cur[i] = head[i]; ch = true; }
  if (ch) s.getRange(1,1,1,head.length).setValues([cur]);
}
function clean_(v){ return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 120); }
function padRows_(n, rows){ (rows || []).forEach(function(r){ while (r.length < W[n]) r.push(''); }); }
/** RR line items that are not in the trading list yet: add them to PRODUCTS (opening stock 0) in the same request as the RR.
 *  Only codes that this RR actually uses (and that are not Type Other) are accepted. */
function addNewProducts_(b, rows, newp){
  if (!newp || !newp.length) return 0;
  var used = {}, out = [];
  rows.forEach(function(r){ if (!isOther_(r)) used[String(r[6]).trim().toUpperCase()] = 1; });
  newp.slice(0, 50).forEach(function(p){
    var br = clean_(p[0]).toUpperCase(), cd = clean_(p[1]), um = clean_(p[2]) || 'pcs';
    if (br && cd && used[cd.toUpperCase()]) out.push([br, cd, um, 0, 0]);
  });
  if (!out.length) return 0;
  var n = insProducts(sh('products', b), out); dirty('products', b); return n;
}
function ck(n, b){ return 'd_' + (n === 'accounts' ? HOME : b) + '_' + n; }
function rdc(n, b){
  var c = CacheService.getScriptCache(), k = ck(n, b), j = c.get(k);
  if (j) return JSON.parse(j);
  var v = rd(n, b); try { c.put(k, JSON.stringify(v), 300); } catch (e) {}
  return v;
}
function dirty(n, b){ CacheService.getScriptCache().remove(ck(n, b)); }
function cell(v){ return typeof v === 'string' ? (v === '' ? '' : "'" + v) : v; }

/* ---------- users and branch access ---------- */
/** Lower-case and strip spaces, non-breaking spaces and zero-width characters, so an email typed into the sheet with a stray space still matches. */
function norm_(v){ return String(v == null ? '' : v).replace(/[\s\u00a0\u200b-\u200d\ufeff]+/g, '').toLowerCase(); }
function acc(id){
  id = norm_(id);
  if (!id) return null;
  var v = sh('accounts').getDataRange().getValues();
  for (var i=1;i<v.length;i++){ var r=v[i];
    if (norm_(r[0])===id || norm_(r[1])===id)
      return {row:i+1,email:norm_(r[0]),seen:String(r[10]||''),username:String(r[1]),name:String(r[2]),role:String(r[3]),active:String(r[4]).toUpperCase(),branches:String(r[8]||''), edit:String(r[9]||'')}; }
  return null;
}
/** Branch keys a user may open. Admins: all. Others: the ACCOUNTS "branches" column
 *  (e.g. "manila", "cebu", "manila,cebu" or "all"); empty means the HOME branch. */
function userBranches(a){
  var all = Object.keys(BRANCHES);
  if (a.role === 'admin') return all;
  var t = String(a.branches || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (t.indexOf('all') >= 0) return all;
  var list = all.filter(function(k){ return t.indexOf(k) >= 0; });   // always in the same (BRANCHES) order
  return list.length ? list : [HOME];
}
/** Branch keys a user may EDIT / ENCODE in. Admins: all. Editors: the ACCOUNTS "edit_branches" column ("manila", "cebu",
 *  "manila,cebu", "all" or "none"), limited to the branches they can open. Empty = same as their view access (older accounts).
 *  Viewers: none. In a branch where an editor has no edit access, the editor is treated as a viewer. */
function editBranches(a){
  var all = Object.keys(BRANCHES);
  if (a.role === 'admin') return all;
  if (a.role !== 'editor') return [];
  var view = userBranches(a), t = String(a.edit || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (!t.length) return view;
  if (t.indexOf('none') >= 0) return [];
  if (t.indexOf('all') >= 0) return view;
  return view.filter(function(k){ return t.indexOf(k) >= 0; });
}
function canEdit_(a, b){ return editBranches(a).indexOf(b) >= 0; }
/** Canonical, comma-separated branch list for storing in ACCOUNTS ("all" = every branch; allowNone keeps "none"). */
function normB_(v, allowNone){
  var all = Object.keys(BRANCHES), t = String(v || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  if (allowNone && t.indexOf('none') >= 0) return 'none';
  if (t.indexOf('all') >= 0) return all.join(',');
  return all.filter(function(k){ return t.indexOf(k) >= 0; }).join(',');
}
function pickBranch(u, want){
  var list = userBranches(u);
  return list.indexOf(want) >= 0 ? want : list[0];
}
function me(a, b){
  var eff = a.role === 'admin' ? 'admin' : (a.role === 'editor' && canEdit_(a, b)) ? 'editor' : 'viewer';   // role in the branch being used
  var o = {email:a.email, username:a.username, name:a.name, role:eff, realRole:a.role, branch:b,
           branches: userBranches(a).map(function(k){ return {id:k, name:BRANCHES[k].name}; }),
           editBranches: editBranches(a).map(function(k){ return {id:k, name:BRANCHES[k].name}; }),
           all: Object.keys(BRANCHES).map(function(k){ return {id:k, name:BRANCHES[k].name}; }),
           ver: APP_VER, url: appUrl()};
  if (a.role === 'admin' && b) o.sheet = 'https://docs.google.com/spreadsheets/d/' + BRANCHES[b].id + '/edit';
  return o;
}
function bundle(u, b, only){
  var o = {me: me(u, b)};
  (only || DATA.concat('accounts')).forEach(function(n){
    if (n==='accounts' && u.role!=='admin') { o[n]=[]; return; }
    if (n==='pending' && !canEdit_(u, b)) { o[n]=[]; return; }
    try { o[n] = rdc(n, b); } catch (e) { if (n==='ad') o[n]=[]; else if (n==='tf') o[n]=[TF_HEAD]; else if (n==='others') o[n]=[OTH_HEAD]; else if (n==='returns') o[n]=[RET_HEAD]; else throw e; }
  });
  return o;
}
/** First visit by a company account: add it to ACCOUNTS (first account ever = admin, others = viewer, HOME branch). */
function enroll(e){
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var a = acc(e); if (a) return a;
    var local = e.split('@')[0], base = local.replace(/[^a-z0-9._]/g, '').slice(0, 17), n = 1;
    while (base.length < 3) base += '_';
    var un = base; while (acc(un)) un = base + (++n);
    var nm = local.split(/[._-]+/).filter(String).map(function(w){ return w[0].toUpperCase() + w.slice(1); }).join(' ') || local;
    var s = sh('accounts'), first = s.getLastRow() < 2;
    s.getRange(s.getLastRow()+1, 1, 1, 6).setValues([[e, un, nm, first ? 'admin' : 'viewer', 'TRUE', new Date().toISOString().slice(0,10)].map(cell)]);
    dirty('accounts');
    return acc(e);
  } finally { lock.releaseLock(); }
}
/** Writes the account's last_seen (ISO time, UTC) into ACCOUNTS column K, at most once every 10 minutes per account. Never blocks a request. */
function touch_(a){
  try {
    var now = new Date(), last = Date.parse(a.seen) || 0;
    if (now.getTime() - last < 10 * 60 * 1000) return;
    var s = sh('accounts');
    if (s.getMaxColumns() < 11) s.insertColumnsAfter(s.getMaxColumns(), 11 - s.getMaxColumns());
    if (!String(s.getRange(1, 11).getValue()).trim()) s.getRange(1, 11).setValue('last_seen');
    a.seen = now.toISOString();
    s.getRange(a.row, 11).setValue(cell(a.seen));
  } catch (e) {}
}
function need(){
  var e = viewer(), C = CacheService.getScriptCache(), k = 'u_' + e, j = C.get(k), a = j ? JSON.parse(j) : null;
  if (!a){ a = acc(e) || enroll(e); touch_(a); C.put(k, JSON.stringify(a), 120); }
  if (a.active === 'FALSE') throw 'Your account is disabled. Ask an admin to reactivate it.';
  return a;
}
/** ONE-TIME CLEANUP: run this once from the Apps Script editor (select it, click Run)
 *  to erase the old password salts and hashes (columns G and H of the ACCOUNTS tab). */
function wipePasswordHashes(){
  ownerOnly_();
  var s = sh('accounts'), l = s.getLastRow();
  if (l > 1) s.getRange(2, 7, l - 1, 2).clearContent();
  dirty('accounts');
  Logger.log('Cleared password data for ' + Math.max(l - 1, 0) + ' accounts.');
}

/* ---------- data helpers ---------- */
function delId(s, id){ var v = s.getRange(1,1,Math.max(s.getLastRow(),1),1).getValues(); for (var i=v.length-1;i>0;i--) if (String(v[i][0])===id) s.deleteRow(i+1); }
function insProducts(s, rows){
  var last = s.getLastRow(), cur = last>1 ? s.getRange(2,1,last-1,5).getValues() : [], seen = {}, added = 0;
  cur.forEach(function(r){ seen[String(r[1]).toUpperCase()] = 1; });
  rows.forEach(function(r){
    var row = r.map(function(x){ return typeof x==='string' ? x.trim() : x; }), br = String(row[0]).toUpperCase(), key = String(row[1]).toUpperCase();
    if (!br || !key || seen[key]) return;
    seen[key] = 1; added++;
    var idx = -1; for (var i=cur.length-1;i>=0;i--) if (String(cur[i][0]).toUpperCase()===br){ idx=i; break; }
    if (idx<0) cur.push(row); else cur.splice(idx+1,0,row);
  });
  if (added) s.getRange(2,1,cur.length,5).setValues(cur.map(function(r){ return r.map(cell); }));
  return added;
}

/* ---------- OTHER items (RR Type = Other) ----------
 * Items received under Type "Other" are not trading products. They are kept in the OTHERS tab of the
 * branch sheet and are never added to PRODUCTS, so they do not appear in Stock or the STOCKS tab. */
function tabSheet_(key, name, head, b){
  var s = null;
  try { s = sh(key, b); } catch (e) {}
  if (!s){
    s = SpreadsheetApp.openById(BRANCHES[b].id).insertSheet(name);
    delete _books[b];   // the cached sheet list is now out of date
  }
  var fresh = !s.getLastRow();
  ensureCols_(s, head);
  if (fresh){ s.getRange(1, 1, 1, head.length).setFontWeight('bold'); s.setFrozenRows(1); }
  return s;
}
function othersSheet_(b){ return tabSheet_('others', 'OTHERS', OTH_HEAD, b); }
function returnsSheet_(b){ return tabSheet_('returns', 'RETURNS', RET_HEAD, b); }
function isOther_(r){ return String(r[5]).trim().toLowerCase() === 'other'; }
/** For RR rows (columns: id, no, date, supplier, po, type, code, qty, by, ts) whose type is Other:
 *  refuses an item that is in the trading list, writes the spelling of an item already in OTHERS
 *  onto the row, and lists new items in OTHERS (with the brand and unit given in info, if any). Call it BEFORE the RR rows are written or replaced,
 *  so a refusal leaves the data untouched. */
function regOthers_(b, rows, by, info){
  var mine = (rows || []).filter(isOther_);
  if (!mine.length) return;
  var ps = sh('products', b), pl = ps.getLastRow(), have = {};
  (pl > 1 ? ps.getRange(2, 2, pl - 1, 1).getValues() : []).forEach(function(r){ have[String(r[0]).trim().toUpperCase()] = 1; });
  mine.forEach(function(r){
    r[6] = String(r[6] || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!r[6]) throw 'Enter the item name for each Other line.';
    if (have[r[6].toUpperCase()]) throw '"' + r[6] + '" is in the trading list. Set Type to Trading for it.';
  });
  var os = othersSheet_(b), ol = os.getLastRow(), cur = ol > 1 ? os.getRange(2, 1, ol - 1, 1).getValues() : [], canon = {}, add = [], ts = new Date().getTime(), inf = {};
  (info || []).forEach(function(x){ if (x && x.code) inf[clean_(x.code).toUpperCase()] = x; });
  cur.forEach(function(r){ var k = String(r[0]).trim().toUpperCase(); if (k && !canon[k]) canon[k] = String(r[0]).trim(); });
  mine.forEach(function(r){
    var k = r[6].toUpperCase();
    if (canon[k]) r[6] = canon[k];
    else { canon[k] = r[6]; var x = inf[k] || {}; add.push([r[6], by, ts, clean_(x.brand).toUpperCase(), clean_(x.unit)]); }
  });
  if (add.length){ os.getRange(ol + 1, 1, add.length, OTH_HEAD.length).setValues(add.map(function(r){ return r.map(cell); })); dirty('others', b); }
}
/** OPTIONAL: run once from the editor to create the OTHERS tab in every branch sheet now.
 *  (It is also created automatically the first time an Other item is received.) */
function setupOthers(){
  ownerOnly_();
  Object.keys(BRANCHES).forEach(function(k){ othersSheet_(k); Logger.log('OTHERS tab ready in ' + BRANCHES[k].name); });
}

/* ---------- router ---------- */
function go(q){
  var a = q.a, c = CacheService.getScriptCache(), lock = LockService.getScriptLock();
  if (a==='ver') return {ver: APP_VER, url: appUrl()};
  if (a==='warm'){
    var wb = BRANCHES[q.br] ? q.br : HOME;
    DATA.concat('accounts').forEach(function(n){ try { rdc(n, wb); } catch (e) {} });
    return {ok:1};
  }
  var u = need(), adm = u.role==='admin', b = pickBranch(u, q.br), wr = canEdit_(u, b);   // editors can write only in the branches they were given
  if (a==='data'){
    if (q.fresh) DATA.concat('accounts').forEach(function(n){ dirty(n, b); });
    return bundle(u, b, q.only);
  }
  lock.waitLock(20000);
  try {
    if (a==='add'){
      var n=q.s; if (!(W[n] && n!=='ad' && n!=='tf' && n!=='others' && n!=='returns' && wr)) throw (u.role==='editor' ? 'You do not have edit access to ' + BRANCHES[b].name + '.' : 'Viewers cannot change data.');
      var rows=q.rows, added=rows.length;
      padRows_(n, rows);
      if (n==='rs') ensureCols_(sh('rs', b), RS_HEAD);
      if (n==='rr'){
        ensureCols_(sh('rr', b), RR_HEAD);
        regOthers_(b, rows, u.username, q.newo);   // Type Other: items go to OTHERS, never to PRODUCTS
        addNewProducts_(b, rows, q.newp);          // Type Trading: items that were not listed yet join the trading list
      }
      if (n==='pending' && !adm) rows.forEach(function(r){ r[8]='pending'; r[9]=''; });
      var s2=sh(n, b);
      if (n==='products') added=insProducts(s2,rows);
      else if (rows.length) s2.getRange(s2.getLastRow()+1,1,rows.length,W[n]).setValues(rows.map(function(r){return r.map(cell);}));
      dirty(n, b); return {ok:1, n:added};
    }
    if (a==='asm'){
      // Assembled: item +qty (new product is created if needed), components -qty.
      // Disassembled: item -qty, components +qty. Stock is the sum of these ledger rows.
      if (!wr) throw 'Not allowed';
      var ty=q.type, it=q.item||{}, comps=q.comps||[];
      if (ty!=='Assembled' && ty!=='Disassembled') throw 'Bad type';
      var icode=String(it.code||'').trim(), iq=Number(it.qty);
      if (!icode || !(iq>0)) throw 'Enter the item and a quantity above 0.';
      if (!comps.length) throw 'Add at least one component.';
      var ps=sh('products', b), pl=ps.getLastRow(), pv=pl>1 ? ps.getRange(2,1,pl-1,5).getValues() : [], have={};
      pv.forEach(function(r){ have[String(r[1]).toUpperCase()]=1; });
      if (q.mode==='new' && have[icode.toUpperCase()]) throw 'That product code already exists. Use Existing Product.';
      if (q.mode==='existing' && !have[icode.toUpperCase()]) throw 'Product not found. Use New Product to create it.';
      if (!have[icode.toUpperCase()]){
        if (ty!=='Assembled') throw 'The item being disassembled is not in the catalog.';
        if (!String(q.brand||'').trim()) throw 'Brand is required for a new item.';
        insProducts(ps,[[String(q.brand).trim().toUpperCase(), icode, String(q.unit||'pcs').trim()||'pcs', 0, 0]]);
        dirty('products', b); have[icode.toUpperCase()]=1;
      }
      comps.forEach(function(cp){
        var k=String(cp.code).trim().toUpperCase();
        if (!have[k]) throw 'Component not in catalog: '+cp.code;
        if (k===icode.toUpperCase()) throw 'The item cannot be its own component.';
        if (!(Number(cp.qty)>0)) throw 'Bad component quantity.';
      });
      var ts=new Date().getTime(), id='ad_'+ts+'_'+Utilities.getUuid().slice(0,4), no=String(q.no||'').trim(), dt=String(q.date||'').trim();
      var arows=[[id,no,dt,ty,'item',icode,iq,u.username,ts]];
      comps.forEach(function(cp){ arows.push([id,no,dt,ty,'component',String(cp.code).trim(),Number(cp.qty),u.username,ts]); });
      var sa=sh('ad', b); sa.getRange(sa.getLastRow()+1,1,arows.length,9).setValues(arows.map(function(r){return r.map(cell);}));
      dirty('ad', b); return {ok:1, id:id};
    }
    if (a==='xfer'){
      // Transfer stock from the current branch (b) to another branch (q.to).
      // Writes OUT rows to b's TRANSFERS tab and IN rows (same id) to q.to's TRANSFERS tab.
      if (!wr) throw 'You do not have edit access to ' + BRANCHES[b].name + '.';
      if (BRANCHES[String(q.to||'')] && !canEdit_(u, String(q.to))) throw 'You do not have edit access to ' + BRANCHES[String(q.to)].name + ', so you cannot transfer stock into it.';
      var to=String(q.to||''), items=q.items||[], tdt=String(q.date||'').trim();
      if (!BRANCHES[to]) throw 'Choose the branch to transfer to.';
      if (to===b) throw 'Choose a different branch to transfer to.';
      if (!tdt) throw 'Enter a date.';
      if (!items.length) throw 'Add at least one item.';
      var sp=sh('products', b), sl=sp.getLastRow(), src={};
      (sl>1 ? sp.getRange(2,1,sl-1,5).getValues() : []).forEach(function(r){ src[String(r[1]).toUpperCase()]={brand:String(r[0]), code:String(r[1]), unit:String(r[2])}; });
      items.forEach(function(it){
        if (!src[String(it.code||'').trim().toUpperCase()]) throw 'Not in the ' + BRANCHES[b].name + ' catalog: ' + it.code;
        if (!(Number(it.qty)>0)) throw 'Bad quantity for ' + it.code;
      });
      var stf=sh('tf', b), dtf=sh('tf', to);
      // Products the receiving branch does not carry yet are added to its catalog with 0 opening stock.
      var newp=items.map(function(it){ var p=src[String(it.code).trim().toUpperCase()]; return [p.brand, p.code, p.unit, 0, 0]; });
      if (insProducts(sh('products', to), newp)) dirty('products', to);
      var tts=new Date().getTime(), tid='tf_'+tts+'_'+Utilities.getUuid().slice(0,4), tno=String(q.no||'').trim(), note=String(q.note||'').trim();
      var outR=[], inR=[];
      items.forEach(function(it){
        var code=src[String(it.code).trim().toUpperCase()].code, qty=Number(it.qty), cli=String(it.client||'').trim().slice(0,120);
        outR.push([tid,tno,tdt,'OUT',BRANCHES[to].name,code,qty,u.username,tts,note,cli]);
        inR.push([tid,tno,tdt,'IN',BRANCHES[b].name,code,qty,u.username,tts,note,cli]);
      });
      stf.getRange(stf.getLastRow()+1,1,outR.length,W.tf).setValues(outR.map(function(r){return r.map(cell);}));
      dtf.getRange(dtf.getLastRow()+1,1,inR.length,W.tf).setValues(inR.map(function(r){return r.map(cell);}));
      dirty('tf', b); dirty('tf', to);
      return {ok:1, id:tid};
    }
    if (a==='xdel'){
      // Admins only: removes a transfer from every branch's TRANSFERS tab, so both sides stay matched.
      if (!adm) throw 'Admins only';
      var xid=String(q.id||'');
      if (!/^tf_/.test(xid)) throw 'Bad transfer id';
      Object.keys(BRANCHES).forEach(function(k){ try { delId(sh('tf', k), xid); dirty('tf', k); } catch (e) {} });
      return {ok:1};
    }
    if (a==='updp'){
      if (!adm) throw 'Admins only';
      var pp=sh('products', b), pl2=pp.getLastRow(), codes=pl2>1 ? pp.getRange(2,2,pl2-1,1).getValues() : [], target=String(q.code).toUpperCase(), prow=-1;
      for (var pi=0;pi<codes.length;pi++) if (String(codes[pi][0]).toUpperCase()===target){ prow=pi+2; break; }
      if (prow<0) throw 'Product not found: '+q.code;
      var pv2=q.v.map(cell), pc=q.c||1; if (pc+pv2.length-1>5) throw 'Not allowed';
      pp.getRange(prow,pc,1,pv2.length).setValues([pv2]); dirty('products', b); return {ok:1};
    }
    if (a==='access'){
      // Admins only. Sets, in one step, where a user can SEE stock (view) and where an editor can EDIT / ENCODE (edit).
      if (!adm) throw 'Admins only';
      var as2=sh('accounts'), arow=Number(q.r); if (!(arow>1 && arow<=as2.getLastRow())) throw 'Bad row';
      var view=normB_(q.view); if (!view) throw 'Choose at least one branch the user can see.';
      var edit=normB_(q.edit, true), vk=view.split(',');
      if (!String(q.edit == null ? '' : q.edit).trim()) edit = '';   // blank = same as the view access (the default for older accounts and for viewers)
      else edit = edit==='none' ? 'none' : edit.split(',').filter(function(k){ return k && vk.indexOf(k)>=0; }).join(',') || 'none';   // cannot edit where they cannot see
      if (as2.getMaxColumns()<10) as2.insertColumnsAfter(as2.getMaxColumns(), 10-as2.getMaxColumns());
      if (!String(as2.getRange(1,10).getValue()).trim()) as2.getRange(1,10).setValue('edit_branches');
      as2.getRange(arow, 9).setValue(cell(view)); as2.getRange(arow, 10).setValue(cell(edit));
      c.remove('u_' + String(as2.getRange(arow,1).getValue()).toLowerCase());
      dirty('accounts'); return {ok:1, view:view, edit:edit};
    }
    if (a==='upd'){
      if (!adm) throw 'Admins only';
      var n2=q.s;
      if (n2==='accounts'){
        // Page columns: 4 = role, 5 = active, 7 = branches (sheet column I).
        if (q.v.length!==1 || [4,5,7].indexOf(q.c)<0) throw 'Not allowed';
        var val=String(q.v[0]);
        if (q.c===4 && ['admin','editor','viewer'].indexOf(val)<0) throw 'Bad role';
        if (q.c===5) val = /^true$/i.test(val) ? 'TRUE' : 'FALSE';
        if (q.c===7) val = normB_(val) || HOME;
        var as=sh('accounts'), row=Number(q.r); if (!(row>1 && row<=as.getLastRow())) throw 'Bad row';
        as.getRange(row, ACC_COLS[q.c-1]).setValue(cell(val));
        c.remove('u_' + String(as.getRange(row,1).getValue()).toLowerCase());
        dirty('accounts'); return {ok:1};
      }
      if (!W[n2] || n2==='tf' || n2==='others' || n2==='returns') throw 'Bad sheet';
      var v=q.v.map(cell); if (q.c+v.length-1>W[n2]) throw 'Not allowed';
      sh(n2, b).getRange(q.r,q.c,1,v.length).setValues([v]); dirty(n2, b); return {ok:1};
    }
    if (a==='void'){
      // Admins only (editors go through Approvals): mark every row of a DR as VOID.
      if (!adm) throw 'Admins only';
      if (q.s!=='dr') throw 'Only DRs can be voided.';
      var vs=sh('dr', b), vl=vs.getLastRow(), vids=vl>1 ? vs.getRange(2,1,vl-1,1).getValues() : [], vid=String(q.id), hit=0;
      var vnote='Voided by '+u.username+' on '+Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd')+(q.reason ? ': '+String(q.reason).trim() : '');
      for (var vi=0;vi<vids.length;vi++) if (String(vids[vi][0])===vid){ vs.getRange(vi+2,9,1,2).setValues([['VOID', cell(vnote)]]); hit++; }
      if (!hit) throw 'DR not found. It may have been deleted.';
      dirty('dr', b); return {ok:1, n:hit};
    }
    if (a==='del' || a==='rep'){
      if (!adm) throw 'Admins only';
      if (TX.indexOf(q.s)<0) throw 'Bad sheet';
      if (a==='del' && q.s==='dr') throw 'DRs cannot be deleted. Void the DR instead.';
      var s3=sh(q.s, b);
      if (a==='rep') padRows_(q.s, q.rows);
      if (a==='rep' && q.s==='rs') ensureCols_(s3, RS_HEAD);
      if (a==='rep' && q.s==='rr'){   // before delId, so a refusal keeps the original RR
        ensureCols_(s3, RR_HEAD);
        regOthers_(b, q.rows, u.username, q.newo);
        addNewProducts_(b, q.rows, q.newp);
      }
      if (a==='rep' && q.s==='dr'){ var dv=s3.getRange(1,1,Math.max(s3.getLastRow(),1),9).getValues(); for (var di=1;di<dv.length;di++) if (String(dv[di][0])===String(q.id) && String(dv[di][8]).toUpperCase()==='VOID') throw 'This DR is void and cannot be edited.'; }
      delId(s3,String(q.id));
      if (a==='rep'){ var rr=q.rows.map(function(r){return r.map(cell);}); s3.getRange(s3.getLastRow()+1,1,rr.length,W[q.s]).setValues(rr); }
      dirty(q.s, b); return {ok:1};
    }
    if (a==='ret'){
      // Admins only (editors go through Approvals). Returns borrowed items to stock: the returned quantities are taken off the
      // borrowing rows in RS (a line returned in full is removed) and every returned line is logged in the RETURNS tab.
      if (!adm) throw 'Admins only';
      var rid=String(q.id||''), rdt=clean_(q.date), rsl=clean_(q.slip), ritems=q.items||[];
      if (!rid) throw 'Bad record';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rdt)) throw 'Enter the date of return.';
      if (!rsl) throw 'Enter the return slip.';
      if (!ritems.length) throw 'Choose at least one item to return.';
      var rss=sh('rs', b); ensureCols_(rss, RS_HEAD);
      var rl=rss.getLastRow(), rv=rl>1 ? rss.getRange(2,1,rl-1,RS_HEAD.length).getValues() : [], mine=[];
      rv.forEach(function(r,i){ if (String(r[0])===rid) mine.push({row:i+2, code:String(r[4]), qty:Number(r[5])||0, r:r}); });
      if (!mine.length) throw 'Borrowing record not found. It may already be returned or deleted.';
      var want={};
      ritems.forEach(function(it){ var c=String(it.code||'').trim().toUpperCase(), qn=Number(it.qty); if (!c || !(qn>0)) throw 'Bad quantity for ' + it.code; want[c]=(want[c]||0)+qn; });
      var rts=new Date().getTime(), retId='ret_'+rts+'_'+Utilities.getUuid().slice(0,4), rlog=[], rdel=[], rupd=[];
      Object.keys(want).forEach(function(c){
        var left=want[c];
        mine.forEach(function(m){
          if (left<=0 || m.code.toUpperCase()!==c || m.qty<=0) return;
          var take=Math.min(left, m.qty); left-=take; m.qty-=take;
          rlog.push([retId, rid, m.r[1], m.r[3], m.r[8], m.r[2], m.code, take, rdt, rsl, u.username, rts]);
          if (m.qty<=0) rdel.push(m.row); else rupd.push([m.row, m.qty]);
        });
        if (left>0) throw 'You cannot return more than was borrowed (' + c + ').';
      });
      rupd.forEach(function(x){ rss.getRange(x[0], 6).setValue(x[1]); });
      rdel.sort(function(x,y){ return y-x; }).forEach(function(r){ rss.deleteRow(r); });
      var rts2=returnsSheet_(b);
      rts2.getRange(rts2.getLastRow()+1, 1, rlog.length, RET_HEAD.length).setValues(rlog.map(function(r){ return r.map(cell); }));
      dirty('rs', b); dirty('returns', b);
      return {ok:1, id:retId};
    }
    if (a==='profile'){
      if (q.username!==undefined){
        var un2=String(q.username).toLowerCase().trim(), nm2=String(q.name||'').trim();
        if (!nm2) throw 'Enter your full name.';
        if (!/^[a-z0-9._]{3,20}$/.test(un2)) throw 'Username: 3-20 letters, numbers, dot or underscore.';
        var ex=acc(un2); if (ex && ex.email!==u.email) throw 'Username already taken.';
        sh('accounts').getRange(u.row,2,1,2).setValues([[un2,nm2].map(cell)]);
      }
      c.remove('u_'+u.email); dirty('accounts'); return {me:me(acc(u.email), b)};
    }
    throw 'Unknown action';
  } finally { lock.releaseLock(); }
}

/* ---------- redeploy to the latest code (owner only) ----------
 * deployLatest():   run once from the editor after pasting new code. It saves a new version
 *                   and points the existing web app deployment at it, so the link never changes.
 * autoDeployOn():   checks every 5 minutes; when the saved code has changed and then stayed the
 *                   same for one more check, it runs deployLatest() by itself.
 * autoDeployOff():  stops the automatic checks.
 * Needs: the Apps Script API turned on at https://script.google.com/home/usersettings, and the
 * oauthScopes listed in appsscript.json (see DEPLOY.md). */
function ownerOnly_(){
  var me = String(Session.getEffectiveUser().getEmail() || '').toLowerCase();
  var who = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (who && who !== me) throw 'Only the script owner can run this.';
}
function sapi_(method, path, body){
  var r = UrlFetchApp.fetch('https://script.googleapis.com/v1/projects/' + ScriptApp.getScriptId() + path, {
    method: method, contentType: 'application/json', muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()},
    payload: body ? JSON.stringify(body) : undefined
  });
  var code = r.getResponseCode(), txt = r.getContentText(), j = {};
  try { j = JSON.parse(txt || '{}'); } catch (e) {}
  if (code >= 300) {
    var msg = (j.error && j.error.message) || txt;
    if (/has not enabled the Apps Script API|not been used|disabled/i.test(msg))
      msg += ' (Turn on the Apps Script API at https://script.google.com/home/usersettings, wait a minute, then run again.)';
    throw 'Apps Script API error ' + code + ': ' + msg;
  }
  return j;
}
/** Hash of the project's files: the saved code, or the code of one saved version. */
function codeHash_(versionNumber){
  var files = (sapi_('get', '/content' + (versionNumber ? '?versionNumber=' + versionNumber : '')).files || []).map(function(f){ return [f.name, f.type, f.source]; });
  files.sort(function(a, b){ return a[0] < b[0] ? -1 : 1; });
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(files), Utilities.Charset.UTF_8));
}
/** The web app deployment users open. Saved in Script Properties after the first run. */
function webDeploymentId_(){
  var P = PropertiesService.getScriptProperties(), saved = P.getProperty('DEPLOYMENT_ID');
  var list = (sapi_('get', '/deployments?pageSize=50').deployments || []).filter(function(d){
    return d.deploymentConfig && d.deploymentConfig.versionNumber &&
      (d.entryPoints || []).some(function(e){ return e.entryPointType === 'WEB_APP'; });
  });
  if (saved && list.some(function(d){ return d.deploymentId === saved; })) return saved;
  if (!list.length) throw 'No web app deployment found. Create one first with Deploy > New deployment > Web app.';
  list.sort(function(a, b){ return String(b.updateTime).localeCompare(String(a.updateTime)); });
  P.setProperty('DEPLOYMENT_ID', list[0].deploymentId);
  return list[0].deploymentId;
}
/** Version number the web app deployment currently runs. */
function liveVersion_(id){
  var d = sapi_('get', '/deployments/' + id);
  return d.deploymentConfig && d.deploymentConfig.versionNumber;
}
function deployLatest(){
  ownerOnly_();
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var hash = codeHash_(), id = webDeploymentId_(), live = liveVersion_(id);
    if (live && codeHash_(live) === hash) { Logger.log('Already up to date: the link runs version ' + live + '.'); return {version: live, deploymentId: id}; }
    var desc = 'v' + APP_VER + ' ' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm');
    var ver = sapi_('post', '/versions', {description: desc}).versionNumber;
    sapi_('put', '/deployments/' + id, {deploymentConfig: {scriptId: ScriptApp.getScriptId(), versionNumber: ver, manifestFileName: 'appsscript', description: desc}});
    var P = PropertiesService.getScriptProperties();
    P.setProperty('DEPLOYED_HASH', hash); P.deleteProperty('PENDING_HASH');
    Logger.log('Deployed version ' + ver + ' (' + desc + ') to the same link: ' + appUrl());
    return {version: ver, deploymentId: id};
  } finally { lock.releaseLock(); }
}
function autoDeployCheck(){
  ownerOnly_();
  // Compare the saved code with what the link actually runs, so a deploy made elsewhere
  // (for example deploy.cmd on the office PC) is not repeated.
  var P = PropertiesService.getScriptProperties(), hash = codeHash_(), live = liveVersion_(webDeploymentId_());
  if (live && codeHash_(live) === hash) { P.deleteProperty('PENDING_HASH'); return; }
  // Wait until the saved code has stopped changing for one check, so a half-pasted update is never deployed.
  if (hash !== P.getProperty('PENDING_HASH')) { P.setProperty('PENDING_HASH', hash); return; }
  deployLatest();
}
function autoDeployOn(){
  ownerOnly_();
  autoDeployOff();
  ScriptApp.newTrigger('autoDeployCheck').timeBased().everyMinutes(5).create();
  Logger.log('Automatic redeploy is on. Saved code changes go live within about 10 minutes.');
}
function autoDeployOff(){
  ownerOnly_();
  ScriptApp.getProjectTriggers().forEach(function(t){ if (t.getHandlerFunction() === 'autoDeployCheck') ScriptApp.deleteTrigger(t); });
  Logger.log('Automatic redeploy is off.');
}
